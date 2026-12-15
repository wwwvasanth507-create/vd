import { Zip, ZipPassThrough } from 'fflate';
import type {
  AccentTheme,
  AdminUserSummary,
  AlbumItem,
  AuthSession,
  MediaItem,
  MediaListResponse,
  UploaderOption,
  UserRole,
  VaultPublicConfig,
  VaultStats,
} from '../../shared/types';
import type { ProcessedMediaMeta } from './mediaProcessor';

const SINGLE_UPLOAD_MAX_BYTES = 12 * 1024 * 1024; // 12 MiB
const MULTIPART_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB (>= 5 MiB R2 requirement)

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body instanceof FormData || init?.body instanceof Blob
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data
        ? String((data as { error: string }).error)
        : null) || `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return data as T;
}

export const api = {
  authStatus: () => requestJson<AuthSession>('/api/auth/status'),

  login: (payload: {
    username: string;
    password: string;
    rememberMe: boolean;
  }) =>
    requestJson<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  changeOwnPassword: (payload: {
    currentPassword: string;
    newPassword: string;
    signOutOtherDevices: boolean;
  }) =>
    requestJson<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSettings: (payload: {
    vaultName?: string;
    anniversaryDate?: string | null;
    discreetMode?: boolean;
    accentTheme?: AccentTheme;
  }) =>
    requestJson<{ vault: VaultPublicConfig }>('/api/auth/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  logoutAllDevices: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout-all', { method: 'POST' }),

  // Admin: Manage Love IDs & Passwords
  listUsers: () => requestJson<{ users: AdminUserSummary[] }>('/api/users'),

  createUser: (payload: {
    username: string;
    displayName: string;
    password: string;
    role?: UserRole;
  }) =>
    requestJson<{ user: AdminUserSummary }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    id: string,
    payload: {
      displayName?: string;
      isActive?: boolean;
      role?: UserRole;
    },
  ) =>
    requestJson<{ user: AdminUserSummary }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changeUserPassword: (
    id: string,
    payload: {
      newPassword: string;
      signOutDevices?: boolean;
    },
  ) =>
    requestJson<{ ok: boolean }>(
      `/api/users/${encodeURIComponent(id)}/password`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deleteUser: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getStats: () => requestJson<VaultStats>('/api/media/stats'),

  listUploaders: () =>
    requestJson<{ uploaders: UploaderOption[] }>('/api/media/uploaders'),

  listMedia: (params: {
    type?: 'all' | 'photo' | 'video';
    favorite?: boolean;
    trash?: boolean;
    albumId?: string;
    uploadedBy?: string;
    q?: string;
    sort?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.type && params.type !== 'all') sp.set('type', params.type);
    if (params.favorite) sp.set('favorite', '1');
    if (params.trash) sp.set('trash', '1');
    if (params.albumId) sp.set('albumId', params.albumId);
    if (params.uploadedBy) sp.set('uploadedBy', params.uploadedBy);
    if (params.q) sp.set('q', params.q);
    if (params.sort) sp.set('sort', params.sort);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return requestJson<MediaListResponse>(`/api/media?${sp.toString()}`);
  },

  updateMedia: (
    id: string,
    payload: {
      title?: string | null;
      caption?: string | null;
      location?: string | null;
      tags?: string[];
      isFavorite?: boolean;
      capturedAt?: string;
      albumIds?: string[];
    },
  ) =>
    requestJson<{ item: MediaItem }>(`/api/media/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  bulkAction: (payload: {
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
  }) =>
    requestJson<{ ok: boolean; count: number }>('/api/media/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  emptyTrash: () =>
    requestJson<{ ok: boolean; count: number }>('/api/media/empty-trash', {
      method: 'POST',
    }),

  listAlbums: () => requestJson<{ albums: AlbumItem[] }>('/api/albums'),

  createAlbum: (payload: {
    name: string;
    description?: string | null;
    mediaIds?: string[];
  }) =>
    requestJson<{ album: AlbumItem }>('/api/albums', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAlbum: (
    id: string,
    payload: {
      name?: string;
      description?: string | null;
      coverMediaId?: string | null;
    },
  ) =>
    requestJson<{ album: AlbumItem }>(`/api/albums/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAlbum: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/albums/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

export function getMediaThumbUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/thumb`;
}

export function getMediaFileUrl(id: string, download = false): string {
  return `/api/media/${encodeURIComponent(id)}/file${download ? '?download=1' : ''}`;
}

export function triggerSingleDownload(item: MediaItem): void {
  const link = document.createElement('a');
  link.href = getMediaFileUrl(item.id, true);
  link.download = item.originalName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function makeUniqueFilename(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let counter = 2;
  while (used.has(`${base} (${counter})${ext}`)) {
    counter++;
  }
  const candidate = `${base} (${counter})${ext}`;
  used.add(candidate);
  return candidate;
}

export async function downloadItemsAsZip(
  items: MediaItem[],
  onProgress?: (completed: number, total: number) => void,
): Promise<void> {
  if (items.length === 0) return;
  if (items.length === 1) {
    triggerSingleDownload(items[0]);
    onProgress?.(1, 1);
    return;
  }

  const usedNames = new Set<string>();
  const chunks: Uint8Array[] = [];
  let zipError: unknown = null;

  const zip = new Zip((err, data) => {
    if (err) {
      zipError = err;
      return;
    }
    chunks.push(data);
  });

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const res = await fetch(getMediaFileUrl(item.id, false), {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch "${item.originalName}" for download`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    const entryName = makeUniqueFilename(item.originalName, usedNames);
    const entry = new ZipPassThrough(entryName);
    zip.add(entry);
    entry.push(buf, true);
    if (zipError) throw zipError;
    onProgress?.(i + 1, items.length);
  }

  zip.end();
  if (zipError) throw zipError;

  const blob = new Blob(chunks as BlobPart[], { type: 'application/zip' });
  const blobUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `vault-memories-${stamp}.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}

function xhrSend(
  method: 'POST' | 'PUT',
  url: string,
  body: XMLHttpRequestBodyInit,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = true;

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress?.(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      let parsed: unknown = null;
      if (xhr.responseText) {
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          parsed = { error: xhr.responseText };
        }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed);
      } else {
        const msg =
          (parsed && typeof parsed === 'object' && 'error' in parsed
            ? String((parsed as { error: string }).error)
            : null) || `Upload failed (${xhr.status})`;
        reject(new ApiError(msg, xhr.status));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error during upload'));
    };

    xhr.send(body);
  });
}

export interface UploadMetadataInput {
  title?: string;
  caption?: string;
  location?: string;
  tags?: string[];
  albumId?: string | null;
}

export async function uploadMediaFile(
  file: File,
  meta: ProcessedMediaMeta,
  extra: UploadMetadataInput,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<MediaItem> {
  if (file.size <= SINGLE_UPLOAD_MAX_BYTES) {
    const fd = new FormData();
    fd.append('file', file);
    if (meta.thumbBlob) {
      fd.append('thumb', new File([meta.thumbBlob], 'thumb.jpg', { type: 'image/jpeg' }));
    }
    if (extra.title) fd.append('title', extra.title);
    if (extra.caption) fd.append('caption', extra.caption);
    if (extra.location) fd.append('location', extra.location);
    if (extra.tags?.length) fd.append('tags', JSON.stringify(extra.tags));
    if (extra.albumId) fd.append('albumId', extra.albumId);
    if (meta.width) fd.append('width', String(meta.width));
    if (meta.height) fd.append('height', String(meta.height));
    if (meta.durationSec !== null) fd.append('durationSec', String(meta.durationSec));
    fd.append('capturedAt', meta.capturedAt);

    const res = (await xhrSend(
      'POST',
      '/api/media/upload',
      fd,
      (loaded, total) => {
        onProgress?.(Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)));
      },
      signal,
    )) as { item: MediaItem };
    onProgress?.(100);
    return res.item;
  }

  // Large file (> 12 MiB): R2 Chunked Multipart Upload
  const initRes = await requestJson<{
    uploadId: string;
    mediaId: string;
    safeName: string;
    mimeType: string;
  }>('/api/media/multipart/init', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    }),
  });

  const parts: Array<{ partNumber: number; etag: string }> = [];
  const totalBytes = file.size;
  let uploadedBase = 0;

  try {
    const totalParts = Math.ceil(totalBytes / MULTIPART_CHUNK_BYTES);
    for (let i = 0; i < totalParts; i++) {
      const start = i * MULTIPART_CHUNK_BYTES;
      const end = Math.min(start + MULTIPART_CHUNK_BYTES, totalBytes);
      const chunk = file.slice(start, end);
      const partNumber = i + 1;

      const partRes = (await xhrSend(
        'PUT',
        `/api/media/multipart/part?uploadId=${encodeURIComponent(initRes.uploadId)}&mediaId=${encodeURIComponent(initRes.mediaId)}&partNumber=${partNumber}`,
        chunk,
        (loaded) => {
          const overall = ((uploadedBase + loaded) / totalBytes) * 98;
          onProgress?.(Math.min(98, Math.round(overall)));
        },
        signal,
      )) as { partNumber: number; etag: string };

      parts.push(partRes);
      uploadedBase += chunk.size;
    }

    const completeFd = new FormData();
    if (meta.thumbBlob) {
      completeFd.append(
        'thumb',
        new File([meta.thumbBlob], 'thumb.jpg', { type: 'image/jpeg' }),
      );
    }
    completeFd.append(
      'metadata',
      JSON.stringify({
        uploadId: initRes.uploadId,
        mediaId: initRes.mediaId,
        fileName: file.name,
        mimeType: initRes.mimeType,
        sizeBytes: file.size,
        parts,
        width: meta.width,
        height: meta.height,
        durationSec: meta.durationSec,
        title: extra.title || null,
        caption: extra.caption || null,
        location: extra.location || null,
        tags: extra.tags || [],
        capturedAt: meta.capturedAt,
        albumId: extra.albumId || null,
      }),
    );

    const completeRes = await requestJson<{ item: MediaItem }>(
      '/api/media/multipart/complete',
      {
        method: 'POST',
        body: completeFd,
        signal,
      },
    );
    onProgress?.(100);
    return completeRes.item;
  } catch (err) {
    await fetch(
      `/api/media/multipart/abort?uploadId=${encodeURIComponent(initRes.uploadId)}&mediaId=${encodeURIComponent(initRes.mediaId)}`,
      { method: 'DELETE', credentials: 'same-origin' },
    ).catch(() => undefined);
    throw err;
  }
}
