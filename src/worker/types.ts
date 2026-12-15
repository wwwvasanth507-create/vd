import type { AccentTheme, UserRole } from '../shared/types';

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  SESSION_SECRET?: string;
  ADMIN_SEED_PASSWORD?: string;
}

export interface VaultConfigRow {
  id: number;
  vault_name: string;
  anniversary_date: string | null;
  session_secret: string;
  token_version: number;
  discreet_mode: number;
  accent_theme: AccentTheme;
  created_at: string;
  updated_at: string;
}

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  password_hash: string;
  password_salt: string;
  token_version: number;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionPayload {
  uid: string;
  v: number;
  gv: number;
  exp: number;
}

export interface WorkerVariables {
  config: VaultConfigRow | null;
  user: UserRow | null;
  session: SessionPayload | null;
}
