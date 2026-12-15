import React, { useState } from 'react';
import {
  CheckSquare,
  Download,
  FolderPlus,
  Heart,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { AlbumItem, MediaItem } from '../../shared/types';
import { downloadItemsAsZip } from '../lib/api';

interface BulkActionBarProps {
  selectedItems: MediaItem[];
  albums: AlbumItem[];
  isTrash?: boolean;
  isAdmin?: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onFavoriteSelected: () => void;
  onTrashSelected: () => void;
  onRestoreSelected: () => void;
  onDeletePermanentSelected: () => void;
  onAddToAlbum: (albumId: string) => void;
}

export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  selectedItems,
  albums,
  isTrash = false,
  isAdmin = false,
  onSelectAll,
  onClear,
  onFavoriteSelected,
  onTrashSelected,
  onRestoreSelected,
  onDeletePermanentSelected,
  onAddToAlbum,
}) => {
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState('');
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);

  if (selectedItems.length === 0) return null;

  const handleBulkDownload = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    setZipProgress('');
    try {
      await downloadItemsAsZip(selectedItems, (done, total) => {
        if (total > 1) setZipProgress(`${done}/${total}`);
      });
    } finally {
      setDownloadingZip(false);
      setZipProgress('');
    }
  };

  return (
    <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl">
      <div className="glass-panel rounded-2xl px-3.5 py-2.5 shadow-2xl flex flex-wrap items-center justify-between gap-2 relative">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClear}
            className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            aria-label="Clear selection"
          >
            <X className="w-4 h-4" />
          </button>
          <span className="text-xs font-semibold">
            {selectedItems.length} selected
          </span>
          <button
            type="button"
            onClick={onSelectAll}
            className="text-[11px] px-2 py-1 rounded-lg hover:bg-white/10 flex items-center gap-1 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <CheckSquare className="w-3.5 h-3.5" /> All
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {!isTrash ? (
            <>
              <button
                type="button"
                disabled={downloadingZip}
                onClick={handleBulkDownload}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                {downloadingZip ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {downloadingZip
                  ? `Packing ${zipProgress}`
                  : selectedItems.length > 1
                    ? 'Download ZIP'
                    : 'Download'}
              </button>

              <button
                type="button"
                onClick={onFavoriteSelected}
                className="p-2 rounded-xl hover:bg-white/10 text-rose-400 cursor-pointer"
                title="Mark favorites"
              >
                <Heart className="w-4 h-4" />
              </button>

              {albums.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setAlbumPickerOpen((v) => !v)}
                    className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
                    title="Add to album"
                  >
                    <FolderPlus className="w-4 h-4" />
                  </button>
                  {albumPickerOpen && (
                    <div
                      className="absolute bottom-11 right-0 w-48 rounded-2xl border p-1.5 shadow-2xl space-y-0.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                      }}
                    >
                      {albums.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            onAddToAlbum(a.id);
                            setAlbumPickerOpen(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-white/10 truncate cursor-pointer"
                        >
                          {a.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onTrashSelected}
                className="p-2 rounded-xl hover:bg-red-500/20 text-red-400 cursor-pointer"
                title="Move to trash"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onRestoreSelected}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onDeletePermanentSelected}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-red-500/20 text-red-300 hover:bg-red-500/30 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Forever
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
