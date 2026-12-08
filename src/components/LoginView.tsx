import React, { useState } from 'react';
import { AlertTriangle, Coffee, Eye, EyeOff, Lock } from 'lucide-react';
import { loginAdminApi } from '../api.ts';
import type { AuthSessionStatus } from '../types.ts';

interface LoginViewProps {
  adminConfigured: boolean;
  onLoginSuccess: (session: AuthSessionStatus) => void;
}

export function LoginView({ adminConfigured, onLoginSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginAdminApi(username.trim(), password);
      if (session.authenticated) {
        onLoginSuccess(session);
      } else {
        setError('Invalid username or password.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F7] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-stone-200 rounded-lg p-7 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-md bg-stone-900 text-white flex items-center justify-center shrink-0">
            <Coffee className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-stone-900 tracking-tight">OuzCoffee&amp;Co.</h1>
            <p className="text-xs text-stone-500">Admin Login · Accounting &amp; Inventory</p>
          </div>
        </div>

        {!adminConfigured && (
          <div className="bg-amber-50 border border-amber-200 rounded-md p-3.5 text-xs text-amber-900 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Admin Credentials Not Configured</span>
            </div>
            <p>
              Set <span className="font-mono">ADMIN_USERNAME</span> and{' '}
              <span className="font-mono">ADMIN_PASSWORD</span> in your environment secrets to enable login.
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5 text-sm text-red-900"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="admin-username" className="block text-xs font-medium text-stone-700 mb-1.5">
              Admin Username
            </label>
            <input
              id="admin-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter admin username"
              className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-900"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium text-stone-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="admin-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-900"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors"
          >
            <Lock className="w-4 h-4" />
            <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
