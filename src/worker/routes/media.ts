import { Hono } from 'hono';
import type { MediaItem, UploaderOption, VaultStats } from '../../shared/types';
import {
  type MediaRow,
  parseHttpRangeHeader,
  requireAdmin,
  requireAuth,
  safeJsonTags,
  sanitizeFilename,
  serializeMediaRow,
  toAsciiFilename,
} from '../helpers';
import type { Env, WorkerVariables } from '../types';

const media = new Hono<{ Bindings: Env; Variables: WorkerVariables }>();

media.use('*', requireAuth);

const PHOTO_EXTS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'avif',
  'heic',
  'heif',
  'bmp',
  'tiff',
  'tif',
]);

const VIDEO_EXTS = new Set([
  'mp4',
  'mov',
  'webm',
  'm4v',
  'mkv',
  'avi',
  '3gp',
  'ogv',
  'mpeg',
  'mpg',
]);

function resolveMediaDescriptor(
  mimeType: string,
  fileName: string,
): { mediaType: 'photo' | 'video'; mimeType: string } | null {
  const lowerMime = (mimeType || '').toLowerCase().trim();
  const ext = fileName.split('.').pop()?.toLowerCase() || '';

  if (lowerMime.startsWith('image/') && lowerMime !== 'image/svg+xml') {
    return { mediaType: 'photo', mimeType: lowerMime };
  }
  if (lowerMime.startsWith('video/')) {
    return { mediaType: 'video', mimeType: lowerMime };
  }
  if (PHOTO_EXTS.has(ext)) {
    const fallback = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    return { mediaType: 'photo', mimeType: lowerMime || fallback };
  }
  if (VIDEO_EXTS.has(ext)) {
    const fallback = ext === 'mov' ? 'video/quicktime' : `video/${ext}`;
    return { mediaType: 'video', mimeType: lowerMime || fallback };
  }
  return null;
}

function parseOptionalInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number.parseInt(String(val), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseOptionalFloat(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number.parseFloat(String(val));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function fetchAlbumIdsForMedia(
  db: D1Database,
  mediaIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (mediaIds.length === 0) return map;

  const placeholders = mediaIds.map(() => '?').join(',');
  const { results } = await db
    .prepare(
      `SELECT album_id, media_id FROM album_items WHERE media_id IN (${placeholders})`,
    )
    .bind(...mediaIds)
    .all<{ album_id: string; media_id: string }>();

  for (const row of results) {
    const list = map.get(row.media_id);
    if (list) {
      list.push(row.album_id);
    } else {
      map.set(row.media_id, [row.album_id]);
    }
  }
  return map;
}

async function permanentlyDeleteMediaRows(
  db: D1Database,
  bucket: R2Bucket,
  rows: Array<{ id: string; r2_key: string; thumb_key: string | null }>,
): Promise<number> {
  if (rows.length === 0) return 0;

  const keysToDelete: string[] = [];
  const ids: string[] = [];
  for (const row of rows) {
    ids.push(row.id);
    keysToDelete.push(row.r2_key);
    if (row.thumb_key) keysToDelete.push(row.thumb_key);
  }

  for (let i = 0; i < keysToDelete.length; i += 500) {
    await bucket.delete(keysToDelete.slice(i, i + 500));
  }

  const placeholders = ids.map(() => '?').join(',');
  await db.batch([
    db
      .prepare(`DELETE FROM album_items WHERE media_id IN (${placeholders})`)
      .bind(...ids),
    db
      .prepare(
        `UPDATE albums SET cover_media_id = NULL WHERE cover_media_id IN (${placeholders})`,
      )
      .bind(...ids),
    db.prepare(`DELETE FROM media WHERE id IN (${placeholders})`).bind(...ids),
  ]);

  return rows.length;
}

media.get('/stats', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT
      COUNT(CASE WHEN deleted_at IS NULL THEN 1 END) AS total_count,
      COUNT(CASE WHEN deleted_at IS NULL AND media_type = 'photo' THEN 1 END) AS photo_count,
      COUNT(CASE WHEN deleted_at IS NULL AND media_type = 'video' THEN 1 END) AS video_count,
      COUNT(CASE WHEN deleted_at IS NULL AND is_favorite = 1 THEN 1 END) AS favorite_count,
      COUNT(CASE WHEN deleted_at IS NOT NULL THEN 1 END) AS trash_count,
      COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN size_bytes ELSE 0 END), 0) AS total_bytes,
      COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN size_bytes ELSE 0 END), 0) AS trash_bytes
     FROM media`,
  ).first<{
    total_count: number;
    photo_count: number;
    video_count: number;
    favorite_count: number;
    trash_count: number;
    total_bytes: number;
    trash_bytes: number;
  }>();

  const albumRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS album_count FROM albums',
  ).first<{ album_count: number }>();

  const stats: VaultStats = {
    totalCount: row?.total_count ?? 0,
    photoCount: row?.photo_count ?? 0,
    videoCount: row?.video_count ?? 0,
    favoriteCount: row?.favorite_count ?? 0,
    trashCount: row?.trash_count ?? 0,
    totalBytes: row?.total_bytes ?? 0,
    trashBytes: row?.trash_bytes ?? 0,
    albumCount: albumRow?.album_count ?? 0,
  };

  return c.json(stats);
});

media.get('/uploaders', async (c) => {
  const user = c.get('user')!;
  const { results } = await c.env.DB.prepare(
    `SELECT uploaded_by AS id, MAX(uploaded_by_name) AS name
     FROM media
     WHERE deleted_at IS NULL
     GROUP BY uploaded_by
     ORDER BY name ASC`,
  ).all<UploaderOption>();

  const map = new Map<string, UploaderOption>();
  map.set(user.id, { id: user.id, name: user.display_name });
  for (const row of results) {
    if (row.id) {
      map.set(row.id, { id: row.id, name: row.name || 'Vault Member' });
    }
  }

  return c.json({ uploaders: Array.from(map.values()) });
});

media.get('/', async (c) => {
  const type = c.req.query('type') || 'all';
  const favorite = c.req.query('favorite') === '1';
  const trash = c.req.query('trash') === '1';
  const albumId = c.req.query('albumId')?.trim() || '';
  const uploadedBy = c.req.query('uploadedBy')?.trim() || '';
  const q = c.req.query('q')?.trim() || '';
  const sort = c.req.query('sort') || 'captured_desc';
  const limitRaw = Number.parseInt(c.req.query('limit') || '48', 10);
  const offsetRaw = Number.parseInt(c.req.query('offset') || '0', 10);

  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 120) : 48;
  const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (trash) {
    conditions.push('m.deleted_at IS NOT NULL');
  } else {
    conditions.push('m.deleted_at IS NULL');
  }

  if (type === 'photo' || type === 'video') {
    conditions.push('m.media_type = ?');
    params.push(type);
  }

  if (favorite) {
    conditions.push('m.is_favorite = 1');
  }

  if (uploadedBy) {
    conditions.push('m.uploaded_by = ?');
    params.push(uploadedBy);
  }

  if (albumId) {
    conditions.push(
      'EXISTS (SELECT 1 FROM album_items ai WHERE ai.media_id = m.id AND ai.album_id = ?)',
    );
    params.push(albumId);
  }

  if (q) {
    const likePattern = `%${escapeLike(q)}%`;
    conditions.push(
      `(COALESCE(m.title, '') LIKE ? ESCAPE '\\' OR COALESCE(m.caption, '') LIKE ? ESCAPE '\\' OR COALESCE(m.location, '') LIKE ? ESCAPE '\\' OR m.original_name LIKE ? ESCAPE '\\' OR m.tags LIKE ? ESCAPE '\\')`,
    );
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  let orderBy = 'm.captured_at DESC, m.created_at DESC';
  switch (sort) {
    case 'newest':
      orderBy = 'm.created_at DESC';
      break;
    case 'oldest':
      orderBy = 'm.created_at ASC';
      break;
    case 'captured_asc':
      orderBy = 'm.captured_at ASC, m.created_at ASC';
      break;
    case 'largest':
      orderBy = 'm.size_bytes DESC, m.created_at DESC';
      break;
    case 'captured_desc':
    default:
      orderBy = 'm.captured_at DESC, m.created_at DESC';
      break;
  }

  const countResult = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM media m ${whereClause}`,
  )
    .bind(...params)
    .first<{ total: number }>();

  const total = countResult?.total ?? 0;

  const { results } = await c.env.DB.prepare(
    `SELECT m.* FROM media m ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
  )
    .bind(...params, limit, offset)
    .all<MediaRow>();

  const albumMap = await fetchAlbumIdsForMedia(
    c.env.DB,
    results.map((r) => r.id),
  );

  const items: MediaItem[] = results.map((row) =>
    serializeMediaRow(row, albumMap.get(row.id) ?? []),
  );

  const nextOffset = offset + items.length;
  return c.json({
    items,
    total,
    nextCursor: nextOffset < total ? String(nextOffset) : null,
  });
});

media.post('/upload', async (c) => {
  const user = c.get('user')!;
  const formData = await c.req.formData();

  const fileEntry = formData.get('file');
  if (!fileEntry || typeof fileEntry === 'string') {
    return c.json({ error: 'Media file is required' }, 400);
  }
  const file = fileEntry as File;
  if (file.size <= 0) {
    return c.json({ error: 'Empty file cannot be uploaded' }, 400);
  }

  const descriptor = resolveMediaDescriptor(file.type, file.name);
  if (!descriptor) {
    return c.json(
      { error: 'Unsupported file format. Please upload photos or videos.' },
      400,
    );
  }

  const thumbEntry = formData.get('thumb');
  const thumbFile =
    thumbEntry && typeof thumbEntry !== 'string' ? (thumbEntry as File) : null;

  const id = crypto.randomUUID();
  const safeName = sanitizeFilename(file.name);
  const r2Key = `media/${id}/${safeName}`;
  const thumbKey = thumbFile ? `thumbs/${id}.jpg` : null;

  const title = (formData.get('title') as string | null)?.trim().slice(0, 120) || null;
  const caption =
    (formData.get('caption') as string | null)?.trim().slice(0, 2000) || null;
  const location =
    (formData.get('location') as string | null)?.trim().slice(0, 120) || null;
  const tags = safeJsonTags(formData.get('tags') as string | null);
  const capturedAtRaw = (formData.get('capturedAt') as string | null)?.trim();
  const capturedAt =
    capturedAtRaw && !Number.isNaN(Date.parse(capturedAtRaw))
      ? new Date(capturedAtRaw).toISOString()
      : new Date().toISOString();
  const width = parseOptionalInt(formData.get('width'));
  const height = parseOptionalInt(formData.get('height'));
  const durationSec = parseOptionalFloat(formData.get('durationSec'));
  const albumId = (formData.get('albumId') as string | null)?.trim() || null;

  const now = new Date().toISOString();

  await c.env.BUCKET.put(r2Key, file, {
    httpMetadata: { contentType: descriptor.mimeType },
  });

  try {
    if (thumbFile && thumbKey) {
      await c.env.BUCKET.put(thumbKey, thumbFile, {
        httpMetadata: { contentType: thumbFile.type || 'image/jpeg' },
      });
    }

    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `INSERT INTO media (
          id, r2_key, thumb_key, media_type, mime_type, original_name, size_bytes,
          width, height, duration_sec, title, caption, location, tags,
          uploaded_by, uploaded_by_name, is_favorite, captured_at, created_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
      ).bind(
        id,
        r2Key,
        thumbKey,
        descriptor.mediaType,
        descriptor.mimeType,
        safeName,
        file.size,
        width,
        height,
        durationSec,
        title,
        caption,
        location,
        JSON.stringify(tags),
        user.id,
        user.display_name,
        capturedAt,
        now,
      ),
    ];

    if (albumId) {
      statements.push(
        c.env.DB.prepare(
          `INSERT OR IGNORE INTO album_items (album_id, media_id, added_at) VALUES (?, ?, ?)`,
        ).bind(albumId, id, now),
      );
      statements.push(
        c.env.DB.prepare(`UPDATE albums SET updated_at = ? WHERE id = ?`).bind(
          now,
          albumId,
        ),
      );
    }

    await c.env.DB.batch(statements);
  } catch (err) {
    const keys = thumbKey ? [r2Key, thumbKey] : [r2Key];
    await c.env.BUCKET.delete(keys).catch(() => undefined);
    throw err;
  }

  const inserted = await c.env.DB.prepare('SELECT * FROM media WHERE id = ?')
    .bind(id)
    .first<MediaRow>();

  return c.json(
    { item: serializeMediaRow(inserted!, albumId ? [albumId] : []) },
    201,
  );
});

