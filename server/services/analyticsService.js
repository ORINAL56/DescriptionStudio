import { safeJsonParse } from '../db/database.js';
import { extractDateKey } from './plannerService.js';
import { exchangeYouTubeRefreshToken } from './publishService.js';
import { resolveReportDateRange } from './reportService.js';

function extractLastInsightValue(metricObj) {
  const values = Array.isArray(metricObj?.values) ? metricObj.values : [];
  if (values.length === 0) return null;
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const raw = values[i]?.value;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(0, Math.round(raw));
    }
  }
  return null;
}

function toFiniteNonNegativeInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.round(num));
}

/**
 * Fetch Reach & Views for a single Facebook post (video or photo/feed).
 * Uses Meta's current `post_total_media_view_unique` (Reach) and `post_media_view` (Views),
 * falling back to video node `.views` when `read_insights` permission is missing on the Page token.
 */
export async function fetchFacebookPostMetrics(
  { fbPageId, fbToken, fbPostId, mediaType = 'text' },
  options = {},
) {
  const fbGraphBase = String(options.fbGraphBase || 'https://graph.facebook.com/v21.0').replace(
    /\/+$/,
    '',
  );
  const nowIso = (options.now instanceof Date ? options.now : new Date()).toISOString();
  const cleanPostId = String(fbPostId || '').trim();
  const cleanPageId = String(fbPageId || '').trim();
  const cleanToken = String(fbToken || '').trim();

  if (!cleanPostId || !cleanToken) {
    return {
      reach: null,
      views: null,
      fetched_at: nowIso,
      missing_read_insights: false,
      error: 'ไม่มีข้อมูล Facebook Post ID หรือ Token',
    };
  }

  let videoViews = null;
  let storyId = cleanPostId.includes('_')
    ? cleanPostId
    : cleanPageId
    ? `${cleanPageId}_${cleanPostId}`
    : cleanPostId;
  let errorMsg = '';

  if (mediaType === 'video') {
    try {
      const vUrl = `${fbGraphBase}/${encodeURIComponent(cleanPostId)}?fields=id,views,post_id&access_token=${encodeURIComponent(cleanToken)}`;
      const vRes = await fetch(vUrl, { signal: AbortSignal.timeout(15_000) });
      const vData = await vRes.json().catch(() => ({}));
      if (vRes.ok && !vData?.error) {
        videoViews = toFiniteNonNegativeInt(vData.views);
        if (vData.post_id) {
          storyId = cleanPageId ? `${cleanPageId}_${vData.post_id}` : String(vData.post_id);
        }
      } else if (vData?.error?.message) {
        errorMsg = vData.error.message;
      }
    } catch (err) {
      errorMsg = err.message || 'ดึงยอดวิววิดีโอ Facebook ไม่สำเร็จ';
    }
  }

  let reach = null;
  let mediaViews = null;
  let missingReadInsights = false;

  try {
    const insUrl =
      `${fbGraphBase}/${encodeURIComponent(storyId)}/insights` +
      `?metric=post_total_media_view_unique,post_media_view&period=lifetime` +
      `&access_token=${encodeURIComponent(cleanToken)}`;
    const insRes = await fetch(insUrl, { signal: AbortSignal.timeout(15_000) });
    const insData = await insRes.json().catch(() => ({}));

    if (insRes.ok && Array.isArray(insData?.data) && insData.data.length > 0) {
      for (const metric of insData.data) {
        if (metric?.name === 'post_total_media_view_unique') {
          reach = extractLastInsightValue(metric);
        } else if (metric?.name === 'post_media_view') {
          mediaViews = extractLastInsightValue(metric);
        }
      }
      errorMsg = '';
    } else if (
      (insRes.ok && Array.isArray(insData?.data) && insData.data.length === 0) ||
      insRes.status === 403 ||
      /read_insights/i.test(String(insData?.error?.message || ''))
    ) {
      missingReadInsights = true;
      if (videoViews !== null) {
        errorMsg = '';
      }
    } else if (insData?.error?.message && videoViews === null) {
      errorMsg = insData.error.message;
    }
  } catch (err) {
    if (videoViews === null && !errorMsg) {
      errorMsg = err.message || 'ดึงข้อมูล Insights Facebook ไม่สำเร็จ';
    }
  }

  const views = mediaViews !== null ? mediaViews : videoViews;
  return {
    reach,
    views,
    fetched_at: nowIso,
    missing_read_insights: missingReadInsights,
    error: errorMsg,
  };
}

