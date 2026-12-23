import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../index.js';
import {
  cleanupStaleUpdateFiles,
  compareSemver,
  createUpdateManager,
  listPreUpdateBackups,
  normalizeGitHubRepo,
  parseSha256Sums,
} from '../services/updateService.js';
import {
  DEFAULT_RELEASE_SUMMARY,
  formatReleaseNotes,
} from '../../client/src/utils/releaseNotes.js';

function startServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function makeFakeExeBuffer(seedText = 'fake-exe-payload-v2') {
  const buf = Buffer.alloc(4096, 0x90);
  buf[0] = 0x4d; // M
  buf[1] = 0x5a; // Z
  Buffer.from(seedText).copy(buf, 64);
  return buf;
}

function makeReadableResponse(buffer, { status = 200, headers = {} } = {}) {
  const body = new ReadableStream({
    start(controller) {
      const mid = Math.floor(buffer.length / 2);
      controller.enqueue(buffer.subarray(0, mid));
      controller.enqueue(buffer.subarray(mid));
      controller.close();
    },
  });
  return new Response(body, {
    status,
    headers: {
      'content-length': String(buffer.length),
      ...headers,
    },
  });
}

describe('Online Auto-Update & GitHub Releases', () => {
  const tempDirs = [];

  afterEach(() => {
    while (tempDirs.length) {
      const dir = tempDirs.pop();
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error on Windows handles
      }
    }
  });

  function makeTempDir(prefix) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  it('compares semver versions, normalizes GitHub repos, and parses checksums', () => {
    assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
    assert.equal(compareSemver('v1.2.0', '1.1.9'), 1);
    assert.equal(compareSemver('1.0.0-beta.1', '1.0.0'), -1);
    assert.equal(compareSemver('1.0.0-beta.2', '1.0.0-beta.1'), 1);
    assert.equal(compareSemver('2.0.0', 'v1.99.99'), 1);

    assert.equal(normalizeGitHubRepo('owner/repo'), 'owner/repo');
    assert.equal(normalizeGitHubRepo('https://github.com/example-org/DescriptionStudio.git/'), 'example-org/DescriptionStudio');
    assert.equal(normalizeGitHubRepo('   '), '');
    assert.throws(() => normalizeGitHubRepo('not a valid repo!'), /รูปแบบ GitHub Repository ไม่ถูกต้อง/);

    const sampleHash = 'a'.repeat(64);
    assert.equal(
      parseSha256Sums(`${sampleHash}  DescriptionStudio.exe\n${'b'.repeat(64)}  other.bin`, 'DescriptionStudio.exe'),
      sampleHash,
    );
    assert.equal(
      parseSha256Sums(`${sampleHash} *DescriptionStudio.exe`, 'DescriptionStudio.exe'),
      sampleHash,
    );
    assert.equal(
      parseSha256Sums(JSON.stringify({ version: '1.2.0', sha256: sampleHash }), 'DescriptionStudio.exe'),
      sampleHash,
    );
    assert.equal(parseSha256Sums('invalid', 'DescriptionStudio.exe'), '');
  });

  it('formats release notes cleanly for Thai UI and strips changelog URLs and markers', () => {
    // 1. Raw GitHub auto-generated Full Changelog only -> friendly Thai fallback
    const changelogOnly = formatReleaseNotes(
      '**Full Changelog**: https://github.com/ORINAL56/DescriptionStudio/compare/v1.0.0...v1.0.1',
    );
    assert.deepEqual(changelogOnly, {
      items: [DEFAULT_RELEASE_SUMMARY],
      hasCustomNotes: false,
    });
    assert.equal(changelogOnly.items.join(' ').includes('http'), false);
    assert.equal(changelogOnly.items.join(' ').includes('Full Changelog'), false);

    // 2. Mixed [FORCE], markdown headers/bullets, inline URLs, bold/code, and Full Changelog
    const mixed = formatReleaseNotes([
      '[FORCE] ## What\'s Changed',
      '- **รองรับปกคลิป** YouTube Shorts อัตโนมัติ (https://github.com/ORINAL56/DescriptionStudio/pull/12)',
      '* ย่อขนาดรูปภาพ `> 1.8 MB` อัตโนมัติ [ดูเพิ่ม](https://example.com/details)',
      '- https://github.com/ORINAL56/DescriptionStudio/compare/v1.0.1...v1.0.2',
      '**Full Changelog**: https://github.com/ORINAL56/DescriptionStudio/compare/v1.0.1...v1.0.2',
      '',
      '---',
      '- ย่อขนาดรูปภาพ > 1.8 MB อัตโนมัติ ดูเพิ่ม',
    ].join('\r\n'));
    assert.equal(mixed.hasCustomNotes, true);
    assert.deepEqual(mixed.items, [
      'รองรับปกคลิป YouTube Shorts อัตโนมัติ',
      'ย่อขนาดรูปภาพ > 1.8 MB อัตโนมัติ ดูเพิ่ม',
    ]);

    // 3. Empty / null / undefined input -> friendly Thai fallback
    assert.deepEqual(formatReleaseNotes(''), {
      items: [DEFAULT_RELEASE_SUMMARY],
      hasCustomNotes: false,
    });
    assert.deepEqual(formatReleaseNotes(null), {
      items: [DEFAULT_RELEASE_SUMMARY],
      hasCustomNotes: false,
    });
    assert.deepEqual(formatReleaseNotes(undefined), {
      items: [DEFAULT_RELEASE_SUMMARY],
      hasCustomNotes: false,
    });
  });

  it('exposes version on /api/health, masks GitHub token in /api/settings, and keeps backups clean', async () => {
    const tmpDir = makeTempDir('ds-update-api-');
    const dbPath = path.join(tmpDir, 'test.db');
    const exportDir = path.join(tmpDir, 'exports');
    const { app, db } = createApp({ dbPath, exportDir });
    const { server, baseUrl } = await startServer(app);

    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(typeof health.version, 'string');
      assert.ok(health.version.length > 0);

      const secretToken = 'ghp_secretTokenValue1234567890';
      const saveRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          update_repo: 'https://github.com/example-org/DescriptionStudio.git',
          update_github_token: secretToken,
          auto_check_updates: false,
          auto_download_updates: false,
        }),
      });
      const saved = await saveRes.json();
      assert.equal(saveRes.status, 200);
      assert.equal(saved.update_repo, 'example-org/DescriptionStudio');
      assert.equal(saved.has_update_github_token, true);
      assert.ok(saved.update_github_token_masked.includes('••••'));
      assert.equal(saved.auto_check_updates, false);
      assert.equal(saved.auto_download_updates, false);
      assert.equal(JSON.stringify(saved).includes(secretToken), false);

      // JSON backup must never leak update_github_token
      const backupRes = await fetch(`${baseUrl}/api/export/backup`);
      const backupText = await backupRes.text();
      assert.equal(backupText.includes(secretToken), false);

      // Clear token
      const clearRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear_update_github_token: true }),
      });
      const cleared = await clearRes.json();
      assert.equal(cleared.has_update_github_token, false);
      assert.equal(cleared.update_github_token_masked, '');
    } finally {
      server.close();
      db.close();
    }
  });

  it('checks GitHub Releases, rejects SHA-256 mismatch, downloads valid exe, backs up DB, swaps atomically, and relaunches', async () => {
    const tmpDir = makeTempDir('ds-update-flow-');
    const dataDir = path.join(tmpDir, 'data');
    const dbPath = path.join(dataDir, 'fb_descriptions.db');
    const exportDir = path.join(tmpDir, 'exports');
    const exePath = path.join(tmpDir, 'DescriptionStudio.exe');

    const oldExeBuf = makeFakeExeBuffer('old-exe-v1');
    const newExeBuf = makeFakeExeBuffer('new-exe-v1.1.0');
    const goodSha = crypto.createHash('sha256').update(newExeBuf).digest('hex');
    const badSha = 'f'.repeat(64);
    fs.writeFileSync(exePath, oldExeBuf);

    let shaText = `${badSha}  DescriptionStudio.exe\n`;
    const spawnCalls = [];
    const exitCalls = [];
    let beforeRestartCalled = false;

    const mockFetch = async (url) => {
      if (url === 'https://api.github.com/repos/example-org/DescriptionStudio/releases/latest') {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.1.0',
            name: 'DescriptionStudio v1.1.0',
            body: '[FORCE] Critical Online Update',
            published_at: '2026-12-23T03:00:00Z',
            html_url: 'https://github.com/example-org/DescriptionStudio/releases/tag/v1.1.0',
            assets: [
              {
                name: 'DescriptionStudio.exe',
                size: newExeBuf.length,
                browser_download_url: 'https://example.invalid/DescriptionStudio.exe',
                url: 'https://api.github.com/repos/example-org/DescriptionStudio/releases/assets/100',
              },
              {
                name: 'SHA256SUMS.txt',
                size: shaText.length,
                browser_download_url: 'https://example.invalid/SHA256SUMS.txt',
                url: 'https://api.github.com/repos/example-org/DescriptionStudio/releases/assets/101',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://example.invalid/SHA256SUMS.txt') {
        return new Response(shaText, { status: 200 });
      }
      if (url === 'https://example.invalid/DescriptionStudio.exe') {
        return makeReadableResponse(newExeBuf);
      }
      throw new Error(`Unexpected mock fetch URL: ${url}`);
    };

    const { db } = createApp({ dbPath, exportDir });
    const manager = createUpdateManager({
      db,
      dataDir,
      execPath: exePath,
      isExeRuntime: true,
      currentVersion: '1.0.0',
      minExeBytes: 1024,
      fetchFn: mockFetch,
      spawnFn: (cmd, args, opts) => {
        spawnCalls.push({ cmd, args, opts });
        return { unref() {} };
      },
      exitFn: (code) => exitCalls.push(code),
    });
    manager.setBeforeRestartHandler(async () => {
      beforeRestartCalled = true;
    });

    try {
      // 1. Mismatched SHA-256 must fail and remove staged .new file
      const badCheck = await manager.checkForUpdates({ repo: 'example-org/DescriptionStudio' });
      assert.equal(badCheck.has_update, true);
      assert.equal(badCheck.force_update, true);
      assert.equal(badCheck.latest_version, '1.1.0');
      assert.equal(badCheck.expected_sha256, badSha);

      await manager.startDownload({ repo: 'example-org/DescriptionStudio' });
      await manager.waitForDownload();
      const badState = manager.getState();
      assert.equal(badState.status, 'error');
      assert.match(badState.error, /SHA-256/);
      assert.equal(fs.existsSync(`${exePath}.new`), false);

      // 2. Valid SHA-256 download succeeds and stages .new
      shaText = `${goodSha}  DescriptionStudio.exe\n`;
      const goodCheck = await manager.checkForUpdates({ repo: 'example-org/DescriptionStudio' });
      assert.equal(goodCheck.expected_sha256, goodSha);

      await manager.startDownload({ repo: 'example-org/DescriptionStudio' });
      await manager.waitForDownload();
      const readyState = manager.getState();
      assert.equal(readyState.status, 'ready_to_apply');
      assert.equal(readyState.percent, 100);
      assert.equal(readyState.staged_sha256, goodSha);
      assert.equal(fs.existsSync(`${exePath}.new`), true);

      // 3. Apply creates VACUUM INTO backup, swaps .exe atomically, and schedules relaunch
      const applyRes = await manager.applyUpdate({ restartDelayMs: 20 });
      assert.equal(applyRes.ok, true);
      assert.equal(applyRes.restarting, true);
      assert.equal(fs.existsSync(applyRes.backup_path), true);
      assert.equal(listPreUpdateBackups(dataDir).length, 1);

      // Verify atomic swap contents
      assert.equal(fs.readFileSync(exePath).equals(newExeBuf), true);
      assert.equal(fs.readFileSync(`${exePath}.old`).equals(oldExeBuf), true);
      assert.equal(fs.existsSync(`${exePath}.new`), false);

      // Wait for scheduled restart callback
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal(beforeRestartCalled, true);
      assert.equal(spawnCalls.length, 1);
      assert.equal(spawnCalls[0].cmd, exePath);
      assert.deepEqual(spawnCalls[0].args, ['--after-update']);
      assert.deepEqual(exitCalls, [0]);

      // 4. Cleanup stale .old / .new files
      fs.writeFileSync(`${exePath}.new`, 'stale');
      cleanupStaleUpdateFiles(exePath);
      assert.equal(fs.existsSync(`${exePath}.old`), false);
      assert.equal(fs.existsSync(`${exePath}.new`), false);
    } finally {
      db.close();
    }
  });
});
