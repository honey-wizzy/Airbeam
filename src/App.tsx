import React, { useCallback, useEffect, useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { AirbeamMark } from './components/DeviceIcon';
import { FilePreviewModal, PreviewTarget } from './components/FilePreviewModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { IncomingInviteModal, ToastStack } from './components/ToastStack';
import { useSignaling } from './hooks/useSignaling';
import { LANGUAGES, TRANSLATIONS } from './i18n';
import {
  AppView,
  IncomingInvite,
  LanguageCode,
  OnlineDevice,
  QueuedLocalFile,
  SavedDevice,
  ToastItem,
  TransferRecord,
  UserProfile,
} from './types';
import { generateSafeId, getFileCategory } from './utils/format';
import {
  loadLanguage,
  loadProfile,
  loadSavedDevices,
  loadTheme,
  loadTransferHistory,
  saveLanguage,
  saveProfile,
  saveSavedDevices,
  saveTheme,
  saveTransferHistory,
} from './utils/storage';
import { DevicesView } from './views/DevicesView';
import { HomeView } from './views/HomeView';
import { ReceiveView } from './views/ReceiveView';
import { SendView } from './views/SendView';
import { SettingsView } from './views/SettingsView';
import { TransfersView } from './views/TransfersView';

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [language, setLanguage] = useState<LanguageCode>(() => loadLanguage());
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile());
  const [savedDevices, setSavedDevices] = useState<SavedDevice[]>(() => loadSavedDevices());
  const [transfers, setTransfers] = useState<TransferRecord[]>(() => loadTransferHistory());
  const [queuedFiles, setQueuedFiles] = useState<QueuedLocalFile[]>([]);

  const [initialCode, setInitialCode] = useState<string | undefined>(undefined);
  const [initialToken, setInitialToken] = useState<string | undefined>(undefined);
  const [targetDeviceId, setTargetDeviceId] = useState<string | null>(null);
  const [incomingInvite, setIncomingInvite] = useState<IncomingInvite | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const t = TRANSLATIONS[language];

  // Sync theme class on <html>
  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveLanguage(language);
  }, [language]);

  useEffect(() => {
    saveProfile(profile);
  }, [profile]);

  useEffect(() => {
    saveSavedDevices(savedDevices);
  }, [savedDevices]);

  useEffect(() => {
    saveTransferHistory(transfers);
  }, [transfers]);

  // Deep-link detection (?code=...&token=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code') || undefined;
    const token = params.get('token') || undefined;
    if (code || token) {
      setInitialCode(code);
      setInitialToken(token);
      setView('receive');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const notify = useCallback(
    (tone: ToastItem['tone'], title: string, description?: string) => {
      const id = generateSafeId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);

      if (
        profile.notificationsEnabled &&
        (tone === 'success' || tone === 'error') &&
        typeof document !== 'undefined' &&
        document.hidden &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(`Airbeam: ${title}`, { body: description });
        } catch {
          // ignore
        }
      }
    },
    [profile.notificationsEnabled],
  );

  const handleIncomingInvite = useCallback(
    (invite: IncomingInvite) => {
      setIncomingInvite(invite);
      notify('info', `Incoming transfer from ${invite.from.displayName}`, `${invite.fileCount} file(s) ready.`);
    },
    [notify],
  );

  const signaling = useSignaling(profile, handleIncomingInvite);

  const upsertTransfer = useCallback((record: TransferRecord) => {
    setTransfers((prev) => {
      const idx = prev.findIndex((r) => r.id === record.id);
      if (idx === -1) return [record, ...prev];
      const next = [...prev];
      next[idx] = { ...prev[idx], ...record };
      return next;
    });
  }, []);

  const recordDevice = useCallback(
    (dev: { deviceId: string; displayName: string; deviceKind: OnlineDevice['deviceKind']; osLabel: string; accentColor: string }) => {
      if (!dev.deviceId || dev.deviceId === profile.deviceId) return;
      setSavedDevices((prev) => {
        const existing = prev.find((d) => d.deviceId === dev.deviceId);
        if (existing) {
          return prev.map((d) =>
            d.deviceId === dev.deviceId
              ? { ...d, displayName: dev.displayName, osLabel: dev.osLabel, lastConnectedAt: Date.now(), transferCount: d.transferCount + 1 }
              : d,
          );
        }
        return [
          {
            deviceId: dev.deviceId,
            displayName: dev.displayName,
            deviceKind: dev.deviceKind,
            osLabel: dev.osLabel,
            accentColor: dev.accentColor,
            isFavorite: false,
            lastConnectedAt: Date.now(),
            transferCount: 1,
          },
          ...prev,
        ];
      });
    },
    [profile.deviceId],
  );

  const toggleFavorite = useCallback(
    (deviceId: string) => {
      setSavedDevices((prev) => {
        const existing = prev.find((d) => d.deviceId === deviceId);
        if (existing) {
          return prev.map((d) => (d.deviceId === deviceId ? { ...d, isFavorite: !d.isFavorite } : d));
        }
        const live = signaling.onlineDevices.find((d) => d.deviceId === deviceId);
        if (!live) return prev;
        return [
          {
            deviceId: live.deviceId,
            displayName: live.displayName,
            deviceKind: live.deviceKind,
            osLabel: live.osLabel,
            accentColor: live.accentColor,
            isFavorite: true,
            lastConnectedAt: Date.now(),
            transferCount: 0,
          },
          ...prev,
        ];
      });
    },
    [signaling.onlineDevices],
  );

  const handleQuickDropFiles = useCallback((incoming: FileList | File[]) => {
    const mapped: QueuedLocalFile[] = Array.from(incoming).map((file) => {
      const cat = getFileCategory(file.type, file.name);
      return {
        id: generateSafeId('f'),
        file,
        name: file.name,
        relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        previewUrl: cat === 'image' || cat === 'video' ? URL.createObjectURL(file) : undefined,
      };
    });
    setQueuedFiles((prev) => [...prev, ...mapped]);
    setView('send');
  }, []);

  const navigate = (next: AppView) => {
    setView(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: { id: AppView; label: string }[] = [
    { id: 'home', label: t.nav.home },
    { id: 'send', label: t.nav.send },
    { id: 'receive', label: t.nav.receive },
    { id: 'transfers', label: t.nav.transfers },
    { id: 'devices', label: t.nav.devices },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-slate-200/80 dark:border-slate-800/80 glass-surface">
        <div className="mx-auto max-w-6xl h-full px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single clean brand wordmark */}
          <button
            type="button"
            onClick={() => navigate('home')}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AirbeamMark className="w-7 h-7" />
            <span>Airbeam</span>
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
                  view === item.id
                    ? 'text-blue-600 dark:text-blue-400 border-blue-600 dark:border-blue-400'
                    : 'text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action (desktop) + menu button (mobile) */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('send')}
              className="hidden md:inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.nav.primaryCta}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 space-y-2 shadow-lg">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`block w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium ${
                  view === item.id
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => navigate('settings')}
              className={`block w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium ${
                view === 'settings'
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.nav.settings}
            </button>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 py-2"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span>{theme === 'dark' ? t.common.lightMode : t.common.darkMode}</span>
              </button>
              <PWAInstallButton label={t.common.installApp} variant="subtle" />
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {view === 'home' && (
          <HomeView
            t={t}
            recentTransfers={transfers}
            onlineDevices={signaling.onlineDevices}
            onNavigate={navigate}
            onQuickDropFiles={handleQuickDropFiles}
          />
        )}
        {view === 'send' && (
          <SendView
            t={t}
            profile={profile}
            files={queuedFiles}
            setFiles={setQueuedFiles}
            onlineDevices={signaling.onlineDevices}
            preselectedTargetDeviceId={targetDeviceId}
            onClearPreselectedTarget={() => setTargetDeviceId(null)}
            sendSignal={signaling.send}
            subscribeSignal={signaling.subscribe}
            onUpsertTransfer={upsertTransfer}
            onNotify={notify}
            onPreview={setPreviewTarget}
            onRecordDevice={recordDevice}
          />
        )}
        {view === 'receive' && (
          <ReceiveView
            t={t}
            initialCode={initialCode}
            initialToken={initialToken}
            onConsumeInitialParams={() => {
              setInitialCode(undefined);
              setInitialToken(undefined);
            }}
            sendSignal={signaling.send}
            subscribeSignal={signaling.subscribe}
            onUpsertTransfer={upsertTransfer}
            onNotify={notify}
            onPreview={setPreviewTarget}
            onRecordDevice={recordDevice}
          />
        )}
        {view === 'transfers' && (
          <TransfersView
            t={t}
            transfers={transfers}
            onCancelTransfer={(rec) => {
              signaling.send({ type: 'session:cancel', sessionId: rec.sessionId });
              upsertTransfer({ ...rec, status: 'cancelled', speedBps: 0, etaSeconds: null });
              notify('info', 'Transfer cancelled');
            }}
            onRetryTransfer={(rec) => {
              if (rec.direction === 'receive') {
                setInitialCode(rec.code);
                setInitialToken(rec.shareToken);
                navigate('receive');
              } else {
                navigate('send');
              }
            }}
            onDeleteTransfer={(id) => setTransfers((prev) => prev.filter((r) => r.id !== id))}
            onClearHistory={() => {
              setTransfers([]);
              notify('success', 'Transfer history cleared');
            }}
            onNavigate={navigate}
            onNotify={notify}
          />
        )}
        {view === 'devices' && (
          <DevicesView
            profile={profile}
            signalingStatus={signaling.status}
            onlineDevices={signaling.onlineDevices}
            savedDevices={savedDevices}
            transfers={transfers}
            onSendToDevice={(deviceId) => {
              setTargetDeviceId(deviceId);
              navigate('send');
            }}
            onToggleFavorite={toggleFavorite}
            onRemoveSavedDevice={(id) => setSavedDevices((prev) => prev.filter((d) => d.deviceId !== id))}
            onReconnect={signaling.reconnect}
          />
        )}
        {view === 'settings' && (
          <SettingsView
            t={t}
            profile={profile}
            theme={theme}
            language={language}
            onUpdateProfile={setProfile}
            onToggleTheme={setTheme}
            onChangeLanguage={setLanguage}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet Footer with utility controls */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        <div className="mx-auto max-w-6xl px-6 py-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 font-display text-base font-bold text-slate-950 dark:text-white">
                <AirbeamMark className="w-5 h-5" />
                <span>Airbeam</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direct peer-to-peer and temporary encrypted relay file sharing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs font-medium text-slate-600 dark:text-slate-300">
              <button type="button" onClick={() => navigate('send')} className="hover:text-slate-950 dark:hover:text-white cursor-pointer">
                {t.nav.send}
              </button>
              <button type="button" onClick={() => navigate('receive')} className="hover:text-slate-950 dark:hover:text-white cursor-pointer">
                {t.nav.receive}
              </button>
              <button type="button" onClick={() => navigate('transfers')} className="hover:text-slate-950 dark:hover:text-white cursor-pointer">
                {t.nav.transfers}
              </button>
              <button type="button" onClick={() => navigate('devices')} className="hover:text-slate-950 dark:hover:text-white cursor-pointer">
                {t.nav.devices}
              </button>
              <button type="button" onClick={() => navigate('settings')} className="hover:text-slate-950 dark:hover:text-white cursor-pointer">
                {t.nav.settings}
              </button>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              © {new Date().getFullYear()} Airbeam. Ephemeral transfers—no permanent file storage.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label={t.common.language}
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span>{theme === 'dark' ? t.common.lightMode : t.common.darkMode}</span>
              </button>
              <PWAInstallButton label={t.common.installApp} variant="subtle" />
            </div>
          </div>
        </div>
      </footer>

      {/* Global Overlays */}
      <IncomingInviteModal
        invite={incomingInvite}
        onAccept={(inv) => {
          setIncomingInvite(null);
          setInitialCode(inv.code);
          setInitialToken(inv.shareToken);
          navigate('receive');
        }}
        onDecline={(inv) => {
          setIncomingInvite(null);
          signaling.send({ type: 'session:decline', sessionId: inv.sessionId });
        }}
      />
      <FilePreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
      <OfflineIndicator />
    </div>
  );
}
