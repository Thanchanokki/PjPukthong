/**
 * ตรรกะของบัญชีผู้ใช้ — controller ไม่ต้องรู้ว่าข้อมูลถูกเก็บที่ไหนหรือกันซ้ำอย่างไร
 *
 * ทุกฟังก์ชันที่นี่โยน httpError() ตรงๆ เพราะข้อความ error เป็นส่วนหนึ่งของ
 * ตรรกะ (เช่น "อีเมลหรือรหัสผ่านไม่ถูกต้อง" ที่ตั้งใจไม่แยกสองกรณี)
 */
import { randomUUID } from "node:crypto";

import { users } from "../../db/client.js";
import type { UserDoc } from "../../db/models.js";
import { httpError } from "../../shared/errors.js";
import {
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type UpdateProfileInput,
  allowedEmailMessage,
  isAllowedEmail,
} from "./auth.schema.js";
import { hashPassword, signToken, verifyPassword } from "./auth.security.js";
import { loadAvatar, saveAvatar } from "./avatar.storage.js";
import { consumeOtp, sendOtp } from "./otp.service.js";

/** MongoDB คืนรหัสนี้เมื่อค่าชน unique index */
const DUPLICATE_KEY = 11000;

/**
 * ขั้นแรกของการสมัคร: ส่ง OTP ไปที่อีเมล
 *
 * บอกตรงๆ ว่าอีเมลถูกใช้แล้ว (เหมือนที่ register เคยบอกอยู่) ไม่งั้นคนที่มีบัญชีแล้ว
 * จะรอรหัสที่สมัครไม่ได้อยู่ฟรีๆ — ทางที่ถูกของเขาคือ "ลืมรหัสผ่าน"
 */
export async function requestRegisterOtp(email: string): Promise<void> {
  if (await users.findOne({ email })) {
    throw httpError(409, "อีเมลนี้ถูกใช้ไปแล้ว หากลืมรหัสผ่านให้กด \"ลืมรหัสผ่าน\" ที่หน้าเข้าสู่ระบบ");
  }
  await sendOtp(email, "register");
}

/**
 * สมัครสมาชิก — สำเร็จแล้วคืน token มาเลย ไม่ต้องให้ผู้ใช้กรอกรหัสผ่านซ้ำเพื่อล็อกอิน
 * (ของเดิมคืนแค่ข้อมูล user จึงต้องล็อกอินอีกรอบ)
 */
export async function register(input: RegisterInput) {
  const { name, email, password, otp } = input;

  // เช็คก่อนเพื่อให้ได้ข้อความไทยที่ตรงประเด็น ส่วน unique index ด้านล่างคือกันซ้ำจริง
  // และเช็คก่อนใช้ OTP — ไม่ให้รหัสถูกเผาทิ้งทั้งที่สมัครไม่ได้อยู่แล้ว
  if (await users.findOne({ email })) {
    throw httpError(409, "อีเมลนี้ถูกใช้ไปแล้ว");
  }
  await consumeOtp(email, "register", otp);

  const now = new Date();
  const doc: UserDoc = {
    _id: randomUUID(),
    name,
    email,
    passwordHash: await hashPassword(password),
    currency: "THB",
    role: "user",
    createdAt: now,
    updatedAt: now,
  };

  try {
    await users.insertOne(doc);
  } catch (err) {
    // สองคำขอที่มาพร้อมกันผ่าน findOne ข้างบนไปได้ทั้งคู่ — unique index จับที่นี่
    if ((err as { code?: number }).code === DUPLICATE_KEY) {
      throw httpError(409, "อีเมลนี้ถูกใช้ไปแล้ว", err);
    }
    throw err;
  }

  return { token: signToken(doc._id), user: doc };
}

export async function login(input: LoginInput) {
  const { email, password } = input;

  /**
   * ข้อความเดียวกันทั้งกรณี "ไม่มีอีเมลนี้" และ "รหัสผ่านผิด" โดยตั้งใจ
   * ถ้าแยกข้อความ คนนอกจะไล่เดาได้ว่าอีเมลไหนมีบัญชีอยู่ในระบบ
   */
  const user = await users.findOne({ email });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw httpError(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
  }

  return { token: signToken(user._id), user };
}

