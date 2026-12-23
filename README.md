# DescriptionStudio

โปรแกรมสร้างคำบรรยายโพสต์ขายสินค้าด้วย AI (**DescriptionStudio**), คลังจัดการคอนเทนต์, **Content Planner**, **สรุปรายงาน Excel (.xlsx)**, **โพสต์/ตั้งเวลาขึ้น Facebook Page & YouTube**, **Facebook Dark Mode** และระบบ **Online Auto-Update** ผ่าน GitHub Releases

---

## ฟีเจอร์หลัก
- **AI Post Description Generator** — รองรับ **Google Gemini**, **DeepSeek**, **Custom API (OpenAI-Compatible: OpenRouter, Groq, Typhoon, OpenAI, Ollama ฯลฯ)** และ **Local Demo Mode** พร้อมดึงข้อมูลสินค้าจาก URL หน้าเว็บ
- **คลัง Description & กันเนื้อหาซ้ำ** — แยกโปรไฟล์แบรนด์, CTA, Hashtag และโฟลเดอร์ไฟล์ `.txt` ออกจากกันทุกเพจ พร้อมประวัติมุมการนำเสนอ
- **Content Planner & Auto-Publish** — จัดตารางรายเดือนแบบ Drag & Drop, แจ้งเตือนโพสต์สินค้าซ้ำ (7/14/30 วัน), นาฬิกา 24 ชั่วโมง และตัวอย่างโพสต์ Facebook แบบสด
- **Direct Publishing (Facebook & YouTube)** — อัปโหลดรูปหลายภาพ วิดีโอ และปกคลิป (Thumbnail) พร้อมปุ่มแปลง Facebook Page Token แบบถาวร
- **สรุปรายงาน Excel (.xlsx)** — สรุปรายวัน / รายสัปดาห์ / รายเดือน / กำหนดช่วงวันเอง แยก 4 ชีตละเอียด
- **Facebook Dark Mode** — ธีมสีดำเทาถ่าน + ฟ้า Facebook สบายตา สลับโหมดสว่าง/มืดได้ทันที
- **Online Auto-Update** — ตรวจสอบเวอร์ชันใหม่จาก GitHub Releases, ดาวน์โหลดเตรียมไว้เบื้องหลัง, ตรวจสอบ PE Header & SHA-256, สำรองฐานข้อมูล SQLite (`VACUUM INTO`) อัตโนมัติ, แจ้งเตือน Popup กลางจอ และสลับไฟล์ `.exe` พร้อมรีสตาร์ทในคลิกเดียว

---

## เริ่มต้นใช้งาน

### 1. แบบโปรแกรมพกพา Windows (`DescriptionStudio.exe`)
1. ดาวน์โหลดไฟล์ `DescriptionStudio.exe` ล่าสุดจากหน้า **GitHub Releases**
2. ดับเบิลคลิกเปิดใช้งานได้ทันที (ไม่ต้องติดตั้ง Node.js)
3. ข้อมูลทั้งหมดจะถูกเก็บแยกไว้ในโฟลเดอร์ `data/fb_descriptions.db` และ `POST_DESCRIPTION/` ข้างๆ ตัว `.exe`
4. เพิ่มเพจ ข้อมูลติดต่อ CTA และ API Key ของคุณได้ที่เมนู **จัดการเพจ**, **จัดการ CTA** และ **ตั้งค่า & อัปเดต**

### 2. แบบรันจาก Source Code (Dev / Local)
```powershell
npm install
npm --prefix client install
npm run build
npm start
```
เปิดเบราว์เซอร์ไปที่ `http://localhost:3001`

โหมดพัฒนา:
```powershell
npm run dev:server
npm run dev:client
```

---

## การ Build ไฟล์ `.exe` และปล่อยอัปเดตออนไลน์

```powershell
# รันชุดทดสอบอัตโนมัติ
npm test

# Build release/DescriptionStudio.exe + SHA256SUMS.txt + latest.json
npm run build:exe
```

ปล่อยเวอร์ชันใหม่ขึ้น GitHub Releases อัตโนมัติด้วย GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)):
1. แก้เลขเวอร์ชันใน `package.json` (เช่น `1.0.0 → 1.1.0`) และเขียนสรุปการเปลี่ยนแปลงสั้นๆ เป็นภาษาไทยใน `RELEASE_NOTES.md` แล้ว Commit
2. ติด Tag และ Push:
   ```bash
   git tag v1.1.0
   git push origin main --tags
   ```
3. รอ GitHub Actions ทดสอบ Build และอัปโหลด `DescriptionStudio.exe`, `SHA256SUMS.txt` และ `latest.json` ขึ้น Releases

---

## ความปลอดภัยของข้อมูล
- ซอร์สโค้ด Public **ไม่มี API Key, Token หรือข้อมูลบริษัทใดๆ ฝังอยู่**
- ไฟล์ฐานข้อมูล `data/`, `release/`, `company-release/`, `POST_DESCRIPTION/` และ `.env` ถูกกันไว้ใน `.gitignore` แล้ว
- หากต้องการแจกจ่ายไฟล์ฐานข้อมูลตั้งค่าให้ทีมงานภายในบริษัท สามารถวางโฟลเดอร์ `data/` แยกไว้ข้างๆ `DescriptionStudio.exe` (ดูสคริปต์ `npm run build:company-pack` ในเครื่องผู้ดูแลระบบ) — เมื่อโปรแกรมอัปเดตเวอร์ชันใหม่ผ่าน GitHub จะแทนที่เฉพาะตัว `.exe` ข้อมูลใน `data/` จะยังอยู่ครบเหมือนเดิม
