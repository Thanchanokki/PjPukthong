import type { CapacitorConfig } from "@capacitor/cli";

/**
 * ตั้งค่าแอปมือถือ (Capacitor ห่อหน้าเว็บ React ชุดเดิมเป็นแอป iOS)
 * webDir = ผลจาก `npm run build:ios` ซึ่งฝังที่อยู่ backend จาก .env.ios ไว้แล้ว
 */
const config: CapacitorConfig = {
  appId: "com.pukthong.app",
  appName: "Pukthong",
  webDir: "dist",
};

export default config;
