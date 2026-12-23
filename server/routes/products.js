import express from 'express';
import { getInsertId } from '../db/database.js';
import { normalizeProductName } from '../services/guardrails.js';

export function createProductsRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const pageId = req.query.page_id ? Number(req.query.page_id) : null;

    const rows = db
      .prepare(`
        SELECT pr.*,
          pg.name AS default_page_name,
          (SELECT COUNT(*) FROM content_history h WHERE h.product_id = pr.id) AS history_count,
          (SELECT COUNT(*) FROM descriptions d WHERE d.product_id = pr.id) AS description_count,
          (SELECT MAX(h.created_at) FROM content_history h WHERE h.product_id = pr.id) AS last_used_at
        FROM products pr
        LEFT JOIN pages pg ON pg.id = pr.default_page_id
        ORDER BY COALESCE(last_used_at, pr.updated_at) DESC, pr.id DESC
      `)
      .all();

    const filtered = rows.filter((row) => {
      if (pageId && row.default_page_id && row.default_page_id !== pageId) {
        return false;
      }
      if (q) {
        const hay = `${row.name} ${row.category} ${row.base_details}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    res.json(filtered);
  });

  router.post('/', (req, res) => {
    const { name, default_page_id = null, category = '', base_details = '' } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'กรุณาระบุชื่อสินค้า' });
    }

    const norm = normalizeProductName(name);
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT * FROM products WHERE normalized_name = ?').get(norm);

    if (existing) {
      db.prepare(`
        UPDATE products SET
          name = ?,
          default_page_id = COALESCE(?, default_page_id),
          category = CASE WHEN ? != '' THEN ? ELSE category END,
          base_details = CASE WHEN ? != '' THEN ? ELSE base_details END,
          updated_at = ?
        WHERE id = ?
      `).run(
        String(name).trim(),
        default_page_id ? Number(default_page_id) : null,
        category,
        category,
        base_details,
        base_details,
        now,
        existing.id,
      );
      return res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(existing.id));
    }

    const result = db
      .prepare(`
        INSERT INTO products (normalized_name, name, default_page_id, category, base_details, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(norm, String(name).trim(), default_page_id ? Number(default_page_id) : null, category, base_details, now, now);

    const id = getInsertId(result);
    res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบสินค้า' });
    }

    const body = req.body || {};
    const nextName = body.name !== undefined ? String(body.name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'ชื่อสินค้าห้ามว่าง' });
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE products SET
        name = ?, normalized_name = ?, default_page_id = ?, category = ?, base_details = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextName,
      normalizeProductName(nextName),
      body.default_page_id !== undefined ? (body.default_page_id ? Number(body.default_page_id) : null) : existing.default_page_id,
      body.category ?? existing.category,
      body.base_details ?? existing.base_details,
      now,
      id,
    );

    res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
  });

  return router;
}
