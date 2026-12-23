import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from './db/database.js';
import { createApp } from './index.js';
import { autoPublishDuePosts } from './services/plannerService.js';
import { cleanupStaleUpdateFiles } from './services/updateService.js';
import { IS_SEA_RUNTIME } from './version.js';

const PREFERRED_PORT = Number(process.env.PORT || 3001);
const HEADLESS_CHECK = process.argv.includes('--headless-check');
const AFTER_UPDATE = process.argv.includes('--after-update');

function writeErrorLog(err) {
  try {
    const logDir = path.join(ROOT_DIR, 'data');
    fs.mkdirSync(logDir, { recursive: true });
    const line = `[${new Date().toISOString()}] ${err?.stack || err}\n`;
    fs.appendFileSync(path.join(logDir, 'app-error.log'), line, 'utf8');
  } catch {
    // ignore logging failure
  }
}

function findDesktopBrowser() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localAppData = process.env.LOCALAPPDATA || '';

  const candidates = [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    localAppData ? path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
    path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ].filter(Boolean);

  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

async function isOurAppRunning(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.ok && data?.app === 'descriptionstudio');
  } catch {
    return false;
  }
}

function openFloatingWindow(url, profileDir, { detach = false } = {}) {
  const browserExe = findDesktopBrowser();
  if (browserExe) {
    const args = [
      `--app=${url}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1360,860',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
    ];
    const child = spawn(browserExe, args, {
      detached: detach,
      stdio: 'ignore',
      windowsHide: false,
    });
    if (detach) child.unref();
    return { child, usedAppMode: true };
  }

  // Fallback to default browser if neither Chrome nor Edge is found
  const child = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  return { child: null, usedAppMode: false };
}

function listenOnPort(app, port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
}

async function waitForPreviousInstanceExit(port, maxAttempts = 20, delayMs = 300) {
  for (let i = 0; i < maxAttempts; i += 1) {
    if (!(await isOurAppRunning(port))) return;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

async function main() {
  if (IS_SEA_RUNTIME) {
    cleanupStaleUpdateFiles(process.execPath);
  }

  // After an in-place self-update, wait briefly for the old instance to release PREFERRED_PORT
  if (!HEADLESS_CHECK && AFTER_UPDATE) {
    await waitForPreviousInstanceExit(PREFERRED_PORT);
  }

  // If another instance of DescriptionStudio is already running on PREFERRED_PORT, just open a window to it
  if (!HEADLESS_CHECK && (await isOurAppRunning(PREFERRED_PORT))) {
    const existingUrl = `http://127.0.0.1:${PREFERRED_PORT}`;
    const reuseProfile = path.join(os.tmpdir(), `descriptionstudio-ui-${Date.now()}`);
    openFloatingWindow(existingUrl, reuseProfile, { detach: true });
    process.exit(0);
    return;
  }

  const { app, db, updateManager } = createApp();
  autoPublishDuePosts(db);

  const autoPublishTimer = setInterval(() => {
    try {
      autoPublishDuePosts(db);
    } catch (err) {
      writeErrorLog(err);
    }
  }, 30_000);
  autoPublishTimer.unref();

  let server;
  try {
    server = await listenOnPort(app, HEADLESS_CHECK ? 0 : PREFERRED_PORT);
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      server = await listenOnPort(app, 0);
    } else {
      throw err;
    }
  }

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : PREFERRED_PORT;
  const appUrl = `http://127.0.0.1:${actualPort}`;

  const profileDir = path.join(os.tmpdir(), `descriptionstudio-ui-${process.pid}`);
  let shuttingDown = false;

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(autoPublishTimer);
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      try {
        fs.rmSync(profileDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors if browser still holds a handle briefly
      }
      process.exit(0);
    });
    setTimeout(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    }, 2500).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  updateManager.setBeforeRestartHandler(async () => {
    shuttingDown = true;
    clearInterval(autoPublishTimer);
    await new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 1500).unref();
    });
    try {
      db.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors if browser still holds a handle briefly
    }
  });

  if (HEADLESS_CHECK) {
    const healthRes = await fetch(`${appUrl}/api/health`);
    const health = await healthRes.json();
    const htmlRes = await fetch(`${appUrl}/`);
    const html = await htmlRes.text();
    const iconRes = await fetch(`${appUrl}/favicon.png`);
    const checkOut = {
      ok: Boolean(health.ok && html.includes('DescriptionStudio') && iconRes.ok),
      port: actualPort,
      rootDir: ROOT_DIR,
      health,
      iconStatus: iconRes.status,
    };
    const reportPath = path.join(ROOT_DIR, 'data', 'headless-check.json');
    fs.writeFileSync(reportPath, JSON.stringify(checkOut, null, 2), 'utf8');
    shutdown();
    return;
  }

  const { child, usedAppMode } = openFloatingWindow(appUrl, profileDir);
  if (usedAppMode && child) {
    child.on('exit', () => {
      shutdown();
    });
    child.on('error', () => {
      // If spawning Chromium failed unexpectedly, keep server alive and open default browser
      const fallback = spawn('cmd.exe', ['/c', 'start', '', appUrl], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      fallback.unref();
    });
  }
}

main().catch((err) => {
  writeErrorLog(err);
  process.exit(1);
});
