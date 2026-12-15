import { generateRandomBase64Url, hashPassword } from './crypto';
import type { Env } from './types';

const DEFAULT_ADMIN_USERNAME = 'vasanth';
const DEFAULT_ADMIN_DISPLAY = 'Vasanth';
const DEFAULT_ADMIN_PASS = 'vasanth@2008';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS vault_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    vault_name TEXT NOT NULL,
    anniversary_date TEXT,
    session_secret TEXT NOT NULL,
    token_version INTEGER NOT NULL DEFAULT 1,
    discreet_mode INTEGER NOT NULL DEFAULT 0,
    accent_theme TEXT NOT NULL DEFAULT 'rosewood',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'love' CHECK (role IN ('admin', 'love')),
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    token_version INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_username
    ON users (username)`,
  `CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    r2_key TEXT NOT NULL,
    thumb_key TEXT,
    media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'video')),
    mime_type TEXT NOT NULL,
    original_name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_sec REAL,
    title TEXT,
    caption TEXT,
    location TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    uploaded_by TEXT NOT NULL,
    uploaded_by_name TEXT NOT NULL DEFAULT 'Vault Member',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    captured_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_media_active_captured
    ON media (deleted_at, captured_at DESC, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_media_type
    ON media (deleted_at, media_type, captured_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_media_favorite
    ON media (deleted_at, is_favorite, captured_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_media_uploaded_by
    ON media (deleted_at, uploaded_by, captured_at DESC)`,
  `CREATE TABLE IF NOT EXISTS albums (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    cover_media_id TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS album_items (
    album_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (album_id, media_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_album_items_media
    ON album_items (media_id)`,
  `CREATE TABLE IF NOT EXISTS pending_uploads (
    upload_id TEXT PRIMARY KEY,
    media_id TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS auth_attempts (
    ip_hash TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    updated_at TEXT NOT NULL
  )`,
];

let schemaInitPromise: Promise<void> | null = null;

async function bootstrapDefaults(env: Env): Promise<void> {
  const db = env.DB;
  await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));

  // Upgrade guard if media table existed before uploaded_by_name column
  const cols = await db.prepare('PRAGMA table_info(media)').all<{ name: string }>();
  const hasUploaderName = cols.results.some((c) => c.name === 'uploaded_by_name');
  if (!hasUploaderName) {
    await db
      .prepare(
        `ALTER TABLE media ADD COLUMN uploaded_by_name TEXT NOT NULL DEFAULT 'Vault Member'`,
      )
      .run();
  }

  const now = new Date().toISOString();
  const configRow = await db
    .prepare('SELECT id FROM vault_config WHERE id = 1')
    .first<{ id: number }>();

  if (!configRow) {
    const secret = generateRandomBase64Url(32);
    await db
      .prepare(
        `INSERT OR IGNORE INTO vault_config (
          id, vault_name, anniversary_date, session_secret, token_version,
          discreet_mode, accent_theme, created_at, updated_at
        ) VALUES (1, 'Our Private Vault', NULL, ?, 1, 0, 'rosewood', ?, ?)`,
      )
      .bind(secret, now, now)
      .run();
  }

  const userCount = await db
    .prepare('SELECT COUNT(*) AS cnt FROM users')
    .first<{ cnt: number }>();

  if (!userCount || userCount.cnt === 0) {
    const seedPassword = env.ADMIN_SEED_PASSWORD?.trim() || DEFAULT_ADMIN_PASS;
    const { hash, salt } = await hashPassword(seedPassword);
    const adminId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT OR IGNORE INTO users (
          id, username, display_name, role, password_hash, password_salt,
          token_version, is_active, last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'admin', ?, ?, 1, 1, NULL, ?, ?)`,
      )
      .bind(
        adminId,
        DEFAULT_ADMIN_USERNAME,
        DEFAULT_ADMIN_DISPLAY,
        hash,
        salt,
        now,
        now,
      )
      .run();
  }
}

export async function ensureSchema(env: Env): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = bootstrapDefaults(env).catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  return schemaInitPromise;
}
