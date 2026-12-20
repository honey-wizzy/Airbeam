import { LanguageCode, SavedDevice, TransferRecord, UserProfile } from '../types';
import { detectClientDevice, generateSafeId } from './format';

const KEYS = {
  profile: 'airbeam_profile_v1',
  theme: 'airbeam_theme',
  language: 'airbeam_language_v1',
  devices: 'airbeam_saved_devices_v1',
  history: 'airbeam_transfer_history_v1',
};

const AVATAR_COLORS = ['#2563eb', '#0284c7', '#059669', '#4f46e5', '#d97706', '#0f766e'];

export function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(KEYS.profile);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserProfile>;
      if (parsed.deviceId && parsed.displayName) {
        return {
          deviceId: parsed.deviceId,
          displayName: parsed.displayName,
          deviceKind: parsed.deviceKind || 'desktop',
          accentColor: parsed.accentColor || '#2563eb',
          osLabel: parsed.osLabel || 'Browser',
          defaultExpiry: parsed.defaultExpiry || '1h',
          notificationsEnabled: parsed.notificationsEnabled ?? true,
          autoAcceptFavorites: parsed.autoAcceptFavorites ?? false,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const detected = detectClientDevice();
  const profile: UserProfile = {
    deviceId: generateSafeId('dev'),
    displayName: detected.defaultName,
    deviceKind: detected.deviceKind,
    osLabel: detected.osLabel,
    accentColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    defaultExpiry: '1h',
    notificationsEnabled: true,
    autoAcceptFavorites: false,
  };
  saveProfile(profile);
  return profile;
}

export function saveProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(KEYS.profile, JSON.stringify(profile));
  } catch {
    // ignore quota errors
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(KEYS.theme);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
}

export function loadLanguage(): LanguageCode {
  try {
    const saved = localStorage.getItem(KEYS.language) as LanguageCode | null;
    if (saved && ['en', 'es', 'fr', 'de', 'pt'].includes(saved)) return saved;
  } catch {
    // ignore
  }
  return 'en';
}

export function saveLanguage(lang: LanguageCode): void {
  try {
    localStorage.setItem(KEYS.language, lang);
  } catch {
    // ignore
  }
}

export function loadSavedDevices(): SavedDevice[] {
  try {
    const raw = localStorage.getItem(KEYS.devices);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveSavedDevices(devices: SavedDevice[]): void {
  try {
    localStorage.setItem(KEYS.devices, JSON.stringify(devices.slice(0, 50)));
  } catch {
    // ignore
  }
}

export function loadTransferHistory(): TransferRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.history);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // Never keep in-memory blob URLs or active transient states across reloads
        return parsed.map((r: TransferRecord) => ({
          ...r,
          receivedFiles: undefined,
          status:
            r.status === 'transferring' || r.status === 'uploading' || r.status === 'connecting' || r.status === 'waiting'
              ? 'cancelled'
              : r.status,
          speedBps: 0,
          etaSeconds: null,
        }));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveTransferHistory(records: TransferRecord[]): void {
  try {
    const serializable = records.slice(0, 80).map(({ receivedFiles: _drop, ...rest }) => rest);
    localStorage.setItem(KEYS.history, JSON.stringify(serializable));
  } catch {
    // ignore
  }
}
