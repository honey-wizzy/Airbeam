import React, { useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  Lock,
  QrCode,
  Radio,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Translations } from '../i18n';
import { AppView, OnlineDevice, TransferRecord } from '../types';
import { formatBytes, formatRelativeTime } from '../utils/format';

const HERO_IMG = '/src/assets/images/hero_device_transfer_1797772565265.jpg';
const SECURITY_IMG = '/src/assets/images/security_vault_visual_1797772565448.jpg';
const WORKSPACE_IMG = '/src/assets/images/feature_workspace_scene_1797772566450.jpg';

interface HomeViewProps {
  t: Translations;
  recentTransfers: TransferRecord[];
  onlineDevices: OnlineDevice[];
  onNavigate: (view: AppView) => void;
  onQuickDropFiles: (files: FileList | File[]) => void;
}

const FAQS = [
  {
    q: 'How does Airbeam transfer files directly between devices?',
    a: 'When both devices are online, Airbeam pairs them over a WebSocket signaling session and opens an encrypted WebRTC peer-to-peer data channel so files move straight from sender to receiver without touching permanent storage.',
  },
  {
    q: 'What happens if a firewall or mobile network blocks peer-to-peer?',
    a: 'Airbeam automatically offers an encrypted server-relay fallback. Files are stored only temporarily in an isolated session directory and removed automatically as soon as the link expires or the sender cancels.',
  },
  {
    q: 'Can I send an entire folder or multiple videos at once?',
    a: 'Yes. You can select multiple files, drop whole folders (in supporting browsers), and let recipients download everything cleanly as a single ZIP archive.',
  },
  {
    q: 'Are my files kept on Airbeam servers after a transfer?',
    a: 'No. Direct peer-to-peer transfers never write file bytes to the server. Relay uploads are strictly ephemeral, protected by expiring links and random tokens, and purged automatically by a background cleanup task.',
  },
  {
    q: 'Do I need to install an app or create an account?',
    a: 'No account is needed—open Airbeam in any modern browser on Android, iOS, macOS, Windows, Linux, or ChromeOS. If you want faster launch access, you can install it directly as a Progressive Web App.',
  },
];

const SUPPORTED_FORMATS = [
  { icon: FileImage, title: 'Images', detail: 'JPG, PNG, WEBP, HEIC, GIF, SVG' },
  { icon: FileVideo, title: 'Videos', detail: 'MP4, MOV, MKV, WEBM, M4V' },
  { icon: FileText, title: 'Documents', detail: 'PDF, DOCX, XLSX, PPTX, TXT, CSV' },
  { icon: FileAudio, title: 'Audio', detail: 'MP3, WAV, FLAC, AAC, M4A, OGG' },
  { icon: FileArchive, title: 'Archives', detail: 'ZIP, RAR, 7Z, TAR, GZ' },
  { icon: FolderOpen, title: 'Folders', detail: 'Recursive selection & ZIP export' },
];

