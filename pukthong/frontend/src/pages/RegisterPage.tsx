import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import {
  AuthBrand,
  AuthCheckbox,
  AuthError,
  AuthField,
  AuthShell,
  AuthSubmit,
} from "../components/AuthShell";
import { OtpField, RESEND_COOLDOWN_S, ResendOtp, useCountdown } from "../components/OtpField";
import { TermsPrivacyModal, type TermsSection } from "../components/TermsPrivacyModal";
import { STUDENT_EMAIL_DOMAIN, requestRegisterOtp } from "../api";
import { useAuth } from "../auth";

/** วันนี้ตามเวลาเครื่อง (YYYY-MM-DD) — ไม่ใช้ toISOString เพราะเป็น UTC ช่วงเช้าจะได้วันเมื่อวาน */
function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  // "ชื่อผู้ใช้" ในดีไซน์ใหม่ ส่งไป backend เป็นช่อง name เดิม — backend ยังไม่มีคอลัมน์
  // username แยกต่างหาก เปลี่ยนแค่ label/placeholder ฝั่งนี้
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  /**
   * วันเกิด (YYYY-MM-DD จาก <input type="date">) — เก็บไว้ในฟอร์มเฉยๆ ก่อน
   * ⚠️ ยังไม่ส่งไป backend: ตาราง users และ /api/auth/register ยังไม่มีคอลัมน์นี้
   * ตอนต่อจริง ต้องเพิ่ม birthdate ใน payload ของ registerAccount() ใน api.ts ด้วย
   */
  const [birthdate, setBirthdate] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  /** หัวข้อที่เปิดอ่านอยู่ — null = ปิดป๊อปอัพ */
  const [termsOpen, setTermsOpen] = useState<TermsSection | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  /**
   * สมัคร 2 ขั้น: กรอกฟอร์ม → ได้รหัสทางอีเมล → กรอกรหัสแล้วค่อยสร้างบัญชีจริง
   * ข้อมูลในฟอร์มอยู่ใน state ของหน้านี้ กด "แก้ไขข้อมูล" กลับมาแล้วไม่หาย
   */
  const [step, setStep] = useState<"form" | "otp">("form");
  const [otp, setOtp] = useState("");
  const [resendIn, setResendIn] = useCountdown();

  async function sendCode() {
    await requestRegisterOtp(email);
    setResendIn(RESEND_COOLDOWN_S);
  }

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

  function onSubmitForm(e: React.FormEvent) {
    e.preventDefault();
    // เช็คตรงนี้เพราะ backend ไม่รู้จักช่อง "ยืนยันรหัสผ่าน" (เป็นเรื่องของฟอร์มล้วนๆ)
    if (password !== confirm) {
      setError("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      return;
    }
    // บอกก่อนส่ง จะได้ไม่ต้องรอ backend — backend ก็เช็คซ้ำอยู่ดี
    if (!email.trim().toLowerCase().endsWith(`@${STUDENT_EMAIL_DOMAIN}`)) {
      setError(`ต้องใช้อีเมลนักศึกษา @${STUDENT_EMAIL_DOMAIN} ในการสมัคร`);
      return;
    }
    void run(async () => {
      await sendCode();
      setOtp("");
      setStep("otp");
    });
  }

  function onSubmitOtp(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      // สมัครแล้วได้ token มาเลย ไม่ต้องให้กรอกซ้ำเพื่อเข้าสู่ระบบ
      await register(name, email, password, otp);
      navigate("/", { replace: true });
    });
  }

  if (step === "otp") {
    return (
      <AuthShell>
        <AuthBrand
          tagline={
            <>
              เราส่งรหัสยืนยัน 6 หลักไปที่
              <br />
              <span className="font-semibold text-ink">{email}</span>
            </>
          }
        />
        <form onSubmit={onSubmitOtp} className="flex flex-col gap-3">
          <OtpField value={otp} onChange={setOtp} />
          {error && <AuthError message={error} />}
          <AuthSubmit pending={pending} pendingLabel="กำลังสมัคร…">
            ยืนยันและสมัครสมาชิก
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
              setStep("form");
            }}
            className="text-center text-xs font-semibold text-ink/55"
          >
            ← แก้ไขข้อมูล / เปลี่ยนอีเมล
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthBrand tagline="สร้างบัญชีเพื่อเก็บใบเสร็จของคุณไว้ที่เดียว" />

      <form onSubmit={onSubmitForm} className="flex flex-col gap-3">
        <AuthField
          label="ชื่อผู้ใช้"
          autoComplete="username"
          required
          maxLength={100}
          placeholder="username"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <AuthField
          label={`อีเมลนักศึกษา (@${STUDENT_EMAIL_DOMAIN})`}
          type="email"
          autoComplete="email"
          required
          placeholder={`yourname@${STUDENT_EMAIL_DOMAIN}`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {/*
          type="date" = มือถือเปิดตัวเลือกวันของเครื่องให้เอง (Android เป็นปฏิทิน, iPhone เป็นวงล้อ)
          และแสดงปี พ.ศ. ถ้าเครื่องตั้งปฏิทินพุทธไว้ ค่าที่ได้เป็น YYYY-MM-DD (ค.ศ.) เสมอ
          min-h กันช่องยุบบน iOS ตอนยังไม่เลือกวัน (iOS ไม่แสดง placeholder ให้ช่องวันที่)
        */}
        <AuthField
          label="วันเดือนปีเกิด"
          type="date"
          required
          min="1900-01-01"
          max={todayLocal()}
          value={birthdate}
          onChange={(e) => setBirthdate(e.target.value)}
          className="min-h-[42px] appearance-none text-left [&::-webkit-date-and-time-value]:text-left"
        />
        <AuthField
          label="รหัสผ่าน"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="อย่างน้อย 8 ตัวอักษร"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <AuthField
          label="ยืนยันรหัสผ่าน"
          type="password"
          autoComplete="new-password"
          required
          placeholder="พิมพ์รหัสผ่านอีกครั้ง"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />

        <AuthCheckbox checked={acceptedTerms} onChange={setAcceptedTerms}>
          ยอมรับ
          <TermsLink onClick={() => setTermsOpen("terms")}>ข้อตกลงการใช้งาน</TermsLink>
          และ
          <TermsLink onClick={() => setTermsOpen("privacy")}>นโยบายความเป็นส่วนตัว</TermsLink>
        </AuthCheckbox>

        {error && <AuthError message={error} />}
        <AuthSubmit pending={pending} pendingLabel="กำลังส่งรหัสยืนยัน…">
          สมัครสมาชิก
        </AuthSubmit>
      </form>

      <p className="mt-7 text-center text-xs text-ink/55">
        มีบัญชีแล้ว?{" "}
        <Link to="/login" className="font-semibold text-stamp">
          เข้าสู่ระบบ
        </Link>
      </p>

      {termsOpen && (
        <TermsPrivacyModal
          section={termsOpen}
          onClose={() => setTermsOpen(null)}
          onAccept={() => {
            setAcceptedTerms(true);
            setTermsOpen(null);
          }}
        />
      )}
    </AuthShell>
  );
}

/**
 * คำที่กดเปิดป๊อปอัพได้ในประโยค checkbox — ต้องเป็น type="button" ไม่งั้นจะ submit ฟอร์ม
 * และอยู่ใน <label> ได้โดยไม่ติ๊ก checkbox เพราะ browser ไม่ส่งคลิกปุ่มต่อให้ label
 */
function TermsLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mx-0.5 rounded font-medium text-stamp underline decoration-stamp/40 underline-offset-2 hover:decoration-stamp focus:outline-none focus-visible:ring-1 focus-visible:ring-stamp"
    >
      {children}
    </button>
  );
}