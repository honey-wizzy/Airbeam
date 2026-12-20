import { DeviceKind, ExpiryOption } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[exp]}`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 KB/s';
  return `${formatBytes(bps)}/s`;
}

export function formatEta(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 1) return '< 1s';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function formatCountdown(expiresAt: number, now: number = Date.now()): string {
  const remaining = Math.max(0, Math.floor((expiresAt - now) / 1000));
  if (remaining <= 0) return 'Expired';
  const hrs = Math.floor(remaining / 3600);
  const mins = Math.floor((remaining % 3600) / 60);
  const secs = remaining % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function formatCodeSpaced(code: string): string {
  const clean = code.replace(/\D/g, '').slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}

export function getFileCategory(mimeType: string, name: string): 'image' | 'video' | 'audio' | 'archive' | 'document' | 'other' {
  const lower = name.toLowerCase();
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|heic|avif)$/.test(lower)) return 'image';
  if (mimeType.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi|m4v)$/.test(lower)) return 'video';
  if (mimeType.startsWith('audio/') || /\.(mp3|wav|flac|aac|ogg|m4a)$/.test(lower)) return 'audio';
  if (/\.(zip|rar|7z|tar|gz|bz2|xz)$/.test(lower) || mimeType.includes('zip') || mimeType.includes('compressed')) return 'archive';
  if (mimeType.startsWith('text/') || mimeType.includes('pdf') || /\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|json|rtf|pages|numbers|key)$/.test(lower)) return 'document';
  return 'other';
}

export function getFileExtension(name: string): string {
  const parts = name.split('.');
  if (parts.length < 2) return 'FILE';
  return parts[parts.length - 1].toUpperCase().slice(0, 5);
}

export function expiryToMs(expiry: ExpiryOption): number {
  switch (expiry) {
    case '10m':
      return 10 * 60 * 1000;
    case '1h':
      return 60 * 60 * 1000;
    case '24h':
      return 24 * 60 * 60 * 1000;
  }
}

export function detectClientDevice(): { deviceKind: DeviceKind; osLabel: string; defaultName: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIPad = /iPad/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMobile = /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua);
  const isTablet = isIPad || (/Android/i.test(ua) && !/Mobile/i.test(ua));

  let osLabel = 'Browser';
  if (/iPhone|iPod/i.test(ua)) osLabel = 'iOS';
  else if (isIPad) osLabel = 'iPadOS';
  else if (/Android/i.test(ua)) osLabel = 'Android';
  else if (/Mac OS X/i.test(ua)) osLabel = 'macOS';
  else if (/Windows/i.test(ua)) osLabel = 'Windows';
  else if (/Linux/i.test(ua)) osLabel = 'Linux';
  else if (/CrOS/i.test(ua)) osLabel = 'ChromeOS';

  const deviceKind: DeviceKind = isTablet ? 'tablet' : isMobile ? 'mobile' : /Mac OS X|CrOS/i.test(ua) ? 'laptop' : 'desktop';
  const suffix = Math.floor(10 + Math.random() * 89);
  const kindWord = deviceKind === 'mobile' ? 'Phone' : deviceKind === 'tablet' ? 'Tablet' : deviceKind === 'laptop' ? 'Laptop' : 'Desktop';
  return {
    deviceKind,
    osLabel,
    defaultName: `${osLabel} ${kindWord} ${suffix}`,
  };
}

export function generateSafeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function parseCodeFromInput(raw: string): { code: string; token?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { code: '' };
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.includes('code=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed.replace(/^\//, '')}`);
      const code = (url.searchParams.get('code') || '').replace(/\D/g, '').slice(0, 6);
      const token = url.searchParams.get('token') || undefined;
      if (code.length === 6) return { code, token };
    }
  } catch {
    // Fall back to digit extraction
  }
  return { code: trimmed.replace(/\D/g, '').slice(0, 6) };
}
