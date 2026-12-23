import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import JSZip from 'jszip';
import { createApp } from '../index.js';

describe('Content Planner API & Duplicate Product Detection', () => {
  let tmpDir;
  let dbPath;
  let exportDir;
  let server;
  let baseUrl;
  let db;
  let pages;
  let fakeNow = new Date(2026, 10, 27, 10, 0, 0); // 2026-11-27 10:00 local

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-planner-test-'));
    dbPath = path.join(tmpDir, 'planner.db');
    exportDir = path.join(tmpDir, 'POST_DESCRIPTION');

    const created = createApp({ dbPath, exportDir, nowFn: () => fakeNow });
    db = created.db;

    await new Promise((resolve) => {
      server = created.app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const pagesRes = await api('/api/pages');
    pages = pagesRes.body;

    // Create additional test brands to verify per-page isolation
    for (const [name, slug, folder_name, cta_key] of [
      ['Brand Alpha', 'brand-alpha', 'BRAND_ALPHA', 'BRAND_ALPHA_CTA'],
      ['Brand Beta', 'brand-beta', 'BRAND_BETA', 'BRAND_BETA_CTA'],
      ['Brand Gamma', 'brand-gamma', 'BRAND_GAMMA', 'BRAND_GAMMA_CTA'],
    ]) {
      const r = await api('/api/pages', {
        method: 'POST',
        body: JSON.stringify({ name, slug, folder_name, cta_key }),
      });
      assert.equal(r.status, 201);
      pages.push(r.body);
    }
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (db) {
      db.close();
    }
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

  it('surfaces legacy descriptions without planned_date in Unscheduled Posts without deleting them', async () => {
    const brandAlpha = pages.find((p) => p.slug === 'brand-alpha');
    const saved = await api('/api/descriptions', {
      method: 'POST',
      body: JSON.stringify({
        title: 'ผ้าบัฟสั่งผลิต',
        product_name: 'ผ้าบัฟ',
        page_id: brandAlpha.id,
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        content: 'เนื้อผ้าไมโครไฟเบอร์ นุ่ม ระบายอากาศดี ติดต่อ Brand Alpha',
        status: 'Ready',
      }),
    });
    assert.equal(saved.status, 201);

    const plannerRes = await api('/api/planner?month=2026-11');
    assert.equal(plannerRes.status, 200);
    assert.equal(plannerRes.body.unscheduled.length, 1);
    assert.equal(plannerRes.body.unscheduled[0].description_id, saved.body.id);
    assert.equal(plannerRes.body.unscheduled[0].product_name, 'ผ้าบัฟ');
  });

  it('schedules an existing Description onto a date, preserves bidirectional sync, and keeps Description when planner card is deleted', async () => {
    const brandAlpha = pages.find((p) => p.slug === 'brand-alpha');
    const plannerBefore = await api('/api/planner?month=2026-11');
    const unschedDesc = plannerBefore.body.unscheduled[0];

    // 1. Schedule existing Description on 2026-11-24 as Published
    const scheduled = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_id: unschedDesc.product_id,
        product_name: unschedDesc.product_name,
        description_id: unschedDesc.description_id,
        header: unschedDesc.header,
        description_text: unschedDesc.description_text,
        planned_date: '2026-11-24',
        planned_time: '10:30',
        published_at: '2026-11-24',
        status: 'Published',
      }),
    });
    assert.equal(scheduled.status, 201);
    assert.equal(scheduled.body.planned_date, '2026-11-24');
    assert.equal(scheduled.body.published_at, '2026-11-24');
    assert.equal(scheduled.body.status, 'Published');

    // Should no longer be in unscheduled
    const plannerAfter = await api('/api/planner?month=2026-11');
    assert.equal(
      plannerAfter.body.unscheduled.some((u) => u.description_id === unschedDesc.description_id),
      false,
    );

    // 2. Edit the Description in Library -> linked planner Post Card must stay linked and reflect edits
    const updDesc = await api(`/api/descriptions/${unschedDesc.description_id}`, {
      method: 'PUT',
      body: JSON.stringify({
        header: 'รับผลิตผ้าบัฟพรีเมียม อัปเดตจากคลัง',
        content: 'ข้อความใหม่จากคลัง Description สำหรับผ้าบัฟ',
      }),
    });
    assert.equal(updDesc.status, 200);

    const cardAfterDescEdit = await api(`/api/planner/${scheduled.body.id}`);
    assert.equal(cardAfterDescEdit.status, 200);
    assert.equal(cardAfterDescEdit.body.description_id, unschedDesc.description_id);
    assert.equal(cardAfterDescEdit.body.header, 'รับผลิตผ้าบัฟพรีเมียม อัปเดตจากคลัง');
    assert.equal(cardAfterDescEdit.body.description_text, 'ข้อความใหม่จากคลัง Description สำหรับผ้าบัฟ');

    // 3. Duplicate & Delete planner card without deleting Description
    const dupCard = await api(`/api/planner/${scheduled.body.id}/duplicate`, {
      method: 'POST',
      body: JSON.stringify({ planned_date: '2026-11-29', status: 'Draft' }),
    });
    assert.equal(dupCard.status, 201);
    assert.equal(dupCard.body.status, 'Draft');
    assert.equal(dupCard.body.planned_date, '2026-11-29');

    const delDup = await api(`/api/planner/${dupCard.body.id}`, { method: 'DELETE' });
    assert.equal(delDup.status, 200);

    // Description must still exist
    const descStillExists = await api(`/api/descriptions/${unschedDesc.description_id}`);
    assert.equal(descStillExists.status, 200);
  });

  it('detects duplicate product posts per Page ID across 7/14/30 day windows while isolating different pages', async () => {
    const brandAlpha = pages.find((p) => p.slug === 'brand-alpha');
    const brandBeta = pages.find((p) => p.slug === 'brand-beta');

    // Existing post on Brand Alpha for 'ผ้าบัฟ' is on 2026-11-24.
    // Checking 2026-11-27 (3 days later) on Brand Alpha -> MUST warn
    const dupSamePage = await api('/api/planner/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        target_date: '2026-11-27',
        window_days: 7,
      }),
    });
    assert.equal(dupSamePage.status, 200);
    assert.equal(dupSamePage.body.has_duplicate, true);
    assert.equal(dupSamePage.body.latest_date, '2026-11-24');
    assert.equal(dupSamePage.body.nearest_diff_days, 3);

    // Checking 2026-12-05 (11 days later): false for 7-day window, true for 14-day and 30-day windows
    const check7 = await api('/api/planner/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        target_date: '2026-12-05',
        window_days: 7,
      }),
    });
    assert.equal(check7.body.has_duplicate, false);

    const check14 = await api('/api/planner/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        target_date: '2026-12-05',
        window_days: 14,
      }),
    });
    assert.equal(check14.body.has_duplicate, true);

    const check30 = await api('/api/planner/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        target_date: '2026-12-20',
        window_days: 30,
      }),
    });
    assert.equal(check30.body.has_duplicate, true);

    // Checking same product 'ผ้าบัฟ' on Brand Beta (different Page ID) -> MUST NOT warn
    const checkOtherPage = await api('/api/planner/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandBeta.id,
        product_name: 'ผ้าบัฟ',
        target_date: '2026-11-27',
        window_days: 30,
      }),
    });
    assert.equal(checkOtherPage.status, 200);
    assert.equal(checkOtherPage.body.has_duplicate, false);

    // User confirms saving duplicate post on 2026-11-27 -> must succeed (non-blocking)
    const confirmDupSave = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'โปรย้ำ! ผ้าบัฟสกรีนลายทีม',
        description_text: 'โพสต์ซ้ำเพื่อย้ำโปรโมชันสำหรับลูกค้าองค์กร',
        planned_date: '2026-11-27',
        planned_time: '14:00',
        status: 'Scheduled',
      }),
    });
    assert.equal(confirmDupSave.status, 201);
    assert.equal(confirmDupSave.body.duplicate_warning.is_duplicate, true);
    assert.equal(confirmDupSave.body.duplicate_warning.latest_date, '2026-11-24');

    // Also post on Brand Gamma & Brand Beta for page filter and move tests
    const onsitePost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandBeta.id,
        product_name: 'ผ้าบัฟ',
        header: 'ออกบูธแจกผ้าบัฟสกรีนสดหน้างาน',
        description_text: 'Brand Beta บริการสกรีนสดในงานอีเวนต์',
        planned_date: '2026-11-27',
        status: 'Planned',
      }),
    });
    assert.equal(onsitePost.status, 201);
    assert.equal(onsitePost.body.duplicate_warning.is_duplicate, false);

    // Move onsite post to 2026-11-28
    const moved = await api(`/api/planner/${onsitePost.body.id}/move`, {
      method: 'PATCH',
      body: JSON.stringify({ planned_date: '2026-11-28' }),
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.planned_date, '2026-11-28');
  });

  it('filters by page_id, computes monthly stats accurately, persists settings, and survives DB reload & backup/restore', async () => {
    const brandAlpha = pages.find((p) => p.slug === 'brand-alpha');
    const brandBeta = pages.find((p) => p.slug === 'brand-beta');

    // Save duplicate window setting = 30
    const updSettings = await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ planner_duplicate_window_days: 30 }),
    });
    assert.equal(updSettings.status, 200);
    assert.equal(updSettings.body.planner_duplicate_window_days, 30);

    // Page filter: Brand Alpha only
    const tpOnly = await api(`/api/planner?month=2026-11&page_id=${brandAlpha.id}`);
    assert.equal(tpOnly.status, 200);
    assert.ok(tpOnly.body.posts.length >= 2);
    assert.ok(tpOnly.body.posts.every((p) => p.page_id === brandAlpha.id));
    assert.equal(tpOnly.body.stats.published, 1);
    assert.equal(tpOnly.body.stats.scheduled, 1);
    assert.equal(tpOnly.body.stats.duplicate_products_count, 1);

    // Page filter: Brand Beta only
    const toOnly = await api(`/api/planner?month=2026-11&page_id=${brandBeta.id}`);
    assert.equal(toOnly.status, 200);
    assert.equal(toOnly.body.posts.length, 1);
    assert.equal(toOnly.body.posts[0].planned_date, '2026-11-28');
    assert.equal(toOnly.body.stats.planned, 1);

    // Backup & Restore includes planner_posts
    const backupRes = await api('/api/export/backup');
    assert.equal(backupRes.status, 200);
    const backupObj = typeof backupRes.body === 'string' ? JSON.parse(backupRes.body) : backupRes.body;
    assert.ok(Array.isArray(backupObj.planner_posts));
    assert.ok(backupObj.planner_posts.length >= 3);

    const restoreRes = await api('/api/export/restore', {
      method: 'POST',
      body: JSON.stringify({ data: backupObj, mode: 'replace' }),
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.restored.planner_posts, backupObj.planner_posts.length);

    // Reopen database cleanly to verify persistence across restarts
    await new Promise((resolve) => server.close(resolve));
    db.close();

    const reopened = createApp({ dbPath, exportDir, nowFn: () => fakeNow });
    db = reopened.db;
    await new Promise((resolve) => {
      server = reopened.app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const afterRestart = await api('/api/planner?month=2026-11');
    assert.equal(afterRestart.status, 200);
    assert.ok(afterRestart.body.posts.length >= 3);
  });

  it('auto-publishes ONLY Ready posts when reaching planned_time or crossing 00:00 next day for date-only posts', async () => {
    const { body: freshPages } = await api('/api/pages');
    const brandGamma = freshPages.find((p) => p.slug === 'brand-gamma');

    // Start clock at 2026-12-10 14:29
    fakeNow = new Date(2026, 11, 10, 14, 29, 0);

    // 1. Timed Ready (Scheduled) post at 2026-12-10 14:30
    const timedPost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandGamma.id,
        product_name: 'เครื่องพิมพ์ DTF A3',
        header: 'โพสต์ระบุเวลา 14:30',
        description_text: 'เนื้อหาเครื่องพิมพ์ DTF A3 พร้อมส่ง',
        planned_date: '2026-12-10',
        planned_time: '14:30',
        status: 'Scheduled',
      }),
    });
    assert.equal(timedPost.status, 201);
    assert.equal(timedPost.body.status, 'Scheduled');

    // 2. Date-only Ready (Planned, no time) post on 2026-12-10
    const dateOnlyPost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandGamma.id,
        product_name: 'หมึกพิมพ์ DTF',
        header: 'โพสต์ระบุแค่วันไม่ตั้งเวลา',
        description_text: 'เนื้อหาหมึกพิมพ์ DTF สีสด',
        planned_date: '2026-12-10',
        planned_time: '',
        status: 'Planned',
      }),
    });
    assert.equal(dateOnlyPost.status, 201);
    assert.equal(dateOnlyPost.body.status, 'Planned');

    // 3. Draft post with past date/time -> MUST NEVER auto-publish
    const draftPost = await api('/api/planner', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandGamma.id,
        product_name: 'หัวพิมพ์สำรอง',
        header: 'ฉบับร่างที่เลยเวลาแล้ว',
        description_text: 'เนื้อหาฉบับร่างยังไม่พร้อมโพสต์',
        planned_date: '2026-12-01',
        planned_time: '09:00',
        status: 'Draft',
      }),
    });
    assert.equal(draftPost.status, 201);
    assert.equal(draftPost.body.status, 'Draft');

    // 4. Unscheduled Ready description (no planned_date) -> MUST NEVER auto-publish
    const unschedReady = await api('/api/descriptions', {
      method: 'POST',
      body: JSON.stringify({
        title: 'ฟิล์ม DTF ไม่ลงวัน',
        product_name: 'ฟิล์ม DTF',
        page_id: brandGamma.id,
        header: 'ฟิล์มลอกร้อนคุณภาพสูง',
        content: 'เนื้อหาฟิล์ม DTF สำหรับเครื่องพิมพ์ Brand Gamma',
        status: 'Ready',
      }),
    });
    assert.equal(unschedReady.status, 201);

    // At 14:29 (1 minute before 14:30): none of them should be Published yet
    const at1429 = await api(`/api/planner?month=2026-12&page_id=${brandGamma.id}`);
    assert.equal(at1429.body.posts.find((p) => p.id === timedPost.body.id).status, 'Scheduled');
    assert.equal(at1429.body.posts.find((p) => p.id === dateOnlyPost.body.id).status, 'Planned');
    assert.equal(at1429.body.posts.find((p) => p.id === draftPost.body.id).status, 'Draft');

    // Advance to 2026-12-10 14:30 -> timedPost MUST auto-publish; dateOnlyPost & draftPost stay unchanged
    fakeNow = new Date(2026, 11, 10, 14, 30, 0);
    const at1430 = await api(`/api/planner?month=2026-12&page_id=${brandGamma.id}`);
    const timedAfter = at1430.body.posts.find((p) => p.id === timedPost.body.id);
    assert.equal(timedAfter.status, 'Published');
    assert.equal(timedAfter.published_at, '2026-12-10');
    assert.equal(at1430.body.posts.find((p) => p.id === dateOnlyPost.body.id).status, 'Planned');
    assert.equal(at1430.body.posts.find((p) => p.id === draftPost.body.id).status, 'Draft');

    // Linked description for timedPost must also be Published in Library
    const timedDesc = await api(`/api/descriptions/${timedPost.body.description_id}`);
    assert.equal(timedDesc.body.status, 'Published');

    // Advance to 2026-12-10 23:59 -> dateOnlyPost MUST STILL be Planned (not yet crossed 00:00 next day)
    fakeNow = new Date(2026, 11, 10, 23, 59, 0);
    const at2359 = await api(`/api/planner/${dateOnlyPost.body.id}`);
    assert.equal(at2359.body.status, 'Planned');

    // Advance to 2026-12-11 00:00 -> dateOnlyPost MUST now auto-publish! Draft & unscheduled Ready MUST remain unchanged!
    fakeNow = new Date(2026, 11, 11, 0, 0, 0);
    const atMidnight = await api(`/api/planner?month=2026-12&page_id=${brandGamma.id}`);
    const dateOnlyAfter = atMidnight.body.posts.find((p) => p.id === dateOnlyPost.body.id);
    assert.equal(dateOnlyAfter.status, 'Published');
    assert.equal(dateOnlyAfter.published_at, '2026-12-10');
    assert.equal(atMidnight.body.posts.find((p) => p.id === draftPost.body.id).status, 'Draft');

    const dateOnlyDesc = await api(`/api/descriptions/${dateOnlyPost.body.description_id}`);
    assert.equal(dateOnlyDesc.body.status, 'Published');

    const draftDesc = await api(`/api/descriptions/${draftPost.body.description_id}`);
    assert.equal(draftDesc.body.status, 'Draft');

    const unschedDescAfter = await api(`/api/descriptions/${unschedReady.body.id}`);
    assert.equal(unschedDescAfter.body.status, 'Ready');
  });

  it('generates detailed summary reports (daily/weekly/monthly/custom) and valid 4-sheet Excel (.xlsx) export', async () => {
    const { body: freshPages } = await api('/api/pages');
    const brandGamma = freshPages.find((p) => p.slug === 'brand-gamma');

    // Daily report for 2026-12-10 on Brand Gamma (published only -> should include timedPost & dateOnlyPost = 2 posts)
    const dailyRes = await api(
      `/api/export/report?period=daily&date=2026-12-10&page_id=${brandGamma.id}&status_scope=published`,
    );
    assert.equal(dailyRes.status, 200);
    assert.equal(dailyRes.body.meta.start_date, '2026-12-10');
    assert.equal(dailyRes.body.meta.end_date, '2026-12-10');
    assert.equal(dailyRes.body.summary.total_posts, 2);
    assert.equal(dailyRes.body.summary.unique_products, 2);
    assert.equal(dailyRes.body.by_product.length, 2);
    assert.equal(dailyRes.body.by_date.length, 1);

    // Weekly report covering 2026-12-10 (Mon 2026-12-07 .. Sun 2026-12-13)
    const weeklyRes = await api(`/api/export/report?period=weekly&date=2026-12-10&page_id=${brandGamma.id}`);
    assert.equal(weeklyRes.status, 200);
    assert.equal(weeklyRes.body.meta.start_date, '2026-12-07');
    assert.equal(weeklyRes.body.meta.end_date, '2026-12-13');
    assert.ok(weeklyRes.body.summary.total_posts >= 2);

    // Custom date range across Nov + Dec 2026 (all pages, all statuses)
    const customRes = await api(
      '/api/export/report?period=custom&start_date=2026-11-01&end_date=2026-12-31&status_scope=all',
    );
    assert.equal(customRes.status, 200);
    assert.ok(customRes.body.summary.total_posts >= 5);
    assert.ok(customRes.body.by_product.some((p) => p.product_name === 'ผ้าบัฟ' && p.total_count >= 2));

    // Download Excel (.xlsx) and verify valid OOXML ZIP structure + 4 sheets + Thai content
    const xlsxRes = await fetch(
      `${baseUrl}/api/export/report/xlsx?period=custom&start_date=2026-11-01&end_date=2026-12-31`,
    );
    assert.equal(xlsxRes.status, 200);
    assert.match(
      xlsxRes.headers.get('content-type') || '',
      /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/,
    );
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    const zip = await JSZip.loadAsync(xlsxBuf);
    assert.ok(zip.files['xl/workbook.xml']);
    assert.ok(zip.files['xl/styles.xml']);
    assert.ok(zip.files['xl/worksheets/sheet1.xml']);
    assert.ok(zip.files['xl/worksheets/sheet2.xml']);
    assert.ok(zip.files['xl/worksheets/sheet3.xml']);
    assert.ok(zip.files['xl/worksheets/sheet4.xml']);

    const workbookXml = await zip.files['xl/workbook.xml'].async('string');
    assert.ok(workbookXml.includes('ภาพรวมสรุป'));
    assert.ok(workbookXml.includes('สรุปตามสินค้า'));
    assert.ok(workbookXml.includes('สรุปรายวัน'));
    assert.ok(workbookXml.includes('รายละเอียดโพสต์ทั้งหมด'));

    const productSheetXml = await zip.files['xl/worksheets/sheet2.xml'].async('string');
    assert.ok(productSheetXml.includes('ผ้าบัฟ'));
    assert.ok(productSheetXml.includes('เครื่องพิมพ์ DTF A3'));
  });
});
