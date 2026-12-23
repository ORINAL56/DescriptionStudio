import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APP_VERSION, IS_SEA_RUNTIME } from '../version.js';

const MAX_BACKUPS_TO_KEEP = 10;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

export function normalizeGitHubRepo(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';

  let cleaned = raw
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
    .replace(/^(?:www\.)?github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2) {
    cleaned = `${parts[0]}/${parts[1]}`;
  }

  if (!REPO_PATTERN.test(cleaned)) {
    throw new Error('รูปแบบ GitHub Repository ไม่ถูกต้อง (ตัวอย่าง: owner/repo หรือ https://github.com/owner/repo)');
  }
  return cleaned;
}

function parseSemver(ver) {
  const cleaned = String(ver || '')
    .trim()
    .replace(/^v/i, '');
  const [corePart, prePart = ''] = cleaned.split('-', 2);
  const nums = corePart.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return {
    major: nums[0] || 0,
    minor: nums[1] || 0,
    patch: nums[2] || 0,
    pre: prePart ? prePart.split('.') : [],
  };
}

/**
 * Compare two semver strings (optional leading "v").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  const aHasPre = pa.pre.length > 0;
  const bHasPre = pb.pre.length > 0;
  if (!aHasPre && !bHasPre) return 0;
  if (!aHasPre && bHasPre) return 1;
  if (aHasPre && !bHasPre) return -1;

  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i += 1) {
    const ai = pa.pre[i];
    const bi = pb.pre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const an = Number(ai);
      const bn = Number(bi);
      if (an !== bn) return an > bn ? 1 : -1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai > bi ? 1 : -1;
    }
  }
  return 0;
}

/**
 * Parse expected SHA-256 hash from either latest.json or SHA256SUMS.txt.
 */
export function parseSha256Sums(content, filename = 'DescriptionStudio.exe') {
  if (!content) return '';
  const text = String(content).trim();
  if (!text) return '';

  // Try JSON format (latest.json)
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const candidate = String(parsed?.sha256 || parsed?.assets?.[filename]?.sha256 || '').trim();
      return SHA256_PATTERN.test(candidate) ? candidate.toLowerCase() : '';
    } catch {
      return '';
    }
  }

  const targetLower = String(filename || '').toLowerCase();
  const lines = text.split(/\r?\n/);
  let firstHash = '';
  for (const line of lines) {
    const match = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const entryName = path.basename(match[2].trim()).toLowerCase();
    if (!firstHash) firstHash = hash;
    if (targetLower && entryName === targetLower) {
      return hash;
    }
  }
  return targetLower ? '' : firstHash;
}

export function cleanupStaleUpdateFiles(exePath) {
  if (!exePath) return;
  for (const candidate of [`${exePath}.old`, `${exePath}.new`]) {
    try {
      if (fs.existsSync(candidate)) {
        fs.unlinkSync(candidate);
      }
    } catch {
      // ignore locked or inaccessible stale file
    }
  }
}

export function listPreUpdateBackups(dataDir) {
  if (!dataDir) return [];
  const backupsDir = path.join(dataDir, 'backups');
  if (!fs.existsSync(backupsDir)) return [];

  try {
    return fs
      .readdirSync(backupsDir)
      .filter((name) => name.toLowerCase().endsWith('.db'))
      .map((name) => {
        const full = path.join(backupsDir, name);
        const stat = fs.statSync(full);
        return {
          name,
          size: stat.size,
          created_at: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  } catch {
    return [];
  }
}

function formatBackupTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function createPreUpdateBackup(db, { dataDir, fromVersion = APP_VERSION, toVersion = 'new' } = {}) {
  if (!db) throw new Error('ไม่พบฐานข้อมูลสำหรับสำรองข้อมูล');
  if (!dataDir) throw new Error('ไม่พบโฟลเดอร์ data สำหรับบันทึกไฟล์สำรอง');

  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });

  const safeFrom = String(fromVersion || 'current').replace(/[^A-Za-z0-9._-]/g, '_');
  const safeTo = String(toVersion || 'new').replace(/[^A-Za-z0-9._-]/g, '_');
  const stamp = formatBackupTimestamp(new Date());
  const backupName = `pre-update-v${safeFrom}-to-v${safeTo}-${stamp}.db`;
  const backupPath = path.join(backupsDir, backupName);

  // Use VACUUM INTO for a consistent standalone SQLite snapshot even in WAL mode
  const escaped = backupPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);

  const stat = fs.statSync(backupPath);

  // Prune old backups, keeping only the 10 most recent
  try {
    const allBackups = listPreUpdateBackups(dataDir);
    for (const old of allBackups.slice(MAX_BACKUPS_TO_KEEP)) {
      try {
        fs.unlinkSync(path.join(backupsDir, old.name));
      } catch {
        // ignore prune failures
      }
    }
  } catch {
    // ignore listing errors
  }

  return {
    backup_path: backupPath,
    backup_name: backupName,
    size: stat.size,
  };
}

