import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Translations } from '../i18n';
import { AppView, TransferRecord } from '../types';
import {
  formatBytes,
  formatCodeSpaced,
  formatEta,
  formatRelativeTime,
  formatSpeed,
} from '../utils/format';
import { apiUrl } from '../utils/config';
import { downloadFilesAsZip, triggerBrowserDownload } from '../utils/zip';

interface TransfersViewProps {
  t: Translations;
  transfers: TransferRecord[];
  onCancelTransfer: (record: TransferRecord) => void;
  onRetryTransfer: (record: TransferRecord) => void;
  onDeleteTransfer: (id: string) => void;
  onClearHistory: () => void;
  onNavigate: (view: AppView) => void;
  onNotify: (tone: 'info' | 'success' | 'warning' | 'error', title: string, description?: string) => void;
}

type FilterTab = 'all' | 'active' | 'completed' | 'failed';

export const TransfersView: React.FC<TransfersViewProps> = ({
  t,
  transfers,
  onCancelTransfer,
  onRetryTransfer,
  onDeleteTransfer,
  onClearHistory,
  onNavigate,
  onNotify,
}) => {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const stats = useMemo(() => {
    const active = transfers.filter((r) => ['waiting', 'connecting', 'uploading', 'transferring', 'queued'].includes(r.status)).length;
    const completed = transfers.filter((r) => r.status === 'completed').length;
    const failed = transfers.filter((r) => ['failed', 'cancelled', 'declined'].includes(r.status)).length;
    const totalBytes = transfers.filter((r) => r.status === 'completed').reduce((sum, r) => sum + r.totalBytes, 0);
    return { active, completed, failed, totalBytes };
  }, [transfers]);

  const filtered = useMemo(() => {
    return transfers.filter((r) => {
      if (filter === 'active' && !['waiting', 'connecting', 'uploading', 'transferring', 'queued'].includes(r.status)) return false;
      if (filter === 'completed' && r.status !== 'completed') return false;
      if (filter === 'failed' && !['failed', 'cancelled', 'declined'].includes(r.status)) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          r.primaryFileName.toLowerCase().includes(q) ||
          r.peerName.toLowerCase().includes(q) ||
          r.code.includes(q)
        );
      }
      return true;
    });
  }, [transfers, filter, query]);

  const statusMeta = (status: TransferRecord['status']) => {
    switch (status) {
      case 'completed':
        return { label: 'Completed', icon: CheckCircle2, cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'failed':
      case 'declined':
        return { label: status === 'declined' ? 'Declined' : 'Failed', icon: XCircle, cls: 'text-red-700 dark:text-red-400' };
      case 'cancelled':
        return { label: 'Cancelled', icon: X, cls: 'text-slate-600 dark:text-slate-400' };
      default:
        return {
          label: status === 'uploading' ? 'Uploading' : status === 'transferring' ? 'Transferring' : status === 'connecting' ? 'Connecting' : 'Waiting',
          icon: Clock,
          cls: 'text-blue-700 dark:text-blue-400',
        };
    }
  };

  const handleDownload = async (record: TransferRecord) => {
    if (record.mode === 'relay' && record.shareToken && (!record.expiresAt || Date.now() < record.expiresAt)) {
      const url = apiUrl(`/api/sessions/${record.sessionId}/zip?token=${encodeURIComponent(record.shareToken)}`);
      triggerBrowserDownload(url, `airbeam-${record.code}.zip`);
      return;
    }
    if (record.receivedFiles && record.receivedFiles.length > 0) {
      if (record.receivedFiles.length === 1 && record.receivedFiles[0].blobUrl) {
        triggerBrowserDownload(record.receivedFiles[0].blobUrl, record.receivedFiles[0].name);
      } else {
        try {
          await downloadFilesAsZip(record.receivedFiles, `airbeam-${record.code}.zip`);
        } catch {
          onNotify('error', 'Download failed', 'Temporary memory files may have been cleared.');
        }
      }
      return;
    }
    onNotify('info', 'Files no longer cached', 'Direct peer-to-peer files are not stored on the server after completion.');
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 lg:py-14">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{t.transfers.title}</h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Track active speeds, retry interrupted transfers, and manage local history.
          </p>
        </div>
        {transfers.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer w-fit"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* Summary metrics derived from real records */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[
          { label: 'Active now', value: String(stats.active) },
          { label: 'Completed', value: String(stats.completed) },
          { label: 'Failed / cancelled', value: String(stats.failed) },
          { label: 'Data transferred', value: formatBytes(stats.totalBytes) },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{metric.label}</p>
            <p className="mt-1 font-display text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
              {metric.value}
            </p>
          </div>
        ))}
      </div>

      {/* Controls: Filter tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 w-fit">
          {([
            ['all', t.transfers.all],
            ['active', t.transfers.active],
            ['completed', t.transfers.completed],
            ['failed', t.transfers.failed],
          ] as [FilterTab, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filter === key
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by file, peer, or code"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Transfer List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No transfers match this view</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Start a new file transfer or switch filter tabs above.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('send')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
            >
              Send Files
            </button>
            <button
              type="button"
              onClick={() => onNavigate('receive')}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Receive Files
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {filtered.map((record) => {
            const meta = statusMeta(record.status);
            const StatusIcon = meta.icon;
            const isActive = ['waiting', 'connecting', 'uploading', 'transferring', 'queued'].includes(record.status);
            const isRetryable = ['failed', 'cancelled', 'declined'].includes(record.status);
            const canDownload =
              record.status === 'completed' &&
              ((record.receivedFiles && record.receivedFiles.length > 0) ||
                (record.mode === 'relay' && record.shareToken && (!record.expiresAt || Date.now() < record.expiresAt)));

            return (
              <div key={record.id} className="p-5 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 shrink-0">
                      {record.direction === 'send' ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {record.primaryFileName}
                        {record.fileCount > 1 ? ` (+${record.fileCount - 1} more)` : ''}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                        {record.direction === 'send' ? 'To' : 'From'} {record.peerName} · Code {formatCodeSpaced(record.code)} · {formatBytes(record.totalBytes)} · {record.mode === 'p2p' ? 'Direct P2P' : 'Relay'} · {formatRelativeTime(record.startedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.cls}`}>
                      <StatusIcon className="w-3.5 h-3.5" />
                      <span>{meta.label}</span>
                    </span>

                    {isActive && (
                      <button
                        type="button"
                        onClick={() => onCancelTransfer(record)}
                        className="rounded-lg border border-red-200 dark:border-red-900/60 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    {isRetryable && (
                      <button
                        type="button"
                        onClick={() => onRetryTransfer(record)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    )}
                    {canDownload && (
                      <button
                        type="button"
                        onClick={() => void handleDownload(record)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteTransfer(record.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label="Remove entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isActive && (
                  <div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all duration-150"
                        style={{ width: `${record.progress}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{record.progress}% · {formatBytes(record.transferredBytes)} / {formatBytes(record.totalBytes)}</span>
                      <span>{formatSpeed(record.speedBps)} · ETA {formatEta(record.etaSeconds)}</span>
                    </div>
                  </div>
                )}

                {record.errorMessage && (
                  <p className="text-xs text-red-600 dark:text-red-400">{record.errorMessage}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm clear modal */}
      {confirmClear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm clear transfer history"
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Clear transfer history?</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              This removes all transfer records stored in this browser. Active sessions on other devices are unaffected.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
