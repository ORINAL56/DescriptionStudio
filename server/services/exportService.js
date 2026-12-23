import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { getInsertId, ROOT_DIR, safeJsonParse } from '../db/database.js';

export const DEFAULT_EXPORT_DIR = process.env.EXPORT_DIR || path.join(ROOT_DIR, 'POST_DESCRIPTION');

/**
 * Sanitize folder name to uppercase ASCII + underscores (e.g., MY_BRAND).
 * @param {string} name
 * @returns {string}
 */
export function sanitizeFolderName(name) {
  const cleaned = String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'PAGE_FOLDER';
}

/**
 * Sanitize filename preserving Thai characters, ASCII letters/digits, hyphens, underscores.
 * @param {string} str
 * @returns {string}
 */
export function sanitizeFilename(str) {
  const cleaned = String(str || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (cleaned || 'post').slice(0, 50);
}

/**
 * Ensure POST_DESCRIPTION/<PAGE_FOLDER> exists for every active page.
 */
export function ensurePageFolders(db, exportRoot = DEFAULT_EXPORT_DIR) {
  fs.mkdirSync(exportRoot, { recursive: true });
  const pages = db.prepare('SELECT id, name, folder_name FROM pages WHERE is_active = 1').all();
  for (const page of pages) {
    fs.mkdirSync(path.join(exportRoot, page.folder_name), { recursive: true });
  }
}

/**
 * Build canonical .txt filename for a description record.
 */
function buildTxtFilename(desc) {
  const datePart = String(desc.created_at || new Date().toISOString())
    .slice(0, 10)
    .replace(/-/g, '');
  const slugPart = sanitizeFilename(desc.title || desc.product_name || 'post');
  return `${datePart}_${desc.id}_${slugPart}.txt`;
}

/**
 * Remove a previously synced TXT file safely.
 */
export function deleteDescriptionTxt(pageFolder, txtFilename, exportRoot = DEFAULT_EXPORT_DIR) {
  if (!pageFolder || !txtFilename) return;
  const fullPath = path.join(exportRoot, pageFolder, txtFilename);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

/**
 * Write ONLY clean Facebook-ready post text (zero metadata) to POST_DESCRIPTION/<PAGE_FOLDER>/<file>.txt
 */
export function syncDescriptionTxt(db, descriptionId, exportRoot = DEFAULT_EXPORT_DIR) {
  const row = db
    .prepare(`
      SELECT d.*, p.folder_name
      FROM descriptions d
      JOIN pages p ON p.id = d.page_id
      WHERE d.id = ?
    `)
    .get(descriptionId);

  if (!row) return null;

  const folderDir = path.join(exportRoot, row.folder_name);
  fs.mkdirSync(folderDir, { recursive: true });

  const nextFilename = buildTxtFilename(row);
  if (row.txt_filename && row.txt_filename !== nextFilename) {
    deleteDescriptionTxt(row.folder_name, row.txt_filename, exportRoot);
  }

  const filePath = path.join(folderDir, nextFilename);
  fs.writeFileSync(filePath, `${String(row.content || '').trim()}\n`, 'utf8');

  if (row.txt_filename !== nextFilename) {
    db.prepare('UPDATE descriptions SET txt_filename = ? WHERE id = ?').run(nextFilename, row.id);
  }

  return {
    descriptionId: row.id,
    folderName: row.folder_name,
    filename: nextFilename,
    filePath,
  };
}

/**
 * Sync all descriptions in DB to POST_DESCRIPTION/<PAGE_FOLDER>/*.txt.
 */
export function syncAllDescriptions(db, exportRoot = DEFAULT_EXPORT_DIR) {
  ensurePageFolders(db, exportRoot);
  const rows = db
    .prepare(`
      SELECT d.id, p.folder_name
      FROM descriptions d
      JOIN pages p ON p.id = d.page_id
      ORDER BY d.id ASC
    `)
    .all();

  const perPage = {};
  for (const row of rows) {
    const synced = syncDescriptionTxt(db, row.id, exportRoot);
    if (synced) {
      perPage[synced.folderName] = (perPage[synced.folderName] || 0) + 1;
    }
  }

  return {
    exportRoot,
    totalSynced: rows.length,
    perPage,
  };
}

/**
 * Return folder & file counts per page under POST_DESCRIPTION/.
 */
export function getExportStatus(db, exportRoot = DEFAULT_EXPORT_DIR) {
  ensurePageFolders(db, exportRoot);
  const pages = db.prepare('SELECT id, name, slug, folder_name, cta_key, accent_color FROM pages ORDER BY id ASC').all();

  const folders = pages.map((page) => {
    const folderPath = path.join(exportRoot, page.folder_name);
    let txtFiles = [];
    if (fs.existsSync(folderPath)) {
      txtFiles = fs.readdirSync(folderPath).filter((f) => f.toLowerCase().endsWith('.txt'));
    }
    const dbCountRow = db
      .prepare('SELECT COUNT(*) AS count FROM descriptions WHERE page_id = ?')
      .get(page.id);

    return {
      page_id: page.id,
      page_name: page.name,
      slug: page.slug,
      folder_name: page.folder_name,
      cta_key: page.cta_key || `${page.folder_name}_CTA`,
      accent_color: page.accent_color,
      folder_path: folderPath,
      txt_file_count: txtFiles.length,
      db_count: dbCountRow.count,
      files: txtFiles.slice(0, 20),
    };
  });

  return {
    exportRoot,
    folders,
  };
}

/**
 * Build an in-memory ZIP archive with POST_DESCRIPTION/<PAGE_FOLDER>/*.txt containing clean post copy only.
 */
export async function buildZipBuffer(db, { pageId = null, status = null } = {}) {
  const zip = new JSZip();
  const rootZip = zip.folder('POST_DESCRIPTION');

  const pageWhere = pageId ? 'WHERE id = ?' : '';
  const pages = pageId
    ? db.prepare(`SELECT id, folder_name FROM pages ${pageWhere}`).all(Number(pageId))
    : db.prepare('SELECT id, folder_name FROM pages ORDER BY id ASC').all();

  for (const p of pages) {
    rootZip.folder(p.folder_name);
  }

  const conditions = [];
  const params = [];
  if (pageId) {
    conditions.push('d.page_id = ?');
    params.push(Number(pageId));
  }
  if (status) {
    conditions.push('d.status = ?');
    params.push(status);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const descriptions = db
    .prepare(`
      SELECT d.*, p.folder_name
      FROM descriptions d
      JOIN pages p ON p.id = d.page_id
      ${whereClause}
      ORDER BY p.id ASC, d.created_at DESC
    `)
    .all(...params);

  for (const desc of descriptions) {
    const filename = desc.txt_filename || buildTxtFilename(desc);
    rootZip.folder(desc.folder_name).file(filename, `${String(desc.content || '').trim()}\n`);
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * Export full database backup JSON (excluding secret API keys).
 */
export function createJsonBackup(db) {
  const pages = db.prepare('SELECT * FROM pages ORDER BY id ASC').all().map((p) => {
    const safePage = { ...p };
    // Never leak secret OAuth tokens / Page Access Tokens inside backup JSON files
    delete safePage.fb_page_access_token;
    delete safePage.yt_client_secret;
    delete safePage.yt_refresh_token;
    return {
      ...safePage,
      default_hashtags: safeJsonParse(p.default_hashtags_json, []),
    };
  });
  const cta_profiles = db.prepare('SELECT * FROM cta_profiles ORDER BY id ASC').all();
  const products = db.prepare('SELECT * FROM products ORDER BY id ASC').all();
  const descriptions = db.prepare('SELECT * FROM descriptions ORDER BY id ASC').all();
  const content_history = db.prepare('SELECT * FROM content_history ORDER BY id ASC').all();
  const planner_posts = db.prepare('SELECT * FROM planner_posts ORDER BY id ASC').all();

  return {
    version: 2,
    app: 'descriptionstudio',
    exported_at: new Date().toISOString(),
    pages,
    cta_profiles,
    products,
    descriptions,
    content_history,
    planner_posts,
  };
}

/**
 * Restore JSON backup safely inside a SQLite transaction and re-sync TXT files.
 */
export function restoreJsonBackup(db, payload, mode = 'merge', exportRoot = DEFAULT_EXPORT_DIR) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.pages)) {
    throw new Error('ไฟล์ Backup JSON ไม่ถูกต้อง (ไม่พบโครงสร้าง pages)');
  }

  const now = new Date().toISOString();
  const pageIdMap = new Map();
  const ctaIdMap = new Map();
  const productIdMap = new Map();
  const descIdMap = new Map();

  let restoredCounts = {
    pages: 0,
    cta_profiles: 0,
    products: 0,
    descriptions: 0,
    content_history: 0,
    planner_posts: 0,
  };

  db.exec('BEGIN');
  try {
    if (mode === 'replace') {
      db.exec('DELETE FROM planner_posts;');
      db.exec('DELETE FROM content_history;');
      db.exec('DELETE FROM descriptions;');
      db.exec('DELETE FROM products;');
      db.exec('DELETE FROM cta_profiles;');
      db.exec('DELETE FROM pages;');
    }

    // 1. Pages
    for (const p of payload.pages) {
      const existing = db.prepare('SELECT id FROM pages WHERE slug = ?').get(p.slug);
      const hashtagsJson = p.default_hashtags_json || JSON.stringify(p.default_hashtags || []);
      const folderName = sanitizeFolderName(p.folder_name || p.slug);
      const ctaKey = p.cta_key || `${folderName}_CTA`;
      if (existing) {
        db.prepare(`
          UPDATE pages SET
            folder_name = ?, cta_key = ?, name = ?, tagline = ?, brand_tone = ?, brand_description = ?,
            phone = ?, line_id = ?, line_url = ?, website = ?, facebook_url = ?,
            address = ?, footer_text = ?, default_hashtags_json = ?, accent_color = ?,
            is_active = ?, updated_at = ?
          WHERE id = ?
        `).run(
          folderName,
          ctaKey,
          p.name,
          p.tagline || '',
          p.brand_tone || '',
          p.brand_description || '',
          p.phone || '',
          p.line_id || '',
          p.line_url || '',
          p.website || '',
          p.facebook_url || '',
          p.address || '',
          p.footer_text || '',
          hashtagsJson,
          p.accent_color || '#2563EB',
          p.is_active ?? 1,
          now,
          existing.id,
        );
        pageIdMap.set(p.id, existing.id);
      } else {
        const res = db.prepare(`
          INSERT INTO pages (
            slug, folder_name, cta_key, name, tagline, brand_tone, brand_description,
            phone, line_id, line_url, website, facebook_url, address, footer_text,
            default_hashtags_json, accent_color, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          p.slug,
          folderName,
          ctaKey,
          p.name,
          p.tagline || '',
          p.brand_tone || '',
          p.brand_description || '',
          p.phone || '',
          p.line_id || '',
          p.line_url || '',
          p.website || '',
          p.facebook_url || '',
          p.address || '',
          p.footer_text || '',
          hashtagsJson,
          p.accent_color || '#2563EB',
          p.is_active ?? 1,
          p.created_at || now,
          now,
        );
        pageIdMap.set(p.id, getInsertId(res));
      }
      restoredCounts.pages += 1;
    }

    // 2. CTA Profiles
    for (const c of payload.cta_profiles || []) {
      const mappedPageId = pageIdMap.get(c.page_id);
      if (!mappedPageId) continue;
      const existing = db
        .prepare('SELECT id FROM cta_profiles WHERE page_id = ? AND name = ?')
        .get(mappedPageId, c.name);
      if (existing) {
        db.prepare(`
          UPDATE cta_profiles SET cta_key = ?, headline = ?, body_template = ?, is_default = ?, updated_at = ?
          WHERE id = ?
        `).run(c.cta_key || '', c.headline || '', c.body_template || '', c.is_default ? 1 : 0, now, existing.id);
        ctaIdMap.set(c.id, existing.id);
      } else {
        const res = db.prepare(`
          INSERT INTO cta_profiles (page_id, cta_key, name, headline, body_template, is_default, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(mappedPageId, c.cta_key || '', c.name, c.headline || '', c.body_template || '', c.is_default ? 1 : 0, c.created_at || now, now);
        ctaIdMap.set(c.id, getInsertId(res));
      }
      restoredCounts.cta_profiles += 1;
    }

    // 3. Products
    for (const prod of payload.products || []) {
      const norm = String(prod.normalized_name || prod.name || '').trim().toLowerCase();
      if (!norm) continue;
      const mappedDefaultPage = prod.default_page_id ? (pageIdMap.get(prod.default_page_id) || null) : null;
      const existing = db.prepare('SELECT id FROM products WHERE normalized_name = ?').get(norm);
      if (existing) {
        db.prepare(`
          UPDATE products SET name = ?, default_page_id = ?, category = ?, base_details = ?, updated_at = ?
          WHERE id = ?
        `).run(prod.name, mappedDefaultPage, prod.category || '', prod.base_details || '', now, existing.id);
        productIdMap.set(prod.id, existing.id);
      } else {
        const res = db.prepare(`
          INSERT INTO products (normalized_name, name, default_page_id, category, base_details, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(norm, prod.name, mappedDefaultPage, prod.category || '', prod.base_details || '', prod.created_at || now, now);
        productIdMap.set(prod.id, getInsertId(res));
      }
      restoredCounts.products += 1;
    }

    // 4. Descriptions
    for (const d of payload.descriptions || []) {
      const mappedPageId = pageIdMap.get(d.page_id);
      const mappedProdId = productIdMap.get(d.product_id);
      if (!mappedPageId || !mappedProdId) continue;
      const mappedCtaId = d.cta_profile_id ? (ctaIdMap.get(d.cta_profile_id) || null) : null;

      const duplicateCheck = mode === 'merge'
        ? db.prepare('SELECT id FROM descriptions WHERE page_id = ? AND header = ? AND content = ?').get(mappedPageId, d.header, d.content)
        : null;

      if (duplicateCheck) {
        descIdMap.set(d.id, duplicateCheck.id);
        continue;
      }

      const validStatus = ['Draft', 'Ready', 'Published'].includes(d.status) ? d.status : 'Draft';
      const res = db.prepare(`
        INSERT INTO descriptions (
          title, product_id, product_name, page_id, cta_profile_id, header,
          product_details, angle, category, content, sections_json, hashtags_json,
          uniqueness_score, status, txt_filename, planned_date, planned_time, published_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
      `).run(
        d.title || d.header,
        mappedProdId,
        d.product_name,
        mappedPageId,
        mappedCtaId,
        d.header,
        d.product_details || '',
        d.angle || '',
        d.category || '',
        d.content,
        d.sections_json || '{}',
        d.hashtags_json || '[]',
        d.uniqueness_score ?? 100,
        validStatus,
        d.planned_date || null,
        d.planned_time || '',
        d.published_at || null,
        d.created_at || now,
        d.updated_at || now,
      );
      descIdMap.set(d.id, getInsertId(res));
      restoredCounts.descriptions += 1;
    }

    // 5. Content History
    for (const h of payload.content_history || []) {
      const mappedPageId = pageIdMap.get(h.page_id);
      const mappedProdId = productIdMap.get(h.product_id);
      if (!mappedPageId || !mappedProdId) continue;
      const mappedDescId = h.description_id ? (descIdMap.get(h.description_id) || null) : null;

      const existsHistory = mode === 'merge'
        ? db.prepare('SELECT id FROM content_history WHERE product_id = ? AND page_id = ? AND header = ? AND body_only_text = ?')
            .get(mappedProdId, mappedPageId, h.header, h.body_only_text || h.description_text)
        : null;

      if (existsHistory) continue;

      db.prepare(`
        INSERT INTO content_history (
          product_id, page_id, description_id, header, description_text, body_only_text,
          angle, angle_summary, highlights_summary, audience_summary, similarity_score,
          ai_provider, ai_model, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        mappedProdId,
        mappedPageId,
        mappedDescId,
        h.header,
        h.description_text,
        h.body_only_text || h.description_text,
        h.angle || '',
        h.angle_summary || '',
        h.highlights_summary || '',
        h.audience_summary || '',
        h.similarity_score ?? 0,
        h.ai_provider || 'demo',
        h.ai_model || '',
        h.created_at || now,
      );
      restoredCounts.content_history += 1;
    }

    // 6. Planner Posts
    for (const pp of payload.planner_posts || []) {
      const mappedPageId = pageIdMap.get(pp.page_id);
      const mappedProdId = productIdMap.get(pp.product_id);
      if (!mappedPageId || !mappedProdId) continue;
      const mappedDescId = pp.description_id ? (descIdMap.get(pp.description_id) || null) : null;

      const existsPlanner = mode === 'merge'
        ? db.prepare(`
            SELECT id FROM planner_posts
            WHERE product_id = ? AND page_id = ? AND header = ? AND COALESCE(planned_date, '') = ?
          `).get(mappedProdId, mappedPageId, pp.header, pp.planned_date || '')
        : null;

      if (existsPlanner) continue;

      const validPlannerStatus = ['Draft', 'Planned', 'Scheduled', 'Published'].includes(pp.status)
        ? pp.status
        : 'Planned';
      const validMediaType = ['text', 'image', 'video'].includes(pp.media_type)
        ? pp.media_type
        : pp.image_url
        ? 'image'
        : 'text';
      const validYtPrivacy = ['public', 'unlisted', 'private'].includes(pp.yt_privacy)
        ? pp.yt_privacy
        : 'public';

      db.prepare(`
        INSERT INTO planner_posts (
          description_id, product_id, page_id, header, description_text,
          planned_date, planned_time, published_at, status, image_url, notes,
          media_type, media_items_json, target_platforms_json,
          yt_title, yt_privacy, yt_is_shorts, publish_results_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        mappedDescId,
        mappedProdId,
        mappedPageId,
        pp.header,
        pp.description_text,
        pp.planned_date || null,
        pp.planned_time || '',
        pp.published_at || null,
        validPlannerStatus,
        pp.image_url || '',
        pp.notes || '',
        validMediaType,
        pp.media_items_json || '[]',
        pp.target_platforms_json || '["facebook"]',
        pp.yt_title || '',
        validYtPrivacy,
        pp.yt_is_shorts ? 1 : 0,
        pp.publish_results_json || '{}',
        pp.created_at || now,
        pp.updated_at || now,
      );
      restoredCounts.planner_posts += 1;
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  syncAllDescriptions(db, exportRoot);
  return {
    mode,
    restored: restoredCounts,
  };
}
