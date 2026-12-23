import express from 'express';
import { getInsertId, safeJsonParse } from '../db/database.js';
import {
  deleteDescriptionTxt,
  sanitizeFilename,
  syncDescriptionTxt,
} from '../services/exportService.js';
import {
  computeSimilarityAgainstHistory,
  contentContainsPlaceholders,
  normalizeProductName,
} from '../services/guardrails.js';
import { autoPublishDuePosts, extractDateKey, todayDateKey } from '../services/plannerService.js';

function getAutoSyncFlag(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'auto_sync_txt'").get();
  return row ? row.value !== 'false' : true;
}

function formatDescription(row) {
  if (!row) return null;
  return {
    ...row,
    sections: safeJsonParse(row.sections_json, {}),
    hashtags: safeJsonParse(row.hashtags_json, []),
    has_placeholder_warning: contentContainsPlaceholders(row.content),
  };
}

/**
 * Strip CTA footer and hashtags heuristically when user saves manually edited text.
 */
function extractBodyOnlyFromContent(content, sectionsJson) {
  const sections = safeJsonParse(sectionsJson, null);
  if (sections && sections.header_line && sections.intro) {
    const parts = [
      sections.header_line,
      sections.intro,
      sections.highlights_heading,
      ...(Array.isArray(sections.highlights) ? sections.highlights : []),
      sections.use_cases_heading,
      ...(Array.isArray(sections.use_cases) ? sections.use_cases : []),
      sections.sales_message,
    ].filter(Boolean);
    if (parts.length >= 4) {
      return parts.join('\n');
    }
  }
  return String(content || '').trim();
}

