import { Hono } from 'hono';
import type { AdminUserSummary, UserRole } from '../../shared/types';
import { hashPassword, signSessionToken } from '../crypto';
import {
  getSessionSecret,
  isValidUsername,
  normalizeUsername,
  REMEMBER_SESSION_TTL_SEC,
  requireAdmin,
  requireAuth,
  setAuthCookie,
} from '../helpers';
import type { Env, UserRow, WorkerVariables } from '../types';

const users = new Hono<{ Bindings: Env; Variables: WorkerVariables }>();

users.use('*', requireAuth);
users.use('*', requireAdmin);

interface UserWithCountRow extends UserRow {
  media_count: number;
}

function serializeAdminUser(row: UserWithCountRow): AdminUserSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    isActive: Boolean(row.is_active),
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mediaCount: row.media_count ?? 0,
  };
}

const USER_SELECT_SQL = `
  SELECT
    u.*,
    COUNT(m.id) AS media_count
  FROM users u
  LEFT JOIN media m ON m.uploaded_by = u.id AND m.deleted_at IS NULL
`;

users.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `${USER_SELECT_SQL} GROUP BY u.id ORDER BY CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END, u.created_at ASC`,
  ).all<UserWithCountRow>();

  return c.json({ users: results.map(serializeAdminUser) });
});

users.post('/', async (c) => {
  const body = await c.req.json<{
    username?: string;
    displayName?: string;
    password?: string;
    role?: UserRole;
  }>();

  const username = normalizeUsername(body.username || '');
  const displayName = (body.displayName || '').trim().slice(0, 40);
  const password = body.password || '';
  const role: UserRole = body.role === 'admin' ? 'admin' : 'love';

  if (!isValidUsername(username)) {
    return c.json(
      {
        error:
          'Username must be 2-32 characters (letters, numbers, ., _, - only)',
      },
      400,
    );
  }
  if (!displayName) {
    return c.json({ error: 'Display name is required' }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters' }, 400);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM users WHERE username = ?',
  )
    .bind(username)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: `Username "${username}" is already taken` }, 409);
  }

  const id = crypto.randomUUID();
  const { hash, salt } = await hashPassword(password);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO users (
      id, username, display_name, role, password_hash, password_salt,
      token_version, is_active, last_login_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, NULL, ?, ?)`,
  )
    .bind(id, username, displayName, role, hash, salt, now, now)
    .run();

  const created = await c.env.DB.prepare(
    `${USER_SELECT_SQL} WHERE u.id = ? GROUP BY u.id`,
  )
    .bind(id)
    .first<UserWithCountRow>();

  return c.json({ user: serializeAdminUser(created!) }, 201);
});

users.patch('/:id', async (c) => {
  const currentUser = c.get('user')!;
  const targetId = c.req.param('id');

  const existing = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();
  if (!existing) {
    return c.json({ error: 'User ID not found' }, 404);
  }

  const body = await c.req.json<{
    displayName?: string;
    isActive?: boolean;
    role?: UserRole;
  }>();

  if (targetId === currentUser.id) {
    if (body.isActive === false) {
      return c.json({ error: 'You cannot disable your own admin account' }, 400);
    }
    if (body.role === 'love') {
      return c.json({ error: 'You cannot demote your own admin role' }, 400);
    }
  }

  const displayName =
    body.displayName !== undefined
      ? body.displayName.trim().slice(0, 40) || existing.display_name
      : existing.display_name;
  const isActive =
    body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;
  const role: UserRole =
    body.role === 'admin' || body.role === 'love' ? body.role : existing.role;

  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE users SET display_name = ?, is_active = ?, role = ?, updated_at = ? WHERE id = ?`,
    ).bind(displayName, isActive, role, now, targetId),
  ];

  if (displayName !== existing.display_name) {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE media SET uploaded_by_name = ? WHERE uploaded_by = ?`,
      ).bind(displayName, targetId),
    );
  }

  await c.env.DB.batch(stmts);

  const updated = await c.env.DB.prepare(
    `${USER_SELECT_SQL} WHERE u.id = ? GROUP BY u.id`,
  )
    .bind(targetId)
    .first<UserWithCountRow>();

  return c.json({ user: serializeAdminUser(updated!) });
});

users.post('/:id/password', async (c) => {
  const config = c.get('config')!;
  const currentUser = c.get('user')!;
  const targetId = c.req.param('id');

  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();
  if (!target) {
    return c.json({ error: 'User ID not found' }, 404);
  }

  const body = await c.req.json<{
    newPassword?: string;
    signOutDevices?: boolean;
  }>();

  const newPassword = body.newPassword || '';
  if (newPassword.length < 6) {
    return c.json({ error: 'New password must be at least 6 characters' }, 400);
  }

  const { hash, salt } = await hashPassword(newPassword);
  const bumpVersion = body.signOutDevices !== false;
  const nextVersion = bumpVersion ? target.token_version + 1 : target.token_version;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE users
     SET password_hash = ?, password_salt = ?, token_version = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(hash, salt, nextVersion, now, targetId)
    .run();

  // Keep admin logged in if they changed their own password via admin panel
  if (targetId === currentUser.id) {
    const secret = getSessionSecret(config, c.env);
    const token = await signSessionToken(
      {
        uid: currentUser.id,
        v: nextVersion,
        gv: config.token_version,
        ttlSeconds: REMEMBER_SESSION_TTL_SEC,
      },
      secret,
    );
    setAuthCookie(c, token, REMEMBER_SESSION_TTL_SEC);
  }

  return c.json({ ok: true });
});

users.delete('/:id', async (c) => {
  const currentUser = c.get('user')!;
  const targetId = c.req.param('id');

  if (targetId === currentUser.id) {
    return c.json({ error: 'You cannot delete your own admin ID' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'User ID not found' }, 404);
  }

  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run();
  return c.json({ ok: true });
});

export default users;
