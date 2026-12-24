# Pukthong Mobile (React Native + Expo)

แอปมือถือของ Pukthong ใช้ backend ตัวเดียวกับเว็บ (`../backend`)
ตอนนี้เป็นรุ่นทดลอง มี 5 หน้า: เข้าสู่ระบบ, สมัครสมาชิก, หน้าแรก, บันทึกเอง, สแกนใบเสร็จ

## ต้องมี
- Node.js 20 ขึ้นไป
- แอป **Expo Go** บนมือถือ (โหลดฟรีจาก App Store / Play Store)
- มือถือกับคอมพิวเตอร์ต่อ **Wi-Fi เดียวกัน**
- backend รันอยู่ (`cd ../backend && npm run dev`)

## รันครั้งแรก
```bash
cd pukthong/mobile
npm install
cp .env.example .env
```
แก้ `.env` ให้ `EXPO_PUBLIC_API_BASE` เป็น IP ของคอมที่รัน backend
(ดูได้ด้วย `ipconfig getifaddr en0` บน Mac) เช่น `http://192.168.1.20:8000`

## รัน
```bash
npx expo start
```
- iPhone: เปิดกล้อง สแกน QR ที่ขึ้นใน Terminal
- Android: เปิด Expo Go แล้วสแกน QR

แก้โค้ดแล้วบันทึกไฟล์ แอปบนมือถือจะอัปเดตเอง
แก้ `.env` แล้วต้องหยุด (Ctrl + C) แล้วรัน `npx expo start --clear` ใหม่

## ตรวจโค้ด
```bash
npm run typecheck
```

## โครงสร้าง
```
src/app/        หน้าจอ (1 ไฟล์ = 1 หน้า, expo-router)
  _layout.tsx   โครงแอป + กันหน้าที่ต้องล็อกอิน
  login.tsx  register.tsx  index.tsx (หน้าแรก)  manual.tsx  scan.tsx
src/lib/
  api.ts        เรียก backend (คัดลอกชนิดข้อมูลจาก frontend/src/api.ts)
  auth.tsx      สถานะล็อกอิน, เก็บ token ใน Keychain/Keystore (expo-secure-store)
  ui.tsx        สีและปุ่ม/ช่องกรอกที่ใช้ซ้ำ
```

## ยังไม่มี (เทียบกับเว็บ)
งบประมาณ, หน้ารายเดือน/แดชบอร์ด, จัดการหมวด, ตั้งค่าโปรไฟล์, ลืมรหัสผ่าน,
แก้ข้อมูลรายช่องหลังสแกน
