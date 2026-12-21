import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  Lock,
  QrCode,
  Search,
  X,
} from 'lucide-react';
import { DeviceIcon, FileTypeIcon } from '../components/DeviceIcon';
import { PreviewTarget } from '../components/FilePreviewModal';
import { QrScannerModal } from '../components/QrScannerModal';
import { SignalingMessage } from '../hooks/useSignaling';
import { Translations } from '../i18n';
import {
  OnlineDevice,
  ReceivedFileItem,
  SessionInfo,
  TransferRecord,
  TransferStatus,
} from '../types';
import {
  formatBytes,
  formatCodeSpaced,
  formatCountdown,
  formatEta,
  formatSpeed,
  generateSafeId,
  getFileCategory,
  getFileExtension,
  parseCodeFromInput,
} from '../utils/format';
import { apiUrl } from '../utils/config';
import { downloadFilesAsZip, triggerBrowserDownload } from '../utils/zip';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface ReceiveViewProps {
  t: Translations;
  initialCode?: string;
  initialToken?: string;
  onConsumeInitialParams: () => void;
  sendSignal: (msg: SignalingMessage) => boolean;
  subscribeSignal: (fn: (msg: SignalingMessage) => void) => () => void;
  onUpsertTransfer: (record: TransferRecord) => void;
  onNotify: (tone: 'info' | 'success' | 'warning' | 'error', title: string, description?: string) => void;
  onPreview: (target: PreviewTarget) => void;
  onRecordDevice: (device: { deviceId: string; displayName: string; deviceKind: OnlineDevice['deviceKind']; osLabel: string; accentColor: string }) => void;
}

