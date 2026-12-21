/** ทดสอบ API กลุ่มรายจ่าย: บันทึก แก้ ลบ สรุปยอดรายเดือน และกันข้อมูลข้ามคน */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  await t.db.transactions.deleteMany({});
  await t.db.receipts.deleteMany({});
});

const tx = (over: object = {}) => ({
  merchant_name: "ร้านทดสอบ",
  purchased_at: "2026-10-15",
  total: "100.00",
  ...over,
});
const save = async (user: TestUser, over: object = {}) => {
  const res = await user.call("POST", "/api/transactions", tx(over));
  assert.equal(res.statusCode, 201, res.body);
  return res.json();
};
const month = async (user: TestUser, m: string, by = "") =>
  (await user.call("GET", `/api/transactions?month=${m}${by}`)).json();
const totals = (summary: { by_category: { category_id: string; total: string }[] }) =>
  Object.fromEntries(summary.by_category.map((c) => [c.category_id, c.total]));

/** ใบเสร็จที่อัปโหลดแล้ว — ใส่ตรงลง DB เพราะการอัปโหลดทดสอบใน receipts.test.ts */
async function seedReceipt(userId: string, createdAt = new Date()) {
  const _id = randomUUID();
  await t.db.receipts.insertOne({
    _id, userId, storageKey: "x.jpg", fileHash: _id, status: "extracted", blurScore: null,
    rawPayload: null, rawText: null, aiModel: null, ocrText: null, ocrQuality: null, createdAt,
  });
  return _id;
}

describe("บันทึก แก้ ลบ", () => {
  it("บันทึกแล้วเปิดดูได้ข้อมูลเดิม", async () => {
    const saved = await save(a, {
      total: "1,234.50",
      items: [{ name: "ข้าวผัด", qty: "1", amount: "1234.50", category_id: "food" }],
    });
    const got = (await a.call("GET", `/api/transactions/${saved.id}`)).json();
    assert.deepEqual(got, saved);
    assert.equal(got.total, "1234.50");
    assert.equal(got.items[0].category, "อาหาร");
  });

  it("แก้แล้วยอดและรายการเปลี่ยนตาม ลบแล้วหาไม่เจอ", async () => {
    const { id } = await save(a);
    const edited = await a.call("PUT", `/api/transactions/${id}`, tx({ total: "55.5" }));
    assert.equal(edited.json().total, "55.50");
    assert.equal((await month(a, "2026-10")).expense_total, "55.50");
    assert.equal((await a.call("DELETE", `/api/transactions/${id}`)).statusCode, 204);
    assert.equal((await a.call("GET", `/api/transactions/${id}`)).statusCode, 404);
    assert.equal((await a.call("DELETE", `/api/transactions/${id}`)).statusCode, 404);
  });

  it("ปี พ.ศ. ถูกแปลงเป็น ค.ศ.", async () => {
    assert.equal((await save(a, { purchased_at: "15/10/2569" })).purchased_at, "2026-10-15");
  });

  it("ส่วนลดรายชิ้นและท้ายบิลคำนวณถูก", async () => {
    const saved = await save(a, {
      total: "160.00",
      items: [
        { name: "แชมพู", gross_amount: "129.00", discount: "-29.00", category_id: "personal" },
        { name: "นม", amount: "70.00", category_id: "drinks" },
      ],
      bill_discounts: [
        { label: "สมาชิก", kind: "member", amount: "-7.50" },
        { label: "คูปอง", kind: "coupon", amount: "2.50" },
      ],
    });
    assert.equal(saved.items[0].amount, "100.00");
    assert.equal(saved.items[0].discount, "29.00");
    assert.equal(saved.discount, "10.00");
  });

  it("ปฏิเสธข้อมูลที่ใช้ไม่ได้", async () => {
    const bad: [string, object][] = [
      ["ไม่มียอด", { total: "" }],
      ["ยอดไม่ใช่ตัวเลข", { total: "abc" }],
      ["วันที่ไม่มีจริง", { purchased_at: "2026-02-31" }],
      ["ไม่มีวันที่", { purchased_at: null }],
      ["หมวดที่ไม่มี", { category_id: "nope" }],
    ];
    for (const [label, over] of bad) {
      const res = await a.call("POST", "/api/transactions", tx(over));
      assert.equal(res.statusCode, 422, label);
    }
    assert.equal(await t.db.transactions.countDocuments(), 0);
  });

  it("ยอดรวมติดลบต้องบันทึกไม่ได้", { todo: "บั๊กที่รู้แล้ว ยังไม่ได้แก้" }, async () => {
    const res = await a.call("POST", "/api/transactions", tx({ total: "-100" }));
    assert.equal(res.statusCode, 422);
  });
});

