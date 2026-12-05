/**
 * ช่องกรอกรหัส OTP 6 หลัก + ปุ่มขอรหัสใหม่ — ใช้ร่วมกันระหว่างหน้าสมัครกับหน้าลืมรหัสผ่าน
 */
import { useEffect, useState } from "react";

/** ต้องตรงกับ RESEND_COOLDOWN_MS ใน backend/src/modules/auth/otp.service.ts */
export const RESEND_COOLDOWN_S = 60;

export function OtpField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-ink/60">รหัสยืนยัน 6 หลัก</span>
      <input
        // one-time-code = iOS/Android เสนอรหัสจากเมล/SMS ให้กดเติมได้
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="\d{6}"
        title="ตัวเลข 6 หลัก"
        maxLength={6}
        required
        autoFocus
        placeholder="••••••"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="rounded-lg border border-kraft bg-white px-3 py-2.5 text-center text-xl font-semibold tracking-[0.5em] text-ink placeholder:text-ink/25 focus:border-stamp focus:outline-none focus:ring-1 focus:ring-stamp"
      />
    </label>
  );
}

/** นับถอยหลังวินาที — set(n) เพื่อเริ่มนับใหม่ */
export function useCountdown(initial = 0) {
  const [left, setLeft] = useState(initial);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft] as const;
}

/** ปุ่มขอรหัสใหม่ — กดไม่ได้ระหว่างนับถอยหลัง (backend ก็ปฏิเสธอยู่แล้ว แต่บอกผู้ใช้ก่อนดีกว่า) */
export function ResendOtp({
  secondsLeft,
  pending,
  onResend,
}: {
  secondsLeft: number;
  pending: boolean;
  onResend: () => void;
}) {
  return (
    <p className="text-center text-xs text-ink/55">
      ไม่ได้รับรหัส? ตรวจในอีเมลขยะ (Junk) ด้วย หรือ{" "}
      {secondsLeft > 0 ? (
        <span>ขอรหัสใหม่ได้ใน {secondsLeft} วินาที</span>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={onResend}
          className="font-semibold text-stamp disabled:opacity-60"
        >
          {pending ? "กำลังส่ง…" : "ส่งรหัสอีกครั้ง"}
        </button>
      )}
    </p>
  );
}
