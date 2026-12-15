import { Hono } from 'hono';
import {
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
} from '../crypto';
import {
  clearAuthCookie,
  DEFAULT_SESSION_TTL_SEC,
  getSessionSecret,
  isAllowedAccentTheme,
  loadVaultConfig,
  normalizeUsername,
  REMEMBER_SESSION_TTL_SEC,
  requireAdmin,
  requireAuth,
  resolveSession,
  setAuthCookie,
  toPublicUser,
  toPublicVaultConfig,
} from '../helpers';
import { ensureSchema } from '../schema';
import type { Env, UserRow, WorkerVariables } from '../types';

const auth = new Hono<{ Bindings: Env; Variables: WorkerVariables }>();

const MAX_FAILED_ATTEMPTS = 6;
const LOCKOUT_SHORT_MS = 60 * 1000;
const LOCKOUT_LONG_MS = 5 * 60 * 1000;
const DUMMY_HASH = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const DUMMY_SALT = 'AAAAAAAAAAAAAAAAAAAAAA';

interface AuthAttemptRow {
  ip_hash: string;
  attempts: number;
  locked_until: string | null;
  updated_at: string;
}

async function getClientIpHash(req: Request): Promise<string> {
  const ip =
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local-dev';
  return sha256Hex(`vault-auth:${ip}`);
}

auth.get('/status', async (c) => {
  const { config, user, authenticated } = await resolveSession(c);
  return c.json({
    authenticated,
    user: authenticated && user ? toPublicUser(user) : null,
    vault: toPublicVaultConfig(config, authenticated),
  });
});

auth.post('/login', async (c) => {
  await ensureSchema(c.env);
  const config = await loadVaultConfig(c.env);

  const ipHash = await getClientIpHash(c.req.raw);
  const attemptRow = await c.env.DB.prepare(
    'SELECT * FROM auth_attempts WHERE ip_hash = ?',
  )
    .bind(ipHash)
    .first<AuthAttemptRow>();

  const nowMs = Date.now();
  if (attemptRow?.locked_until) {
    const lockUntilMs = Date.parse(attemptRow.locked_until);
    if (Number.isFinite(lockUntilMs) && lockUntilMs > nowMs) {
      const waitSec = Math.ceil((lockUntilMs - nowMs) / 1000);
      return c.json(
        { error: `Too many failed attempts. Try again in ${waitSec}s.` },
        429,
      );
    }
  }

  const body = await c.req.json<{
    username?: string;
    password?: string;
    rememberMe?: boolean;
  }>();

  const username = normalizeUsername(body.username || '');
  const password = body.password || '';
  const ttl = body.rememberMe ? REMEMBER_SESSION_TTL_SEC : DEFAULT_SESSION_TTL_SEC;

  if (!username || !password) {
    return c.json({ error: 'Username and password are required' }, 400);
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE username = ?')
    .bind(username)
    .first<UserRow>();

  let passwordOk = false;
  if (user) {
    passwordOk = await verifyPassword(
      password,
      user.password_hash,
      user.password_salt,
    );
  } else {
    // Constant-work verification against dummy hash to prevent user enumeration timing leaks
    await verifyPassword(password, DUMMY_HASH, DUMMY_SALT).catch(() => false);
  }

  if (!user || !passwordOk) {
    const nextAttempts = (attemptRow?.attempts ?? 0) + 1;
    let lockedUntil: string | null = null;
    if (nextAttempts >= MAX_FAILED_ATTEMPTS * 2) {
      lockedUntil = new Date(nowMs + LOCKOUT_LONG_MS).toISOString();
    } else if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
      lockedUntil = new Date(nowMs + LOCKOUT_SHORT_MS).toISOString();
    }
    const nowIso = new Date(nowMs).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO auth_attempts (ip_hash, attempts, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         attempts = excluded.attempts,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
    )
      .bind(ipHash, nextAttempts, lockedUntil, nowIso)
      .run();

    return c.json({ error: 'Invalid username or password' }, 401);
  }

  if (!user.is_active) {
    return c.json({ error: 'This account has been disabled by admin' }, 403);
  }

  const nowIso = new Date(nowMs).toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM auth_attempts WHERE ip_hash = ?').bind(ipHash),
    c.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(
      nowIso,
      user.id,
    ),
  ]);

  const secret = getSessionSecret(config, c.env);
  const token = await signSessionToken(
    {
      uid: user.id,
      v: user.token_version,
      gv: config.token_version,
      ttlSeconds: ttl,
    },
    secret,
  );
  setAuthCookie(c, token, ttl);

  return c.json({
    authenticated: true,
    user: toPublicUser(user),
    vault: toPublicVaultConfig(config, true),
  });
});

auth.post('/logout', (c) => {
  clearAuthCookie(c);
  return c.json({ ok: true });
});

auth.post('/password', requireAuth, async (c) => {
  const config = c.get('config')!;
  const user = c.get('user')!;
  const body = await c.req.json<{
    currentPassword?: string;
    newPassword?: string;
    signOutOtherDevices?: boolean;
  }>();

  const currentPassword = body.currentPassword || '';
  const newPassword = body.newPassword || '';

  if (newPassword.length < 6) {
    return c.json({ error: 'New password must be at least 6 characters' }, 400);
  }

  const valid = await verifyPassword(
    currentPassword,
    user.password_hash,
    user.password_salt,
  );
  if (!valid) {
    return c.json({ error: 'Current password is incorrect' }, 401);
  }

  const { hash, salt } = await hashPassword(newPassword);
  const nextVersion = body.signOutOtherDevices
    ? user.token_version + 1
    : user.token_version;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE users
     SET password_hash = ?, password_salt = ?, token_version = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(hash, salt, nextVersion, now, user.id)
    .run();

  const secret = getSessionSecret(config, c.env);
  const token = await signSessionToken(
    {
      uid: user.id,
      v: nextVersion,
      gv: config.token_version,
      ttlSeconds: REMEMBER_SESSION_TTL_SEC,
    },
    secret,
  );
  setAuthCookie(c, token, REMEMBER_SESSION_TTL_SEC);

  return c.json({ ok: true });
});

auth.patch('/settings', requireAuth, requireAdmin, async (c) => {
  const config = c.get('config')!;
  const body = await c.req.json<{
    vaultName?: string;
    anniversaryDate?: string | null;
    discreetMode?: boolean;
    accentTheme?: string;
  }>();

  const vaultName =
    body.vaultName !== undefined
      ? body.vaultName.trim().slice(0, 80) || config.vault_name
      : config.vault_name;
  const anniversaryDate =
    body.anniversaryDate !== undefined
      ? body.anniversaryDate?.trim() || null
      : config.anniversary_date;
  const discreetMode =
    body.discreetMode !== undefined ? (body.discreetMode ? 1 : 0) : config.discreet_mode;
  const accentTheme =
    body.accentTheme && isAllowedAccentTheme(body.accentTheme)
      ? body.accentTheme
      : config.accent_theme;

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE vault_config
     SET vault_name = ?, anniversary_date = ?, discreet_mode = ?, accent_theme = ?, updated_at = ?
     WHERE id = 1`,
  )
    .bind(vaultName, anniversaryDate, discreetMode, accentTheme, now)
    .run();

  const updated = await loadVaultConfig(c.env);
  return c.json({ vault: toPublicVaultConfig(updated, true) });
});

auth.post('/logout-all', requireAuth, requireAdmin, async (c) => {
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'UPDATE vault_config SET token_version = token_version + 1, updated_at = ? WHERE id = 1',
  )
    .bind(now)
    .run();
  clearAuthCookie(c);
  return c.json({ ok: true });
});

export default auth;
