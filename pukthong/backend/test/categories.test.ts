/** ทดสอบ API กลุ่มหมวด: หมวดกลาง หมวดที่สร้างเอง หมวดย่อย และการซ่อน */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { type TestApp, type TestUser, newUser, startTestApp } from "./helpers.js";

let t: TestApp;
let a: TestUser;
let b: TestUser;

before(async () => {
  t = await startTestApp();
  a = await newUser(t, "a");
  b = await newUser(t, "b");
});
after(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.db.categories.deleteMany({ userId: { $ne: null } });
  await t.db.transactions.deleteMany({});
});

type Cat = { id: string; name: string; is_system: boolean };
const list = async (u: TestUser, q = ""): Promise<Cat[]> =>
  (await u.call("GET", `/api/categories${q}`)).json();
const create = (u: TestUser, body: object) => u.call("POST", "/api/categories", body);
const made = async (u: TestUser, body: object): Promise<Cat> => {
  const res = await create(u, body);
  assert.equal(res.statusCode, 201, res.body);
  return res.json();
};

describe("หมวดกลาง", () => {
  it("ผู้ใช้ใหม่เห็นหมวดกลางครบ และแก้หรือลบไม่ได้", async () => {
    const cats = await list(a);
    assert.equal(cats.length, 13);
    assert.ok(cats.every((c) => c.is_system));
    assert.equal((await a.call("PATCH", "/api/categories/food", { name: "x" })).statusCode, 403);
    assert.equal((await a.call("DELETE", "/api/categories/food")).statusCode, 403);
  });

  it("ประเภทร้านไม่มีประเภทที่ระบบไม่รองรับ", async () => {
    const ids = (await a.call("GET", "/api/merchant-types")).json().map((m: Cat) => m.id);
    assert.ok(ids.includes("restaurant"));
    assert.ok(!ids.includes("insurance"));
  });
});

describe("หมวดที่สร้างเอง", () => {
  it("เห็นและแก้ได้เฉพาะเจ้าของ", async () => {
    const c = await made(a, { name: "ค่าชมรม", icon: "🎸", color: "#112233" });
    assert.ok((await list(a)).some((x) => x.id === c.id));
    assert.ok(!(await list(b)).some((x) => x.id === c.id));
    assert.equal((await b.call("PATCH", `/api/categories/${c.id}`, { name: "x" })).statusCode, 404);
    assert.equal((await b.call("DELETE", `/api/categories/${c.id}`)).statusCode, 404);
    const use = await b.call("POST", "/api/transactions", {
      purchased_at: "2026-10-15", total: "10", category_id: c.id,
    });
    assert.equal(use.statusCode, 422);
  });

  it("ชื่อซ้ำในบัญชีเดียวกันไม่ได้ แต่คนละคนใช้ชื่อเดียวกันได้", async () => {
    await made(a, { name: "ค่าชมรม" });
    assert.equal((await create(a, { name: "ค่า ชมรม" })).statusCode, 409);
    assert.equal((await create(a, { name: "อาหาร" })).statusCode, 409);
    await made(b, { name: "ค่าชมรม" });
  });

  it("ปฏิเสธข้อมูลที่ใช้ไม่ได้", async () => {
    for (const body of [{ name: " " }, { name: "x".repeat(41) }, { name: "ก", color: "red" }]) {
      assert.equal((await create(a, body)).statusCode, 422, JSON.stringify(body));
    }
  });

  it("เปลี่ยนชื่อหมวดแล้วรายการเก่าเปลี่ยนตาม ซ่อนแล้วชื่อยังอยู่", async () => {
    const c = await made(a, { name: "ค่าชมรม" });
    const tx = (await a.call("POST", "/api/transactions", {
      purchased_at: "2026-10-15", total: "10", category_id: c.id,
    })).json();
    const nameNow = async () =>
      (await a.call("GET", `/api/transactions/${tx.id}`)).json().category;

    await a.call("PATCH", `/api/categories/${c.id}`, { name: "กิจกรรม" });
    assert.equal(await nameNow(), "กิจกรรม");
    assert.equal((await a.call("DELETE", `/api/categories/${c.id}`)).statusCode, 204);
    assert.equal(await nameNow(), "กิจกรรม");
    assert.ok(!(await list(a)).some((x) => x.id === c.id));
    assert.ok((await list(a, "?include_inactive=1")).some((x) => x.id === c.id));
  });

  it("หมวดย่อยลึกได้ชั้นเดียว และยอดรวมขึ้นไปที่หมวดหลัก", async () => {
    const sub = await made(a, { name: "ชานม", parent_id: "drinks" });
    assert.equal((await create(a, { name: "ลึกไป", parent_id: sub.id })).statusCode, 422);
    await a.call("POST", "/api/transactions", {
      purchased_at: "2026-10-15", total: "45", category_id: sub.id,
    });
    const s = (await a.call("GET", "/api/transactions?month=2026-10")).json();
    assert.deepEqual(
      s.by_category.map((c: { category_id: string; total: string }) => [c.category_id, c.total]),
      [["drinks", "45.00"]],
    );
  });
});
