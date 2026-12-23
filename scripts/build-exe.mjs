import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { generateIcons } from './generate-icon.mjs';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const BUILD_DIR = path.join(ROOT, 'build');
const RELEASE_DIR = path.join(ROOT, 'release');
const CLIENT_DIST_DIR = path.join(ROOT, 'client', 'dist');
const OUTPUT_EXE = path.join(RELEASE_DIR, 'DescriptionStudio.exe');

function collectFilesRecursive(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      results.push({ rel, full });
    }
  }
  return results;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retry a file operation when Windows Defender / indexer briefly holds a lock on a newly written .exe.
 */
async function retryOnLock(fn, maxAttempts = 5, baseDelayMs = 700) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || '');
      const isTransientLock =
        err?.code === 'EBUSY' ||
        err?.code === 'EPERM' ||
        err?.code === 'EACCES' ||
        /unable to commit changes/i.test(msg);
      if (!isTransientLock || attempt === maxAttempts) {
        throw err;
      }
      await sleep(attempt * baseDelayMs);
    }
  }
  throw lastErr;
}

/**
 * Patch ONLY the 2-byte PE32+ Subsystem field in-place from CUI (3 = Console) to GUI (2 = Windows GUI)
 * so launching the .exe NEVER pops up a black CMD/console window.
 */
function patchPeSubsystemToGui(exePath) {
  const fd = fs.openSync(exePath, 'r+');
  try {
    const mzBuf = Buffer.alloc(64);
    fs.readSync(fd, mzBuf, 0, 64, 0);
    if (mzBuf[0] !== 0x4d || mzBuf[1] !== 0x5a) {
      throw new Error('Invalid PE header: missing MZ signature');
    }
    const peOffset = mzBuf.readUInt32LE(0x3c);

    const peSigBuf = Buffer.alloc(4);
    fs.readSync(fd, peSigBuf, 0, 4, peOffset);
    if (
      peSigBuf[0] !== 0x50 ||
      peSigBuf[1] !== 0x45 ||
      peSigBuf[2] !== 0x00 ||
      peSigBuf[3] !== 0x00
    ) {
      throw new Error('Invalid PE header: missing PE\\0\\0 signature');
    }

    const optionalHeaderOffset = peOffset + 24;
    const magicBuf = Buffer.alloc(2);
    fs.readSync(fd, magicBuf, 0, 2, optionalHeaderOffset);
    const magic = magicBuf.readUInt16LE(0);
    if (magic !== 0x20b && magic !== 0x10b) {
      throw new Error(`Unsupported PE Optional Header magic: 0x${magic.toString(16)}`);
    }

    const subsystemOffset = optionalHeaderOffset + 68;
    const subBuf = Buffer.alloc(2);
    fs.readSync(fd, subBuf, 0, 2, subsystemOffset);
    const currentSubsystem = subBuf.readUInt16LE(0);
    if (currentSubsystem !== 2) {
      const outBuf = Buffer.alloc(2);
      outBuf.writeUInt16LE(2, 0); // IMAGE_SUBSYSTEM_WINDOWS_GUI
      fs.writeSync(fd, outBuf, 0, 2, subsystemOffset);
    }
    return { before: currentSubsystem, after: 2 };
  } finally {
    fs.closeSync(fd);
  }
}

async function main() {
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(RELEASE_DIR, { recursive: true });

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const appVersion = String(pkg.version || '1.0.0').trim();
  const defaultUpdateRepo = String(pkg.descriptionstudio?.updateRepo || '').trim();

  console.log(`Building DescriptionStudio v${appVersion}...`);
  console.log('1/6 Generating custom app icon (.ico + favicon)...');
  const { icoPath } = generateIcons();

  console.log('2/6 Building frontend (Vite production bundle)...');
  execFileSync(process.execPath, [path.join(ROOT, 'client', 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
    cwd: path.join(ROOT, 'client'),
    stdio: 'inherit',
  });

  console.log('3/6 Bundling desktop backend (esbuild -> build/server.cjs)...');
  const esbuild = require(path.join(ROOT, 'client', 'node_modules', 'esbuild'));
  const bundlePath = path.join(BUILD_DIR, 'server.cjs');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'server', 'desktop.js')],
    outfile: bundlePath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['node:*'],
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __DEFAULT_UPDATE_REPO__: JSON.stringify(defaultUpdateRepo),
    },
    logLevel: 'info',
  });

  console.log('4/6 Creating Node SEA config & embedding frontend assets...');
  const distFiles = collectFilesRecursive(CLIENT_DIST_DIR);
  const assets = {};
  for (const file of distFiles) {
    assets[`client/${file.rel}`] = file.full;
  }

  const seaConfigPath = path.join(BUILD_DIR, 'sea-config.json');
  fs.writeFileSync(
    seaConfigPath,
    JSON.stringify(
      {
        main: bundlePath,
        mainFormat: 'commonjs',
        output: OUTPUT_EXE,
        disableExperimentalSEAWarning: true,
        assets,
      },
      null,
      2,
    ),
    'utf8',
  );

  if (fs.existsSync(OUTPUT_EXE)) {
    fs.unlinkSync(OUTPUT_EXE);
  }

  console.log('5/6 Building standalone executable via Node SEA (--build-sea)...');
  execFileSync(process.execPath, ['--build-sea', seaConfigPath], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  console.log('6/6 Applying custom icon, Windows metadata, and GUI subsystem (no CMD window)...');
  await sleep(500);
  const rceditMod = await import('rcedit');
  const rcedit = rceditMod.rcedit || rceditMod.default;
  const rceditOpts = {
    icon: icoPath,
    'version-string': {
      ProductName: 'DescriptionStudio',
      FileDescription: 'DescriptionStudio — Facebook Post Generator & Content Planner',
      CompanyName: 'DescriptionStudio',
      InternalName: 'DescriptionStudio',
      OriginalFilename: 'DescriptionStudio.exe',
    },
    'file-version': appVersion,
    'product-version': appVersion,
  };
  await retryOnLock(() => rcedit(OUTPUT_EXE, rceditOpts));

  await sleep(400);
  const sub = await retryOnLock(() => patchPeSubsystemToGui(OUTPUT_EXE));
  const stat = fs.statSync(OUTPUT_EXE);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(1);

  const exeSha256 = await new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(OUTPUT_EXE);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });

  const shaSumsPath = path.join(RELEASE_DIR, 'SHA256SUMS.txt');
  fs.writeFileSync(shaSumsPath, `${exeSha256}  DescriptionStudio.exe\n`, 'utf8');

  const latestJsonPath = path.join(RELEASE_DIR, 'latest.json');
  fs.writeFileSync(
    latestJsonPath,
    JSON.stringify(
      {
        app: 'descriptionstudio',
        version: appVersion,
        file: 'DescriptionStudio.exe',
        size: stat.size,
        sha256: exeSha256,
        built_at: new Date().toISOString(),
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`\nSUCCESS! Built ${OUTPUT_EXE}`);
  console.log(`- Version: v${appVersion}`);
  console.log(`- Size: ${sizeMb} MB`);
  console.log(`- SHA-256: ${exeSha256}`);
  console.log(`- Embedded frontend assets: ${distFiles.length} files`);
  console.log(`- Checksum files: SHA256SUMS.txt, latest.json`);
  console.log(`- PE Subsystem patched: ${sub.before} (Console) -> ${sub.after} (Windows GUI, no CMD window)`);
}

main().catch((err) => {
  console.error('Build EXE failed:', err);
  process.exit(1);
});
