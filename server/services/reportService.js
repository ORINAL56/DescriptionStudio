import { safeJsonParse } from '../db/database.js';
import { buildXlsxBuffer, colNumberToLetters } from './excelBuilder.js';
import { autoPublishDuePosts, extractDateKey, localDateKey } from './plannerService.js';

function toOptionalInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : null;
}

function sumNullableMetrics(values) {
  let hasAny = false;
  let total = 0;
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      hasAny = true;
      total += v;
    }
  }
  return hasAny ? total : null;
}

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const STATUS_LABELS_TH = {
  Published: 'โพสต์แล้ว (Published)',
  Scheduled: 'กำหนดเวลา (Scheduled)',
  Planned: 'วางแผนไว้ (Planned)',
  Ready: 'พร้อมโพสต์ (Ready)',
  Draft: 'ฉบับร่าง (Draft)',
};

const PERIOD_LABELS_TH = {
  daily: 'รายวัน',
  weekly: 'รายสัปดาห์',
  monthly: 'รายเดือน',
  custom: 'กำหนดช่วงวันที่เอง',
};

const STATUS_SCOPE_LABELS_TH = {
  all: 'ทุกสถานะ',
  published: 'เฉพาะโพสต์แล้ว (Published)',
  planned: 'เฉพาะรอโพสต์ (Planned / Scheduled / Ready)',
  draft: 'เฉพาะฉบับร่าง (Draft)',
};

