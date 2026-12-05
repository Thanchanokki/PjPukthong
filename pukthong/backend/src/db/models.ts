/**
 * รูปร่างของ document ใน MongoDB — ใช้แทน table schema ของ SQL เดิม
 *
 * กติกาที่ห้ามพลาด:
 * - `_id` เป็น UUID string ที่เราสร้างเอง (ไม่ใช่ ObjectId) เพราะ API/frontend
 *   ส่ง id เป็น UUID มาตั้งแต่ต้น และ requireUuid() ยังตรวจรูปแบบเดิม
 * - เงินทุกก้อนเก็บเป็น "string" ไม่ใช่ number — BSON double เป็น float 64 บิต
 *   ซึ่งทำให้ยอดเพี้ยนเงียบๆ แบบเดียวกับที่ money.ts เตือนไว้
 * - วันที่ของรายการเก็บเป็น 'YYYY-MM-DD' string เพราะเรียงและเทียบช่วงเดือน
 *   แบบ lexicographic ได้ตรงกับ DATE ของเดิม โดยไม่ต้องยุ่งกับ timezone
 * - รายการย่อยฝังอยู่ใน transaction เลย (ไม่แยก collection) — เขียนทีเดียวจบ
 *   จึง atomic โดยไม่ต้องใช้ multi-document transaction ซึ่ง mongod
 *   แบบ standalone (ไม่ใช่ replica set) ไม่รองรับ
 */

/**
 * บัญชีผู้ใช้ — ย้ายมาจากฝั่งที่ทำ login/register (เดิมเป็น Mongoose model)
 *
 * `_id` เป็น UUID string ตามกติกาด้านบน ไม่ใช่ ObjectId แบบที่ Mongoose สร้างให้
 * เพื่อให้ id ทุกชนิดในระบบนี้หน้าตาเหมือนกันหมด
 *
 * เก็บได้เฉพาะ hash เท่านั้น — รหัสผ่านจริงห้ามแตะฐานข้อมูล
 */
import type { BillDiscount } from "../shared/discounts.js";