describe("สรุปยอดรายเดือน", () => {
  it("ทศนิยมไม่เพี้ยน (0.10 + 0.20 = 0.30)", async () => {
    await save(a, { total: "0.10" });
    await save(a, { total: "0.20" });
    assert.equal((await month(a, "2026-10")).expense_total, "0.30");
  });

  it("แยกยอดตามหมวดของสินค้า และรวมทุกหมวดเท่ายอดที่จ่าย", async () => {
    await save(a, {
      total: "95.00",
      items: [
        { name: "ข้าว", amount: "60.00", category_id: "food" },
        { name: "สมุด", amount: "40.00", category_id: "education" },
      ],
      discount: "5.00",
    });
    await save(a, { total: "30.00", category_id: "transport" });
    const s = await month(a, "2026-10");
    assert.deepEqual(totals(s), {
      food: "60.00", education: "40.00", transport: "30.00", other: "-5.00",
    });
    assert.equal(s.expense_total, "125.00");
    assert.equal(s.transaction_count, 2);
  });

  it("วันแรกและวันสุดท้ายของเดือนอยู่ถูกเดือน รวมข้ามปี", async () => {
    await save(a, { purchased_at: "2026-11-30", total: "1" });
    await save(a, { purchased_at: "2026-12-01", total: "2" });
    await save(a, { purchased_at: "2026-12-31", total: "4" });
    await save(a, { purchased_at: "2027-01-01", total: "8" });
    assert.equal((await month(a, "2026-12")).expense_total, "6.00");
    const months = (await a.call("GET", "/api/transactions/months")).json();
    assert.deepEqual(
      months.map((m: { month: string; total: string }) => [m.month, m.total]),
      [["2027-01", "8.00"], ["2026-12", "6.00"], ["2026-11", "1.00"]],
    );
  });

  it("เดือนที่ไม่มีข้อมูลได้ยอด 0 และรูปแบบเดือนผิดถูกปฏิเสธ", async () => {
    const s = await month(a, "2025-01");
    assert.equal(Number(s.expense_total), 0);
    assert.deepEqual(s.transactions, []);
    for (const q of ["", "?month=2026-13", "?month=abc"]) {
      assert.equal((await a.call("GET", `/api/transactions${q}`)).statusCode, 422, q);
    }
  });

  it("มุมมองตามวันที่สแกนตัดเดือนตามเวลาไทย", { todo: "บั๊กที่รู้แล้ว ยังไม่ได้แก้" }, async () => {
    // 1 ก.ย. 01:00 เวลาไทย = 31 ส.ค. 18:00 UTC
    const receipt_id = await seedReceipt(a.id, new Date("2026-08-31T18:00:00Z"));
    await save(a, { receipt_id, items: [{ name: "ข้าว", amount: "100" }] });
    assert.equal((await month(a, "2026-09", "&by=uploaded")).transaction_count, 1);
  });
});

describe("กันบันทึกซ้ำ", () => {
  it("รูปใบเสร็จเดียวกันบันทึกได้ครั้งเดียว", async () => {
    const receipt_id = await seedReceipt(a.id);
    const body = { receipt_id, items: [{ name: "ข้าว", amount: "100" }] };
    await save(a, body);
    assert.equal((await a.call("POST", "/api/transactions", tx(body))).statusCode, 409);
    assert.equal((await t.db.receipts.findOne({ _id: receipt_id }))!.status, "confirmed");
  });

  it("กดบันทึกใบเดียวกันรัวๆ พร้อมกัน ได้รายการเดียว", { todo: "บั๊กที่รู้แล้ว ยังไม่ได้แก้" }, async () => {
    const receipt_id = await seedReceipt(a.id);
    const body = tx({ receipt_id, items: [{ name: "ข้าว", amount: "100" }] });
    await Promise.all(Array.from({ length: 5 }, () => a.call("POST", "/api/transactions", body)));
    assert.equal(await t.db.transactions.countDocuments({ userId: a.id }), 1);
  });

  it("ร้าน วันเวลา ยอดตรงกัน = ซ้ำ แต่ถ้าไม่มีเวลาไม่นับว่าซ้ำ", async () => {
    await save(a, { purchased_time: "12:30" });
    const again = await a.call("POST", "/api/transactions", tx({ purchased_time: "12:30" }));
    assert.equal(again.statusCode, 409);
    await save(a);
    await save(a);
  });

  it("คนละคนบันทึกข้อมูลเหมือนกันได้", async () => {
    await save(a, { purchased_time: "12:30" });
    await save(b, { purchased_time: "12:30" });
  });
});

describe("ข้อมูลไม่ข้ามคน", () => {
  it("เปิด แก้ ลบ รายการของคนอื่นไม่ได้ และยอดไม่ปนกัน", async () => {
    const { id } = await save(a);
    const url = `/api/transactions/${id}`;
    assert.equal((await b.call("GET", url)).statusCode, 404);
    assert.equal((await b.call("PUT", url, tx({ total: "1" }))).statusCode, 404);
    assert.equal((await b.call("DELETE", url)).statusCode, 404);
    assert.equal((await month(b, "2026-10")).transaction_count, 0);
    assert.deepEqual((await b.call("GET", "/api/transactions/months")).json(), []);
    assert.equal((await a.call("GET", url)).json().total, "100.00");
  });

  it("ใช้ใบเสร็จของคนอื่นมาบันทึกไม่ได้", async () => {
    const receipt_id = await seedReceipt(a.id);
    const body = tx({ receipt_id, items: [{ name: "ข้าว", amount: "100" }] });
    assert.equal((await b.call("POST", "/api/transactions", body)).statusCode, 404);
    assert.equal((await t.db.receipts.findOne({ _id: receipt_id }))!.status, "extracted");
  });

  it("ไม่ล็อกอินเข้าไม่ได้", async () => {
    for (const url of ["/api/transactions?month=2026-10", "/api/transactions/months"]) {
      assert.equal((await t.app.inject({ method: "GET", url })).statusCode, 401, url);
    }
  });
});
