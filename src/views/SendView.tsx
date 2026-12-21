import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  Eye,
  FolderPlus,
  Link2,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { DeviceIcon, FileTypeIcon } from '../components/DeviceIcon';
import { PreviewTarget } from '../components/FilePreviewModal';
import { SignalingMessage } from '../hooks/useSignaling';
import { Translations } from '../i18n';
import {
  ExpiryOption,
  OnlineDevice,
  QueuedLocalFile,
  SessionInfo,
  TransferRecord,
  TransferStatus,
  UserProfile,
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
} from '../utils/format';
import { apiUrl } from '../utils/config';

const CHUNK_SIZE = 64 * 1024; // 64 KB chunks for safe cross-browser WebRTC transfer
const BUFFER_HIGH_THRESHOLD = 4 * 1024 * 1024;
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface SendViewProps {
  t: Translations;
  profile: UserProfile;
  files: QueuedLocalFile[];
  setFiles: React.Dispatch<React.SetStateAction<QueuedLocalFile[]>>;
  onlineDevices: OnlineDevice[];
  preselectedTargetDeviceId?: string | null;
  onClearPreselectedTarget: () => void;
  sendSignal: (msg: SignalingMessage) => boolean;
  subscribeSignal: (fn: (msg: SignalingMessage) => void) => () => void;
  onUpsertTransfer: (record: TransferRecord) => void;
  onNotify: (tone: 'info' | 'success' | 'warning' | 'error', title: string, description?: string) => void;
  onPreview: (target: PreviewTarget) => void;
  onRecordDevice: (device: { deviceId: string; displayName: string; deviceKind: OnlineDevice['deviceKind']; osLabel: string; accentColor: string }) => void;
}

