import fs from 'node:fs';
import path from 'node:path';
import { localDateKey } from './plannerService.js';

const FB_MIN_SCHEDULE_SECONDS = 10 * 60; // 10 minutes
const FB_MAX_SCHEDULE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function getEndpoints(options = {}) {
  return {
    fbGraphBase: String(options.fbGraphBase || 'https://graph.facebook.com/v21.0').replace(/\/+$/, ''),
    fbVideoBase: String(options.fbVideoBase || 'https://graph-video.facebook.com/v21.0').replace(/\/+$/, ''),
    ytOauthBase: String(options.ytOauthBase || 'https://oauth2.googleapis.com').replace(/\/+$/, ''),
    ytApiBase: String(options.ytApiBase || 'https://www.googleapis.com').replace(/\/+$/, ''),
  };
}

/**
 * Resolve a local media file buffer or external URL from a media item object.
 */
function resolveMediaFile(item, mediaDir) {
  if (!item) return null;
  if (item.filename) {
    const safeName = path.basename(String(item.filename));
    const fullPath = path.join(mediaDir, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`ไม่พบไฟล์สื่อ "${item.original_name || safeName}" ในโฟลเดอร์ data/media`);
    }
    const buffer = fs.readFileSync(fullPath);
    return {
      buffer,
      mimeType: item.mime_type || 'application/octet-stream',
      filename: safeName,
      originalName: item.original_name || safeName,
    };
  }
  const url = String(item.url || '').trim();
  if (url.startsWith('/api/media/')) {
    const safeName = path.basename(url.slice('/api/media/'.length));
    const fullPath = path.join(mediaDir, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`ไม่พบไฟล์สื่อ "${safeName}" ในโฟลเดอร์ data/media`);
    }
    const buffer = fs.readFileSync(fullPath);
    return {
      buffer,
      mimeType: item.mime_type || 'application/octet-stream',
      filename: safeName,
      originalName: item.original_name || safeName,
    };
  }
  if (/^https?:\/\//i.test(url)) {
    return { externalUrl: url };
  }
  return null;
}

/**
 * Build a local Date from planned_date (YYYY-MM-DD) and planned_time (HH:MM).
 */
export function buildLocalScheduleDate(plannedDate, plannedTime = '') {
  if (!plannedDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(plannedDate).trim())) {
    return null;
  }
  const [y, m, d] = String(plannedDate).trim().split('-').map(Number);
  const timeMatch = String(plannedTime || '').trim().match(/^(\d{2}):(\d{2})$/);
  const hh = timeMatch ? Number(timeMatch[1]) : 9;
  const mm = timeMatch ? Number(timeMatch[2]) : 0;
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

/**
 * Determine whether to publish immediately or schedule based on mode & post date/time.
 */
export function resolveScheduleTarget(post, mode = 'auto', now = new Date()) {
  const safeMode = ['auto', 'immediate', 'scheduled'].includes(mode) ? mode : 'auto';
  if (safeMode === 'immediate') {
    return { isScheduled: false, targetDate: null };
  }

  const targetDate = buildLocalScheduleDate(post.planned_date, post.planned_time);
  if (safeMode === 'scheduled') {
    if (!targetDate) {
      throw new Error('กรุณากำหนดวันที่วางแผนโพสต์ก่อนเลือกแบบตั้งเวลา');
    }
    if (targetDate.getTime() <= now.getTime()) {
      throw new Error('เวลาที่ตั้งไว้เป็นอดีตไปแล้ว กรุณาปรับวัน/เวลาเป็นอนาคตหรือเลือก "โพสต์ทันที"');
    }
    return { isScheduled: true, targetDate };
  }

  // auto mode: schedule if planned_date + time is > 60 seconds in the future
  if (targetDate && targetDate.getTime() - now.getTime() > 60_000) {
    return { isScheduled: true, targetDate };
  }
  return { isScheduled: false, targetDate: null };
}

function extractFbError(data, status) {
  const msg = data?.error?.message || `HTTP ${status}`;
  if (status === 401 || data?.error?.code === 190) {
    return `Facebook Access Token ไม่ถูกต้องหรือหมดอายุ (${msg})`;
  }
  if (status === 403 || data?.error?.code === 200) {
    return `Token ไม่มีสิทธิ์โพสต์ลงเพจ (ต้องมีสิทธิ์ pages_manage_posts): ${msg}`;
  }
  return `Facebook API แจ้งข้อผิดพลาด (${status}): ${msg}`;
}