function formatThaiDate(dateKey) {
  const clean = extractDateKey(dateKey);
  if (!clean) return '-';
  const [y, m, d] = clean.split('-').map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

function formatShortDate(dateKey) {
  const clean = extractDateKey(dateKey);
  if (!clean) return '-';
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
}

function addDays(dateKey, delta) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Resolve start_date & end_date for daily / weekly / monthly / custom period modes.
 */
export function resolveReportDateRange({
  period = 'monthly',
  date = '',
  month = '',
  startDate = '',
  endDate = '',
  now = new Date(),
} = {}) {
  const safePeriod = ['daily', 'weekly', 'monthly', 'custom'].includes(period) ? period : 'monthly';
  const today = localDateKey(now);

  if (safePeriod === 'daily') {
    const target = extractDateKey(date) || extractDateKey(startDate) || today;
    return {
      period: 'daily',
      start_date: target,
      end_date: target,
      label: `รายวัน (${formatThaiDate(target)})`,
    };
  }

  if (safePeriod === 'weekly') {
    const anchor = extractDateKey(date) || extractDateKey(startDate) || today;
    const [y, m, d] = anchor.split('-').map(Number);
    const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
    // Monday..Sunday week range (standard Thai work week)
    const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
    const weekStart = addDays(anchor, offsetToMonday);
    const weekEnd = addDays(weekStart, 6);
    return {
      period: 'weekly',
      start_date: weekStart,
      end_date: weekEnd,
      label: `รายสัปดาห์ (${formatThaiDate(weekStart)} – ${formatThaiDate(weekEnd)})`,
    };
  }

  if (safePeriod === 'monthly') {
    const monthMatch = String(month || '').trim().match(/^(\d{4})-(\d{2})$/);
    let y;
    let m;
    if (monthMatch) {
      y = Number(monthMatch[1]);
      m = Number(monthMatch[2]);
    } else {
      const anchor = extractDateKey(date) || extractDateKey(startDate) || today;
      [y, m] = anchor.split('-').map(Number);
    }
    if (!Number.isInteger(m) || m < 1 || m > 12) {
      [y, m] = today.split('-').map(Number);
    }
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    const monthStart = `${y}-${mm}-01`;
    const monthEnd = `${y}-${mm}-${String(lastDay).padStart(2, '0')}`;
    return {
      period: 'monthly',
      start_date: monthStart,
      end_date: monthEnd,
      label: `รายเดือน (${THAI_MONTHS[m - 1]} ${y + 543})`,
    };
  }

  // custom range
  let s = extractDateKey(startDate) || extractDateKey(date) || today;
  let e = extractDateKey(endDate) || s;
  if (s > e) {
    [s, e] = [e, s];
  }
  return {
    period: 'custom',
    start_date: s,
    end_date: e,
    label: s === e ? `วันที่ ${formatThaiDate(s)}` : `${formatThaiDate(s)} – ${formatThaiDate(e)}`,
  };
}

function classifyStatusBucket(status) {
  if (status === 'Published') return 'published';
  if (status === 'Draft') return 'draft';
  return 'planned';
}

function formatAiLabel(provider, model) {
  if (!provider || provider === 'manual') return 'Manual / Planner';
  if (provider === 'demo') return 'Demo (เทมเพลต)';
  return model ? `${provider} (${model})` : provider;
}

/**
 * Build a unified, detailed post summary report across Content Planner + Description Library.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} params
 */
export function buildPostSummaryReport(db, params = {}) {
  const now = params.now instanceof Date ? params.now : new Date();
  autoPublishDuePosts(db, now);

  const range = resolveReportDateRange({
    period: params.period,
    date: params.date,
    month: params.month,
    startDate: params.start_date || params.startDate,
    endDate: params.end_date || params.endDate,
    now,
  });

  const pageId = params.page_id ? Number(params.page_id) : null;
  const statusScope = ['all', 'published', 'planned', 'draft'].includes(params.status_scope)
    ? params.status_scope
    : 'all';

  let pageFilterName = 'ทุกเพจ';
  if (pageId) {
    const pageRow = db.prepare('SELECT id, name FROM pages WHERE id = ?').get(pageId);
    if (pageRow) pageFilterName = pageRow.name;
  }

  // 1. All planner posts (scheduled or published)
  const plannerSql = `
    SELECT pp.id AS planner_id,
           pp.description_id,
           pp.product_id,
           pr.name AS product_name,
           COALESCE(NULLIF(d.category, ''), pr.category, '') AS category,
           pp.page_id,
           pg.name AS page_name,
           pg.accent_color,
           pp.header,
           COALESCE(d.title, pp.header) AS title,
           COALESCE(d.angle, '') AS angle,
           COALESCE(d.uniqueness_score, 100) AS uniqueness_score,
           pp.description_text AS content,
           pp.status,
           pp.planned_date,
           pp.planned_time,
           pp.published_at,
           pp.media_type,
           pp.publish_results_json,
           pp.notes,
           pp.created_at,
           (SELECT h.ai_provider FROM content_history h WHERE h.description_id = pp.description_id ORDER BY h.id DESC LIMIT 1) AS ai_provider,
           (SELECT h.ai_model FROM content_history h WHERE h.description_id = pp.description_id ORDER BY h.id DESC LIMIT 1) AS ai_model
    FROM planner_posts pp
    JOIN products pr ON pr.id = pp.product_id
    JOIN pages pg ON pg.id = pp.page_id
    LEFT JOIN descriptions d ON d.id = pp.description_id
    ${pageId ? 'WHERE pp.page_id = ?' : ''}
  `;
  const plannerRows = pageId ? db.prepare(plannerSql).all(pageId) : db.prepare(plannerSql).all();

  // 2. Unlinked descriptions (saved in Library without a planner_posts card)
  const descSql = `
    SELECT NULL AS planner_id,
           d.id AS description_id,
           d.product_id,
           d.product_name,
           COALESCE(NULLIF(d.category, ''), pr.category, '') AS category,
           d.page_id,
           pg.name AS page_name,
           pg.accent_color,
           d.header,
           d.title,
           COALESCE(d.angle, '') AS angle,
           COALESCE(d.uniqueness_score, 100) AS uniqueness_score,
           d.content,
           d.status,
           d.planned_date,
           d.planned_time,
           d.published_at,
           'text' AS media_type,
           '{}' AS publish_results_json,
           '' AS notes,
           d.created_at,
           (SELECT h.ai_provider FROM content_history h WHERE h.description_id = d.id ORDER BY h.id DESC LIMIT 1) AS ai_provider,
           (SELECT h.ai_model FROM content_history h WHERE h.description_id = d.id ORDER BY h.id DESC LIMIT 1) AS ai_model
    FROM descriptions d
    JOIN pages pg ON pg.id = d.page_id
    LEFT JOIN products pr ON pr.id = d.product_id
    WHERE NOT EXISTS (SELECT 1 FROM planner_posts pp WHERE pp.description_id = d.id)
    ${pageId ? 'AND d.page_id = ?' : ''}
  `;
  const unlinkedDescRows = pageId ? db.prepare(descSql).all(pageId) : db.prepare(descSql).all();

  const normalizedRecords = [...plannerRows, ...unlinkedDescRows]
    .map((row) => {
      const effectiveDate =
        row.status === 'Published'
          ? extractDateKey(row.published_at) || extractDateKey(row.planned_date) || extractDateKey(row.created_at)
          : extractDateKey(row.planned_date) || extractDateKey(row.created_at);

      const statusBucket = classifyStatusBucket(row.status);
      const pubResults = safeJsonParse(row.publish_results_json, {});
      const fbMetrics = pubResults?.facebook?.metrics || null;
      const ytMetrics = pubResults?.youtube?.metrics || null;
      const fbReach = toOptionalInt(fbMetrics?.reach);
      const fbViews = toOptionalInt(fbMetrics?.views);
      const ytViews = toOptionalInt(ytMetrics?.views);
      const totalViews = sumNullableMetrics([fbViews, ytViews]);
      const timestamps = [fbMetrics?.fetched_at, ytMetrics?.fetched_at].filter(Boolean).sort();
      const metricsUpdatedAt = timestamps.length > 0 ? timestamps[timestamps.length - 1] : '';
      return {
        record_key: row.planner_id ? `planner-${row.planner_id}` : `desc-${row.description_id}`,
        source: row.planner_id ? 'planner' : 'library',
        planner_id: row.planner_id || null,
        description_id: row.description_id || null,
        product_id: row.product_id,
        product_name: row.product_name || '-',
        category: row.category || '',
        page_id: row.page_id,
        page_name: row.page_name || '-',
        accent_color: row.accent_color || '#2563EB',
        header: row.header || '',
        title: row.title || row.header || '',
        angle: row.angle || '',
        uniqueness_score: Number(row.uniqueness_score ?? 100),
        content: row.content || '',
        status: row.status,
        status_label: STATUS_LABELS_TH[row.status] || row.status,
        status_bucket: statusBucket,
        effective_date: effectiveDate,
        effective_date_thai: formatThaiDate(effectiveDate),
        planned_date: extractDateKey(row.planned_date) || '',
        planned_time: row.planned_time || '',
        published_at: extractDateKey(row.published_at) || '',
        media_type: row.media_type || 'text',
        fb_reach: fbReach,
        fb_views: fbViews,
        yt_views: ytViews,
        total_views: totalViews,
        metrics_updated_at: metricsUpdatedAt,
        notes: row.notes || '',
        ai_label: formatAiLabel(row.ai_provider, row.ai_model),
        created_at: row.created_at || '',
      };
    })
    .filter((rec) => {
      if (!rec.effective_date) return false;
      if (rec.effective_date < range.start_date || rec.effective_date > range.end_date) return false;
      if (statusScope !== 'all' && rec.status_bucket !== statusScope) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.effective_date !== b.effective_date) return a.effective_date.localeCompare(b.effective_date);
      const tA = a.planned_time || '99:99';
      const tB = b.planned_time || '99:99';
      if (tA !== tB) return tA.localeCompare(tB);
      return a.page_name.localeCompare(b.page_name);
    });

  // Aggregate: By Product (grouped by page + product so brand boundaries stay crystal clear)
  const productMap = new Map();
  for (const rec of normalizedRecords) {
    const key = `${rec.page_id}::${rec.product_id}`;
    if (!productMap.has(key)) {
      productMap.set(key, {
        page_id: rec.page_id,
        page_name: rec.page_name,
        accent_color: rec.accent_color,
        product_id: rec.product_id,
        product_name: rec.product_name,
        category: rec.category,
        total_count: 0,
        published_count: 0,
        planned_count: 0,
        draft_count: 0,
        fb_reach_values: [],
        fb_views_values: [],
        yt_views_values: [],
        dates: [],
        headers: [],
        items: [],
      });
    }
    const entry = productMap.get(key);
    if (!entry.category && rec.category) entry.category = rec.category;
    entry.total_count += 1;
    if (rec.status_bucket === 'published') entry.published_count += 1;
    else if (rec.status_bucket === 'draft') entry.draft_count += 1;
    else entry.planned_count += 1;
    if (rec.fb_reach !== null) entry.fb_reach_values.push(rec.fb_reach);
    if (rec.fb_views !== null) entry.fb_views_values.push(rec.fb_views);
    if (rec.yt_views !== null) entry.yt_views_values.push(rec.yt_views);

    entry.dates.push(rec.effective_date);
    entry.headers.push({
      date: rec.effective_date,
      time: rec.planned_time,
      header: rec.header,
      status: rec.status,
      status_label: rec.status_label,
    });
    entry.items.push(rec);
  }

  const byProduct = [...productMap.values()]
    .map((entry) => {
      const uniqueDates = [...new Set(entry.dates)].sort();
      const fbReach = sumNullableMetrics(entry.fb_reach_values);
      const fbViews = sumNullableMetrics(entry.fb_views_values);
      const ytViews = sumNullableMetrics(entry.yt_views_values);
      return {
        page_id: entry.page_id,
        page_name: entry.page_name,
        accent_color: entry.accent_color,
        product_id: entry.product_id,
        product_name: entry.product_name,
        category: entry.category,
        total_count: entry.total_count,
        published_count: entry.published_count,
        planned_count: entry.planned_count,
        draft_count: entry.draft_count,
        fb_reach: fbReach,
        fb_views: fbViews,
        yt_views: ytViews,
        total_views: sumNullableMetrics([fbViews, ytViews]),
        dates: uniqueDates,
        dates_display: uniqueDates.map(formatShortDate).join(', '),
        headers: entry.headers,
      };
    })
    .sort((a, b) => {
      if (b.total_count !== a.total_count) return b.total_count - a.total_count;
      return a.page_name.localeCompare(b.page_name) || a.product_name.localeCompare(b.product_name);
    });

  // Aggregate: By Page
  const pageMap = new Map();
  for (const rec of normalizedRecords) {
    if (!pageMap.has(rec.page_id)) {
      pageMap.set(rec.page_id, {
        page_id: rec.page_id,
        page_name: rec.page_name,
        accent_color: rec.accent_color,
        total_count: 0,
        published_count: 0,
        planned_count: 0,
        draft_count: 0,
        fb_reach_values: [],
        fb_views_values: [],
        yt_views_values: [],
        productCounts: new Map(),
      });
    }
    const p = pageMap.get(rec.page_id);
    p.total_count += 1;
    if (rec.status_bucket === 'published') p.published_count += 1;
    else if (rec.status_bucket === 'draft') p.draft_count += 1;
    else p.planned_count += 1;
    if (rec.fb_reach !== null) p.fb_reach_values.push(rec.fb_reach);
    if (rec.fb_views !== null) p.fb_views_values.push(rec.fb_views);
    if (rec.yt_views !== null) p.yt_views_values.push(rec.yt_views);
    p.productCounts.set(rec.product_name, (p.productCounts.get(rec.product_name) || 0) + 1);
  }

  const byPage = [...pageMap.values()]
    .map((p) => {
      const sortedProds = [...p.productCounts.entries()].sort((a, b) => b[1] - a[1]);
      const topProd = sortedProds[0] ? `${sortedProds[0][0]} (${sortedProds[0][1]} ครั้ง)` : '-';
      const fbReach = sumNullableMetrics(p.fb_reach_values);
      const fbViews = sumNullableMetrics(p.fb_views_values);
      const ytViews = sumNullableMetrics(p.yt_views_values);
      return {
        page_id: p.page_id,
        page_name: p.page_name,
        accent_color: p.accent_color,
        total_count: p.total_count,
        published_count: p.published_count,
        planned_count: p.planned_count,
        draft_count: p.draft_count,
        fb_reach: fbReach,
        fb_views: fbViews,
        yt_views: ytViews,
        total_views: sumNullableMetrics([fbViews, ytViews]),
        unique_products: p.productCounts.size,
        top_product: topProd,
      };
    })
    .sort((a, b) => b.total_count - a.total_count);

  // Aggregate: By Date (Daily Breakdown)
  const dayMap = new Map();
  for (const rec of normalizedRecords) {
    if (!dayMap.has(rec.effective_date)) {
      dayMap.set(rec.effective_date, {
        date: rec.effective_date,
        date_thai: formatThaiDate(rec.effective_date),
        total_count: 0,
        published_count: 0,
        planned_count: 0,
        draft_count: 0,
        fb_reach_values: [],
        fb_views_values: [],
        yt_views_values: [],
        pages: new Set(),
        productCounts: new Map(),
        entries: [],
      });
    }
    const d = dayMap.get(rec.effective_date);
    d.total_count += 1;
    if (rec.status_bucket === 'published') d.published_count += 1;
    else if (rec.status_bucket === 'draft') d.draft_count += 1;
    else d.planned_count += 1;
    if (rec.fb_reach !== null) d.fb_reach_values.push(rec.fb_reach);
    if (rec.fb_views !== null) d.fb_views_values.push(rec.fb_views);
    if (rec.yt_views !== null) d.yt_views_values.push(rec.yt_views);
    d.pages.add(rec.page_name);
    d.productCounts.set(rec.product_name, (d.productCounts.get(rec.product_name) || 0) + 1);
    d.entries.push({
      page_name: rec.page_name,
      product_name: rec.product_name,
      header: rec.header,
      time: rec.planned_time,
      status: rec.status,
      status_label: rec.status_label,
    });
  }

  const byDate = [...dayMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const fbReach = sumNullableMetrics(d.fb_reach_values);
      const fbViews = sumNullableMetrics(d.fb_views_values);
      const ytViews = sumNullableMetrics(d.yt_views_values);
      return {
        date: d.date,
        date_thai: d.date_thai,
        total_count: d.total_count,
        published_count: d.published_count,
        planned_count: d.planned_count,
        draft_count: d.draft_count,
        fb_reach: fbReach,
        fb_views: fbViews,
        yt_views: ytViews,
        total_views: sumNullableMetrics([fbViews, ytViews]),
        pages: [...d.pages],
        products_summary: [...d.productCounts.entries()]
          .map(([name, cnt]) => (cnt > 1 ? `${name} (${cnt})` : name))
          .join(', '),
        entries: d.entries,
      };
    });

  const uniqueProductIds = new Set(normalizedRecords.map((r) => r.product_id));
  const totalFbReach = sumNullableMetrics(normalizedRecords.map((r) => r.fb_reach));
  const totalFbViews = sumNullableMetrics(normalizedRecords.map((r) => r.fb_views));
  const totalYtViews = sumNullableMetrics(normalizedRecords.map((r) => r.yt_views));
  const allSyncTimestamps = normalizedRecords
    .map((r) => r.metrics_updated_at)
    .filter(Boolean)
    .sort();
  const trackedPosts = normalizedRecords.filter(
    (r) => r.fb_reach !== null || r.fb_views !== null || r.yt_views !== null,
  ).length;

  return {
    meta: {
      period: range.period,
      period_label: PERIOD_LABELS_TH[range.period],
      range_label: range.label,
      start_date: range.start_date,
      end_date: range.end_date,
      page_id: pageId,
      page_name: pageFilterName,
      status_scope: statusScope,
      status_scope_label: STATUS_SCOPE_LABELS_TH[statusScope],
      generated_at: now.toISOString(),
      generated_at_thai: `${formatThaiDate(localDateKey(now))} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} น.`,
    },
    summary: {
      total_posts: normalizedRecords.length,
      unique_products: uniqueProductIds.size,
      published_posts: normalizedRecords.filter((r) => r.status_bucket === 'published').length,
      planned_posts: normalizedRecords.filter((r) => r.status_bucket === 'planned').length,
      draft_posts: normalizedRecords.filter((r) => r.status_bucket === 'draft').length,
      active_days: byDate.length,
      total_fb_reach: totalFbReach,
      total_fb_views: totalFbViews,
      total_yt_views: totalYtViews,
      total_views: sumNullableMetrics([totalFbViews, totalYtViews]),
      tracked_posts: trackedPosts,
      last_metrics_sync:
        allSyncTimestamps.length > 0 ? allSyncTimestamps[allSyncTimestamps.length - 1] : '',
    },
    by_page: byPage,
    by_product: byProduct,
    by_date: byDate,
    posts: normalizedRecords,
  };
}

