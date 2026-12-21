/**
 * เครื่องมือกลางของชุดทดสอบ API
 *
 * ทุกไฟล์ทดสอบเปิด MongoDB ชั่วคราวของตัวเอง แล้วลบทิ้งเมื่อจบ — ไม่แตะฐานข้อมูลจริง
 * จึงห้ามรันด้วย --env-file และห้าม import อะไรจาก src/ ที่หัวไฟล์
 * (config อ่าน env ตอน import ถ้า import ก่อนตั้งค่า จะไปต่อฐานข้อมูลจริงในเครื่อง)
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { FastifyInstance } from "fastify";
import { MongoMemoryServer } from "mongodb-memory-server";

const DB_NAME = "pukthong_test";
/** รุ่นเดียวกับ MongoDB Atlas แบบฟรี */
const MONGO_VERSION = "8.0.4";

export interface TestApp {
  app: FastifyInstance;
  settings: typeof import("../src/config/index.js").settings;
  db: typeof import("../src/db/client.js");
  close: () => Promise<void>;
}

export async function startTestApp(): Promise<TestApp> {
  const mongo = await MongoMemoryServer.create({ binary: { version: MONGO_VERSION } });
  const uploadDir = await mkdtemp(path.join(tmpdir(), "pukthong-test-"));

  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri(DB_NAME),
    MONGODB_DB: DB_NAME,
    JWT_SECRET: "test-only-secret",
    UPLOAD_DIR: uploadDir,
    // ว่าง = ไม่เรียก AI / OCR / ส่งเมลจริง
    KKU_API_KEY: "",
    TYPHOON_OCR_API_KEY: "",
    SMTP_HOST: "",
    // 0 = ไม่จำกัด — ข้อที่ทดสอบโควตาตั้งค่าเองใน settings
    DAILY_SCAN_LIMIT: "0",
    DAILY_AI_LIMIT: "0",
  });

  const { settings } = await import("../src/config/index.js");
  if (settings.mongoUri !== process.env.MONGODB_URI || settings.mongoDbName !== DB_NAME) {
    await mongo.stop();
    throw new Error("หยุดทดสอบ: config ไม่ได้ชี้ไปฐานข้อมูลชั่วคราว");
  }

  const db = await import("../src/db/client.js");
  const { ensureIndexes } = await import("../src/db/indexes.js");
  const { ensureSystemCategories } = await import(
    "../src/modules/categories/categories.service.js"
  );
  const { buildApp } = await import("../src/app.js");

  const app = await buildApp();
  app.log.level = "silent";
  await db.connect();
  await ensureIndexes();
  await ensureSystemCategories();

  return {
    app,
    settings,
    db,
    close: async () => {
      await app.close();
      await db.close();
      await mongo.stop();
      await rm(uploadDir, { recursive: true, force: true });
    },
  };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** ผู้ใช้ที่ล็อกอินแล้ว — call() แนบ token ให้ทุกครั้ง */
export async function newUser(t: TestApp, name: string) {
  const res = await t.app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { name, email: `${name}@example.com`, password: "testpass123" },
  });
  if (res.statusCode !== 201) throw new Error(`สร้างผู้ใช้ทดสอบไม่ได้: ${res.body}`);
  const { token, user } = res.json();
  return {
    id: user.id as string,
    token: token as string,
    call: (method: Method, url: string, payload?: object) =>
      t.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) }),
  };
}
export type TestUser = Awaited<ReturnType<typeof newUser>>;
