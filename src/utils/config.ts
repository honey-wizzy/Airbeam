export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.href.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function normalizeWsUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return '';
    return parsed.href.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function buildApiUrl(baseUrl: string, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

const rawEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;

export const API_BASE_URL = normalizeApiBaseUrl(rawEnv?.VITE_API_BASE_URL);
const CONFIGURED_WS_URL = normalizeWsUrl(rawEnv?.VITE_WS_URL);

export function apiUrl(path: string): string {
  return buildApiUrl(API_BASE_URL, path);
}

export function getWsUrl(): string {
  if (CONFIGURED_WS_URL) return CONFIGURED_WS_URL;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