export const HomeView: React.FC<HomeViewProps> = ({
  t,
  recentTransfers,
  onlineDevices,
  onNavigate,
  onQuickDropFiles,
}) => {
  const [dragging, setDragging] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgError, setHeroImgError] = useState(false);
  const [secImgError, setSecImgError] = useState(false);
  const [wsImgError, setWsImgError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onQuickDropFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="w-full">
      {/* Hero Section */}
      <section className="hero-mesh border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="mx-auto max-w-6xl px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
                {t.hero.eyebrow}
              </p>
              <h1
                className="mt-3 font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)' }}
              >
                {t.hero.title}
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
                {t.hero.subtitle}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onNavigate('send')}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>{t.hero.sendBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('receive')}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>{t.hero.receiveBtn}</span>
                </button>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
                <span>6-digit pairing codes</span>
                <span aria-hidden="true">·</span>
                <span>WebRTC direct channel</span>
                <span aria-hidden="true">·</span>
                <span>
                  {onlineDevices.length === 0
                    ? 'Ready on Android, iOS & desktop'
                    : `${onlineDevices.length} other ${onlineDevices.length === 1 ? 'device' : 'devices'} online now`}
                </span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[280px] lg:min-h-[380px] overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900">
                {!heroImgError ? (
                  <img
                    src={HERO_IMG}
                    alt="Laptop, tablet, and smartphone arranged on a clean architectural desk for direct wireless file transfer"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full flex flex-col items-center justify-center p-10 bg-gradient-to-br from-blue-600/15 via-slate-100 to-slate-200 dark:from-blue-900/40 dark:via-slate-900 dark:to-slate-950 text-center">
                    <Radio className="w-12 h-12 text-blue-600 dark:text-blue-400 mb-3" />
                    <p className="font-display font-semibold text-lg text-slate-900 dark:text-white">Direct device-to-device transfer</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Drag and drop quick start bar */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`mt-10 rounded-2xl border border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40'
                : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 hover:border-blue-500 dark:hover:border-blue-500'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onQuickDropFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-900/80 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Upload className="w-5 h-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{t.hero.dropHint}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t.hero.dropSub}</p>
          </div>
        </div>
      </section>

      {/* Recent Transfers */}
      <section className="mx-auto max-w-6xl px-6 py-16 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
              {t.sections.recentTitle}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Metadata is kept locally in your browser. Files are never archived permanently.
            </p>
          </div>
          {recentTransfers.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('transfers')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {recentTransfers.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">{t.sections.recentEmpty}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('send')}
                className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer"
              >
                Send your first file
              </button>
              <button
                type="button"
                onClick={() => onNavigate('receive')}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Enter a code
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
            {recentTransfers.slice(0, 5).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate('transfers')}
                className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 shrink-0">
                    {item.direction === 'send' ? (
                      <ArrowUpRight className="w-4 h-4" />
                    ) : (
                      <ArrowDownLeft className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.primaryFileName}
                      {item.fileCount > 1 ? ` +${item.fileCount - 1}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {item.direction === 'send' ? 'Sent to' : 'Received from'} {item.peerName} · {formatBytes(item.totalBytes)} · {item.mode === 'p2p' ? 'Direct P2P' : 'Relay'}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300 capitalize">{item.status}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{formatRelativeTime(item.startedAt)}</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Supported File Types */}
      <section className="mx-auto max-w-6xl px-6 py-16 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-xl mb-10">
          <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            {t.sections.supportedTitle}
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Original quality preserved on every transfer. No video recompression, no image downsizing.
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-8">
          {SUPPORTED_FORMATS.map(({ icon: Icon, title, detail }) => (
            <div key={title} className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features Overview - Asymmetric Bento */}
      <section id="features" className="mx-auto max-w-6xl px-6 py-16 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-xl mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            {t.sections.featuresTitle}
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            One workspace uniting nearby device pairing with flexible code-based sharing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden grid grid-cols-1 sm:grid-cols-2">
            <div className="p-7 flex flex-col justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                  01. Direct peer-to-peer transfer
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Binary chunks flow directly between compatible browsers over WebRTC with live speed, backpressure control, and automatic reconnection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('devices')}
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline w-fit cursor-pointer"
              >
                <span>Open nearby devices</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
            <div className="min-h-[200px] bg-slate-100 dark:bg-slate-800 overflow-hidden">
              {!wsImgError ? (
                <img
                  src={WORKSPACE_IMG}
                  alt="Designer transferring files between smartphone and laptop on a minimalist studio desk"
                  referrerPolicy="no-referrer"
                  onError={() => setWsImgError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center bg-slate-200 dark:bg-slate-800">
                  <Radio className="w-10 h-10 text-blue-600 dark:text-blue-400" />
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 flex flex-col justify-between">
            <div>
              <QrCode className="w-6 h-6 text-blue-600 dark:text-blue-400" />
              <h3 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">
                02. Six-digit codes & QR
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Generate a random six-digit key, scannable QR code, or expiring link. Scan straight from your phone camera or upload a screenshot.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('receive')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline w-fit cursor-pointer"
            >
              <span>Enter a code</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7">
            <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
              03. Automatic relay backup
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              When symmetric NAT or strict Wi-Fi blocks direct connections, Airbeam switches seamlessly to an ephemeral encrypted server relay so transfers still complete.
            </p>
          </div>

          <div className="md:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="max-w-lg">
              <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                04. Multi-file ZIP archives & folder support
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Send full project folders preserving relative structure. Recipients can preview individual files inline or download the entire batch as a single ZIP archive.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('send')}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Start a Transfer
            </button>
          </div>
        </div>
      </section>

      {/* Security & Privacy */}
      <section id="security" className="mx-auto max-w-6xl px-6 py-16 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-5">
            <div className="h-full min-h-[260px] overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900">
              {!secImgError ? (
                <img
                  src={SECURITY_IMG}
                  alt="Interlocking frosted glass and brushed aluminum geometry representing encrypted transfer privacy"
                  referrerPolicy="no-referrer"
                  onError={() => setSecImgError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center bg-slate-200 dark:bg-slate-800">
                  <ShieldCheck className="w-12 h-12 text-blue-600 dark:text-blue-400" />
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-sm font-medium text-blue-600 dark:text-blue-400">Security and Privacy</p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              {t.sections.securityTitle}
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Every session is isolated behind cryptographically random identifiers and strict expiration rules so only the people holding your code or link can retrieve files.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-sm">
                  <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Encrypted transport & passcodes</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  WebRTC encrypts peer streams via DTLS. Optional transfer passcodes are salted and hashed server-side with constant-time checks.
                </p>
              </div>
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-sm">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Zero permanent storage</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Relay uploads reside in isolated temporary session directories and are deleted automatically when expired or cancelled, alongside request rate limiting.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-4xl px-6 py-16">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white text-center mb-10">
          {t.sections.faqTitle}
        </h2>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-4 py-5 text-left cursor-pointer group"
                >
                  <span className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {isOpen && (
                  <p className="pb-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
