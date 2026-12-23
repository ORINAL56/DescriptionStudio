import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import JSZip from 'jszip';
import { createApp } from '../index.js';
import { fetchWebpageDetails } from '../services/webFetchService.js';

describe('DescriptionStudio API', () => {
  let tmpDir;
  let server;
  let baseUrl;
  let exportDir;
  let db;
  let brandAlpha;
  let brandBeta;
  let brandGamma;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-desc-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    exportDir = path.join(tmpDir, 'POST_DESCRIPTION');

    const created = createApp({ dbPath, exportDir });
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

  it('seeds clean generic starter page (My Brand) with CTA Keys and folder, zero hardcoded company brands', async () => {
    const { status, body: pages } = await api('/api/pages');
    assert.equal(status, 200);
    assert.equal(pages.length, 1);
    assert.equal(pages[0].slug, 'my-brand');
    assert.equal(pages[0].folder_name, 'MY_BRAND');
    assert.equal(pages[0].cta_key, 'MY_BRAND_CTA');
    assert.ok(fs.existsSync(path.join(exportDir, 'MY_BRAND')));
    assert.equal(pages[0].contact_status.hasPlaceholders, true);

    const ctaRes = await api(`/api/ctas?page_id=${pages[0].id}`);
    assert.equal(ctaRes.status, 200);
    assert.ok(ctaRes.body.length >= 2);
    assert.ok(ctaRes.body.every((c) => c.cta_key === 'MY_BRAND_CTA'));

    // Create 3 distinct test brands to verify multi-brand isolation
    const alphaRes = await api('/api/pages', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Brand Alpha',
        slug: 'brand-alpha',
        folder_name: 'BRAND_ALPHA',
        cta_key: 'BRAND_ALPHA_CTA',
        tagline: 'โรงงานผลิตงานพิมพ์และสินค้าสั่งผลิต',
        brand_tone: 'มืออาชีพ น่าเชื่อถือ',
        brand_description: 'โรงงานผลิตงานพิมพ์และสินค้าสั่งผลิตครบวงจร',
        phone: '[กรอกเบอร์โทร Brand Alpha]',
        line_id: '[กรอก LINE ID Brand Alpha]',
        website: '[กรอกเว็บไซต์ Brand Alpha]',
        facebook_url: '[กรอก Facebook Brand Alpha]',
        footer_text: 'Brand Alpha [แก้ไขข้อมูลติดต่อ]',
        default_hashtags: ['#BrandAlpha', '#งานพิมพ์'],
        accent_color: '#2563EB',
      }),
    });
    assert.equal(alphaRes.status, 201);
    brandAlpha = alphaRes.body;

    const betaRes = await api('/api/pages', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Brand Beta',
        slug: 'brand-beta',
        folder_name: 'BRAND_BETA',
        cta_key: 'BRAND_BETA_CTA',
        tagline: 'บริการบูธสกรีนเสื้อนอกสถานที่ และกิจกรรมอีเวนต์',
        brand_tone: 'สนุก สดใส มีพลัง',
        brand_description: 'บริการบูธสกรีนเสื้อนอกสถานที่และกิจกรรมอีเวนต์องค์กร',
        phone: '[กรอกเบอร์โทร Brand Beta]',
        line_id: '[กรอก LINE ID Brand Beta]',
        website: '[กรอกเว็บไซต์ Brand Beta]',
        facebook_url: '[กรอก Facebook Brand Beta]',
        footer_text: 'Brand Beta [แก้ไขข้อมูลติดต่อ]',
        default_hashtags: ['#BrandBeta', '#อีเวนต์'],
        accent_color: '#F97316',
      }),
    });
    assert.equal(betaRes.status, 201);
    brandBeta = betaRes.body;

    const gammaRes = await api('/api/pages', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Brand Gamma',
        slug: 'brand-gamma',
        folder_name: 'BRAND_GAMMA',
        cta_key: 'BRAND_GAMMA_CTA',
        tagline: 'แบรนด์สินค้าและบริการด้านเครื่องพิมพ์',
        brand_tone: 'เชี่ยวชาญ ทันสมัย',
        brand_description: 'เครื่องพิมพ์เชิงพาณิชย์ หมึกพิมพ์ และบริการหลังการขาย',
        phone: '[กรอกเบอร์โทร Brand Gamma]',
        line_id: '[กรอก LINE ID Brand Gamma]',
        website: '[กรอกเว็บไซต์ Brand Gamma]',
        facebook_url: '[กรอก Facebook Brand Gamma]',
        footer_text: 'Brand Gamma [แก้ไขข้อมูลติดต่อ]',
        default_hashtags: ['#BrandGamma', '#เครื่องพิมพ์'],
        accent_color: '#0D9488',
      }),
    });
    assert.equal(gammaRes.status, 201);
    brandGamma = gammaRes.body;

    for (const pg of [brandAlpha, brandBeta, brandGamma]) {
      const c = await api('/api/ctas', {
        method: 'POST',
        body: JSON.stringify({
          page_id: pg.id,
          name: `CTA มาตรฐาน ${pg.name}`,
          headline: `ติดต่อ ${pg.name}`,
          body_template: 'โทร: {{phone}}\nLINE: {{line_id}}\n{{footer}}',
          is_default: 1,
        }),
      });
      assert.equal(c.status, 201);
    }
  });

  it('rejects pairing Brand Alpha with Brand Beta CTA Profile (strict brand isolation)', async () => {
    const { body: betaCtas } = await api(`/api/ctas?page_id=${brandBeta.id}`);

    const res = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'สติ๊กเกอร์ฉลากสินค้า',
        header: 'ฉลากสวย ช่วยขายดีตั้งแต่แรกเห็น',
        cta_profile_id: betaCtas[0].id,
      }),
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /ข้ามแบรนด์/);
  });

  it('supports per-request ai_provider/ai_model override and rejects invalid provider', async () => {
    const invalidRes = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        ai_provider: 'unknown-provider',
      }),
    });
    assert.equal(invalidRes.status, 400);

    const fallbackRes = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        ai_provider: 'gemini',
        ai_model: 'gemini-3.5-flash-lite',
      }),
    });
    assert.equal(fallbackRes.status, 200);
    assert.equal(fallbackRes.body.ai_provider, 'demo');
    assert.equal(fallbackRes.body.used_fallback, true);

    const deepseekFallbackRes = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        ai_provider: 'deepseek',
        ai_model: 'deepseek-chat',
      }),
    });
    assert.equal(deepseekFallbackRes.status, 200);
    assert.equal(deepseekFallbackRes.body.ai_provider, 'demo');
    assert.equal(deepseekFallbackRes.body.used_fallback, true);
    assert.match(deepseekFallbackRes.body.fallback_reason, /DeepSeek/);

    const openaiRejected = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        ai_provider: 'openai',
      }),
    });
    assert.equal(openaiRejected.status, 400);

    const demoRes = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        ai_provider: 'demo',
      }),
    });
    assert.equal(demoRes.status, 200);
    assert.equal(demoRes.body.ai_provider, 'demo');
    assert.equal(demoRes.body.used_fallback, false);

    // Custom API unconfigured -> falls back safely to demo
    const customUnconfigured = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'ผ้าบัฟ',
        header: 'รับผลิตผ้าบัฟ สกรีนลายเต็มผืน',
        ai_provider: 'custom',
      }),
    });
    assert.equal(customUnconfigured.status, 200);
    assert.equal(customUnconfigured.body.ai_provider, 'demo');
    assert.equal(customUnconfigured.body.used_fallback, true);
    assert.match(customUnconfigured.body.fallback_reason, /Custom API/);
  });

  it('supports Custom OpenAI-Compatible API settings, live test-ai, and live generation', async () => {
    let lastRequestedModel = '';
    const mockServer = http.createServer((req, res) => {
      let bodyStr = '';
      req.on('data', (chunk) => { bodyStr += chunk; });
      req.on('end', () => {
        const parsed = JSON.parse(bodyStr || '{}');
        lastRequestedModel = parsed.model || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (parsed.messages?.length === 1 && parsed.messages[0].content === 'Reply with OK only.') {
          res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
          return;
        }
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    alignment: { status: 'aligned', message: 'Header ตรงกับสินค้า', suggested_header: '' },
                    strategy: {
                      header_intent: 'เน้นงานพิมพ์คุณภาพ',
                      chosen_angle: 'Custom Mock Angle',
                      differentiation_note: 'สร้างจาก Custom API',
                    },
                    sections: {
                      header_line: '✨ รับผลิตผ้าบัฟ สกรีนลายคมชัด',
                      intro: 'ผ้าบัฟสกรีนลายเต็มผืนจาก Brand Alpha ออกแบบมาเพื่อให้แบรนด์ของคุณโดดเด่นและใช้งานได้จริงในทุกกิจกรรมกลางแจ้งและงานอีเวนต์',
                      highlights_heading: '✨ จุดเด่นที่ลูกค้าเลือกใช้',
                      highlights: [
                        '✅ สกรีนลายเต็มผืนสีสดคมชัด',
                        '✅ เนื้อผ้านุ่มใส่สบาย ระบายอากาศได้ดี',
                        '✅ ออกแบบได้ตามอัตลักษณ์ของแบรนด์',
                        '✅ ทีมโรงงานดูแลทุกขั้นตอนการผลิต',
                      ],
                      use_cases_heading: '🎯 เหมาะสำหรับใครบ้าง',
                      use_cases: [
                        '🔹 กิจกรรมวิ่งและงานกีฬาองค์กร',
                        '🔹 ของพรีเมียมแจกลูกค้าและคู่ค้า',
                        '🔹 ทีมงานออกทริปหรือกิจกรรมกลางแจ้ง',
                      ],
                      sales_message: 'พร้อมยกระดับภาพลักษณ์แบรนด์ของคุณด้วยผ้าบัฟสั่งผลิตคุณภาพระดับโรงงาน ทักมาปรึกษาทีมงานได้เลยวันนี้',
                      cta_lead_in: '📩 สนใจสั่งผลิตหรือสอบถามรายละเอียดเพิ่มเติม ทักหาทีมงานได้เลย',
                    },
                    topic_hashtags: ['#ผ้าบัฟ', '#ผ้าบัฟสกรีนลาย', '#รับผลิตผ้าบัฟ', '#ของพรีเมียม', '#งานวิ่ง', '#สกรีนเต็มผืน', '#สินค้าองค์กร', '#สั่งผลิต'],
                    suggested_title: 'ผ้าบัฟ - สกรีนลายคมชัด',
                  }),
                },
              },
            ],
          }),
        );
      });
    });

    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;
    const mockBaseUrl = `http://127.0.0.1:${mockPort}/v1`;

    try {
      const saveSettings = await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          custom_label: 'MockProvider',
          custom_base_url: mockBaseUrl,
          custom_model: 'mock-model-v1',
          custom_api_key: 'sk-mock-secret-key-9999',
        }),
      });
      assert.equal(saveSettings.status, 200);
      assert.equal(saveSettings.body.custom_label, 'MockProvider');
      assert.equal(saveSettings.body.custom_base_url, mockBaseUrl);
      assert.equal(saveSettings.body.custom_model, 'mock-model-v1');
      assert.equal(saveSettings.body.has_custom_key, true);
      assert.match(saveSettings.body.custom_key_masked, /^sk-m••••9999$/);

      const testRes = await api('/api/settings/test-ai', {
        method: 'POST',
        body: JSON.stringify({ provider: 'custom' }),
      });
      assert.equal(testRes.status, 200);
      assert.equal(testRes.body.ok, true);

      const genRes = await api('/api/generate', {
        method: 'POST',
        body: JSON.stringify({
          page_id: brandAlpha.id,
          product_name: 'ผ้าบัฟCustomTest',
          header: 'รับผลิตผ้าบัฟ สกรีนลายคมชัด',
          ai_provider: 'custom',
          ai_model: 'mock-model-override',
        }),
      });
      assert.equal(genRes.status, 200);
      assert.equal(genRes.body.ai_provider, 'custom');
      assert.equal(genRes.body.ai_model, 'mock-model-override');
      assert.equal(genRes.body.used_fallback, false);
      assert.equal(lastRequestedModel, 'mock-model-override');
      assert.equal(genRes.body.structure.allPassed, true);

      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ clear_custom_key: true, custom_base_url: '', custom_model: '', custom_label: '' }),
      });
    } finally {
      await new Promise((resolve) => mockServer.close(resolve));
    }
  });

  it('generates 7-section rich Thai description, placeholder warning, and zero cross-brand leakage', async () => {
    const res = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'สติ๊กเกอร์ฉลากสินค้ากันน้ำ',
        header: 'ยกระดับแพ็กเกจจิ้งให้ดูพรีเมียมขึ้นทันที',
        product_details: 'เนื้อ PP กันน้ำ, สีคมชัด, ไดคัทตามทรง',
        category: 'สติ๊กเกอร์',
      }),
    });

    assert.equal(res.status, 200);
    const data = res.body;
    assert.equal(data.cta_key, 'BRAND_ALPHA_CTA');
    assert.equal(data.contact_status.hasPlaceholders, true);
    assert.ok(data.sections.header_line);
    assert.ok(data.sections.intro.length >= 60);
    assert.ok(data.sections.highlights.length >= 4 && data.sections.highlights.length <= 6);
    assert.ok(data.sections.use_cases.length >= 3 && data.sections.use_cases.length <= 5);
    assert.ok(data.sections.sales_message.length >= 40);
    assert.ok(data.cta_block.includes('Brand Alpha'));
    assert.ok(data.hashtags.length >= 10 && data.hashtags.length <= 15);
    assert.equal(data.brand_safety.safe, true);
    assert.equal(data.content.includes('Brand Beta'), false);
    assert.equal(data.content.includes('Brand Gamma'), false);
    assert.equal(data.structure.allPassed, true);

    const regenSameSession = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'สติ๊กเกอร์ฉลากสินค้ากันน้ำ',
        header: 'ยกระดับแพ็กเกจจิ้งให้ดูพรีเมียมขึ้นทันที',
        product_details: 'เนื้อ PP กันน้ำ, สีคมชัด, ไดคัทตามทรง',
        category: 'สติ๊กเกอร์',
        save_product_details: true,
        exclude_angles: [data.strategy.chosen_angle],
        exclude_drafts: [data.body_only_text],
      }),
    });
    assert.equal(regenSameSession.status, 200);
    assert.notEqual(regenSameSession.body.strategy.chosen_angle, data.strategy.chosen_angle);

    // Updating real contact info clears placeholder warning
    const updPage = await api(`/api/pages/${brandAlpha.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        phone: '02-999-8888',
        line_id: '@brandalpha_official',
        website: 'https://brandalpha.co.th',
        facebook_url: 'https://facebook.com/brandalpha',
        footer_text: 'Brand Alpha — โรงงานผลิตงานพิมพ์และสินค้าสั่งผลิต',
      }),
    });
    assert.equal(updPage.status, 200);
    assert.equal(updPage.body.contact_status.hasPlaceholders, false);

    const genAfterReal = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandAlpha.id,
        product_name: 'สติ๊กเกอร์ฉลากสินค้ากันน้ำ',
        header: 'สั่งผลิตฉลากคุณภาพตรงจากโรงงาน',
      }),
    });
    assert.equal(genAfterReal.status, 200);
    assert.equal(genAfterReal.body.contact_status.hasPlaceholders, false);
    assert.ok(genAfterReal.body.cta_block.includes('02-999-8888'));
  });

  it('detects Header-vs-Product/Page mismatch based on brand scope', async () => {
    const res = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandGamma.id,
        product_name: 'เครื่องพิมพ์ DTF เชิงพาณิชย์',
        header: 'ออกบูธสกรีนเสื้อนอกสถานที่สร้างสีสันในงานอีเวนต์',
      }),
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.alignment.status, 'mismatch_warning');
    assert.ok(res.body.alignment.suggested_header.length > 5);
  });

  it('prevents duplicate angles across repeated posts for Brand Beta product', async () => {
    const productName = 'บูธสกรีนเสื้อนอกสถานที่';
    const savedAngles = [];

    for (let i = 1; i <= 3; i += 1) {
      const gen = await api('/api/generate', {
        method: 'POST',
        body: JSON.stringify({
          page_id: brandBeta.id,
          product_name: productName,
          header: `กิจกรรมสกรีนเสื้อหน้างานอีเวนต์ รูปแบบที่ ${i}`,
          product_details: 'ทีมงานดูแลหน้างานครบชุด, สกรีนเร็วทันใจผู้ร่วมงาน',
        }),
      });
      assert.equal(gen.status, 200);
      assert.equal(gen.body.cta_key, 'BRAND_BETA_CTA');
      assert.equal(gen.body.content.includes('Brand Alpha'), false);
      assert.ok(gen.body.similarity.uniquenessScore >= 60);
      assert.equal(savedAngles.includes(gen.body.strategy.chosen_angle), false);
      savedAngles.push(gen.body.strategy.chosen_angle);

      const save = await api('/api/descriptions', {
        method: 'POST',
        body: JSON.stringify({
          title: `บูธสกรีนเสื้อ_${i}`,
          product_name: productName,
          page_id: brandBeta.id,
          cta_profile_id: gen.body.cta_profile_id,
          header: `กิจกรรมสกรีนเสื้อหน้างานอีเวนต์ รูปแบบที่ ${i}`,
          angle: gen.body.strategy.chosen_angle,
          content: gen.body.content,
          body_only_text: gen.body.body_only_text,
          sections: gen.body.sections,
          hashtags: gen.body.hashtags,
          uniqueness_score: gen.body.similarity.uniquenessScore,
          status: i === 1 ? 'Ready' : 'Draft',
        }),
      });
      assert.equal(save.status, 201);
      assert.equal(save.body.cta_key, 'BRAND_BETA_CTA');
      assert.equal(save.body.has_placeholder_warning, true);
    }

    const regen = await api('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        page_id: brandBeta.id,
        product_name: productName,
        header: 'เปลี่ยนงานอีเวนต์องค์กรให้สนุกและน่าจดจำยิ่งขึ้น',
        exclude_angles: savedAngles,
      }),
    });
    assert.equal(regen.status, 200);
    assert.equal(savedAngles.includes(regen.body.strategy.chosen_angle), false);
  });

  it('supports Library CRUD, clean TXT export without metadata, ZIP export, and JSON Backup/Restore', async () => {
    const { body: list } = await api('/api/descriptions');
    assert.ok(list.length >= 3);
    const sample = list[0];

    const txtPath = path.join(exportDir, sample.page_folder, sample.txt_filename);
    assert.ok(fs.existsSync(txtPath));
    const diskText = fs.readFileSync(txtPath, 'utf8');
    assert.equal(diskText.trim(), sample.content.trim());
    assert.equal(diskText.includes('"sections_json"'), false);

    const txtRes = await api(`/api/descriptions/${sample.id}/txt`);
    assert.equal(txtRes.status, 200);
    assert.equal(txtRes.body.trim(), sample.content.trim());

    const dupRes = await api(`/api/descriptions/${sample.id}/duplicate`, { method: 'POST' });
    assert.equal(dupRes.status, 201);
    assert.equal(dupRes.body.status, 'Draft');

    const updRes = await api(`/api/descriptions/${dupRes.body.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'Published' }),
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.body.status, 'Published');

    const zipRaw = await fetch(`${baseUrl}/api/export/zip?page_id=${sample.page_id}`);
    assert.equal(zipRaw.status, 200);
    const zipBuf = Buffer.from(await zipRaw.arrayBuffer());
    const zip = await JSZip.loadAsync(zipBuf);
    const entries = Object.keys(zip.files).filter((k) => k.endsWith('.txt'));
    assert.ok(entries.length >= 1);
    assert.ok(entries.every((e) => e.startsWith(`POST_DESCRIPTION/${sample.page_folder}/`)));

    const backupRes = await api('/api/export/backup');
    assert.equal(backupRes.status, 200);
    const backupObj = typeof backupRes.body === 'string' ? JSON.parse(backupRes.body) : backupRes.body;
    assert.ok(Array.isArray(backupObj.descriptions));

    const delRes = await api(`/api/descriptions/${dupRes.body.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    const restoreRes = await api('/api/export/restore', {
      method: 'POST',
      body: JSON.stringify({ data: backupObj, mode: 'replace' }),
    });
    assert.equal(restoreRes.status, 200);

    const { body: restoredList } = await api('/api/descriptions');
    assert.equal(restoredList.length, backupObj.descriptions.length);
  });

  it('fetches and extracts clean Thai product details from webpage URL while blocking private/local URLs by default', async () => {
    const blockedLocal = await api('/api/generate/fetch-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'http://127.0.0.1:9999/secret' }),
    });
    assert.equal(blockedLocal.status, 400);
    assert.match(blockedLocal.body.error, /localhost|Private IP/);

    const badProtocol = await api('/api/generate/fetch-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'file:///etc/passwd' }),
    });
    assert.equal(badProtocol.status, 400);

    const htmlPage = `<!doctype html><html lang="th"><head>
      <title>ผ้าบัฟสกรีนลายเต็มผืน | Brand Alpha</title>
      <meta name="description" content="รับผลิตผ้าบัฟเนื้อไมโครไฟเบอร์ สกรีนระบบ Sublimation สีสดไม่ซีด" />
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"ผ้าบัฟไมโครไฟเบอร์สกรีนเต็มผืน","offers":{"@type":"Offer","price":"59","priceCurrency":"THB"}}
      </script>
      <style>.hide{display:none}</style>
    </head><body>
      <nav>หน้าแรก สินค้า ติดต่อเรา</nav>
      <main>
        <h1>ผ้าบัฟไมโครไฟเบอร์สกรีนเต็มผืน</h1>
        <p>เนื้อผ้านุ่ม ยืดหยุ่น 4 ทิศทาง ระบายอากาศได้ดีมาก เหมาะสำหรับงานวิ่งและกิจกรรมกลางแจ้ง</p>
        <ul>
          <li>ขนาดมาตรฐาน 25 x 50 ซม. ไร้ตะเข็บข้าง</li>
          <li>ไม่จำกัดสี ไม่จำกัดลาย พิมพ์คมชัดระดับ Photo HD</li>
          <li>ขั้นต่ำการผลิต 50 ผืน พร้อมบริการช่วยวางแบบ</li>
        </ul>
      </main>
      <footer>Copyright 2026</footer>
      <script>console.log('should be stripped');</script>
    </body></html>`;

    const mockWeb = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(htmlPage);
    });
    await new Promise((resolve) => mockWeb.listen(0, '127.0.0.1', resolve));
    const webPort = mockWeb.address().port;

    try {
      const result = await fetchWebpageDetails(`http://127.0.0.1:${webPort}/product/buff`, {
        allowLocalhost: true,
      });
      assert.equal(result.suggested_product_name, 'ผ้าบัฟไมโครไฟเบอร์สกรีนเต็มผืน');
      assert.ok(result.extracted_details.includes('59 THB'));
      assert.ok(result.extracted_details.includes('25 x 50 ซม.'));
      assert.ok(result.extracted_details.includes('Photo HD'));
      assert.equal(result.extracted_details.includes('should be stripped'), false);
      assert.equal(result.extracted_details.includes('Copyright 2026'), false);
      assert.ok(result.char_count > 50 && result.char_count <= 2300);
    } finally {
      await new Promise((resolve) => mockWeb.close(resolve));
    }
  });
});
