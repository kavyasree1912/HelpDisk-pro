import { useState, type FormEvent } from 'react';
import { CheckCircle2, Shield } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { UserPublic } from '../types';
import { Avatar, ErrorBanner, formatDateTime } from './ui';

export function ProfileView({
  user,
  onUserUpdated,
}: {
  user: UserPublic;
  onUserUpdated: (user: UserPublic) => void;
}) {
  const [name, setName] = useState(user.name);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (name.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }

    if (newPassword || confirmPassword) {
      if (!currentPassword) {
        setError('Enter your current password to set a new password.');
        return;
      }
      if (newPassword.length < 8) {
        setError('New password must be at least 8 characters long.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New password and confirmation do not match.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload: { name?: string; currentPassword?: string; newPassword?: string } = {
        name: name.trim(),
      };
      if (newPassword) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }
      const res = await api.updateProfile(payload);
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-4 space-y-5">
      <div className="relative overflow-hidden rounded-xl bg-slate-950 text-white banner-premium animate-fade-up">
        <img
          src="/src/assets/images/bg_security_datacenter_1798360608366.jpg"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-55 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/78 to-blue-950/65"
          aria-hidden="true"
        />
        <div className="relative z-10 px-6 py-7 sm:px-8 flex flex-wrap items-center gap-5">
          <Avatar name={user.name} src={user.avatarUrl} size="lg" />
          <div className="min-w-0">
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              Profile & Security
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white truncate">
              {user.name}
            </h1>
            <p className="text-sm font-mono text-slate-300 truncate">{user.email}</p>
            <p className="mt-1.5 text-xs text-slate-300 flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-sky-400" />
              <span className="capitalize font-medium text-white">{user.role}</span>
              <span aria-hidden="true">·</span>
              <span>Joined {formatDateTime(user.createdAt)}</span>
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
        {success && (
          <div className="flex items-center gap-2 px-4 py-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div>
          <label htmlFor="profile-name" className="block text-sm font-medium text-slate-700 mb-1.5">
            Display name
          </label>
          <input
            id="profile-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
          />
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Change password (optional)</h3>
          <div>
            <label htmlFor="cur-pw" className="block text-xs font-medium text-slate-600 mb-1">
              Current password
            </label>
            <input
              id="cur-pw"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-pw" className="block text-xs font-medium text-slate-600 mb-1">
                New password
              </label>
              <input
                id="new-pw"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="conf-pw" className="block text-xs font-medium text-slate-600 mb-1">
                Confirm new password
              </label>
              <input
                id="conf-pw"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="btn-premium px-5 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md transition-colors cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
