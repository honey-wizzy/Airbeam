import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { IncomingInvite, ToastItem } from '../types';
import { formatBytes, formatCodeSpaced } from '../utils/format';
import { DeviceIcon } from './DeviceIcon';

export const ToastStack: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : toast.tone === 'error' ? (
            <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          ) : toast.tone === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          );

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3.5 shadow-lg"
          >
            {icon}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const IncomingInviteModal: React.FC<{
  invite: IncomingInvite | null;
  onAccept: (invite: IncomingInvite) => void;
  onDecline: (invite: IncomingInvite) => void;
}> = ({ invite, onAccept, onDecline }) => {
  if (!invite) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Incoming direct file transfer"
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3.5">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center text-white shrink-0"
            style={{ backgroundColor: invite.from.accentColor || '#2563eb' }}
          >
            <DeviceIcon kind={invite.from.deviceKind} className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">Incoming direct transfer</p>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
              {invite.from.displayName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {invite.from.osLabel} · Code {formatCodeSpaced(invite.code)}
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/60 p-4">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{invite.firstFileName}</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
            {invite.fileCount} {invite.fileCount === 1 ? 'file' : 'files'} · {formatBytes(invite.totalSize)}
            {invite.hasPasscode ? ' · Passcode required' : ''}
          </p>
        </div>

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={() => onAccept(invite)}
            className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Accept & Open
          </button>
          <button
            type="button"
            onClick={() => onDecline(invite)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            Decline
          </button>
        </div>
      </div>
    </div>
  );
};
