/**
 * สถานะการล็อกอินของทั้งแอป (แนวเดียวกับ frontend/src/auth.tsx)
 *
 * เปิดแอป → อ่าน token จาก Keychain → ถามโปรไฟล์จาก backend
 * token หมดอายุ (backend ตอบ 401) → api.ts ล้าง token แล้วเรียก signOut ที่นี่
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import {
  type AuthResult,
  type AuthUser,
  clearToken,
  fetchMe,
  loadToken,
  loginAccount,
  registerAccount,
  saveToken,
  setUnauthorizedHandler,
} from "./api";

type AuthValue = {
  user: AuthUser | null;
  /** true = ยังอ่าน token / เช็คกับ backend ไม่เสร็จ ห้ามเพิ่งเด้งไปหน้า login */
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  // undefined = ยังอ่าน Keychain ไม่เสร็จ, null = ไม่มี token
  const [token, setTokenState] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    loadToken().then(setTokenState);
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: fetchMe,
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
  });

  const signOut = useCallback(async () => {
    await clearToken();
    // ล้าง state ก่อน cache ไม่งั้น ["me"] อาจถูกยิงซ้ำด้วย token ที่เพิ่งลบ
    setTokenState(null);
    // ล้างทั้งก้อน ไม่งั้นรายการของคนก่อนค้างให้คนถัดไปเห็น
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const apply = useCallback(
    async (result: AuthResult) => {
      await saveToken(result.token);
      qc.setQueryData(["me"], result.user);
      setTokenState(result.token);
    },
    [qc],
  );

  const value = useMemo<AuthValue>(
    () => ({
      user: token ? (data ?? null) : null,
      isLoading: token === undefined || (Boolean(token) && isLoading),
      login: async (email, password) => apply(await loginAccount(email, password)),
      register: async (name, email, password) =>
        apply(await registerAccount(name, email, password)),
      logout: signOut,
    }),
    [apply, data, isLoading, signOut, token],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth ต้องอยู่ภายใน <AuthProvider>");
  return ctx;
}
