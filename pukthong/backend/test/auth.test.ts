/** ทดสอบ API กลุ่มบัญชีผู้ใช้: สมัคร เข้าระบบ ข้อมูลตัวเอง และลืมรหัสผ่าน */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";

import { type TestApp, bearer, startTestApp } from "./helpers.js";

let t: TestApp;

before(async () => {
  t = await startTestApp();
});
after(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.db.users.deleteMany({});
  await t.db.emailOtps.deleteMany({});
});

const PASSWORD = "testpass123";
const post = (url: string, payload: object) => t.app.inject({ method: "POST", url, payload });
const register = (over: object = {}) =>
  post("/api/auth/register", {
    name: "ทดสอบ",
    email: "a@gmail.com",
    password: PASSWORD,
    ...over,
  });
const login = (email: string, password: string) => post("/api/auth/login", { email, password });
const me = (token: string) =>
  t.app.inject({ method: "GET", url: "/api/auth/me", headers: bearer(token) });

describe("สมัครสมาชิก", () => {
  it("สมัครแล้วได้ token ที่ใช้ได้ทันที", async () => {
    const res = await register();
    assert.equal(res.statusCode, 201);
    const profile = await me(res.json().token);
    assert.equal(profile.statusCode, 200);
    assert.equal(profile.json().email, "a@gmail.com");
  });

  it("ใช้อีเมลโดเมนไหนก็ได้", async () => {
    for (const email of ["x@gmail.com", "x@hotmail.com", "x@kkumail.com", "x@company.co.th"]) {
      assert.equal((await register({ email })).statusCode, 201, email);
    }
  });

  it("ไม่ส่งรหัสผ่านกลับมา และเก็บลงฐานข้อมูลเป็น hash", async () => {
    const res = await register();
    assert.doesNotMatch(res.body, /passwordHash|testpass123|\$2[aby]\$/);
    const saved = await t.db.users.findOne({ email: "a@gmail.com" });
    assert.match(saved!.passwordHash, /^\$2[aby]\$/);
  });

  it("อีเมลตัวพิมพ์ใหญ่หรือมีช่องว่าง นับเป็นอีเมลเดียวกัน", async () => {
    assert.equal((await register({ email: "  A@Gmail.com " })).statusCode, 201);
    assert.equal((await register({ email: "a@gmail.com" })).statusCode, 409);
    assert.equal((await login("A@GMAIL.COM", PASSWORD)).statusCode, 200);
  });

  it("ปฏิเสธข้อมูลที่ไม่ครบหรือผิดรูปแบบ", async () => {
    const bad: [string, object][] = [
      ["ไม่มีชื่อ", { name: "   " }],
      ["อีเมลผิดรูปแบบ", { email: "not-an-email" }],
      ["รหัสผ่านสั้น", { password: "1234567" }],
      ["รหัสผ่านยาวเกิน", { password: "x".repeat(73) }],
      ["ไม่ส่งรหัสผ่าน", { password: undefined }],
    ];
    for (const [label, over] of bad) {
      const res = await register(over);
      assert.equal(res.statusCode, 422, label);
      assert.ok(res.json().detail, label);
    }
    assert.equal(await t.db.users.countDocuments(), 0);
  });

  it("สมัครอีเมลเดียวกันพร้อมกัน 10 ครั้ง ได้บัญชีเดียว", async () => {
    const codes = (await Promise.all(Array.from({ length: 10 }, () => register()))).map(
      (r) => r.statusCode,
    );
    assert.equal(codes.filter((c) => c === 201).length, 1);
    assert.equal(codes.filter((c) => c === 409).length, 9);
    assert.equal(await t.db.users.countDocuments(), 1);
  });

  it("คนละอีเมลสมัครพร้อมกัน 30 คน สำเร็จทุกคน และ token ไม่สลับกัน", async () => {
    const emails = Array.from({ length: 30 }, (_, i) => `user${i}@gmail.com`);
    const results = await Promise.all(emails.map((email) => register({ email })));
    for (const [i, res] of results.entries()) {
      assert.equal(res.statusCode, 201);
      assert.equal((await me(res.json().token)).json().email, emails[i]);
    }
  });
});

