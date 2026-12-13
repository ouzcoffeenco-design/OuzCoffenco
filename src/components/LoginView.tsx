import React, { useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { loginAdminApi, loginStaffApi } from '../api.ts';
import type { AuthSessionStatus, UserRole } from '../types.ts';
import { CompanyLogo } from './CompanyLogo.tsx';

interface LoginViewProps {
  adminConfigured: boolean;
  onLoginSuccess: (session: AuthSessionStatus) => void;
}

export function LoginView({ adminConfigured, onLoginSuccess }: LoginViewProps) {
  const [loginMode, setLoginMode] = useState<UserRole>('admin');

  // Admin fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Staff fields
  const [staffId, setStaffId] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchMode(next: UserRole) {
    setLoginMode(next);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (loginMode === 'staff') {
      if (!staffId.trim() || !pin.trim()) {
        setError('Please enter both your Staff ID and PIN.');
        return;
      }
      setSubmitting(true);
      try {
        const session = await loginStaffApi(staffId.trim(), pin.trim());
        if (session.authenticated) {
          onLoginSuccess(session);
        } else {
          setError('Invalid Staff ID or PIN.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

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
    <div className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#E8DFD5] rounded-xl p-7 space-y-6 shadow-xs">
        <div className="flex items-center gap-3.5">
          <CompanyLogo size="lg" alt="Oujet Coffee & Co. Logo" />
          <div>
            <h1 className="text-lg font-bold text-[#211410] tracking-tight">
              OUJET COFFEE &amp; CO.
            </h1>
            <p className="text-xs text-[#78655C]">
              Specialty Roastery &amp; Academy ·{' '}
              {loginMode === 'admin' ? 'Admin Workspace' : 'Staff Operations'}
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#FAF8F5] border border-[#E8DFD5] rounded-lg">
          <button
            type="button"
            onClick={() => switchMode('admin')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              loginMode === 'admin'
                ? 'bg-[#211410] text-white shadow-xs'
                : 'text-[#5A473E] hover:text-[#211410]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Admin Login</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('staff')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              loginMode === 'staff'
                ? 'bg-[#D95D39] text-white shadow-xs'
                : 'text-[#5A473E] hover:text-[#211410]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Staff Login (ID &amp; PIN)</span>
          </button>
        </div>

        {loginMode === 'admin' && !adminConfigured && (
          <div className="bg-[#FFF8EE] border border-[#F3D8B3] rounded-lg p-3.5 text-xs text-[#8A5012] space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#D9822B]" />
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
            className="bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 text-sm text-red-900"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {loginMode === 'admin' ? (
            <>
              <div>
                <label
                  htmlFor="admin-username"
                  className="block text-xs font-medium text-[#5A473E] mb-1.5"
                >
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
                  className="w-full px-3.5 py-2.5 text-sm text-[#211410] border border-[#DDD2C6] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D95D39]/20 focus:border-[#D95D39]"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-medium text-[#5A473E] mb-1.5"
                >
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
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm text-[#211410] border border-[#DDD2C6] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D95D39]/20 focus:border-[#D95D39]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8C7A70] hover:text-[#211410]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label
                  htmlFor="staff-id"
                  className="block text-xs font-medium text-[#5A473E] mb-1.5"
                >
                  Staff ID
                </label>
                <input
                  id="staff-id"
                  name="staff_id"
                  type="text"
                  autoComplete="username"
                  required
                  value={staffId}
                  onChange={(e) => setStaffId(e.target.value)}
                  placeholder="e.g. STF01"
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase text-[#211410] border border-[#DDD2C6] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D95D39]/20 focus:border-[#D95D39]"
                />
              </div>

              <div>
                <label
                  htmlFor="staff-pin"
                  className="block text-xs font-medium text-[#5A473E] mb-1.5"
                >
                  PIN / Passcode
                </label>
                <div className="relative">
                  <input
                    id="staff-pin"
                    name="pin"
                    type={showPin ? 'text' : 'password'}
                    autoComplete="current-password"
                    inputMode="numeric"
                    maxLength={12}
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="4–6 digit PIN"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono tracking-widest text-[#211410] border border-[#DDD2C6] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D95D39]/20 focus:border-[#D95D39]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8C7A70] hover:text-[#211410]"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[#78655C]">
                  Staff login grants access to Sales, Purchases, Inventory, Red Cherry COGS &amp; Course Batches.
                </p>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>
              {submitting
                ? 'Signing in...'
                : loginMode === 'staff'
                ? 'Sign In as Staff'
                : 'Sign In as Admin'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
