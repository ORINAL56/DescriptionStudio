import express from 'express';
import { getInsertId } from '../db/database.js';
import { inspectContactPlaceholders, renderCtaBlock } from '../services/guardrails.js';

export function createCtasRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const pageId = req.query.page_id ? Number(req.query.page_id) : null;
    const rows = pageId
      ? db
          .prepare(`
            SELECT c.*, p.name AS page_name, p.cta_key AS page_cta_key, p.accent_color,
                   p.phone, p.line_id, p.line_url, p.website, p.facebook_url, p.address, p.footer_text
            FROM cta_profiles c
            JOIN pages p ON p.id = c.page_id
            WHERE c.page_id = ?
            ORDER BY c.is_default DESC, c.id ASC
          `)
          .all(pageId)
      : db
          .prepare(`
            SELECT c.*, p.name AS page_name, p.cta_key AS page_cta_key, p.accent_color,
                   p.phone, p.line_id, p.line_url, p.website, p.facebook_url, p.address, p.footer_text
            FROM cta_profiles c
            JOIN pages p ON p.id = c.page_id
            ORDER BY c.page_id ASC, c.is_default DESC, c.id ASC
          `)
          .all();

    const enriched = rows.map((row) => {
      const pageObj = {
        name: row.page_name,
        phone: row.phone,
        line_id: row.line_id,
        line_url: row.line_url,
        website: row.website,
        facebook_url: row.facebook_url,
        address: row.address,
        footer_text: row.footer_text,
      };
      return {
        id: row.id,
        page_id: row.page_id,
        page_name: row.page_name,
        cta_key: row.cta_key || row.page_cta_key || '',
        accent_color: row.accent_color,
        name: row.name,
        headline: row.headline,
        body_template: row.body_template,
        is_default: Boolean(row.is_default),
        created_at: row.created_at,
        updated_at: row.updated_at,
        contact_status: inspectContactPlaceholders(pageObj),
        rendered_preview: renderCtaBlock(pageObj, row),
      };
    });

    res.json(enriched);
  });

  router.post('/', (req, res) => {
    const { page_id, name, headline = '', body_template, is_default = false } = req.body || {};
    const pageId = Number(page_id);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(400).json({ error: 'ไม่พบเพจที่เลือกสำหรับ CTA Profile นี้' });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'กรุณาระบุชื่อ CTA Profile' });
    }
    if (!body_template || !String(body_template).trim()) {
      return res.status(400).json({ error: 'กรุณาระบุรูปแบบข้อความ CTA' });
    }

    const now = new Date().toISOString();
    if (is_default) {
      db.prepare('UPDATE cta_profiles SET is_default = 0 WHERE page_id = ?').run(pageId);
    }

    const result = db
      .prepare(`
        INSERT INTO cta_profiles (page_id, cta_key, name, headline, body_template, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(pageId, page.cta_key || `${page.folder_name}_CTA`, String(name).trim(), headline, body_template, is_default ? 1 : 0, now, now);

    const id = getInsertId(result);
    const created = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(id);
    res.status(201).json({
      ...created,
      is_default: Boolean(created.is_default),
      page_name: page.name,
      contact_status: inspectContactPlaceholders(page),
      rendered_preview: renderCtaBlock(page, created),
    });
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบ CTA Profile ที่ต้องการแก้ไข' });
    }

    const body = req.body || {};
    if (body.page_id !== undefined && Number(body.page_id) !== existing.page_id) {
      return res.status(400).json({ error: 'ไม่สามารถย้าย CTA Profile ข้ามเพจได้เพื่อความปลอดภัยของแบรนด์' });
    }

    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(existing.page_id);
    const nextName = body.name !== undefined ? String(body.name).trim() : existing.name;
    const nextTemplate = body.body_template !== undefined ? String(body.body_template) : existing.body_template;
    if (!nextName || !nextTemplate.trim()) {
      return res.status(400).json({ error: 'ชื่อและข้อความ CTA ห้ามว่าง' });
    }

    const nextDefault = body.is_default !== undefined ? (body.is_default ? 1 : 0) : existing.is_default;
    if (nextDefault) {
      db.prepare('UPDATE cta_profiles SET is_default = 0 WHERE page_id = ?').run(existing.page_id);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE cta_profiles SET name = ?, headline = ?, body_template = ?, is_default = ?, updated_at = ?
      WHERE id = ?
    `).run(nextName, body.headline ?? existing.headline, nextTemplate, nextDefault, now, id);

    const updated = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(id);
    res.json({
      ...updated,
      is_default: Boolean(updated.is_default),
      page_name: page.name,
      rendered_preview: renderCtaBlock(page, updated),
    });
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบ CTA Profile' });
    }

    db.prepare('DELETE FROM cta_profiles WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  return router;
}
