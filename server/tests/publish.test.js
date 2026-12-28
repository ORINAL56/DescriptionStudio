import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import JSZip from 'jszip';
import { createApp } from '../index.js';

describe('Media Upload & Direct Publishing (Facebook Page & YouTube)', () => {
  let tmpDir;
  let dbPath;
  let exportDir;
  let mediaDir;
  let server;
  let baseUrl;
  let db;
  let mockServer;
  let mockBaseUrl;
  let fbRequests = [];
  let ytRequests = [];
  let ytStatusPolls = 0;
  let photoIdSeq = 1000;
  let fakeNow = new Date(2026, 11, 22, 10, 0, 0); // 2026-12-22 10:00 local

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'descstudio-publish-test-'));
    dbPath = path.join(tmpDir, 'test.db');
    exportDir = path.join(tmpDir, 'POST_DESCRIPTION');
    mediaDir = path.join(tmpDir, 'media');

    mockServer = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);
      const textBody = rawBody.toString('utf8');

      // === Facebook Graph API Mock ===
      if (url.pathname === '/fb/me' && req.method === 'GET') {
        const tok = url.searchParams.get('access_token') || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (tok === 'USER_ONLY_TOKEN') {
          res.end(JSON.stringify({ id: '999888777', name: 'Personal User Account' }));
        } else {
          res.end(JSON.stringify({ id: '123456789', name: 'Brand Alpha Official' }));
        }
        return;
      }

      if (url.pathname === '/fb/oauth/access_token' && req.method === 'GET') {
        const grantType = url.searchParams.get('grant_type');
        const exTok = url.searchParams.get('fb_exchange_token');
        if (grantType === 'fb_exchange_token' && exTok === 'SHORT_USER_TOKEN_123') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: 'LONG_LIVED_USER_TOKEN_456', token_type: 'bearer' }));
          return;
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid exchange token' } }));
        return;
      }

      if (url.pathname === '/fb/debug_token' && req.method === 'GET') {
        const inputTok = url.searchParams.get('input_token') || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: {
              is_valid: true,
              type: inputTok === 'PERMANENT_PAGE_TOKEN_789' ? 'PAGE' : 'USER',
              expires_at: inputTok === 'PERMANENT_PAGE_TOKEN_789' ? 0 : 1900000000,
              scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
            },
          }),
        );
        return;
      }

      if (url.pathname === '/fb/123456789' && req.method === 'GET') {
        const fields = url.searchParams.get('fields') || '';
        const tok = url.searchParams.get('access_token') || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (fields.includes('access_token') && tok === 'LONG_LIVED_USER_TOKEN_456') {
          res.end(
            JSON.stringify({
              id: '123456789',
              name: 'Brand Alpha Official',
              access_token: 'PERMANENT_PAGE_TOKEN_789',
            }),
          );
        } else {
          res.end(JSON.stringify({ id: '123456789', name: 'Brand Alpha Official' }));
        }
        return;
      }

      if (url.pathname === '/fb/123456789/photos' && req.method === 'POST') {
        photoIdSeq += 1;
        const fbid = String(photoIdSeq);
        const publishedMatch = textBody.match(/name="published"\r?\n\r?\n([^\r\n]+)/);
        fbRequests.push({
          endpoint: 'photos',
          fbid,
          published: publishedMatch ? publishedMatch[1] : null,
          raw: textBody,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: fbid, post_id: `123456789_${fbid}` }));
        return;
      }

      if (url.pathname === '/fb/123456789/feed' && req.method === 'POST') {
        fbRequests.push({
          endpoint: 'feed',
          raw: textBody,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: '123456789_999001' }));
        return;
      }

      if (url.pathname === '/fb-video/123456789/videos' && req.method === 'POST') {
        fbRequests.push({
          endpoint: 'videos',
          raw: textBody,
          size: rawBody.length,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: '777888999' }));
        return;
      }

      if (url.pathname === '/fb/777888999' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: '777888999', views: 320, post_id: '555001' }));
        return;
      }

      if (url.pathname === '/fb/123456789_555001/insights' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              { name: 'post_total_media_view_unique', values: [{ value: 250 }] },
              { name: 'post_media_view', values: [{ value: 340 }] },
            ],
          }),
        );
        return;
      }

      if (url.pathname === '/fb/123456789_999001/insights' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              { name: 'post_total_media_view_unique', values: [{ value: 180 }] },
              { name: 'post_media_view', values: [{ value: 210 }] },
            ],
          }),
        );
        return;
      }

      // === YouTube OAuth + Data API v3 Mock ===
      if (url.pathname === '/yt-oauth/token' && req.method === 'POST') {
        ytRequests.push({ endpoint: 'token', body: textBody });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'mock-yt-access-token', expires_in: 3600 }));
        return;
      }

      if (url.pathname === '/yt/youtube/v3/channels' && req.method === 'GET') {
        ytRequests.push({ endpoint: 'channels', auth: req.headers.authorization });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            items: [{ id: 'UC_MOCK_123', snippet: { title: 'Brand Alpha Channel' } }],
          }),
        );
        return;
      }

      if (url.pathname === '/yt/upload/youtube/v3/videos' && req.method === 'POST') {
        ytRequests.push({
          endpoint: 'upload_init',
          auth: req.headers.authorization,
          metadata: JSON.parse(textBody || '{}'),
          contentType: req.headers['x-upload-content-type'],
          contentLength: req.headers['x-upload-content-length'],
        });
        res.writeHead(200, {
          'Content-Type': 'application/json',
          Location: `${mockBaseUrl}/yt-upload-session/abc123`,
        });
        res.end(JSON.stringify({}));
        return;
      }

      if (url.pathname === '/yt-upload-session/abc123' && req.method === 'PUT') {
        ytRequests.push({
          endpoint: 'upload_put',
          size: rawBody.length,
          contentType: req.headers['content-type'],
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'MOCK_VID_42' }));
        return;
      }

      if (url.pathname === '/yt/youtube/v3/videos' && req.method === 'GET') {
        const part = url.searchParams.get('part') || '';
        if (part.includes('statistics')) {
          const ids = String(url.searchParams.get('id') || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          ytRequests.push({ endpoint: 'videos_statistics', ids });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              items: ids.map((id) => ({
                id,
                statistics: { viewCount: '1230', likeCount: '12' },
              })),
            }),
          );
          return;
        }
        ytStatusPolls += 1;
        const uploadStatus = ytStatusPolls % 2 === 1 ? 'uploaded' : 'processed';
        ytRequests.push({
          endpoint: 'videos_status',
          videoId: url.searchParams.get('id'),
          uploadStatus,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            items: [{ id: url.searchParams.get('id'), status: { uploadStatus } }],
          }),
        );
        return;
      }

      if (url.pathname === '/yt/upload/youtube/v3/thumbnails/set' && req.method === 'POST') {
        ytRequests.push({
          endpoint: 'thumbnails_set',
          videoId: url.searchParams.get('videoId'),
          auth: req.headers.authorization,
          contentType: req.headers['content-type'],
          size: rawBody.length,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            kind: 'youtube#thumbnailSetResponse',
            items: [{ default: {}, shortsAspectRatio: {} }],
          }),
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `Unhandled mock route: ${url.pathname}` } }));
    });

    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;
    mockBaseUrl = `http://127.0.0.1:${mockPort}`;

    const created = createApp({
      dbPath,
      exportDir,
      mediaDir,
      nowFn: () => fakeNow,
      publishOptions: {
        fbGraphBase: `${mockBaseUrl}/fb`,
        fbVideoBase: `${mockBaseUrl}/fb-video`,
        ytOauthBase: `${mockBaseUrl}/yt-oauth`,
        ytApiBase: `${mockBaseUrl}/yt`,
        ytThumbPollMs: 10,
        ytThumbWaitMs: 2000,
        ytThumbRetryMs: 10,
      },
    });
    db = created.db;

    await new Promise((resolve) => {
      server = created.app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    if (db) db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(route, options = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const contentType = res.headers.get('content-type') || '';
    const body = contentType.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, body };
  }

  async function uploadRaw(name, mimeType, bytes, width = 0, height = 0) {
    const res = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': mimeType,
        'X-File-Name': encodeURIComponent(name),
        'X-Width': String(width),
        'X-Height': String(height),
      },
      body: bytes,
    });
    return { status: res.status, body: await res.json() };
  }

  it('uploads, serves, rejects traversal, and deletes local media under mediaDir', async () => {
    const imgBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const upImg = await uploadRaw('banner.png', 'image/png', imgBytes, 1200, 630);
    assert.equal(upImg.status, 201);
    assert.equal(upImg.body.kind, 'image');
    assert.equal(upImg.body.width, 1200);
    assert.equal(upImg.body.height, 630);
    assert.ok(fs.existsSync(path.join(mediaDir, upImg.body.filename)));

    const getImg = await fetch(`${baseUrl}${upImg.body.url}`);
    assert.equal(getImg.status, 200);
    const fetchedBuf = Buffer.from(await getImg.arrayBuffer());
    assert.deepEqual(fetchedBuf, imgBytes);

    const traversal = await fetch(`${baseUrl}/api/media/..%2Ftest.db`);
    assert.ok(traversal.status === 400 || traversal.status === 404);

    const badExt = await uploadRaw('script.exe', 'application/octet-stream', Buffer.from('MZ'));
    assert.equal(badExt.status, 400);

    const del = await api(`/api/media/${upImg.body.filename}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal(fs.existsSync(path.join(mediaDir, upImg.body.filename)), false);
  });

  it('stores FB & YT credentials per page, masks all secrets in API, and strips secrets from backups', async () => {
    const { body: pages } = await api('/api/pages');
    const tp = pages.find((p) => p.slug === 'my-brand');

    const upd = await api(`/api/pages/${tp.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        fb_page_id: '123456789',
        fb_page_access_token: 'EAAG_SECRET_FB_TOKEN_9876',
        yt_client_id: 'mock-client.apps.googleusercontent.com',
        yt_client_secret: 'GOCSPX_SECRET_VALUE_4321',
        yt_refresh_token: '1//0g_MOCK_REFRESH_TOKEN_5555',
      }),
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.fb_connected, true);
    assert.equal(upd.body.yt_connected, true);
    assert.equal(upd.body.has_fb_token, true);
    assert.equal(upd.body.fb_page_access_token, undefined);
    assert.equal(upd.body.yt_client_secret, undefined);
    assert.equal(upd.body.yt_refresh_token, undefined);
    assert.match(upd.body.fb_token_masked, /^EAAG••••9876$/);
    assert.match(upd.body.yt_client_secret_masked, /^GOCS••••4321$/);

    // Ensure raw backup JSON excludes secrets completely
    const backup = await api('/api/export/backup');
    assert.equal(backup.status, 200);
    const backupStr = typeof backup.body === 'string' ? backup.body : JSON.stringify(backup.body);
    assert.equal(backupStr.includes('EAAG_SECRET_FB_TOKEN_9876'), false);
    assert.equal(backupStr.includes('GOCSPX_SECRET_VALUE_4321'), false);
    assert.equal(backupStr.includes('1//0g_MOCK_REFRESH_TOKEN_5555'), false);

    // Test connectivity buttons
    const fbTest = await api(`/api/publish/test-facebook/${tp.id}`, { method: 'POST', body: '{}' });
    assert.equal(fbTest.status, 200);
    assert.equal(fbTest.body.ok, true);
    assert.equal(fbTest.body.page_name, 'Brand Alpha Official');

    const ytTest = await api(`/api/publish/test-youtube/${tp.id}`, { method: 'POST', body: '{}' });
    assert.equal(ytTest.status, 200);
    assert.equal(ytTest.body.ok, true);
    assert.equal(ytTest.body.channel_name, 'Brand Alpha Channel');
  });

  it('publishes an ordered 3-photo scheduled Facebook post with attached_media[0..2]', async () => {
    fbRequests = [];
    const { body: pages } = await api('/api/pages');
    const tp = pages.find((p) => p.slug === 'my-brand');

    const img1 = await uploadRaw('lead.jpg', 'image/jpeg', Buffer.from('img1-data'), 1200, 630);
    const img2 = await uploadRaw('second.jpg', 'image/jpeg', Buffer.from('img2-data'), 1080, 1080);
    const img3 = await uploadRaw('third.jpg', 'image/jpeg', Buffer.from('img3-data'), 1080, 1080);

    const created = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'ผ้าบัฟสกรีน',
        header: 'โพสต์ 3 รูปจัดลำดับอัตโนมัติ',
        description_text: 'ทดสอบอัปโหลด 3 รูปเรียงลำดับตั้งเวลา Facebook',
        planned_date: '2026-12-23',
        planned_time: '15:00',
        status: 'Planned',
        media_type: 'image',
        media_items: [img1.body, img2.body, img3.body],
        target_platforms: ['facebook'],
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.media_type, 'image');
    assert.equal(created.body.media_items.length, 3);
    assert.equal(created.body.image_url, img1.body.url);

    const pub = await api(`/api/publish/post/${created.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook'], mode: 'scheduled' }),
    });
    assert.equal(pub.status, 200);
    assert.equal(pub.body.ok, true);
    assert.equal(pub.body.results.facebook.status, 'scheduled');
    assert.equal(pub.body.post.status, 'Scheduled');

    // Verify 3 unpublished photo uploads followed by 1 feed post preserving order
    const photoCalls = fbRequests.filter((r) => r.endpoint === 'photos');
    const feedCalls = fbRequests.filter((r) => r.endpoint === 'feed');
    assert.equal(photoCalls.length, 3);
    assert.ok(photoCalls.every((p) => p.published === 'false'));
    assert.equal(feedCalls.length, 1);

    const feedRaw = feedCalls[0].raw;
    assert.ok(feedRaw.includes(`name="attached_media[0]"`));
    assert.ok(feedRaw.includes(`"media_fbid":"${photoCalls[0].fbid}"`));
    assert.ok(feedRaw.includes(`name="attached_media[1]"`));
    assert.ok(feedRaw.includes(`"media_fbid":"${photoCalls[1].fbid}"`));
    assert.ok(feedRaw.includes(`name="attached_media[2]"`));
    assert.ok(feedRaw.includes(`"media_fbid":"${photoCalls[2].fbid}"`));
    assert.ok(feedRaw.includes('name="scheduled_publish_time"'));
  });

  it('uploads a scheduled YouTube Short video and handles image->YouTube validation safely', async () => {
    fbRequests = [];
    ytRequests = [];
    const { body: pages } = await api('/api/pages');
    const tp = pages.find((p) => p.slug === 'my-brand');

    // 1. Video post scheduled to both Facebook & YouTube
    const vid = await uploadRaw('promo.mp4', 'video/mp4', Buffer.from('FAKE_MP4_VIDEO_BYTES'));
    assert.equal(vid.status, 201);
    assert.equal(vid.body.kind, 'video');

    const post = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'คลิปสกรีนเสื้อ',
        header: 'รีวิวงานพิมพ์สีสด',
        description_text: 'ชมตัวอย่างงานพิมพ์จริงจากโรงงาน Brand Alpha',
        planned_date: '2026-12-24',
        planned_time: '18:00',
        status: 'Planned',
        media_type: 'video',
        media_items: [vid.body],
        target_platforms: ['facebook', 'youtube'],
        yt_title: 'รีวิวสกรีนเสื้อ DTF',
        yt_privacy: 'public',
        yt_is_shorts: true,
      }),
    });
    assert.equal(post.status, 201);

    const pub = await api(`/api/publish/post/${post.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook', 'youtube'], mode: 'scheduled' }),
    });
    assert.equal(pub.status, 200);
    assert.equal(pub.body.ok, true);
    assert.equal(pub.body.results.facebook.status, 'scheduled');
    assert.equal(pub.body.results.youtube.status, 'scheduled');
    assert.equal(pub.body.results.youtube.video_id, 'MOCK_VID_42');
    assert.match(pub.body.results.youtube.permalink, /shorts\/MOCK_VID_42/);

    const initCall = ytRequests.find((r) => r.endpoint === 'upload_init');
    assert.ok(initCall);
    assert.equal(initCall.metadata.status.privacyStatus, 'private');
    assert.ok(initCall.metadata.status.publishAt);
    assert.ok(initCall.metadata.snippet.description.includes('#Shorts'));

    const putCall = ytRequests.find((r) => r.endpoint === 'upload_put');
    assert.ok(putCall);
    assert.equal(putCall.size, Buffer.from('FAKE_MP4_VIDEO_BYTES').length);

    // 2. Trying to force YouTube on an image post returns a clean error without crashing Facebook
    // Also verify single-photo scheduled Facebook posts use two-step /photos -> /feed with attached_media[0]
    fbRequests = [];
    const imgOnly = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'ภาพนิ่งทดสอบ',
        header: 'ทดสอบกันพลาด YouTube',
        description_text: 'โพสต์นี้มีแค่รูปภาพ',
        planned_date: '2026-12-25',
        planned_time: '12:00',
        media_type: 'image',
        media_items: [{ url: 'https://example.com/pic.jpg', kind: 'image' }],
        target_platforms: ['facebook'],
      }),
    });
    const mixedPub = await api(`/api/publish/post/${imgOnly.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook', 'youtube'], mode: 'scheduled' }),
    });
    assert.equal(mixedPub.status, 200);
    assert.equal(mixedPub.body.ok, false);
    assert.equal(mixedPub.body.results.facebook.status, 'scheduled');
    assert.equal(mixedPub.body.results.youtube.status, 'failed');
    assert.match(mixedPub.body.results.youtube.error, /วิดีโอ/);

    const singlePhotoCalls = fbRequests.filter((r) => r.endpoint === 'photos');
    const singleFeedCalls = fbRequests.filter((r) => r.endpoint === 'feed');
    assert.equal(singlePhotoCalls.length, 1);
    assert.equal(singlePhotoCalls[0].published, 'false');
    assert.equal(singlePhotoCalls[0].raw.includes('scheduled_publish_time'), false);
    assert.equal(singleFeedCalls.length, 1);
    assert.ok(singleFeedCalls[0].raw.includes('name="attached_media[0]"'));
    assert.ok(singleFeedCalls[0].raw.includes(`"media_fbid":"${singlePhotoCalls[0].fbid}"`));
    assert.match(singleFeedCalls[0].raw, /name="published"\r?\n\r?\nfalse/);
    assert.ok(singleFeedCalls[0].raw.includes('name="scheduled_publish_time"'));
  });

  it('detects User Token vs Page Token and exchanges for a Never-Expiring Facebook Page Token', async () => {
    const { body: pages } = await api('/api/pages');
    const tp = pages.find((p) => p.slug === 'my-brand');

    // 1. User-only token must fail test with clear Thai warning
    const userCheck = await api(`/api/publish/test-facebook/${tp.id}`, {
      method: 'POST',
      body: JSON.stringify({
        fb_page_id: '123456789',
        fb_page_access_token: 'USER_ONLY_TOKEN',
      }),
    });
    assert.equal(userCheck.status, 200);
    assert.equal(userCheck.body.ok, false);
    assert.equal(userCheck.body.is_user_token, true);
    assert.match(userCheck.body.message, /User Token/);

    // 2. Exchange short-lived user token -> never-expiring page access token
    const ex = await api(`/api/publish/facebook/exchange-permanent-token/${tp.id}`, {
      method: 'POST',
      body: JSON.stringify({
        fb_page_id: '123456789',
        fb_app_id: '1925137322189224',
        fb_app_secret: 'MOCK_APP_SECRET_9999',
        short_lived_token: 'SHORT_USER_TOKEN_123',
      }),
    });
    assert.equal(ex.status, 200);
    assert.equal(ex.body.ok, true);
    assert.equal(ex.body.never_expires, true);
    assert.equal(ex.body.expires_at, 0);
    assert.equal(ex.body.page_access_token, undefined); // never leak raw token

    // 3. Settings must mask fb_app_secret and persist fb_app_id
    const settingsRes = await api('/api/settings');
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.body.fb_app_id, '1925137322189224');
    assert.equal(settingsRes.body.has_fb_app_secret, true);
    assert.equal(settingsRes.body.fb_app_secret, undefined);
    assert.match(settingsRes.body.fb_app_secret_masked, /^MOCK••••9999$/);

    // 4. Subsequent test-facebook reports never_expires = true
    const permCheck = await api(`/api/publish/test-facebook/${tp.id}`, {
      method: 'POST',
      body: '{}',
    });
    assert.equal(permCheck.status, 200);
    assert.equal(permCheck.body.ok, true);
    assert.equal(permCheck.body.never_expires, true);
    assert.match(permCheck.body.message, /ไม่มีวันหมดอายุ/);
  });

  it('attaches custom video thumbnail to Facebook thumb field and YouTube thumbnails/set', async () => {
    fbRequests = [];
    ytRequests = [];
    const { body: pages } = await api('/api/pages');
    const tp = pages.find((p) => p.slug === 'my-brand');

    const vid = await uploadRaw('demo.mp4', 'video/mp4', Buffer.from('VIDEO_DATA_12345'));
    const coverBytes = Buffer.from('JPEG_COVER_BYTES_999');
    const cover = await uploadRaw('cover.jpg', 'image/jpeg', coverBytes, 1280, 720);
    const thumbItem = { ...cover.body, kind: 'thumbnail' };

    // 1. Standard video (not Shorts) -> FB gets thumb field + YT calls thumbnails/set
    const post = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'คลิปใส่ปกทดสอบ',
        header: 'ทดสอบอัปปกคลิป FB + YT',
        description_text: 'ทดสอบ Custom Thumbnail ทั้ง Facebook และ YouTube',
        planned_date: '2026-12-26',
        planned_time: '14:00',
        status: 'Planned',
        media_type: 'video',
        media_items: [vid.body, thumbItem],
        target_platforms: ['facebook', 'youtube'],
        yt_is_shorts: false,
      }),
    });
    assert.equal(post.status, 201);
    assert.equal(post.body.image_url, thumbItem.url);
    assert.equal(post.body.media_items.some((m) => m.kind === 'thumbnail'), true);

    const pub = await api(`/api/publish/post/${post.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook', 'youtube'], mode: 'scheduled' }),
    });
    assert.equal(pub.status, 200);
    assert.equal(pub.body.ok, true);
    assert.equal(pub.body.results.facebook.thumbnail_applied, true);
    assert.equal(pub.body.results.youtube.thumbnail_applied, true);
    assert.equal(pub.body.results.youtube.thumbnail_warning, '');

    const fbVideoCall = fbRequests.find((r) => r.endpoint === 'videos');
    assert.ok(fbVideoCall);
    assert.ok(fbVideoCall.raw.includes('name="thumb"'));

    const ytThumbIdx = ytRequests.findIndex((r) => r.endpoint === 'thumbnails_set');
    const ytProcessedIdx = ytRequests.findIndex(
      (r) => r.endpoint === 'videos_status' && r.uploadStatus === 'processed',
    );
    assert.ok(ytProcessedIdx >= 0);
    assert.ok(ytThumbIdx > ytProcessedIdx);
    const ytThumbCall = ytRequests[ytThumbIdx];
    assert.equal(ytThumbCall.videoId, 'MOCK_VID_42');
    assert.equal(ytThumbCall.size, coverBytes.length);

    // 2. YouTube Shorts with thumbnail -> also calls thumbnails/set automatically
    ytRequests = [];
    const shortsPost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'คลิป Shorts ทดสอบปก',
        header: 'Shorts with cover upload',
        description_text: 'ทดสอบ Shorts กับปกคลิป',
        planned_date: '2026-12-27',
        planned_time: '16:00',
        status: 'Planned',
        media_type: 'video',
        media_items: [vid.body, thumbItem],
        target_platforms: ['youtube'],
        yt_is_shorts: true,
      }),
    });
    const shortsPub = await api(`/api/publish/post/${shortsPost.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['youtube'], mode: 'scheduled' }),
    });
    assert.equal(shortsPub.status, 200);
    assert.equal(shortsPub.body.ok, true);
    assert.equal(shortsPub.body.results.youtube.thumbnail_applied, true);
    assert.equal(shortsPub.body.results.youtube.thumbnail_warning, '');
    assert.equal(ytRequests.some((r) => r.endpoint === 'thumbnails_set'), true);
  });

  it('requires planned_time when scheduling, blocks accidental republish with 409, syncs Reach/Views analytics, and exposes lifecycle endpoints', async () => {
    const { body: pages } = await api('/api/pages');
    const tp = pages.find((p) => p.slug === 'my-brand');

    // 1. Scheduling without planned_time must return a clean Thai error (no accidental 09:00 default)
    const noTimePost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'สินค้าทดสอบไม่ใส่เวลา',
        header: 'ทดสอบบังคับใส่เวลา',
        description_text: 'โพสต์นี้ไม่มีเวลา',
        planned_date: '2026-12-28',
        planned_time: '',
        status: 'Planned',
        media_type: 'text',
        target_platforms: ['facebook'],
      }),
    });
    const noTimePub = await api(`/api/publish/post/${noTimePost.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook'], mode: 'scheduled' }),
    });
    assert.equal(noTimePub.status, 200);
    assert.equal(noTimePub.body.ok, false);
    assert.equal(noTimePub.body.results.facebook.status, 'failed');
    assert.match(noTimePub.body.results.facebook.error, /กรุณาระบุเวลา/);

    // 2. Duplicate publish guard returns HTTP 409 ALREADY_PUBLISHED unless force_republish: true
    const timedPost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'สินค้าทดสอบกันซ้ำ',
        header: 'ทดสอบกันกดซ้ำ',
        description_text: 'โพสต์ข้อความทดสอบ',
        planned_date: '2026-12-28',
        planned_time: '11:00',
        status: 'Planned',
        media_type: 'text',
        target_platforms: ['facebook'],
      }),
    });
    const firstPub = await api(`/api/publish/post/${timedPost.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook'], mode: 'scheduled' }),
    });
    assert.equal(firstPub.status, 200);
    assert.equal(firstPub.body.ok, true);

    const dupPub = await api(`/api/publish/post/${timedPost.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook'], mode: 'scheduled' }),
    });
    assert.equal(dupPub.status, 409);
    assert.equal(dupPub.body.code, 'ALREADY_PUBLISHED');
    assert.equal(dupPub.body.already_published.length, 1);

    const forcedPub = await api(`/api/publish/post/${timedPost.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook'], mode: 'scheduled', force_republish: true }),
    });
    assert.equal(forcedPub.status, 200);
    assert.equal(forcedPub.body.ok, true);

    // 3. Sync Reach / Views metrics from Facebook & YouTube and verify report + Excel export
    const vid = await uploadRaw('metrics-demo.mp4', 'video/mp4', Buffer.from('METRICS_VIDEO_BYTES'));
    const publishedVideo = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: tp.id,
        product_name: 'สินค้าวิเคราะห์ยอด',
        header: 'ทดสอบ Reach และ Views',
        description_text: 'วิดีโอทดสอบสถิติ',
        planned_date: '2026-12-22',
        planned_time: '09:00',
        status: 'Planned',
        media_type: 'video',
        media_items: [vid.body],
        target_platforms: ['facebook', 'youtube'],
      }),
    });
    const pubNow = await api(`/api/publish/post/${publishedVideo.body.id}`, {
      method: 'POST',
      body: JSON.stringify({ platforms: ['facebook', 'youtube'], mode: 'immediate' }),
    });
    assert.equal(pubNow.status, 200);
    assert.equal(pubNow.body.ok, true);

    const syncRes = await api('/api/export/report/sync-metrics', {
      method: 'POST',
      body: JSON.stringify({
        period: 'custom',
        start_date: '2026-12-20',
        end_date: '2026-12-24',
        page_id: tp.id,
      }),
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.sync.synced_posts, 1);
    assert.equal(syncRes.body.sync.fb_synced, 1);
    assert.equal(syncRes.body.sync.yt_synced, 1);
    assert.equal(syncRes.body.report.summary.total_fb_reach, 250);
    assert.equal(syncRes.body.report.summary.total_fb_views, 340);
    assert.equal(syncRes.body.report.summary.total_yt_views, 1230);
    assert.equal(syncRes.body.report.summary.total_views, 1570);

    const xlsxRes = await fetch(
      `${baseUrl}/api/export/report/xlsx?period=custom&start_date=2026-12-20&end_date=2026-12-24&page_id=${tp.id}`,
    );
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    const zip = await JSZip.loadAsync(xlsxBuf);
    const sheet4Xml = await zip.file('xl/worksheets/sheet4.xml').async('string');
    assert.ok(sheet4Xml.includes('FB Reach'));
    assert.ok(sheet4Xml.includes('FB Views'));
    assert.ok(sheet4Xml.includes('YT Views'));
    assert.ok(sheet4Xml.includes('<v>250</v>'));
    assert.ok(sheet4Xml.includes('<v>340</v>'));
    assert.ok(sheet4Xml.includes('<v>1230</v>'));

    // 4. Desktop lifecycle heartbeat & beacon unload endpoints
    const hbRes = await api('/api/lifecycle/heartbeat', {
      method: 'POST',
      body: JSON.stringify({ client_id: 'tab-test-1' }),
    });
    assert.equal(hbRes.status, 200);
    assert.equal(hbRes.body.ok, true);

    const unloadRes = await fetch(`${baseUrl}/api/lifecycle/unload`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ client_id: 'tab-test-1' }),
    });
    assert.equal(unloadRes.status, 204);
  });
});