media.post('/multipart/init', async (c) => {
  const body = await c.req.json<{
    fileName?: string;
    mimeType?: string;
    sizeBytes?: number;
  }>();

  const fileName = body.fileName || 'video.mp4';
  const descriptor = resolveMediaDescriptor(body.mimeType || '', fileName);
  if (!descriptor) {
    return c.json({ error: 'Unsupported media format' }, 400);
  }

  const id = crypto.randomUUID();
  const safeName = sanitizeFilename(fileName);
  const r2Key = `media/${id}/${safeName}`;

  const multipart = await c.env.BUCKET.createMultipartUpload(r2Key, {
    httpMetadata: { contentType: descriptor.mimeType },
  });

  await c.env.DB.prepare(
    `INSERT INTO pending_uploads (upload_id, media_id, r2_key, created_at) VALUES (?, ?, ?, ?)`,
  )
    .bind(multipart.uploadId, id, r2Key, new Date().toISOString())
    .run();

  return c.json({
    uploadId: multipart.uploadId,
    mediaId: id,
    r2Key,
    safeName,
    mediaType: descriptor.mediaType,
    mimeType: descriptor.mimeType,
  });
});

media.put('/multipart/part', async (c) => {
  const uploadId = c.req.query('uploadId');
  const mediaId = c.req.query('mediaId');
  const partNumber = Number.parseInt(c.req.query('partNumber') || '0', 10);

  if (
    !uploadId ||
    !mediaId ||
    !Number.isFinite(partNumber) ||
    partNumber < 1 ||
    partNumber > 10000
  ) {
    return c.json({ error: 'Invalid uploadId, mediaId, or partNumber' }, 400);
  }

  const pending = await c.env.DB.prepare(
    'SELECT * FROM pending_uploads WHERE upload_id = ? AND media_id = ?',
  )
    .bind(uploadId, mediaId)
    .first<{ upload_id: string; media_id: string; r2_key: string }>();

  if (!pending) {
    return c.json({ error: 'Multipart upload session not found' }, 404);
  }

  const bodyStream = c.req.raw.body;
  if (!bodyStream) {
    return c.json({ error: 'Empty chunk body' }, 400);
  }

  const multipart = c.env.BUCKET.resumeMultipartUpload(pending.r2_key, uploadId);
  const uploadedPart = await multipart.uploadPart(partNumber, bodyStream);

  return c.json({
    partNumber: uploadedPart.partNumber,
    etag: uploadedPart.etag,
  });
});

