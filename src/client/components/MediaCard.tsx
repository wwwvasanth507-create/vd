import React, { useState } from 'react';
import {
  Check,
  Download,
  Film,
  Heart,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { MediaItem } from '../../shared/types';
import { getMediaThumbUrl, triggerSingleDownload } from '../lib/api';
import { formatDuration, formatShortDate } from '../lib/format';

interface MediaCardProps {
  item: MediaItem;
  layout: 'masonry' | 'grid';
  selected: boolean;
  selectMode: boolean;
  isTrash?: boolean;
  isAdmin?: boolean;
  onOpen: (item: MediaItem) => void;
  onToggleSelect: (id: string) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onRestore?: (id: string) => void;
  onDeletePermanent?: (id: string) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  item,
  layout,
  selected,
  selectMode,
  isTrash = false,
  isAdmin = false,
  onOpen,
  onToggleSelect,
  onToggleFavorite,
  onRestore,
  onDeletePermanent,
}) => {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const clampedRatio =
    item.width && item.height
      ? Math.min(1.85, Math.max(0.55, item.width / item.height))
      : item.mediaType === 'video'
        ? 1.33
        : 0.85;

  const uploaderName = item.uploadedByName;

  const handleCardClick = () => {
    if (selectMode) {
      onToggleSelect(item.id);
    } else {
      onOpen(item);
    }
  };

  const canShowThumb = (item.hasThumb || item.mediaType === 'photo') && !imgError;

  return (
    <div
      className="group relative rounded-2xl overflow-hidden border transition-all duration-200 cursor-pointer select-none"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
        boxShadow: selected ? '0 0 0 2px var(--accent)' : undefined,
        aspectRatio: layout === 'grid' ? '1 / 1' : String(clampedRatio),
      }}
      onClick={handleCardClick}
    >
      {/* Media Thumbnail */}
      {canShowThumb ? (
        <img
          src={getMediaThumbUrl(item.id)}
          alt={item.title || item.caption || item.originalName}
          loading="lazy"
          decoding="async"
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgError(true)}
          className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03] ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center opacity-70">
          <Film className="w-8 h-8" style={{ color: 'var(--accent)' }} />
          <span className="text-[11px] truncate max-w-full">{item.originalName}</span>
        </div>
      )}

      {!imgLoaded && canShowThumb && (
        <div className="absolute inset-0 animate-pulse bg-white/5" />
      )}

      {/* Subtle gradient overlay */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/35 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200" />

      {/* Video Play Center Badge */}
      {item.mediaType === 'video' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-md border border-white/25 flex items-center justify-center text-white shadow-lg transition-transform group-hover:scale-110">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>
      )}

      {/* Top Left: Select checkbox */}
      <button
        type="button"
        aria-label={selected ? 'Deselect item' : 'Select item'}
        onClick={(e) => {
          e.stopPropagation();
          onToggleSelect(item.id);
        }}
        className={`absolute top-2.5 left-2.5 w-7 h-7 rounded-full flex items-center justify-center border transition cursor-pointer ${
          selected
            ? 'opacity-100 scale-100'
            : selectMode
              ? 'opacity-95 bg-black/45 border-white/40 text-white'
              : 'opacity-0 group-hover:opacity-100 bg-black/45 border-white/40 text-white'
        }`}
        style={
          selected
            ? {
                backgroundColor: 'var(--accent)',
                borderColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }
            : undefined
        }
      >
        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
      </button>

      {/* Top Right: Favorite toggle */}
      {!isTrash && (
        <button
          type="button"
          aria-label={item.isFavorite ? 'Remove favorite' : 'Mark favorite'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(item);
          }}
          className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md transition cursor-pointer ${
            item.isFavorite
              ? 'opacity-100 bg-black/50 text-rose-400'
              : 'opacity-85 sm:opacity-0 sm:group-hover:opacity-100 bg-black/45 text-white/90 hover:text-rose-300'
          }`}
        >
          <Heart
            className="w-4 h-4"
            fill={item.isFavorite ? 'currentColor' : 'none'}
          />
        </button>
      )}

      {/* Bottom Meta & Actions */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-end justify-between gap-2">
        <div className="min-w-0 flex flex-col gap-1">
          {item.mediaType === 'video' && item.durationSec !== null && (
            <span className="inline-flex items-center gap-1 self-start px-2 py-0.5 rounded-full text-[10px] font-mono-num font-medium bg-black/65 text-white backdrop-blur-md">
              <Film className="w-2.5 h-2.5" />
              {formatDuration(item.durationSec)}
            </span>
          )}
          <div className="opacity-0 group-hover:opacity-100 transition-opacity hidden sm:block">
            <p className="text-[11px] font-medium text-white truncate drop-shadow">
              {item.title || item.caption || formatShortDate(item.capturedAt)}
            </p>
            <p className="text-[10px] text-white/75 truncate">
              by {uploaderName}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        {isTrash ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              title="Restore"
              aria-label="Restore memory"
              onClick={(e) => {
                e.stopPropagation();
                onRestore?.(item.id);
              }}
              className="w-8 h-8 rounded-full bg-black/60 hover:bg-emerald-500/80 text-white backdrop-blur-md flex items-center justify-center transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            {isAdmin && (
              <button
                type="button"
                title="Delete permanently"
                aria-label="Delete permanently"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeletePermanent?.(item.id);
                }}
                className="w-8 h-8 rounded-full bg-black/60 hover:bg-red-500/85 text-white backdrop-blur-md flex items-center justify-center transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            title="Download original"
            aria-label={`Download ${item.originalName}`}
            onClick={(e) => {
              e.stopPropagation();
              triggerSingleDownload(item);
            }}
            className="w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white backdrop-blur-md flex items-center justify-center transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100 shrink-0 cursor-pointer border border-white/15"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
