/**
 * รหัส OTP 6 หลักทางอีเมล — ใช้ยืนยันว่าเป็นเจ้าของอีเมลจริงตอนสมัคร และตอนลืมรหัสผ่าน
 *
 * กติกา:
 * - รหัสมีอายุ 10 นาที ขอใหม่แล้วรหัสเก่าใช้ไม่ได้ทันที (เขียนทับแถวเดิม)
 * - ใส่ผิดได้ 5 ครั้ง เกินนั้นต้องขอรหัสใหม่ — รหัส 6 หลักเดาสุ่มได้ถ้าไม่จำกัด
 * - ขอรหัสซ้ำได้ทุก 60 วินาที และไม่เกิน 5 ครั้งต่ออีเมลต่อวัน กันคนยิงเมลใส่กล่องคนอื่นรัวๆ
 * - เก็บแค่ HMAC ของรหัส ไม่เก็บรหัสจริง
 */
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

import { requireJwtSecret } from "../../config/index.js";
import { emailOtps } from "../../db/client.js";
import type { OtpPurpose } from "../../db/models.js";
import { httpError } from "../../shared/errors.js";
import { sendMail } from "../../shared/mailer.js";
import { thaiDate } from "../../shared/quota.js";

const CODE_TTL_MS = 10 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_DAY = 5;
/** เก็บแถวไว้นานพอให้ตัวนับรายวันยังอยู่ครบวัน แล้วค่อยให้ TTL index ลบ */
const PURGE_AFTER_MS = 26 * 3_600_000;

/** ผูกรหัสกับอีเมลและจุดประสงค์ — รหัสสมัครของคนหนึ่งเอาไปใช้รีเซ็ตรหัสผ่านไม่ได้ */
function hashCode(email: string, purpose: OtpPurpose, code: string): string {
  return createHmac("sha256", requireJwtSecret())
    .update(`${purpose}:${email}:${code}`)
    .digest("hex");
}

function sameHash(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const SUBJECT: Record<OtpPurpose, string> = {
  register: "รหัสยืนยันการสมัคร Pukthong",
  reset: "รหัสตั้งรหัสผ่านใหม่ Pukthong",
};

const INTRO: Record<OtpPurpose, string> = {
  register: "ใช้รหัสนี้เพื่อยืนยันอีเมลและสมัครสมาชิก Pukthong",
  reset: "ใช้รหัสนี้เพื่อตั้งรหัสผ่านใหม่ของบัญชี Pukthong",
};

function otpMail(purpose: OtpPurpose, code: string) {
  const minutes = CODE_TTL_MS / 60_000;
  const outro = "ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร และอย่าบอกรหัสนี้กับใคร";
  return {
    subject: `${SUBJECT[purpose]}: ${code}`,
    text: `${INTRO[purpose]}\n\nรหัสยืนยัน: ${code}\n(ใช้ได้ภายใน ${minutes} นาที)\n\n${outro}`,
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#222">
  <p>${INTRO[purpose]}</p>
  <p style="font-size:30px;font-weight:bold;letter-spacing:8px;margin:20px 0">${code}</p>
  <p>ใช้ได้ภายใน ${minutes} นาที</p>
  <p style="color:#777;font-size:13px">${outro}</p>
</div>`,
  };
}

/**
 * ส่งรหัสใหม่ไปที่อีเมล
 *
 * quiet = เกินเพดานแล้วไม่โยน error แค่ไม่ส่ง — ใช้กับลืมรหัสผ่าน ซึ่งต้องตอบเหมือนกันทุกกรณี
 * ไม่งั้นข้อความ "ขอรหัสถี่เกินไป" จะบอกคนนอกว่าอีเมลนี้มีบัญชีอยู่
 */
export async function sendOtp(
  email: string,
  purpose: OtpPurpose,
  { quiet = false } = {},
): Promise<void> {
  const now = new Date();
  const day = thaiDate();
  const existing = await emailOtps.findOne({ email, purpose });

  if (existing) {
    const waitMs = existing.lastSentAt.getTime() + RESEND_COOLDOWN_MS - now.getTime();
    if (waitMs > 0) {
      if (quiet) return;
      throw httpError(429, `ขอรหัสใหม่ได้อีกครั้งใน ${Math.ceil(waitMs / 1000)} วินาที`);
    }
  }
  const sentToday = existing?.sendDay === day ? existing.sendCount : 0;
  if (sentToday >= MAX_SENDS_PER_DAY) {
    if (quiet) return;
    throw httpError(429, "วันนี้ขอรหัสครบจำนวนแล้ว ลองใหม่พรุ่งนี้");
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");

  // ส่งก่อนบันทึก — ส่งไม่สำเร็จจะได้ไม่เสียโควตาและไม่ติดรอ 60 วินาทีทั้งที่ไม่ได้รับเมล
  try {
    await sendMail({ to: email, ...otpMail(purpose, code) });
  } catch (err) {
    throw httpError(502, "ส่งอีเมลไม่สำเร็จ ลองใหม่อีกครั้ง", err);
  }

  await emailOtps.updateOne(
    { email, purpose },
    {
      $set: {
        codeHash: hashCode(email, purpose, code),
        attempts: 0,
        sendCount: sentToday + 1,
        sendDay: day,
        lastSentAt: now,
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        purgeAt: new Date(now.getTime() + PURGE_AFTER_MS),
      },
      $setOnInsert: { _id: randomUUID() },
    },
    { upsert: true },
  );
}

/**
 * ตรวจรหัส — ถูกแล้วลบทิ้งทันที (ใช้ได้ครั้งเดียว) ผิดก็โยน 400
 *
 * นับครั้งที่ลองแบบ atomic ก่อนเทียบรหัส สองคำขอที่มาพร้อมกันจึงเดาเกินเพดานไม่ได้
 */
export async function consumeOtp(
  email: string,
  purpose: OtpPurpose,
  code: string,
): Promise<void> {
  const now = new Date();
  const doc = await emailOtps.findOneAndUpdate(
    { email, purpose, expiresAt: { $gt: now }, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (!doc) {
    throw httpError(400, "รหัสยืนยันหมดอายุหรือใส่ผิดเกินจำนวนครั้ง กรุณาขอรหัสใหม่");
  }

  if (!sameHash(doc.codeHash, hashCode(email, purpose, code))) {
    const left = MAX_ATTEMPTS - doc.attempts;
    throw httpError(
      400,
      left > 0
        ? `รหัสยืนยันไม่ถูกต้อง (ลองได้อีก ${left} ครั้ง)`
        : "รหัสยืนยันไม่ถูกต้องเกินจำนวนครั้ง กรุณาขอรหัสใหม่",
    );
  }

  // ลบด้วย _id + codeHash — ถ้าระหว่างนี้มีการขอรหัสใหม่ แถวใหม่จะไม่ถูกลบตามไปด้วย
  await emailOtps.deleteOne({ _id: doc._id, codeHash: doc.codeHash });
}
