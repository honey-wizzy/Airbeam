import React from 'react';
import {
  ArrowUpRight,
  Download,
  RefreshCw,
  Star,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DeviceIcon } from '../components/DeviceIcon';
import { SignalingStatus } from '../hooks/useSignaling';
import { OnlineDevice, SavedDevice, TransferRecord, UserProfile } from '../types';
import { formatRelativeTime } from '../utils/format';
import { triggerBrowserDownload } from '../utils/zip';

interface DevicesViewProps {
  profile: UserProfile;
  signalingStatus: SignalingStatus;
  onlineDevices: OnlineDevice[];
  savedDevices: SavedDevice[];
  transfers: TransferRecord[];
  onSendToDevice: (deviceId: string) => void;
  onToggleFavorite: (deviceId: string) => void;
  onRemoveSavedDevice: (deviceId: string) => void;
  onReconnect: () => void;
}

export const DevicesView: React.FC<DevicesViewProps> = ({
  profile,
  signalingStatus,
  onlineDevices,
  savedDevices,
  transfers,
  onSendToDevice,
  onToggleFavorite,
  onRemoveSavedDevice,
  onReconnect,
}) => {
  const favorites = savedDevices.filter((d) => d.isFavorite);
  const recent = savedDevices.filter((d) => !d.isFavorite).sort((a, b) => b.lastConnectedAt - a.lastConnectedAt);

  const exportHistoryJson = () => {
    const payload = transfers.map(({ receivedFiles: _drop, ...rest }) => rest);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    triggerBrowserDownload(url, 'airbeam-transfer-history.json');
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 lg:py-14 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Devices & Pairing</h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            See active browsers connected to Airbeam signaling and send directly without typing a code.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            {signalingStatus === 'connected' ? (
              <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            )}
            <span className="capitalize">Signaling {signalingStatus}</span>
          </span>
          {signalingStatus !== 'connected' && (
            <button
              type="button"
              onClick={onReconnect}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconnect</span>
            </button>
          )}
        </div>
      </div>

      {/* This device identity banner */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center text-white shrink-0"
            style={{ backgroundColor: profile.accentColor }}
          >
            <DeviceIcon kind={profile.deviceKind} className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">This device</p>
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">{profile.displayName}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{profile.osLabel} · Visible to paired sessions</p>
          </div>
        </div>
        {transfers.length > 0 && (
          <button
            type="button"
            onClick={exportHistoryJson}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer w-fit"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Metadata JSON</span>
          </button>
        )}
      </div>

      {/* Live Online / Nearby Devices */}
      <section>
        <h2 className="text-lg font-semibold text-slate-950 dark:text-white mb-4">
          Online Now ({onlineDevices.length})
        </h2>

        {onlineDevices.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No other devices currently open</p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Open Airbeam in another tab, phone, tablet, or laptop. It will appear here automatically for one-tap direct transfer.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {onlineDevices.map((dev) => {
              const isFav = savedDevices.some((s) => s.deviceId === dev.deviceId && s.isFavorite);
              return (
                <div
                  key={dev.deviceId}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: dev.accentColor || '#2563eb' }}
                      >
                        <DeviceIcon kind={dev.deviceKind} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {dev.displayName}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {dev.osLabel}{dev.isSameNetwork ? ' · Same network' : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(dev.deviceId)}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        isFav
                          ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                          : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                    >
                      <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSendToDevice(dev.deviceId)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Send Files</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Favorite & Recently Connected */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-white mb-4">Favorite Devices</h2>
          {favorites.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500 dark:text-slate-400">
              Star any connected device to keep it pinned here for quick access.
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
              {favorites.map((dev) => (
                <div key={dev.deviceId} className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: dev.accentColor }}
                    >
                      <DeviceIcon kind={dev.deviceKind} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {dev.customAlias || dev.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {dev.osLabel} · {dev.transferCount} transfers
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(dev.deviceId)}
                    className="p-2 rounded-lg text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                    aria-label="Unfavorite device"
                  >
                    <Star className="w-4 h-4 fill-current" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-white mb-4">Recently Connected</h2>
          {recent.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500 dark:text-slate-400">
              Devices you exchange files with will be listed here automatically.
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
              {recent.map((dev) => (
                <div key={dev.deviceId} className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                      <DeviceIcon kind={dev.deviceKind} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {dev.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {dev.osLabel} · {formatRelativeTime(dev.lastConnectedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(dev.deviceId)}
                      className="p-2 rounded-lg text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label="Favorite device"
                    >
                      <Star className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSavedDevice(dev.deviceId)}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label="Remove device"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* First-time pairing guide */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        <h2 className="text-lg font-semibold text-slate-950 dark:text-white mb-5">Quick Pairing Guide</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              step: '01. Open on both devices',
              desc: 'Visit Airbeam in any modern browser on your phone, tablet, or computer—no account or pairing code setup needed.',
            },
            {
              step: '02. Invite or share a code',
              desc: 'Tap a device listed under Online Now to push a live prompt, or generate a six-digit code and scannable QR.',
            },
            {
              step: '03. Stream directly or relay',
              desc: 'Files flow directly peer-to-peer over WebRTC. If blocked by a firewall, Airbeam automatically falls back to temporary relay.',
            },
          ].map((item) => (
            <div key={item.step} className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.step}</h3>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
