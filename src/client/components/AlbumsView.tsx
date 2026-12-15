import React, { useState } from 'react';
import {
  FolderHeart,
  Image as ImageIcon,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { AlbumItem } from '../../shared/types';
import { api, getMediaThumbUrl } from '../lib/api';

interface AlbumsViewProps {
  albums: AlbumItem[];
  onSelectAlbum: (album: AlbumItem) => void;
  onAlbumCreated: (album: AlbumItem) => void;
  onAlbumUpdated: (album: AlbumItem) => void;
  onAlbumDeleted: (id: string) => void;
}

export const AlbumsView: React.FC<AlbumsViewProps> = ({
  albums,
  onSelectAlbum,
  onAlbumCreated,
  onAlbumUpdated,
  onAlbumDeleted,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<AlbumItem | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditingAlbum(null);
    setName('');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (album: AlbumItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingAlbum(album);
    setName(album.name);
    setDescription(album.description || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (editingAlbum) {
        const res = await api.updateAlbum(editingAlbum.id, {
          name: name.trim(),
          description: description.trim() || null,
        });
        onAlbumUpdated(res.album);
      } else {
        const res = await api.createAlbum({
          name: name.trim(),
          description: description.trim() || null,
        });
        onAlbumCreated(res.album);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (album: AlbumItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (
      !window.confirm(
        `Delete album "${album.name}"? Your photos and videos will remain safe in the vault.`,
      )
    ) {
      return;
    }
    await api.deleteAlbum(album.id);
    onAlbumDeleted(album.id);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-semibold">Our Albums</h2>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Organize trips, date nights, and milestones into private collections
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-contrast)',
          }}
        >
          <Plus className="w-4 h-4" />
          New Album
        </button>
      </div>

      {albums.length === 0 ? (
        <div
          className="rounded-3xl border border-dashed p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div
            className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <FolderHeart className="w-7 h-7" />
          </div>
          <h3 className="font-display text-2xl font-semibold">No albums yet</h3>
          <p className="text-xs sm:text-sm mt-1 max-w-sm mx-auto" style={{ color: 'var(--text-muted)' }}>
            Create your first shared album for trips, birthdays, or everyday little moments.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 px-5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-contrast)',
            }}
          >
            <Plus className="w-4 h-4" /> Create First Album
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {albums.map((album) => (
            <div
              key={album.id}
              onClick={() => onSelectAlbum(album)}
              className="group rounded-2xl overflow-hidden border transition hover:-translate-y-0.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div
                className="relative aspect-[4/3] overflow-hidden flex items-center justify-center"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              >
                {album.coverMediaId && album.coverHasThumb ? (
                  <img
                    src={getMediaThumbUrl(album.coverMediaId)}
                    alt={album.name}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <ImageIcon
                    className="w-10 h-10 opacity-30"
                    style={{ color: 'var(--accent)' }}
                  />
                )}

                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    aria-label="Edit album"
                    onClick={(e) => openEdit(album, e)}
                    className="w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-md flex items-center justify-center cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete album"
                    onClick={(e) => handleDelete(album, e)}
                    className="w-8 h-8 rounded-full bg-black/60 hover:bg-red-500/80 text-white backdrop-blur-md flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/60 text-white backdrop-blur-md">
                  {album.mediaCount} {album.mediaCount === 1 ? 'memory' : 'memories'}
                </div>
              </div>

              <div className="p-4">
                <h3 className="font-display text-xl font-semibold truncate">
                  {album.name}
                </h3>
                {album.description ? (
                  <p
                    className="text-xs mt-1 line-clamp-2"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {album.description}
                  </p>
                ) : (
                  <p className="text-xs mt-1 opacity-50" style={{ color: 'var(--text-muted)' }}>
                    Tap to open collection
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Album Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl border p-6 shadow-2xl space-y-4"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">
                {editingAlbum ? 'Edit Album' : 'New Album'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  className="block text-xs font-medium uppercase tracking-wider mb-1.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Album Name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Goa Sunset Trip"
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label
                  className="block text-xs font-medium uppercase tracking-wider mb-1.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Description (optional)
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short note about these memories..."
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm border outline-none resize-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium border cursor-pointer"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {saving ? 'Saving...' : editingAlbum ? 'Save Changes' : 'Create Album'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