export const ReceiveView: React.FC<ReceiveViewProps> = ({
  t,
  initialCode,
  initialToken,
  onConsumeInitialParams,
  sendSignal,
  subscribeSignal,
  onUpsertTransfer,
  onNotify,
  onPreview,
  onRecordDevice,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [status, setStatus] = useState<TransferStatus>('queued');
  const [statusNote, setStatusNote] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [receivedFiles, setReceivedFiles] = useState<ReceivedFileItem[]>([]);
  const [zipping, setZipping] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const transferRecordIdRef = useRef('');
  const sessionRef = useRef<SessionInfo | null>(null);
  const currentFileMetaRef = useRef<{ id: string; name: string; relativePath: string; size: number; mimeType: string } | null>(null);
  const chunksRef = useRef<ArrayBuffer[]>([]);
  const receivedTotalRef = useRef(0);
  const speedTickRef = useRef({ time: Date.now(), bytes: 0, ema: 0 });
  const receivedFilesRef = useRef<ReceivedFileItem[]>([]);
  const relayWaitTimerRef = useRef<number | null>(null);
  const statusRef = useRef<TransferStatus>('queued');

  sessionRef.current = session;
  receivedFilesRef.current = receivedFiles;
  statusRef.current = status;

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  const cleanupPeer = useCallback(() => {
    if (relayWaitTimerRef.current) {
      window.clearTimeout(relayWaitTimerRef.current);
      relayWaitTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cleanupPeer();
  }, [cleanupPeer]);

  const pushHistory = useCallback(
    (override: Partial<TransferRecord>) => {
      const s = sessionRef.current;
      if (!s) return;
      if (!transferRecordIdRef.current) transferRecordIdRef.current = generateSafeId('rx');
      onUpsertTransfer({
        id: transferRecordIdRef.current,
        sessionId: s.sessionId,
        code: s.code,
        direction: 'receive',
        peerName: s.sender.displayName,
        peerDeviceId: s.sender.deviceId,
        mode: override.mode || s.mode,
        status: override.status || status,
        fileCount: s.files.length,
        primaryFileName: s.files[0]?.name || 'Transfer',
        files: s.files,
        totalBytes: s.totalSize,
        transferredBytes: override.transferredBytes ?? receivedBytes,
        speedBps: override.speedBps ?? speedBps,
        etaSeconds: override.etaSeconds ?? etaSeconds,
        progress: override.progress ?? progressPct,
        startedAt: Date.now(),
        shareToken: s.shareToken,
        expiresAt: s.expiresAt,
        receivedFiles: override.receivedFiles,
        ...override,
      });
    },
    [etaSeconds, onUpsertTransfer, progressPct, receivedBytes, speedBps, status],
  );

  const buildRelayUrl = useCallback((s: SessionInfo, fileId?: string) => {
    const base = fileId ? `/api/sessions/${s.sessionId}/files/${fileId}` : `/api/sessions/${s.sessionId}/zip`;
    const params = new URLSearchParams({ token: s.shareToken });
    if (passcodeInput.trim()) params.set('passcode', passcodeInput.trim());
    return apiUrl(`${base}?${params.toString()}`);
  }, [passcodeInput]);

  const hydrateRelayFiles = useCallback(
    (s: SessionInfo) => {
      const list: ReceivedFileItem[] = s.files
        .filter((f) => f.uploaded)
        .map((f) => ({
          id: f.id,
          name: f.name,
          relativePath: f.relativePath,
          size: f.size,
          mimeType: f.mimeType,
          relayDownloadUrl: buildRelayUrl(s, f.id),
        }));
      setReceivedFiles(list);
      setStatus('completed');
      setProgressPct(100);
      setReceivedBytes(s.totalSize);
      setSpeedBps(0);
      setEtaSeconds(0);
      setStatusNote('Ready to download from temporary encrypted relay.');
      pushHistory({
        mode: 'relay',
        status: 'completed',
        transferredBytes: s.totalSize,
        progress: 100,
        speedBps: 0,
        etaSeconds: 0,
        completedAt: Date.now(),
        receivedFiles: list,
      });
      onNotify('success', 'Files ready to download', `${list.length} ${list.length === 1 ? 'file' : 'files'} available.`);
    },
    [buildRelayUrl, onNotify, pushHistory],
  );

  const lookupSession = useCallback(
    async (rawCode: string, explicitToken?: string, explicitPasscode?: string) => {
      const parsed = parseCodeFromInput(rawCode);
      const code = parsed.code;
      const token = explicitToken || parsed.token || tokenInput || '';
      if (code.length !== 6 && !token) {
        setLookupError('Enter a valid six-digit transfer code or shared link.');
        return;
      }

      setLookingUp(true);
      setLookupError(null);
      setRequiresPasscode(false);

      try {
        const headers: Record<string, string> = {};
        if (token) headers['X-Share-Token'] = token;
        if (explicitPasscode) headers['X-Passcode'] = explicitPasscode;

        const identifier = code.length === 6 ? code : token;
        const resp = await fetch(apiUrl(`/api/sessions/${encodeURIComponent(identifier)}`), { headers });
        const data = await resp.json();

        if (resp.status === 401 && data.requiresPasscode) {
          setRequiresPasscode(true);
          setCodeInput(data.code || code);
          if (token) setTokenInput(token);
          setLookupError(data.error || 'Passcode required to unlock this transfer.');
          return;
        }
        if (!resp.ok) {
          throw new Error(data.error || 'Transfer not found or expired.');
        }

        const found = data as SessionInfo;
        setSession(found);
        sessionRef.current = found;
        setCodeInput(found.code);
        setTokenInput(found.shareToken);
        setRequiresPasscode(false);
        setReceivedFiles([]);
        setProgressPct(0);
        setReceivedBytes(0);
        transferRecordIdRef.current = generateSafeId('rx');
        onRecordDevice(found.sender);

        // Join signaling room so WebRTC / live updates work
        sendSignal({
          type: 'session:join',
          code: found.code,
          token: found.shareToken,
          passcode: explicitPasscode || undefined,
        });

        if (found.relayReady) {
          setStatus('waiting');
          setStatusNote('Files are uploaded and ready on the encrypted relay.');
        } else {
          setStatus('waiting');
          setStatusNote(`Connected to ${found.sender.displayName}. Accept to start receiving.`);
        }
      } catch (err) {
        setLookupError(err instanceof Error ? err.message : 'Unable to find transfer.');
      } finally {
        setLookingUp(false);
      }
    },
    [onRecordDevice, sendSignal, tokenInput],
  );

  // Auto-lookup when opening a shared link (?code=123456&token=...)
  useEffect(() => {
    if (initialCode || initialToken) {
      if (initialCode) setCodeInput(initialCode);
      if (initialToken) setTokenInput(initialToken);
      void lookupSession(initialCode || '', initialToken);
      onConsumeInitialParams();
    }
  }, [initialCode, initialToken, lookupSession, onConsumeInitialParams]);

  // WebRTC & signaling handler
  useEffect(() => {
    return subscribeSignal((msg) => {
      const current = sessionRef.current;
      if (!current) return;

      if (msg.type === 'session:relay-ready' && msg.session) {
        const updated = msg.session as SessionInfo;
        setSession(updated);
        sessionRef.current = updated;
        cleanupPeer();
        hydrateRelayFiles(updated);
      }

      if (msg.type === 'session:cancelled' && msg.sessionId === current.sessionId) {
        cleanupPeer();
        setStatus('cancelled');
        setStatusNote('Sender cancelled this transfer.');
        pushHistory({ status: 'cancelled', speedBps: 0, etaSeconds: null });
      }

      if (msg.type === 'webrtc:offer' && msg.sessionId === current.sessionId) {
        const offer = msg.payload as RTCSessionDescriptionInit;
        cleanupPeer();
        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendSignal({
              type: 'webrtc:ice',
              sessionId: current.sessionId,
              payload: e.candidate.toJSON(),
            });
          }
        };

        pc.ondatachannel = (ev) => {
          const dc = ev.channel;
          dc.binaryType = 'arraybuffer';
          receivedTotalRef.current = 0;
          speedTickRef.current = { time: Date.now(), bytes: 0, ema: 0 };
          setStatus('transferring');
          setStatusNote('Receiving files directly over peer-to-peer connection…');

          dc.onmessage = (event) => {
            if (typeof event.data === 'string') {
              try {
                const ctrl = JSON.parse(event.data);
                if (ctrl.kind === 'file-start') {
                  currentFileMetaRef.current = ctrl;
                  chunksRef.current = [];
                } else if (ctrl.kind === 'file-end' && currentFileMetaRef.current) {
                  const meta = currentFileMetaRef.current;
                  const blob = new Blob(chunksRef.current, { type: meta.mimeType || 'application/octet-stream' });
                  const blobUrl = URL.createObjectURL(blob);
                  chunksRef.current = [];
                  currentFileMetaRef.current = null;
                  const item: ReceivedFileItem = {
                    id: meta.id,
                    name: meta.name,
                    relativePath: meta.relativePath,
                    size: meta.size || blob.size,
                    mimeType: meta.mimeType,
                    blob,
                    blobUrl,
                  };
                  setReceivedFiles((prev) => {
                    const next = [...prev, item];
                    receivedFilesRef.current = next;
                    return next;
                  });
                } else if (ctrl.kind === 'batch-complete') {
                  setStatus('completed');
                  setProgressPct(100);
                  setReceivedBytes(current.totalSize);
                  setSpeedBps(0);
                  setEtaSeconds(0);
                  setStatusNote('All files received directly. Save them below or download as ZIP.');
                  pushHistory({
                    mode: 'p2p',
                    status: 'completed',
                    transferredBytes: current.totalSize,
                    progress: 100,
                    speedBps: 0,
                    etaSeconds: 0,
                    completedAt: Date.now(),
                    receivedFiles: receivedFilesRef.current,
                  });
                  onNotify('success', 'Transfer received', `${receivedFilesRef.current.length} files saved in memory and ready to download.`);
                }
              } catch {
                // ignore malformed control frame
              }
            } else if (event.data instanceof ArrayBuffer) {
              chunksRef.current.push(event.data);
              receivedTotalRef.current += event.data.byteLength;
              const now = Date.now();
              const dt = (now - speedTickRef.current.time) / 1000;
              if (dt >= 0.2 || receivedTotalRef.current >= current.totalSize) {
                const inst = dt > 0 ? (receivedTotalRef.current - speedTickRef.current.bytes) / dt : 0;
                const ema = speedTickRef.current.ema === 0 ? inst : speedTickRef.current.ema * 0.65 + inst * 0.35;
                speedTickRef.current = { time: now, bytes: receivedTotalRef.current, ema };
                const pct = current.totalSize > 0 ? Math.min(100, Math.round((receivedTotalRef.current / current.totalSize) * 100)) : 100;
                const eta = ema > 0 ? Math.max(0, current.totalSize - receivedTotalRef.current) / ema : null;
                setReceivedBytes(receivedTotalRef.current);
                setProgressPct(pct);
                setSpeedBps(ema);
                setEtaSeconds(eta);
                pushHistory({
                  mode: 'p2p',
                  status: 'transferring',
                  transferredBytes: receivedTotalRef.current,
                  progress: pct,
                  speedBps: ema,
                  etaSeconds: eta,
                });
              }
            }
          };
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed') {
            setStatusNote('Direct peer-to-peer failed. Requesting encrypted relay fallback…');
            sendSignal({ type: 'session:request-relay', sessionId: current.sessionId });
          }
        };

        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(offer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({
              type: 'webrtc:answer',
              sessionId: current.sessionId,
              payload: answer,
            });
          } catch {
            sendSignal({ type: 'session:request-relay', sessionId: current.sessionId });
          }
        })();
      }

      if (msg.type === 'webrtc:ice' && msg.sessionId === current.sessionId && pcRef.current) {
        const cand = msg.payload as RTCIceCandidateInit;
        if (cand) {
          void pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      }
    });
  }, [cleanupPeer, hydrateRelayFiles, onNotify, pushHistory, sendSignal, subscribeSignal]);

  const handleAccept = () => {
    if (!session) return;
    if (session.relayReady) {
      hydrateRelayFiles(session);
      return;
    }
    setStatus('connecting');
    setStatusNote('Accepting transfer and establishing encrypted peer connection…');
    sendSignal({
      type: 'session:accept',
      sessionId: session.sessionId,
      preferRelay: false,
    });
    relayWaitTimerRef.current = window.setTimeout(() => {
      if (statusRef.current === 'connecting') {
        sendSignal({ type: 'session:request-relay', sessionId: session.sessionId });
      }
    }, 10_000);
  };

  const handleDecline = () => {
    if (!session) return;
    cleanupPeer();
    sendSignal({ type: 'session:decline', sessionId: session.sessionId });
    setStatus('declined');
    setStatusNote('You declined this transfer.');
    pushHistory({ status: 'declined', speedBps: 0, etaSeconds: null });
    setSession(null);
  };

  const handleCancel = () => {
    if (!session) return;
    cleanupPeer();
    sendSignal({ type: 'session:cancel', sessionId: session.sessionId });
    setStatus('cancelled');
    setStatusNote('Transfer cancelled.');
    pushHistory({ status: 'cancelled', speedBps: 0, etaSeconds: null });
  };

  const handleDownloadAllZip = async () => {
    if (!session) return;
    if (session.relayReady) {
      triggerBrowserDownload(buildRelayUrl(session), `airbeam-${session.code}.zip`);
      return;
    }
    if (receivedFiles.length === 0) return;
    setZipping(true);
    try {
      await downloadFilesAsZip(receivedFiles, `airbeam-${session.code}.zip`);
      onNotify('success', 'ZIP archive ready', `Saved ${receivedFiles.length} files into one download.`);
    } catch {
      onNotify('error', 'ZIP failed', 'Try downloading the files individually.');
    } finally {
      setZipping(false);
    }
  };

  const handleQrDecoded = useCallback(
    (decodedText: string) => {
      const parsed = parseCodeFromInput(decodedText);
      if (parsed.code || parsed.token) {
        setCodeInput(parsed.code);
        if (parsed.token) setTokenInput(parsed.token);
        void lookupSession(parsed.code || decodedText, parsed.token);
      } else {
        onNotify('warning', 'Unrecognized QR', 'That QR code does not contain an Airbeam transfer link.');
      }
    },
    [lookupSession, onNotify],
  );

  return (
    <div className="mx-auto max-w-4xl px-6 py-10 lg:py-14">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{t.receive.title}</h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{t.receive.subtitle}</p>
      </div>

      {/* Code entry & QR trigger */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupSession(codeInput, tokenInput || undefined, passcodeInput || undefined);
          }}
          className="space-y-4"
        >
          <label htmlFor="receive-code" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Transfer code or shared link
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="receive-code"
              type="text"
              value={codeInput}
              onChange={(e) => {
                const raw = e.target.value;
                setCodeInput(raw);
                setLookupError(null);
              }}
              placeholder={t.receive.codePlaceholder}
              autoComplete="off"
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-5 py-3.5 font-mono text-2xl sm:text-3xl tracking-[0.22em] text-center sm:text-left text-slate-950 dark:text-white placeholder:text-slate-400 tabular-nums"
            />
            <button
              type="submit"
              disabled={lookingUp || codeInput.trim().length < 6}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
            >
              <Search className="w-4 h-4" />
              <span>{lookingUp ? 'Finding…' : t.receive.lookupBtn}</span>
            </button>
          </div>

          {requiresPasscode && (
            <div className="pt-2 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Enter transfer passcode"
                  autoFocus
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-slate-900 dark:bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer"
              >
                Unlock Transfer
              </button>
            </div>
          )}

          {lookupError && (
            <p className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3.5 py-2">
              {lookupError}
            </p>
          )}
        </form>

        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Have a QR code on another screen? Scan it directly with your camera or upload a screenshot.
          </p>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <QrCode className="w-4 h-4" />
            <span>{t.receive.scanQrBtn}</span>
          </button>
        </div>
      </div>

      {/* Incoming session preview / active download */}
      {session && (
        <div className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: session.sender.accentColor || '#2563eb' }}
              >
                <DeviceIcon kind={session.sender.deviceKind} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  From {session.sender.displayName}
                </p>
                <h2 className="text-lg font-semibold text-slate-950 dark:text-white truncate tabular-nums">
                  {session.files.length} {session.files.length === 1 ? 'file' : 'files'} · {formatBytes(session.totalSize)}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Code {formatCodeSpaced(session.code)} · {session.relayReady ? 'Encrypted Relay' : 'Direct P2P'} · Expires in {formatCountdown(session.expiresAt, nowTick)}
                </p>
              </div>
            </div>

            {status === 'waiting' && (
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleAccept}
                  className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  {t.receive.acceptBtn}
                </button>
                <button
                  type="button"
                  onClick={handleDecline}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {t.receive.declineBtn}
                </button>
              </div>
            )}
          </div>

          {/* Progress */}
          {(status === 'connecting' || status === 'transferring' || status === 'completed' || status === 'cancelled') && (
            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 text-slate-900 dark:text-slate-100 capitalize">
                  {status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                  {status}
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">{progressPct}%</span>
              </div>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-150 ${
                    status === 'completed' ? 'bg-emerald-600' : status === 'cancelled' ? 'bg-red-600' : 'bg-blue-600'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>{statusNote}</span>
                {status === 'transferring' && (
                  <span className="font-mono tabular-nums">
                    {formatSpeed(speedBps)} · ETA {formatEta(etaSeconds)}
                  </span>
                )}
                {(status === 'connecting' || status === 'transferring') && (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-medium cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* File list */}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {session.files.map((meta) => {
              const ready = receivedFiles.find((r) => r.id === meta.id);
              const cat = getFileCategory(meta.mimeType, meta.name);
              const canPreview = Boolean(ready && (cat === 'image' || cat === 'video' || cat === 'audio' || meta.mimeType.startsWith('text/')));
              const dlUrl = ready?.blobUrl || ready?.relayDownloadUrl;

              return (
                <li key={meta.id} className="flex items-center justify-between gap-4 px-6 py-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                      <FileTypeIcon mimeType={meta.mimeType} name={meta.name} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{meta.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                        {getFileExtension(meta.name)} · {formatBytes(meta.size)}
                        {meta.relativePath !== meta.name ? ` · ${meta.relativePath}` : ''}
                      </p>
                    </div>
                  </div>
                  {ready && dlUrl ? (
                    <div className="flex items-center gap-2 shrink-0">
                      {canPreview && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreview({
                              name: ready.name,
                              size: ready.size,
                              mimeType: ready.mimeType,
                              url: dlUrl,
                              downloadUrl: dlUrl,
                            })
                          }
                          className="p-2 rounded-lg text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          aria-label={`Preview ${ready.name}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => triggerBrowserDownload(dlUrl, ready.name)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400 shrink-0">Pending</span>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Batch ZIP download */}
          {status === 'completed' && receivedFiles.length > 1 && (
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Save every file together with folder paths preserved.
              </p>
              <button
                type="button"
                disabled={zipping}
                onClick={() => void handleDownloadAllZip()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Archive className="w-4 h-4" />
                <span>{zipping ? 'Building ZIP…' : t.receive.downloadAllZip}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDecoded={handleQrDecoded}
      />
    </div>
  );
};
