import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sea from 'node:sea';
import { fileURLToPath } from 'node:url';
import { initDatabase, ROOT_DIR } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { createCtasRouter } from './routes/ctas.js';
import { createDescriptionsRouter } from './routes/descriptions.js';
import { createExportRouter } from './routes/export.js';
import { createGenerateRouter } from './routes/generate.js';
import { createHistoryRouter } from './routes/history.js';
import { createMediaRouter } from './routes/media.js';
import { createPagesRouter } from './routes/pages.js';
import { createPlannerRouter } from './routes/planner.js';
import { createProductsRouter } from './routes/products.js';
import { createPublishRouter } from './routes/publish.js';
import { createSettingsRouter } from './routes/settings.js';
import { createUpdateRouter } from './routes/update.js';
import { DEFAULT_EXPORT_DIR } from './services/exportService.js';
import { autoPublishDuePosts } from './services/plannerService.js';
import { createUpdateManager } from './services/updateService.js';
import { APP_VERSION } from './version.js';

/**
 * Create configured Express app + SQLite DB instance (usable both in production and isolated tests).
 * @param {{ dbPath?: string, exportDir?: string, mediaDir?: string, nowFn?: () => Date, allowLocalhostFetch?: boolean, publishOptions?: object }} [options]
 */
export function createApp(options = {}) {
  const exportDir = options.exportDir || DEFAULT_EXPORT_DIR;
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => new Date();
  const allowLocalhostFetch = Boolean(options.allowLocalhostFetch);
  const resolvedDbPath = options.dbPath || process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'fb_descriptions.db');
  const dataDir =
    resolvedDbPath === ':memory:'
      ? path.join(os.tmpdir(), 'descriptionstudio-test-data')
      : path.dirname(resolvedDbPath);
  const mediaDir =
    options.mediaDir ||
    (resolvedDbPath === ':memory:'
      ? path.join(os.tmpdir(), 'descriptionstudio-media')
      : path.join(path.dirname(resolvedDbPath), 'media'));
  const db = initDatabase(options.dbPath);
  seedDatabase(db, exportDir);

  const updateManager = createUpdateManager({
    db,
    dataDir,
    ...(options.updateOptions || {}),
  });

  const app = express();
  app.use(cors());
  // Mount beacon unload route before express.json() so text/plain or JSON sendBeacon payloads always parse cleanly
  app.post('/api/lifecycle/unload', express.text({ type: '*/*', limit: '16kb' }), (req, res) => {
    let clientId = '';
    if (typeof req.body === 'string') {
      try {
        clientId = String(JSON.parse(req.body)?.client_id || '').trim();
      } catch {
        clientId = req.body.trim();
      }
    } else if (req.body && typeof req.body === 'object') {
      clientId = String(req.body.client_id || '').trim();
    }
    if (clientId) {
      options.desktopLifecycle?.onUnload?.(clientId);
    }
    res.status(204).end();
  });
  // Mount binary media upload router BEFORE express.json() so large video bodies are untouched
  app.use('/api/media', createMediaRouter(mediaDir));
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    const pagesCount = db.prepare('SELECT COUNT(*) AS count FROM pages').get().count;
    const descCount = db.prepare('SELECT COUNT(*) AS count FROM descriptions').get().count;
    res.json({
      ok: true,
      app: 'descriptionstudio',
      version: APP_VERSION,
      pages: pagesCount,
      descriptions: descCount,
    });
  });

  app.post('/api/lifecycle/heartbeat', (req, res) => {
    const clientId = String(req.body?.client_id || '').trim();
    if (clientId) {
      options.desktopLifecycle?.onHeartbeat?.(clientId);
    }
    res.json({ ok: true, desktop: Boolean(options.desktopLifecycle) });
  });

  app.use('/api/pages', createPagesRouter(db, exportDir));
  app.use('/api/ctas', createCtasRouter(db));
  app.use('/api/products', createProductsRouter(db));
  app.use('/api/generate', createGenerateRouter(db, { allowLocalhostFetch }));
  app.use('/api/descriptions', createDescriptionsRouter(db, exportDir, nowFn));
  app.use('/api/history', createHistoryRouter(db));
  app.use('/api/planner', createPlannerRouter(db, exportDir, nowFn));
  app.use('/api/publish', createPublishRouter(db, { mediaDir, publishOptions: options.publishOptions, nowFn }));
  app.use('/api/export', createExportRouter(db, exportDir, nowFn, options.publishOptions));
  app.use('/api/settings', createSettingsRouter(db));
  app.use('/api/update', createUpdateRouter(db, updateManager, { dataDir }));

  const isSeaRuntime = (() => {
    try {
      return Boolean(sea && typeof sea.isSea === 'function' && sea.isSea());
    } catch {
      return false;
    }
  })();

  if (isSeaRuntime) {
    const MIME_TYPES = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.ico': 'image/x-icon',
      '.json': 'application/json; charset=utf-8',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
    };

    const assetKeys = new Set(sea.getAssetKeys());
    const serveSeaAsset = (res, key) => {
      const ext = path.extname(key).toLowerCase();
      const raw = sea.getRawAsset(key);
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      if (key.startsWith('client/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      res.send(Buffer.from(raw));
    };

    app.get(/^(?!\/api\/).*/, (req, res, next) => {
      const reqPath = decodeURIComponent(req.path || '/').replace(/^\/+/, '');
      const assetKey = reqPath ? `client/${reqPath}` : 'client/index.html';
      if (assetKeys.has(assetKey)) {
        return serveSeaAsset(res, assetKey);
      }
      if (assetKeys.has('client/index.html')) {
        return serveSeaAsset(res, 'client/index.html');
      }
      return next();
    });
  } else {
    const clientDistDir = path.join(ROOT_DIR, 'client', 'dist');
    const indexHtmlPath = path.join(clientDistDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(clientDistDir));
      app.get(/^(?!\/api\/).*/, (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    }
  }

  // Error handler
  app.use((err, _req, res, _next) => {
    console.error('[Server Error]', err);
    res.status(500).json({ error: err.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
  });

  return { app, db, exportDir, updateManager };
}

const isEntrypoint = Boolean(
  typeof import.meta?.url === 'string' &&
    import.meta.url &&
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url),
);
if (isEntrypoint) {
  const port = Number(process.env.PORT || 3001);
  const { app, db } = createApp();
  autoPublishDuePosts(db);
  setInterval(() => {
    try {
      autoPublishDuePosts(db);
    } catch (err) {
      console.error('[AutoPublish Error]', err);
    }
  }, 30_000).unref();
  app.listen(port, () => {
    console.log(`DescriptionStudio running at http://localhost:${port}`);
  });
}
