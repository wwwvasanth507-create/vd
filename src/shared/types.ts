export type UserRole = 'admin' | 'love';

export type AccentTheme = 'rosewood' | 'champagne' | 'midnight' | 'sage';

export type MediaType = 'photo' | 'video';

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface AdminUserSummary extends PublicUser {
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  mediaCount: number;
}

export interface VaultPublicConfig {
  discreetMode: boolean;
  vaultName: string;
  anniversaryDate: string | null;
  accentTheme: AccentTheme;
}

export interface AuthSession {
  authenticated: boolean;
  user: PublicUser | null;
  vault: VaultPublicConfig | null;
}

export interface UploaderOption {
  id: string;
  name: string;
}

export interface MediaItem {
  id: string;
  mediaType: MediaType;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  title: string | null;
  caption: string | null;
  location: string | null;
  tags: string[];
  uploadedBy: string;
  uploadedByName: string;
  isFavorite: boolean;
  hasThumb: boolean;
  capturedAt: string;
  createdAt: string;
  deletedAt: string | null;
  albumIds: string[];
}

export interface AlbumItem {
  id: string;
  name: string;
  description: string | null;
  coverMediaId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  mediaCount: number;
  coverHasThumb?: boolean;
}

export interface VaultStats {
  totalCount: number;
  photoCount: number;
  videoCount: number;
  favoriteCount: number;
  trashCount: number;
  totalBytes: number;
  trashBytes: number;
  albumCount: number;
}

export interface MediaListResponse {
  items: MediaItem[];
  nextCursor: string | null;
  total: number;
}