export function createDescriptionsRouter(db, exportDir, nowFn = () => new Date()) {
  const router = express.Router();

  router.get('/', (req, res) => {
    autoPublishDuePosts(db, nowFn());

    const q = String(req.query.q || '').trim().toLowerCase();
    const pageId = req.query.page_id ? Number(req.query.page_id) : null;
    const status = req.query.status ? String(req.query.status) : '';
    const category = req.query.category ? String(req.query.category).trim().toLowerCase() : '';
    const productId = req.query.product_id ? Number(req.query.product_id) : null;
    const sort = req.query.sort === 'oldest' ? 'ASC' : 'DESC';

    const conditions = [];
    const params = [];

    if (pageId) {
      conditions.push('d.page_id = ?');
      params.push(pageId);
    }
    if (status && ['Draft', 'Ready', 'Published'].includes(status)) {
      conditions.push('d.status = ?');
      params.push(status);
    }
    if (productId) {
      conditions.push('d.product_id = ?');
      params.push(productId);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT d.*, p.name AS page_name, p.folder_name AS page_folder, p.cta_key, p.accent_color,
               c.name AS cta_profile_name,
               (SELECT pp.id FROM planner_posts pp WHERE pp.description_id = d.id ORDER BY pp.updated_at DESC, pp.id DESC LIMIT 1) AS planner_post_id,
               (SELECT pp.status FROM planner_posts pp WHERE pp.description_id = d.id ORDER BY pp.updated_at DESC, pp.id DESC LIMIT 1) AS planner_status
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        LEFT JOIN cta_profiles c ON c.id = d.cta_profile_id
        ${where}
        ORDER BY d.created_at ${sort}, d.id ${sort}
      `)
      .all(...params);

    const filtered = rows.filter((row) => {
      if (category && String(row.category || '').toLowerCase() !== category) {
        return false;
      }
      if (q) {
        const hay = `${row.title} ${row.product_name} ${row.header} ${row.content} ${row.angle} ${row.category}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    res.json(filtered.map(formatDescription));
  });

  router.get('/:id', (req, res) => {
    autoPublishDuePosts(db, nowFn());

    const id = Number(req.params.id);
    const row = db
      .prepare(`
        SELECT d.*, p.name AS page_name, p.folder_name AS page_folder, p.cta_key, p.accent_color,
               c.name AS cta_profile_name
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        LEFT JOIN cta_profiles c ON c.id = d.cta_profile_id
        WHERE d.id = ?
      `)
      .get(id);

    if (!row) {
      return res.status(404).json({ error: 'ไม่พบ Description ที่ต้องการ' });
    }
    res.json(formatDescription(row));
  });

  router.post('/', (req, res) => {
    const {
      title,
      product_name,
      page_id,
      cta_profile_id = null,
      header,
      product_details = '',
      angle = '',
      category = '',
      content,
      body_only_text = '',
      sections = {},
      hashtags = [],
      uniqueness_score = 100,
      status = 'Draft',
      ai_provider = 'demo',
      ai_model = '',
    } = req.body || {};

    if (!page_id || !product_name || !header || !content) {
      return res.status(400).json({ error: 'ข้อมูลไม่ครบถ้วน (ต้องมีเพจ สินค้า Header และเนื้อหา Description)' });
    }

    const pageId = Number(page_id);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }

    let ctaId = cta_profile_id ? Number(cta_profile_id) : null;
    if (ctaId) {
      const cta = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(ctaId);
      if (!cta || cta.page_id !== pageId) {
        return res.status(400).json({ error: 'CTA Profile ไม่ตรงกับเพจที่เลือก' });
      }
    }

    const validStatus = ['Draft', 'Ready', 'Published'].includes(status) ? status : 'Draft';
    const cleanProductName = String(product_name).trim();
    const normName = normalizeProductName(cleanProductName);
    const now = new Date().toISOString();

    let product = db.prepare('SELECT * FROM products WHERE normalized_name = ?').get(normName);
    if (!product) {
      const prodRes = db
        .prepare(`
          INSERT INTO products (normalized_name, name, default_page_id, category, base_details, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(normName, cleanProductName, pageId, category, product_details, now, now);
      product = db.prepare('SELECT * FROM products WHERE id = ?').get(getInsertId(prodRes));
    } else if (product_details && !product.base_details) {
      db.prepare('UPDATE products SET base_details = ?, updated_at = ? WHERE id = ?').run(product_details, now, product.id);
    }

    const sectionsStr = typeof sections === 'string' ? sections : JSON.stringify(sections || {});
    const hashtagsStr = typeof hashtags === 'string' ? hashtags : JSON.stringify(Array.isArray(hashtags) ? hashtags : []);
    const cleanBodyOnly = String(body_only_text || '').trim() || extractBodyOnlyFromContent(content, sectionsStr);

    // Recompute similarity against existing product history right before persisting
    const existingHistory = db
      .prepare('SELECT * FROM content_history WHERE product_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(product.id);
    const simResult = computeSimilarityAgainstHistory(cleanBodyOnly, existingHistory);
    const finalUniqueness = Number.isFinite(Number(uniqueness_score))
      ? Number(uniqueness_score)
      : simResult.uniquenessScore;

    const finalTitle = String(title || `${cleanProductName} - ${String(header).trim()}`).trim().slice(0, 120);

    let descId;
    db.exec('BEGIN');
    try {
      const descRes = db
        .prepare(`
          INSERT INTO descriptions (
            title, product_id, product_name, page_id, cta_profile_id, header,
            product_details, angle, category, content, sections_json, hashtags_json,
            uniqueness_score, status, txt_filename, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)
        `)
        .run(
          finalTitle,
          product.id,
          cleanProductName,
          pageId,
          ctaId,
          String(header).trim(),
          product_details,
          angle,
          category,
          String(content).trim(),
          sectionsStr,
          hashtagsStr,
          finalUniqueness,
          validStatus,
          now,
          now,
        );

      descId = getInsertId(descRes);

      const highlightsSummary = Array.isArray(sections?.highlights)
        ? sections.highlights.slice(0, 3).join(' | ')
        : '';
      const audienceSummary = Array.isArray(sections?.use_cases)
        ? sections.use_cases.slice(0, 2).join(' | ')
        : '';

      db.prepare(`
        INSERT INTO content_history (
          product_id, page_id, description_id, header, description_text, body_only_text,
          angle, angle_summary, highlights_summary, audience_summary, similarity_score,
          ai_provider, ai_model, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        product.id,
        pageId,
        descId,
        String(header).trim(),
        String(content).trim(),
        cleanBodyOnly,
        angle,
        angle,
        highlightsSummary,
        audienceSummary,
        simResult.maxSimilarity,
        ai_provider,
        ai_model,
        now,
      );

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (getAutoSyncFlag(db)) {
      syncDescriptionTxt(db, descId, exportDir);
    }

    const saved = db
      .prepare(`
        SELECT d.*, p.name AS page_name, p.folder_name AS page_folder, p.cta_key, p.accent_color,
               c.name AS cta_profile_name
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        LEFT JOIN cta_profiles c ON c.id = d.cta_profile_id
        WHERE d.id = ?
      `)
      .get(descId);

    res.status(201).json(formatDescription(saved));
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM descriptions WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบ Description ที่ต้องการแก้ไข' });
    }

    const body = req.body || {};
    const nextPageId = body.page_id !== undefined ? Number(body.page_id) : existing.page_id;
    const nextCtaId = body.cta_profile_id !== undefined
      ? (body.cta_profile_id ? Number(body.cta_profile_id) : null)
      : existing.cta_profile_id;

    if (nextCtaId) {
      const cta = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(nextCtaId);
      if (!cta || cta.page_id !== nextPageId) {
        return res.status(400).json({ error: 'CTA Profile ไม่ตรงกับเพจของโพสต์นี้' });
      }
    }

    const nextStatus = body.status !== undefined ? body.status : existing.status;
    if (!['Draft', 'Ready', 'Published'].includes(nextStatus)) {
      return res.status(400).json({ error: 'สถานะต้องเป็น Draft, Ready หรือ Published เท่านั้น' });
    }

    const nextContent = body.content !== undefined ? String(body.content).trim() : existing.content;
    const nextHeader = body.header !== undefined ? String(body.header).trim() : existing.header;
    const nextTitle = body.title !== undefined ? String(body.title).trim() : existing.title;
    const nextAngle = body.angle !== undefined ? body.angle : existing.angle;
    const nextCategory = body.category !== undefined ? body.category : existing.category;
    const nextDetails = body.product_details !== undefined ? body.product_details : existing.product_details;
    const nextSectionsStr = body.sections !== undefined
      ? (typeof body.sections === 'string' ? body.sections : JSON.stringify(body.sections))
      : existing.sections_json;
    const nextHashtagsStr = body.hashtags !== undefined
      ? (typeof body.hashtags === 'string' ? body.hashtags : JSON.stringify(body.hashtags))
      : existing.hashtags_json;
    const nextPlannedDate = body.planned_date !== undefined
      ? (body.planned_date ? extractDateKey(body.planned_date) : null)
      : existing.planned_date;
    const nextPlannedTime = body.planned_time !== undefined
      ? String(body.planned_time || '').trim().slice(0, 5)
      : (existing.planned_time || '');
    let nextPublishedAt = body.published_at !== undefined
      ? (body.published_at ? extractDateKey(body.published_at) : null)
      : existing.published_at;
    if (nextStatus === 'Published' && !nextPublishedAt) {
      nextPublishedAt = nextPlannedDate || todayDateKey();
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE descriptions SET
        title = ?, page_id = ?, cta_profile_id = ?, header = ?, product_details = ?,
        angle = ?, category = ?, content = ?, sections_json = ?, hashtags_json = ?,
        status = ?, planned_date = ?, planned_time = ?, published_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextTitle,
      nextPageId,
      nextCtaId,
      nextHeader,
      nextDetails,
      nextAngle,
      nextCategory,
      nextContent,
      nextSectionsStr,
      nextHashtagsStr,
      nextStatus,
      nextPlannedDate,
      nextPlannedTime,
      nextPublishedAt,
      now,
      id,
    );

    db.prepare(`
      UPDATE content_history
      SET header = ?, description_text = ?, angle = ?
      WHERE description_id = ?
    `).run(nextHeader, nextContent, nextAngle, id);

    // Keep linked Content Planner post cards synchronized when a Description is edited
    db.prepare(`
      UPDATE planner_posts SET
        page_id = ?,
        header = ?,
        description_text = ?,
        status = CASE
          WHEN ? = 'Published' THEN 'Published'
          WHEN ? = 'Draft' THEN 'Draft'
          WHEN status = 'Draft' THEN 'Planned'
          ELSE status
        END,
        published_at = CASE
          WHEN ? = 'Published' THEN COALESCE(NULLIF(published_at, ''), ?)
          ELSE published_at
        END,
        updated_at = ?
      WHERE description_id = ?
    `).run(
      nextPageId,
      nextHeader,
      nextContent,
      nextStatus,
      nextStatus,
      nextStatus,
      nextPublishedAt || todayDateKey(),
      now,
      id,
    );

    if (getAutoSyncFlag(db)) {
      syncDescriptionTxt(db, id, exportDir);
    }

    const updated = db
      .prepare(`
        SELECT d.*, p.name AS page_name, p.folder_name AS page_folder, p.cta_key, p.accent_color,
               c.name AS cta_profile_name
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        LEFT JOIN cta_profiles c ON c.id = d.cta_profile_id
        WHERE d.id = ?
      `)
      .get(id);

    res.json(formatDescription(updated));
  });

  router.post('/:id/duplicate', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM descriptions WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบ Description ที่ต้องการทำสำเนา' });
    }

    const now = new Date().toISOString();
    const copyTitle = `${existing.title} (สำเนา)`.slice(0, 120);
    const resIns = db
      .prepare(`
        INSERT INTO descriptions (
          title, product_id, product_name, page_id, cta_profile_id, header,
          product_details, angle, category, content, sections_json, hashtags_json,
          uniqueness_score, status, txt_filename, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', '', ?, ?)
      `)
      .run(
        copyTitle,
        existing.product_id,
        existing.product_name,
        existing.page_id,
        existing.cta_profile_id,
        existing.header,
        existing.product_details,
        existing.angle,
        existing.category,
        existing.content,
        existing.sections_json,
        existing.hashtags_json,
        existing.uniqueness_score,
        now,
        now,
      );

    const newId = getInsertId(resIns);
    if (getAutoSyncFlag(db)) {
      syncDescriptionTxt(db, newId, exportDir);
    }

    const created = db
      .prepare(`
        SELECT d.*, p.name AS page_name, p.folder_name AS page_folder, p.cta_key, p.accent_color,
               c.name AS cta_profile_name
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        LEFT JOIN cta_profiles c ON c.id = d.cta_profile_id
        WHERE d.id = ?
      `)
      .get(newId);

    res.status(201).json(formatDescription(created));
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(`
        SELECT d.*, p.folder_name
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        WHERE d.id = ?
      `)
      .get(id);

    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบ Description ที่ต้องการลบ' });
    }

    deleteDescriptionTxt(existing.folder_name, existing.txt_filename, exportDir);
    db.prepare('DELETE FROM descriptions WHERE id = ?').run(id);

    res.json({ deleted: true, id });
  });

  router.get('/:id/txt', (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(`
        SELECT d.*, p.folder_name
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        WHERE d.id = ?
      `)
      .get(id);

    if (!row) {
      return res.status(404).json({ error: 'ไม่พบ Description ที่ต้องการส่งออก' });
    }

    const filename = row.txt_filename || `${sanitizeFilename(row.title || row.product_name)}.txt`;
    const encoded = encodeURIComponent(filename);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="description_${row.id}.txt"; filename*=UTF-8''${encoded}`);
    res.send(`${String(row.content || '').trim()}\n`);
  });

  return router;
}
