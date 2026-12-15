import type { Context, Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type {
  AccentTheme,
  MediaItem,
  PublicUser,
  VaultPublicConfig,
} from '../shared/types';
import { verifySessionToken } from './crypto';
import { ensureSchema } from './schema';
import type { Env, UserRow, VaultConfigRow, WorkerVariables } from './types';

export const SESSION_COOKIE_NAME = 'vault_session';
export const DEFAULT_SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days
export const REMEMBER_SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

export type AppContext = Context<{ Bindings: Env; Variables: WorkerVariables }>;

export function getSessionSecret(config: VaultConfigRow, env: Env): string {
  return env.SESSION_SECRET?.trim() || config.session_secret;
}

export async function loadVaultConfig(env: Env): Promise<VaultConfigRow> {
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT * FROM vault_config WHERE id = 1')
    .first<VaultConfigRow>();
  if (!row) {
    throw new Error('Vault configuration missing');
  }
  return row;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
  };
}

export function toPublicVaultConfig(
  row: VaultConfigRow,
  authenticated: boolean,
): VaultPublicConfig {
  const hideDetails = Boolean(row.discreet_mode) && !authenticated;
  return {
    discreetMode: Boolean(row.discreet_mode),
    vaultName: hideDetails ? 'Private Sanctuary' : row.vault_name,
    anniversaryDate: hideDetails ? null : row.anniversary_date,
    accentTheme: (row.accent_theme || 'rosewood') as AccentTheme,
  };
}

export function setAuthCookie(
  c: AppContext,
  token: string,
  maxAgeSec: number,
): void {
  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps,
    maxAge: maxAgeSec,
  });
}

export function clearAuthCookie(c: AppContext): void {
  const isHttps = new URL(c.req.url).protocol === 'https:';
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps,
  });
}

export async function resolveSession(c: AppContext): Promise<{
  config: VaultConfigRow;
  user: UserRow | null;
  authenticated: boolean;
}> {
  const config = await loadVaultConfig(c.env);
  c.set('config', config);

  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    c.set('user', null);
    c.set('session', null);
    return { config, user: null, authenticated: false };
  }

  const secret = getSessionSecret(config, c.env);
  const payload = await verifySessionToken(token, secret);
  if (!payload || payload.gv !== config.token_version) {
    c.set('user', null);
    c.set('session', null);
    return { config, user: null, authenticated: false };
  }

  const user = await c.env.DB.prepare(
    'SELECT * FROM users WHERE id = ? AND is_active = 1',
  )
    .bind(payload.uid)
    .first<UserRow>();

  if (!user || user.token_version !== payload.v) {
    c.set('user', null);
    c.set('session', null);
    return { config, user: null, authenticated: false };
  }

  c.set('user', user);
  c.set('session', payload);
  return { config, user, authenticated: true };
}

export async function requireAuth(c: AppContext, next: Next): Promise<Response | void> {
  const { authenticated } = await resolveSession(c);
  if (!authenticated) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  await next();
}

export async function requireAdmin(c: AppContext, next: Next): Promise<Response | void> {
  const user = c.get('user');
  if (!user) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  if (user.role !== 'admin') {
    return c.json({ error: 'Admin access required' }, 403);
  }
  await next();
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{1,31}$/.test(username);
}

export function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() || 'memory';
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim();
  return cleaned.slice(0, 180) || 'memory';
}

export function toAsciiFilename(name: string): string {
  return name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download';
}

export function safeJsonTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
    }
  } catch {
    // Fallback if plain comma string
  }
  return raw
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20);
}

export interface MediaRow {
  id: string;
  r2_key: string;
  thumb_key: string | null;
  media_type: 'photo' | 'video';
  mime_type: string;
  original_name: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_sec: number | null;
  title: string | null;
  caption: string | null;
  location: string | null;
  tags: string;
  uploaded_by: string;
  uploaded_by_name: string;
  is_favorite: number;
  captured_at: string;
  created_at: string;
  deleted_at: string | null;
}

export function serializeMediaRow(row: MediaRow, albumIds: string[] = []): MediaItem {
  return {
    id: row.id,
    mediaType: row.media_type,
    mimeType: row.mime_type,
    originalName: row.original_name,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    durationSec: row.duration_sec,
    title: row.title,
    caption: row.caption,
    location: row.location,
    tags: safeJsonTags(row.tags),
    uploadedBy: row.uploaded_by,
    uploadedByName: row.uploaded_by_name || 'Vault Member',
    isFavorite: Boolean(row.is_favorite),
    hasThumb: Boolean(row.thumb_key),
    capturedAt: row.captured_at,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
    albumIds,
  };
}

export type ParsedRange =
  | { kind: 'full' }
  | { kind: 'invalid' }
  | { kind: 'range'; offset: number; length?: number; suffix?: number };

export function parseHttpRangeHeader(rangeHeader: string | undefined): ParsedRange {
  if (!rangeHeader) return { kind: 'full' };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return { kind: 'invalid' };

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return { kind: 'invalid' };

  if (!startStr && endStr) {
    const suffix = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return { kind: 'invalid' };
    return { kind: 'range', offset: 0, suffix };
  }

  const start = Number.parseInt(startStr, 10);
  if (!Number.isFinite(start) || start < 0) return { kind: 'invalid' };

  if (!endStr) {
    return { kind: 'range', offset: start };
  }

  const end = Number.parseInt(endStr, 10);
  if (!Number.isFinite(end) || end < start) return { kind: 'invalid' };

  return { kind: 'range', offset: start, length: end - start + 1 };
}

export function isAllowedAccentTheme(value: string): value is AccentTheme {
  return (
    value === 'rosewood' ||
    value === 'champagne' ||
    value === 'midnight' ||
    value === 'sage'
  );
}
