import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getInsertId, safeJsonParse } from '../db/database.js';
import { sanitizeFolderName, syncAllDescriptions } from '../services/exportService.js';
import { inspectContactPlaceholders } from '../services/guardrails.js';

function sanitizeCtaKey(raw, fallbackFolder) {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `${fallbackFolder}_CTA`;
}

function maskSecret(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length < 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function formatPage(row) {
  if (!row) return null;
  const ctaKey = row.cta_key || `${row.folder_name}_CTA`;
  const fbPageId = String(row.fb_page_id || '').trim();
  const fbToken = String(row.fb_page_access_token || '').trim();
  const ytChannelName = String(row.yt_channel_name || '').trim();
  const ytClientId = String(row.yt_client_id || '').trim();
  const ytClientSecret = String(row.yt_client_secret || '').trim();
  const ytRefreshToken = String(row.yt_refresh_token || '').trim();

  const safeRow = { ...row };
  // Never leak raw secrets to the browser
  delete safeRow.fb_page_access_token;
  delete safeRow.yt_client_secret;
  delete safeRow.yt_refresh_token;

  return {
    ...safeRow,
    cta_key: ctaKey,
    default_hashtags: safeJsonParse(row.default_hashtags_json, []),
    contact_status: inspectContactPlaceholders(row),
    fb_page_id: fbPageId,
    has_fb_token: Boolean(fbToken),
    fb_token_masked: maskSecret(fbToken),
    fb_connected: Boolean(fbPageId && fbToken),
    yt_channel_name: ytChannelName,
    yt_client_id: ytClientId,
    has_yt_client_secret: Boolean(ytClientSecret),
    yt_client_secret_masked: maskSecret(ytClientSecret),
    has_yt_refresh_token: Boolean(ytRefreshToken),
    yt_refresh_token_masked: maskSecret(ytRefreshToken),
    yt_connected: Boolean(ytClientId && ytClientSecret && ytRefreshToken),
  };
}

function slugify(str) {
  const s = String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || `page-${Date.now()}`;
}

export function createPagesRouter(db, exportDir) {
  const router = express.Router();

  router.get('/', (_req, res) => {
    const rows = db
      .prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM cta_profiles c WHERE c.page_id = p.id) AS cta_count,
          (SELECT COUNT(*) FROM descriptions d WHERE d.page_id = p.id) AS description_count
        FROM pages p
        ORDER BY p.id ASC
      `)
      .all();
    res.json(rows.map(formatPage));
  });

  router.post('/', (req, res) => {
    const {
      name,
      slug,
      folder_name,
      cta_key,
      tagline = '',
      brand_tone = '',
      brand_description = '',
      phone = '',
      line_id = '',
      line_url = '',
      website = '',
      facebook_url = '',
      address = '',
      footer_text = '',
      default_hashtags = [],
      accent_color = '#2563EB',
      create_default_cta = true,
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'กรุณาระบุชื่อเพจ' });
    }

    const finalSlug = slugify(slug || name);
    const finalFolder = sanitizeFolderName(folder_name || name);
    const finalCtaKey = sanitizeCtaKey(cta_key, finalFolder);
    const existing = db
      .prepare('SELECT id FROM pages WHERE slug = ? OR folder_name = ? OR cta_key = ?')
      .get(finalSlug, finalFolder, finalCtaKey);
    if (existing) {
      return res.status(400).json({ error: 'ชื่อ Slug, โฟลเดอร์ Export หรือ CTA KEY ซ้ำกับเพจที่มีอยู่แล้ว' });
    }

    const now = new Date().toISOString();
    const hashtagsArray = Array.isArray(default_hashtags)
      ? default_hashtags.map((h) => String(h).trim()).filter(Boolean)
      : [];

    const result = db
      .prepare(`
        INSERT INTO pages (
          slug, folder_name, cta_key, name, tagline, brand_tone, brand_description,
          phone, line_id, line_url, website, facebook_url, address, footer_text,
          default_hashtags_json, accent_color, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `)
      .run(
        finalSlug,
        finalFolder,
        finalCtaKey,
        String(name).trim(),
        tagline,
        brand_tone,
        brand_description,
        phone,
        line_id,
        line_url,
        website,
        facebook_url,
        address,
        footer_text,
        JSON.stringify(hashtagsArray),
        accent_color || '#2563EB',
        now,
        now,
      );

    const pageId = getInsertId(result);
    fs.mkdirSync(path.join(exportDir, finalFolder), { recursive: true });

    if (create_default_cta) {
      db.prepare(`
        INSERT INTO cta_profiles (page_id, cta_key, name, headline, body_template, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        pageId,
        finalCtaKey,
        'ติดต่อสอบถาม (มาตรฐาน)',
        `📌 สนใจสอบถามข้อมูลเพิ่มเติม ติดต่อ ${String(name).trim()} ได้เลย`,
        '📞 โทร: {{phone}}\n💬 LINE: {{line_id}}\n🌐 เว็บไซต์: {{website}}\n📘 Facebook: {{facebook_url}}\n✨ {{footer}}',
        now,
        now,
      );
    }

    const created = db
      .prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM cta_profiles c WHERE c.page_id = p.id) AS cta_count,
          (SELECT COUNT(*) FROM descriptions d WHERE d.page_id = p.id) AS description_count
        FROM pages p WHERE p.id = ?
      `)
      .get(pageId);

    res.status(201).json(formatPage(created));
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM pages WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบเพจที่ต้องการแก้ไข' });
    }

    const body = req.body || {};
    const nextName = body.name !== undefined ? String(body.name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'ชื่อเพจห้ามว่าง' });
    }

    const nextFolder = body.folder_name !== undefined
      ? sanitizeFolderName(body.folder_name)
      : existing.folder_name;

    const nextCtaKey = body.cta_key !== undefined
      ? sanitizeCtaKey(body.cta_key, nextFolder)
      : (existing.cta_key || `${nextFolder}_CTA`);

    const dupFolder = db
      .prepare('SELECT id FROM pages WHERE (folder_name = ? OR cta_key = ?) AND id != ?')
      .get(nextFolder, nextCtaKey, id);
    if (dupFolder) {
      return res.status(400).json({ error: 'ชื่อโฟลเดอร์ Export หรือ CTA KEY ซ้ำกับเพจอื่น' });
    }

    const nextHashtags = Array.isArray(body.default_hashtags)
      ? body.default_hashtags.map((h) => String(h).trim()).filter(Boolean)
      : safeJsonParse(existing.default_hashtags_json, []);

    const nextFbPageId =
      body.fb_page_id !== undefined ? String(body.fb_page_id || '').trim() : existing.fb_page_id || '';
    const nextFbToken = body.clear_fb_token
      ? ''
      : body.fb_page_access_token !== undefined && String(body.fb_page_access_token).trim()
      ? String(body.fb_page_access_token).trim()
      : existing.fb_page_access_token || '';

    const nextYtChannelName =
      body.yt_channel_name !== undefined
        ? String(body.yt_channel_name || '').trim()
        : existing.yt_channel_name || '';
    const nextYtClientId =
      body.yt_client_id !== undefined ? String(body.yt_client_id || '').trim() : existing.yt_client_id || '';
    const nextYtClientSecret = body.clear_yt_client_secret
      ? ''
      : body.yt_client_secret !== undefined && String(body.yt_client_secret).trim()
      ? String(body.yt_client_secret).trim()
      : existing.yt_client_secret || '';
    const nextYtRefreshToken = body.clear_yt_refresh_token
      ? ''
      : body.yt_refresh_token !== undefined && String(body.yt_refresh_token).trim()
      ? String(body.yt_refresh_token).trim()
      : existing.yt_refresh_token || '';

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE pages SET
        folder_name = ?, cta_key = ?, name = ?, tagline = ?, brand_tone = ?, brand_description = ?,
        phone = ?, line_id = ?, line_url = ?, website = ?, facebook_url = ?,
        address = ?, footer_text = ?, default_hashtags_json = ?, accent_color = ?,
        fb_page_id = ?, fb_page_access_token = ?,
        yt_channel_name = ?, yt_client_id = ?, yt_client_secret = ?, yt_refresh_token = ?,
        is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextFolder,
      nextCtaKey,
      nextName,
      body.tagline ?? existing.tagline,
      body.brand_tone ?? existing.brand_tone,
      body.brand_description ?? existing.brand_description,
      body.phone ?? existing.phone,
      body.line_id ?? existing.line_id,
      body.line_url ?? existing.line_url,
      body.website ?? existing.website,
      body.facebook_url ?? existing.facebook_url,
      body.address ?? existing.address,
      body.footer_text ?? existing.footer_text,
      JSON.stringify(nextHashtags),
      body.accent_color ?? existing.accent_color,
      nextFbPageId,
      nextFbToken,
      nextYtChannelName,
      nextYtClientId,
      nextYtClientSecret,
      nextYtRefreshToken,
      body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
      now,
      id,
    );

    if (nextCtaKey !== existing.cta_key) {
      db.prepare('UPDATE cta_profiles SET cta_key = ? WHERE page_id = ?').run(nextCtaKey, id);
    }

    fs.mkdirSync(path.join(exportDir, nextFolder), { recursive: true });
    if (nextFolder !== existing.folder_name) {
      syncAllDescriptions(db, exportDir);
    }

    const updated = db
      .prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM cta_profiles c WHERE c.page_id = p.id) AS cta_count,
          (SELECT COUNT(*) FROM descriptions d WHERE d.page_id = p.id) AS description_count
        FROM pages p WHERE p.id = ?
      `)
      .get(id);

    res.json(formatPage(updated));
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM pages WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบเพจที่ต้องการลบ' });
    }

    const totalPages = db.prepare('SELECT COUNT(*) AS count FROM pages').get().count;
    if (totalPages <= 1) {
      return res.status(400).json({ error: 'ไม่สามารถลบเพจสุดท้ายของระบบได้' });
    }

    const descCount = db.prepare('SELECT COUNT(*) AS count FROM descriptions WHERE page_id = ?').get(id).count;
    if (descCount > 0 && req.query.force !== 'true') {
      return res.status(400).json({
        error: `เพจนี้มี Description ที่บันทึกไว้ ${descCount} รายการ กรุณาย้ายหรือลบโพสต์ก่อน`,
      });
    }

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM planner_posts WHERE page_id = ?').run(id);
      db.prepare('DELETE FROM content_history WHERE page_id = ?').run(id);
      db.prepare('DELETE FROM descriptions WHERE page_id = ?').run(id);
      db.prepare('DELETE FROM cta_profiles WHERE page_id = ?').run(id);
      db.prepare('DELETE FROM pages WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ deleted: true, id });
  });

  return router;
}