/**
 * Batch-fetch YouTube view counts for up to 50 videos per API request.
 */
export async function fetchYouTubeVideosMetrics(
  { clientId, clientSecret, refreshToken, videoIds = [] },
  options = {},
) {
  const ytApiBase = String(options.ytApiBase || 'https://www.googleapis.com').replace(/\/+$/, '');
  const nowIso = (options.now instanceof Date ? options.now : new Date()).toISOString();
  const uniqueIds = [...new Set(videoIds.map((id) => String(id || '').trim()).filter(Boolean))];
  const resultMap = new Map();
  if (uniqueIds.length === 0 || !clientId || !clientSecret || !refreshToken) {
    return resultMap;
  }

  const accessToken = await exchangeYouTubeRefreshToken(
    { clientId, clientSecret, refreshToken },
    options,
  );

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const chunk = uniqueIds.slice(i, i + 50);
    const url = `${ytApiBase}/youtube/v3/videos?part=statistics&id=${encodeURIComponent(chunk.join(','))}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `YouTube API Error (HTTP ${res.status})`);
    }
    for (const item of data?.items || []) {
      if (!item?.id) continue;
      resultMap.set(String(item.id), {
        views: toFiniteNonNegativeInt(item?.statistics?.viewCount),
        fetched_at: nowIso,
      });
    }
  }

  return resultMap;
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.min(Math.max(1, limit), items.length);
  const runners = Array.from({ length: count }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Sync Reach & Views metrics from Facebook & YouTube into `planner_posts.publish_results_json`
 * for posts within the selected report date range (and optional page filter).
 */
export async function syncReportAnalytics(db, params = {}, options = {}) {
  const now = params.now instanceof Date ? params.now : new Date();
  const nowIso = now.toISOString();
  const range = resolveReportDateRange({
    period: params.period,
    date: params.date,
    month: params.month,
    startDate: params.start_date || params.startDate,
    endDate: params.end_date || params.endDate,
    now,
  });
  const pageId = params.page_id ? Number(params.page_id) : null;

  const sql = `
    SELECT pp.id,
           pp.page_id,
           pp.status,
           pp.media_type,
           pp.planned_date,
           pp.published_at,
           pp.created_at,
           pp.publish_results_json,
           pg.name AS page_name,
           pg.fb_page_id,
           pg.fb_page_access_token,
           pg.yt_client_id,
           pg.yt_client_secret,
           pg.yt_refresh_token
    FROM planner_posts pp
    JOIN pages pg ON pg.id = pp.page_id
    WHERE pp.publish_results_json IS NOT NULL
      AND pp.publish_results_json != ''
      AND pp.publish_results_json != '{}'
      ${pageId ? 'AND pp.page_id = ?' : ''}
  `;
  const rows = pageId ? db.prepare(sql).all(pageId) : db.prepare(sql).all();

  const eligiblePosts = [];
  for (const row of rows) {
    const effectiveDate =
      row.status === 'Published'
        ? extractDateKey(row.published_at) ||
          extractDateKey(row.planned_date) ||
          extractDateKey(row.created_at)
        : extractDateKey(row.planned_date) || extractDateKey(row.created_at);
    if (!effectiveDate || effectiveDate < range.start_date || effectiveDate > range.end_date) {
      continue;
    }

    const publishResults = safeJsonParse(row.publish_results_json, {});
    if (!publishResults || typeof publishResults !== 'object') continue;

    const fb = publishResults.facebook;
    const yt = publishResults.youtube;

    const fbReady =
      fb &&
      fb.post_id &&
      row.fb_page_access_token &&
      (fb.status === 'published' ||
        (fb.status === 'scheduled' && (!fb.scheduled_for || new Date(fb.scheduled_for) <= now)) ||
        row.status === 'Published');
    const ytReady =
      yt &&
      yt.video_id &&
      row.yt_client_id &&
      row.yt_client_secret &&
      row.yt_refresh_token &&
      (yt.status === 'published' ||
        (yt.status === 'scheduled' && (!yt.scheduled_for || new Date(yt.scheduled_for) <= now)) ||
        row.status === 'Published');

    if (!fbReady && !ytReady) continue;

    eligiblePosts.push({
      row,
      publishResults,
      fbReady: Boolean(fbReady),
      ytReady: Boolean(ytReady),
    });
  }

  // Batch fetch YouTube statistics grouped by page_id
  const ytByPage = new Map();
  for (const entry of eligiblePosts) {
    if (!entry.ytReady) continue;
    const pid = entry.row.page_id;
    if (!ytByPage.has(pid)) {
      ytByPage.set(pid, {
        creds: {
          clientId: entry.row.yt_client_id,
          clientSecret: entry.row.yt_client_secret,
          refreshToken: entry.row.yt_refresh_token,
          pageName: entry.row.page_name,
        },
        videoIds: [],
      });
    }
    ytByPage.get(pid).videoIds.push(entry.publishResults.youtube.video_id);
  }

  const errors = [];
  const ytMetricsMap = new Map();
  for (const { creds, videoIds } of ytByPage.values()) {
    try {
      const fetched = await fetchYouTubeVideosMetrics(
        {
          clientId: creds.clientId,
          clientSecret: creds.clientSecret,
          refreshToken: creds.refreshToken,
          videoIds,
        },
        { ...options, now },
      );
      for (const [vid, metrics] of fetched.entries()) {
        ytMetricsMap.set(vid, metrics);
      }
    } catch (err) {
      errors.push(`YouTube (${creds.pageName}): ${err.message}`);
    }
  }

  let fbSynced = 0;
  let ytSynced = 0;
  let syncedPosts = 0;
  let missingReadInsights = false;

  const updateStmt = db.prepare('UPDATE planner_posts SET publish_results_json = ? WHERE id = ?');

  await mapWithConcurrency(eligiblePosts, 4, async (entry) => {
    const nextResults = { ...entry.publishResults };
    let changed = false;

    if (entry.fbReady) {
      const fbMetric = await fetchFacebookPostMetrics(
        {
          fbPageId: entry.row.fb_page_id,
          fbToken: entry.row.fb_page_access_token,
          fbPostId: nextResults.facebook.post_id,
          mediaType: entry.row.media_type,
        },
        { ...options, now },
      );
      if (fbMetric.missing_read_insights) missingReadInsights = true;
      if (fbMetric.reach !== null || fbMetric.views !== null) {
        const prev = nextResults.facebook.metrics || {};
        nextResults.facebook = {
          ...nextResults.facebook,
          metrics: {
            reach: fbMetric.reach !== null ? fbMetric.reach : toFiniteNonNegativeInt(prev.reach),
            views: fbMetric.views !== null ? fbMetric.views : toFiniteNonNegativeInt(prev.views),
            fetched_at: fbMetric.fetched_at,
          },
        };
        fbSynced += 1;
        changed = true;
      } else if (fbMetric.error && !fbMetric.missing_read_insights) {
        errors.push(`Facebook #${entry.row.id}: ${fbMetric.error}`);
      }
    }

    if (entry.ytReady) {
      const vid = String(nextResults.youtube.video_id || '').trim();
      const ytMetric = ytMetricsMap.get(vid);
      if (ytMetric) {
        nextResults.youtube = {
          ...nextResults.youtube,
          metrics: {
            views: ytMetric.views,
            fetched_at: ytMetric.fetched_at,
          },
        };
        ytSynced += 1;
        changed = true;
      }
    }

    if (changed) {
      updateStmt.run(JSON.stringify(nextResults), entry.row.id);
      syncedPosts += 1;
    }
  });

  return {
    synced_posts: syncedPosts,
    eligible_posts: eligiblePosts.length,
    fb_synced: fbSynced,
    yt_synced: ytSynced,
    missing_read_insights: missingReadInsights,
    errors,
    synced_at: nowIso,
  };
}