function formatTokenExpiryLabel(expiresAt) {
  const ts = Number(expiresAt || 0);
  if (ts === 0) return 'ไม่มีวันหมดอายุ';
  try {
    const dt = new Date(ts * 1000);
    return `หมดอายุ ${dt.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' })} ${dt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return `หมดอายุ timestamp ${ts}`;
  }
}

/**
 * Inspect a Facebook token via /debug_token (non-fatal if app credentials are absent or fail).
 */
export async function inspectFacebookToken({ token, appId, appSecret }, options = {}) {
  const { fbGraphBase } = getEndpoints(options);
  const cleanToken = String(token || '').trim();
  const cleanAppId = String(appId || '').trim();
  const cleanAppSecret = String(appSecret || '').trim();
  if (!cleanToken || !cleanAppId || !cleanAppSecret) {
    return { ok: false, skipped: true };
  }
  try {
    const appAccessToken = `${cleanAppId}|${cleanAppSecret}`;
    const url = `${fbGraphBase}/debug_token?input_token=${encodeURIComponent(cleanToken)}&access_token=${encodeURIComponent(appAccessToken)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const json = await res.json().catch(() => ({}));
    const d = json?.data;
    if (!res.ok || json?.error || !d) {
      return { ok: false, error: json?.error?.message || `HTTP ${res.status}` };
    }
    const expiresAt = Number(d.expires_at ?? -1);
    return {
      ok: true,
      is_valid: Boolean(d.is_valid),
      type: d.type || '',
      expires_at: expiresAt,
      never_expires: expiresAt === 0,
      scopes: Array.isArray(d.scopes) ? d.scopes : [],
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Exchange a short-lived User Access Token for a Never-Expiring Facebook Page Access Token.
 */
export async function exchangeForPermanentFacebookPageToken(
  { fbPageId, shortLivedToken, appId, appSecret },
  options = {},
) {
  const { fbGraphBase } = getEndpoints(options);
  const pageId = String(fbPageId || '').trim();
  const userToken = String(shortLivedToken || '').trim();
  const cleanAppId = String(appId || '').trim();
  const cleanAppSecret = String(appSecret || '').trim();

  if (!pageId) throw new Error('กรุณาระบุ Facebook Page ID ก่อนแปลง Token');
  if (!cleanAppId || !cleanAppSecret) {
    throw new Error('กรุณาระบุ Meta App ID และ Meta App Secret ให้ครบก่อนแปลง Token');
  }
  if (!userToken) {
    throw new Error('กรุณาวาง User Access Token ชั่วคราวจาก Graph API Explorer');
  }

  // Step 1: Exchange short-lived User Token -> 60-day Long-Lived User Token
  const exchangeUrl =
    `${fbGraphBase}/oauth/access_token` +
    `?grant_type=fb_exchange_token` +
    `&client_id=${encodeURIComponent(cleanAppId)}` +
    `&client_secret=${encodeURIComponent(cleanAppSecret)}` +
    `&fb_exchange_token=${encodeURIComponent(userToken)}`;
  const exRes = await fetch(exchangeUrl, { signal: AbortSignal.timeout(15_000) });
  const exData = await exRes.json().catch(() => ({}));
  if (!exRes.ok || exData?.error || !exData?.access_token) {
    throw new Error(
      `แลก Long-Lived User Token ไม่สำเร็จ: ${exData?.error?.message || `HTTP ${exRes.status}`}`,
    );
  }
  const longLivedUserToken = String(exData.access_token);

  // Step 2: Derive Never-Expiring Page Access Token (direct page query first, then /me/accounts fallback)
  let pageToken = '';
  let pageName = '';
  let resolvedPageId = pageId;

  const directUrl = `${fbGraphBase}/${encodeURIComponent(pageId)}?fields=id,name,access_token&access_token=${encodeURIComponent(longLivedUserToken)}`;
  const directRes = await fetch(directUrl, { signal: AbortSignal.timeout(15_000) });
  const directData = await directRes.json().catch(() => ({}));
  if (directRes.ok && !directData?.error && directData?.access_token) {
    pageToken = String(directData.access_token);
    pageName = directData.name || '';
    resolvedPageId = directData.id || pageId;
  } else {
    const accUrl = `${fbGraphBase}/me/accounts?fields=id,name,access_token&limit=100&access_token=${encodeURIComponent(longLivedUserToken)}`;
    const accRes = await fetch(accUrl, { signal: AbortSignal.timeout(15_000) });
    const accData = await accRes.json().catch(() => ({}));
    if (accRes.ok && !accData?.error && Array.isArray(accData?.data)) {
      const matched = accData.data.find((p) => String(p.id) === pageId);
      if (matched?.access_token) {
        pageToken = String(matched.access_token);
        pageName = matched.name || '';
        resolvedPageId = String(matched.id);
      }
    }
  }

  if (!pageToken) {
    throw new Error(
      'ไม่พบ Page Access Token สำหรับ Page ID นี้ — กรุณาตรวจสอบว่าได้วาง User Access Token จาก Graph API Explorer และเลือกสิทธิ์ pages_show_list + pages_manage_posts รวมถึงเลือกเพจนี้ตอนกดยืนยันแล้ว',
    );
  }

  // Step 3: Verify resulting Page token expiry & scopes (non-fatal)
  const debug = await inspectFacebookToken(
    { token: pageToken, appId: cleanAppId, appSecret: cleanAppSecret },
    options,
  );

  return {
    page_id: resolvedPageId,
    page_name: pageName,
    page_access_token: pageToken,
    never_expires: debug.ok ? debug.never_expires : true,
    expires_at: debug.ok ? debug.expires_at : 0,
    scopes: debug.ok ? debug.scopes : [],
    token_type: debug.ok ? debug.type : 'PAGE',
  };
}

/**
 * Test Facebook Page ID + Page Access Token connectivity (including User vs Page token detection & expiry check).
 */
export async function testFacebookConnection(
  { fbPageId, fbAccessToken, fbAppId = '', fbAppSecret = '' },
  options = {},
) {
  const started = Date.now();
  const { fbGraphBase } = getEndpoints(options);
  const pageId = String(fbPageId || '').trim();
  const token = String(fbAccessToken || '').trim();

  if (!pageId || !token) {
    return {
      ok: false,
      message: 'กรุณาระบุทั้ง Facebook Page ID และ Page Access Token ก่อนทดสอบ',
      latencyMs: Date.now() - started,
    };
  }

  try {
    const url = `${fbGraphBase}/${encodeURIComponent(pageId)}?fields=id,name&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      return {
        ok: false,
        message: extractFbError(data, res.status),
        latencyMs: Date.now() - started,
      };
    }

    const resolvedPageId = String(data.id || pageId);

    // Check /me to ensure the token belongs to the Page itself (not a personal User token)
    try {
      const meUrl = `${fbGraphBase}/me?fields=id,name&access_token=${encodeURIComponent(token)}`;
      const meRes = await fetch(meUrl, { signal: AbortSignal.timeout(15_000) });
      const meData = await meRes.json().catch(() => ({}));
      if (meRes.ok && !meData?.error && meData?.id && String(meData.id) !== resolvedPageId) {
        return {
          ok: false,
          is_user_token: true,
          page_id: resolvedPageId,
          page_name: data.name || '',
          message: `Token นี้เป็น User Token ของบัญชีส่วนตัว ("${meData.name || meData.id}") ไม่ใช่ Page Access Token — จะไม่สามารถโพสต์หรือตั้งเวลาได้ กรุณาใช้เครื่องมือ "แปลงเป็น Token ถาวร" ด้านล่าง`,
          latencyMs: Date.now() - started,
        };
      }
    } catch {
      // Non-fatal if /me probe fails
    }

    // Optional expiry inspection when Meta App ID + Secret are available
    let expiryMeta = {};
    let expirySuffix = '';
    if (fbAppId && fbAppSecret) {
      const debug = await inspectFacebookToken(
        { token, appId: fbAppId, appSecret: fbAppSecret },
        options,
      );
      if (debug.ok) {
        expiryMeta = {
          never_expires: debug.never_expires,
          expires_at: debug.expires_at,
          token_type: debug.type,
          scopes: debug.scopes,
        };
        expirySuffix = ` (${formatTokenExpiryLabel(debug.expires_at)})`;
      }
    }

    return {
      ok: true,
      page_id: resolvedPageId,
      page_name: data.name || '',
      ...expiryMeta,
      message: `เชื่อมต่อเพจ Facebook "${data.name || pageId}" สำเร็จ พร้อมโพสต์และตั้งเวลา${expirySuffix}`,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      message: `เกิดข้อผิดพลาดเครือข่าย: ${err.message}`,
      latencyMs: Date.now() - started,
    };
  }
}

/**
 * Publish or schedule a post (text, single photo, ordered multi-photo, or video) to a Facebook Page.
 */
export async function publishToFacebook(
  { page, post, mediaDir, mode = 'auto', now = new Date() },
  options = {},
) {
  const { fbGraphBase, fbVideoBase } = getEndpoints(options);
  const fbPageId = String(page?.fb_page_id || '').trim();
  const fbToken = String(page?.fb_page_access_token || '').trim();

  if (!fbPageId || !fbToken) {
    throw new Error(`เพจ "${page?.name || ''}" ยังไม่ได้เชื่อมต่อ Facebook Page ID หรือ Access Token (ตั้งค่าได้ที่หน้าจัดการเพจ)`);
  }

  const { isScheduled, targetDate } = resolveScheduleTarget(post, mode, now);
  let scheduledUnix = null;
  if (isScheduled && targetDate) {
    const diffSec = Math.floor((targetDate.getTime() - now.getTime()) / 1000);
    if (diffSec < FB_MIN_SCHEDULE_SECONDS) {
      throw new Error('Facebook กำหนดให้เวลาตั้งโพสต์ล่วงหน้าต้องมากกว่าเวลาปัจจุบันอย่างน้อย 10 นาที (หรือเลือก "โพสต์ทันที")');
    }
    if (diffSec > FB_MAX_SCHEDULE_SECONDS) {
      throw new Error('Facebook รองรับการตั้งเวลาโพสต์ล่วงหน้าไม่เกิน 30 วัน');
    }
    scheduledUnix = Math.floor(targetDate.getTime() / 1000);
  }

  const mediaType = post.media_type || (post.image_url ? 'image' : 'text');
  const mediaItems = Array.isArray(post.media_items) ? post.media_items : [];
  const message = String(post.description_text || '').trim();

  // Case 1: Video post
  if (mediaType === 'video') {
    const videoItem = mediaItems.find((m) => m.kind === 'video') || mediaItems[0];
    const resolved = resolveMediaFile(videoItem, mediaDir);
    if (!resolved || !resolved.buffer) {
      throw new Error('กรุณาอัปโหลดไฟล์วิดีโอสำหรับโพสต์ประเภทวิดีโอก่อนส่งขึ้น Facebook');
    }

    const thumbItem = mediaItems.find((m) => m.kind === 'thumbnail');
    const resolvedThumb = thumbItem ? resolveMediaFile(thumbItem, mediaDir) : null;

    const formData = new FormData();
    formData.append('access_token', fbToken);
    formData.append('title', String(post.header || '').slice(0, 250));
    formData.append('description', message);
    formData.append('published', isScheduled ? 'false' : 'true');
    if (isScheduled && scheduledUnix) {
      formData.append('scheduled_publish_time', String(scheduledUnix));
    }
    formData.append(
      'source',
      new Blob([resolved.buffer], { type: resolved.mimeType }),
      resolved.originalName || resolved.filename,
    );
    if (resolvedThumb?.buffer) {
      formData.append(
        'thumb',
        new Blob([resolvedThumb.buffer], { type: resolvedThumb.mimeType }),
        resolvedThumb.originalName || resolvedThumb.filename,
      );
    }

    const res = await fetch(`${fbVideoBase}/${encodeURIComponent(fbPageId)}/videos`, {
      method: 'POST',
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      throw new Error(extractFbError(data, res.status));
    }
    const postId = data.id || '';
    return {
      status: isScheduled ? 'scheduled' : 'published',
      mode: isScheduled ? 'scheduled' : 'immediate',
      post_id: postId,
      permalink: postId ? `https://www.facebook.com/${fbPageId}/videos/${postId}` : '',
      thumbnail_applied: Boolean(resolvedThumb?.buffer),
      scheduled_for: isScheduled && targetDate ? targetDate.toISOString() : null,
      published_at: !isScheduled ? localDateKey(now) : null,
      error: '',
      updated_at: now.toISOString(),
    };
  }

  // Case 2: Image post (1 photo or multi-photo preserving exact order)
  if (mediaType === 'image') {
    const effectiveImages =
      mediaItems.length > 0
        ? mediaItems
        : post.image_url
        ? [{ url: post.image_url, kind: 'image' }]
        : [];

    if (effectiveImages.length === 1) {
      const resolved = resolveMediaFile(effectiveImages[0], mediaDir);
      if (!resolved) {
        throw new Error('ไม่พบรูปภาพประกอบสำหรับส่งขึ้น Facebook');
      }
      const formData = new FormData();
      formData.append('access_token', fbToken);
      formData.append('caption', message);
      formData.append('published', isScheduled ? 'false' : 'true');
      if (isScheduled && scheduledUnix) {
        formData.append('scheduled_publish_time', String(scheduledUnix));
      }
      if (resolved.buffer) {
        formData.append(
          'source',
          new Blob([resolved.buffer], { type: resolved.mimeType }),
          resolved.originalName || resolved.filename,
        );
      } else if (resolved.externalUrl) {
        formData.append('url', resolved.externalUrl);
      }

      const res = await fetch(`${fbGraphBase}/${encodeURIComponent(fbPageId)}/photos`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) {
        throw new Error(extractFbError(data, res.status));
      }
      const postId = data.post_id || data.id || '';
      return {
        status: isScheduled ? 'scheduled' : 'published',
        mode: isScheduled ? 'scheduled' : 'immediate',
        post_id: postId,
        permalink: postId ? `https://www.facebook.com/${postId}` : '',
        scheduled_for: isScheduled && targetDate ? targetDate.toISOString() : null,
        published_at: !isScheduled ? localDateKey(now) : null,
        error: '',
        updated_at: now.toISOString(),
      };
    }

    if (effectiveImages.length >= 2) {
      // Two-step upload preserving exact order via attached_media[0..N-1]
      const mediaFbids = [];
      for (const item of effectiveImages) {
        const resolved = resolveMediaFile(item, mediaDir);
        if (!resolved) continue;

        const photoForm = new FormData();
        photoForm.append('access_token', fbToken);
        photoForm.append('published', 'false');
        if (resolved.buffer) {
          photoForm.append(
            'source',
            new Blob([resolved.buffer], { type: resolved.mimeType }),
            resolved.originalName || resolved.filename,
          );
        } else if (resolved.externalUrl) {
          photoForm.append('url', resolved.externalUrl);
        }

        const photoRes = await fetch(`${fbGraphBase}/${encodeURIComponent(fbPageId)}/photos`, {
          method: 'POST',
          body: photoForm,
        });
        const photoData = await photoRes.json().catch(() => ({}));
        if (!photoRes.ok || photoData?.error || !photoData?.id) {
          throw new Error(extractFbError(photoData, photoRes.status));
        }
        mediaFbids.push(String(photoData.id));
      }

      if (mediaFbids.length === 0) {
        throw new Error('ไม่สามารถอัปโหลดรูปภาพขึ้น Facebook ได้');
      }

      const feedForm = new FormData();
      feedForm.append('access_token', fbToken);
      feedForm.append('message', message);
      feedForm.append('published', isScheduled ? 'false' : 'true');
      if (isScheduled && scheduledUnix) {
        feedForm.append('scheduled_publish_time', String(scheduledUnix));
      }
      mediaFbids.forEach((fbid, idx) => {
        feedForm.append(`attached_media[${idx}]`, JSON.stringify({ media_fbid: fbid }));
      });

      const feedRes = await fetch(`${fbGraphBase}/${encodeURIComponent(fbPageId)}/feed`, {
        method: 'POST',
        body: feedForm,
      });
      const feedData = await feedRes.json().catch(() => ({}));
      if (!feedRes.ok || feedData?.error) {
        throw new Error(extractFbError(feedData, feedRes.status));
      }

      const postId = feedData.id || '';
      return {
        status: isScheduled ? 'scheduled' : 'published',
        mode: isScheduled ? 'scheduled' : 'immediate',
        post_id: postId,
        photo_count: mediaFbids.length,
        permalink: postId ? `https://www.facebook.com/${postId}` : '',
        scheduled_for: isScheduled && targetDate ? targetDate.toISOString() : null,
        published_at: !isScheduled ? localDateKey(now) : null,
        error: '',
        updated_at: now.toISOString(),
      };
    }
  }

  // Case 3: Text-only post
  const feedForm = new FormData();
  feedForm.append('access_token', fbToken);
  feedForm.append('message', message);
  feedForm.append('published', isScheduled ? 'false' : 'true');
  if (isScheduled && scheduledUnix) {
    feedForm.append('scheduled_publish_time', String(scheduledUnix));
  }

  const res = await fetch(`${fbGraphBase}/${encodeURIComponent(fbPageId)}/feed`, {
    method: 'POST',
    body: feedForm,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    throw new Error(extractFbError(data, res.status));
  }
  const postId = data.id || '';
  return {
    status: isScheduled ? 'scheduled' : 'published',
    mode: isScheduled ? 'scheduled' : 'immediate',
    post_id: postId,
    permalink: postId ? `https://www.facebook.com/${postId}` : '',
    scheduled_for: isScheduled && targetDate ? targetDate.toISOString() : null,
    published_at: !isScheduled ? localDateKey(now) : null,
    error: '',
    updated_at: now.toISOString(),
  };
}

async function waitForYouTubeVideoProcessed({
  ytApiBase,
  accessToken,
  videoId,
  maxWaitMs = 60_000,
  pollIntervalMs = 3_500,
}) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(
        `${ytApiBase}/youtube/v3/videos?part=status&id=${encodeURIComponent(videoId)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const uploadStatus = data?.items?.[0]?.status?.uploadStatus || '';
        if (uploadStatus === 'processed' || uploadStatus === 'failed' || uploadStatus === 'rejected') {
          return uploadStatus;
        }
      }
    } catch {
      // Transient polling error — keep trying until deadline
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollIntervalMs, remaining)));
  }
  return 'timeout';
}

/**
 * Exchange a Google OAuth2 refresh_token for a fresh access_token.
 */
export async function exchangeYouTubeRefreshToken(
  { clientId, clientSecret, refreshToken },
  options = {},
) {
  const { ytOauthBase } = getEndpoints(options);
  const body = new URLSearchParams({
    client_id: String(clientId || '').trim(),
    client_secret: String(clientSecret || '').trim(),
    refresh_token: String(refreshToken || '').trim(),
    grant_type: 'refresh_token',
  });

  const res = await fetch(`${ytOauthBase}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const msg = data?.error_description || data?.error || `HTTP ${res.status}`;
    throw new Error(`ต่ออายุ Google OAuth Token ไม่สำเร็จ (${msg})`);
  }
  return data.access_token;
}

/**
 * Test YouTube Data API v3 credentials and fetch the linked channel name.
 */
export async function testYouTubeConnection(
  { clientId, clientSecret, refreshToken },
  options = {},
) {
  const started = Date.now();
  const { ytApiBase } = getEndpoints(options);

  if (!clientId || !clientSecret || !refreshToken) {
    return {
      ok: false,
      message: 'กรุณาระบุ Google Client ID, Client Secret และ Refresh Token (หรือกดปุ่มล็อกอินเชื่อมต่อ YouTube)',
      latencyMs: Date.now() - started,
    };
  }

  try {
    const accessToken = await exchangeYouTubeRefreshToken(
      { clientId, clientSecret, refreshToken },
      options,
    );
    const res = await fetch(`${ytApiBase}/youtube/v3/channels?part=snippet&mine=true`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return {
        ok: false,
        message: `YouTube API แจ้งข้อผิดพลาด (${res.status}): ${msg}`,
        latencyMs: Date.now() - started,
      };
    }

    const channel = data?.items?.[0];
    const channelName = channel?.snippet?.title || '';
    const channelId = channel?.id || '';
    return {
      ok: true,
      channel_id: channelId,
      channel_name: channelName,
      message: channelName
        ? `เชื่อมต่อช่อง YouTube "${channelName}" สำเร็จ พร้อมอัปโหลดและตั้งเวลา`
        : 'เชื่อมต่อ YouTube Data API v3 สำเร็จ (ไม่พบชื่อช่อง)',
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      message: err.message,
      latencyMs: Date.now() - started,
    };
  }
}

/**
 * Exchange an OAuth authorization code (from Google callback) for refresh_token + access_token.
 */
export async function exchangeYouTubeAuthCode(
  { clientId, clientSecret, code, redirectUri },
  options = {},
) {
  const { ytOauthBase } = getEndpoints(options);
  const body = new URLSearchParams({
    client_id: String(clientId || '').trim(),
    client_secret: String(clientSecret || '').trim(),
    code: String(code || '').trim(),
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await fetch(`${ytOauthBase}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const msg = data?.error_description || data?.error || `HTTP ${res.status}`;
    throw new Error(`แลกเปลี่ยนรหัสยืนยัน Google OAuth ไม่สำเร็จ (${msg})`);
  }
  return data;
}

/**
 * Upload a video (or YouTube Short) immediately or scheduled via publishAt using YouTube Data API v3 resumable upload.
 */
export async function publishToYouTube(
  { page, post, mediaDir, mode = 'auto', now = new Date() },
  options = {},
) {
  const { ytApiBase } = getEndpoints(options);

  if (post.media_type !== 'video') {
    throw new Error('YouTube รองรับเฉพาะโพสต์ประเภทวิดีโอ กรุณาอัปโหลดไฟล์วิดีโอก่อน');
  }

  const clientId = String(page?.yt_client_id || '').trim();
  const clientSecret = String(page?.yt_client_secret || '').trim();
  const refreshToken = String(page?.yt_refresh_token || '').trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(`เพจ "${page?.name || ''}" ยังไม่ได้เชื่อมต่อ YouTube API (ตั้งค่าได้ที่หน้าจัดการเพจ)`);
  }

  const mediaItems = Array.isArray(post.media_items) ? post.media_items : [];
  const videoItem = mediaItems.find((m) => m.kind === 'video') || mediaItems[0];
  const resolved = resolveMediaFile(videoItem, mediaDir);
  if (!resolved || !resolved.buffer) {
    throw new Error('YouTube รองรับเฉพาะโพสต์ประเภทวิดีโอ กรุณาอัปโหลดไฟล์วิดีโอก่อน');
  }

  const { isScheduled, targetDate } = resolveScheduleTarget(post, mode, now);
  const accessToken = await exchangeYouTubeRefreshToken(
    { clientId, clientSecret, refreshToken },
    options,
  );

  let title = String(post.yt_title || post.header || post.product_name || 'Video').trim().slice(0, 100);
  let description = String(post.description_text || '').trim();
  if (post.yt_is_shorts && !/#shorts/i.test(title) && !/#shorts/i.test(description)) {
    description = description ? `${description}\n\n#Shorts` : '#Shorts';
  }

  const statusObj = isScheduled && targetDate
    ? {
        privacyStatus: 'private',
        publishAt: targetDate.toISOString(),
        selfDeclaredMadeForKids: false,
      }
    : {
        privacyStatus: ['public', 'unlisted', 'private'].includes(post.yt_privacy)
          ? post.yt_privacy
          : 'public',
        selfDeclaredMadeForKids: false,
      };

  const metadata = {
    snippet: {
      title,
      description,
      categoryId: '22',
    },
    status: statusObj,
  };

  // Step 1: Initiate resumable upload session
  const initRes = await fetch(
    `${ytApiBase}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': resolved.mimeType,
        'X-Upload-Content-Length': String(resolved.buffer.length),
      },
      body: JSON.stringify(metadata),
    },
  );

  if (!initRes.ok) {
    const errData = await initRes.json().catch(() => ({}));
    const msg = errData?.error?.message || `HTTP ${initRes.status}`;
    throw new Error(`เริ่มต้นอัปโหลด YouTube ไม่สำเร็จ (${initRes.status}): ${msg}`);
  }

  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw new Error('YouTube ไม่ได้ส่ง Upload URL (Location header) กลับมา');
  }

  // Step 2: Upload raw video bytes
  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': resolved.mimeType,
      'Content-Length': String(resolved.buffer.length),
    },
    body: resolved.buffer,
  });

  const uploadData = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || !uploadData?.id) {
    const msg = uploadData?.error?.message || `HTTP ${uploadRes.status}`;
    throw new Error(`อัปโหลดไฟล์วิดีโอขึ้น YouTube ไม่สำเร็จ (${uploadRes.status}): ${msg}`);
  }

  const videoId = String(uploadData.id);
  let thumbnailApplied = false;
  let thumbnailWarning = '';

  // Step 3: Upload custom video thumbnail (non-fatal if Shorts, >2MB, or API rejects it)
  const thumbItem = mediaItems.find((m) => m.kind === 'thumbnail');
  if (thumbItem) {
    let resolvedThumb = null;
    try {
      resolvedThumb = resolveMediaFile(thumbItem, mediaDir);
    } catch (err) {
      thumbnailWarning = `อัปโหลดคลิปสำเร็จแล้ว แต่ไม่พบไฟล์ปก: ${err.message}`;
    }

    if (resolvedThumb?.buffer) {
      if (resolvedThumb.buffer.length > 2 * 1024 * 1024) {
        thumbnailWarning = 'รูปปกมีขนาดเกิน 2 MB ตามข้อกำหนด YouTube (อัปโหลดคลิปสำเร็จแล้ว กรุณาย่อรูปหรือตั้งปกใน YouTube Studio)';
      } else {
        try {
          // Wait until YouTube finishes processing the uploaded video so Shorts custom thumbnails (shortsAspectRatio) stick reliably
          await waitForYouTubeVideoProcessed({
            ytApiBase,
            accessToken,
            videoId,
            maxWaitMs: options.ytThumbWaitMs ?? 60_000,
            pollIntervalMs: options.ytThumbPollMs ?? 3_500,
          });

          const uploadThumbOnce = async () => {
            const r = await fetch(
              `${ytApiBase}/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': resolvedThumb.mimeType,
                },
                body: resolvedThumb.buffer,
              },
            );
            const data = await r.json().catch(() => ({}));
            return { res: r, data };
          };

          let { res: thumbRes, data: thumbData } = await uploadThumbOnce();
          const isVerticalOrShorts =
            Boolean(post.yt_is_shorts) ||
            (Number(thumbItem.height || 0) > Number(thumbItem.width || 0));

          if (
            thumbRes.ok &&
            !thumbData?.error &&
            isVerticalOrShorts &&
            !thumbData?.items?.[0]?.shortsAspectRatio
          ) {
            await new Promise((resolve) => setTimeout(resolve, options.ytThumbRetryMs ?? 3_000));
            ({ res: thumbRes, data: thumbData } = await uploadThumbOnce());
          }

          if (thumbRes.ok && !thumbData?.error) {
            thumbnailApplied = true;
          } else {
            const msg = thumbData?.error?.message || `HTTP ${thumbRes.status}`;
            thumbnailWarning = `อัปโหลดคลิปสำเร็จแล้ว แต่ตั้งรูปปก YouTube ไม่สำเร็จ (${msg})`;
          }
        } catch (err) {
          thumbnailWarning = `อัปโหลดคลิปสำเร็จแล้ว แต่ตั้งรูปปก YouTube ไม่สำเร็จ (${err.message})`;
        }
      }
    }
  }

  return {
    status: isScheduled ? 'scheduled' : 'published',
    mode: isScheduled ? 'scheduled' : 'immediate',
    video_id: videoId,
    permalink: post.yt_is_shorts
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`,
    thumbnail_applied: thumbnailApplied,
    thumbnail_warning: thumbnailWarning,
    scheduled_for: isScheduled && targetDate ? targetDate.toISOString() : null,
    published_at: !isScheduled ? localDateKey(now) : null,
    error: '',
    updated_at: now.toISOString(),
  };
}
