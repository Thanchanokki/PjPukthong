/** รูปร่างของ body ที่รับจากฟอร์มสมัครสมาชิก / เข้าสู่ระบบ */
import { z } from "zod";

import { settings } from "../../config/index.js";
import { emailField, otpField } from "../../shared/zod.js";

/** อีเมลอยู่ในโดเมนที่เปิดให้สมัครไหม (ALLOWED_EMAIL_DOMAINS) — รับค่าที่ normalize แล้ว */
export function isAllowedEmail(email: string): boolean {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return settings.allowedEmailDomains.includes(domain);
}

export const allowedEmailMessage = () =>
  `ต้องใช้อีเมล ${settings.allowedEmailDomains.map((d) => "@" + d).join(" หรือ ")} ของมหาวิทยาลัย`;

/** อีเมลสำหรับสมัคร — ต้องเป็นโดเมนนักศึกษา */
const studentEmailField = emailField.refine(isAllowedEmail, {
  message: allowedEmailMessage(),
});

const newPasswordField = z
  .string({ required_error: "ต้องระบุรหัสผ่าน" })
  .min(8, "รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร")
  // bcrypt อ่านแค่ 72 ไบต์แรก ส่วนที่เกินถูกตัดทิ้งเงียบๆ — กันไว้ไม่ให้ผู้ใช้เข้าใจผิด
  .max(72, "รหัสผ่านยาวเกิน 72 ตัวอักษร");

/** ขั้นแรกของการสมัคร — ขอรหัส OTP ไปที่อีเมล */
export const registerOtpSchema = z.object({ email: studentEmailField });

export const registerSchema = z.object({
  name: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z
      .string({ required_error: "ต้องระบุชื่อ" })
      .min(1, "ต้องระบุชื่อ")
      .max(100, "ชื่อยาวเกิน 100 ตัวอักษร"),
  ),
  email: studentEmailField,
  password: newPasswordField,
  /** รหัสที่ได้ทางอีเมลจาก /api/auth/register/otp — พิสูจน์ว่าเป็นเจ้าของอีเมลจริง */
  otp: otpField,
});

export type RegisterInput = z.infer<typeof registerSchema>;

/** ตอนล็อกอินไม่บังคับความยาว — รหัสผิดก็คือผิด ไม่ต้องบอกว่าผิดกฎข้อไหน */
export const loginSchema = z.object({
  email: emailField,
  password: z.string({ required_error: "ต้องระบุรหัสผ่าน" }).min(1, "ต้องระบุรหัสผ่าน"),
});

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * ลืมรหัสผ่าน — ไม่บังคับโดเมน เพราะบัญชีเก่าที่ไม่ใช่ kkumail ก็ต้องกู้รหัสได้
 */
export const forgotPasswordSchema = z.object({ email: emailField });

export const resetPasswordSchema = z.object({
  email: emailField,
  otp: otpField,
  password: newPasswordField,
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/**
 * แก้โปรไฟล์ — ส่งมาเฉพาะฟิลด์ที่จะแก้ก็ได้ ฟิลด์ที่ไม่ส่งมาไม่ถูกแตะ
 * (ชื่อใช้กติกาเดียวกับตอนสมัคร อีเมลผ่าน emailField เหมือนกัน — ตัดช่องว่าง+ตัวเล็ก)
 */
export const updateProfileSchema = z.object({
  name: registerSchema.shape.name.optional(),
  email: emailField.optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
