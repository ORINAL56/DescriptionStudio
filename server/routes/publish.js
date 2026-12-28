import express from 'express';
import { safeJsonParse } from '../db/database.js';
import { contentContainsPlaceholders } from '../services/guardrails.js';
import {
  annotatePostsWithDuplicates,
  getDuplicateWindowDays,
  localDateKey,
  mapPlannerStatusToDescriptionStatus,
} from '../services/plannerService.js';
import {
  exchangeForPermanentFacebookPageToken,
  exchangeYouTubeAuthCode,
  publishToFacebook,
  publishToYouTube,
  testFacebookConnection,
  testYouTubeConnection,
} from '../services/publishService.js';

function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(db, key, value, nowIso) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value), nowIso);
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

function formatPlannerPost(row) {
  if (!row) return null;
  const mediaItems = safeJsonParse(row.media_items_json, []);
  const targetPlatforms = safeJsonParse(row.target_platforms_json, ['facebook']);
  const publishResults = safeJsonParse(row.publish_results_json, {});
  const inferredMediaType =
    row.media_type && ['text', 'image', 'video'].includes(row.media_type)
      ? row.media_type
      : mediaItems.some((m) => m.kind === 'video')
      ? 'video'
      : mediaItems.length > 0 || row.image_url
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

function renderOAuthResultHtml({ ok, title, message }) {
  const accent = ok ? '#059669' : '#E11D48';
  const bg = ok ? '#ECFDF5' : '#FFF1F2';
  const safeTitle = String(title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeMsg = String(message || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle} — DescriptionStudio</title>
  <style>
    body { font-family: "Segoe UI", Tahoma, sans-serif; background: #F8FAFC; color: #0F172A; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #fff; border: 1px solid #E2E8F0; border-radius: 16px; max-width: 460px; width: 100%; padding: 28px; box-shadow: 0 10px 30px rgba(15,23,42,.08); text-align: center; }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-weight: 700; font-size: 13px; background: ${bg}; color: ${accent}; margin-bottom: 12px; }
    h1 { font-size: 20px; margin: 0 0 10px; }
    p { font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 20px; }
    button { background: #2563EB; color: #fff; border: 0; border-radius: 10px; padding: 10px 20px; font-weight: 600; font-size: 14px; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${ok ? '✓ เชื่อมต่อสำเร็จ' : '✕ เกิดข้อผิดพลาด'}</div>
    <h1>${safeTitle}</h1>
    <p>${safeMsg}</p>
    <button onclick="window.close()">ปิดหน้าต่างนี้</button>
  </div>
</body>
</html>`;
}

export function createPublishRouter(db, { mediaDir, publishOptions = {}, nowFn = () => new Date() } = {}) {
  const router = express.Router();

  router.post('/test-facebook/:pageId', async (req, res) => {
    const pageId = Number(req.params.pageId);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }
    const body = req.body || {};
    const fbPageId = body.fb_page_id !== undefined && String(body.fb_page_id).trim()
      ? String(body.fb_page_id).trim()
      : page.fb_page_id;
    const fbAccessToken = body.fb_page_access_token !== undefined && String(body.fb_page_access_token).trim()
      ? String(body.fb_page_access_token).trim()
      : page.fb_page_access_token;
    const fbAppId = getSetting(db, 'fb_app_id', '');
    const fbAppSecret = getSetting(db, 'fb_app_secret', '');

    const result = await testFacebookConnection(
      { fbPageId, fbAccessToken, fbAppId, fbAppSecret },
      publishOptions,
    );
    res.json(result);
  });

  router.post('/facebook/exchange-permanent-token/:pageId', async (req, res) => {
    const pageId = Number(req.params.pageId);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }
    const body = req.body || {};
    const fbPageId = body.fb_page_id !== undefined && String(body.fb_page_id).trim()
      ? String(body.fb_page_id).trim()
      : page.fb_page_id;
    const shortLivedToken = String(body.short_lived_token || '').trim();
    const incomingAppId = String(body.fb_app_id || '').trim();
    const incomingAppSecret = String(body.fb_app_secret || '').trim();
    const fbAppId = incomingAppId || getSetting(db, 'fb_app_id', '');
    const fbAppSecret = incomingAppSecret || getSetting(db, 'fb_app_secret', '');

    try {
      const result = await exchangeForPermanentFacebookPageToken(
        {
          fbPageId,
          shortLivedToken,
          appId: fbAppId,
          appSecret: fbAppSecret,
        },
        publishOptions,
      );

      const nowIso = nowFn().toISOString();
      if (incomingAppId) {
        setSetting(db, 'fb_app_id', incomingAppId, nowIso);
      }
      if (incomingAppSecret) {
        setSetting(db, 'fb_app_secret', incomingAppSecret, nowIso);
      }

      db.prepare(
        'UPDATE pages SET fb_page_id = ?, fb_page_access_token = ?, updated_at = ? WHERE id = ?',
      ).run(result.page_id, result.page_access_token, nowIso, pageId);

      // Never return the raw access token in the HTTP response
      return res.json({
        ok: true,
        page_id: result.page_id,
        page_name: result.page_name,
        never_expires: result.never_expires,
        expires_at: result.expires_at,
        scopes: result.scopes,
        message: result.never_expires
          ? `แปลงและบันทึก Page Access Token ถาวร (ไม่มีวันหมดอายุ) สำหรับเพจ "${result.page_name || result.page_id}" เรียบร้อยแล้ว`
          : `แปลงและบันทึก Page Access Token สำหรับเพจ "${result.page_name || result.page_id}" เรียบร้อยแล้ว`,
      });
    } catch (err) {
      return res.status(400).json({
        ok: false,
        error: err.message || 'แปลง Page Access Token ถาวรไม่สำเร็จ',
      });
    }
  });

  router.post('/test-youtube/:pageId', async (req, res) => {
    const pageId = Number(req.params.pageId);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }
    const body = req.body || {};
    const clientId = body.yt_client_id !== undefined && String(body.yt_client_id).trim()
      ? String(body.yt_client_id).trim()
      : page.yt_client_id;
    const clientSecret = body.yt_client_secret !== undefined && String(body.yt_client_secret).trim()
      ? String(body.yt_client_secret).trim()
      : page.yt_client_secret;
    const refreshToken = body.yt_refresh_token !== undefined && String(body.yt_refresh_token).trim()
      ? String(body.yt_refresh_token).trim()
      : page.yt_refresh_token;

    const result = await testYouTubeConnection({ clientId, clientSecret, refreshToken }, publishOptions);
    if (result.ok && result.channel_name) {
      db.prepare('UPDATE pages SET yt_channel_name = ?, updated_at = ? WHERE id = ?').run(
        result.channel_name,
        nowFn().toISOString(),
        pageId,
      );
    }
    res.json(result);
  });

  router.get('/youtube/auth-url/:pageId', (req, res) => {
    const pageId = Number(req.params.pageId);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
    }
    if (!page.yt_client_id || !page.yt_client_secret) {
      return res.status(400).json({
        error: 'กรุณากรอกและบันทึก Google Client ID และ Client Secret ของเพจนี้ก่อนกดเชื่อมต่อ',
      });
    }
    const host = req.get('host');
    const redirectUri = `http://${host}/api/publish/youtube/oauth-callback`;
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', page.yt_client_id);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set(
      'scope',
      'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
    );
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('state', String(pageId));

    res.json({
      url: authUrl.toString(),
      redirect_uri: redirectUri,
    });
  });

  router.get('/youtube/oauth-callback', async (req, res) => {
    const { code, state, error } = req.query || {};
    if (error) {
      return res.status(400).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'ยกเลิกหรือเชื่อมต่อไม่สำเร็จ',
          message: `Google แจ้งกลับ: ${error}`,
        }),
      );
    }

    const pageId = Number(state);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
    if (!page || !code) {
      return res.status(400).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'ข้อมูลไม่ครบถ้วน',
          message: 'ไม่พบเพจที่ต้องการผูก หรือไม่มีรหัสยืนยันจาก Google',
        }),
      );
    }

    try {
      const host = req.get('host');
      const redirectUri = `http://${host}/api/publish/youtube/oauth-callback`;
      const tokens = await exchangeYouTubeAuthCode(
        {
          clientId: page.yt_client_id,
          clientSecret: page.yt_client_secret,
          code: String(code),
          redirectUri,
        },
        publishOptions,
      );

      const refreshToken = tokens.refresh_token || page.yt_refresh_token || '';
      if (!refreshToken) {
        return res.status(400).send(
          renderOAuthResultHtml({
            ok: false,
            title: 'ไม่ได้รับ Refresh Token',
            message: 'กรุณาลองกดเชื่อมต่ออีกครั้ง (ต้องอนุญาตสิทธิ์แบบ offline)',
          }),
        );
      }

      let channelName = page.yt_channel_name || '';
      const check = await testYouTubeConnection(
        {
          clientId: page.yt_client_id,
          clientSecret: page.yt_client_secret,
          refreshToken,
        },
        publishOptions,
      );
      if (check.ok && check.channel_name) {
        channelName = check.channel_name;
      }

      db.prepare(
        'UPDATE pages SET yt_refresh_token = ?, yt_channel_name = ?, updated_at = ? WHERE id = ?',
      ).run(refreshToken, channelName, nowFn().toISOString(), pageId);

      return res.send(
        renderOAuthResultHtml({
          ok: true,
          title: `เชื่อม YouTube กับเพจ "${page.name}" แล้ว`,
          message: channelName
            ? `ช่อง YouTube: "${channelName}" พร้อมอัปโหลดและตั้งเวลาโพสต์ได้ทันที กลับไปรีเฟรชหน้าจัดการเพจใน DescriptionStudio ได้เลย`
            : 'บันทึก Refresh Token เรียบร้อยแล้ว กลับไปรีเฟรชหน้าจัดการเพจใน DescriptionStudio ได้เลย',
        }),
      );
    } catch (err) {
      return res.status(500).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'เชื่อมต่อ YouTube ไม่สำเร็จ',
          message: err.message || 'เกิดข้อผิดพลาดระหว่างแลก Token',
        }),
      );
    }
  });

  router.post('/post/:id', async (req, res) => {
    const id = Number(req.params.id);
    const rawRow = db.prepare(`${PLANNER_SELECT_SQL} WHERE pp.id = ?`).get(id);
    if (!rawRow) {
      return res.status(404).json({ error: 'ไม่พบรายการโพสต์ใน Planner' });
    }

    const post = formatPlannerPost(rawRow);
    const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(post.page_id);
    if (!page) {
      return res.status(404).json({ error: 'ไม่พบข้อมูลเพจเจ้าของโพสต์นี้' });
    }

    const body = req.body || {};
    const requestedPlatforms = Array.isArray(body.platforms) && body.platforms.length > 0
      ? body.platforms.filter((p) => p === 'facebook' || p === 'youtube')
      : post.target_platforms.filter((p) => p === 'facebook' || p === 'youtube');

    if (requestedPlatforms.length === 0) {
      return res.status(400).json({ error: 'กรุณาเลือกแพลตฟอร์มอย่างน้อย 1 ช่องทาง (Facebook หรือ YouTube)' });
    }

    const mode = ['auto', 'immediate', 'scheduled'].includes(body.mode) ? body.mode : 'auto';
    const alreadyPublished = requestedPlatforms
      .map((pf) => {
        const existing = post.publish_results?.[pf];
        const isDone =
          existing &&
          (existing.status === 'published' || existing.status === 'scheduled') &&
          Boolean(existing.post_id || existing.video_id);
        if (!isDone) return null;
        return {
          platform: pf,
          status: existing.status,
          scheduled_for: existing.scheduled_for || null,
          published_at: existing.published_at || null,
          permalink: existing.permalink || '',
        };
      })
      .filter(Boolean);

    if (alreadyPublished.length > 0 && !body.force_republish) {
      const names = alreadyPublished
        .map(
          (x) =>
            `${x.platform === 'facebook' ? 'Facebook' : 'YouTube'} (${
              x.status === 'scheduled' ? 'ตั้งเวลาไว้แล้ว' : 'โพสต์แล้ว'
            })`,
        )
        .join(', ');
      return res.status(409).json({
        code: 'ALREADY_PUBLISHED',
        error: `โพสต์นี้เคยส่งขึ้น ${names} แล้ว — กรุณายืนยันหากต้องการส่งซ้ำ`,
        already_published: alreadyPublished,
      });
    }

    const now = nowFn();
    const mergedResults = { ...post.publish_results };
    const runResults = {};

    for (const platform of requestedPlatforms) {
      try {
        if (platform === 'facebook') {
          const out = await publishToFacebook({ page, post, mediaDir, mode, now }, publishOptions);
          mergedResults.facebook = out;
          runResults.facebook = out;
        } else if (platform === 'youtube') {
          const out = await publishToYouTube({ page, post, mediaDir, mode, now }, publishOptions);
          mergedResults.youtube = out;
          runResults.youtube = out;
        }
      } catch (err) {
        const failObj = {
          status: 'failed',
          mode,
          error: err.message || 'ส่งโพสต์ไม่สำเร็จ',
          updated_at: now.toISOString(),
        };
        mergedResults[platform] = failObj;
        runResults[platform] = failObj;
      }
    }

    const platformOutcomes = requestedPlatforms.map((p) => runResults[p]);
    const allSucceeded = platformOutcomes.every((r) => r && (r.status === 'published' || r.status === 'scheduled'));
    const anyScheduled = platformOutcomes.some((r) => r && r.status === 'scheduled');
    const anyPublished = platformOutcomes.some((r) => r && r.status === 'published');

    let nextStatus = post.status;
    let nextPublishedAt = post.published_at || null;
    if (allSucceeded) {
      if (anyScheduled) {
        nextStatus = 'Scheduled';
      } else if (anyPublished) {
        nextStatus = 'Published';
        if (!nextPublishedAt) nextPublishedAt = localDateKey(now);
      }
    }

    const nowIso = now.toISOString();
    db.prepare(`
      UPDATE planner_posts
      SET target_platforms_json = ?,
          publish_results_json = ?,
          status = ?,
          published_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify(requestedPlatforms),
      JSON.stringify(mergedResults),
      nextStatus,
      nextPublishedAt,
      nowIso,
      id,
    );

    if (post.description_id && allSucceeded) {
      const descStatus = mapPlannerStatusToDescriptionStatus(nextStatus);
      db.prepare(`
        UPDATE descriptions
        SET status = ?,
            published_at = COALESCE(?, published_at),
            updated_at = ?
        WHERE id = ?
      `).run(descStatus, nextPublishedAt, nowIso, post.description_id);
    }

    const windowDays = getDuplicateWindowDays(db, body.window_days);
    const updatedRaw = db.prepare(`${PLANNER_SELECT_SQL} WHERE pp.id = ?`).get(id);
    const enriched = annotatePostsWithDuplicates(db, [formatPlannerPost(updatedRaw)], windowDays)[0];

    res.json({
      ok: allSucceeded,
      results: runResults,
      post: enriched,
    });
  });

  return router;
}
