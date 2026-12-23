import express from 'express';
import { testAiConnection } from '../services/aiService.js';
import { normalizeGitHubRepo } from '../services/updateService.js';
import { APP_VERSION, DEFAULT_UPDATE_REPO } from '../version.js';

function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(db, key, value) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value), now);
}

function maskSecret(key) {
  if (!key || key.length < 8) return key ? '••••••••' : '';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

function buildPublicSettings(db) {
  const geminiKey = getSetting(db, 'gemini_api_key', '') || process.env.GEMINI_API_KEY || '';
  const deepseekKey = getSetting(db, 'deepseek_api_key', '') || process.env.DEEPSEEK_API_KEY || '';
  const customKey = getSetting(db, 'custom_api_key', '') || process.env.CUSTOM_API_KEY || '';
  const customBaseUrl = getSetting(db, 'custom_base_url', '') || process.env.CUSTOM_BASE_URL || '';
  const fbAppId = getSetting(db, 'fb_app_id', '');
  const fbAppSecret = getSetting(db, 'fb_app_secret', '');
  const updateRepo = getSetting(db, 'update_repo', '') || DEFAULT_UPDATE_REPO || '';
  const updateGithubToken = getSetting(db, 'update_github_token', '') || process.env.UPDATE_GITHUB_TOKEN || '';
  const rawProvider = getSetting(db, 'ai_provider', 'demo');
  const aiProvider = ['demo', 'gemini', 'deepseek', 'custom'].includes(rawProvider) ? rawProvider : 'demo';

  return {
    app_version: APP_VERSION,
    ai_provider: aiProvider,
    gemini_model: getSetting(db, 'gemini_model', 'gemini-3.5-flash-lite'),
    deepseek_model: getSetting(db, 'deepseek_model', 'deepseek-chat'),
    custom_label: getSetting(db, 'custom_label', ''),
    custom_base_url: customBaseUrl,
    custom_model: getSetting(db, 'custom_model', ''),
    auto_sync_txt: getSetting(db, 'auto_sync_txt', 'true') !== 'false',
    planner_duplicate_window_days: Number(getSetting(db, 'planner_duplicate_window_days', '14')) || 14,
    ui_theme: getSetting(db, 'ui_theme', 'light') === 'dark' ? 'dark' : 'light',
    has_gemini_key: Boolean(geminiKey),
    gemini_key_masked: maskSecret(geminiKey),
    has_deepseek_key: Boolean(deepseekKey),
    deepseek_key_masked: maskSecret(deepseekKey),
    has_custom_key: Boolean(customKey),
    custom_key_masked: maskSecret(customKey),
    fb_app_id: fbAppId,
    has_fb_app_secret: Boolean(fbAppSecret),
    fb_app_secret_masked: maskSecret(fbAppSecret),
    update_repo: updateRepo,
    has_update_github_token: Boolean(updateGithubToken),
    update_github_token_masked: maskSecret(updateGithubToken),
    auto_check_updates: getSetting(db, 'auto_check_updates', 'true') !== 'false',
    auto_download_updates: getSetting(db, 'auto_download_updates', 'true') !== 'false',
  };
}

export function createSettingsRouter(db) {
  const router = express.Router();

  router.get('/', (_req, res) => {
    res.json(buildPublicSettings(db));
  });

  router.put('/', (req, res) => {
    const body = req.body || {};

    if (body.ai_provider !== undefined) {
      if (!['demo', 'gemini', 'deepseek', 'custom'].includes(body.ai_provider)) {
        return res.status(400).json({ error: 'ผู้ให้บริการ AI ไม่ถูกต้อง' });
      }
      setSetting(db, 'ai_provider', body.ai_provider);
    }

    if (body.gemini_model !== undefined && String(body.gemini_model).trim()) {
      setSetting(db, 'gemini_model', String(body.gemini_model).trim());
    }

    if (body.deepseek_model !== undefined && String(body.deepseek_model).trim()) {
      setSetting(db, 'deepseek_model', String(body.deepseek_model).trim());
    }

    if (body.custom_label !== undefined) {
      setSetting(db, 'custom_label', String(body.custom_label).trim());
    }

    if (body.custom_base_url !== undefined) {
      const cleanUrl = String(body.custom_base_url).trim();
      if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
        return res.status(400).json({ error: 'Custom Base URL ต้องขึ้นต้นด้วย http:// หรือ https://' });
      }
      setSetting(db, 'custom_base_url', cleanUrl);
    }

    if (body.custom_model !== undefined) {
      setSetting(db, 'custom_model', String(body.custom_model).trim());
    }

    if (body.auto_sync_txt !== undefined) {
      setSetting(db, 'auto_sync_txt', body.auto_sync_txt ? 'true' : 'false');
    }

    if (body.planner_duplicate_window_days !== undefined) {
      const days = Number(body.planner_duplicate_window_days);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        return res.status(400).json({ error: 'ช่วงเวลาแจ้งเตือนโพสต์ซ้ำต้องอยู่ระหว่าง 1 ถึง 365 วัน' });
      }
      setSetting(db, 'planner_duplicate_window_days', String(days));
    }

    if (body.clear_gemini_key) {
      db.prepare("DELETE FROM settings WHERE key = 'gemini_api_key'").run();
    } else if (body.gemini_api_key && String(body.gemini_api_key).trim()) {
      setSetting(db, 'gemini_api_key', String(body.gemini_api_key).trim());
    }

    if (body.clear_deepseek_key) {
      db.prepare("DELETE FROM settings WHERE key = 'deepseek_api_key'").run();
    } else if (body.deepseek_api_key && String(body.deepseek_api_key).trim()) {
      setSetting(db, 'deepseek_api_key', String(body.deepseek_api_key).trim());
    }

    if (body.clear_custom_key) {
      db.prepare("DELETE FROM settings WHERE key = 'custom_api_key'").run();
    } else if (body.custom_api_key && String(body.custom_api_key).trim()) {
      setSetting(db, 'custom_api_key', String(body.custom_api_key).trim());
    }

    if (body.fb_app_id !== undefined) {
      setSetting(db, 'fb_app_id', String(body.fb_app_id).trim());
    }

    if (body.clear_fb_app_secret) {
      db.prepare("DELETE FROM settings WHERE key = 'fb_app_secret'").run();
    } else if (body.fb_app_secret && String(body.fb_app_secret).trim()) {
      setSetting(db, 'fb_app_secret', String(body.fb_app_secret).trim());
    }

    if (body.ui_theme !== undefined && ['light', 'dark'].includes(body.ui_theme)) {
      setSetting(db, 'ui_theme', body.ui_theme);
    }

    if (body.update_repo !== undefined) {
      try {
        const cleanRepo = normalizeGitHubRepo(body.update_repo);
        setSetting(db, 'update_repo', cleanRepo);
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }
    }

    if (body.clear_update_github_token) {
      db.prepare("DELETE FROM settings WHERE key = 'update_github_token'").run();
    } else if (body.update_github_token && String(body.update_github_token).trim()) {
      setSetting(db, 'update_github_token', String(body.update_github_token).trim());
    }

    if (body.auto_check_updates !== undefined) {
      setSetting(db, 'auto_check_updates', body.auto_check_updates ? 'true' : 'false');
    }

    if (body.auto_download_updates !== undefined) {
      setSetting(db, 'auto_download_updates', body.auto_download_updates ? 'true' : 'false');
    }

    res.json(buildPublicSettings(db));
  });

  router.post('/test-ai', async (req, res) => {
    const body = req.body || {};
    const rawProvider = body.provider || getSetting(db, 'ai_provider', 'demo');
    const provider = ['demo', 'gemini', 'deepseek', 'custom'].includes(rawProvider) ? rawProvider : 'demo';
    const model =
      body.model ||
      (provider === 'gemini'
        ? getSetting(db, 'gemini_model', 'gemini-3.5-flash-lite')
        : provider === 'deepseek'
        ? getSetting(db, 'deepseek_model', 'deepseek-chat')
        : getSetting(db, 'custom_model', ''));

    const baseUrl =
      body.base_url !== undefined
        ? String(body.base_url).trim()
        : getSetting(db, 'custom_base_url', '') || process.env.CUSTOM_BASE_URL || '';

    let apiKey = body.api_key ? String(body.api_key).trim() : '';
    if (!apiKey && provider === 'gemini') {
      apiKey = getSetting(db, 'gemini_api_key', '') || process.env.GEMINI_API_KEY || '';
    }
    if (!apiKey && provider === 'deepseek') {
      apiKey = getSetting(db, 'deepseek_api_key', '') || process.env.DEEPSEEK_API_KEY || '';
    }
    if (!apiKey && provider === 'custom') {
      apiKey = getSetting(db, 'custom_api_key', '') || process.env.CUSTOM_API_KEY || '';
    }

    const result = await testAiConnection({ provider, apiKey, model, baseUrl });
    res.json(result);
  });

  return router;
}
