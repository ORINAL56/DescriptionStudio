import express from 'express';
import { getInsertId, safeJsonParse } from '../db/database.js';
import { syncDescriptionTxt } from '../services/exportService.js';
import { contentContainsPlaceholders, normalizeProductName } from '../services/guardrails.js';
import {
  annotatePostsWithDuplicates,
  autoPublishDuePosts,
  checkDuplicateProductPost,
  extractDateKey,
  getDuplicateWindowDays,
  isValidDateKey,
  mapPlannerStatusToDescriptionStatus,
  todayDateKey,
  VALID_PLANNER_STATUSES,
} from '../services/plannerService.js';

function getAutoSyncFlag(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'auto_sync_txt'").get();
  return row ? row.value !== 'false' : true;
}

const PLANNER_SELECT_SQL = `
  SELECT pp.*,
    pr.name AS product_name,
    pr.category AS product_category,
    pg.name AS page_name,
    pg.slug AS page_slug,
    pg.folder_name AS page_folder,
    pg.accent_color AS accent_color,
    d.title AS description_title,
    d.angle AS description_angle,
    d.category AS description_category,
    d.txt_filename AS txt_filename,
    d.status AS description_status
  FROM planner_posts pp
  JOIN products pr ON pr.id = pp.product_id
  JOIN pages pg ON pg.id = pp.page_id
  LEFT JOIN descriptions d ON d.id = pp.description_id
`;

function normalizeMediaItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => it && typeof it === 'object' && (it.url || it.filename))
    .map((it) => ({
      filename: it.filename ? String(it.filename) : '',
      original_name: it.original_name ? String(it.original_name) : '',
      kind: it.kind === 'video' ? 'video' : it.kind === 'thumbnail' ? 'thumbnail' : 'image',
      mime_type: it.mime_type ? String(it.mime_type) : '',
      size: Number(it.size || 0) || 0,
      width: Number(it.width || 0) || 0,
      height: Number(it.height || 0) || 0,
      url: String(it.url || '').trim(),
    }));
}

function normalizeTargetPlatforms(platforms, mediaType = 'text') {
  const valid = Array.isArray(platforms)
    ? [...new Set(platforms.filter((p) => p === 'facebook' || p === 'youtube'))]
    : ['facebook'];
  // YouTube only supports video posts
  const filtered = mediaType === 'video' ? valid : valid.filter((p) => p !== 'youtube');
  return filtered.length > 0 ? filtered : ['facebook'];
}

function formatPlannerPost(row) {
  if (!row) return null;
  const mediaItems = safeJsonParse(row.media_items_json, []);
  const targetPlatforms = safeJsonParse(row.target_platforms_json, ['facebook']);
  const publishResults = safeJsonParse(row.publish_results_json, {});
  const inferredMediaType =
    row.media_type && ['text', 'image', 'video'].includes(row.media_type)
      ? row.media_type
      : Array.isArray(mediaItems) && mediaItems.some((m) => m.kind === 'video')
      ? 'video'
      : (Array.isArray(mediaItems) && mediaItems.length > 0) || row.image_url
      ? 'image'
      : 'text';
  return {
    ...row,
    media_type: inferredMediaType,
    media_items: Array.isArray(mediaItems) ? mediaItems : [],
    target_platforms: Array.isArray(targetPlatforms) ? targetPlatforms : ['facebook'],
    yt_title: row.yt_title || '',
    yt_privacy: row.yt_privacy || 'public',
    yt_is_shorts: Boolean(row.yt_is_shorts),
    publish_results: publishResults && typeof publishResults === 'object' ? publishResults : {},
    has_placeholder_warning: contentContainsPlaceholders(row.description_text),
  };
}

function getEnrichedPlannerPost(db, id, windowDays) {
  const row = db.prepare(`${PLANNER_SELECT_SQL} WHERE pp.id = ?`).get(id);
  if (!row) return null;
  const formatted = formatPlannerPost(row);
  return annotatePostsWithDuplicates(db, [formatted], windowDays)[0];
}

