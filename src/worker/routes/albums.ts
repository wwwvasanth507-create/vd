import { Hono } from 'hono';
import type { AlbumItem } from '../../shared/types';
import { requireAuth } from '../helpers';
import type { Env, WorkerVariables } from '../types';

const albums = new Hono<{ Bindings: Env; Variables: WorkerVariables }>();

albums.use('*', requireAuth);

interface AlbumQueryRow {
  id: string;
  name: string;
  description: string | null;
  cover_media_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  media_count: number;
  fallback_cover_id: string | null;
  cover_has_thumb: number | null;
}

function mapAlbumRow(row: AlbumQueryRow): AlbumItem {
  const effectiveCover = row.cover_media_id || row.fallback_cover_id || null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    coverMediaId: effectiveCover,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mediaCount: row.media_count ?? 0,
    coverHasThumb: Boolean(row.cover_has_thumb),
  };
}

const ALBUM_SELECT_SQL = `
  SELECT
    a.id,
    a.name,
    a.description,
    a.cover_media_id,
    a.created_by,
    a.created_at,
    a.updated_at,
    COUNT(m.id) AS media_count,
    (
      SELECT m2.id
      FROM album_items ai2
      JOIN media m2 ON m2.id = ai2.media_id
      WHERE ai2.album_id = a.id AND m2.deleted_at IS NULL
      ORDER BY m2.captured_at DESC, m2.created_at DESC
      LIMIT 1
    ) AS fallback_cover_id,
    (
      SELECT CASE WHEN m3.thumb_key IS NOT NULL OR m3.media_type = 'photo' THEN 1 ELSE 0 END
      FROM media m3
      WHERE m3.id = COALESCE(
        a.cover_media_id,
        (
          SELECT m4.id
          FROM album_items ai4
          JOIN media m4 ON m4.id = ai4.media_id
          WHERE ai4.album_id = a.id AND m4.deleted_at IS NULL
          ORDER BY m4.captured_at DESC, m4.created_at DESC
          LIMIT 1
        )
      )
      LIMIT 1
    ) AS cover_has_thumb
  FROM albums a
  LEFT JOIN album_items ai ON ai.album_id = a.id
  LEFT JOIN media m ON m.id = ai.media_id AND m.deleted_at IS NULL
`;

albums.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `${ALBUM_SELECT_SQL} GROUP BY a.id ORDER BY a.updated_at DESC`,
  ).all<AlbumQueryRow>();

  return c.json({ albums: results.map(mapAlbumRow) });
});

albums.post('/', async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json<{
    name?: string;
    description?: string | null;
    mediaIds?: string[];
  }>();

  const name = (body.name || '').trim().slice(0, 80);
  if (!name) {
    return c.json({ error: 'Album name is required' }, 400);
  }

  const description = body.description?.trim().slice(0, 400) || null;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const mediaIds = Array.from(new Set(body.mediaIds || [])).filter(Boolean).slice(0, 200);

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO albums (id, name, description, cover_media_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, name, description, mediaIds[0] ?? null, user.id, now, now),
  ];

  for (const mediaId of mediaIds) {
    statements.push(
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO album_items (album_id, media_id, added_at) VALUES (?, ?, ?)`,
      ).bind(id, mediaId, now),
    );
  }

  await c.env.DB.batch(statements);

  const created = await c.env.DB.prepare(
    `${ALBUM_SELECT_SQL} WHERE a.id = ? GROUP BY a.id`,
  )
    .bind(id)
    .first<AlbumQueryRow>();

  return c.json({ album: mapAlbumRow(created!) }, 201);
});

albums.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM albums WHERE id = ?')
    .bind(id)
    .first<{
      id: string;
      name: string;
      description: string | null;
      cover_media_id: string | null;
    }>();

  if (!existing) {
    return c.json({ error: 'Album not found' }, 404);
  }

  const body = await c.req.json<{
    name?: string;
    description?: string | null;
    coverMediaId?: string | null;
  }>();

  const name =
    body.name !== undefined
      ? body.name.trim().slice(0, 80) || existing.name
      : existing.name;
  const description =
    body.description !== undefined
      ? body.description?.trim().slice(0, 400) || null
      : existing.description;
  const coverMediaId =
    body.coverMediaId !== undefined ? body.coverMediaId : existing.cover_media_id;

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE albums SET name = ?, description = ?, cover_media_id = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(name, description, coverMediaId, now, id)
    .run();

  const updated = await c.env.DB.prepare(
    `${ALBUM_SELECT_SQL} WHERE a.id = ? GROUP BY a.id`,
  )
    .bind(id)
    .first<AlbumQueryRow>();

  return c.json({ album: mapAlbumRow(updated!) });
});

albums.delete('/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM album_items WHERE album_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM albums WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

export default albums;
