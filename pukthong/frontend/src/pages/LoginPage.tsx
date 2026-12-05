import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import {
  AuthBrand,
  AuthError,
  AuthField,
  AuthShell,
  AuthSubmit,
} from "../components/AuthShell";
import { STUDENT_EMAIL_DOMAIN } from "../api";
import { useAuth } from "../auth";

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // ถูกเด้งมาจากหน้าที่ต้องล็อกอิน — ล็อกอินเสร็จพากลับไปหน้าเดิม
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [showEmailHelp, setShowEmailHelp] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setPending(true);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setPending(false);
    }
  }

  return (
    <AuthShell>
      <AuthBrand
        tagline={
          <>
            สแกนใบเสร็จ บันทึกรายจ่าย
            <br />
            ง่ายในไม่กี่วินาที
          </>
        }
      />

      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <AuthField
          label="อีเมล"
          type="email"
          autoComplete="email"
          required
          placeholder={`yourname@${STUDENT_EMAIL_DOMAIN}`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <AuthField
          label="รหัสผ่าน"
          type="password"
          autoComplete="current-password"
          required
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="-mt-1 flex justify-between text-xs">
          <button
            type="button"
            onClick={() => setShowEmailHelp((v) => !v)}
            className="font-medium text-ink/55"
          >
            ลืมอีเมล?
          </button>
          <Link
            to="/forgot-password"
            // ส่งอีเมลที่พิมพ์ค้างไว้ไปด้วย จะได้ไม่ต้องพิมพ์ซ้ำ
            state={{ email }}
            className="font-semibold text-stamp"
          >
            ลืมรหัสผ่าน?
          </Link>
        </div>
        {showEmailHelp && (
          // ไม่มีระบบค้นหาอีเมลจากชื่อโดยตั้งใจ — ถ้ามี คนนอกจะไล่เช็คได้ว่าใครมีบัญชีบ้าง
          <div className="rounded-lg border border-kraft bg-white px-3 py-2.5 text-xs leading-relaxed text-ink/70">
            บัญชีสมัครด้วย<b>อีเมลนักศึกษา @{STUDENT_EMAIL_DOMAIN}</b> ของคุณ
            <br />
            ถ้ายังไม่แน่ใจ ลองค้นคำว่า <b>Pukthong</b> ในกล่องจดหมาย {STUDENT_EMAIL_DOMAIN}{" "}
            จะเจอเมลรหัสยืนยันตอนสมัคร
          </div>
        )}
        {error && <AuthError message={error} />}
        <AuthSubmit pending={pending} pendingLabel="กำลังเข้าสู่ระบบ…">
          เข้าสู่ระบบ
        </AuthSubmit>
      </form>

      <p className="mt-7 text-center text-xs text-ink/55">
        ยังไม่มีบัญชี?{" "}
        <Link to="/register" className="font-semibold text-stamp">
          สมัครสมาชิก
        </Link>
      </p>
    </AuthShell>
  );
}