-- Vault configuration (single row id = 1)
CREATE TABLE IF NOT EXISTS vault_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  vault_name TEXT NOT NULL,
  anniversary_date TEXT,
  session_secret TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1,
  discreet_mode INTEGER NOT NULL DEFAULT 0,
  accent_theme TEXT NOT NULL DEFAULT 'rosewood',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Users (Admin 'vasanth' + unlimited Love IDs)
CREATE TABLE IF NOT EXISTS users (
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
);

CREATE INDEX IF NOT EXISTS idx_users_username
  ON users (username);

-- Photos & Videos metadata (files stored in R2)
CREATE TABLE IF NOT EXISTS media (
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
);

CREATE INDEX IF NOT EXISTS idx_media_active_captured
  ON media (deleted_at, captured_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_type
  ON media (deleted_at, media_type, captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_favorite
  ON media (deleted_at, is_favorite, captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_uploaded_by
  ON media (deleted_at, uploaded_by, captured_at DESC);

-- Albums / Collections
CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  cover_media_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Many-to-many album <-> media mapping
CREATE TABLE IF NOT EXISTS album_items (
  album_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (album_id, media_id)
);

CREATE INDEX IF NOT EXISTS idx_album_items_media
  ON album_items (media_id);

-- Pending R2 multipart uploads tracking
CREATE TABLE IF NOT EXISTS pending_uploads (
  upload_id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Auth rate-limiting / brute-force protection
CREATE TABLE IF NOT EXISTS auth_attempts (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);