media.post('/multipart/complete', async (c) => {
  const user = c.get('user')!;
  const formData = await c.req.formData();

  const payloadRaw = formData.get('metadata');
  if (typeof payloadRaw !== 'string') {
    return c.json({ error: 'Missing metadata JSON' }, 400);
  }

  const payload = JSON.parse(payloadRaw) as {
    uploadId: string;
    mediaId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    parts: Array<{ partNumber: number; etag: string }>;
    width?: number | null;
    height?: number | null;
    durationSec?: number | null;
    title?: string | null;
    caption?: string | null;
    location?: string | null;
    tags?: string[];
    capturedAt?: string | null;
    albumId?: string | null;
  };

  const pending = await c.env.DB.prepare(
    'SELECT * FROM pending_uploads WHERE upload_id = ? AND media_id = ?',
  )
    .bind(payload.uploadId, payload.mediaId)
    .first<{ upload_id: string; media_id: string; r2_key: string }>();

  if (!pending) {
    return c.json({ error: 'Pending multipart upload not found' }, 404);
  }

  const descriptor = resolveMediaDescriptor(payload.mimeType, payload.fileName);
  if (!descriptor) {
    return c.json({ error: 'Unsupported media format' }, 400);
  }

  const multipart = c.env.BUCKET.resumeMultipartUpload(
    pending.r2_key,
    payload.uploadId,
  );
  const sortedParts = [...payload.parts].sort((a, b) => a.partNumber - b.partNumber);
  await multipart.complete(sortedParts);

  const thumbEntry = formData.get('thumb');
  const thumbFile =
    thumbEntry && typeof thumbEntry !== 'string' ? (thumbEntry as File) : null;
  const thumbKey = thumbFile ? `thumbs/${payload.mediaId}.jpg` : null;

  const now = new Date().toISOString();
  const capturedAt =
    payload.capturedAt && !Number.isNaN(Date.parse(payload.capturedAt))
      ? new Date(payload.capturedAt).toISOString()
      : now;

  try {
    if (thumbFile && thumbKey) {
      await c.env.BUCKET.put(thumbKey, thumbFile, {
        httpMetadata: { contentType: thumbFile.type || 'image/jpeg' },
      });
    }

    const safeName = sanitizeFilename(payload.fileName);
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `INSERT INTO media (
          id, r2_key, thumb_key, media_type, mime_type, original_name, size_bytes,
          width, height, duration_sec, title, caption, location, tags,
          uploaded_by, uploaded_by_name, is_favorite, captured_at, created_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
      ).bind(
        payload.mediaId,
        pending.r2_key,
        thumbKey,
        descriptor.mediaType,
        descriptor.mimeType,
        safeName,
        payload.sizeBytes,
        payload.width ?? null,
        payload.height ?? null,
        payload.durationSec ?? null,
        payload.title?.trim().slice(0, 120) || null,
        payload.caption?.trim().slice(0, 2000) || null,
        payload.location?.trim().slice(0, 120) || null,
        JSON.stringify((payload.tags ?? []).slice(0, 20)),
        user.id,
        user.display_name,
        capturedAt,
        now,
      ),
      c.env.DB.prepare('DELETE FROM pending_uploads WHERE upload_id = ?').bind(
        payload.uploadId,
      ),
    ];

    if (payload.albumId) {
      statements.push(
        c.env.DB.prepare(
          `INSERT OR IGNORE INTO album_items (album_id, media_id, added_at) VALUES (?, ?, ?)`,
        ).bind(payload.albumId, payload.mediaId, now),
      );
      statements.push(
        c.env.DB.prepare(`UPDATE albums SET updated_at = ? WHERE id = ?`).bind(
          now,
          payload.albumId,
        ),
      );
    }

    await c.env.DB.batch(statements);
  } catch (err) {
    const keys = thumbKey ? [pending.r2_key, thumbKey] : [pending.r2_key];
    await c.env.BUCKET.delete(keys).catch(() => undefined);
    throw err;
  }

  const inserted = await c.env.DB.prepare('SELECT * FROM media WHERE id = ?')
    .bind(payload.mediaId)
    .first<MediaRow>();

  return c.json(
    {
      item: serializeMediaRow(inserted!, payload.albumId ? [payload.albumId] : []),
    },
    201,
  );
});

media.delete('/multipart/abort', async (c) => {
  const uploadId = c.req.query('uploadId');
  const mediaId = c.req.query('mediaId');
  if (!uploadId || !mediaId) {
    return c.json({ error: 'uploadId and mediaId required' }, 400);
  }

  const pending = await c.env.DB.prepare(
    'SELECT * FROM pending_uploads WHERE upload_id = ? AND media_id = ?',
  )
    .bind(uploadId, mediaId)
    .first<{ upload_id: string; media_id: string; r2_key: string }>();

  if (pending) {
    const multipart = c.env.BUCKET.resumeMultipartUpload(pending.r2_key, uploadId);
    await multipart.abort().catch(() => undefined);
    await c.env.DB.prepare('DELETE FROM pending_uploads WHERE upload_id = ?')
      .bind(uploadId)
      .run();
  }

  return c.json({ ok: true });
});

media.get('/:id/thumb', async (c) => {
  const id = c.req.param('id');
  const item = await c.env.DB.prepare(
    'SELECT r2_key, thumb_key, media_type, mime_type FROM media WHERE id = ?',
  )
    .bind(id)
    .first<{
      r2_key: string;
      thumb_key: string | null;
      media_type: 'photo' | 'video';
      mime_type: string;
    }>();

  if (!item) return c.json({ error: 'Media not found' }, 404);

  const key =
    item.thumb_key || (item.media_type === 'photo' ? item.r2_key : null);
  if (!key) {
    return c.json({ error: 'Thumbnail unavailable' }, 404);
  }

  const obj = await c.env.BUCKET.get(key);
  if (!obj) {
    return c.json({ error: 'Thumbnail missing in storage' }, 404);
  }

  const headers = new Headers();
  headers.set(
    'Content-Type',
    item.thumb_key ? obj.httpMetadata?.contentType || 'image/jpeg' : item.mime_type,
  );
  headers.set('Content-Length', String(obj.size));
  headers.set('Cache-Control', 'private, max-age=86400');
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(obj.body, { status: 200, headers });
});

media.get('/:id/file', async (c) => {
  const id = c.req.param('id');
  const download = c.req.query('download') === '1';

  const item = await c.env.DB.prepare(
    'SELECT r2_key, mime_type, original_name, size_bytes FROM media WHERE id = ?',
  )
    .bind(id)
    .first<{
      r2_key: string;
      mime_type: string;
      original_name: string;
      size_bytes: number;
    }>();

  if (!item) {
    return c.json({ error: 'Media not found' }, 404);
  }

  if (download) {
    const obj = await c.env.BUCKET.get(item.r2_key);
    if (!obj) return c.json({ error: 'File missing in storage' }, 404);

    const headers = new Headers();
    headers.set('Content-Type', item.mime_type || 'application/octet-stream');
    headers.set('Content-Length', String(obj.size));
    headers.set(
      'Content-Disposition',
      `attachment; filename="${toAsciiFilename(item.original_name)}"; filename*=UTF-8''${encodeURIComponent(item.original_name)}`,
    );
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(obj.body, { status: 200, headers });
  }

  const rangeHeader = c.req.header('range');
  const parsedRange = parseHttpRangeHeader(rangeHeader);

  if (parsedRange.kind === 'invalid') {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${item.size_bytes}`,
      },
    });
  }

  if (parsedRange.kind === 'range') {
    const r2Range: R2Range =
      parsedRange.suffix !== undefined
        ? { suffix: parsedRange.suffix }
        : parsedRange.length !== undefined
          ? { offset: parsedRange.offset, length: parsedRange.length }
          : { offset: parsedRange.offset };

    const obj = await c.env.BUCKET.get(item.r2_key, { range: r2Range });
    if (!obj) return c.json({ error: 'File missing in storage' }, 404);

    const totalSize = obj.size;
    let start = 0;
    let length = totalSize;

    if (obj.range) {
      if ('suffix' in obj.range) {
        length = Math.min(obj.range.suffix, totalSize);
        start = Math.max(0, totalSize - length);
      } else {
        start = obj.range.offset ?? 0;
        length = obj.range.length ?? Math.max(0, totalSize - start);
      }
    }

    if (totalSize === 0 || start >= totalSize) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${totalSize}` },
      });
    }

    const end = Math.min(start + length - 1, totalSize - 1);
    const actualLength = end - start + 1;

    const headers = new Headers();
    headers.set('Content-Type', item.mime_type || 'application/octet-stream');
    headers.set('Content-Length', String(actualLength));
    headers.set('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', 'private, max-age=300');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', 'sandbox');

    return new Response(obj.body, { status: 206, headers });
  }

  const obj = await c.env.BUCKET.get(item.r2_key);
  if (!obj) return c.json({ error: 'File missing in storage' }, 404);

  const headers = new Headers();
  headers.set('Content-Type', item.mime_type || 'application/octet-stream');
  headers.set('Content-Length', String(obj.size));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'private, max-age=300');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', 'sandbox');

  return new Response(obj.body, { status: 200, headers });
});

media.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM media WHERE id = ?')
    .bind(id)
    .first<MediaRow>();
  if (!existing) return c.json({ error: 'Media not found' }, 404);

  const body = await c.req.json<{
    title?: string | null;
    caption?: string | null;
    location?: string | null;
    tags?: string[];
    isFavorite?: boolean;
    capturedAt?: string;
    albumIds?: string[];
  }>();

  const title =
    body.title !== undefined
      ? body.title?.trim().slice(0, 120) || null
      : existing.title;
  const caption =
    body.caption !== undefined
      ? body.caption?.trim().slice(0, 2000) || null
      : existing.caption;
  const location =
    body.location !== undefined
      ? body.location?.trim().slice(0, 120) || null
      : existing.location;
  const tags =
    body.tags !== undefined
      ? JSON.stringify(body.tags.map((t) => t.trim()).filter(Boolean).slice(0, 20))
      : existing.tags;
  const isFavorite =
    body.isFavorite !== undefined ? (body.isFavorite ? 1 : 0) : existing.is_favorite;
  const capturedAt =
    body.capturedAt && !Number.isNaN(Date.parse(body.capturedAt))
      ? new Date(body.capturedAt).toISOString()
      : existing.captured_at;

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE media
       SET title = ?, caption = ?, location = ?, tags = ?, is_favorite = ?, captured_at = ?
       WHERE id = ?`,
    ).bind(title, caption, location, tags, isFavorite, capturedAt, id),
  ];

  if (Array.isArray(body.albumIds)) {
    const now = new Date().toISOString();
    statements.push(
      c.env.DB.prepare('DELETE FROM album_items WHERE media_id = ?').bind(id),
    );
    for (const albumId of body.albumIds) {
      statements.push(
        c.env.DB.prepare(
          'INSERT OR IGNORE INTO album_items (album_id, media_id, added_at) VALUES (?, ?, ?)',
        ).bind(albumId, id, now),
      );
    }
  }

  await c.env.DB.batch(statements);

  const updated = await c.env.DB.prepare('SELECT * FROM media WHERE id = ?')
    .bind(id)
    .first<MediaRow>();
  const albumMap = await fetchAlbumIdsForMedia(c.env.DB, [id]);

  return c.json({
    item: serializeMediaRow(updated!, albumMap.get(id) ?? []),
  });
});

