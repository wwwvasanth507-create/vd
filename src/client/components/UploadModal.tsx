import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Trash2,
  UploadCloud,
  X,
  AlertCircle,
} from 'lucide-react';
import type { AlbumItem, MediaItem, PublicUser } from '../../shared/types';
import { api, uploadMediaFile } from '../lib/api';
import { formatBytes, formatDuration } from '../lib/format';
import {
  inferMediaKind,
  inspectAndBuildThumbnail,
  type ProcessedMediaMeta,
} from '../lib/mediaProcessor';

interface UploadQueueEntry {
  localId: string;
  file: File;
  kind: 'photo' | 'video';
  previewUrl: string | null;
  meta: ProcessedMediaMeta | null;
  status: 'preparing' | 'ready' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  albums: AlbumItem[];
  defaultAlbumId?: string | null;
  user: PublicUser;
  initialFiles?: File[];
  onUploaded: (items: MediaItem[]) => void;
  onAlbumCreated: (album: AlbumItem) => void;
}

export const UploadModal: React.FC<UploadModalProps> = ({
  open,
  onClose,
  albums,
  defaultAlbumId,
  user,
  initialFiles,
  onUploaded,
  onAlbumCreated,
}) => {
  const [entries, setEntries] = useState<UploadQueueEntry[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(defaultAlbumId || '');
  const [newAlbumName, setNewAlbumName] = useState('');
  const [creatingAlbum, setCreatingAlbum] = useState(false);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (open) {
      setSelectedAlbumId(defaultAlbumId || '');
    }
  }, [open, defaultAlbumId]);

  const enqueueFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const validEntries: UploadQueueEntry[] = [];

    for (const file of fileArray) {
      const kind = inferMediaKind(file);
      if (!kind) continue;
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      validEntries.push({
        localId,
        file,
        kind,
        previewUrl: null,
        meta: null,
        status: 'preparing',
        progress: 0,
      });
    }

    if (validEntries.length === 0) return;

    setEntries((prev) => [...prev, ...validEntries]);

    // Process thumbnails cleanly one by one to avoid memory spikes on mobile
    for (const entry of validEntries) {
      try {
        const meta = await inspectAndBuildThumbnail(entry.file);
        const previewUrl = meta?.thumbBlob
          ? URL.createObjectURL(meta.thumbBlob)
          : entry.kind === 'photo'
            ? URL.createObjectURL(entry.file)
            : null;
        if (previewUrl) previewUrlsRef.current.add(previewUrl);

        setEntries((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? {
                  ...item,
                  meta,
                  previewUrl,
                  status: 'ready',
                }
              : item,
          ),
        );
      } catch {
        setEntries((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? {
                  ...item,
                  meta: {
                    mediaType: entry.kind,
                    thumbBlob: null,
                    width: null,
                    height: null,
                    durationSec: null,
                    capturedAt: new Date(entry.file.lastModified || Date.now()).toISOString(),
                  },
                  status: 'ready',
                }
              : item,
          ),
        );
      }
    }
  };

  useEffect(() => {
    if (open && initialFiles && initialFiles.length > 0) {
      enqueueFiles(initialFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFiles]);

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      previewUrlsRef.current.clear();
    };
  }, []);

  if (!open) return null;

  const removeEntry = (localId: string) => {
    setEntries((prev) => {
      const target = prev.find((e) => e.localId === localId);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((e) => e.localId !== localId);
    });
  };

  const handleCreateInlineAlbum = async () => {
    const trimmed = newAlbumName.trim();
    if (!trimmed) return;
    try {
      const res = await api.createAlbum({ name: trimmed });
      onAlbumCreated(res.album);
      setSelectedAlbumId(res.album.id);
      setNewAlbumName('');
      setCreatingAlbum(false);
    } catch {
      // handled silently
    }
  };

  const handleClose = () => {
    if (isUploading) {
      abortControllerRef.current?.abort();
      setIsUploading(false);
    }
    for (const e of entries) {
      if (e.previewUrl) {
        URL.revokeObjectURL(e.previewUrl);
        previewUrlsRef.current.delete(e.previewUrl);
      }
    }
    setEntries([]);
    setCaption('');
    setLocation('');
    onClose();
  };

  const handleStartUpload = async () => {
    const readyList = entries.filter(
      (e) => e.status === 'ready' || e.status === 'error',
    );
    if (readyList.length === 0 || isUploading) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsUploading(true);

    const uploadedItems: MediaItem[] = [];
    let failedCount = 0;

    for (const entry of readyList) {
      if (controller.signal.aborted) break;

      setEntries((prev) =>
        prev.map((item) =>
          item.localId === entry.localId
            ? { ...item, status: 'uploading', progress: 0, error: undefined }
            : item,
        ),
      );

      const meta: ProcessedMediaMeta = entry.meta || {
        mediaType: entry.kind,
        thumbBlob: null,
        width: null,
        height: null,
        durationSec: null,
        capturedAt: new Date(entry.file.lastModified || Date.now()).toISOString(),
      };

      try {
        const created = await uploadMediaFile(
          entry.file,
          meta,
          {
            caption: caption.trim() || undefined,
            location: location.trim() || undefined,
            albumId: selectedAlbumId || null,
          },
          (percent) => {
            setEntries((prev) =>
              prev.map((item) =>
                item.localId === entry.localId
                  ? { ...item, progress: percent }
                  : item,
              ),
            );
          },
          controller.signal,
        );

        uploadedItems.push(created);
        setEntries((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? { ...item, status: 'done', progress: 100 }
              : item,
          ),
        );
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') break;
        failedCount++;
        setEntries((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? {
                  ...item,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Upload failed',
                }
              : item,
          ),
        );
      }
    }

    setIsUploading(false);
    if (uploadedItems.length > 0) {
      onUploaded(uploadedItems);
    }

    // Auto-close if everything succeeded cleanly
    if (
      !controller.signal.aborted &&
      failedCount === 0 &&
      uploadedItems.length === readyList.length
    ) {
      window.setTimeout(() => {
        handleClose();
      }, 450);
    }
  };

  const pendingCount = entries.filter(
    (e) => e.status === 'ready' || e.status === 'error' || e.status === 'preparing',
  ).length;
  const totalBytes = entries.reduce((sum, e) => sum + e.file.size, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={handleClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="font-display text-2xl font-semibold">Save Memories</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Full-resolution photos &amp; videos saved privately to R2
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl hover:bg-white/10 transition cursor-pointer"
            aria-label="Close upload dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                enqueueFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center cursor-pointer transition"
            style={{
              borderColor: isDragging ? 'var(--accent)' : 'var(--border-strong)',
              backgroundColor: isDragging ? 'var(--accent-soft)' : 'var(--bg-elevated)',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  enqueueFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <div
              className="w-12 h-12 mx-auto rounded-2xl flex items-center justify-center mb-3"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <UploadCloud className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium">
              Tap to choose photos &amp; videos, or drag &amp; drop here
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Supports JPG, PNG, HEIC, WebP, MP4, MOV, WebM — including large HD/4K videos
            </p>
          </div>

          {/* Shared Metadata Controls */}
          {entries.length > 0 && (
            <div
              className="rounded-2xl p-4 border space-y-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    className="block text-[11px] font-medium uppercase tracking-wider mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Album (optional)
                  </label>
                  {!creatingAlbum ? (
                    <div className="flex gap-1.5">
                      <select
                        value={selectedAlbumId}
                        onChange={(e) => setSelectedAlbumId(e.target.value)}
                        className="flex-1 rounded-xl px-3 py-2 text-xs border outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <option value="">No album (Vault timeline)</option>
                        {albums.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setCreatingAlbum(true)}
                        title="Create new album"
                        className="px-2.5 rounded-xl border hover:opacity-80 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <FolderPlus className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newAlbumName}
                        onChange={(e) => setNewAlbumName(e.target.value)}
                        placeholder="Album name..."
                        className="flex-1 rounded-xl px-3 py-2 text-xs border outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleCreateInlineAlbum}
                        className="px-3 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-contrast)',
                        }}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingAlbum(false)}
                        className="px-2 rounded-xl text-xs opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <span
                    className="block text-[11px] font-medium uppercase tracking-wider mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Saving As
                  </span>
                  <div
                    className="rounded-xl px-3 py-2 text-xs border flex items-center justify-between"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="font-medium truncate">{user.displayName}</span>
                    <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      @{user.username}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    className="block text-[11px] font-medium uppercase tracking-wider mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Note / Caption
                  </label>
                  <input
                    type="text"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Add a sweet memory note..."
                    className="w-full rounded-xl px-3 py-2 text-xs border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label
                    className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <MapPin className="w-3 h-3" />
                    Place
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Pondicherry Beach"
                    className="w-full rounded-xl px-3 py-2 text-xs border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* File Queue */}
          {entries.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>
                  {entries.length} {entries.length === 1 ? 'file' : 'files'} ·{' '}
                  {formatBytes(totalBytes)}
                </span>
                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => setEntries([])}
                    className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {entries.map((entry) => (
                  <div
                    key={entry.localId}
                    className="flex items-center gap-3 p-2.5 rounded-2xl border"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-black/30 flex items-center justify-center">
                      {entry.previewUrl ? (
                        <img
                          src={entry.previewUrl}
                          alt={entry.file.name}
                          className="w-full h-full object-cover"
                        />
                      ) : entry.kind === 'video' ? (
                        <Film className="w-5 h-5 opacity-70" />
                      ) : (
                        <ImageIcon className="w-5 h-5 opacity-70" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium truncate">{entry.file.name}</p>
                        <span
                          className="text-[11px] font-mono-num shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {formatBytes(entry.file.size)}
                          {entry.meta?.durationSec
                            ? ` · ${formatDuration(entry.meta.durationSec)}`
                            : ''}
                        </span>
                      </div>

                      {entry.status === 'uploading' && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-200"
                              style={{
                                width: `${entry.progress}%`,
                                backgroundColor: 'var(--accent)',
                              }}
                            />
                          </div>
                          <span className="text-[11px] font-mono-num">
                            {entry.progress}%
                          </span>
                        </div>
                      )}

                      {entry.status === 'preparing' && (
                        <p className="text-[11px] mt-1 flex items-center gap-1 opacity-75">
                          <Loader2 className="w-3 h-3 animate-spin" /> Generating preview...
                        </p>
                      )}

                      {entry.status === 'error' && (
                        <p className="text-[11px] mt-1 text-red-400 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> {entry.error}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0">
                      {entry.status === 'done' ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      ) : entry.status === 'uploading' ? (
                        <Loader2
                          className="w-5 h-5 animate-spin"
                          style={{ color: 'var(--accent)' }}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeEntry(entry.localId)}
                          className="p-1.5 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
                          aria-label="Remove file"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 py-4 border-t flex items-center justify-end gap-3 pb-safe"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2.5 rounded-xl text-xs font-medium border hover:opacity-80 cursor-pointer"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {isUploading ? 'Cancel Upload' : 'Close'}
          </button>
          <button
            type="button"
            disabled={isUploading || pendingCount === 0}
            onClick={handleStartUpload}
            className="px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-contrast)',
            }}
          >
            {isUploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving to Vault...
              </>
            ) : (
              <>
                <UploadCloud className="w-4 h-4" />
                Save {pendingCount > 0 ? `${pendingCount} ` : ''}to Vault
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
