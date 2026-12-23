import fs from 'node:fs';
import path from 'node:path';
import sea from 'node:sea';
import { fileURLToPath } from 'node:url';

function detectSeaRuntime() {
  try {
    return Boolean(sea && typeof sea.isSea === 'function' && sea.isSea());
  } catch {
    return false;
  }
}

export const IS_SEA_RUNTIME = detectSeaRuntime();

function readPackageMeta() {
  if (IS_SEA_RUNTIME) return null;
  try {
    const dir =
      typeof import.meta?.url === 'string' && import.meta.url
        ? path.dirname(fileURLToPath(import.meta.url))
        : process.cwd();
    const pkgPath = path.resolve(dir, '..', 'package.json');
    if (fs.existsSync(pkgPath)) {
      return JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    }
  } catch {
    // ignore fallback errors
  }
  return null;
}

const pkgMeta = readPackageMeta();

export const APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
    ? __APP_VERSION__
    : pkgMeta?.version || '1.0.0';

export const DEFAULT_UPDATE_REPO =
  typeof __DEFAULT_UPDATE_REPO__ !== 'undefined'
    ? __DEFAULT_UPDATE_REPO__
    : pkgMeta?.descriptionstudio?.updateRepo || '';