export interface UserDoc {
  _id: string;
  name: string;
  /** เก็บเป็นตัวพิมพ์เล็กที่ trim แล้วเสมอ — unique index จะได้ไม่ถูกหลบด้วย "A@x" vs "a@x" */
  email: string;
  passwordHash: string;
  currency: string;
  /** user | admin */
  role: string;
  /**
   * ที่อยู่ไฟล์รูปโปรไฟล์ใต้ UPLOAD_DIR — ไม่มี/null = ยังไม่ได้ตั้งรูป
   * (บัญชีที่สมัครก่อนมีฟีเจอร์นี้ไม่มีฟิลด์นี้เลย จึงเป็น optional)
   */
  avatarKey?: string | null;
  /** เวลาที่เปลี่ยนรูปล่าสุด — ใส่ใน URL เป็น ?v= ให้ browser โหลดรูปใหม่แทนของใน cache */
  avatarUpdatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** ใช้ OTP ทำอะไร — แยกกันเพื่อไม่ให้รหัสสมัครเอาไปรีเซ็ตรหัสผ่านได้ */
export type OtpPurpose = "register" | "reset";

/**
 * รหัส OTP ที่ส่งทางอีเมล — หนึ่งอีเมลมีรหัสที่ใช้ได้แค่ตัวเดียวต่อ purpose
 * (ขอใหม่ = เขียนทับตัวเก่า) และ TTL index ลบทิ้งเองเมื่อหมดอายุ
 *
 * เก็บแค่ hash ของรหัส — คนที่อ่านฐานข้อมูลได้ต้องไม่เอารหัสไปใช้ได้ทันที
 */
export interface EmailOtpDoc {
  _id: string;
  email: string;
  purpose: OtpPurpose;
  codeHash: string;
  /** ใส่ผิดไปแล้วกี่ครั้ง — ครบเพดานแล้วรหัสนี้ใช้ไม่ได้อีก ต้องขอใหม่ */
  attempts: number;
  /** ส่งไปแล้วกี่ครั้งในวันนี้ (เวลาไทย) — กันคนยิงขอรหัสรัวๆ ใส่กล่องเมลคนอื่น */
  sendCount: number;
  sendDay: string;
  lastSentAt: Date;
  /** หลังเวลานี้รหัสใช้ไม่ได้ (10 นาทีหลังส่ง) */
  expiresAt: Date;
  /**
   * TTL index ลบแถวทิ้งตอนนี้ — ช้ากว่า expiresAt มาก เพื่อให้ตัวนับ sendCount
   * ยังอยู่ครบวัน ถ้าลบตอนรหัสหมดอายุ คนยิงขอรหัสจะรอ 10 นาทีแล้วเริ่มนับใหม่ได้
   */
  purgeAt: Date;
}

export interface ReceiptDoc {
  _id: string;
  /** เจ้าของ = UserDoc._id — ทุก query ต้องกรองด้วยฟิลด์นี้ ไม่งั้นข้อมูลข้ามคน */
  userId: string;
  storageKey: string;
  fileHash: string;
  /** uploaded | extracted | confirmed | failed */
  status: string;
  blurScore: number | null;
  rawPayload: Record<string, unknown> | null;
  /**
   * ข้อความทั้งใบ — มาจาก Cloud Vision ถ้า OCR ทำงาน ไม่งั้นมาจากที่ AI ถอดเอง
   *
   * ของ OCR เชื่อถือได้กว่าเพราะเป็นตัวอักษรที่อ่านจากพิกเซลจริง ไม่ใช่สิ่งที่โมเดล
   * "จำได้ว่าเห็น" — receipts.service จึงเขียนทับด้วยของ OCR เสมอเมื่อมี
   */
  rawText: string | null;
  aiModel: string | null;
  /** ข้อความดิบจาก Cloud Vision — เก็บแยกไว้เพื่อไม่ให้ปนกับผลของ AI ตอน debug */
  ocrText: string | null;
  /** ความมั่นใจเฉลี่ยของ OCR 0–1 (null = ไม่ได้ทำ OCR หรือทำแล้วไม่รู้คะแนน) */
  ocrQuality: number | null;
  createdAt: Date;
}

export interface TransactionItemDoc {
  lineNo: number | null;
  name: string | null;
  qty: string | null;
  unitPrice: string | null;
  /** ราคาก่อนส่วนลด — null ในรายการเก่าหรือรายการที่ไม่มีส่วนลด */
  grossAmount?: string | null;
  /** ส่วนลดของสินค้านี้ (บวก) */
  discount?: string | null;
  /** ข้อความของส่วนลดตามที่พิมพ์ เช่น "HairJew 20.57%" */
  discountLabel?: string | null;
  /** ราคาสุทธิหลังหักส่วนลด — ใช้รวมยอดรายหมวดและงบ */
  amount: string | null;
  /** ตัวอักษรกำกับราคาบนใบเสร็จ (เช่น N) — prompt สั่งห้ามตัดทิ้ง */
  flag: string | null;
  /**
   * หมวดของของชิ้นนี้ = CategoryDoc._id — null = ยังไม่ได้จัดหมวด
   *
   * เก็บที่ระดับรายการ ไม่ใช่ระดับใบเสร็จ เพราะใบเดียวมักมีของหลายหมวดปนกัน
   * (7-11 ใบเดียวมีทั้งนมและแชมพู) — dashboard จึงสรุปว่าเงินไปกับอะไรได้จริง
   *
   * เก็บ id ไม่ใช่ชื่อ: เปลี่ยนชื่อหมวดแล้วรายการเก่าตามไปด้วย ไม่หลุดออกจากหมวด
   */
  categoryId: string | null;
}

/**
 * หมวดค่าใช้จ่าย — หมวดกลางของระบบ (userId = null) + หมวดที่ผู้ใช้สร้างเอง
 *
 * - หมวดกลางใช้ _id เป็น slug คงที่ ("food") ซึ่ง seed จาก shared/categories.ts ทุกครั้งที่บูต
 * - หมวดของผู้ใช้ใช้ _id เป็น UUID เหมือน document อื่น
 * - ห้ามลบจริง ใช้ isActive = false แทน — รายการเก่าที่ชี้มายังต้องแสดงชื่อหมวดได้
 */
export interface CategoryDoc {
  _id: string;
  /** null = หมวดกลางที่ทุกคนเห็น — มีค่า = เห็นได้เฉพาะเจ้าของ */
  userId: string | null;
  name: string;
  /** หมวดย่อยชี้ไปหมวดหลัก (ลึกได้ชั้นเดียว) — dashboard รวมยอดขึ้นไปที่หมวดหลัก */
  parentId: string | null;
  icon: string | null;
  /** '#RRGGBB' */
  color: string | null;
  sortOrder: number;
  isActive: boolean;
  /** ชื่ออื่นที่ AI หรือข้อมูลเก่าอาจใช้ — ใช้จับคู่ชื่อเป็น id ตอนรับผลจาก AI */
  aliases: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface TransactionDoc {
  _id: string;
  /** เจ้าของ = UserDoc._id — ทุก query ต้องกรองด้วยฟิลด์นี้ ไม่งั้นข้อมูลข้ามคน */
  userId: string;
  receiptId: string | null;
  /**
   * income | expense — ตอนนี้เขียนเป็น "expense" เสมอ เพราะระบบรายรับถูกตัดออกไปก่อน
   *
   * ไม่ลบฟิลด์ทิ้งเพราะข้อมูลเดิมยังมีค่านี้อยู่ และถ้าวันหลังเอารายรับกลับมา
   * จะได้ไม่ต้อง migrate ทั้ง collection — API ไม่รับค่านี้จากผู้ใช้แล้ว
   */
  direction: string;
  merchantName: string | null;
  /**
   * ประเภทร้านของทั้งใบ (ดู shared/merchant-types.ts) — null = ยังไม่ได้จัด
   * คนละแกนกับหมวดสินค้ารายชิ้น: ใช้ทำงบแบบ "ตามประเภทร้าน"
   */
  merchantType?: string | null;
  branch: string | null;
  merchantTaxId: string | null;
  docNumber: string | null;
  /**
   * วันที่บนใบเสร็จ 'YYYY-MM-DD' — เวลาที่เหตุการณ์จริงเกิดขึ้น
   *
   * ใช้ทำรายงาน สรุปยอดรายเดือน งบประมาณ — ทุกอย่างที่ตอบคำถามว่า
   * "เงินก้อนนี้ถูกใช้ไปเมื่อไหร่" ห้ามเอา uploadedAt มาใช้แทนเด็ดขาด เพราะถ่ายใบเก่า
   * เมื่อไหร่ยอดจะไปโผล่ผิดเดือนทันที
   */
  purchasedAt: string;
  /** เวลาบนใบเสร็จ 'HH:MM:SS' (ถ้าใบนั้นพิมพ์มา) */
  purchasedTime: string | null;
  /**
   * เวลาที่ระบบรับรู้รายการนี้ — ใบที่สแกนใช้เวลาที่ "อัปโหลดรูป" ไม่ใช่เวลาที่กดบันทึก
   * ส่วนรายการที่กรอกเองใช้เวลาที่กดบันทึก
   *
   * ใช้เรียงลำดับใน feed, sync, audit, debug, กู้ข้อมูล — ทุกอย่างที่ตอบคำถามว่า
   * "ระบบรู้เรื่องนี้เมื่อไหร่" ไม่เกี่ยวกับยอดเงินรายเดือนเลย
   *
   * ไม่เปลี่ยนตอนแก้ไขรายการ (นั่นคือหน้าที่ของ updatedAt)
   */
  uploadedAt: Date;
  currency: string;
  subtotal: string | null;
  /** ผลรวมส่วนลดท้ายบิล = ผลรวม billDiscounts (เก็บไว้ให้โค้ดที่ใช้ตัวเลขก้อนเดียวทำงานต่อได้) */
  discount: string | null;
  /** ส่วนลดท้ายบิลแยกก้อน: ส่วนลด / สมาชิก / คูปอง / ใช้คะแนน (ดู shared/discounts.ts) */
  billDiscounts?: BillDiscount[];
  serviceCharge: string | null;
  vatRate: string | null;
  vatAmount: string | null;
  total: string;
  /** หมวดของทั้งใบ = CategoryDoc._id — ใช้เฉพาะใบที่ไม่มีรายการย่อย */
  categoryId: string | null;
  paymentMethod: string | null;
  paymentChannel: string | null;
  note: string | null;
  verifiedByUser: boolean;
  items: TransactionItemDoc[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * วงเงินงบต่อหมวดต่อเดือน — 1 document = 1 หมวดใน 1 เดือนของผู้ใช้ 1 คน
 *
 * เก็บแค่ "วงเงิน" ส่วนยอดที่ใช้ไปไม่เก็บ คำนวณสดจาก transactions ทุกครั้ง
 * (ชุดเดียวกับหน้ารายงาน) ตัวเลขสองหน้าจึงไม่มีทางไม่ตรงกัน
 */
export interface BudgetDoc {
  _id: string;
  userId: string;
  /** 'YYYY-MM' */
  month: string;
  /**
   * แกนของงบ — item = ตามหมวดสินค้า (categoryId คือ CategoryDoc._id หมวดหลัก)
   * merchant = ตามประเภทร้าน (categoryId คือ id ใน shared/merchant-types.ts)
   * document เก่าที่ไม่มีฟิลด์นี้ถือเป็น item
   */
  axis?: "item" | "merchant";
  categoryId: string;
  /** วงเงินเป็น string ทศนิยม 2 ตำแหน่ง ตามกติกาเรื่องเงินด้านบน */
  limit: string;
  /**
   * ใช้ทุกเดือน — เดือนหลังจากนี้ที่ไม่มี document ของหมวดนี้ ใช้วงเงินนี้ต่อ (ไม่เขียนลง DB)
   * ดู budgets.service effectiveLimits
   */
  recurring?: boolean;
  /**
   * ผู้ใช้ลบงบของเดือนนี้ — เก็บเป็นตัวกั้นแทนการลบ document ทิ้ง
   * ไม่งั้นงบ "ใช้ทุกเดือน" ของเดือนก่อนจะไหลกลับมาเองทันที
   */
  removed?: boolean;
  createdAt: Date;
  updatedAt: Date;
}
