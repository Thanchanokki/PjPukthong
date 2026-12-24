/**
 * คุยกับ backend ตัวเดียวกับเว็บ (pukthong/backend) — ชนิดข้อมูลคัดลอกมาจาก
 * frontend/src/api.ts เฉพาะส่วนที่แอปใช้ ถ้า backend เปลี่ยนรูปแบบข้อมูล ต้องแก้ทั้งสองที่
 *
 * ต่างจากเว็บตรงที่เก็บ token:
 * เว็บใช้ localStorage ส่วนแอปใช้ SecureStore (Keychain ของ iPhone) ซึ่งเข้ารหัสไว้
 * แต่ SecureStore อ่านแบบ async จึงถือสำเนาไว้ในหน่วยความจำด้วย ให้ใส่ header ได้ทันที
 */
import * as SecureStore from "expo-secure-store";

export const API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? "";

const TOKEN_KEY = "pukthong_token";
let token: string | null = null;

/** เรียกครั้งเดียวตอนเปิดแอป ก่อนยิง request ใดๆ */
export async function loadToken(): Promise<string | null> {
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return token;
}

export async function saveToken(value: string): Promise<void> {
  token = value;
  await SecureStore.setItemAsync(TOKEN_KEY, value);
}

export async function clearToken(): Promise<void> {
  token = null;
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

/** auth.tsx ตั้งไว้ — ให้ backend ตอบ 401 แล้วพาออกจากระบบได้ */
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

/**
 * ยิง request แล้วแปลง error ให้เป็นข้อความภาษาไทยจาก backend
 * fetch พังเลย (ต่อ backend ไม่ได้) = ข้อความบอกให้เช็ค Wi-Fi แทน "Network request failed"
 */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new Error(
      `ต่อเซิร์ฟเวอร์ไม่ได้ (${API_BASE || "ยังไม่ได้ตั้ง EXPO_PUBLIC_API_BASE"}) — เช็คว่า backend เปิดอยู่ และมือถือต่อ Wi-Fi เดียวกับ Mac`,
    );
  }
  if (!res.ok) {
    // เคยมี token แล้วโดน 401 = session หมดอายุ (ถ้ายังไม่มี token คือกรอกรหัสผิด)
    if (res.status === 401 && token) {
      await clearToken();
      onUnauthorized?.();
    }
    let detail = `เกิดข้อผิดพลาด (HTTP ${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
    } catch {
      /* ตอบกลับไม่ใช่ JSON — ใช้ข้อความ default */
    }
    throw new Error(detail);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: authHeaders({ "Content-Type": "application/json" }),
  body: JSON.stringify(body),
});

// ---------------------------------------------------------------- ชนิดข้อมูล

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  currency: string;
  role: string;
  avatar_url: string | null;
};

export type AuthResult = { token: string; user: AuthUser };

export type Category = {
  id: string;
  name: string;
  parent_id: string | null;
  icon: string | null;
  color: string | null;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
};

export type LineItem = {
  qty: string | null;
  name: string | null;
  unit_price: string | null;
  gross_amount?: string | null;
  discount?: string | null;
  amount: string | null;
  flag: string | null;
  category_guess?: string | null;
  category_id?: string | null;
};

export type ReceiptDraft = {
  merchant_name: string | null;
  merchant_type: string | null;
  branch: string | null;
  merchant_tax_id: string | null;
  doc_number: string | null;
  issued_at: string | null;
  issued_time: string | null;
  line_items: LineItem[];
  subtotal: string | null;
  service_charge: string | null;
  vat_rate: string | null;
  vat_amount: string | null;
  total: string | null;
  payment_method: string | null;
  payment_channel: string | null;
};

export type DuplicateInfo = {
  transaction_id: string;
  merchant_name: string | null;
  purchased_at: string;
  total: string;
  reason: string;
};

export type UploadResult = {
  receipt_id: string;
  blurry: boolean;
  saved_as: DuplicateInfo | null;
};

export type ExtractResult = {
  receipt_id: string;
  draft: ReceiptDraft;
  unsupported: { kind: string; title: string; message: string } | null;
  duplicate_of: DuplicateInfo | null;
};

export type Transaction = {
  id: string;
  merchant_name: string | null;
  purchased_at: string;
  total: string;
  category: string | null;
  category_root: string;
};

export type Monthly = {
  month: string;
  expense_total: string;
  transaction_count: number;
  by_category: { category_id: string; category: string; total: string; count: number }[];
  transactions: Transaction[];
};

// ---------------------------------------------------------------- บัญชี

export const loginAccount = (email: string, password: string) =>
  request<AuthResult>("/api/auth/login", json("POST", { email, password }));

export const registerAccount = (name: string, email: string, password: string) =>
  request<AuthResult>("/api/auth/register", json("POST", { name, email, password }));

export const fetchMe = () => request<AuthUser>("/api/auth/me", { headers: authHeaders() });

// ---------------------------------------------------------------- รายจ่าย

/** month = 'YYYY-MM' นับตามวันที่บนใบเสร็จ (แบบเดียวกับหน้าแรกของเว็บ) */
export const fetchMonthly = (month: string) =>
  request<Monthly>(`/api/transactions?month=${encodeURIComponent(month)}&by=purchased`, {
    headers: authHeaders(),
  });

export const fetchCategories = () =>
  request<Category[]>("/api/categories", { headers: authHeaders() });

export const createTransaction = (payload: unknown) =>
  request<Transaction>("/api/transactions", json("POST", payload));

// ---------------------------------------------------------------- ใบเสร็จ

/**
 * React Native ส่งไฟล์ผ่าน FormData ด้วย { uri, name, type } แทน File ของเบราว์เซอร์
 * (ชนิดของ TypeScript ไม่รู้จักรูปแบบนี้ จึงต้อง cast)
 */
export function uploadReceipt(uri: string, mimeType = "image/jpeg"): Promise<UploadResult> {
  const form = new FormData();
  const ext = mimeType.split("/")[1] ?? "jpg";
  form.append("file", { uri, name: `receipt.${ext}`, type: mimeType } as unknown as Blob);
  return request<UploadResult>("/api/receipts", {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
}

export const extractReceipt = (receiptId: string) =>
  request<ExtractResult>(`/api/receipts/${receiptId}/extract`, {
    method: "POST",
    headers: authHeaders(),
  });

// ---------------------------------------------------------------- ตัวช่วย

export const baht = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === ""
    ? "—"
    : Number(v).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const pad = (n: number) => String(n).padStart(2, "0");

/** วันนี้ตามเวลาในเครื่อง 'YYYY-MM-DD' (ไม่ใช้ toISOString เพราะนั่นคือเวลา UTC) */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const thisMonth = () => today().slice(0, 7);
