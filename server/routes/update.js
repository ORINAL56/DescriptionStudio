import express from 'express';
import { listPreUpdateBackups, normalizeGitHubRepo } from '../services/updateService.js';
import { APP_VERSION, DEFAULT_UPDATE_REPO, IS_SEA_RUNTIME } from '../version.js';

function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function maskSecret(key) {
  if (!key || key.length < 8) return key ? '••••••••' : '';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function createUpdateRouter(db, updateManager, { dataDir } = {}) {
  const router = express.Router();

  function resolveUpdateConfig(body = {}) {
    const savedRepo = getSetting(db, 'update_repo', '') || DEFAULT_UPDATE_REPO || '';
    const repo = body.repo !== undefined ? String(body.repo).trim() : savedRepo;
    const savedToken = getSetting(db, 'update_github_token', '') || process.env.UPDATE_GITHUB_TOKEN || '';
    const token = body.token !== undefined && String(body.token).trim()
      ? String(body.token).trim()
      : savedToken;
    const autoCheck = getSetting(db, 'auto_check_updates', 'true') !== 'false';
    const autoDownload = getSetting(db, 'auto_download_updates', 'true') !== 'false';
    return { repo, token, savedRepo, savedToken, autoCheck, autoDownload };
  }

  router.get('/info', (_req, res) => {
    const { savedRepo, savedToken, autoCheck, autoDownload } = resolveUpdateConfig();
    const state = updateManager.getState();
    res.json({
      current_version: state.current_version || APP_VERSION,
      runtime_mode: state.last_check?.runtime_mode || (IS_SEA_RUNTIME ? 'exe' : 'dev'),
      can_auto_install:
        state.last_check?.can_auto_install !== undefined
          ? state.last_check.can_auto_install
          : Boolean(IS_SEA_RUNTIME),
      update_repo: savedRepo,
      has_github_token: Boolean(savedToken),
      github_token_masked: maskSecret(savedToken),
      auto_check_updates: autoCheck,
      auto_download_updates: autoDownload,
      state,
      last_check: state.last_check,
      backups: listPreUpdateBackups(dataDir),
    });
  });

  router.get('/status', (_req, res) => {
    res.json({
      ...updateManager.getState(),
      backups: listPreUpdateBackups(dataDir),
    });
  });

  router.post('/check', async (req, res) => {
    try {
      const { repo, token } = resolveUpdateConfig(req.body || {});
      const cleanRepo = normalizeGitHubRepo(repo);
      const result = await updateManager.checkForUpdates({ repo: cleanRepo, token });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message || 'ตรวจสอบอัปเดตไม่สำเร็จ' });
    }
  });

  router.post('/download', async (req, res) => {
    try {
      const { repo, token } = resolveUpdateConfig(req.body || {});
      const state = await updateManager.startDownload({ repo, token });
      res.status(202).json({ ok: true, state });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message || 'เริ่มดาวน์โหลดอัปเดตไม่สำเร็จ' });
    }
  });

  router.post('/cancel', (_req, res) => {
    res.json(updateManager.cancelDownload());
  });

  router.post('/apply', async (req, res) => {
    try {
      const restartDelayMs =
        typeof req.body?.restart_delay_ms === 'number' ? req.body.restart_delay_ms : 600;
      const result = await updateManager.applyUpdate({ restartDelayMs });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message || 'ติดตั้งอัปเดตไม่สำเร็จ' });
    }
  });

  return router;
}