/**
 * ลืมรหัสผ่าน: ส่ง OTP ถ้ามีบัญชีนี้ — ผลลัพธ์ที่ผู้เรียกเห็นต้องเหมือนกันทุกกรณี
 * จึงไม่ await การส่งเมล (เวลาตอบกลับจะได้ไม่ฟ้องว่ามีบัญชี) และกลืน error ทิ้งหลัง log
 */
export function requestPasswordReset(email: string, log: (err: unknown) => void): void {
  void (async () => {
    if (!(await users.findOne({ email }))) return;
    await sendOtp(email, "reset", { quiet: true });
  })().catch(log);
}

/** ตั้งรหัสผ่านใหม่ด้วย OTP — สำเร็จแล้วล็อกอินให้เลย */
export async function resetPassword(input: ResetPasswordInput) {
  const { email, otp, password } = input;
  // ไม่มีบัญชี = ไม่มีแถว OTP อยู่แล้ว consumeOtp จะตอบ "รหัสหมดอายุ" เหมือนกรณีอื่น
  await consumeOtp(email, "reset", otp);

  const user = await users.findOneAndUpdate(
    { email },
    { $set: { passwordHash: await hashPassword(password), updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!user) throw httpError(400, "รหัสยืนยันหมดอายุหรือใส่ผิดเกินจำนวนครั้ง กรุณาขอรหัสใหม่");

  return { token: signToken(user._id), user };
}

export async function getById(userId: string): Promise<UserDoc> {
  const user = await users.findOne({ _id: userId });
  // token ยังไม่หมดอายุ แต่บัญชีถูกลบไปแล้ว
  if (!user) throw httpError(401, "ไม่พบบัญชีผู้ใช้นี้");
  return user;
}

/** แก้ชื่อ/อีเมลของตัวเอง — คืน document หลังแก้ เพื่อให้ตอบค่าใหม่กลับไปได้ทันที */
export async function updateProfile(
  userId: string,
  input: UpdateProfileInput,
): Promise<UserDoc> {
  const changes: Partial<UserDoc> = {};
  if (input.name !== undefined) changes.name = input.name;
  if (input.email !== undefined) {
    // ฟอร์มส่งอีเมลมาทุกครั้งแม้ไม่ได้แก้ — บัญชีเก่าที่ไม่ใช่ kkumail ต้องแก้ชื่อได้ต่อ
    // จึงบังคับโดเมนเฉพาะตอนเปลี่ยนเป็นอีเมลใหม่
    const current = await getById(userId);
    if (input.email !== current.email && !isAllowedEmail(input.email)) {
      throw httpError(400, allowedEmailMessage());
    }
    // อีเมลเดิมของตัวเองไม่นับว่าซ้ำ
    if (await users.findOne({ email: input.email, _id: { $ne: userId } })) {
      throw httpError(409, "อีเมลนี้ถูกใช้แล้ว");
    }
    changes.email = input.email;
  }
  if (Object.keys(changes).length === 0) return getById(userId);

  try {
    const updated = await users.findOneAndUpdate(
      { _id: userId },
      { $set: { ...changes, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!updated) throw httpError(401, "ไม่พบบัญชีผู้ใช้นี้");
    return updated;
  } catch (err) {
    // มีคนเอาอีเมลนี้ไปตัดหน้าระหว่าง findOne ข้างบนกับตอนเขียน — unique index จับที่นี่
    if ((err as { code?: number }).code === DUPLICATE_KEY) {
      throw httpError(409, "อีเมลนี้ถูกใช้แล้ว", err);
    }
    throw err;
  }
}

export async function setAvatar(userId: string, raw: Buffer): Promise<UserDoc> {
  // เช็คบัญชีก่อนเขียนไฟล์ — token ของบัญชีที่ถูกลบไปแล้วไม่ควรทิ้งไฟล์ค้างไว้
  await getById(userId);
  const key = await saveAvatar(userId, raw);
  const now = new Date();
  const updated = await users.findOneAndUpdate(
    { _id: userId },
    { $set: { avatarKey: key, avatarUpdatedAt: now, updatedAt: now } },
    { returnDocument: "after" },
  );
  if (!updated) throw httpError(401, "ไม่พบบัญชีผู้ใช้นี้");
  return updated;
}

export async function readAvatar(userId: string): Promise<Buffer> {
  const user = await getById(userId);
  if (!user.avatarKey) throw httpError(404, "ยังไม่ได้ตั้งรูปโปรไฟล์");
  return loadAvatar(user.avatarKey);
}
