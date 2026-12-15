import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderHeart,
  Heart,
  Info,
  Loader2,
  MapPin,
  RotateCcw,
  Save,
  Trash2,
  User,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AlbumItem, MediaItem } from '../../shared/types';
import {
  api,
  getMediaFileUrl,
  getMediaThumbUrl,
  triggerSingleDownload,
} from '../lib/api';
import { formatBytes, formatDateTime, formatDuration } from '../lib/format';

interface LightboxModalProps {
  items: MediaItem[];
  activeId: string | null;
  albums: AlbumItem[];
  isTrash?: boolean;
  isAdmin?: boolean;
  onClose: () => void;
  onNavigate: (id: string) => void;
  onUpdated: (item: MediaItem) => void;
  onTrash: (id: string) => void;
  onRestore: (id: string) => void;
  onDeletePermanent: (id: string) => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  items,
  activeId,
  albums,
  isTrash = false,
  isAdmin = false,
  onClose,
  onNavigate,
  onUpdated,
  onTrash,
  onRestore,
  onDeletePermanent,
}) => {
  const index = activeId ? items.findIndex((i) => i.id === activeId) : -1;
  const item = index >= 0 ? items[index] : null;

  const [showInfo, setShowInfo] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  // Editable details state
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [capturedDate, setCapturedDate] = useState('');
  const [selectedAlbums, setSelectedAlbums] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setZoomed(false);
    setSavedNote(false);
    if (item) {
      setTitle(item.title || '');
      setCaption(item.caption || '');
      setLocation(item.location || '');
      setTagsInput(item.tags.join(', '));
      setCapturedDate(item.capturedAt.slice(0, 10));
      setSelectedAlbums(item.albumIds);
    }
  }, [item]);

  const hasPrev = index > 0;
  const hasNext = index >= 0 && index < items.length - 1;

  const goPrev = () => {
    if (hasPrev) onNavigate(items[index - 1].id);
  };
  const goNext = () => {
    if (hasNext) onNavigate(items[index + 1].id);
  };

  const handleToggleFavorite = async () => {
    if (!item) return;
    const res = await api.updateMedia(item.id, { isFavorite: !item.isFavorite });
    onUpdated(res.item);
  };

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isInput) {
        if (e.key === 'Escape') target.blur();
        return;
      }

      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key.toLowerCase() === 'd') triggerSingleDownload(item);
      else if (e.key.toLowerCase() === 'f' && !isTrash) handleToggleFavorite();
      else if (e.key.toLowerCase() === 'i') setShowInfo((v) => !v);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, index, items.length, isTrash]);

  if (!item) return null;

  const uploaderName = item.uploadedByName;

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextCapturedAt = capturedDate
        ? `${capturedDate}T${item.capturedAt.slice(11) || '12:00:00.000Z'}`
        : item.capturedAt;

      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 20);

      const res = await api.updateMedia(item.id, {
        title: title.trim() || null,
        caption: caption.trim() || null,
        location: location.trim() || null,
        tags,
        capturedAt: nextCapturedAt,
        albumIds: selectedAlbums,
      });
      onUpdated(res.item);
      setSavedNote(true);
      window.setTimeout(() => setSavedNote(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const toggleAlbumCheck = (albumId: string) => {
    setSelectedAlbums((prev) =>
      prev.includes(albumId)
        ? prev.filter((id) => id !== albumId)
        : [...prev, albumId],
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col select-none"
      onTouchStart={(e) => {
        if (zoomed || e.touches.length !== 1) return;
        touchStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      }}
      onTouchEnd={(e) => {
        if (!touchStartRef.current || zoomed) return;
        const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
        const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
        touchStartRef.current = null;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx > 0) goPrev();
          else goNext();
        }
      }}
    >
      {/* Top Action Bar */}
      <div className="pt-safe px-3 sm:px-5 py-3 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 to-transparent z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">
              {item.title || item.caption || item.originalName}
            </p>
            <p className="text-[11px] text-white/65 truncate">
              {index + 1} / {items.length} · {formatDateTime(item.capturedAt)} ·{' '}
              {uploaderName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {item.mediaType === 'photo' && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              title={zoomed ? 'Reset zoom' : 'Zoom in'}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 hidden sm:flex items-center justify-center transition cursor-pointer"
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => triggerSingleDownload(item)}
            className="h-10 px-3 sm:px-4 rounded-full font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-contrast)',
            }}
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Download</span>
          </button>

          {!isTrash && (
            <button
              type="button"
              onClick={handleToggleFavorite}
              aria-label="Toggle favorite"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
                item.isFavorite
                  ? 'bg-rose-500/25 text-rose-400'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Heart
                className="w-4 h-4"
                fill={item.isFavorite ? 'currentColor' : 'none'}
              />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            aria-label="Details and notes"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              showInfo
                ? 'bg-white text-black'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Info className="w-4 h-4" />
          </button>

          {isTrash ? (
            <>
              <button
                type="button"
                onClick={() => onRestore(item.id)}
                title="Restore memory"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-emerald-500/40 flex items-center justify-center transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onDeletePermanent(item.id)}
                  title="Delete permanently"
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-red-500/60 flex items-center justify-center transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => onTrash(item.id)}
              title="Move to trash"
              aria-label="Move to trash"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-red-500/40 flex items-center justify-center transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content + Optional Details Sidebar */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        <div className="relative flex-1 min-h-0 flex items-center justify-center p-2 sm:p-6 overflow-hidden">
          {hasPrev && (
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous memory"
              className="hidden sm:flex absolute left-4 z-20 w-11 h-11 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          {item.mediaType === 'video' ? (
            <video
              key={item.id}
              src={getMediaFileUrl(item.id, false)}
              poster={item.hasThumb ? getMediaThumbUrl(item.id) : undefined}
              controls
              playsInline
              preload="metadata"
              className="max-h-full max-w-full rounded-xl shadow-2xl outline-none bg-black"
            />
          ) : (
            <img
              key={item.id}
              src={getMediaFileUrl(item.id, false)}
              alt={item.title || item.originalName}
              onClick={() => setZoomed((z) => !z)}
              className={`max-h-full max-w-full object-contain rounded-lg transition-transform duration-300 ${
                zoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'
              }`}
            />
          )}

          {hasNext && (
            <button
              type="button"
              onClick={goNext}
              aria-label="Next memory"
              className="hidden sm:flex absolute right-4 z-20 w-11 h-11 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 items-center justify-center transition cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>

        {/* Details & Edit Panel */}
        {showInfo && (
          <aside
            className="w-full lg:w-96 max-h-[55dvh] lg:max-h-full overflow-y-auto border-t lg:border-t-0 lg:border-l p-5 space-y-5 z-30"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">Memory Details</h3>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 lg:hidden cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDetails} className="space-y-3.5">
              <div>
                <label
                  className="block text-[11px] uppercase tracking-wider mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Give this moment a title..."
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label
                  className="block text-[11px] uppercase tracking-wider mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Love Note / Caption
                </label>
                <textarea
                  rows={3}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Write what made this day special..."
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none resize-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    className="flex items-center gap-1 text-[11px] uppercase tracking-wider mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <MapPin className="w-3 h-3" /> Place
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Where?"
                    className="w-full rounded-xl px-3 py-2 text-xs border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label
                    className="flex items-center gap-1 text-[11px] uppercase tracking-wider mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Calendar className="w-3 h-3" /> Date
                  </label>
                  <input
                    type="date"
                    value={capturedDate}
                    onChange={(e) => setCapturedDate(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label
                  className="block text-[11px] uppercase tracking-wider mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Tags (comma separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="date night, anniversary, trip"
                  className="w-full rounded-xl px-3 py-2 text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {albums.length > 0 && (
                <div>
                  <span
                    className="flex items-center gap-1 text-[11px] uppercase tracking-wider mb-2"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <FolderHeart className="w-3 h-3" /> Albums
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {albums.map((album) => {
                      const active = selectedAlbums.includes(album.id);
                      return (
                        <button
                          key={album.id}
                          type="button"
                          onClick={() => toggleAlbumCheck(album.id)}
                          className="px-2.5 py-1 rounded-full text-xs border transition cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? 'var(--accent-soft)'
                              : 'var(--bg-elevated)',
                            borderColor: active
                              ? 'var(--accent)'
                              : 'var(--border-subtle)',
                            color: active ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {album.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {savedNote ? 'Saved!' : 'Save Details'}
              </button>
            </form>

            {/* Technical Metadata */}
            <div
              className="pt-4 border-t text-xs space-y-2"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>File</span>
                <span className="truncate max-w-[200px] font-mono-num">
                  {item.originalName}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Size</span>
                <span className="font-mono-num">{formatBytes(item.sizeBytes)}</span>
              </div>
              {item.width && item.height && (
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>Dimensions</span>
                  <span className="font-mono-num">
                    {item.width} × {item.height}
                  </span>
                </div>
              )}
              {item.durationSec !== null && (
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>Duration</span>
                  <span className="font-mono-num">
                    {formatDuration(item.durationSec)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  <User className="w-3 h-3" /> Saved by
                </span>
                <span>{uploaderName}</span>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Bottom caption preview when info panel closed */}
      {!showInfo && (item.caption || item.location) && (
        <div className="pb-safe px-4 py-3 text-center bg-gradient-to-t from-black/85 to-transparent">
          {item.caption && (
            <p className="text-xs sm:text-sm text-white/90 max-w-2xl mx-auto line-clamp-2">
              {item.caption}
            </p>
          )}
          {item.location && (
            <p className="text-[11px] text-white/60 mt-0.5 flex items-center justify-center gap-1">
              <MapPin className="w-3 h-3" /> {item.location}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
