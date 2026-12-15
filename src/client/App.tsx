import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarHeart,
  CheckSquare,
  Crown,
  Download,
  Film,
  FolderHeart,
  Grid,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Lock,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import type {
  AlbumItem,
  AuthSession,
  MediaItem,
  PublicUser,
  UploaderOption,
  VaultPublicConfig,
  VaultStats,
} from '../shared/types';
import { AlbumsView } from './components/AlbumsView';
import { BulkActionBar } from './components/BulkActionBar';
import { GalleryGrid } from './components/GalleryGrid';
import { LightboxModal } from './components/LightboxModal';
import { LockScreen } from './components/LockScreen';
import { SettingsModal } from './components/SettingsModal';
import { UploadModal } from './components/UploadModal';
import { UsersModal } from './components/UsersModal';
import { api, ApiError, downloadItemsAsZip } from './lib/api';
import { formatBytes, getDaysTogether } from './lib/format';

type NavSection = 'all' | 'photos' | 'videos' | 'favorites' | 'albums' | 'trash';

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const [colorMode, setColorMode] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('vault_color_mode');
    return saved === 'light' ? 'light' : 'dark';
  });

  // Navigation & Filters
  const [section, setSection] = useState<NavSection>('all');
  const [activeAlbum, setActiveAlbum] = useState<AlbumItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [uploaderFilter, setUploaderFilter] = useState('');
  const [sortBy, setSortBy] = useState('captured_desc');
  const [layout, setLayout] = useState<'masonry' | 'grid'>(() => {
    return localStorage.getItem('vault_layout') === 'grid' ? 'grid' : 'masonry';
  });

  // Data
  const [items, setItems] = useState<MediaItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [uploaders, setUploaders] = useState<UploaderOption[]>([]);
  const [stats, setStats] = useState<VaultStats | null>(null);

  // Interactive UI states
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [globalDragOver, setGlobalDragOver] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloadingAlbum, setDownloadingAlbum] = useState(false);
  const [albumDownloadProgress, setAlbumDownloadProgress] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  }, []);

  // Sync theme classes on <html>
  const effectiveAccent = session?.vault?.accentTheme || 'rosewood';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(colorMode);
    root.setAttribute('data-accent', effectiveAccent);
    localStorage.setItem('vault_color_mode', colorMode);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', colorMode === 'dark' ? '#0d0a0d' : '#faf6f3');
    }
  }, [colorMode, effectiveAccent]);

  useEffect(() => {
    localStorage.setItem('vault_layout', layout);
  }, [layout]);

  // Debounce search
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 260);
    return () => window.clearTimeout(id);
  }, [searchQuery]);

  // Check initial auth status
  const checkAuth = useCallback(async () => {
    try {
      const s = await api.authStatus();
      setSession(s);
      setBootError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to reach vault API');
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const refreshMetadata = useCallback(async () => {
    try {
      const [nextStats, nextAlbums, nextUploaders] = await Promise.all([
        api.getStats(),
        api.listAlbums(),
        api.listUploaders(),
      ]);
      setStats(nextStats);
      setAlbums(nextAlbums.albums);
      setUploaders(nextUploaders.uploaders);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        checkAuth();
      }
    }
  }, [checkAuth]);

  const fetchMedia = useCallback(
    async (offset = 0, append = false) => {
      if (!session?.authenticated) return;
      if (section === 'albums' && !activeAlbum) return;

      if (append) setLoadingMore(true);
      else setLoadingMedia(true);

      try {
        const res = await api.listMedia({
          type:
            section === 'photos'
              ? 'photo'
              : section === 'videos'
                ? 'video'
                : 'all',
          favorite: section === 'favorites',
          trash: section === 'trash',
          albumId: activeAlbum?.id || undefined,
          uploadedBy: uploaderFilter || undefined,
          q: debouncedQuery || undefined,
          sort: sortBy,
          limit: 48,
          offset,
        });

        setTotalItems(res.total);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          checkAuth();
        }
      } finally {
        setLoadingMedia(false);
        setLoadingMore(false);
      }
    },
    [
      session?.authenticated,
      section,
      activeAlbum,
      uploaderFilter,
      debouncedQuery,
      sortBy,
      checkAuth,
    ],
  );

  useEffect(() => {
    if (session?.authenticated) {
      refreshMetadata();
    }
  }, [session?.authenticated, refreshMetadata]);

  useEffect(() => {
    if (session?.authenticated) {
      setSelectedIds(new Set());
      setSelectMode(false);
      fetchMedia(0, false);
    }
  }, [session?.authenticated, fetchMedia]);

  // Global drag & drop onto gallery
  useEffect(() => {
    if (!session?.authenticated) return;
    let dragCounter = 0;

    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter++;
        setGlobalDragOver(true);
      }
    };
    const onDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setGlobalDragOver(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      dragCounter = 0;
      setGlobalDragOver(false);
      if (e.dataTransfer?.files?.length && !uploadOpen) {
        e.preventDefault();
        setDroppedFiles(Array.from(e.dataTransfer.files));
        setUploadOpen(true);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [session?.authenticated, uploadOpen]);

  const handleLockVault = async () => {
    await api.logout().catch(() => undefined);
    setItems([]);
    setLightboxId(null);
    setSettingsOpen(false);
    setUsersOpen(false);
    setSession((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : null,
    );
    checkAuth();
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (next.size > 0) setSelectMode(true);
      return next;
    });
  };

  const handleToggleFavorite = async (item: MediaItem) => {
    const res = await api.updateMedia(item.id, { isFavorite: !item.isFavorite });
    setItems((prev) => {
      if (section === 'favorites' && !res.item.isFavorite) {
        return prev.filter((x) => x.id !== item.id);
      }
      return prev.map((x) => (x.id === item.id ? res.item : x));
    });
    refreshMetadata();
  };

  const handleTrashOne = async (id: string) => {
    await api.bulkAction({ action: 'trash', ids: [id] });
    setItems((prev) => prev.filter((x) => x.id !== id));
    if (lightboxId === id) setLightboxId(null);
    refreshMetadata();
  };

  const handleRestoreOne = async (id: string) => {
    await api.bulkAction({ action: 'restore', ids: [id] });
    setItems((prev) => prev.filter((x) => x.id !== id));
    if (lightboxId === id) setLightboxId(null);
    refreshMetadata();
  };

  const handleDeletePermanentOne = async (id: string) => {
    if (!window.confirm('Permanently delete this memory from Cloudflare R2?')) return;
    await api.bulkAction({ action: 'delete_permanent', ids: [id] });
    setItems((prev) => prev.filter((x) => x.id !== id));
    if (lightboxId === id) setLightboxId(null);
    refreshMetadata();
  };

  const selectedItems = useMemo(
    () => items.filter((i) => selectedIds.has(i.id)),
    [items, selectedIds],
  );

  const handleBulkFavorite = async () => {
    const ids = Array.from(selectedIds);
    await api.bulkAction({ action: 'favorite', ids });
    setItems((prev) =>
      prev.map((x) => (selectedIds.has(x.id) ? { ...x, isFavorite: true } : x)),
    );
    setSelectedIds(new Set());
    setSelectMode(false);
    refreshMetadata();
  };

  const handleBulkTrash = async () => {
    const ids = Array.from(selectedIds);
    await api.bulkAction({ action: 'trash', ids });
    setItems((prev) => prev.filter((x) => !selectedIds.has(x.id)));
    setSelectedIds(new Set());
    setSelectMode(false);
    refreshMetadata();
  };

  const handleBulkRestore = async () => {
    const ids = Array.from(selectedIds);
    await api.bulkAction({ action: 'restore', ids });
    setItems((prev) => prev.filter((x) => !selectedIds.has(x.id)));
    setSelectedIds(new Set());
    setSelectMode(false);
    refreshMetadata();
  };

  const handleBulkDeletePermanent = async () => {
    const ids = Array.from(selectedIds);
    if (
      !window.confirm(
        `Permanently delete ${ids.length} selected items from R2? This cannot be undone.`,
      )
    ) {
      return;
    }
    await api.bulkAction({ action: 'delete_permanent', ids });
    setItems((prev) => prev.filter((x) => !selectedIds.has(x.id)));
    setSelectedIds(new Set());
    setSelectMode(false);
    refreshMetadata();
  };

  const handleBulkAddToAlbum = async (albumId: string) => {
    const ids = Array.from(selectedIds);
    await api.bulkAction({ action: 'add_to_album', ids, albumId });
    setSelectedIds(new Set());
    setSelectMode(false);
    refreshMetadata();
    showToast(`Added ${ids.length} ${ids.length === 1 ? 'memory' : 'memories'} to album`);
  };

  const handleDownloadEntireAlbum = async () => {
    if (!activeAlbum || items.length === 0 || downloadingAlbum) return;
    setDownloadingAlbum(true);
    setAlbumDownloadProgress('');
    try {
      const allAlbumItems: MediaItem[] = [];
      let offset = 0;
      while (allAlbumItems.length < 500) {
        const res = await api.listMedia({
          albumId: activeAlbum.id,
          limit: 100,
          offset,
        });
        allAlbumItems.push(...res.items);
        if (!res.nextCursor || res.items.length === 0) break;
        offset = Number.parseInt(res.nextCursor, 10);
      }
      await downloadItemsAsZip(allAlbumItems, (done, total) => {
        if (total > 1) setAlbumDownloadProgress(`${done}/${total}`);
      });
      showToast(`Downloaded "${activeAlbum.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed', 'err');
    } finally {
      setDownloadingAlbum(false);
      setAlbumDownloadProgress('');
    }
  };

  const navigateSection = (next: NavSection) => {
    setSection(next);
    if (next !== 'albums') setActiveAlbum(null);
    setMobileDrawerOpen(false);
  };

  // Loading / Boot error screen
  if (!session) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center p-6 text-center gap-3">
        {bootError ? (
          <>
            <p className="text-sm text-red-400">{bootError}</p>
            <button
              type="button"
              onClick={checkAuth}
              className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }}
            >
              Retry
            </button>
          </>
        ) : (
          <Loader2
            className="w-7 h-7 animate-spin"
            style={{ color: 'var(--accent)' }}
          />
        )}
      </div>
    );
  }

  // Unauthenticated -> Username & Password Lock Screen
  if (!session.authenticated || !session.user || !session.vault) {
    return (
      <LockScreen
        session={session}
        onAuthenticated={(next) => {
          setSession(next);
        }}
      />
    );
  }

  const user: PublicUser = session.user;
  const vault: VaultPublicConfig = session.vault;
  const isAdmin = user.role === 'admin';
  const daysTogether = getDaysTogether(vault.anniversaryDate);
  const showingGallery = section !== 'albums' || Boolean(activeAlbum);

  const navLinks: Array<{
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: 'all',
      label: 'All Moments',
      icon: <Sparkles className="w-4 h-4" />,
      count: stats?.totalCount,
    },
    {
      id: 'photos',
      label: 'Photos',
      icon: <ImageIcon className="w-4 h-4" />,
      count: stats?.photoCount,
    },
    {
      id: 'videos',
      label: 'Videos',
      icon: <Film className="w-4 h-4" />,
      count: stats?.videoCount,
    },
    {
      id: 'favorites',
      label: 'Favorites',
      icon: <Heart className="w-4 h-4" />,
      count: stats?.favoriteCount,
    },
    {
      id: 'albums',
      label: 'Albums',
      icon: <FolderHeart className="w-4 h-4" />,
      count: stats?.albumCount,
    },
    {
      id: 'trash',
      label: 'Recently Deleted',
      icon: <Trash2 className="w-4 h-4" />,
      count: stats?.trashCount,
    },
  ];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full p-4">
      {/* Vault & Signed-In User Card */}
      <div className="px-2 pt-1 pb-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <Heart className="w-4 h-4 fill-current" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold leading-tight truncate">
              {vault.vaultName}
            </h1>
            <p className="text-[11px] truncate flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              {isAdmin && <Crown className="w-3 h-3 shrink-0" style={{ color: 'var(--accent)' }} />}
              <span className="truncate">
                {user.displayName} (@{user.username})
              </span>
            </p>
          </div>
        </div>

        {daysTogether !== null && (
          <div
            className="mt-3 px-3 py-1.5 rounded-xl text-[11px] font-medium flex items-center gap-1.5"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <CalendarHeart className="w-3.5 h-3.5 shrink-0" />
            <span>Day {daysTogether.toLocaleString()} together</span>
          </div>
        )}

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setUsersOpen(true);
            }}
            className="mt-3 w-full px-3 py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 transition cursor-pointer hover:opacity-90"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
            }}
          >
            <Users className="w-3.5 h-3.5" />
            Manage Love IDs
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto py-4 space-y-1">
        {navLinks.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateSection(item.id)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <span className="flex items-center gap-2.5">
                {item.icon}
                {item.label}
              </span>
              {typeof item.count === 'number' && (
                <span
                  className="text-[11px] font-mono-num opacity-75"
                  style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Controls */}
      <div
        className="pt-3 border-t space-y-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {stats && (
          <div
            className="px-3 py-2 rounded-xl text-[11px] flex items-center justify-between"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
            }}
          >
            <span>R2 Storage</span>
            <span className="font-mono-num font-medium">
              {formatBytes(stats.totalBytes)}
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setColorMode((m) => (m === 'dark' ? 'light' : 'dark'))}
            className="px-2.5 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 hover:opacity-80 cursor-pointer"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {colorMode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" /> Light
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" /> Dark
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setSettingsOpen(true);
            }}
            className="px-2.5 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 hover:opacity-80 cursor-pointer"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Settings className="w-3.5 h-3.5" /> Settings
          </button>
        </div>

        <button
          type="button"
          onClick={handleLockVault}
          className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 transition hover:bg-red-500/10 hover:text-red-400 cursor-pointer"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <Lock className="w-3.5 h-3.5" /> Sign Out &amp; Lock
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row">
      {/* Desktop / Laptop Left Sidebar */}
      <aside
        className="hidden lg:block w-64 shrink-0 sticky top-0 h-dvh border-r"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/65 backdrop-blur-sm flex"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <aside
            className="w-72 max-w-[85vw] h-full border-r shadow-2xl pt-safe pb-safe"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-24 lg:pb-8">
        {/* Sticky Top Header */}
        <header
          className="sticky top-0 z-30 glass-panel border-x-0 border-t-0 pt-safe"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="px-3.5 sm:px-6 py-3 flex items-center justify-between gap-2.5">
            {/* Mobile & Tablet Left Menu + Title */}
            <div className="flex items-center gap-2.5 min-w-0 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open menu"
                className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-xl font-semibold truncate leading-none">
                  {vault.vaultName}
                </h1>
                <p
                  className="text-[11px] truncate mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {user.displayName} (@{user.username})
                </p>
              </div>
            </div>

            {/* Desktop Search Input */}
            <div className="hidden md:flex flex-1 max-w-md relative">
              <Search
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search captions, places, filenames..."
                className="w-full rounded-xl pl-10 pr-4 py-2 text-xs border outline-none transition"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                aria-label="Search memories"
                className="md:hidden w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: mobileSearchOpen
                    ? 'var(--accent-soft)'
                    : 'var(--bg-elevated)',
                  borderColor: mobileSearchOpen
                    ? 'var(--accent)'
                    : 'var(--border-subtle)',
                }}
              >
                <Search className="w-4 h-4" />
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setUsersOpen(true)}
                  title="Manage Love IDs & Passwords"
                  aria-label="Manage Love IDs"
                  className="lg:hidden w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                  }}
                >
                  <Users className="w-4 h-4" />
                </button>
              )}

              {showingGallery && items.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLayout((l) => (l === 'masonry' ? 'grid' : 'masonry'))
                    }
                    title={layout === 'masonry' ? 'Switch to Square Grid' : 'Switch to Masonry'}
                    className="w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {layout === 'masonry' ? (
                      <Grid className="w-4 h-4" />
                    ) : (
                      <LayoutGrid className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (selectMode) {
                        setSelectMode(false);
                        setSelectedIds(new Set());
                      } else {
                        setSelectMode(true);
                      }
                    }}
                    title="Select multiple items"
                    className="h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: selectMode
                        ? 'var(--accent-soft)'
                        : 'var(--bg-elevated)',
                      borderColor: selectMode
                        ? 'var(--accent)'
                        : 'var(--border-subtle)',
                      color: selectMode ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {selectMode ? 'Done' : 'Select'}
                    </span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setDroppedFiles([]);
                  setUploadOpen(true);
                }}
                className="h-9 px-3 sm:px-4 rounded-xl text-xs font-semibold hidden sm:flex items-center gap-1.5 shadow-lg cursor-pointer transition hover:opacity-95"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                <Plus className="w-4 h-4" />
                Save Photos / Videos
              </button>

              <button
                type="button"
                onClick={handleLockVault}
                title="Sign Out & Lock"
                aria-label="Sign Out & Lock"
                className="lg:hidden w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <Lock className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile Expandable Search */}
          {mobileSearchOpen && (
            <div className="px-3.5 pb-3 md:hidden">
              <div className="relative">
                <Search
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="search"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search captions, places, filenames..."
                  className="w-full rounded-xl pl-10 pr-9 py-2.5 text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Filter & Sort Ribbon when in Gallery */}
          {showingGallery && (
            <div className="px-3.5 sm:px-6 pb-2.5 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="flex lg:hidden items-center gap-1.5 mr-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'photos', label: 'Photos' },
                      { id: 'videos', label: 'Videos' },
                      { id: 'favorites', label: 'Favorites' },
                    ] as const
                  ).map((tab) => {
                    const active = section === tab.id && !activeAlbum;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => navigateSection(tab.id)}
                        className="px-3 py-1 rounded-full text-[11px] font-medium border whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: active
                            ? 'var(--accent)'
                            : 'var(--bg-elevated)',
                          borderColor: active
                            ? 'var(--accent)'
                            : 'var(--border-subtle)',
                          color: active
                            ? 'var(--accent-contrast)'
                            : 'var(--text-secondary)',
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <select
                  aria-label="Filter by uploader"
                  value={uploaderFilter}
                  onChange={(e) => setUploaderFilter(e.target.value)}
                  className="rounded-full px-3 py-1 text-[11px] border outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <option value="">Saved by Everyone</option>
                  {uploaders.map((u) => (
                    <option key={u.id} value={u.id}>
                      By {u.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className="text-[11px] font-mono-num hidden sm:inline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {totalItems} {totalItems === 1 ? 'item' : 'items'}
                </span>
                <select
                  aria-label="Sort order"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="rounded-full px-3 py-1 text-[11px] border outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <option value="captured_desc">Date: Newest</option>
                  <option value="captured_asc">Date: Oldest</option>
                  <option value="newest">Recently Uploaded</option>
                  <option value="largest">Largest Files</option>
                </select>
              </div>
            </div>
          )}
        </header>

        {/* Workspace Body */}
        <main className="flex-1 p-3.5 sm:p-6 max-w-[1800px] w-full mx-auto space-y-5">
          {/* Active Album Header Banner */}
          {activeAlbum && (
            <div
              className="rounded-2xl p-4 sm:p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveAlbum(null);
                    setSection('albums');
                  }}
                  className="text-xs font-medium flex items-center gap-1 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Albums
                </button>
                <h2 className="font-display text-3xl font-semibold">
                  {activeAlbum.name}
                </h2>
                {activeAlbum.description && (
                  <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                    {activeAlbum.description}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {items.length > 0 && (
                  <button
                    type="button"
                    disabled={downloadingAlbum}
                    onClick={handleDownloadEntireAlbum}
                    className="px-4 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {downloadingAlbum ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {downloadingAlbum
                      ? `Packing ${albumDownloadProgress}`
                      : 'Download Album'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDroppedFiles([]);
                    setUploadOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" /> Add to Album
                </button>
              </div>
            </div>
          )}

          {/* Trash Banner */}
          {section === 'trash' && (
            <div
              className="rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div>
                <h2 className="font-display text-2xl font-semibold">Recently Deleted</h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Restore memories anytime{isAdmin ? ', or delete permanently to free Cloudflare R2 space.' : '.'}
                </p>
              </div>
              {isAdmin && items.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      !window.confirm(
                        'Permanently delete everything in Trash? This cannot be undone.',
                      )
                    ) {
                      return;
                    }
                    await api.emptyTrash();
                    setItems([]);
                    setTotalItems(0);
                    refreshMetadata();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border border-red-400/30 text-red-400 hover:bg-red-500/10 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Empty Trash
                </button>
              )}
            </div>
          )}

          {/* Main Section Switcher */}
          {section === 'albums' && !activeAlbum ? (
            <AlbumsView
              albums={albums}
              onSelectAlbum={(album) => setActiveAlbum(album)}
              onAlbumCreated={(album) => {
                setAlbums((prev) => [album, ...prev]);
                refreshMetadata();
              }}
              onAlbumUpdated={(album) =>
                setAlbums((prev) => prev.map((a) => (a.id === album.id ? album : a)))
              }
              onAlbumDeleted={(id) => {
                setAlbums((prev) => prev.filter((a) => a.id !== id));
                refreshMetadata();
              }}
            />
          ) : loadingMedia ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[4/5] rounded-2xl animate-pulse"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div
              className="rounded-3xl border border-dashed p-10 sm:p-16 text-center"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <div
                className="w-16 h-16 mx-auto rounded-2xl flex items-center justify-center mb-4"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                {section === 'trash' ? (
                  <Trash2 className="w-7 h-7" />
                ) : section === 'favorites' ? (
                  <Heart className="w-7 h-7" />
                ) : (
                  <UploadCloud className="w-7 h-7" />
                )}
              </div>
              <h2 className="font-display text-3xl font-semibold">
                {debouncedQuery
                  ? 'No matching memories'
                  : section === 'trash'
                    ? 'Trash is empty'
                    : section === 'favorites'
                      ? 'No favorites marked yet'
                      : 'Your private vault is ready'}
              </h2>
              <p
                className="text-xs sm:text-sm mt-2 max-w-md mx-auto"
                style={{ color: 'var(--text-muted)' }}
              >
                {debouncedQuery
                  ? `Nothing matched "${debouncedQuery}". Try clearing your search.`
                  : section === 'trash'
                    ? 'Deleted photos and videos appear here before permanent removal.'
                    : 'Upload your favorite photos and videos in full resolution — safe, private, and ready to view or download on any device.'}
              </p>
              {section !== 'trash' && !debouncedQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setDroppedFiles([]);
                    setUploadOpen(true);
                  }}
                  className="mt-5 px-6 py-3 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Plus className="w-4 h-4" /> Save First Photos &amp; Videos
                </button>
              )}
            </div>
          ) : (
            <>
              <GalleryGrid
                items={items}
                layout={layout}
                selectedIds={selectedIds}
                selectMode={selectMode}
                isTrash={section === 'trash'}
                isAdmin={isAdmin}
                onOpen={(item) => setLightboxId(item.id)}
                onToggleSelect={toggleSelectId}
                onToggleFavorite={handleToggleFavorite}
                onRestore={handleRestoreOne}
                onDeletePermanent={handleDeletePermanentOne}
              />

              {items.length < totalItems && (
                <div className="pt-4 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchMedia(items.length, true)}
                    className="px-6 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                    }}
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Load More ({items.length} of {totalItems})
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 glass-panel border-x-0 border-b-0 pb-safe px-2 pt-1.5 flex items-center justify-around"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={() => navigateSection('all')}
          className="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-xl text-[10px] font-medium cursor-pointer"
          style={{
            color: section === 'all' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          <Sparkles className="w-5 h-5" />
          Moments
        </button>

        <button
          type="button"
          onClick={() => navigateSection('albums')}
          className="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-xl text-[10px] font-medium cursor-pointer"
          style={{
            color: section === 'albums' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          <FolderHeart className="w-5 h-5" />
          Albums
        </button>

        <button
          type="button"
          onClick={() => {
            setDroppedFiles([]);
            setUploadOpen(true);
          }}
          aria-label="Upload photos or videos"
          className="w-12 h-12 -mt-5 rounded-2xl shadow-xl flex items-center justify-center cursor-pointer transition active:scale-95"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-contrast)',
          }}
        >
          <Plus className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => navigateSection('favorites')}
          className="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-xl text-[10px] font-medium cursor-pointer"
          style={{
            color: section === 'favorites' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          <Heart className="w-5 h-5" />
          Favorites
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex flex-col items-center gap-0.5 py-1.5 px-3 rounded-xl text-[10px] font-medium cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <Settings className="w-5 h-5" />
          Settings
        </button>
      </nav>

      {/* Global Drag & Drop Overlay */}
      {globalDragOver && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none">
          <div
            className="rounded-3xl border-2 border-dashed p-10 text-center max-w-md"
            style={{
              borderColor: 'var(--accent)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <UploadCloud
              className="w-12 h-12 mx-auto mb-3"
              style={{ color: 'var(--accent)' }}
            />
            <p className="font-display text-3xl font-semibold">
              Drop to Save Privately
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Release photos or videos to upload them into your vault
            </p>
          </div>
        </div>
      )}

      {/* Bulk Multi-Select Bar */}
      <BulkActionBar
        selectedItems={selectedItems}
        albums={albums}
        isTrash={section === 'trash'}
        isAdmin={isAdmin}
        onSelectAll={() => setSelectedIds(new Set(items.map((i) => i.id)))}
        onClear={() => {
          setSelectedIds(new Set());
          setSelectMode(false);
        }}
        onFavoriteSelected={handleBulkFavorite}
        onTrashSelected={handleBulkTrash}
        onRestoreSelected={handleBulkRestore}
        onDeletePermanentSelected={handleBulkDeletePermanent}
        onAddToAlbum={handleBulkAddToAlbum}
      />

      {/* Upload Modal */}
      <UploadModal
        open={uploadOpen}
        onClose={() => {
          setUploadOpen(false);
          setDroppedFiles([]);
        }}
        albums={albums}
        defaultAlbumId={activeAlbum?.id || null}
        user={user}
        initialFiles={droppedFiles}
        onUploaded={(newItems) => {
          if (section !== 'trash' && section !== 'favorites') {
            setItems((prev) => [...newItems, ...prev]);
            setTotalItems((n) => n + newItems.length);
          }
          refreshMetadata();
          showToast(
            `Saved ${newItems.length} ${newItems.length === 1 ? 'memory' : 'memories'} to your vault`,
          );
        }}
        onAlbumCreated={(album) => {
          setAlbums((prev) => [album, ...prev]);
          refreshMetadata();
        }}
      />

      {/* Lightbox Viewer */}
      <LightboxModal
        items={items}
        activeId={lightboxId}
        albums={albums}
        isTrash={section === 'trash'}
        isAdmin={isAdmin}
        onClose={() => setLightboxId(null)}
        onNavigate={(id) => setLightboxId(id)}
        onUpdated={(updated) => {
          setItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          refreshMetadata();
        }}
        onTrash={handleTrashOne}
        onRestore={handleRestoreOne}
        onDeletePermanent={handleDeletePermanentOne}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={user}
        vault={vault}
        stats={stats}
        colorMode={colorMode}
        onChangeColorMode={setColorMode}
        onVaultUpdated={(nextVault) =>
          setSession((prev) => (prev ? { ...prev, vault: nextVault } : null))
        }
        onLockedAll={handleLockVault}
        onTrashEmptied={() => {
          if (section === 'trash') {
            setItems([]);
            setTotalItems(0);
          }
          refreshMetadata();
          showToast('Trash emptied');
        }}
        onOpenUsersManager={() => setUsersOpen(true)}
      />

      {/* Admin: Manage Love IDs & Passwords */}
      {isAdmin && (
        <UsersModal
          open={usersOpen}
          onClose={() => setUsersOpen(false)}
          currentUser={user}
          onUsersChanged={() => {
            refreshMetadata();
            fetchMedia(0, false);
          }}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-16 right-4 z-50 pointer-events-none">
          <div
            className={`glass-panel rounded-2xl px-4 py-2.5 text-xs font-medium shadow-xl border ${
              toast.type === 'err' ? 'text-red-300 border-red-400/40' : ''
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}
    </div>
  );
};
