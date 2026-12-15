import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AuthSession } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface LockScreenProps {
  session: AuthSession;
  onAuthenticated: (nextSession: AuthSession) => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({
  session,
  onAuthenticated,
}) => {
  const vault = session.vault;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const next = await api.login({
        username: cleanUser,
        password,
        rememberMe,
      });
      onAuthenticated(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh w-full flex items-center justify-center p-4 sm:p-6 overflow-hidden">
      {/* Ambient romantic background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="animate-float-slow absolute -top-28 -left-24 h-80 w-80 sm:h-[28rem] sm:w-[28rem] rounded-full blur-3xl opacity-30"
          style={{ background: 'radial-gradient(circle, var(--accent), transparent 70%)' }}
        />
        <div
          className="animate-float-slow absolute -bottom-32 -right-24 h-80 w-80 sm:h-[30rem] sm:w-[30rem] rounded-full blur-3xl opacity-25"
          style={{
            animationDelay: '-6s',
            background: 'radial-gradient(circle, var(--shimmer), transparent 70%)',
          }}
        />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="glass-panel rounded-3xl p-6 sm:p-8 shadow-2xl shadow-black/40">
          <div className="flex flex-col items-center text-center mb-6">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4 border"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--border-strong)',
                color: 'var(--accent)',
              }}
            >
              <Lock className="w-6 h-6" />
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
              {vault?.vaultName || 'Private Sanctuary'}
            </h1>
            <p className="mt-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
              {vault?.discreetMode
                ? 'Sign in with your private credentials'
                : 'Private photos & videos — sign in to unlock'}
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider mb-1.5"
                style={{ color: 'var(--text-muted)' }}
              >
                <User className="w-3.5 h-3.5" />
                Username
              </label>
              <input
                id="login-username"
                type="text"
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your ID username"
                className="w-full rounded-xl px-3.5 py-3 text-sm outline-none transition border"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider mb-1.5"
                style={{ color: 'var(--text-muted)' }}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl pl-3.5 pr-11 py-3 text-sm outline-none transition border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded accent-rose-400 w-4 h-4"
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                Keep me signed in on this device for 30 days
              </span>
            </label>

            {error && (
              <div className="rounded-xl px-3.5 py-2.5 text-xs font-medium bg-red-500/15 text-red-300 border border-red-400/30">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl py-3 px-4 text-sm font-semibold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }}
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? 'Signing in...' : 'Unlock Private Vault'}
            </button>
          </form>
        </div>

        <p
          className="mt-4 text-center text-[11px] tracking-wide opacity-75"
          style={{ color: 'var(--text-muted)' }}
        >
          Private &amp; search-engine hidden · Cloudflare D1 &amp; R2
        </p>
      </div>
    </div>
  );
};