/**
 * Render the summary report into a richly formatted 4-sheet Excel (.xlsx) workbook buffer.
 * @param {ReturnType<typeof buildPostSummaryReport>} report
 * @returns {Promise<Buffer>}
 */
export async function buildPostSummaryXlsx(report) {
  const { meta, summary, by_page, by_product, by_date, posts } = report;

  const metricCell = (val, numStyle, centerStyle) =>
    typeof val === 'number' && Number.isFinite(val) ? { v: val, s: numStyle } : { v: '-', s: centerStyle };

  // === Sheet 1: ภาพรวมสรุป (10 columns: A..J) ===
  const blankRowCells = (style = 0) => Array.from({ length: 10 }, () => ({ v: '', s: style }));
  const overviewRows = [
    { height: 30, cells: [{ v: 'DescriptionStudio — รายงานสรุปการโพสต์คอนเทนต์', s: 2 }, ...Array.from({ length: 9 }, () => ({ v: '', s: 2 }))] },
    { height: 22, cells: [{ v: 'ช่วงเวลาที่สรุป', s: 3 }, { v: `${meta.range_label} (${meta.start_date} ถึง ${meta.end_date})`, s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }, { v: 'วันที่ออกรายงาน', s: 3 }, { v: meta.generated_at_thai, s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }] },
    { height: 22, cells: [{ v: 'เพจที่เลือก', s: 3 }, { v: meta.page_name, s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }, { v: 'ตัวกรองสถานะ', s: 3 }, { v: meta.status_scope_label, s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }, { v: '', s: 0 }] },
    { height: 10, cells: [] },
    { height: 24, cells: [{ v: 'สรุปตัวเลขภาพรวม (KPI)', s: 9 }, ...Array.from({ length: 9 }, () => ({ v: '', s: 9 }))] },
    {
      height: 24,
      cells: [
        { v: 'จำนวนโพสต์ทั้งหมด', s: 1 },
        { v: 'สินค้าที่โพสต์ (ไม่ซ้ำ)', s: 1 },
        { v: 'โพสต์แล้ว (Published)', s: 1 },
        { v: 'รอโพสต์ (Planned/Scheduled)', s: 1 },
        { v: 'ฉบับร่าง (Draft)', s: 1 },
        { v: 'จำนวนวันที่มีโพสต์', s: 1 },
        { v: 'FB Reach รวม', s: 1 },
        { v: 'FB Views รวม', s: 1 },
        { v: 'YT Views รวม', s: 1 },
        { v: 'ยอดวิวรวม (FB+YT)', s: 1 },
      ],
    },
    {
      height: 26,
      cells: [
        { v: summary.total_posts, s: 8 },
        { v: summary.unique_products, s: 8 },
        { v: summary.published_posts, s: 8 },
        { v: summary.planned_posts, s: 8 },
        { v: summary.draft_posts, s: 8 },
        { v: summary.active_days, s: 8 },
        metricCell(summary.total_fb_reach, 8, 10),
        metricCell(summary.total_fb_views, 8, 10),
        metricCell(summary.total_yt_views, 8, 10),
        metricCell(summary.total_views, 8, 10),
      ],
    },
    { height: 12, cells: [] },
    { height: 24, cells: [{ v: 'สรุปแยกตามเพจ', s: 9 }, ...Array.from({ length: 9 }, () => ({ v: '', s: 9 }))] },
    {
      height: 24,
      cells: [
        { v: 'เพจ', s: 1 },
        { v: 'โพสต์ทั้งหมด', s: 1 },
        { v: 'โพสต์แล้ว', s: 1 },
        { v: 'รอโพสต์', s: 1 },
        { v: 'ฉบับร่าง', s: 1 },
        { v: 'สินค้า (ไม่ซ้ำ)', s: 1 },
        { v: 'FB Reach', s: 1 },
        { v: 'FB Views', s: 1 },
        { v: 'YT Views', s: 1 },
        { v: 'สินค้าที่โพสต์บ่อยที่สุด', s: 1 },
      ],
    },
  ];

  if (by_page.length === 0) {
    overviewRows.push({
      height: 22,
      cells: [{ v: 'ไม่พบข้อมูลโพสต์ในช่วงเวลาที่เลือก', s: 0 }, ...blankRowCells(0).slice(1)],
    });
  } else {
    by_page.forEach((p, idx) => {
      const zebra = idx % 2 === 1;
      const tStyle = zebra ? 4 : 0;
      const nStyle = zebra ? 6 : 5;
      const cStyle = zebra ? 11 : 10;
      overviewRows.push({
        height: 22,
        cells: [
          { v: p.page_name, s: tStyle },
          { v: p.total_count, s: nStyle },
          { v: p.published_count, s: nStyle },
          { v: p.planned_count, s: nStyle },
          { v: p.draft_count, s: nStyle },
          { v: p.unique_products, s: nStyle },
          metricCell(p.fb_reach, nStyle, cStyle),
          metricCell(p.fb_views, nStyle, cStyle),
          metricCell(p.yt_views, nStyle, cStyle),
          { v: p.top_product, s: tStyle },
        ],
      });
    });
    overviewRows.push({
      height: 24,
      cells: [
        { v: 'รวมทั้งหมด', s: 7 },
        { v: summary.total_posts, s: 8 },
        { v: summary.published_posts, s: 8 },
        { v: summary.planned_posts, s: 8 },
        { v: summary.draft_posts, s: 8 },
        { v: summary.unique_products, s: 8 },
        metricCell(summary.total_fb_reach, 8, 7),
        metricCell(summary.total_fb_views, 8, 7),
        metricCell(summary.total_yt_views, 8, 7),
        { v: '-', s: 7 },
      ],
    });
  }

  // === Sheet 2: สรุปตามสินค้า (13 columns) ===
  const productHeaderRow = {
    height: 26,
    cells: [
      { v: 'ลำดับ', s: 1 },
      { v: 'เพจ', s: 1 },
      { v: 'สินค้า / บริการ', s: 1 },
      { v: 'หมวดหมู่', s: 1 },
      { v: 'จำนวนโพสต์รวม', s: 1 },
      { v: 'โพสต์แล้ว', s: 1 },
      { v: 'รอโพสต์', s: 1 },
      { v: 'ฉบับร่าง', s: 1 },
      { v: 'FB Reach', s: 1 },
      { v: 'FB Views', s: 1 },
      { v: 'YT Views', s: 1 },
      { v: 'วันที่โพสต์ทั้งหมด', s: 1 },
      { v: 'รายการหัวข้อ (Headers) ที่โพสต์', s: 1 },
    ],
  };

  const productRows = [productHeaderRow];
  by_product.forEach((item, idx) => {
    const zebra = idx % 2 === 1;
    const tStyle = zebra ? 4 : 0;
    const nStyle = zebra ? 6 : 5;
    const cStyle = zebra ? 11 : 10;
    const headersMultiline = item.headers
      .map((h, i) => `${i + 1}. [${formatShortDate(h.date)}${h.time ? ` ${h.time}` : ''}] ${h.header} (${h.status})`)
      .join('\n');
    const estHeight = Math.min(260, Math.max(24, item.headers.length * 18 + 8));

    productRows.push({
      height: estHeight,
      cells: [
        { v: idx + 1, s: cStyle },
        { v: item.page_name, s: tStyle },
        { v: item.product_name, s: tStyle },
        { v: item.category || '-', s: tStyle },
        { v: item.total_count, s: nStyle },
        { v: item.published_count, s: nStyle },
        { v: item.planned_count, s: nStyle },
        { v: item.draft_count, s: nStyle },
        metricCell(item.fb_reach, nStyle, cStyle),
        metricCell(item.fb_views, nStyle, cStyle),
        metricCell(item.yt_views, nStyle, cStyle),
        { v: item.dates_display, s: tStyle },
        { v: headersMultiline, s: tStyle },
      ],
    });
  });

  if (by_product.length > 0) {
    productRows.push({
      height: 24,
      cells: [
        { v: '', s: 7 },
        { v: 'รวมทั้งหมด', s: 7 },
        { v: `${by_product.length} รายการ (สินค้าแยกตามเพจ)`, s: 7 },
        { v: '', s: 7 },
        { v: summary.total_posts, s: 8 },
        { v: summary.published_posts, s: 8 },
        { v: summary.planned_posts, s: 8 },
        { v: summary.draft_posts, s: 8 },
        metricCell(summary.total_fb_reach, 8, 7),
        metricCell(summary.total_fb_views, 8, 7),
        metricCell(summary.total_yt_views, 8, 7),
        { v: `${summary.active_days} วัน`, s: 7 },
        { v: '', s: 7 },
      ],
    });
  }

  // === Sheet 3: สรุปรายวัน (11 columns) ===
  const dailyHeaderRow = {
    height: 26,
    cells: [
      { v: 'วันที่ (YYYY-MM-DD)', s: 1 },
      { v: 'วันที่ (ภาษาไทย)', s: 1 },
      { v: 'จำนวนโพสต์รวม', s: 1 },
      { v: 'โพสต์แล้ว', s: 1 },
      { v: 'รอโพสต์', s: 1 },
      { v: 'FB Reach', s: 1 },
      { v: 'FB Views', s: 1 },
      { v: 'YT Views', s: 1 },
      { v: 'เพจที่โพสต์', s: 1 },
      { v: 'สินค้าที่โพสต์ในวันนั้น', s: 1 },
      { v: 'หัวข้อ (Headers) ประจำวัน', s: 1 },
    ],
  };

  const dailyRows = [dailyHeaderRow];
  by_date.forEach((day, idx) => {
    const zebra = idx % 2 === 1;
    const tStyle = zebra ? 4 : 0;
    const nStyle = zebra ? 6 : 5;
    const cStyle = zebra ? 11 : 10;
    const entriesText = day.entries
      .map((e, i) => `${i + 1}. [${e.page_name}${e.time ? ` ${e.time}` : ''}] ${e.product_name} — ${e.header} (${e.status})`)
      .join('\n');
    const estHeight = Math.min(260, Math.max(24, day.entries.length * 18 + 8));

    dailyRows.push({
      height: estHeight,
      cells: [
        { v: day.date, s: cStyle },
        { v: day.date_thai, s: tStyle },
        { v: day.total_count, s: nStyle },
        { v: day.published_count, s: nStyle },
        { v: day.planned_count, s: nStyle },
        metricCell(day.fb_reach, nStyle, cStyle),
        metricCell(day.fb_views, nStyle, cStyle),
        metricCell(day.yt_views, nStyle, cStyle),
        { v: day.pages.join(', '), s: tStyle },
        { v: day.products_summary, s: tStyle },
        { v: entriesText, s: tStyle },
      ],
    });
  });

  // === Sheet 4: รายละเอียดโพสต์ทั้งหมด (18 columns) ===
  const detailHeaderRow = {
    height: 26,
    cells: [
      { v: 'ลำดับ', s: 1 },
      { v: 'วันที่โพสต์ / แผน', s: 1 },
      { v: 'เวลา', s: 1 },
      { v: 'วันที่เผยแพร่จริง', s: 1 },
      { v: 'เพจ', s: 1 },
      { v: 'สินค้า / บริการ', s: 1 },
      { v: 'หมวดหมู่', s: 1 },
      { v: 'สถานะ', s: 1 },
      { v: 'FB Reach', s: 1 },
      { v: 'FB Views', s: 1 },
      { v: 'YT Views', s: 1 },
      { v: 'หัวข้อ (Header)', s: 1 },
      { v: 'ชื่อโพสต์ในคลัง', s: 1 },
      { v: 'มุมการนำเสนอ (Angle)', s: 1 },
      { v: 'ความสดใหม่ (%)', s: 1 },
      { v: 'AI / ผู้สร้าง', s: 1 },
      { v: 'หมายเหตุ', s: 1 },
      { v: 'เนื้อหาโพสต์ฉบับเต็ม', s: 1 },
    ],
  };

  const detailRows = [detailHeaderRow];
  posts.forEach((post, idx) => {
    const zebra = idx % 2 === 1;
    const tStyle = zebra ? 4 : 0;
    const nStyle = zebra ? 6 : 5;
    const cStyle = zebra ? 11 : 10;

    detailRows.push({
      height: 44,
      cells: [
        { v: idx + 1, s: cStyle },
        { v: post.effective_date, s: cStyle },
        { v: post.planned_time || '-', s: cStyle },
        { v: post.published_at || '-', s: cStyle },
        { v: post.page_name, s: tStyle },
        { v: post.product_name, s: tStyle },
        { v: post.category || '-', s: tStyle },
        { v: post.status_label, s: cStyle },
        metricCell(post.fb_reach, nStyle, cStyle),
        metricCell(post.fb_views, nStyle, cStyle),
        metricCell(post.yt_views, nStyle, cStyle),
        { v: post.header, s: tStyle },
        { v: post.title, s: tStyle },
        { v: post.angle || '-', s: tStyle },
        { v: post.uniqueness_score, s: nStyle },
        { v: post.ai_label, s: tStyle },
        { v: post.notes || '-', s: tStyle },
        { v: post.content, s: tStyle },
      ],
    });
  });

  const sheets = [
    {
      name: 'ภาพรวมสรุป',
      columns: [
        { width: 22 },
        { width: 20 },
        { width: 18 },
        { width: 22 },
        { width: 18 },
        { width: 18 },
        { width: 15 },
        { width: 15 },
        { width: 15 },
        { width: 32 },
      ],
      rows: overviewRows,
      merges: ['A1:J1', 'B2:D2', 'F2:J2', 'B3:D3', 'F3:J3', 'A5:J5', 'A9:J9'],
    },
    {
      name: 'สรุปตามสินค้า',
      columns: [
        { width: 8 },
        { width: 18 },
        { width: 24 },
        { width: 16 },
        { width: 16 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 28 },
        { width: 58 },
      ],
      rows: productRows,
      freezeRow: 1,
      autoFilterRange: `A1:${colNumberToLetters(13)}${Math.max(1, by_product.length + 1)}`,
    },
    {
      name: 'สรุปรายวัน',
      columns: [
        { width: 18 },
        { width: 22 },
        { width: 16 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 24 },
        { width: 34 },
        { width: 60 },
      ],
      rows: dailyRows,
      freezeRow: 1,
      autoFilterRange: `A1:${colNumberToLetters(11)}${Math.max(1, dailyRows.length)}`,
    },
    {
      name: 'รายละเอียดโพสต์ทั้งหมด',
      columns: [
        { width: 8 },
        { width: 16 },
        { width: 10 },
        { width: 16 },
        { width: 18 },
        { width: 22 },
        { width: 16 },
        { width: 22 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 40 },
        { width: 32 },
        { width: 28 },
        { width: 15 },
        { width: 24 },
        { width: 24 },
        { width: 70 },
      ],
      rows: detailRows,
      freezeRow: 1,
      autoFilterRange: `A1:${colNumberToLetters(18)}${Math.max(1, detailRows.length)}`,
    },
  ];

  return buildXlsxBuffer(sheets);
}