describe("เข้าสู่ระบบ", () => {
  it("รหัสถูกเข้าได้", async () => {
    await register();
    const res = await login("a@gmail.com", PASSWORD);
    assert.equal(res.statusCode, 200);
    assert.ok(res.json().token);
  });

  it("รหัสผิดกับไม่มีบัญชี ตอบเหมือนกัน (ไม่บอกว่าอีเมลไหนมีบัญชี)", async () => {
    await register();
    const wrong = await login("a@gmail.com", "wrong-password");
    const missing = await login("nobody@gmail.com", PASSWORD);
    assert.equal(wrong.statusCode, 401);
    assert.equal(missing.statusCode, 401);
    assert.deepEqual(wrong.json(), missing.json());
  });

  it("ส่งคำสั่งฐานข้อมูลแทนอีเมลหรือรหัสผ่านไม่ได้", async () => {
    await register();
    const attempts = [
      { email: { $ne: null }, password: PASSWORD },
      { email: "a@gmail.com", password: { $ne: null } },
    ];
    for (const payload of attempts) {
      assert.equal((await post("/api/auth/login", payload)).statusCode, 422);
    }
  });
});

describe("ข้อมูลของตัวเอง", () => {
  it("ไม่มี token หรือ token ปลอม เข้าไม่ได้", async () => {
    const none = await t.app.inject({ method: "GET", url: "/api/auth/me" });
    assert.equal(none.statusCode, 401);
    assert.equal((await me("not.a.token")).statusCode, 401);
    const { token } = (await register()).json();
    assert.equal((await me(`${token}x`)).statusCode, 401);
  });

  it("บัญชีถูกลบแล้ว token เดิมใช้ไม่ได้", async () => {
    const { token } = (await register()).json();
    await t.db.users.deleteMany({});
    assert.equal((await me(token)).statusCode, 401);
  });

  it("แก้ชื่อและอีเมลได้ แต่ใช้อีเมลของคนอื่นไม่ได้", async () => {
    const { token } = (await register()).json();
    await register({ email: "b@gmail.com" });
    const patch = (payload: object) =>
      t.app.inject({ method: "PATCH", url: "/api/auth/me", headers: bearer(token), payload });

    const ok = await patch({ name: "ชื่อใหม่", email: "new@hotmail.com" });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().name, "ชื่อใหม่");
    assert.equal(ok.json().email, "new@hotmail.com");
    assert.equal((await patch({ email: "b@gmail.com" })).statusCode, 409);
  });
});

describe("ลืมรหัสผ่าน", () => {
  /** ยังไม่ตั้ง SMTP รหัสจึงถูกพิมพ์ผ่าน console.warn — ดักอ่านจากตรงนั้น */
  async function requestCode(email: string): Promise<string> {
    const warn = mock.method(console, "warn", () => {});
    try {
      assert.equal((await post("/api/auth/password/forgot", { email })).statusCode, 200);
      // endpoint ตอบก่อนส่งรหัสเสร็จโดยตั้งใจ จึงต้องรอให้บันทึกลงฐานข้อมูล
      for (let i = 0; i < 100; i++) {
        if (await t.db.emailOtps.findOne({ email, purpose: "reset" })) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      const printed = warn.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
      const code = /(?<!\d)\d{6}(?!\d)/.exec(printed)?.[0];
      assert.ok(code, "ไม่พบรหัสที่ระบบส่ง");
      return code;
    } finally {
      warn.mock.restore();
    }
  }
  const reset = (otp: string, password: string) =>
    post("/api/auth/password/reset", { email: "a@gmail.com", otp, password });

  it("ตั้งรหัสใหม่ได้ รหัสเก่าใช้ไม่ได้ และรหัสยืนยันใช้ซ้ำไม่ได้", async () => {
    await register();
    const code = await requestCode("a@gmail.com");
    assert.equal((await reset(code, "newpass456")).statusCode, 200);
    assert.equal((await login("a@gmail.com", "newpass456")).statusCode, 200);
    assert.equal((await login("a@gmail.com", PASSWORD)).statusCode, 401);
    assert.equal((await reset(code, "another789")).statusCode, 400);
  });

  it("ใส่รหัสยืนยันผิด 5 ครั้ง แล้วรหัสที่ถูกก็ใช้ไม่ได้", async () => {
    await register();
    const code = await requestCode("a@gmail.com");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) assert.equal((await reset(wrong, "newpass456")).statusCode, 400);
    assert.equal((await reset(code, "newpass456")).statusCode, 400);
    assert.equal((await login("a@gmail.com", PASSWORD)).statusCode, 200);
  });

  it("อีเมลที่ไม่มีบัญชี ตอบเหมือนอีเมลที่มี", async () => {
    await register();
    const warn = mock.method(console, "warn", () => {});
    const known = await post("/api/auth/password/forgot", { email: "a@gmail.com" });
    const unknown = await post("/api/auth/password/forgot", { email: "nobody@gmail.com" });
    for (let i = 0; i < 100 && !(await t.db.emailOtps.countDocuments()); i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    warn.mock.restore();
    assert.equal(known.statusCode, unknown.statusCode);
    assert.deepEqual(known.json(), unknown.json());
  });
});
