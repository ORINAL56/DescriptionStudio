import fs from 'node:fs';
import path from 'node:path';
import sea from 'node:sea';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

function resolveRootDir() {
  try {
    if (sea && typeof sea.isSea === 'function' && sea.isSea()) {
      return path.dirname(process.execPath);
    }
  } catch {
    // ignore outside SEA runtime
  }
  if (typeof import.meta?.url === 'string' && import.meta.url) {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  }
  return process.cwd();
}

export const ROOT_DIR = resolveRootDir();

/**
 * Initialize SQLite database using built-in node:sqlite and ensure all tables/indexes exist.
 * @param {string} [customDbPath]
 * @returns {DatabaseSync}
 */
export function initDatabase(customDbPath) {
  const dbPath = customDbPath || process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'fb_descriptions.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      folder_name TEXT UNIQUE NOT NULL,
      cta_key TEXT DEFAULT '',
      name TEXT NOT NULL,
      tagline TEXT DEFAULT '',
      brand_tone TEXT DEFAULT '',
      brand_description TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      line_id TEXT DEFAULT '',
      line_url TEXT DEFAULT '',
      website TEXT DEFAULT '',
      facebook_url TEXT DEFAULT '',
      address TEXT DEFAULT '',
      footer_text TEXT DEFAULT '',
      default_hashtags_json TEXT DEFAULT '[]',
      accent_color TEXT DEFAULT '#2563EB',
      is_active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cta_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      cta_key TEXT DEFAULT '',
      name TEXT NOT NULL,
      headline TEXT DEFAULT '',
      body_template TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      normalized_name TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      default_page_id INTEGER REFERENCES pages(id) ON DELETE SET NULL,
      category TEXT DEFAULT '',
      base_details TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS descriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      page_id INTEGER NOT NULL REFERENCES pages(id),
      cta_profile_id INTEGER REFERENCES cta_profiles(id) ON DELETE SET NULL,
      header TEXT NOT NULL,
      product_details TEXT DEFAULT '',
      angle TEXT DEFAULT '',
      category TEXT DEFAULT '',
      content TEXT NOT NULL,
      sections_json TEXT DEFAULT '{}',
      hashtags_json TEXT DEFAULT '[]',
      uniqueness_score REAL DEFAULT 100,
      status TEXT NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Ready','Published')),
      txt_filename TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id),
      page_id INTEGER NOT NULL REFERENCES pages(id),
      description_id INTEGER REFERENCES descriptions(id) ON DELETE SET NULL,
      header TEXT NOT NULL,
      description_text TEXT NOT NULL,
      body_only_text TEXT NOT NULL,
      angle TEXT DEFAULT '',
      angle_summary TEXT DEFAULT '',
      highlights_summary TEXT DEFAULT '',
      audience_summary TEXT DEFAULT '',
      similarity_score REAL DEFAULT 0,
      ai_provider TEXT DEFAULT 'demo',
      ai_model TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS planner_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description_id INTEGER REFERENCES descriptions(id) ON DELETE SET NULL,
      product_id INTEGER NOT NULL REFERENCES products(id),
      page_id INTEGER NOT NULL REFERENCES pages(id),
      header TEXT NOT NULL,
      description_text TEXT NOT NULL,
      planned_date TEXT DEFAULT NULL,
      planned_time TEXT DEFAULT '',
      published_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'Planned' CHECK(status IN ('Draft','Planned','Scheduled','Published')),
      image_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_cta_page ON cta_profiles(page_id);
    CREATE INDEX IF NOT EXISTS idx_desc_page_status ON descriptions(page_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_desc_product ON descriptions(product_id);
    CREATE INDEX IF NOT EXISTS idx_history_product ON content_history(product_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_history_page ON content_history(page_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_planner_date ON planner_posts(planned_date);
    CREATE INDEX IF NOT EXISTS idx_planner_page_product ON planner_posts(page_id, product_id, planned_date);
    CREATE INDEX IF NOT EXISTS idx_planner_desc ON planner_posts(description_id);
  `);

  // Safe schema migration for existing DBs without cta_key or planner schedule columns
  const pageCols = db.prepare('PRAGMA table_info(pages)').all().map((c) => c.name);
  if (!pageCols.includes('cta_key')) {
    db.exec("ALTER TABLE pages ADD COLUMN cta_key TEXT DEFAULT '';");
  }
  const ctaCols = db.prepare('PRAGMA table_info(cta_profiles)').all().map((c) => c.name);
  if (!ctaCols.includes('cta_key')) {
    db.exec("ALTER TABLE cta_profiles ADD COLUMN cta_key TEXT DEFAULT '';");
  }
  const descCols = db.prepare('PRAGMA table_info(descriptions)').all().map((c) => c.name);
  if (!descCols.includes('planned_date')) {
    db.exec('ALTER TABLE descriptions ADD COLUMN planned_date TEXT DEFAULT NULL;');
  }
  if (!descCols.includes('planned_time')) {
    db.exec("ALTER TABLE descriptions ADD COLUMN planned_time TEXT DEFAULT '';");
  }
  if (!descCols.includes('published_at')) {
    db.exec('ALTER TABLE descriptions ADD COLUMN published_at TEXT DEFAULT NULL;');
  }

  // Safe schema migrations for Facebook Page & YouTube auto-publishing credentials
  const pageColsAfter = db.prepare('PRAGMA table_info(pages)').all().map((c) => c.name);
  const newPageCols = [
    ['fb_page_id', "TEXT DEFAULT ''"],
    ['fb_page_access_token', "TEXT DEFAULT ''"],
    ['yt_channel_name', "TEXT DEFAULT ''"],
    ['yt_client_id', "TEXT DEFAULT ''"],
    ['yt_client_secret', "TEXT DEFAULT ''"],
    ['yt_refresh_token', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of newPageCols) {
    if (!pageColsAfter.includes(col)) {
      db.exec(`ALTER TABLE pages ADD COLUMN ${col} ${def};`);
    }
  }

  // Safe schema migrations for multi-media & platform publishing fields on planner_posts
  const plannerCols = db.prepare('PRAGMA table_info(planner_posts)').all().map((c) => c.name);
  const newPlannerCols = [
    ['media_type', "TEXT DEFAULT 'text'"],
    ['media_items_json', "TEXT DEFAULT '[]'"],
    ['target_platforms_json', `TEXT DEFAULT '["facebook"]'`],
    ['yt_title', "TEXT DEFAULT ''"],
    ['yt_privacy', "TEXT DEFAULT 'public'"],
    ['yt_is_shorts', 'INTEGER DEFAULT 0'],
    ['publish_results_json', "TEXT DEFAULT '{}'"],
  ];
  for (const [col, def] of newPlannerCols) {
    if (!plannerCols.includes(col)) {
      db.exec(`ALTER TABLE planner_posts ADD COLUMN ${col} ${def};`);
    }
  }

  return db;
}

/**
 * Safely parse a JSON column string with fallback.
 * @template T
 * @param {string | null | undefined} value
 * @param {T} fallback
 * @returns {T}
 */
export function safeJsonParse(value, fallback) {
  if (!value || typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

/**
 * Convert SQLite insert result rowid (may be BigInt) to safe Number.
 * @param {{ lastInsertRowid: number | bigint }} result
 * @returns {number}
 */
export function getInsertId(result) {
  return Number(result.lastInsertRowid);
}
