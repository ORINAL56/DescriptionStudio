import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';
import { initDatabase } from '../server/db/database.js';

const ROOT = process.cwd();
const SOURCE_DB = path.join(ROOT, 'release', 'data', 'fb_descriptions.db');
const SOURCE_EXE = path.join(ROOT, 'release', 'DescriptionStudio.exe');
const OUT_DIR = path.join(ROOT, 'company-release');
const OUT_DATA_DIR = path.join(OUT_DIR, 'data');
const OUT_DB = path.join(OUT_DATA_DIR, 'fb_descriptions.db');

function copyTableRows(srcDb, dstDb, tableName) {
  const srcCols = srcDb
    .prepare(`PRAGMA table_info(${tableName})`)
    .all()
    .map((c) => c.name);
  const dstCols = new Set(
    dstDb
      .prepare(`PRAGMA table_info(${tableName})`)
      .all()
      .map((c) => c.name),
  );
  const sharedCols = srcCols.filter((c) => dstCols.has(c));
  if (sharedCols.length === 0) return 0;

  const rows = srcDb.prepare(`SELECT ${sharedCols.join(', ')} FROM ${tableName}`).all();
  if (rows.length === 0) return 0;

  const placeholders = sharedCols.map(() => '?').join(', ');
  const insertStmt = dstDb.prepare(
    `INSERT INTO ${tableName} (${sharedCols.join(', ')}) VALUES (${placeholders})`,
  );
  for (const row of rows) {
    insertStmt.run(...sharedCols.map((c) => row[c]));
  }
  return rows.length;
}

