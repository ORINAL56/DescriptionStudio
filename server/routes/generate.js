import express from 'express';
import { getInsertId } from '../db/database.js';
import { generateLocalDemo, generateWithAI, isLocalEndpointUrl } from '../services/aiService.js';
import {
  assembleFullDescription,
  buildForbiddenBrandTerms,
  computeSimilarityAgainstHistory,
  inspectContactPlaceholders,
  normalizeProductName,
  validateStructure,
} from '../services/guardrails.js';
import { buildGenerationPrompts } from '../services/promptBuilder.js';
import { fetchWebpageDetails } from '../services/webFetchService.js';

function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function createGenerateRouter(db, options = {}) {
  const router = express.Router();
  const allowLocalhostFetch = Boolean(options.allowLocalhostFetch);

  router.post('/fetch-url', async (req, res) => {
    try {
      const { url } = req.body || {};
      const extracted = await fetchWebpageDetails(url, { allowLocalhost: allowLocalhostFetch });
      res.json(extracted);
    } catch (err) {
      res.status(400).json({ error: err.message || 'ดึงข้อมูลจากเว็บไซต์ไม่สำเร็จ' });
    }
  });

  router.post('/', async (req, res) => {
    try {
      const {
        page_id,
        product_name,
        header,
        product_details = '',
        angle = '',
        category = '',
        cta_profile_id = null,
        exclude_drafts = [],
        exclude_angles = [],
        save_product_details = false,
        ai_provider: requestedProvider = '',
        ai_model: requestedModel = '',
      } = req.body || {};

      if (!page_id) {
        return res.status(400).json({ error: 'กรุณาเลือกเพจที่ต้องการโพสต์' });
      }
      if (!product_name || !String(product_name).trim()) {
        return res.status(400).json({ error: 'กรุณาระบุชื่อสินค้า / บริการ' });
      }
      if (!header || !String(header).trim()) {
        return res.status(400).json({ error: 'กรุณาระบุ Header (หัวข้อเปิดโพสต์)' });
      }

      const pageId = Number(page_id);
      const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
      if (!page) {
        return res.status(404).json({ error: 'ไม่พบเพจที่เลือก' });
      }

      let ctaProfile = null;
      if (cta_profile_id) {
        ctaProfile = db.prepare('SELECT * FROM cta_profiles WHERE id = ?').get(Number(cta_profile_id));
        if (!ctaProfile) {
          return res.status(404).json({ error: 'ไม่พบ CTA Profile ที่เลือก' });
        }
        if (ctaProfile.page_id !== pageId) {
          return res.status(400).json({
            error: `ไม่อนุญาตให้ใช้ CTA Profile "${ctaProfile.name}" ร่วมกับเพจ "${page.name}" เพื่อป้องกันข้อมูลติดต่อข้ามแบรนด์`,
          });
        }
      } else {
        ctaProfile = db
          .prepare('SELECT * FROM cta_profiles WHERE page_id = ? ORDER BY is_default DESC, id ASC LIMIT 1')
          .get(pageId);
      }

      const cleanProductName = String(product_name).trim();
      const normName = normalizeProductName(cleanProductName);
      let existingProduct = db.prepare('SELECT * FROM products WHERE normalized_name = ?').get(normName);

      if (save_product_details && String(product_details || '').trim()) {
        const now = new Date().toISOString();
        if (existingProduct) {
          db.prepare("UPDATE products SET base_details = ?, category = COALESCE(NULLIF(?, ''), category), updated_at = ? WHERE id = ?")
            .run(product_details, category, now, existingProduct.id);
        } else {
          const ins = db
            .prepare('INSERT INTO products (normalized_name, name, default_page_id, category, base_details, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(normName, cleanProductName, pageId, category, product_details, now, now);
          existingProduct = db.prepare('SELECT * FROM products WHERE id = ?').get(getInsertId(ins));
        }
      }

      const history = existingProduct
        ? db
            .prepare(`
              SELECT h.*, p.name AS page_name
              FROM content_history h
              JOIN pages p ON p.id = h.page_id
              WHERE h.product_id = ?
              ORDER BY h.created_at DESC
              LIMIT 20
            `)
            .all(existingProduct.id)
        : [];

      const forbiddenTerms = buildForbiddenBrandTerms(db, pageId);

      // Determine AI provider & credentials (supports per-request override from Generator page)
      const cleanRequestedProvider = String(requestedProvider || '').trim();
      if (cleanRequestedProvider && !['demo', 'gemini', 'deepseek', 'custom'].includes(cleanRequestedProvider)) {
        return res.status(400).json({ error: 'ผู้ให้บริการ AI ที่เลือกไม่ถูกต้อง' });
      }
      const cleanRequestedModel = String(requestedModel || '').trim();

      const savedProvider = getSetting(db, 'ai_provider', 'demo');
      const normalizedSavedProvider = ['demo', 'gemini', 'deepseek', 'custom'].includes(savedProvider)
        ? savedProvider
        : 'demo';
      const configuredProvider = cleanRequestedProvider || normalizedSavedProvider;
      const geminiKey = getSetting(db, 'gemini_api_key', '') || process.env.GEMINI_API_KEY || '';
      const deepseekKey = getSetting(db, 'deepseek_api_key', '') || process.env.DEEPSEEK_API_KEY || '';
      const customKey = getSetting(db, 'custom_api_key', '') || process.env.CUSTOM_API_KEY || '';
      const customBaseUrl = getSetting(db, 'custom_base_url', '') || process.env.CUSTOM_BASE_URL || '';
      const geminiModel = getSetting(db, 'gemini_model', 'gemini-3.5-flash-lite');
      const deepseekModel = getSetting(db, 'deepseek_model', 'deepseek-chat');
      const customModel = getSetting(db, 'custom_model', '');

      let activeProvider = configuredProvider;
      let activeModel =
        configuredProvider === 'gemini'
          ? cleanRequestedModel || geminiModel
          : configuredProvider === 'deepseek'
          ? cleanRequestedModel || deepseekModel
          : configuredProvider === 'custom'
          ? cleanRequestedModel || customModel
          : 'local-demo-v1';
      let usedFallback = false;
      let fallbackReason = '';

      if (configuredProvider === 'gemini' && !geminiKey) {
        activeProvider = 'demo';
        activeModel = 'local-demo-v1';
        usedFallback = true;
        fallbackReason = 'ยังไม่ได้ตั้งค่า Gemini API Key ระบบจึงสร้างเนื้อหาด้วยโหมด Demo ชั่วคราว';
      } else if (configuredProvider === 'deepseek' && !deepseekKey) {
        activeProvider = 'demo';
        activeModel = 'local-demo-v1';
        usedFallback = true;
        fallbackReason = 'ยังไม่ได้ตั้งค่า DeepSeek API Key ระบบจึงสร้างเนื้อหาด้วยโหมด Demo ชั่วคราว';
      } else if (
        configuredProvider === 'custom' &&
        (!customBaseUrl || !activeModel || (!customKey && !isLocalEndpointUrl(customBaseUrl)))
      ) {
        activeProvider = 'demo';
        activeModel = 'local-demo-v1';
        usedFallback = true;
        fallbackReason = 'ยังตั้งค่า Custom API (Base URL / Model / API Key) ไม่ครบ ระบบจึงสร้างเนื้อหาด้วยโหมด Demo ชั่วคราว';
      }

      const draftRecords = Array.isArray(exclude_drafts)
        ? exclude_drafts.map((txt, idx) => ({ id: -1 - idx, header: 'ร่างก่อนหน้า', angle: '', body_only_text: txt }))
        : [];
      const combinedComparisonHistory = [...history, ...draftRecords];

      const runOnce = async (retryFeedback = '') => {
        if (activeProvider === 'demo') {
          return generateLocalDemo({
            page,
            productName: cleanProductName,
            header: String(header).trim(),
            productDetails: product_details,
            angle,
            category,
            history,
            excludeAngles: Array.isArray(exclude_angles) ? exclude_angles : [],
          });
        }

        const { systemPrompt, userPrompt } = buildGenerationPrompts({
          page,
          ctaProfile,
          productName: cleanProductName,
          header: String(header).trim(),
          productDetails: product_details,
          angle,
          category,
          history,
          excludeDrafts: Array.isArray(exclude_drafts) ? exclude_drafts : [],
          excludeAngles: Array.isArray(exclude_angles) ? exclude_angles : [],
          forbiddenTerms,
          retryFeedback,
        });

        const apiKey =
          activeProvider === 'gemini'
            ? geminiKey
            : activeProvider === 'deepseek'
            ? deepseekKey
            : customKey;
        return generateWithAI({
          provider: activeProvider,
          apiKey,
          model: activeModel,
          baseUrl: activeProvider === 'custom' ? customBaseUrl : '',
          systemPrompt,
          userPrompt,
        });
      };

      let aiOutput = await runOnce();
      let assembled = assembleFullDescription({
        sections: aiOutput.sections,
        page,
        ctaProfile,
        topicHashtags: aiOutput.topic_hashtags || [],
        forbiddenTerms,
        productName: cleanProductName,
      });

      let similarity = computeSimilarityAgainstHistory(assembled.bodyOnlyText, combinedComparisonHistory);

      // Automatic anti-duplication retry if live AI is too similar (>35%) or leaked forbidden terms
      if (activeProvider !== 'demo' && (similarity.maxSimilarity > 0.35 || !assembled.brandSafety.safe)) {
        const retryNotes = [];
        if (similarity.maxSimilarity > 0.35 && similarity.mostSimilar) {
          retryNotes.push(
            `เนื้อหายังคล้ายกับโพสต์ "${similarity.mostSimilar.header}" (${Math.round(similarity.maxSimilarity * 100)}%) กรุณาเปลี่ยนมุมการเล่าเรื่องและใช้คำศัพท์ใหม่ทั้งหมด`,
          );
        }
        if (!assembled.brandSafety.safe) {
          retryNotes.push(`พบคำต้องห้ามของแบรนด์อื่น (${assembled.brandSafety.violations.join(', ')}) กรุณาลบออกทั้งหมด`);
        }

        aiOutput = await runOnce(retryNotes.join('\n'));
        assembled = assembleFullDescription({
          sections: aiOutput.sections,
          page,
          ctaProfile,
          topicHashtags: aiOutput.topic_hashtags || [],
          forbiddenTerms,
          productName: cleanProductName,
        });
        similarity = computeSimilarityAgainstHistory(assembled.bodyOnlyText, combinedComparisonHistory);
      }

      const structure = validateStructure({
        sections: assembled.normalizedSections,
        fullText: assembled.fullText,
        bodyOnlyText: assembled.bodyOnlyText,
        hashtags: assembled.hashtags,
        ctaBlock: assembled.ctaBlock,
        productDetails: product_details,
        header,
      });

      res.json({
        content: assembled.fullText,
        body_only_text: assembled.bodyOnlyText,
        sections: assembled.normalizedSections,
        hashtags: assembled.hashtags,
        cta_block: assembled.ctaBlock,
        cta_key: page.cta_key || `${page.folder_name}_CTA`,
        page_name: page.name,
        contact_status: inspectContactPlaceholders(page),
        cta_profile_id: ctaProfile ? ctaProfile.id : null,
        cta_profile_name: ctaProfile ? ctaProfile.name : 'มาตรฐานของเพจ',
        suggested_title: aiOutput.suggested_title || `${cleanProductName} - ${String(header).trim()}`.slice(0, 80),
        alignment: aiOutput.alignment || {
          status: 'aligned',
          message: 'Header สอดคล้องกับสินค้าและเพจที่เลือก',
          suggested_header: '',
        },
        strategy: aiOutput.strategy || {
          header_intent: '',
          chosen_angle: angle || 'มุมมาตรฐาน',
          differentiation_note: '',
        },
        similarity,
        structure,
        brand_safety: assembled.brandSafety,
        history_count: history.length,
        ai_provider: activeProvider,
        ai_model: activeModel,
        used_fallback: usedFallback,
        fallback_reason: fallbackReason,
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'เกิดข้อผิดพลาดในการสร้าง Description' });
    }
  });

  return router;
}
