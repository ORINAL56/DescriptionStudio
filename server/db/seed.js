import fs from 'node:fs';
import path from 'node:path';
import { getInsertId } from './database.js';

const DEFAULT_PAGES = [
  {
    slug: 'my-brand',
    folder_name: 'MY_BRAND',
    cta_key: 'MY_BRAND_CTA',
    name: 'My Brand',
    tagline: 'ตัวอย่างโปรไฟล์เพจสำหรับเริ่มต้นใช้งาน (แก้ไขชื่อและข้อมูลจริงได้ที่หน้าจัดการเพจ)',
    brand_tone: 'มืออาชีพ เป็นกันเอง ชัดเจน เข้าใจง่าย และเน้นคุณค่าที่ลูกค้าได้รับ',
    brand_description: 'แบรนด์ตัวอย่างสำหรับสร้างโพสต์ขายสินค้า/บริการบน Facebook และ YouTube สามารถแก้ไขรายละเอียดแบรนด์หรือเพิ่มเพจใหม่ได้ตามต้องการ',
    phone: '[กรอกเบอร์โทรศัพท์]',
    line_id: '[กรอก LINE ID]',
    line_url: '',
    website: '[กรอกเว็บไซต์]',
    facebook_url: '[กรอกลิงก์เพจ Facebook]',
    address: '[กรอกที่อยู่หรือพื้นที่ให้บริการ]',
    footer_text: 'My Brand [แก้ไขข้อมูลติดต่อจริงในหน้าจัดการเพจ]',
    default_hashtags: ['#MyBrand', '#สินค้าคุณภาพ', '#รีวิวสินค้า', '#โปรโมชัน', '#สอบถามเพิ่มเติม'],
    accent_color: '#2563EB',
    ctas: [
      {
        name: 'สอบถามรายละเอียดและสั่งซื้อ (มาตรฐาน)',
        headline: '📌 สนใจสอบถามรายละเอียดหรือสั่งซื้อ ติดต่อทีมงานได้เลย',
        body_template: [
          '📞 โทร: {{phone}}',
          '💬 LINE: {{line_id}}',
          '🌐 เว็บไซต์: {{website}}',
          '📘 Facebook: {{facebook_url}}',
          '✨ {{footer}}',
        ].join('\n'),
        is_default: 1,
      },
      {
        name: 'ทักแชทปรึกษาเพิ่มเติม',
        headline: '💬 ยังไม่แน่ใจว่ารุ่นไหนเหมาะกับคุณ? ทักแชทปรึกษาทีมงานได้ทันที',
        body_template: [
          '📩 ทักแชทเพจ: {{facebook_url}}',
          '💚 แอดไลน์: {{line_id}}',
          '📞 โทรด่วน: {{phone}}',
          '🌐 ดูรายละเอียดเพิ่มเติม: {{website}}',
        ].join('\n'),
        is_default: 0,
      },
    ],
  },
];

const DEFAULT_SETTINGS = [
  ['ai_provider', 'demo'],
  ['gemini_model', 'gemini-3.5-flash-lite'],
  ['deepseek_model', 'deepseek-chat'],
  ['custom_label', ''],
  ['custom_base_url', ''],
  ['custom_model', ''],
  ['auto_sync_txt', 'true'],
  ['planner_duplicate_window_days', '14'],
  ['auto_check_updates', 'true'],
  ['auto_download_updates', 'true'],
];

/**
 * Seed a single generic starter page ("My Brand") ONLY when the database has zero pages,
 * initialize default settings, and ensure POST_DESCRIPTION/<PAGE_FOLDER> directories exist.
 * Existing user/company databases are never modified or polluted.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} exportRootDir
 */
export function seedDatabase(db, exportRootDir) {
  const now = new Date().toISOString();
  const pageCount = db.prepare('SELECT COUNT(*) AS count FROM pages').get().count;

  if (pageCount === 0) {
    const insertPage = db.prepare(`
      INSERT INTO pages (
        slug, folder_name, cta_key, name, tagline, brand_tone, brand_description,
        phone, line_id, line_url, website, facebook_url, address, footer_text,
        default_hashtags_json, accent_color, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const insertCta = db.prepare(`
      INSERT INTO cta_profiles (
        page_id, cta_key, name, headline, body_template, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const page of DEFAULT_PAGES) {
      const res = insertPage.run(
        page.slug,
        page.folder_name,
        page.cta_key,
        page.name,
        page.tagline,
        page.brand_tone,
        page.brand_description,
        page.phone,
        page.line_id,
        page.line_url,
        page.website,
        page.facebook_url,
        page.address,
        page.footer_text,
        JSON.stringify(page.default_hashtags),
        page.accent_color,
        now,
        now,
      );
      const pageId = getInsertId(res);
      for (const cta of page.ctas) {
        insertCta.run(pageId, page.cta_key, cta.name, cta.headline, cta.body_template, cta.is_default, now, now);
      }
    }
  }

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)
  `);
  for (const [key, value] of DEFAULT_SETTINGS) {
    insertSetting.run(key, value, now);
  }

  if (exportRootDir) {
    fs.mkdirSync(exportRootDir, { recursive: true });
    const pages = db.prepare('SELECT folder_name FROM pages WHERE is_active = 1').all();
    for (const page of pages) {
      fs.mkdirSync(path.join(exportRootDir, page.folder_name), { recursive: true });
    }
  }
}
