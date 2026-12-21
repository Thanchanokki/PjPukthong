/**
 * ทดสอบ API กลุ่มใบเสร็จ: อัปโหลด ให้ AI อ่าน และโควตา
 *
 * AI เป็นเซิร์ฟเวอร์จำลองในเครื่อง — ไม่เรียก KKU จริง จึงไม่เสียโควตา
 * และทดสอบ "ระบบรับมือคำตอบของ AI" ไม่ได้วัดว่า AI อ่านแม่นแค่ไหน (ดู npm run evaluate)
 */
import assert from "node:assert/strict";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it, mock } from "node:test";

import sharp from "sharp";

import { type TestApp, type TestUser, bearer, newUser, startTestApp } from "./helpers.js";

let t: TestApp;
let a: TestUser;
let b: TestUser;
let ai: Server;
let aiCalls = 0;
let aiReply: { status: number; body: object };

const answer = (content: unknown) => ({
  status: 200,
  body: {
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
  },
});
const RECEIPT = {
  document_type: "RECEIPT",
  merchant_name: "ร้านทดสอบ",
  merchant_type: "convenience",
  issued_at: new Date().toISOString().slice(0, 10),
  issued_time: "12:30",
  total: "100.00",
  line_items: [
    { name: "นม", qty: 1, amount: "40.00", category_guess: "เครื่องดื่ม" },
    { name: "ปากกา", qty: 1, amount: "60.00", category_guess: "การศึกษา" },
  ],
};

