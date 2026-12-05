/**
 * ส่งอีเมลผ่าน SMTP — ตอนนี้ใช้ส่งรหัส OTP อย่างเดียว
 *
 * ยังไม่ตั้ง SMTP_HOST = ไม่ส่งจริง แต่พิมพ์เนื้อหาลง log ของ backend แทน
 * เพื่อให้ทดสอบสมัคร/ลืมรหัสผ่านในเครื่องได้โดยไม่ต้องมีบัญชีส่งเมล
 * (/api/health บอก mail_configured: false ให้รู้ว่ายังอยู่ในโหมดนี้)
 */
import nodemailer, { type Transporter } from "nodemailer";

import { settings } from "../config/index.js";

export const mailConfigured = () => Boolean(settings.smtpHost);

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  transporter ??= nodemailer.createTransport({
    host: settings.smtpHost,
    port: settings.smtpPort,
    // 465 = TLS ตั้งแต่ต้น, 587 = เริ่มแบบธรรมดาแล้วอัปเป็น TLS (STARTTLS) — nodemailer จัดการให้
    secure: settings.smtpPort === 465,
    auth: settings.smtpUser
      ? { user: settings.smtpUser, pass: settings.smtpPass }
      : undefined,
  });
  return transporter;
}

export async function sendMail(msg: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  if (!mailConfigured()) {
    console.warn(
      `\n[mail] ยังไม่ได้ตั้ง SMTP_HOST — ไม่ได้ส่งจริง\n  ถึง: ${msg.to}\n  เรื่อง: ${msg.subject}\n  ${msg.text}\n`,
    );
    return;
  }
  await getTransporter().sendMail({
    from: settings.mailFrom || settings.smtpUser,
    ...msg,
  });
}
