/** รูปร่างของ body ที่รับจากฟอร์มสมัครสมาชิก / เข้าสู่ระบบ */
import { z } from "zod";

import { emailField, otpField } from "../../shared/zod.js";

const newPasswordField = z
  .string({ required_error: "ต้องระบุรหัสผ่าน" })
  .min(8, "รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร")
  // bcrypt อ่านแค่ 72 ไบต์แรก ส่วนที่เกินถูกตัดทิ้งเงียบๆ — กันไว้ไม่ให้ผู้ใช้เข้าใจผิด
  .max(72, "รหัสผ่านยาวเกิน 72 ตัวอักษร");

export const registerSchema = z.object({
  name: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z
      .string({ required_error: "ต้องระบุชื่อ" })
      .min(1, "ต้องระบุชื่อ")
      .max(100, "ชื่อยาวเกิน 100 ตัวอักษร"),
  ),
  email: emailField,
  password: newPasswordField,
});

export type RegisterInput = z.infer<typeof registerSchema>;

/** ตอนล็อกอินไม่บังคับความยาว — รหัสผิดก็คือผิด ไม่ต้องบอกว่าผิดกฎข้อไหน */
export const loginSchema = z.object({
  email: emailField,
  password: z.string({ required_error: "ต้องระบุรหัสผ่าน" }).min(1, "ต้องระบุรหัสผ่าน"),
});

export type LoginInput = z.infer<typeof loginSchema>;

/** ลืมรหัสผ่าน */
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
