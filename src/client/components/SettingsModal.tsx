import React, { useState } from 'react';
import {
  CalendarHeart,
  Crown,
  EyeOff,
  HardDrive,
  Heart,
  KeyRound,
  LogOut,
  Moon,
  Palette,
  Save,
  ShieldAlert,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AccentTheme,
  PublicUser,
  VaultPublicConfig,
  VaultStats,
} from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { formatBytes } from '../lib/format';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  user: PublicUser;
  vault: VaultPublicConfig;
  stats: VaultStats | null;
  colorMode: 'dark' | 'light';
  onChangeColorMode: (mode: 'dark' | 'light') => void;
  onVaultUpdated: (vault: VaultPublicConfig) => void;
  onLockedAll: () => void;
  onTrashEmptied: () => void;
  onOpenUsersManager: () => void;
}

const ACCENT_THEMES: Array<{ id: AccentTheme; label: string; color: string }> = [
  { id: 'rosewood', label: 'Rosewood', color: '#e58e88' },
  { id: 'champagne', label: 'Champagne', color: '#e6be8a' },
  { id: 'midnight', label: 'Midnight', color: '#95aef5' },
  { id: 'sage', label: 'Sage', color: '#8dc9ad' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  user,
  vault,
  stats,
  colorMode,
  onChangeColorMode,
  onVaultUpdated,
  onLockedAll,
  onTrashEmptied,
  onOpenUsersManager,
}) => {
  const isAdmin = user.role === 'admin';

  const [vaultName, setVaultName] = useState(vault.vaultName);
  const [anniversaryDate, setAnniversaryDate] = useState(vault.anniversaryDate || '');
  const [discreetMode, setDiscreetMode] = useState(vault.discreetMode);
  const [accentTheme, setAccentTheme] = useState<AccentTheme>(vault.accentTheme);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  // Own password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [signOutOtherDevices, setSignOutOtherDevices] = useState(true);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [emptyingTrash, setEmptyingTrash] = useState(false);

  if (!open) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const res = await api.updateSettings({
        vaultName: vaultName.trim() || vault.vaultName,
        anniversaryDate: anniversaryDate || null,
        discreetMode,
        accentTheme,
      });
      onVaultUpdated(res.vault);
      setProfileMsg('Saved vault settings!');
      window.setTimeout(() => setProfileMsg(null), 2000);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (newPassword.length < 6) {
      setPasswordMsg({ type: 'err', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordMsg({ type: 'err', text: 'New passwords do not match.' });
      return;
    }

    setSavingPassword(true);
    try {
      await api.changeOwnPassword({
        currentPassword,
        newPassword,
        signOutOtherDevices,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordMsg({ type: 'ok', text: 'Your password was updated.' });
    } catch (err) {
      setPasswordMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not update password',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogoutAll = async () => {
    if (
      !window.confirm(
        'This will sign out EVERY user across all phones, tablets, and laptops. Continue?',
      )
    ) {
      return;
    }
    await api.logoutAllDevices();
    onLockedAll();
  };

  const handleEmptyTrash = async () => {
    if (!stats?.trashCount) return;
    if (
      !window.confirm(
        `Permanently delete ${stats.trashCount} items in Trash (${formatBytes(stats.trashBytes)})? This cannot be undone.`,
      )
    ) {
      return;
    }
    setEmptyingTrash(true);
    try {
      await api.emptyTrash();
      onTrashEmptied();
    } finally {
      setEmptyingTrash(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="font-display text-2xl font-semibold">Settings</h2>
            <p className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
              Signed in as <strong style={{ color: 'var(--text-primary)' }}>{user.displayName}</strong>{' '}
              (@{user.username}) ·{' '}
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                {isAdmin ? <Crown className="w-3 h-3" /> : <Heart className="w-3 h-3" />}
                {isAdmin ? 'Admin' : 'Love ID'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6 pb-safe">
          {/* Admin Quick Access: Manage Love IDs */}
          {isAdmin && (
            <section
              className="rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
              }}
            >
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  Love IDs &amp; Passwords Manager
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Create new Love IDs, delete accounts, or change password for any ID
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUsersManager();
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                Manage IDs
              </button>
            </section>
          )}

          {/* Appearance */}
          <section className="space-y-3">
            <h3
              className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              <Palette className="w-3.5 h-3.5" /> Appearance
            </h3>
            <div
              className="rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeColorMode('dark')}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor:
                      colorMode === 'dark' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor:
                      colorMode === 'dark' ? 'var(--accent)' : 'var(--border-subtle)',
                    color: colorMode === 'dark' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Moon className="w-3.5 h-3.5" /> Velvet Dark
                </button>
                <button
                  type="button"
                  onClick={() => onChangeColorMode('light')}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor:
                      colorMode === 'light' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor:
                      colorMode === 'light' ? 'var(--accent)' : 'var(--border-subtle)',
                    color: colorMode === 'light' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Sun className="w-3.5 h-3.5" /> Champagne Light
                </button>
              </div>

              {isAdmin && (
                <div className="flex items-center gap-2">
                  {ACCENT_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      onClick={() => setAccentTheme(t.id)}
                      className="w-7 h-7 rounded-full border-2 transition-transform cursor-pointer"
                      style={{
                        backgroundColor: t.color,
                        borderColor:
                          accentTheme === t.id ? 'var(--text-primary)' : 'transparent',
                        transform: accentTheme === t.id ? 'scale(1.15)' : 'scale(1)',
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Admin: Vault Profile & Privacy */}
          {isAdmin && (
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <h3
                className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                <CalendarHeart className="w-3.5 h-3.5" /> Vault Profile &amp; Privacy
              </h3>
              <div
                className="rounded-2xl p-4 border space-y-3.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      className="block text-[11px] mb-1"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Vault Title
                    </label>
                    <input
                      type="text"
                      value={vaultName}
                      onChange={(e) => setVaultName(e.target.value)}
                      className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[11px] mb-1"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Anniversary / Special Date
                    </label>
                    <input
                      type="date"
                      value={anniversaryDate}
                      onChange={(e) => setAnniversaryDate(e.target.value)}
                      className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </div>

                <label className="flex items-start gap-3 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={discreetMode}
                    onChange={(e) => setDiscreetMode(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-rose-400"
                  />
                  <div>
                    <span className="text-xs font-medium flex items-center gap-1.5">
                      <EyeOff className="w-3.5 h-3.5" /> Discreet Login Screen
                    </span>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Hides your custom vault title on the login screen until signed in
                    </p>
                  </div>
                </label>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-emerald-400">{profileMsg}</span>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingProfile ? 'Saving...' : 'Save Vault Settings'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Change Own Password */}
          <form onSubmit={handleChangeOwnPassword} className="space-y-3">
            <h3
              className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              <KeyRound className="w-3.5 h-3.5" /> Change My Password (@{user.username})
            </h3>
            <div
              className="rounded-2xl p-4 border space-y-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={signOutOtherDevices}
                  onChange={(e) => setSignOutOtherDevices(e.target.checked)}
                  className="w-4 h-4 rounded accent-rose-400"
                />
                <span style={{ color: 'var(--text-secondary)' }}>
                  Sign out my other devices after changing password
                </span>
              </label>

              {passwordMsg && (
                <p
                  className={`text-xs font-medium ${
                    passwordMsg.type === 'ok' ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {passwordMsg.text}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={handleLogoutAll}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium border border-red-400/30 text-red-400 hover:bg-red-500/10 flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <LogOut className="w-3.5 h-3.5" />
                    Lock All Users &amp; Devices
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={savingPassword}
                  className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {savingPassword ? 'Updating...' : 'Update My Password'}
                </button>
              </div>
            </div>
          </form>

          {/* Storage */}
          {stats && (
            <section className="space-y-3">
              <h3
                className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                <HardDrive className="w-3.5 h-3.5" /> Cloudflare R2 &amp; D1 Storage
              </h3>
              <div
                className="rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="text-xs space-y-1">
                  <p className="font-medium">
                    {stats.photoCount} Photos · {stats.videoCount} Videos ·{' '}
                    <span className="font-mono-num">{formatBytes(stats.totalBytes)}</span>
                  </p>
                  <p style={{ color: 'var(--text-muted)' }}>
                    Trash: {stats.trashCount} items ({formatBytes(stats.trashBytes)})
                  </p>
                </div>

                {isAdmin && stats.trashCount > 0 && (
                  <button
                    type="button"
                    disabled={emptyingTrash}
                    onClick={handleEmptyTrash}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium border border-red-400/30 text-red-400 hover:bg-red-500/10 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {emptyingTrash ? 'Emptying...' : 'Empty Trash'}
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