function buildGitHubHeaders(token, accept = 'application/vnd.github+json') {
  const headers = {
    Accept: accept,
    'User-Agent': `DescriptionStudio/${APP_VERSION}`,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function formatHttpError(status, repo) {
  if (status === 404) {
    return `ไม่พบ Release ล่าสุดใน "${repo}" (ตรวจสอบชื่อ Repository, สิทธิ์ Private Repo Token หรือว่ามีการเผยแพร่ Release แล้วหรือยัง)`;
  }
  if (status === 401) {
    return 'GitHub Token ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบ Token แล้วลองใหม่';
  }
  if (status === 403) {
    return 'GitHub จำกัดสิทธิ์หรือ Rate Limit ชั่วคราว (ลองใส่ GitHub Token หรือรอสักครู่แล้วกดตรวจใหม่)';
  }
  return `เชื่อมต่อ GitHub API ไม่สำเร็จ (HTTP ${status})`;
}

export function createUpdateManager({
  db,
  dataDir,
  execPath = process.execPath,
  isExeRuntime = IS_SEA_RUNTIME,
  currentVersion = APP_VERSION,
  minExeBytes = 1024 * 1024,
  fetchFn = fetch,
  spawnFn = spawn,
  exitFn = (code) => process.exit(code),
} = {}) {
  let beforeRestartHandler = null;
  let activeAbortController = null;
  let activeDownloadPromise = null;

  const state = {
    status: 'idle', // idle | checking | downloading | verifying | backing_up | ready_to_apply | applying | restarting | error
    current_version: currentVersion,
    target_version: '',
    downloaded_bytes: 0,
    total_bytes: 0,
    percent: 0,
    message: '',
    error: '',
    staged_path: '',
    staged_sha256: '',
    expected_sha256: '',
    backup_path: '',
    backup_name: '',
    last_check: null,
  };

  function getSnapshot() {
    return { ...state };
  }

  function setBeforeRestartHandler(fn) {
    beforeRestartHandler = typeof fn === 'function' ? fn : null;
  }

  async function fetchExpectedSha256({ checksumAsset, assetName, token }) {
    if (!checksumAsset) return '';
    try {
      const targetUrl = token && checksumAsset.url ? checksumAsset.url : checksumAsset.browser_download_url;
      if (!targetUrl) return '';
      const accept = token && checksumAsset.url ? 'application/octet-stream' : '*/*';
      const res = await fetchFn(targetUrl, {
        headers: buildGitHubHeaders(token, accept),
        redirect: 'follow',
      });
      if (!res.ok) return '';
      const text = await res.text();
      return parseSha256Sums(text, assetName);
    } catch {
      return '';
    }
  }

  async function checkForUpdates({ repo, token = '' } = {}) {
    const cleanRepo = normalizeGitHubRepo(repo);
    if (!cleanRepo) {
      throw new Error('กรุณาระบุ GitHub Repository ก่อนตรวจสอบอัปเดต');
    }
    const cleanToken = String(token || '').trim();

    if (state.status !== 'downloading' && state.status !== 'applying' && state.status !== 'restarting') {
      state.status = 'checking';
      state.error = '';
      state.message = `กำลังตรวจสอบเวอร์ชันล่าสุดจาก ${cleanRepo}...`;
    }

    try {
      const apiUrl = `https://api.github.com/repos/${cleanRepo}/releases/latest`;
      const res = await fetchFn(apiUrl, {
        headers: buildGitHubHeaders(cleanToken, 'application/vnd.github+json'),
      });

      if (!res.ok) {
        throw new Error(formatHttpError(res.status, cleanRepo));
      }

      const release = await res.json();
      const tagName = String(release?.tag_name || '').trim();
      const latestVersion = tagName.replace(/^v/i, '') || currentVersion;
      const assets = Array.isArray(release?.assets) ? release.assets : [];

      const exeAsset =
        assets.find((a) => String(a?.name || '').toLowerCase() === 'descriptionstudio.exe') ||
        assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.exe')) ||
        null;

      const shaSumsAsset =
        assets.find((a) => String(a?.name || '').toLowerCase() === 'sha256sums.txt') ||
        assets.find((a) => String(a?.name || '').toLowerCase() === 'latest.json') ||
        null;

      const assetName = exeAsset?.name || '';
      const expectedSha256 = exeAsset
        ? await fetchExpectedSha256({ checksumAsset: shaSumsAsset, assetName, token: cleanToken })
        : '';

      const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
      const releaseNotes = String(release?.body || '');
      const forceUpdate = hasUpdate && /\[force\]/i.test(releaseNotes);
      const result = {
        ok: true,
        current_version: currentVersion,
        latest_version: latestVersion,
        has_update: hasUpdate,
        force_update: forceUpdate,
        tag_name: tagName || `v${latestVersion}`,
        release_name: String(release?.name || tagName || `v${latestVersion}`),
        release_notes: releaseNotes,
        published_at: release?.published_at || '',
        html_url: release?.html_url || `https://github.com/${cleanRepo}/releases`,
        asset_name: assetName,
        asset_size: Number(exeAsset?.size || 0),
        download_url: exeAsset?.browser_download_url || '',
        api_asset_url: exeAsset?.url || '',
        expected_sha256: expectedSha256,
        can_auto_install: Boolean(isExeRuntime),
        runtime_mode: isExeRuntime ? 'exe' : 'dev',
        repo: cleanRepo,
        checked_at: new Date().toISOString(),
      };

      state.last_check = result;
      state.target_version = hasUpdate ? latestVersion : '';
      state.expected_sha256 = expectedSha256;
      if (state.status === 'checking') {
        state.status = 'idle';
        state.error = '';
        state.message = hasUpdate
          ? `พบเวอร์ชันใหม่ v${latestVersion}`
          : `คุณกำลังใช้งานเวอร์ชันล่าสุดอยู่แล้ว (v${currentVersion})`;
      }
      return result;
    } catch (err) {
      if (state.status === 'checking') {
        state.status = 'error';
        state.error = err?.message || 'ไม่สามารถตรวจสอบอัปเดตได้';
        state.message = state.error;
      }
      throw err;
    }
  }

  function getStagedPath() {
    if (isExeRuntime) {
      return path.join(path.dirname(execPath), 'DescriptionStudio.exe.new');
    }
    const stagingDir = path.join(dataDir, 'update-staging');
    fs.mkdirSync(stagingDir, { recursive: true });
    return path.join(stagingDir, 'DescriptionStudio.exe.new');
  }

  function removeFileQuietly(filePath) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
  }

  async function startDownload({ repo, token = '' } = {}) {
    if (activeDownloadPromise || state.status === 'downloading' || state.status === 'verifying') {
      return getSnapshot();
    }

    const cleanRepo = repo ? normalizeGitHubRepo(repo) : state.last_check?.repo || '';
    const cleanToken = String(token || '').trim();

    let checkResult = state.last_check;
    if (!checkResult || (cleanRepo && checkResult.repo !== cleanRepo)) {
      checkResult = await checkForUpdates({ repo: cleanRepo, token: cleanToken });
    }

    if (!checkResult?.has_update) {
      throw new Error(`คุณกำลังใช้งานเวอร์ชันล่าสุดอยู่แล้ว (v${currentVersion})`);
    }

    const downloadTargetUrl =
      cleanToken && checkResult.api_asset_url ? checkResult.api_asset_url : checkResult.download_url;
    if (!downloadTargetUrl) {
      throw new Error('Release นี้ยังไม่มีไฟล์ DescriptionStudio.exe ให้ดาวน์โหลด');
    }

    const stagedPath = getStagedPath();
    removeFileQuietly(stagedPath);

    const abortController = new AbortController();
    activeAbortController = abortController;

    state.status = 'downloading';
    state.target_version = checkResult.latest_version;
    state.downloaded_bytes = 0;
    state.total_bytes = Number(checkResult.asset_size || 0);
    state.percent = 0;
    state.error = '';
    state.staged_path = stagedPath;
    state.staged_sha256 = '';
    state.expected_sha256 = checkResult.expected_sha256 || '';
    state.backup_path = '';
    state.backup_name = '';
    state.message = `กำลังดาวน์โหลด DescriptionStudio v${checkResult.latest_version}...`;

    const runDownload = async () => {
      let fileStream = null;
      try {
        const accept =
          cleanToken && checkResult.api_asset_url ? 'application/octet-stream' : '*/*';
        const res = await fetchFn(downloadTargetUrl, {
          headers: buildGitHubHeaders(cleanToken, accept),
          redirect: 'follow',
          signal: abortController.signal,
        });

        if (!res.ok) {
          throw new Error(formatHttpError(res.status, checkResult.repo));
        }
        if (!res.body) {
          throw new Error('เซิร์ฟเวอร์ไม่ส่งข้อมูลไฟล์อัปเดตกลับมา');
        }

        const headerLen = Number(res.headers?.get?.('content-length') || 0);
        if (headerLen > 0) {
          state.total_bytes = headerLen;
        }

        const hash = crypto.createHash('sha256');
        fileStream = fs.createWriteStream(stagedPath);
        const reader = res.body.getReader();

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.length === 0) continue;
          const chunk = Buffer.from(value);
          hash.update(chunk);
          await new Promise((resolve, reject) => {
            fileStream.write(chunk, (err) => (err ? reject(err) : resolve()));
          });
          state.downloaded_bytes += chunk.length;
          if (state.total_bytes > 0) {
            state.percent = Math.min(99, Math.round((state.downloaded_bytes / state.total_bytes) * 100));
          }
        }

        await new Promise((resolve, reject) => {
          fileStream.end((err) => (err ? reject(err) : resolve()));
        });
        fileStream = null;

        state.status = 'verifying';
        state.message = 'กำลังตรวจสอบความสมบูรณ์ของไฟล์อัปเดต (PE Signature & SHA-256)...';

        const stat = fs.statSync(stagedPath);
        if (stat.size < minExeBytes) {
          throw new Error(`ไฟล์อัปเดตมีขนาดเล็กผิดปกติ (${stat.size} bytes)`);
        }

        // Check Windows PE header magic bytes "MZ" (0x4D, 0x5A)
        const fd = fs.openSync(stagedPath, 'r');
        const magic = Buffer.alloc(2);
        try {
          fs.readSync(fd, magic, 0, 2, 0);
        } finally {
          fs.closeSync(fd);
        }
        if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
          throw new Error('ไฟล์ที่ดาวน์โหลดไม่ใช่ไฟล์โปรแกรม Windows (.exe) ที่ถูกต้อง');
        }

        const actualSha256 = hash.digest('hex').toLowerCase();
        state.staged_sha256 = actualSha256;

        if (state.expected_sha256 && actualSha256 !== state.expected_sha256.toLowerCase()) {
          throw new Error('ค่า SHA-256 ไม่ตรงกับไฟล์ต้นฉบับ ยกเลิกการติดตั้งเพื่อความปลอดภัย');
        }

        state.status = 'ready_to_apply';
        state.percent = 100;
        state.message = state.expected_sha256
          ? `ดาวน์โหลดและตรวจสอบ SHA-256 ผ่านแล้ว พร้อมอัปเดตเป็น v${checkResult.latest_version}`
          : `ดาวน์โหลดและตรวจสอบไฟล์ .exe ผ่านแล้ว พร้อมอัปเดตเป็น v${checkResult.latest_version}`;
      } catch (err) {
        if (fileStream) {
          try {
            fileStream.destroy();
          } catch {
            // ignore
          }
        }
        removeFileQuietly(stagedPath);
        if (err?.name === 'AbortError') {
          state.status = 'idle';
          state.downloaded_bytes = 0;
          state.percent = 0;
          state.staged_path = '';
          state.staged_sha256 = '';
          state.error = '';
          state.message = 'ยกเลิกการดาวน์โหลดแล้ว';
          return;
        }
        state.status = 'error';
        state.error = err?.message || 'ดาวน์โหลดอัปเดตไม่สำเร็จ';
        state.message = state.error;
        state.staged_path = '';
        state.staged_sha256 = '';
      } finally {
        activeAbortController = null;
        activeDownloadPromise = null;
      }
    };

    activeDownloadPromise = runDownload();
    return getSnapshot();
  }

  function cancelDownload() {
    if (activeAbortController) {
      activeAbortController.abort();
      return { ok: true, cancelling: true, state: getSnapshot() };
    }
    if (state.staged_path) {
      removeFileQuietly(state.staged_path);
    }
    state.status = 'idle';
    state.downloaded_bytes = 0;
    state.percent = 0;
    state.staged_path = '';
    state.staged_sha256 = '';
    state.error = '';
    state.message = 'ยกเลิกอัปเดตแล้ว';
    return { ok: true, cancelling: false, state: getSnapshot() };
  }

  async function applyUpdate({ restartDelayMs = 600 } = {}) {
    if (state.status !== 'ready_to_apply' || !state.staged_path || !fs.existsSync(state.staged_path)) {
      throw new Error('ยังไม่มีไฟล์อัปเดตที่พร้อมติดตั้ง กรุณาดาวน์โหลดก่อน');
    }
    if (!isExeRuntime) {
      throw new Error(
        'โหมด Dev ไม่รองรับการแทนที่ไฟล์ .exe อัตโนมัติ กรุณาอัปเดตโค้ดผ่าน Git หรือดาวน์โหลด DescriptionStudio.exe จากหน้า Release ด้วยตนเอง',
      );
    }

    state.status = 'backing_up';
    state.error = '';
    state.message = 'กำลังสำรองฐานข้อมูล SQLite ก่อนอัปเดต...';

    let backup;
    try {
      backup = createPreUpdateBackup(db, {
        dataDir,
        fromVersion: currentVersion,
        toVersion: state.target_version || 'new',
      });
      state.backup_path = backup.backup_path;
      state.backup_name = backup.backup_name;
    } catch (err) {
      state.status = 'error';
      state.error = `สำรองฐานข้อมูลก่อนอัปเดตไม่สำเร็จ: ${err.message}`;
      state.message = state.error;
      throw err;
    }

    state.status = 'applying';
    state.message = 'กำลังติดตั้งไฟล์ DescriptionStudio.exe เวอร์ชันใหม่...';

    const oldPath = `${execPath}.old`;
    try {
      removeFileQuietly(oldPath);
      fs.renameSync(execPath, oldPath);
      try {
        fs.renameSync(state.staged_path, execPath);
      } catch (swapErr) {
        // Roll back immediately so the user never ends up without an executable
        fs.renameSync(oldPath, execPath);
        throw swapErr;
      }
    } catch (err) {
      state.status = 'error';
      state.error = `แทนที่ไฟล์โปรแกรมไม่สำเร็จ (กู้คืนไฟล์เดิมให้แล้ว): ${err.message}`;
      state.message = state.error;
      throw err;
    }

    state.status = 'restarting';
    state.message = `อัปเดตเป็น v${state.target_version} สำเร็จ! กำลังรีสตาร์ทโปรแกรม...`;

    const doRestart = async () => {
      try {
        if (beforeRestartHandler) {
          await beforeRestartHandler();
        }
      } catch {
        // best effort cleanup before relaunch
      }
      const child = spawnFn(execPath, ['--after-update'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      if (child && typeof child.unref === 'function') {
        child.unref();
      }
      exitFn(0);
    };

    const timer = setTimeout(() => {
      doRestart();
    }, restartDelayMs);
    if (restartDelayMs > 0 && typeof timer.unref === 'function') {
      timer.unref();
    }

    return {
      ok: true,
      restarting: true,
      target_version: state.target_version,
      backup_path: backup.backup_path,
      backup_name: backup.backup_name,
    };
  }

  return {
    checkForUpdates,
    startDownload,
    cancelDownload,
    applyUpdate,
    getState: getSnapshot,
    setBeforeRestartHandler,
    waitForDownload: () => activeDownloadPromise,
  };
}