async function main() {
  if (!fs.existsSync(SOURCE_DB)) {
    throw new Error(`Source DB not found: ${SOURCE_DB}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const appVersion = String(pkg.version || '1.0.0').trim();

  fs.mkdirSync(OUT_DATA_DIR, { recursive: true });
  // Remove stale company pack ZIPs from older versions so only the latest pack remains
  for (const name of fs.readdirSync(OUT_DIR)) {
    if (/^DescriptionStudio-Company-.*\.zip$/i.test(name)) {
      fs.unlinkSync(path.join(OUT_DIR, name));
    }
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const candidate = `${OUT_DB}${suffix}`;
    if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
  }

  const srcDb = new DatabaseSync(SOURCE_DB, { readOnly: true });
  const dstDb = initDatabase(OUT_DB);

  let counts = { settings: 0, pages: 0, cta_profiles: 0 };
  try {
    dstDb.exec('PRAGMA foreign_keys = OFF;');
    dstDb.exec('BEGIN');
    try {
      counts.settings = copyTableRows(srcDb, dstDb, 'settings');
      counts.pages = copyTableRows(srcDb, dstDb, 'pages');
      counts.cta_profiles = copyTableRows(srcDb, dstDb, 'cta_profiles');
      dstDb.exec('COMMIT');
    } catch (err) {
      dstDb.exec('ROLLBACK');
      throw err;
    } finally {
      dstDb.exec('PRAGMA foreign_keys = ON;');
    }

    // Switch to rollback journal so only a single clean fb_descriptions.db file is produced
    dstDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    dstDb.exec('PRAGMA journal_mode = DELETE;');
    dstDb.exec('VACUUM;');
  } finally {
    srcDb.close();
    dstDb.close();
  }

  for (const suffix of ['-wal', '-shm']) {
    const candidate = `${OUT_DB}${suffix}`;
    if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
  }

  const guideText = [
    `DescriptionStudio — ชุดข้อมูลบริษัท (v${appVersion})`,
    '====================================================',
    '',
    '⚠️ ไฟล์ data/fb_descriptions.db มี API Key และ Token ของบริษัท',
    'ห้ามอัปโหลดขึ้น GitHub หรือส่งต่อให้บุคคลภายนอกเด็ดขาด',
    '',
    'วิธีที่ 1: ใช้คู่กับไฟล์ DescriptionStudio.exe ที่โหลดจาก GitHub',
    '1. ดาวน์โหลด DescriptionStudio.exe เวอร์ชันล่าสุดจาก GitHub Releases',
    '2. แตกไฟล์โฟลเดอร์ data/ นี้ไปวางไว้ในโฟลเดอร์เดียวกับ DescriptionStudio.exe',
    '   ตัวอย่าง:',
    '     DescriptionStudio/',
    '       ├── DescriptionStudio.exe',
    '       └── data/fb_descriptions.db',
    '3. เปิด DescriptionStudio.exe ใช้งานได้ทันที (พร้อมเพจบริษัท + CTA + AI Keys + FB/YT Token)',
    '   หมายเหตุ: คลังโพสต์และแพลนเนอร์ของแต่ละเครื่องจะเริ่มต้นแบบสะอาด ไม่ปนกับเครื่องอื่น',
    '',
    'วิธีที่ 2: แตกไฟล์ DescriptionStudio-Company-Full.zip',
    '- แตกไฟล์ทั้งหมดลงโฟลเดอร์ แล้วเปิด DescriptionStudio.exe ใช้งานได้ทันที',
    '',
    'การอัปเดตเวอร์ชันใหม่:',
    '- เมื่อมีเวอร์ชันใหม่บน GitHub โปรแกรมจะเด้งหน้าต่างแจ้งเตือนกลางจออัตโนมัติ',
    '- กด "อัปเดตและรีสตาร์ทตอนนี้" ระบบจะเปลี่ยนเฉพาะไฟล์ DescriptionStudio.exe',
    '- ข้อมูลในโฟลเดอร์ data/ (Key, Token, โพสต์, แพลนเนอร์) จะอยู่ครบเหมือนเดิม 100%',
    '',
  ].join('\r\n');

  const guidePath = path.join(OUT_DIR, 'วิธีติดตั้ง (วางข้าง exe).txt');
  fs.writeFileSync(guidePath, guideText, 'utf8');

  // 1. Data-only ZIP (tiny, drop next to GitHub exe)
  const dataZip = new JSZip();
  dataZip.file('data/fb_descriptions.db', fs.readFileSync(OUT_DB));
  dataZip.file('วิธีติดตั้ง (วางข้าง exe).txt', guideText);
  const dataZipPath = path.join(OUT_DIR, `DescriptionStudio-Company-Data-v${appVersion}.zip`);
  const dataZipBuf = await dataZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(dataZipPath, dataZipBuf);

  // 2. Full ZIP (exe + data + guide) if release/DescriptionStudio.exe exists
  let fullZipInfo = null;
  if (fs.existsSync(SOURCE_EXE)) {
    const fullZip = new JSZip();
    fullZip.file('DescriptionStudio.exe', fs.readFileSync(SOURCE_EXE));
    fullZip.file('data/fb_descriptions.db', fs.readFileSync(OUT_DB));
    fullZip.file('วิธีติดตั้ง (วางข้าง exe).txt', guideText);
    const fullZipPath = path.join(OUT_DIR, `DescriptionStudio-Company-Full-v${appVersion}.zip`);
    const fullZipBuf = await fullZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    fs.writeFileSync(fullZipPath, fullZipBuf);
    fullZipInfo = { path: fullZipPath, sizeKb: (fullZipBuf.length / 1024).toFixed(1), sizeMb: (fullZipBuf.length / (1024 * 1024)).toFixed(1) };
  }

  console.log(`\nSUCCESS! Built local company pack in ${OUT_DIR}`);
  console.log(`- Copied tables (no secrets printed): settings=${counts.settings}, pages=${counts.pages}, cta_profiles=${counts.cta_profiles}`);
  console.log('- Left empty for clean staff workspace: products=0, descriptions=0, content_history=0, planner_posts=0');
  console.log(`- Data folder: ${OUT_DATA_DIR}`);
  console.log(`- Data ZIP: ${dataZipPath} (${(dataZipBuf.length / 1024).toFixed(1)} KB)`);
  if (fullZipInfo) {
    console.log(`- Full ZIP: ${fullZipInfo.path} (${fullZipInfo.sizeMb} MB)`);
  }
}

main().catch((err) => {
  console.error('Build company pack failed:', err);
  process.exit(1);
});
