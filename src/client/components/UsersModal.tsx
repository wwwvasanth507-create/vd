import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Crown,
  Eye,
  EyeOff,
  Heart,
  KeyRound,
  Loader2,
  Pencil,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import type { AdminUserSummary, PublicUser, UserRole } from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';

interface UsersModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: PublicUser;
  onUsersChanged: () => void;
}

export const UsersModal: React.FC<UsersModalProps> = ({
  open,
  onClose,
  currentUser,
  onUsersChanged,
}) => {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create new Love ID state
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('love');
  const [showNewPass, setShowNewPass] = useState(false);
  const [creating, setCreating] = useState(false);

  // Inline password reset state for any user row
  const [pwdTargetId, setPwdTargetId] = useState<string | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [signOutDevices, setSignOutDevices] = useState(true);
  const [savingPwd, setSavingPwd] = useState(false);

  // Inline display name editing
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3000);
  };

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listUsers();
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load user IDs');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadUsers();
      setPwdTargetId(null);
      setEditTargetId(null);
      setError(null);
    }
  }, [open, loadUsers]);

  if (!open) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUsername = newUsername.trim().toLowerCase();
    const cleanDisplay = newDisplayName.trim();
    if (!cleanUsername || !cleanDisplay) {
      setError('Username and Display Name are required.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setCreating(true);
    try {
      const res = await api.createUser({
        username: cleanUsername,
        displayName: cleanDisplay,
        password: newPassword,
        role: newRole,
      });
      setUsers((prev) => [...prev, res.user]);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('love');
      onUsersChanged();
      showNotice(`Created ID "${res.user.username}"`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create ID');
    } finally {
      setCreating(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent, target: AdminUserSummary) => {
    e.preventDefault();
    setError(null);
    if (resetPass.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }

    setSavingPwd(true);
    try {
      await api.changeUserPassword(target.id, {
        newPassword: resetPass,
        signOutDevices,
      });
      setPwdTargetId(null);
      setResetPass('');
      showNotice(`Password updated for @${target.username}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update password');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleToggleActive = async (target: AdminUserSummary) => {
    setError(null);
    try {
      const res = await api.updateUser(target.id, { isActive: !target.isActive });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      showNotice(
        res.user.isActive
          ? `Enabled @${target.username}`
          : `Paused @${target.username}`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    }
  };

  const handleSaveName = async (target: AdminUserSummary) => {
    if (!editName.trim()) return;
    setError(null);
    try {
      const res = await api.updateUser(target.id, { displayName: editName.trim() });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      setEditTargetId(null);
      onUsersChanged();
      showNotice(`Updated name for @${target.username}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to rename');
    }
  };

  const handleDeleteUser = async (target: AdminUserSummary) => {
    if (
      !window.confirm(
        `Delete ID "@${target.username}" (${target.displayName})?\n\nThey will be locked out immediately, while all uploaded photos & videos stay safe in the vault.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await api.deleteUser(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      onUsersChanged();
      showNotice(`Deleted ID @${target.username}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete ID');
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
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              Manage Love IDs &amp; Passwords
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Create or delete Love IDs and change passwords for any account (including Admin)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ID manager"
            className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 pb-safe">
          {error && (
            <div className="rounded-xl px-3.5 py-2.5 text-xs font-medium bg-red-500/15 text-red-300 border border-red-400/30">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl px-3.5 py-2.5 text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
              {notice}
            </div>
          )}

          {/* Create New Love ID Card */}
          <form
            onSubmit={handleCreateUser}
            className="rounded-2xl p-4 border space-y-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Create New Love ID
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  Login Username
                </label>
                <input
                  type="text"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="e.g. divya"
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="e.g. Divya ❤️"
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  Password (min 6 chars)
                </label>
                <div className="relative">
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Set login password"
                    className="w-full rounded-xl pl-3 pr-10 py-2 text-sm border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  Account Type
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full rounded-xl px-3 py-2 text-sm border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="love">Love ID</option>
                  <option value="admin">Admin ID</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                Create ID
              </button>
            </div>
          </form>

          {/* Existing Users List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                All Vault Accounts ({users.length})
              </h3>
            </div>

            {loading ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} />
              </div>
            ) : (
              <div className="space-y-2.5">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const isResetting = pwdTargetId === u.id;
                  const isEditingName = editTargetId === u.id;

                  return (
                    <div
                      key={u.id}
                      className="rounded-2xl p-3.5 border space-y-3"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: isResetting
                          ? 'var(--accent)'
                          : 'var(--border-subtle)',
                        opacity: u.isActive ? 1 : 0.72,
                      }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {isEditingName ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="rounded-lg px-2.5 py-1 text-xs border outline-none"
                                  style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    borderColor: 'var(--border-strong)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveName(u)}
                                  className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditTargetId(null)}
                                  className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <span className="text-sm font-semibold truncate">
                                  {u.displayName}
                                </span>
                                <button
                                  type="button"
                                  title="Rename"
                                  onClick={() => {
                                    setEditTargetId(u.id);
                                    setEditName(u.displayName);
                                  }}
                                  className="p-1 rounded hover:bg-white/10 opacity-60 hover:opacity-100 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              </>
                            )}

                            <span
                              className="px-2 py-0.5 rounded-full text-[10px] font-semibold inline-flex items-center gap-1"
                              style={{
                                backgroundColor:
                                  u.role === 'admin'
                                    ? 'var(--accent-soft)'
                                    : 'rgba(255,255,255,0.08)',
                                color:
                                  u.role === 'admin'
                                    ? 'var(--accent)'
                                    : 'var(--text-secondary)',
                              }}
                            >
                              {u.role === 'admin' ? (
                                <Crown className="w-2.5 h-2.5" />
                              ) : (
                                <Heart className="w-2.5 h-2.5" />
                              )}
                              {u.role === 'admin' ? 'Admin' : 'Love ID'}
                            </span>

                            {!u.isActive && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300">
                                Paused
                              </span>
                            )}
                          </div>

                          <p
                            className="text-xs mt-1 font-mono-num"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            @{u.username} · {u.mediaCount}{' '}
                            {u.mediaCount === 1 ? 'upload' : 'uploads'}
                            {u.lastLoginAt
                              ? ` · Last login ${formatDateTime(u.lastLoginAt)}`
                              : ' · Never logged in'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isResetting) {
                                setPwdTargetId(null);
                              } else {
                                setPwdTargetId(u.id);
                                setResetPass('');
                                setShowResetPass(false);
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border flex items-center gap-1 cursor-pointer hover:opacity-90"
                            style={{
                              backgroundColor: isResetting
                                ? 'var(--accent-soft)'
                                : 'var(--bg-surface)',
                              borderColor: isResetting
                                ? 'var(--accent)'
                                : 'var(--border-subtle)',
                              color: isResetting
                                ? 'var(--accent)'
                                : 'var(--text-primary)',
                            }}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Change Password
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                title={u.isActive ? 'Pause ID' : 'Enable ID'}
                                onClick={() => handleToggleActive(u)}
                                className="p-2 rounded-xl border hover:bg-white/10 cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--border-subtle)',
                                }}
                              >
                                {u.isActive ? (
                                  <UserX className="w-3.5 h-3.5 text-amber-300" />
                                ) : (
                                  <UserCheck className="w-3.5 h-3.5 text-emerald-300" />
                                )}
                              </button>

                              <button
                                type="button"
                                title="Delete ID"
                                aria-label={`Delete ${u.username}`}
                                onClick={() => handleDeleteUser(u)}
                                className="p-2 rounded-xl border border-red-400/25 text-red-400 hover:bg-red-500/15 cursor-pointer"
                                style={{ backgroundColor: 'var(--bg-surface)' }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Inline Password Change Form for this user */}
                      {isResetting && (
                        <form
                          onSubmit={(e) => handleChangePassword(e, u)}
                          className="pt-3 border-t space-y-2.5"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                              <input
                                type={showResetPass ? 'text' : 'password'}
                                required
                                autoFocus
                                minLength={6}
                                value={resetPass}
                                onChange={(e) => setResetPass(e.target.value)}
                                placeholder={`New password for @${u.username} (min 6 chars)`}
                                className="w-full rounded-xl pl-3 pr-10 py-2 text-xs border outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => setShowResetPass((v) => !v)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 opacity-70 cursor-pointer"
                              >
                                {showResetPass ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            <button
                              type="submit"
                              disabled={savingPwd}
                              className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
                              style={{
                                backgroundColor: 'var(--accent)',
                                color: 'var(--accent-contrast)',
                              }}
                            >
                              {savingPwd ? 'Saving...' : 'Save Password'}
                            </button>
                          </div>

                          <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={signOutDevices}
                              onChange={(e) => setSignOutDevices(e.target.checked)}
                              className="rounded accent-rose-400"
                            />
                            <span style={{ color: 'var(--text-secondary)' }}>
                              Sign out existing sessions for @{u.username}
                            </span>
                          </label>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
