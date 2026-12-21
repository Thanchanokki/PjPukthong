/** ทดสอบ API กลุ่มงบ: ตั้งวงเงิน ยอดที่ใช้ไป งบใช้ทุกเดือน และคัดลอกงบ */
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
  await t.db.budgets.deleteMany({});
  await t.db.transactions.deleteMany({});
});

type Line = { category_id: string; limit: string | null; spent: string; recurring: boolean };
const setLimit = (u: TestUser, month: string, id: string, body: object, by = "") =>
  u.call("PUT", `/api/budgets/${month}/${id}${by}`, body);
const line = async (u: TestUser, month: string, id: string, by = ""): Promise<Line | undefined> =>
  (await u.call("GET", `/api/budgets?month=${month}${by}`))
    .json()
    .lines.find((l: Line) => l.category_id === id);
const spend = async (u: TestUser, over: object) => {
  const res = await u.call("POST", "/api/transactions", {
    purchased_at: "2026-10-15", total: "100", ...over,
  });
  assert.equal(res.statusCode, 201, res.body);
};

describe("ตั้งงบ", () => {
  it("ตั้งงบแล้วเห็นวงเงินกับยอดที่ใช้ไป เฉพาะเดือนนั้น", async () => {
    assert.equal((await setLimit(a, "2026-10", "food", { limit: "3000" })).statusCode, 204);
    await spend(a, { total: "120.50", category_id: "food" });
    await spend(a, { total: "79.50", category_id: "food" });
    await spend(a, { purchased_at: "2026-11-01", category_id: "food" });
    const l = await line(a, "2026-10", "food");
    assert.equal(l!.limit, "3000.00");
    assert.equal(l!.spent, "200.00");
    assert.equal((await line(a, "2026-11", "food"))!.limit, null);
  });

  it("งบตามร้านนับยอดทั้งใบ แยกจากงบตามหมวดสินค้า", async () => {
    await setLimit(a, "2026-10", "convenience", { limit: "500" }, "?by=merchant");
    await spend(a, {
      total: "100", merchant_type: "convenience",
      items: [
        { name: "นม", amount: "40", category_id: "drinks" },
        { name: "ปากกา", amount: "60", category_id: "education" },
      ],
    });
    assert.equal((await line(a, "2026-10", "convenience", "&by=merchant"))!.spent, "100.00");
    assert.equal((await line(a, "2026-10", "drinks"))!.spent, "40.00");
    assert.equal(await line(a, "2026-10", "convenience"), undefined);
  });

  it("ปฏิเสธวงเงินหรือหมวดที่ใช้ไม่ได้", async () => {
    for (const limit of ["0", "-5", "abc", "", 99_999_999]) {
      assert.equal((await setLimit(a, "2026-10", "food", { limit })).statusCode, 422, String(limit));
    }
    assert.equal((await setLimit(a, "2026-10", "nope", { limit: "1" })).statusCode, 422);
    assert.equal((await setLimit(a, "2026-13", "food", { limit: "1" })).statusCode, 422);
  });

  it("กดตั้งงบหมวดเดียวกันพร้อมกัน ไม่เกิดงบซ้ำ", async () => {
    const res = await Promise.all(
      Array.from({ length: 8 }, (_, i) => setLimit(a, "2026-10", "food", { limit: String(100 + i) })),
    );
    assert.deepEqual([...new Set(res.map((r) => r.statusCode))], [204]);
    assert.equal(await t.db.budgets.countDocuments(), 1);
  });

  it("งบของคนหนึ่งไม่โผล่ในอีกคน", async () => {
    await setLimit(a, "2026-10", "food", { limit: "3000" });
    assert.equal(await line(b, "2026-10", "food"), undefined);
  });
});

describe("งบใช้ทุกเดือน", () => {
  it("เดือนถัดไปได้วงเงินเดิม แก้แล้วมีผลตั้งแต่เดือนนั้น ลบแล้วไม่ไหลกลับมา", async () => {
    await setLimit(a, "2026-10", "food", { limit: "3000", recurring: true });
    assert.equal((await line(a, "2027-01", "food"))!.limit, "3000.00");
    assert.equal(await line(a, "2026-09", "food"), undefined);

    await setLimit(a, "2026-12", "food", { limit: "2000" });
    assert.equal((await line(a, "2026-11", "food"))!.limit, "3000.00");
    assert.equal((await line(a, "2027-01", "food"))!.limit, "2000.00");

    await a.call("DELETE", "/api/budgets/2027-01/food");
    assert.equal((await line(a, "2026-12", "food"))!.limit, "2000.00");
    assert.equal(await line(a, "2027-02", "food"), undefined);
  });
});

describe("คัดลอกงบ", () => {
  it("คัดลอกจากเดือนก่อนได้ และเดือนที่ไม่มีงบบอกชัดเจน", async () => {
    await setLimit(a, "2026-10", "food", { limit: "3000" });
    await setLimit(a, "2026-11", "pets", { limit: "9" });
    const copy = (from: string) =>
      a.call("POST", "/api/budgets/2026-11/copy", { from_month: from });
    assert.equal((await copy("2025-01")).statusCode, 422);
    assert.equal((await line(a, "2026-11", "pets"))!.limit, "9.00");
    assert.equal((await copy("2026-10")).statusCode, 204);
    assert.equal((await line(a, "2026-11", "food"))!.limit, "3000.00");
    assert.equal(await line(a, "2026-11", "pets"), undefined);
  });
});