export const SendView: React.FC<SendViewProps> = ({
  t,
  profile,
  files,
  setFiles,
  onlineDevices,
  preselectedTargetDeviceId,
  onClearPreselectedTarget,
  sendSignal,
  subscribeSignal,
  onUpsertTransfer,
  onNotify,
  onPreview,
  onRecordDevice,
}) => {
  const [expiry, setExpiry] = useState<ExpiryOption>(profile.defaultExpiry);
  const [passcode, setPasscode] = useState('');
  const [bundleAsZip, setBundleAsZip] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [status, setStatus] = useState<TransferStatus>('queued');
  const [statusNote, setStatusNote] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [transferredBytes, setTransferredBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [peerName, setPeerName] = useState<string>('');
  const [nowTick, setNowTick] = useState(Date.now());
  const [activeMode, setActiveMode] = useState<'p2p' | 'relay'>('p2p');
  const [busyCreating, setBusyCreating] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const cancelFlagRef = useRef(false);
  const transferRecordIdRef = useRef<string>('');
  const sessionRef = useRef<SessionInfo | null>(null);
  const filesRef = useRef<QueuedLocalFile[]>(files);
  const activeModeRef = useRef<'p2p' | 'relay'>('p2p');
  const iceFallbackTimerRef = useRef<number | null>(null);
  const relayStartedRef = useRef(false);

  sessionRef.current = session;
  filesRef.current = files;
  activeModeRef.current = activeMode;

  const totalSize = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files]);

  const shareLink = useMemo(() => {
    if (!session) return '';
    return `${window.location.origin}/?code=${session.code}&token=${encodeURIComponent(session.shareToken)}`;
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  useEffect(() => {
    if (!shareLink) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(shareLink, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [shareLink]);

  const cleanupPeerConnection = useCallback(() => {
    if (iceFallbackTimerRef.current) {
      window.clearTimeout(iceFallbackTimerRef.current);
      iceFallbackTimerRef.current = null;
    }
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        // ignore
      }
      dcRef.current = null;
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
    return () => {
      cleanupPeerConnection();
      if (xhrRef.current) xhrRef.current.abort();
    };
  }, [cleanupPeerConnection]);

  const appendFiles = useCallback(
    (incoming: FileList | File[]) => {
      const arr = Array.from(incoming);
      if (arr.length === 0) return;
      const mapped: QueuedLocalFile[] = arr.map((file) => {
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const cat = getFileCategory(file.type, file.name);
        return {
          id: generateSafeId('f'),
          file,
          name: file.name,
          relativePath: rel,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
          previewUrl: cat === 'image' || cat === 'video' ? URL.createObjectURL(file) : undefined,
        };
      });
      setFiles((prev) => [...prev, ...mapped]);
    },
    [setFiles],
  );

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const clearQueue = () => {
    files.forEach((f) => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
    setFiles([]);
    if (session) {
      cleanupPeerConnection();
      setSession(null);
      setStatus('queued');
      setProgressPct(0);
      setTransferredBytes(0);
      setSpeedBps(0);
      setEtaSeconds(null);
      setStatusNote('');
    }
  };

  const pushHistory = useCallback(
    (override: Partial<TransferRecord>) => {
      const s = sessionRef.current;
      const fList = filesRef.current;
      if (!s || fList.length === 0) return;
      if (!transferRecordIdRef.current) transferRecordIdRef.current = generateSafeId('tr');
      const total = fList.reduce((acc, item) => acc + item.size, 0);
      onUpsertTransfer({
        id: transferRecordIdRef.current,
        sessionId: s.sessionId,
        code: s.code,
        direction: 'send',
        peerName: override.peerName || peerName || 'Share Link',
        mode: override.mode || activeModeRef.current,
        status: override.status || status,
        fileCount: fList.length,
        primaryFileName: fList[0].name,
        files: fList.map((f) => ({
          id: f.id,
          name: f.name,
          relativePath: f.relativePath,
          size: f.size,
          mimeType: f.mimeType,
        })),
        totalBytes: total,
        transferredBytes: override.transferredBytes ?? transferredBytes,
        speedBps: override.speedBps ?? speedBps,
        etaSeconds: override.etaSeconds ?? etaSeconds,
        progress: override.progress ?? progressPct,
        startedAt: Date.now(),
        shareToken: s.shareToken,
        expiresAt: s.expiresAt,
        ...override,
      });
    },
    [onUpsertTransfer, peerName, status, transferredBytes, speedBps, etaSeconds, progressPct],
  );

  // Real relay upload fallback (streaming XHR with progress)
  const uploadToRelay = useCallback(
    async (targetSession: SessionInfo) => {
      if (relayStartedRef.current) return;
      relayStartedRef.current = true;
      cancelFlagRef.current = false;
      cleanupPeerConnection();
      setActiveMode('relay');
      setStatus('uploading');
      setStatusNote('Uploading to encrypted temporary relay…');

      const fList = filesRef.current;
      const total = fList.reduce((acc, f) => acc + f.size, 0);
      let completedBytes = 0;
      const startTime = Date.now();
      let emaSpeed = 0;
      let lastTick = startTime;
      let lastSent = 0;

      try {
        for (const item of fList) {
          if (cancelFlagRef.current) throw new Error('CANCELLED');
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhrRef.current = xhr;
            const form = new FormData();
            form.append('fileId', item.id);
            form.append('relativePath', item.relativePath);
            form.append('file', item.file, item.name);

            xhr.open('POST', apiUrl(`/api/sessions/${targetSession.sessionId}/upload`));
            if (targetSession.ownerToken) {
              xhr.setRequestHeader('X-Owner-Token', targetSession.ownerToken);
            }

            xhr.upload.onprogress = (ev) => {
              if (!ev.lengthComputable) return;
              const now = Date.now();
              const sentTotal = completedBytes + ev.loaded;
              const pct = total > 0 ? Math.min(100, Math.round((sentTotal / total) * 100)) : 100;
              const dt = (now - lastTick) / 1000;
              if (dt >= 0.25) {
                const inst = (sentTotal - lastSent) / dt;
                emaSpeed = emaSpeed === 0 ? inst : emaSpeed * 0.7 + inst * 0.3;
                lastTick = now;
                lastSent = sentTotal;
                const remaining = Math.max(0, total - sentTotal);
                const eta = emaSpeed > 0 ? remaining / emaSpeed : null;
                setSpeedBps(emaSpeed);
                setEtaSeconds(eta);
                pushHistory({
                  mode: 'relay',
                  status: 'uploading',
                  transferredBytes: sentTotal,
                  progress: pct,
                  speedBps: emaSpeed,
                  etaSeconds: eta,
                });
              }
              setTransferredBytes(sentTotal);
              setProgressPct(pct);
            };

            xhr.onload = () => {
              xhrRef.current = null;
              if (xhr.status >= 200 && xhr.status < 300) {
                completedBytes += item.size;
                resolve();
              } else {
                let errMsg = 'Relay upload failed.';
                try {
                  const parsed = JSON.parse(xhr.responseText);
                  if (parsed.error) errMsg = parsed.error;
                } catch {
                  // ignore
                }
                reject(new Error(errMsg));
              }
            };

            xhr.onerror = () => {
              xhrRef.current = null;
              reject(new Error('Network error during relay upload.'));
            };
            xhr.onabort = () => {
              xhrRef.current = null;
              reject(new Error('CANCELLED'));
            };
            xhr.send(form);
          });
        }

        setProgressPct(100);
        setTransferredBytes(total);
        setSpeedBps(0);
        setEtaSeconds(0);
        setStatus('completed');
        setStatusNote('Uploaded to temporary relay. Anyone with the code or link can download until it expires.');
        setSession((prev) => (prev ? { ...prev, relayReady: true, mode: 'relay' } : prev));
        pushHistory({
          mode: 'relay',
          status: 'completed',
          transferredBytes: total,
          progress: 100,
          speedBps: 0,
          etaSeconds: 0,
          completedAt: Date.now(),
        });
        onNotify('success', 'Ready to share via link', `Code ${formatCodeSpaced(targetSession.code)} is live on temporary relay.`);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed';
        if (message === 'CANCELLED') {
          setStatus('cancelled');
          setStatusNote('Transfer cancelled.');
          pushHistory({ status: 'cancelled', mode: 'relay', speedBps: 0, etaSeconds: null });
        } else {
          setStatus('failed');
          setStatusNote(message);
          pushHistory({ status: 'failed', mode: 'relay', errorMessage: message, speedBps: 0, etaSeconds: null });
          onNotify('error', 'Relay upload failed', message);
        }
      } finally {
        relayStartedRef.current = false;
      }
    },
    [cleanupPeerConnection, onNotify, pushHistory],
  );

  // Send files over open WebRTC DataChannel with backpressure control
  const sendFilesOverDataChannel = useCallback(
    async (dc: RTCDataChannel, targetSession: SessionInfo) => {
      cancelFlagRef.current = false;
      setActiveMode('p2p');
      setStatus('transferring');
      setStatusNote('Sending directly over encrypted peer-to-peer connection…');

      const fList = filesRef.current;
      const total = fList.reduce((sum, f) => sum + f.size, 0);
      let sentBytes = 0;
      let emaSpeed = 0;
      let lastTick = Date.now();
      let lastSent = 0;

      dc.bufferedAmountLowThreshold = 512 * 1024;

      const waitForDrain = () =>
        new Promise<void>((resolve, reject) => {
          if (dc.readyState !== 'open') {
            reject(new Error('Peer connection closed'));
            return;
          }
          if (dc.bufferedAmount < BUFFER_HIGH_THRESHOLD) {
            resolve();
            return;
          }
          const onLow = () => {
            dc.removeEventListener('bufferedamountlow', onLow);
            dc.removeEventListener('close', onClose);
            resolve();
          };
          const onClose = () => {
            dc.removeEventListener('bufferedamountlow', onLow);
            dc.removeEventListener('close', onClose);
            reject(new Error('Peer connection closed'));
          };
          dc.addEventListener('bufferedamountlow', onLow);
          dc.addEventListener('close', onClose);
        });

      try {
        for (const item of fList) {
          if (cancelFlagRef.current) throw new Error('CANCELLED');
          dc.send(
            JSON.stringify({
              kind: 'file-start',
              id: item.id,
              name: item.name,
              relativePath: item.relativePath,
              size: item.size,
              mimeType: item.mimeType,
            }),
          );

          let offset = 0;
          while (offset < item.file.size) {
            if (cancelFlagRef.current) throw new Error('CANCELLED');
            await waitForDrain();
            const slice = item.file.slice(offset, offset + CHUNK_SIZE);
            const buffer = await slice.arrayBuffer();
            dc.send(buffer);
            offset += buffer.byteLength;
            sentBytes += buffer.byteLength;

            const now = Date.now();
            const dt = (now - lastTick) / 1000;
            if (dt >= 0.2 || sentBytes === total) {
              const pct = total > 0 ? Math.min(100, Math.round((sentBytes / total) * 100)) : 100;
              if (dt > 0) {
                const inst = (sentBytes - lastSent) / dt;
                emaSpeed = emaSpeed === 0 ? inst : emaSpeed * 0.65 + inst * 0.35;
              }
              lastTick = now;
              lastSent = sentBytes;
              const eta = emaSpeed > 0 ? Math.max(0, total - sentBytes) / emaSpeed : null;
              setTransferredBytes(sentBytes);
              setProgressPct(pct);
              setSpeedBps(emaSpeed);
              setEtaSeconds(eta);
              pushHistory({
                mode: 'p2p',
                status: 'transferring',
                transferredBytes: sentBytes,
                progress: pct,
                speedBps: emaSpeed,
                etaSeconds: eta,
              });
            }
          }

          dc.send(JSON.stringify({ kind: 'file-end', id: item.id }));
        }

        dc.send(JSON.stringify({ kind: 'batch-complete' }));
        sendSignal({ type: 'transfer:complete', sessionId: targetSession.sessionId });
        setProgressPct(100);
        setTransferredBytes(total);
        setSpeedBps(0);
        setEtaSeconds(0);
        setStatus('completed');
        setStatusNote('Direct peer-to-peer transfer finished.');
        pushHistory({
          mode: 'p2p',
          status: 'completed',
          transferredBytes: total,
          progress: 100,
          speedBps: 0,
          etaSeconds: 0,
          completedAt: Date.now(),
        });
        onNotify('success', 'Transfer completed', `${fList.length} ${fList.length === 1 ? 'file' : 'files'} delivered directly.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Transfer error';
        if (msg === 'CANCELLED') {
          setStatus('cancelled');
          setStatusNote('Transfer cancelled.');
          pushHistory({ status: 'cancelled', speedBps: 0, etaSeconds: null });
        } else {
          setStatusNote('Direct connection interrupted. Switching to encrypted relay…');
          onNotify('warning', 'Switching to relay fallback', 'Peer-to-peer link dropped — uploading securely instead.');
          void uploadToRelay(targetSession);
        }
      }
    },
    [onNotify, pushHistory, sendSignal, uploadToRelay],
  );

  // Start WebRTC offer when receiver accepts
  const startWebRtcOffer = useCallback(
    async (targetSession: SessionInfo) => {
      cleanupPeerConnection();
      setActiveMode('p2p');
      setStatus('connecting');
      setStatusNote('Negotiating direct peer-to-peer connection…');

      try {
        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;

        const dc = pc.createDataChannel('airbeam-files', { ordered: true });
        dc.binaryType = 'arraybuffer';
        dcRef.current = dc;

        iceFallbackTimerRef.current = window.setTimeout(() => {
          if (dcRef.current?.readyState !== 'open' && !cancelFlagRef.current) {
            onNotify('info', 'Using relay fallback', 'Direct peer-to-peer timed out — switching to temporary relay.');
            void uploadToRelay(targetSession);
          }
        }, 9000);

        dc.onopen = () => {
          if (iceFallbackTimerRef.current) {
            window.clearTimeout(iceFallbackTimerRef.current);
            iceFallbackTimerRef.current = null;
          }
          void sendFilesOverDataChannel(dc, targetSession);
        };

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendSignal({
              type: 'webrtc:ice',
              sessionId: targetSession.sessionId,
              payload: e.candidate.toJSON(),
            });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed') {
            void uploadToRelay(targetSession);
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal({
          type: 'webrtc:offer',
          sessionId: targetSession.sessionId,
          payload: offer,
        });
      } catch {
        void uploadToRelay(targetSession);
      }
    },
    [cleanupPeerConnection, onNotify, sendFilesOverDataChannel, sendSignal, uploadToRelay],
  );

  // Subscribe to signaling messages for sender workflow
  useEffect(() => {
    return subscribeSignal((msg) => {
      const current = sessionRef.current;
      if (!current) return;

      if (msg.type === 'peer:joined' && msg.sessionId === current.sessionId) {
        const peer = msg.peer as OnlineDevice | undefined;
        if (peer?.displayName) {
          setPeerName(peer.displayName);
          onRecordDevice(peer);
          setStatusNote(`${peer.displayName} joined. Waiting for them to accept…`);
        }
      }

      if (msg.type === 'session:accepted' && msg.sessionId === current.sessionId) {
        if (typeof msg.peerName === 'string') setPeerName(msg.peerName);
        if (msg.preferRelay) {
          void uploadToRelay(current);
        } else {
          void startWebRtcOffer(current);
        }
      }

      if (msg.type === 'session:declined' && msg.sessionId === current.sessionId) {
        cleanupPeerConnection();
        setStatus('declined');
        setStatusNote('The receiver declined this transfer.');
        pushHistory({ status: 'declined', speedBps: 0, etaSeconds: null });
        onNotify('warning', 'Transfer declined', 'The recipient declined your files.');
      }

      if (msg.type === 'session:cancelled' && msg.sessionId === current.sessionId) {
        cancelFlagRef.current = true;
        cleanupPeerConnection();
        if (xhrRef.current) xhrRef.current.abort();
        setStatus('cancelled');
        setStatusNote('The receiver cancelled the transfer.');
        pushHistory({ status: 'cancelled', speedBps: 0, etaSeconds: null });
      }

      if (msg.type === 'session:request-relay' && msg.sessionId === current.sessionId) {
        void uploadToRelay(current);
      }

      if (msg.type === 'webrtc:answer' && msg.sessionId === current.sessionId && pcRef.current) {
        const desc = msg.payload as RTCSessionDescriptionInit;
        void pcRef.current.setRemoteDescription(new RTCSessionDescription(desc)).catch(() => {});
      }

      if (msg.type === 'webrtc:ice' && msg.sessionId === current.sessionId && pcRef.current) {
        const cand = msg.payload as RTCIceCandidateInit;
        if (cand) {
          void pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      }
    });
  }, [cleanupPeerConnection, onNotify, onRecordDevice, pushHistory, startWebRtcOffer, subscribeSignal, uploadToRelay]);

  const createSession = async (mode: 'p2p' | 'relay', inviteDeviceId?: string) => {
    if (files.length === 0) {
      onNotify('warning', 'Select files first', 'Add at least one file or folder before sending.');
      return;
    }
    setBusyCreating(true);
    cancelFlagRef.current = false;
    relayStartedRef.current = false;
    setProgressPct(0);
    setTransferredBytes(0);
    setSpeedBps(0);
    setEtaSeconds(null);
    setActiveMode(mode);
    transferRecordIdRef.current = generateSafeId('tr');

    try {
      const resp = await fetch(apiUrl('/api/sessions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: files.map((f) => ({
            id: f.id,
            name: f.name,
            relativePath: f.relativePath,
            size: f.size,
            mimeType: f.mimeType,
          })),
          expiry,
          passcode: passcode.trim() || undefined,
          mode,
          bundleAsZip,
          sender: {
            deviceId: profile.deviceId,
            displayName: profile.displayName,
            deviceKind: profile.deviceKind,
            osLabel: profile.osLabel,
            accentColor: profile.accentColor,
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not create transfer session.');

      const created = data as SessionInfo;
      setSession(created);
      sessionRef.current = created;

      // Attach current WebSocket socket as sender so WebRTC signaling flows smoothly
      sendSignal({
        type: 'session:attach-sender',
        sessionId: created.sessionId,
        ownerToken: created.ownerToken,
      });

      setStatus('waiting');
      setStatusNote(t.send.waitingPeer);
      onUpsertTransfer({
        id: transferRecordIdRef.current,
        sessionId: created.sessionId,
        code: created.code,
        direction: 'send',
        peerName: 'Waiting for peer',
        mode,
        status: 'waiting',
        fileCount: files.length,
        primaryFileName: files[0].name,
        files: created.files,
        totalBytes: created.totalSize,
        transferredBytes: 0,
        speedBps: 0,
        etaSeconds: null,
        progress: 0,
        startedAt: Date.now(),
        shareToken: created.shareToken,
        expiresAt: created.expiresAt,
      });

      if (inviteDeviceId) {
        sendSignal({
          type: 'device:invite',
          targetDeviceId: inviteDeviceId,
          sessionId: created.sessionId,
        });
        const target = onlineDevices.find((d) => d.deviceId === inviteDeviceId);
        if (target) {
          setPeerName(target.displayName);
          onNotify('info', 'Invite sent', `Waiting for ${target.displayName} to accept.`);
        }
        onClearPreselectedTarget();
      }

      if (mode === 'relay') {
        void uploadToRelay(created);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create session';
      onNotify('error', 'Failed to start transfer', msg);
    } finally {
      setBusyCreating(false);
    }
  };

  const handleInviteDevice = (device: OnlineDevice) => {
    if (files.length === 0) {
      onNotify('warning', 'Select files first', 'Add files before inviting a nearby device.');
      return;
    }
    if (session && (status === 'waiting' || status === 'completed')) {
      sendSignal({
        type: 'device:invite',
        targetDeviceId: device.deviceId,
        sessionId: session.sessionId,
      });
      setPeerName(device.displayName);
      onNotify('info', 'Direct invite sent', `${device.displayName} will see your transfer prompt.`);
    } else {
      void createSession('p2p', device.deviceId);
    }
  };

  const handleCancel = async () => {
    cancelFlagRef.current = true;
    cleanupPeerConnection();
    if (xhrRef.current) xhrRef.current.abort();
    if (session) {
      sendSignal({ type: 'session:cancel', sessionId: session.sessionId });
      if (session.ownerToken) {
        void fetch(apiUrl(`/api/sessions/${session.sessionId}`), {
          method: 'DELETE',
          headers: { 'X-Owner-Token': session.ownerToken },
        }).catch(() => {});
      }
    }
    setStatus('cancelled');
    setStatusNote('Transfer cancelled and temporary relay files cleared.');
    pushHistory({ status: 'cancelled', speedBps: 0, etaSeconds: null });
  };

  const copyText = async (value: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === 'code') {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
      }
      onNotify('success', kind === 'code' ? 'Code copied' : 'Transfer link copied');
    } catch {
      onNotify('warning', 'Copy manually', value);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 lg:py-14">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{t.send.title}</h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{t.send.subtitle}</p>
        </div>
        {preselectedTargetDeviceId && (
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            Target device selected — add files and click Send to invite.
          </p>
        )}
      </div>

      {/* Nearby online devices quick-send strip */}
      {onlineDevices.length > 0 && (
        <div className="mb-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
            <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Nearby & online devices — click to send directly</span>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {onlineDevices.map((dev) => (
              <button
                key={dev.deviceId}
                type="button"
                onClick={() => handleInviteDevice(dev)}
                className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left transition-colors cursor-pointer ${
                  preselectedTargetDeviceId === dev.deviceId
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                    : 'border-slate-200 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50 dark:bg-slate-800/60'
                }`}
              >
                <span
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: dev.accentColor || '#2563eb' }}
                >
                  <DeviceIcon kind={dev.deviceKind} className="w-3.5 h-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[140px]">
                    {dev.displayName}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {dev.osLabel}{dev.isSameNetwork ? ' · Local' : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: File selection & options */}
        <div className="lg:col-span-7 space-y-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) appendFiles(e.dataTransfer.files);
            }}
            className={`rounded-2xl border border-dashed p-7 text-center transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              className="hidden"
              {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Upload className="w-5 h-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Drag & drop files or folders here
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Images, videos, audio, documents, ZIPs. Direct P2P has no server size limit; relay supports up to 250 MB per file.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t.send.addFiles}</span>
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{t.send.addFolder}</span>
              </button>
            </div>
          </div>

          {/* Selected Files List */}
          {files.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {files.length} {files.length === 1 ? 'file' : 'files'} · {formatBytes(totalSize)}
                </p>
                <button
                  type="button"
                  onClick={clearQueue}
                  className="text-xs font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                >
                  {t.send.clearAll}
                </button>
              </div>
              <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
                {files.map((item) => (
                  <li key={item.id} className="flex items-center gap-3.5 px-5 py-3">
                    {item.previewUrl && item.mimeType.startsWith('image/') ? (
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                        <FileTypeIcon mimeType={item.mimeType} name={item.name} className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                        {getFileExtension(item.name)} · {formatBytes(item.size)}
                        {item.relativePath !== item.name ? ` · ${item.relativePath}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.previewUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreview({
                              name: item.name,
                              size: item.size,
                              mimeType: item.mimeType,
                              url: item.previewUrl!,
                            })
                          }
                          className="p-2 rounded-lg text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          aria-label={`Preview ${item.name}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeFile(item.id)}
                        className="p-2 rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Transfer Options */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Link Expiration
                </label>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(['10m', '1h', '24h'] as ExpiryOption[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setExpiry(opt)}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        expiry === opt
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt === '10m' ? '10 min' : opt === '1h' ? '1 hour' : '24 hours'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="send-passcode" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Optional Passcode
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="send-passcode"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Leave blank for code only"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={bundleAsZip}
                onChange={(e) => setBundleAsZip(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Recommend recipients download multiple files as a single ZIP archive</span>
            </label>

            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={files.length === 0 || busyCreating}
                onClick={() => void createSession('p2p', preselectedTargetDeviceId || undefined)}
                className="flex-1 min-w-[190px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{busyCreating ? 'Preparing…' : t.send.generateCode}</span>
              </button>
              <button
                type="button"
                disabled={files.length === 0 || busyCreating}
                onClick={() => void createSession('relay')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
              >
                <Link2 className="w-4 h-4" />
                <span>{t.send.uploadLink}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Live Pairing Code, QR, Progress */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            {!session ? (
              <div className="py-12 text-center">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                  <QrCode className="w-7 h-7" />
                </div>
                <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                  Your code & QR will appear here
                </h2>
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Select files on the left and click Create Transfer Code for direct peer-to-peer sharing, or Upload for Link Share if the recipient will download later.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.send.codeLabel}</p>
                    <p className="mt-1 font-mono text-4xl font-semibold tracking-wider text-slate-950 dark:text-white tabular-nums">
                      {formatCodeSpaced(session.code)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(session.code, 'code')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copied' : t.send.copyCode}</span>
                  </button>
                </div>

                {/* Metadata line */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{activeMode === 'p2p' ? 'Direct P2P' : 'Encrypted Relay'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Expires in {formatCountdown(session.expiresAt, nowTick)}</span>
                  {session.hasPasscode && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Shield className="w-3 h-3" /> Protected
                      </span>
                    </>
                  )}
                </div>

                {/* Live Progress & Status */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/60 p-4">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className="text-slate-900 dark:text-slate-100 capitalize">{status}</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">{progressPct}%</span>
                  </div>
                  <div className="mt-2.5 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        status === 'completed'
                          ? 'bg-emerald-600'
                          : status === 'failed' || status === 'cancelled' || status === 'declined'
                            ? 'bg-red-600'
                            : 'bg-blue-600'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{statusNote}</p>
                  {(status === 'transferring' || status === 'uploading') && (
                    <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{formatBytes(transferredBytes)} / {formatBytes(totalSize)}</span>
                      <span>{formatSpeed(speedBps)} · ETA {formatEta(etaSeconds)}</span>
                    </div>
                  )}
                </div>

                {/* QR Code */}
                {qrDataUrl && (
                  <div className="flex flex-col items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white p-4">
                    <img
                      src={qrDataUrl}
                      alt={`QR code for transfer ${session.code}`}
                      className="w-44 h-44 rounded-md"
                    />
                    <div className="mt-3 flex items-center gap-3">
                      <p className="text-xs font-medium text-slate-600">{t.send.qrTitle}</p>
                      <a
                        href={qrDataUrl}
                        download={`airbeam-${session.code}-qr.png`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save PNG</span>
                      </a>
                    </div>
                  </div>
                )}

                {/* Shareable Link */}
                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Shareable Transfer Link
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareLink}
                      className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300 truncate"
                    />
                    <button
                      type="button"
                      onClick={() => void copyText(shareLink, 'link')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer shrink-0"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap gap-2.5 pt-1">
                  {status === 'waiting' && activeMode === 'p2p' && (
                    <button
                      type="button"
                      onClick={() => void uploadToRelay(session)}
                      className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Upload to Relay Now</span>
                    </button>
                  )}
                  {(status === 'waiting' || status === 'connecting' || status === 'transferring' || status === 'uploading') && (
                    <button
                      type="button"
                      onClick={() => void handleCancel()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/50 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{t.send.cancel}</span>
                    </button>
                  )}
                  {(status === 'failed' || status === 'cancelled' || status === 'declined') && (
                    <button
                      type="button"
                      onClick={() => void createSession(activeMode)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Transfer</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