function resolveOrCreateProduct(db, { product_id, product_name, pageId, now }) {
  if (product_id) {
    const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(product_id));
    if (prod) return prod;
  }
  const cleanName = String(product_name || '').trim();
  if (!cleanName) return null;
  const norm = normalizeProductName(cleanName);
  const existing = db.prepare('SELECT * FROM products WHERE normalized_name = ?').get(norm);
  if (existing) return existing;

  const ins = db
    .prepare(`
      INSERT INTO products (normalized_name, name, default_page_id, category, base_details, created_at, updated_at)
      VALUES (?, ?, ?, '', '', ?, ?)
    `)
    .run(norm, cleanName, pageId, now, now);
  return db.prepare('SELECT * FROM products WHERE id = ?').get(getInsertId(ins));
}

export function createPlannerRouter(db, exportDir, nowFn = () => new Date()) {
  const router = express.Router();

  router.get('/', (req, res) => {
    autoPublishDuePosts(db, nowFn());

    const startDate = extractDateKey(req.query.start_date);
    const endDate = extractDateKey(req.query.end_date);
    const monthParam = /^\d{4}-\d{2}$/.test(String(req.query.month || '').trim())
      ? String(req.query.month).trim()
      : todayDateKey().slice(0, 7);
    const pageId = req.query.page_id ? Number(req.query.page_id) : null;
    const statusFilter = req.query.status ? String(req.query.status).trim() : '';
    const q = String(req.query.q || '').trim().toLowerCase();
    const windowDays = getDuplicateWindowDays(db, req.query.window_days);

    // 1. Scheduled planner posts
    const conditions = ["pp.planned_date IS NOT NULL AND pp.planned_date != ''"];
    const params = [];

    if (startDate) {
      conditions.push('pp.planned_date >= ?');
      params.push(startDate);
    }
    if (endDate) {
      conditions.push('pp.planned_date <= ?');
      params.push(endDate);
    }
    if (pageId) {
      conditions.push('pp.page_id = ?');
      params.push(pageId);
    }
    if (statusFilter && VALID_PLANNER_STATUSES.includes(statusFilter)) {
      conditions.push('pp.status = ?');
      params.push(statusFilter);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const rawPosts = db
      .prepare(`
        ${PLANNER_SELECT_SQL}
        ${where}
        ORDER BY pp.planned_date ASC, CASE WHEN pp.planned_time = '' THEN '99:99' ELSE pp.planned_time END ASC, pp.id ASC
      `)
      .all(...params)
      .map(formatPlannerPost);

    const filteredPosts = q
      ? rawPosts.filter((p) =>
          `${p.product_name} ${p.header} ${p.description_text} ${p.page_name}`.toLowerCase().includes(q),
        )
      : rawPosts;

    const posts = annotatePostsWithDuplicates(db, filteredPosts, windowDays);

    // 2. Unscheduled posts: legacy/unassigned descriptions + explicitly unscheduled planner_posts
    const descConditions = [
      "NOT EXISTS (SELECT 1 FROM planner_posts pp WHERE pp.description_id = d.id AND pp.planned_date IS NOT NULL AND pp.planned_date != '')",
      "NOT EXISTS (SELECT 1 FROM planner_posts pp WHERE pp.description_id = d.id AND (pp.planned_date IS NULL OR pp.planned_date = ''))",
    ];
    const descParams = [];
    if (pageId) {
      descConditions.push('d.page_id = ?');
      descParams.push(pageId);
    }

    const unlinkedDescriptions = db
      .prepare(`
        SELECT d.*, p.name AS page_name, p.folder_name AS page_folder, p.accent_color, p.cta_key
        FROM descriptions d
        JOIN pages p ON p.id = d.page_id
        WHERE ${descConditions.join(' AND ')}
        ORDER BY d.updated_at DESC, d.id DESC
      `)
      .all(...descParams)
      .map((d) => ({
        item_key: `desc-${d.id}`,
        source: 'description',
        planner_post_id: null,
        description_id: d.id,
        product_id: d.product_id,
        product_name: d.product_name,
        page_id: d.page_id,
        page_name: d.page_name,
        accent_color: d.accent_color,
        title: d.title,
        header: d.header,
        description_text: d.content,
        angle: d.angle || '',
        category: d.category || '',
        status: d.status === 'Published' ? 'Published' : d.status === 'Ready' ? 'Planned' : 'Draft',
        description_status: d.status,
        image_url: '',
        published_at: d.published_at || (d.status === 'Published' ? extractDateKey(d.created_at) : null),
        has_placeholder_warning: contentContainsPlaceholders(d.content),
        hashtags: safeJsonParse(d.hashtags_json, []),
        created_at: d.created_at,
        updated_at: d.updated_at,
      }));

    const unscheduledPlannerConditions = ["(pp.planned_date IS NULL OR pp.planned_date = '')"];
    const unscheduledPlannerParams = [];
    if (pageId) {
      unscheduledPlannerConditions.push('pp.page_id = ?');
      unscheduledPlannerParams.push(pageId);
    }

    const unscheduledPlannerPosts = db
      .prepare(`
        ${PLANNER_SELECT_SQL}
        WHERE ${unscheduledPlannerConditions.join(' AND ')}
        ORDER BY pp.updated_at DESC, pp.id DESC
      `)
      .all(...unscheduledPlannerParams)
      .map((pp) => ({
        item_key: `planner-${pp.id}`,
        source: 'planner',
        planner_post_id: pp.id,
        description_id: pp.description_id || null,
        product_id: pp.product_id,
        product_name: pp.product_name,
        page_id: pp.page_id,
        page_name: pp.page_name,
        accent_color: pp.accent_color,
        title: pp.description_title || pp.header,
        header: pp.header,
        description_text: pp.description_text,
        angle: pp.description_angle || '',
        category: pp.description_category || pp.product_category || '',
        status: pp.status,
        description_status: pp.description_status || mapPlannerStatusToDescriptionStatus(pp.status),
        image_url: pp.image_url || '',
        published_at: pp.published_at || null,
        has_placeholder_warning: contentContainsPlaceholders(pp.description_text),
        created_at: pp.created_at,
        updated_at: pp.updated_at,
      }));

    const combinedUnscheduled = [...unscheduledPlannerPosts, ...unlinkedDescriptions]
      .filter((item) => {
        if (!q) return true;
        return `${item.product_name} ${item.header} ${item.description_text} ${item.page_name}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));

    // 3. Monthly summary stats (for the active month and optional page filter)
    const monthConds = ['pp.planned_date LIKE ?'];
    const monthParams = [`${monthParam}-%`];
    if (pageId) {
      monthConds.push('pp.page_id = ?');
      monthParams.push(pageId);
    }

    const monthRows = db
      .prepare(`${PLANNER_SELECT_SQL} WHERE ${monthConds.join(' AND ')}`)
      .all(...monthParams)
      .map(formatPlannerPost);
    const annotatedMonth = annotatePostsWithDuplicates(db, monthRows, windowDays);

    const duplicateProductKeys = new Set();
    let publishedCount = 0;
    let scheduledCount = 0;
    let plannedCount = 0;
    let draftCount = 0;
    let duplicatePostsCount = 0;

    for (const row of annotatedMonth) {
      if (row.status === 'Published') publishedCount += 1;
      else if (row.status === 'Scheduled') scheduledCount += 1;
      else if (row.status === 'Planned') plannedCount += 1;
      else if (row.status === 'Draft') draftCount += 1;

      if (row.duplicate_warning?.is_duplicate) {
        duplicatePostsCount += 1;
        duplicateProductKeys.add(`${row.page_id}:${row.product_id}`);
      }
    }

    res.json({
      posts,
      unscheduled: combinedUnscheduled,
      stats: {
        month: monthParam,
        total_in_month: annotatedMonth.length,
        published: publishedCount,
        scheduled: scheduledCount,
        planned: plannedCount,
        planned_and_scheduled: plannedCount + scheduledCount,
        draft: draftCount,
        duplicate_posts_count: duplicatePostsCount,
        duplicate_products_count: duplicateProductKeys.size,
      },
      window_days: windowDays,
    });
  });

  router.get('/check-duplicate', (req, res) => {
    const result = checkDuplicateProductPost(db, {
      productId: req.query.product_id ? Number(req.query.product_id) : null,
      productName: req.query.product_name || '',
      pageId: req.query.page_id ? Number(req.query.page_id) : null,
      targetDate: req.query.target_date || '',
      windowDays: req.query.window_days,
      excludePostId: req.query.exclude_post_id ? Number(req.query.exclude_post_id) : null,
      excludeDescriptionId: req.query.exclude_description_id ? Number(req.query.exclude_description_id) : null,
    });
    res.json(result);
  });

  router.post('/check-duplicate', (req, res) => {
    const body = req.body || {};
    const result = checkDuplicateProductPost(db, {
      productId: body.product_id ? Number(body.product_id) : null,
      productName: body.product_name || '',
      pageId: body.page_id ? Number(body.page_id) : null,
      targetDate: body.target_date || '',
      windowDays: body.window_days,
      excludePostId: body.exclude_post_id ? Number(body.exclude_post_id) : null,
      excludeDescriptionId: body.exclude_description_id ? Number(body.exclude_description_id) : null,
    });
    res.json(result);
  });

  router.get('/:id', (req, res) => {
    autoPublishDuePosts(db, nowFn());

    const id = Number(req.params.id);
    const windowDays = getDuplicateWindowDays(db, req.query.window_days);
    const post = getEnrichedPlannerPost(db, id, windowDays);
    if (!post) {
      return res.status(404).json({ error: 'ไม่พบรายการโพสต์ใน Planner' });
    }
    res.json(post);
  });

  router.post('/', (req, res) => {
    const {
      page_id,
      product_id = null,
      product_name = '',
      description_id = null,
      header = '',
      description_text = '',
      planned_date = null,
      planned_time = '',
      published_at = null,
      status = 'Planned',
      image_url = '',
      notes = '',
      media_type,
      media_items = [],
      target_platforms = ['facebook'],
      yt_title = '',
      yt_privacy = 'public',
      yt_is_shorts = false,
      window_days,
    } = req.body || {};

    if (!page_id) {
      return res.status(400).json({ error: 'กรุณาเลือกเพจที่ต้องการโพสต์' });
    }
    if (!product_id && !String(product_name).trim()) {
      return res.status(400).json({ error: 'กรุณาระบุชื่อสินค้า' });
    }
    if (!String(header).trim() || !String(description_text).trim()) {
      return res.status(400).json({ error: 'กรุณากรอก Header และ Description ของโพสต์' });
    }
    if (!VALID_PLANNER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'สถานะโพสต์ไม่ถูกต้อง' });
    }
    if (planned_date && !isValidDateKey(String(planned_date))) {
      return res.status(400).json({ error: 'รูปแบบวันที่วางแผนไม่ถูกต้อง (YYYY-MM-DD)' });
    }
    if (published_at && !isValidDateKey(String(published_at))) {
      return res.status(400).json({ error: 'รูปแบบวันที่เผยแพร่จริงไม่ถูกต้อง (YYYY-MM-DD)' });
    }

    const pageId = Number(page_id);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }

    const now = new Date().toISOString();
    const cleanHeader = String(header).trim();
    const cleanText = String(description_text).trim();
    const cleanPlannedDate = planned_date ? extractDateKey(planned_date) : null;
    const cleanPlannedTime = String(planned_time || '').trim().slice(0, 5);
    const cleanPublishedAt = published_at
      ? extractDateKey(published_at)
      : status === 'Published'
      ? cleanPlannedDate || todayDateKey()
      : null;
    const cleanMediaItems = normalizeMediaItems(media_items);
    const cleanMediaType =
      media_type && ['text', 'image', 'video'].includes(media_type)
        ? media_type
        : cleanMediaItems.some((m) => m.kind === 'video')
        ? 'video'
        : cleanMediaItems.length > 0 || String(image_url || '').trim()
        ? 'image'
        : 'text';
    const cleanThumbItem = cleanMediaItems.find((m) => m.kind === 'thumbnail');
    const cleanFirstImageItem = cleanMediaItems.find((m) => m.kind === 'image');
    const cleanImageUrl =
      cleanMediaType === 'video'
        ? cleanThumbItem?.url || ''
        : cleanMediaType === 'image'
        ? cleanFirstImageItem?.url || String(image_url || '').trim()
        : '';
    const cleanPlatforms = normalizeTargetPlatforms(target_platforms, cleanMediaType);
    const cleanYtTitle = String(yt_title || '').trim().slice(0, 100);
    const cleanYtPrivacy = ['public', 'unlisted', 'private'].includes(yt_privacy) ? yt_privacy : 'public';
    const cleanYtIsShorts = yt_is_shorts ? 1 : 0;
    const cleanNotes = String(notes || '').trim();
    const mappedDescStatus = mapPlannerStatusToDescriptionStatus(status);

    let finalDescriptionId = description_id ? Number(description_id) : null;
    let newPostId;

    db.exec('BEGIN');
    try {
      const product = resolveOrCreateProduct(db, { product_id, product_name, pageId, now });
      if (!product) {
        throw new Error('ไม่สามารถบันทึกข้อมูลสินค้าได้');
      }

      if (finalDescriptionId) {
        const existingDesc = db.prepare('SELECT * FROM descriptions WHERE id = ?').get(finalDescriptionId);
        if (!existingDesc) {
          const err = new Error('ไม่พบ Description จากคลังที่เลือก');
          err.statusCode = 404;
          throw err;
        }
        db.prepare(`
          UPDATE descriptions SET
            page_id = ?, product_id = ?, product_name = ?, header = ?, content = ?,
            status = ?, planned_date = ?, planned_time = ?,
            published_at = COALESCE(?, published_at), updated_at = ?
          WHERE id = ?
        `).run(
          pageId,
          product.id,
          product.name,
          cleanHeader,
          cleanText,
          mappedDescStatus,
          cleanPlannedDate,
          cleanPlannedTime,
          cleanPublishedAt,
          now,
          finalDescriptionId,
        );
        db.prepare('UPDATE content_history SET header = ?, description_text = ? WHERE description_id = ?')
          .run(cleanHeader, cleanText, finalDescriptionId);
      } else {
        const title = `${product.name} - ${cleanHeader}`.slice(0, 120);
        const defaultCta = db
          .prepare('SELECT id FROM cta_profiles WHERE page_id = ? ORDER BY is_default DESC, id ASC LIMIT 1')
          .get(pageId);

        const descRes = db.prepare(`
          INSERT INTO descriptions (
            title, product_id, product_name, page_id, cta_profile_id, header,
            product_details, angle, category, content, sections_json, hashtags_json,
            uniqueness_score, status, txt_filename, planned_date, planned_time, published_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, '{}', '[]', 100, ?, '', ?, ?, ?, ?, ?)
        `).run(
          title,
          product.id,
          product.name,
          pageId,
          defaultCta?.id || null,
          cleanHeader,
          product.category || '',
          cleanText,
          mappedDescStatus,
          cleanPlannedDate,
          cleanPlannedTime,
          cleanPublishedAt,
          now,
          now,
        );
        finalDescriptionId = getInsertId(descRes);

        db.prepare(`
          INSERT INTO content_history (
            product_id, page_id, description_id, header, description_text, body_only_text,
            angle, angle_summary, highlights_summary, audience_summary, similarity_score,
            ai_provider, ai_model, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'planner', 'Content Planner', '', '', 0, 'manual', 'planner', ?)
        `).run(product.id, pageId, finalDescriptionId, cleanHeader, cleanText, cleanText, now);
      }

      const postRes = db.prepare(`
        INSERT INTO planner_posts (
          description_id, product_id, page_id, header, description_text,
          planned_date, planned_time, published_at, status, image_url, notes,
          media_type, media_items_json, target_platforms_json,
          yt_title, yt_privacy, yt_is_shorts, publish_results_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)
      `).run(
        finalDescriptionId,
        product.id,
        pageId,
        cleanHeader,
        cleanText,
        cleanPlannedDate,
        cleanPlannedTime,
        cleanPublishedAt,
        status,
        cleanImageUrl,
        cleanNotes,
        cleanMediaType,
        JSON.stringify(cleanMediaItems),
        JSON.stringify(cleanPlatforms),
        cleanYtTitle,
        cleanYtPrivacy,
        cleanYtIsShorts,
        now,
        now,
      );
      newPostId = getInsertId(postRes);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      if (err.statusCode) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }

    if (finalDescriptionId && getAutoSyncFlag(db)) {
      syncDescriptionTxt(db, finalDescriptionId, exportDir);
    }

    const windowDays = getDuplicateWindowDays(db, window_days);
    const created = getEnrichedPlannerPost(db, newPostId, windowDays);
    res.status(201).json(created);
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM planner_posts WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบรายการโพสต์ที่ต้องการแก้ไข' });
    }

    const body = req.body || {};
    const nextPageId = body.page_id !== undefined ? Number(body.page_id) : existing.page_id;
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(nextPageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }

    const nextStatus = body.status !== undefined ? body.status : existing.status;
    if (!VALID_PLANNER_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ error: 'สถานะโพสต์ไม่ถูกต้อง' });
    }

    if (body.planned_date && !isValidDateKey(String(body.planned_date))) {
      return res.status(400).json({ error: 'รูปแบบวันที่วางแผนไม่ถูกต้อง (YYYY-MM-DD)' });
    }
    if (body.published_at && !isValidDateKey(String(body.published_at))) {
      return res.status(400).json({ error: 'รูปแบบวันที่เผยแพร่จริงไม่ถูกต้อง (YYYY-MM-DD)' });
    }

    const nextHeader = body.header !== undefined ? String(body.header).trim() : existing.header;
    const nextText =
      body.description_text !== undefined ? String(body.description_text).trim() : existing.description_text;
    if (!nextHeader || !nextText) {
      return res.status(400).json({ error: 'Header และ Description ห้ามว่าง' });
    }

    const nextPlannedDate =
      body.planned_date !== undefined
        ? body.planned_date
          ? extractDateKey(body.planned_date)
          : null
        : existing.planned_date;
    const nextPlannedTime =
      body.planned_time !== undefined ? String(body.planned_time || '').trim().slice(0, 5) : existing.planned_time;

    let nextPublishedAt =
      body.published_at !== undefined
        ? body.published_at
          ? extractDateKey(body.published_at)
          : null
        : existing.published_at;
    if (nextStatus === 'Published' && !nextPublishedAt) {
      nextPublishedAt = nextPlannedDate || todayDateKey();
    }

    const nextMediaItems =
      body.media_items !== undefined
        ? normalizeMediaItems(body.media_items)
        : safeJsonParse(existing.media_items_json, []);
    const nextMediaType =
      body.media_type !== undefined && ['text', 'image', 'video'].includes(body.media_type)
        ? body.media_type
        : existing.media_type || (existing.image_url ? 'image' : 'text');
    const nextThumbItem = nextMediaItems.find((m) => m.kind === 'thumbnail');
    const nextFirstImageItem = nextMediaItems.find((m) => m.kind === 'image');
    const nextImageUrl =
      nextMediaType === 'video'
        ? nextThumbItem?.url || ''
        : nextMediaType === 'image'
        ? nextFirstImageItem?.url ||
          (body.image_url !== undefined ? String(body.image_url || '').trim() : existing.image_url)
        : body.image_url !== undefined
        ? String(body.image_url || '').trim()
        : '';
    const nextPlatforms =
      body.target_platforms !== undefined
        ? normalizeTargetPlatforms(body.target_platforms, nextMediaType)
        : normalizeTargetPlatforms(safeJsonParse(existing.target_platforms_json, ['facebook']), nextMediaType);
    const nextYtTitle =
      body.yt_title !== undefined ? String(body.yt_title || '').trim().slice(0, 100) : existing.yt_title || '';
    const nextYtPrivacy =
      body.yt_privacy !== undefined && ['public', 'unlisted', 'private'].includes(body.yt_privacy)
        ? body.yt_privacy
        : existing.yt_privacy || 'public';
    const nextYtIsShorts =
      body.yt_is_shorts !== undefined ? (body.yt_is_shorts ? 1 : 0) : existing.yt_is_shorts ? 1 : 0;
    const nextNotes = body.notes !== undefined ? String(body.notes || '').trim() : existing.notes;
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      let nextProduct = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.product_id);
      if (body.product_id !== undefined || body.product_name !== undefined) {
        const resolved = resolveOrCreateProduct(db, {
          product_id: body.product_id,
          product_name: body.product_name,
          pageId: nextPageId,
          now,
        });
        if (resolved) nextProduct = resolved;
      }

      db.prepare(`
        UPDATE planner_posts SET
          product_id = ?, page_id = ?, header = ?, description_text = ?,
          planned_date = ?, planned_time = ?, published_at = ?, status = ?,
          image_url = ?, notes = ?,
          media_type = ?, media_items_json = ?, target_platforms_json = ?,
          yt_title = ?, yt_privacy = ?, yt_is_shorts = ?,
          updated_at = ?
        WHERE id = ?
      `).run(
        nextProduct.id,
        nextPageId,
        nextHeader,
        nextText,
        nextPlannedDate,
        nextPlannedTime,
        nextPublishedAt,
        nextStatus,
        nextImageUrl,
        nextNotes,
        nextMediaType,
        JSON.stringify(nextMediaItems),
        JSON.stringify(nextPlatforms),
        nextYtTitle,
        nextYtPrivacy,
        nextYtIsShorts,
        now,
        id,
      );

      if (existing.description_id) {
        const mappedDescStatus = mapPlannerStatusToDescriptionStatus(nextStatus);
        db.prepare(`
          UPDATE descriptions SET
            page_id = ?, product_id = ?, product_name = ?, header = ?, content = ?,
            status = ?, planned_date = ?, planned_time = ?, published_at = ?, updated_at = ?
          WHERE id = ?
        `).run(
          nextPageId,
          nextProduct.id,
          nextProduct.name,
          nextHeader,
          nextText,
          mappedDescStatus,
          nextPlannedDate,
          nextPlannedTime,
          nextPublishedAt,
          now,
          existing.description_id,
        );

        db.prepare('UPDATE content_history SET header = ?, description_text = ? WHERE description_id = ?')
          .run(nextHeader, nextText, existing.description_id);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (existing.description_id && getAutoSyncFlag(db)) {
      syncDescriptionTxt(db, existing.description_id, exportDir);
    }

    const windowDays = getDuplicateWindowDays(db, body.window_days || req.query.window_days);
    res.json(getEnrichedPlannerPost(db, id, windowDays));
  });

  router.patch('/:id/move', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM planner_posts WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบรายการโพสต์ที่ต้องการย้าย' });
    }

    const body = req.body || {};
    const nextDate = body.planned_date ? extractDateKey(body.planned_date) : null;
    if (body.planned_date && !nextDate) {
      return res.status(400).json({ error: 'รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)' });
    }

    const nextTime =
      body.planned_time !== undefined ? String(body.planned_time || '').trim().slice(0, 5) : existing.planned_time;
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE planner_posts SET planned_date = ?, planned_time = ?, updated_at = ? WHERE id = ?').run(
        nextDate,
        nextTime,
        now,
        id,
      );

      if (existing.description_id) {
        db.prepare('UPDATE descriptions SET planned_date = ?, planned_time = ?, updated_at = ? WHERE id = ?').run(
          nextDate,
          nextTime,
          now,
          existing.description_id,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const windowDays = getDuplicateWindowDays(db, body.window_days || req.query.window_days);
    res.json(getEnrichedPlannerPost(db, id, windowDays));
  });

  router.post('/:id/duplicate', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM planner_posts WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบรายการโพสต์ที่ต้องการทำสำเนา' });
    }

    const body = req.body || {};
    const nextDate =
      body.planned_date !== undefined
        ? body.planned_date
          ? extractDateKey(body.planned_date)
          : null
        : existing.planned_date;
    const nextTime =
      body.planned_time !== undefined ? String(body.planned_time || '').trim().slice(0, 5) : existing.planned_time;
    const nextStatus =
      body.status && VALID_PLANNER_STATUSES.includes(body.status) ? body.status : 'Draft';
    const nextPublishedAt = nextStatus === 'Published' ? nextDate || todayDateKey() : null;
    const now = new Date().toISOString();

    const ins = db
      .prepare(`
        INSERT INTO planner_posts (
          description_id, product_id, page_id, header, description_text,
          planned_date, planned_time, published_at, status, image_url, notes,
          media_type, media_items_json, target_platforms_json,
          yt_title, yt_privacy, yt_is_shorts, publish_results_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)
      `)
      .run(
        existing.description_id,
        existing.product_id,
        existing.page_id,
        existing.header,
        existing.description_text,
        nextDate,
        nextTime,
        nextPublishedAt,
        nextStatus,
        existing.image_url,
        existing.notes,
        existing.media_type || (existing.image_url ? 'image' : 'text'),
        existing.media_items_json || '[]',
        existing.target_platforms_json || '["facebook"]',
        existing.yt_title || '',
        existing.yt_privacy || 'public',
        existing.yt_is_shorts ? 1 : 0,
        now,
        now,
      );

    const newId = getInsertId(ins);
    const windowDays = getDuplicateWindowDays(db, body.window_days || req.query.window_days);
    res.status(201).json(getEnrichedPlannerPost(db, newId, windowDays));
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM planner_posts WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบรายการโพสต์ที่ต้องการลบ' });
    }

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM planner_posts WHERE id = ?').run(id);
      if (existing.description_id) {
        const remaining = db
          .prepare(
            "SELECT COUNT(*) AS count FROM planner_posts WHERE description_id = ? AND planned_date IS NOT NULL AND planned_date != ''",
          )
          .get(existing.description_id);
        if (remaining.count === 0) {
          db.prepare("UPDATE descriptions SET planned_date = NULL, planned_time = '' WHERE id = ?").run(
            existing.description_id,
          );
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ deleted: true, id });
  });

  return router;
}
