import React, { useState } from 'react';
import { Bell, Check, Globe, Moon, Sun } from 'lucide-react';
import { DeviceIcon } from '../components/DeviceIcon';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { LANGUAGES, Translations } from '../i18n';
import { DeviceKind, ExpiryOption, LanguageCode, UserProfile } from '../types';

const COLORS = ['#2563eb', '#0284c7', '#059669', '#4f46e5', '#d97706', '#0f766e'];

interface SettingsViewProps {
  t: Translations;
  profile: UserProfile;
  theme: 'light' | 'dark';
  language: LanguageCode;
  onUpdateProfile: (next: UserProfile) => void;
  onToggleTheme: (next: 'light' | 'dark') => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onNotify: (tone: 'info' | 'success' | 'warning' | 'error', title: string, description?: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  t,
  profile,
  theme,
  language,
  onUpdateProfile,
  onToggleTheme,
  onChangeLanguage,
  onNotify,
}) => {
  const [nameDraft, setNameDraft] = useState(profile.displayName);

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim().slice(0, 48);
    if (!cleaned) return;
    onUpdateProfile({ ...profile, displayName: cleaned });
    onNotify('success', 'Profile updated', `Other devices now see you as "${cleaned}".`);
  };

  const handleToggleBrowserNotif = async () => {
    const next = !profile.notificationsEnabled;
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // ignore
      }
    }
    onUpdateProfile({ ...profile, notificationsEnabled: next });
    onNotify('info', next ? 'Notifications enabled' : 'Notifications muted');
  };

  return (
    <div className="mx-auto max-w-4xl px-6 py-10 lg:py-14 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{t.nav.settings}</h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Customize how this device appears to others, theme preferences, language, and notifications.
        </p>
      </div>

      {/* Device Profile */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center gap-4">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shrink-0"
            style={{ backgroundColor: profile.accentColor }}
          >
            <DeviceIcon kind={profile.deviceKind} className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">Device Profile</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Updates broadcast immediately to nearby online devices.
            </p>
          </div>
        </div>

        <form onSubmit={saveName} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            maxLength={48}
            placeholder="Your device name"
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            Save Name
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">Device Icon</p>
            <div className="flex items-center gap-2">
              {(['desktop', 'laptop', 'tablet', 'mobile'] as DeviceKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onUpdateProfile({ ...profile, deviceKind: kind })}
                  className={`flex-1 flex flex-col items-center gap-1.5 rounded-xl border py-2.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                    profile.deviceKind === kind
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <DeviceIcon kind={kind} className="w-4 h-4" />
                  <span>{kind}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">Avatar Color</p>
            <div className="flex items-center gap-2.5 pt-1">
              {COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => onUpdateProfile({ ...profile, accentColor: color })}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white transition-transform hover:scale-105 cursor-pointer"
                  style={{ backgroundColor: color }}
                  aria-label={`Select color ${color}`}
                >
                  {profile.accentColor === color && <Check className="w-4 h-4" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Appearance & Language */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {theme === 'dark' ? <Moon className="w-5 h-5 text-blue-400" /> : <Sun className="w-5 h-5 text-blue-600" />}
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Appearance</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Switch between light and dark interface themes.</p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
            <button
              type="button"
              onClick={() => onToggleTheme('light')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                theme === 'light' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.common.lightMode}
            </button>
            <button
              type="button"
              onClick={() => onToggleTheme('dark')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                theme === 'dark' ? 'bg-slate-950 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.common.darkMode}
            </button>
          </div>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Globe className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.common.language}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Translate navigation, headlines, and core actions.</p>
            </div>
          </div>
          <select
            value={language}
            onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 w-fit cursor-pointer"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Bell className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Transfer Notifications</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Show alerts when transfers complete or fail.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleToggleBrowserNotif()}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer w-fit ${
              profile.notificationsEnabled
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {profile.notificationsEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Default Link Expiration</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Pre-selected lifetime for new codes and relay links.</p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
            {(['10m', '1h', '24h'] as ExpiryOption[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onUpdateProfile({ ...profile, defaultExpiry: opt })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  profile.defaultExpiry === opt
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {opt === '10m' ? '10 min' : opt === '1h' ? '1 hour' : '24 hours'}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* PWA Install Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Install Airbeam App</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
            Add Airbeam to your home screen or desktop dock for standalone launch and faster offline shell loading.
          </p>
        </div>
        <PWAInstallButton label={t.common.installApp} />
      </section>
    </div>
  );
};
