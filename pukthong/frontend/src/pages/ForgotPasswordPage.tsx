/**
 * ลืมรหัสผ่าน: กรอกอีเมล → ได้รหัส 6 หลักทางเมล → กรอกรหัส + รหัสผ่านใหม่ → ล็อกอินให้เลย
 *
 * backend ไม่บอกว่าอีเมลนี้มีบัญชีหรือไม่ (กันคนนอกไล่เช็ครายชื่อ) หน้านี้จึงพาไปขั้นกรอกรหัส
 * เสมอ แล้วเขียนข้อความแบบ "ถ้ามีบัญชี…"
 */
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { AuthBrand, AuthError, AuthField, AuthShell, AuthSubmit } from "../components/AuthShell";
import { OtpField, RESEND_COOLDOWN_S, ResendOtp, useCountdown } from "../components/OtpField";
import { STUDENT_EMAIL_DOMAIN, requestPasswordReset } from "../api";
import { useAuth } from "../auth";

export default function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // หน้า login ส่งอีเมลที่พิมพ์ค้างไว้มาให้ จะได้ไม่ต้องพิมพ์ซ้ำ
  const initialEmail = (location.state as { email?: string } | null)?.email ?? "";

  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [resendIn, setResendIn] = useCountdown();

  async function run(task: () => Promise<void>) {
    setError("");
    setPending(true);
    try {
      await task();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function sendCode() {
    await requestPasswordReset(email);
    setResendIn(RESEND_COOLDOWN_S);
  }

  function onSubmitEmail(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      await sendCode();
      setOtp("");
      setStep("reset");
    });
  }

  function onSubmitReset(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      return;
    }
    void run(async () => {
      await resetPassword(email, otp, password);
      navigate("/", { replace: true });
    });
  }

  if (step === "reset") {
    return (
      <AuthShell>
        <AuthBrand
          tagline={
            <>
              ถ้า <span className="font-semibold text-ink">{email}</span> มีบัญชีอยู่
              <br />
              เราได้ส่งรหัสยืนยัน 6 หลักไปที่อีเมลนี้แล้ว
            </>
          }
        />
        <form onSubmit={onSubmitReset} className="flex flex-col gap-3">
          <OtpField value={otp} onChange={setOtp} />
          <AuthField
            label="รหัสผ่านใหม่"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            placeholder="อย่างน้อย 8 ตัวอักษร"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <AuthField
            label="ยืนยันรหัสผ่านใหม่"
            type="password"
            autoComplete="new-password"
            required
            placeholder="พิมพ์รหัสผ่านอีกครั้ง"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          {error && <AuthError message={error} />}
          <AuthSubmit pending={pending} pendingLabel="กำลังบันทึก…">
            ตั้งรหัสผ่านใหม่
          </AuthSubmit>
        </form>
        <div className="mt-5 flex flex-col gap-3">
          <ResendOtp
            secondsLeft={resendIn}
            pending={pending}
            onResend={() => void run(sendCode)}
          />
          <button
            type="button"
            onClick={() => {
              setError("");
              setStep("email");
            }}
            className="text-center text-xs font-semibold text-ink/55"
          >
            ← เปลี่ยนอีเมล
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthBrand tagline="กรอกอีเมลที่ใช้สมัคร เราจะส่งรหัสสำหรับตั้งรหัสผ่านใหม่ให้" />
      <form onSubmit={onSubmitEmail} className="flex flex-col gap-3">
        <AuthField
          label="อีเมล"
          type="email"
          autoComplete="email"
          required
          placeholder={`yourname@${STUDENT_EMAIL_DOMAIN}`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {error && <AuthError message={error} />}
        <AuthSubmit pending={pending} pendingLabel="กำลังส่งรหัส…">
          ส่งรหัสยืนยัน
        </AuthSubmit>
      </form>
      <p className="mt-7 text-center text-xs text-ink/55">
        นึกรหัสผ่านออกแล้ว?{" "}
        <Link to="/login" className="font-semibold text-stamp">
          เข้าสู่ระบบ
        </Link>
      </p>
    </AuthShell>
  );
}