media.post('/bulk', async (c) => {
  const body = await c.req.json<{
    action:
      | 'favorite'
      | 'unfavorite'
      | 'trash'
      | 'restore'
      | 'delete_permanent'
      | 'add_to_album'
      | 'remove_from_album';
    ids: string[];
    albumId?: string;
  }>();

  const ids = Array.from(new Set(body.ids || [])).filter(Boolean).slice(0, 200);
  if (ids.length === 0) {
    return c.json({ error: 'No items selected' }, 400);
  }

  const placeholders = ids.map(() => '?').join(',');
  const now = new Date().toISOString();

  switch (body.action) {
    case 'favorite':
      await c.env.DB.prepare(
        `UPDATE media SET is_favorite = 1 WHERE id IN (${placeholders})`,
      )
        .bind(...ids)
        .run();
      return c.json({ ok: true, count: ids.length });

    case 'unfavorite':
      await c.env.DB.prepare(
        `UPDATE media SET is_favorite = 0 WHERE id IN (${placeholders})`,
      )
        .bind(...ids)
        .run();
      return c.json({ ok: true, count: ids.length });

    case 'trash':
      await c.env.DB.prepare(
        `UPDATE media SET deleted_at = ? WHERE id IN (${placeholders})`,
      )
        .bind(now, ...ids)
        .run();
      return c.json({ ok: true, count: ids.length });

    case 'restore':
      await c.env.DB.prepare(
        `UPDATE media SET deleted_at = NULL WHERE id IN (${placeholders})`,
      )
        .bind(...ids)
        .run();
      return c.json({ ok: true, count: ids.length });

    case 'add_to_album': {
      if (!body.albumId) return c.json({ error: 'albumId is required' }, 400);
      const stmts = ids.map((id) =>
        c.env.DB.prepare(
          'INSERT OR IGNORE INTO album_items (album_id, media_id, added_at) VALUES (?, ?, ?)',
        ).bind(body.albumId, id, now),
      );
      stmts.push(
        c.env.DB.prepare('UPDATE albums SET updated_at = ? WHERE id = ?').bind(
          now,
          body.albumId,
        ),
      );
      await c.env.DB.batch(stmts);
      return c.json({ ok: true, count: ids.length });
    }

    case 'remove_from_album': {
      if (!body.albumId) return c.json({ error: 'albumId is required' }, 400);
      await c.env.DB.prepare(
        `DELETE FROM album_items WHERE album_id = ? AND media_id IN (${placeholders})`,
      )
        .bind(body.albumId, ...ids)
        .run();
      return c.json({ ok: true, count: ids.length });
    }

    case 'delete_permanent': {
      const currentUser = c.get('user')!;
      if (currentUser.role !== 'admin') {
        return c.json({ error: 'Only admin can permanently delete items' }, 403);
      }
      const { results } = await c.env.DB.prepare(
        `SELECT id, r2_key, thumb_key FROM media WHERE id IN (${placeholders})`,
      )
        .bind(...ids)
        .all<{ id: string; r2_key: string; thumb_key: string | null }>();
      const deleted = await permanentlyDeleteMediaRows(
        c.env.DB,
        c.env.BUCKET,
        results,
      );
      return c.json({ ok: true, count: deleted });
    }

    default:
      return c.json({ error: 'Unsupported bulk action' }, 400);
  }
});

media.post('/empty-trash', requireAdmin, async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, r2_key, thumb_key FROM media WHERE deleted_at IS NOT NULL',
  ).all<{ id: string; r2_key: string; thumb_key: string | null }>();

  const deleted = await permanentlyDeleteMediaRows(c.env.DB, c.env.BUCKET, results);
  return c.json({ ok: true, count: deleted });
});

export default media;
