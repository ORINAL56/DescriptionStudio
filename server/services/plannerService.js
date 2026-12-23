import { normalizeProductName } from './guardrails.js';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_KEY_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MS_PER_DAY = 86_400_000;

export const VALID_PLANNER_STATUSES = ['Draft', 'Planned', 'Scheduled', 'Published'];

export function isValidDateKey(value) {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function extractDateKey(value) {
  if (!value) return null;
  const candidate = String(value).trim().slice(0, 10);
  return isValidDateKey(candidate) ? candidate : null;
}

export function localDateKey(date = new Date()) {
  const now = date instanceof Date ? date : new Date(date);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function localTimeKey(date = new Date()) {
  const now = date instanceof Date ? date : new Date(date);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function todayDateKey(date = new Date()) {
  return localDateKey(date);
}

/**
 * Determine whether a Ready/Planned/Scheduled post has reached its auto-publish time:
 * - If plannedTime (HH:MM) is set: due once local date/time >= plannedDate + plannedTime.
 * - If plannedTime is empty (date-only): due once local date crosses 00:00 of the next day (nowDate > plannedDate).
 */
export function isDueForAutoPublish(plannedDate, plannedTime = '', now = new Date()) {
  const cleanDate = extractDateKey(plannedDate);
  if (!cleanDate) return false;

  const nowDate = localDateKey(now);
  const cleanTime = String(plannedTime || '').trim();
  const hasValidTime = TIME_KEY_RE.test(cleanTime);

  if (hasValidTime) {
    if (nowDate > cleanDate) return true;
    if (nowDate === cleanDate) {
      return localTimeKey(now) >= cleanTime;
    }
    return false;
  }

  return nowDate > cleanDate;
}

/**
 * Automatically promote Ready posts (Planned/Scheduled in planner_posts with Ready description,
 * or standalone Ready descriptions with planned_date) to Published once their scheduled time passes.
 * Draft posts and unscheduled posts are never auto-published.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Date} [now]
 */
export function autoPublishDuePosts(db, now = new Date()) {
  const plannerCandidates = db
    .prepare(`
      SELECT pp.id, pp.description_id, pp.planned_date, pp.planned_time, pp.published_at,
             d.status AS description_status
      FROM planner_posts pp
      LEFT JOIN descriptions d ON d.id = pp.description_id
      WHERE pp.status IN ('Planned', 'Scheduled')
        AND pp.planned_date IS NOT NULL
        AND pp.planned_date != ''
        AND (pp.description_id IS NULL OR d.status = 'Ready')
    `)
    .all();

  const duePlannerRows = plannerCandidates.filter((row) =>
    isDueForAutoPublish(row.planned_date, row.planned_time, now),
  );

  const standaloneDescCandidates = db
    .prepare(`
      SELECT d.id, d.planned_date, d.planned_time, d.published_at
      FROM descriptions d
      WHERE d.status = 'Ready'
        AND d.planned_date IS NOT NULL
        AND d.planned_date != ''
        AND NOT EXISTS (SELECT 1 FROM planner_posts pp WHERE pp.description_id = d.id)
    `)
    .all();

  const dueStandaloneDescs = standaloneDescCandidates.filter((row) =>
    isDueForAutoPublish(row.planned_date, row.planned_time, now),
  );

  if (duePlannerRows.length === 0 && dueStandaloneDescs.length === 0) {
    return { publishedPlannerIds: [], publishedDescriptionIds: [], totalUpdated: 0 };
  }

  const nowIso = (now instanceof Date ? now : new Date(now)).toISOString();
  const publishedPlannerIds = [];
  const publishedDescriptionIds = [];

  const updatePlannerStmt = db.prepare(`
    UPDATE planner_posts
    SET status = 'Published',
        published_at = COALESCE(NULLIF(published_at, ''), ?),
        updated_at = ?
    WHERE id = ?
      AND status IN ('Planned', 'Scheduled')
  `);

  const updateDescStmt = db.prepare(`
    UPDATE descriptions
    SET status = 'Published',
        published_at = COALESCE(NULLIF(published_at, ''), ?),
        updated_at = ?
    WHERE id = ?
      AND status = 'Ready'
  `);

  db.exec('BEGIN');
  try {
    for (const row of duePlannerRows) {
      const pubDate = extractDateKey(row.published_at) || extractDateKey(row.planned_date) || localDateKey(now);
      updatePlannerStmt.run(pubDate, nowIso, row.id);
      publishedPlannerIds.push(row.id);

      if (row.description_id) {
        updateDescStmt.run(pubDate, nowIso, row.description_id);
        publishedDescriptionIds.push(row.description_id);
      }
    }

    for (const desc of dueStandaloneDescs) {
      const pubDate = extractDateKey(desc.published_at) || extractDateKey(desc.planned_date) || localDateKey(now);
      updateDescStmt.run(pubDate, nowIso, desc.id);
      publishedDescriptionIds.push(desc.id);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    publishedPlannerIds,
    publishedDescriptionIds: [...new Set(publishedDescriptionIds)],
    totalUpdated: publishedPlannerIds.length + dueStandaloneDescs.length,
  };
}

/**
 * Signed day difference (targetKey - otherKey) using UTC calendar dates so DST/timezone never shifts days.
 * Positive means targetKey is after otherKey.
 */
export function diffDateKeys(targetKey, otherKey) {
  const [ty, tm, td] = targetKey.split('-').map(Number);
  const [oy, om, od] = otherKey.split('-').map(Number);
  const tUtc = Date.UTC(ty, tm - 1, td);
  const oUtc = Date.UTC(oy, om - 1, od);
  return Math.round((tUtc - oUtc) / MS_PER_DAY);
}

export function getEffectivePostDate(row) {
  if (!row) return null;
  if (row.status === 'Published') {
    return (
      extractDateKey(row.published_at) ||
      extractDateKey(row.planned_date) ||
      extractDateKey(row.created_at)
    );
  }
  return extractDateKey(row.planned_date);
}

export function mapPlannerStatusToDescriptionStatus(plannerStatus) {
  if (plannerStatus === 'Published') return 'Published';
  if (plannerStatus === 'Draft') return 'Draft';
  return 'Ready';
}

export function getDuplicateWindowDays(db, overrideWindowDays) {
  if (overrideWindowDays !== undefined && overrideWindowDays !== null && overrideWindowDays !== '') {
    const parsed = Number(overrideWindowDays);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 365) {
      return Math.round(parsed);
    }
  }
  const row = db.prepare("SELECT value FROM settings WHERE key = 'planner_duplicate_window_days'").get();
  const stored = row ? Number(row.value) : 14;
  return Number.isFinite(stored) && stored >= 1 ? stored : 14;
}

/**
 * Check whether the same product was posted or planned on the same page within `windowDays` of `targetDate`.
 * Strictly isolated by page_id — posting the same product on a different page never triggers a warning.
 */
export function checkDuplicateProductPost(
  db,
  {
    productId = null,
    productName = '',
    pageId = null,
    targetDate = '',
    windowDays = 14,
    excludePostId = null,
    excludeDescriptionId = null,
  },
) {
  const cleanPageId = pageId ? Number(pageId) : null;
  const cleanTargetDate = extractDateKey(targetDate);
  const cleanWindow = getDuplicateWindowDays(db, windowDays);

  let resolvedProduct = null;
  if (productId) {
    resolvedProduct = db.prepare('SELECT id, name FROM products WHERE id = ?').get(Number(productId));
  } else if (productName && String(productName).trim()) {
    const norm = normalizeProductName(String(productName).trim());
    resolvedProduct = db.prepare('SELECT id, name FROM products WHERE normalized_name = ?').get(norm);
  }

  const pageRow = cleanPageId
    ? db.prepare('SELECT id, name, accent_color FROM pages WHERE id = ?').get(cleanPageId)
    : null;

  if (!resolvedProduct || !cleanPageId || !cleanTargetDate) {
    return {
      has_duplicate: false,
      product_id: resolvedProduct?.id || null,
      product_name: resolvedProduct?.name || String(productName || '').trim(),
      page_id: cleanPageId,
      page_name: pageRow?.name || '',
      target_date: cleanTargetDate,
      window_days: cleanWindow,
      latest_date: null,
      nearest_diff_days: null,
      conflicts: [],
    };
  }

  const plannerParams = [resolvedProduct.id, cleanPageId];
  let plannerExcludeSql = '';
  if (excludePostId) {
    plannerExcludeSql = ' AND id != ?';
    plannerParams.push(Number(excludePostId));
  }

  const plannerCandidates = db
    .prepare(`
      SELECT id, description_id, header, status, planned_date, planned_time, published_at, created_at
      FROM planner_posts
      WHERE product_id = ? AND page_id = ?${plannerExcludeSql}
        AND ((planned_date IS NOT NULL AND planned_date != '') OR (published_at IS NOT NULL AND published_at != ''))
    `)
    .all(...plannerParams);

  const descParams = [resolvedProduct.id, cleanPageId];
  let descExcludeSql = '';
  if (excludeDescriptionId) {
    descExcludeSql = ' AND d.id != ?';
    descParams.push(Number(excludeDescriptionId));
  }

  const unlinkedDescCandidates = db
    .prepare(`
      SELECT d.id, d.header, d.status, d.planned_date, d.planned_time, d.published_at, d.created_at
      FROM descriptions d
      WHERE d.product_id = ? AND d.page_id = ?${descExcludeSql}
        AND (d.status = 'Published' OR (d.planned_date IS NOT NULL AND d.planned_date != ''))
        AND NOT EXISTS (SELECT 1 FROM planner_posts pp WHERE pp.description_id = d.id)
    `)
    .all(...descParams);

  const conflicts = [];

  for (const row of plannerCandidates) {
    const effDate = getEffectivePostDate(row);
    if (!effDate) continue;
    const diffDays = diffDateKeys(cleanTargetDate, effDate);
    const absDiff = Math.abs(diffDays);
    if (absDiff <= cleanWindow) {
      conflicts.push({
        id: row.id,
        source: 'planner',
        description_id: row.description_id || null,
        header: row.header,
        status: row.status,
        date: effDate,
        planned_date: extractDateKey(row.planned_date),
        published_at: extractDateKey(row.published_at),
        diff_days: diffDays,
        abs_diff_days: absDiff,
      });
    }
  }

  for (const row of unlinkedDescCandidates) {
    const effDate = getEffectivePostDate(row);
    if (!effDate) continue;
    const diffDays = diffDateKeys(cleanTargetDate, effDate);
    const absDiff = Math.abs(diffDays);
    if (absDiff <= cleanWindow) {
      conflicts.push({
        id: row.id,
        source: 'description_history',
        description_id: row.id,
        header: row.header,
        status: row.status,
        date: effDate,
        planned_date: extractDateKey(row.planned_date),
        published_at: extractDateKey(row.published_at),
        diff_days: diffDays,
        abs_diff_days: absDiff,
      });
    }
  }

  conflicts.sort((a, b) => {
    if (a.abs_diff_days !== b.abs_diff_days) return a.abs_diff_days - b.abs_diff_days;
    return b.date.localeCompare(a.date);
  });

  const priorOrSame = conflicts
    .filter((c) => c.diff_days >= 0)
    .sort((a, b) => b.date.localeCompare(a.date));

  const latestDate = priorOrSame[0]?.date || conflicts[0]?.date || null;
  const nearestDiffDays = conflicts[0]?.abs_diff_days ?? null;

  return {
    has_duplicate: conflicts.length > 0,
    product_id: resolvedProduct.id,
    product_name: resolvedProduct.name,
    page_id: cleanPageId,
    page_name: pageRow?.name || '',
    target_date: cleanTargetDate,
    window_days: cleanWindow,
    latest_date: latestDate,
    nearest_diff_days: nearestDiffDays,
    conflicts,
  };
}

export function annotatePostsWithDuplicates(db, posts, windowDays) {
  return posts.map((post) => {
    const targetDate = getEffectivePostDate(post) || extractDateKey(post.planned_date);
    if (!targetDate) {
      return {
        ...post,
        duplicate_warning: {
          is_duplicate: false,
          latest_date: null,
          nearest_diff_days: null,
          conflict_count: 0,
          conflicts: [],
        },
      };
    }

    const check = checkDuplicateProductPost(db, {
      productId: post.product_id,
      pageId: post.page_id,
      targetDate,
      windowDays,
      excludePostId: post.id,
      excludeDescriptionId: post.description_id || null,
    });

    return {
      ...post,
      duplicate_warning: {
        is_duplicate: check.has_duplicate,
        latest_date: check.latest_date,
        nearest_diff_days: check.nearest_diff_days,
        conflict_count: check.conflicts.length,
        conflicts: check.conflicts,
      },
    };
  });
}