before(async () => {
  t = await startTestApp();
  ai = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      aiCalls++;
      res.writeHead(aiReply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(aiReply.body));
    });
  });
  await new Promise<void>((r) => ai.listen(0, "127.0.0.1", r));
  t.settings.kkuBaseUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}/v1`;
  t.settings.kkuApiKey = "fake-key";
  a = await newUser(t, "a");
  b = await newUser(t, "b");
});
after(async () => {
  await t?.close();
  ai?.closeAllConnections();
  ai?.close();
});
beforeEach(async () => {
  await t.db.receipts.deleteMany({});
  await t.db.transactions.deleteMany({});
  aiCalls = 0;
  aiReply = answer(RECEIPT);
  t.settings.dailyScanLimit = 0;
  t.settings.dailyAiLimit = 0;
});

/** รูปสีล้วน — เลขสีต้องห่างกันมากพอ ไม่งั้น JPEG ออกมาเหมือนกันและนับเป็นรูปซ้ำ */
const image = (shade: number) =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: { r: shade, g: 90, b: 90 } } })
    .png()
    .toBuffer();

function upload(user: TestUser, file: Buffer, type = "image/png") {
  const boundary = "----pukthong-test";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="r.png"\r\n` +
        `Content-Type: ${type}\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return t.app.inject({
    method: "POST",
    url: "/api/receipts",
    headers: { ...bearer(user.token), "content-type": `multipart/form-data; boundary=${boundary}` },
    payload,
  });
}
const uploaded = async (user: TestUser, shade = 10): Promise<string> => {
  const res = await upload(user, await image(shade));
  assert.equal(res.statusCode, 201, res.body);
  return res.json().receipt_id;
};
const extract = (user: TestUser, id: string) => user.call("POST", `/api/receipts/${id}/extract`);

describe("อัปโหลดรูป", () => {
  it("อัปโหลดแล้วเปิดรูปได้ และรูปเดิมได้ใบเดิม", async () => {
    const id = await uploaded(a);
    const img = await a.call("GET", `/api/receipts/${id}/image`);
    assert.equal(img.statusCode, 200);
    assert.equal(img.headers["content-type"], "image/jpeg");
    const again = (await upload(a, await image(10))).json();
    assert.equal(again.duplicate, true);
    assert.equal(again.receipt_id, id);
  });

  it("กดอัปโหลดรูปเดียวกันพร้อมกัน ไม่ error และได้ใบเดียว", { todo: "บั๊กที่รู้แล้ว ยังไม่ได้แก้" }, async () => {
    const file = await image(20);
    const res = await Promise.all(Array.from({ length: 4 }, () => upload(a, file)));
    assert.equal(await t.db.receipts.countDocuments(), 1);
    assert.deepEqual(res.map((r) => r.statusCode), [201, 201, 201, 201]);
  });

  it("ปฏิเสธไฟล์ที่ไม่ใช่รูป", async () => {
    assert.equal((await upload(a, Buffer.from("hello"), "text/plain")).statusCode, 415);
    assert.equal((await upload(a, Buffer.from("not an image"))).statusCode, 400);
    assert.equal((await upload(a, Buffer.alloc(0))).statusCode, 400);
  });

  it("ใบเสร็จของคนอื่นเปิดดู อ่าน หรือดูข้อมูลดิบไม่ได้", async () => {
    const id = await uploaded(a);
    assert.equal((await b.call("GET", `/api/receipts/${id}/image`)).statusCode, 404);
    assert.equal((await b.call("GET", `/api/receipts/${id}/raw`)).statusCode, 404);
    assert.equal((await extract(b, id)).statusCode, 404);
    assert.equal((await t.app.inject({ method: "GET", url: `/api/receipts/${id}/image` })).statusCode, 401);
    assert.equal(aiCalls, 0);
  });
});

describe("ให้ AI อ่าน", () => {
  it("สแกนจนบันทึก: ได้ข้อมูลครบ หมวดถูก และยอดเข้าเดือน", async () => {
    const id = await uploaded(a);
    const { draft, unsupported } = (await extract(a, id)).json();
    assert.equal(unsupported, null);
    assert.equal(draft.total, "100");
    assert.deepEqual(
      draft.line_items.map((i: { category_guess: string }) => i.category_guess),
      ["drinks", "education"],
    );

    const saved = await a.call("POST", "/api/transactions", {
      receipt_id: id,
      merchant_name: draft.merchant_name,
      merchant_type: draft.merchant_type,
      purchased_at: draft.issued_at,
      purchased_time: draft.issued_time,
      total: draft.total,
      items: draft.line_items.map((i: { category_guess: string }) => ({
        ...i, category_id: i.category_guess,
      })),
    });
    assert.equal(saved.statusCode, 201, saved.body);
    const s = (await a.call("GET", `/api/transactions?month=${draft.issued_at.slice(0, 7)}`)).json();
    assert.equal(s.expense_total, "100.00");
    const stats = (await a.call("GET", "/api/receipts/stats")).json();
    assert.equal(stats.scanned_total, 1);
    assert.ok((await extract(a, id)).json().duplicate_of);
  });

  it("AI ตอบไม่เป็น JSON ผู้ใช้ยังกรอกเองต่อได้", async () => {
    aiReply = answer("ขออภัย อ่านไม่ออก");
    const res = await extract(a, await uploaded(a));
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json().draft.line_items, []);
    assert.ok(res.json().warnings.length > 0);
  });

  it("สลิปโอนเงินและรูปที่ไม่ใช่ใบเสร็จถูกเตือน", async () => {
    const id = await uploaded(a);
    for (const [type, kind] of [["TRANSFER_SLIP", "transfer_slip"], ["NOT_RECEIPT", "not_receipt"]]) {
      aiReply = answer({ ...RECEIPT, document_type: type });
      assert.equal((await extract(a, id)).json().unsupported.kind, kind);
    }
  });

  it("บริการ AI ล่ม ได้ข้อความที่อ่านเข้าใจ ไม่ใช่ error 500", async () => {
    const log = mock.method(console, "error", () => {});
    aiReply = { status: 400, body: { error: { message: "bad request" } } };
    const res = await extract(a, await uploaded(a));
    log.mock.restore();
    assert.equal(res.statusCode, 502);
    assert.match(res.json().detail, /AI/);
  });

  it("หลายคนสแกนพร้อมกัน แต่ละคนได้ใบของตัวเอง", async () => {
    const ids = await Promise.all([30, 80, 130, 180, 230].flatMap((n) => [uploaded(a, n), uploaded(b, n)]));
    const res = await Promise.all(ids.map((id, i) => extract(i % 2 ? b : a, id)));
    assert.deepEqual(res.map((r) => r.json().receipt_id), ids);
  });
});

describe("โควตา", () => {
  it("ใช้ครบต่อวันแล้วถูกบอกให้รอ โดยไม่กระทบคนอื่น", async () => {
    const [x, y] = [await newUser(t, "x"), await newUser(t, "y")];
    t.settings.dailyAiLimit = 2;
    const id = await uploaded(x);
    assert.equal((await extract(x, id)).statusCode, 200);
    assert.equal((await extract(x, id)).statusCode, 200);
    assert.equal((await extract(x, id)).statusCode, 429);
    assert.equal(aiCalls, 2);
    assert.equal((await extract(y, await uploaded(y))).statusCode, 200);

    t.settings.dailyScanLimit = 1;
    const z = await newUser(t, "z");
    await uploaded(z, 30);
    assert.equal((await upload(z, await image(200))).statusCode, 429);
  });

  // ต้องอยู่ท้ายสุด — ระบบจำว่าโควตารวมของวันนี้หมดแล้ว ข้อหลังจากนี้จะเรียก AI ไม่ได้
  it("โควตารวมของ KKU หมด บอกผู้ใช้และไม่เรียก AI ซ้ำ", async () => {
    const id = await uploaded(a);
    aiReply = { ...answer(RECEIPT), body: { ...answer(RECEIPT).body, model_quota: { daily_remaining_tokens: 100 } } };
    assert.equal((await extract(a, id)).statusCode, 200);
    const res = await extract(b, await uploaded(b));
    assert.equal(res.statusCode, 429);
    assert.match(res.json().detail, /โควตา/);
    assert.equal(aiCalls, 1);
  });
});
