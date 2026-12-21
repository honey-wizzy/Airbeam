import { ZipArchive } from 'archiver';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral relay storage inside OS temp directory
const RELAY_BASE_DIR = path.resolve(os.tmpdir(), 'airbeam-relay');
const MAX_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB per file
const MAX_SESSION_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB per session
const MAX_FILES_PER_SESSION = 100;
const CLEANUP_INTERVAL_MS = 60 * 1000;
const WS_MAX_PAYLOAD_BYTES = 256 * 1024; // 256 KB max signaling frame
const MAX_FAILED_PASSCODE_ATTEMPTS = 5;
const PASSCODE_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
const MULTIPART_OVERHEAD_TOLERANCE_BYTES = 1024 * 1024; // 1 MB overhead buffer

// Parse optional explicit origin allowlist for production CORS & WebSocket checks
function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

const EXPLICIT_ALLOWED_ORIGINS = new Set<string>(
  [
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
    process.env.APP_URL || '',
  ]
    .map(normalizeOrigin)
    .filter((o): o is string => Boolean(o)),
);

fs.mkdirSync(RELAY_BASE_DIR, { recursive: true });

interface PeerProfile {
  deviceId: string;
  displayName: string;
  deviceKind: 'desktop' | 'laptop' | 'tablet' | 'mobile';
  accentColor: string;
  osLabel: string;
  ipGroup: string;
  lastSeen: number;
  ws: WebSocket;
}

interface StoredFile {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  mimeType: string;
  diskPath?: string;
  uploaded: boolean;
  downloads: number;
}

interface TransferSession {
  sessionId: string;
  code: string;
  shareToken: string;
  ownerToken: string;
  passcodeSalt?: string;
  passcodeHash?: string;
  mode: 'p2p' | 'relay';
  bundleAsZip: boolean;
  createdAt: number;
  expiresAt: number;
  sender: {
    deviceId: string;
    displayName: string;
    deviceKind: 'desktop' | 'laptop' | 'tablet' | 'mobile';
    accentColor: string;
    osLabel: string;
  };
  senderSocketId?: string;
  receiverSocketId?: string;
  authorizedReceivers: Set<string>;
  failedPasscodeAttempts: number;
  passcodeLockedUntil: number;
  files: StoredFile[];
  totalSize: number;
  relayReady: boolean;
  status: 'waiting' | 'connected' | 'transferring' | 'completed' | 'cancelled' | 'declined' | 'expired';
}

const sessionsById = new Map<string, TransferSession>();
const sessionIdByCode = new Map<string, string>();
const sessionIdByToken = new Map<string, string>();
const peersBySocketId = new Map<string, PeerProfile>();
const socketIdByDeviceId = new Map<string, string>();
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPasscode(passcode: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return { salt, hash };
}

function isPasscodeLocked(session: TransferSession): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (session.passcodeLockedUntil > now) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((session.passcodeLockedUntil - now) / 1000)) };
  }
  if (session.passcodeLockedUntil !== 0 && now >= session.passcodeLockedUntil) {
    session.passcodeLockedUntil = 0;
    session.failedPasscodeAttempts = 0;
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedPasscodeAttempt(session: TransferSession): { locked: boolean; retryAfterSec: number } {
  session.failedPasscodeAttempts += 1;
  if (session.failedPasscodeAttempts >= MAX_FAILED_PASSCODE_ATTEMPTS) {
    session.passcodeLockedUntil = Date.now() + PASSCODE_LOCKOUT_MS;
    return { locked: true, retryAfterSec: Math.ceil(PASSCODE_LOCKOUT_MS / 1000) };
  }
  return { locked: false, retryAfterSec: 0 };
}

function resetPasscodeFailures(session: TransferSession): void {
  session.failedPasscodeAttempts = 0;
  session.passcodeLockedUntil = 0;
}

function verifyPasscode(session: TransferSession, passcode?: string): boolean {
  if (!session.passcodeHash || !session.passcodeSalt) return true;
  if (!passcode || typeof passcode !== 'string') return false;
  const computed = crypto.scryptSync(passcode, session.passcodeSalt, 32).toString('hex');
  return safeEqual(computed, session.passcodeHash);
}

function sanitizeFilename(input: string): string {
  const base = path.basename(input || 'file').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_').trim();
  const safe = base.length > 0 ? base.slice(0, 180) : 'file';
  return safe === '.' || safe === '..' ? 'file' : safe;
}

function sanitizeRelativePath(input: string, fallbackName: string): string {
  if (!input || typeof input !== 'string') return sanitizeFilename(fallbackName);
  const segments = input
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => sanitizeFilename(s))
    .filter((s) => s && s !== '.' && s !== '..');
  return segments.length > 0 ? segments.join('/').slice(0, 260) : sanitizeFilename(fallbackName);
}

function safeResolveSessionDir(sessionId: string): string {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) throw new Error('Invalid session identifier');
  const target = path.resolve(RELAY_BASE_DIR, safeId);
  if (!target.startsWith(RELAY_BASE_DIR + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return target;
}

function safeResolveDiskFile(sessionId: string, filename: string): string {
  const dir = safeResolveSessionDir(sessionId);
  const target = path.resolve(dir, filename);
  if (!target.startsWith(dir + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return target;
}

function getClientIp(req: Request | http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function getIpGroup(ip: string): string {
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '127.0.0.1' || clean === '::1') return 'local';
  if (clean.includes('.')) {
    return clean.split('.').slice(0, 3).join('.');
  }
  return clean.split(':').slice(0, 4).join(':');
}

function checkRateLimit(key: string, windowMs: number, maxRequests: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function createRateLimiter(windowMs: number, maxRequests: number, label: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = checkRateLimit(`${label}:${getClientIp(req)}`, windowMs, maxRequests);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return res.status(429).json({ error: `Too many requests. Please retry in ${result.retryAfterSec}s.` });
    }
    next();
  };
}

function validateRequestOrigin(req: http.IncomingMessage): { allowed: boolean; origin: string | null } {
  const rawOrigin = req.headers.origin;
  if (!rawOrigin || typeof rawOrigin !== 'string') {
    return { allowed: true, origin: null };
  }
  const normalized = normalizeOrigin(rawOrigin);
  if (!normalized) return { allowed: false, origin: null };

  // Check explicit allowlist (ALLOWED_ORIGINS / APP_URL) first
  if (EXPLICIT_ALLOWED_ORIGINS.has(normalized)) {
    return { allowed: true, origin: normalized };
  }

  let originHost = '';
  try {
    originHost = new URL(normalized).host;
  } catch {
    return { allowed: false, origin: null };
  }

  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (hostHeader && originHost === hostHeader) {
    return { allowed: true, origin: normalized };
  }

  // In development only, permit reverse-proxy X-Forwarded-Host match for preview iframes
  if (!IS_PROD) {
    const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'].split(',')[0].trim() : '';
    if (forwardedHost && originHost === forwardedHost) {
      return { allowed: true, origin: normalized };
    }
  }

  return { allowed: false, origin: null };
}

function getSessionUploadedBytes(session: TransferSession, excludeFileId?: string): number {
  return session.files.reduce((sum, f) => sum + (f.uploaded && f.id !== excludeFileId ? f.size : 0), 0);
}

function generateUniqueCode(): string {
  for (let i = 0; i < 40; i++) {
    const candidate = String(crypto.randomInt(100000, 1000000));
    if (!sessionIdByCode.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('Unable to allocate transfer code');
}

function expiryToDurationMs(expiry?: string): number {
  switch (expiry) {
    case '10m':
      return 10 * 60 * 1000;
    case '24h':
      return 24 * 60 * 60 * 1000;
    case '1h':
    default:
      return 60 * 60 * 1000;
  }
}

function serializePublicSession(session: TransferSession) {
  return {
    sessionId: session.sessionId,
    code: session.code,
    shareToken: session.shareToken,
    mode: session.mode,
    expiresAt: session.expiresAt,
    hasPasscode: Boolean(session.passcodeHash),
    bundleAsZip: session.bundleAsZip,
    sender: session.sender,
    files: session.files.map((f) => ({
      id: f.id,
      name: f.name,
      relativePath: f.relativePath,
      size: f.size,
      mimeType: f.mimeType,
      uploaded: f.uploaded,
    })),
    relayReady: session.relayReady,
    status: session.status,
    totalSize: session.totalSize,
  };
}

function removeSessionFilesFromDisk(sessionId: string) {
  try {
    const dir = safeResolveSessionDir(sessionId);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // Ignore cleanup errors for already deleted paths
  }
}

function deleteSession(sessionId: string) {
  const session = sessionsById.get(sessionId);
  if (!session) return;
  sessionsById.delete(sessionId);
  sessionIdByCode.delete(session.code);
  sessionIdByToken.delete(session.shareToken);
  removeSessionFilesFromDisk(sessionId);
}

function cleanupExpired() {
  const now = Date.now();
  for (const [id, session] of sessionsById.entries()) {
    if (now >= session.expiresAt || session.status === 'expired') {
      deleteSession(id);
    }
  }
  for (const [key, bucket] of rateLimitBuckets.entries()) {
    if (now > bucket.resetAt) {
      rateLimitBuckets.delete(key);
    }
  }
}

setInterval(cleanupExpired, CLEANUP_INTERVAL_MS).unref();

function cleanRelayBaseOnStartup() {
  try {
    const entries = fs.readdirSync(RELAY_BASE_DIR);
    for (const entry of entries) {
      const target = path.resolve(RELAY_BASE_DIR, entry);
      if (target.startsWith(RELAY_BASE_DIR + path.sep)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }
  } catch {
    // Startup cleanup best effort
  }
}

cleanRelayBaseOnStartup();

function findSessionByIdentifier(identifier: string): TransferSession | undefined {
  const clean = (identifier || '').trim();
  if (!clean) return undefined;
  const byId = sessionsById.get(clean);
  if (byId) return byId;
  const byCode = sessionIdByCode.get(clean.replace(/\D/g, ''));
  if (byCode) return sessionsById.get(byCode);
  const byToken = sessionIdByToken.get(clean);
  if (byToken) return sessionsById.get(byToken);
  return undefined;
}

function sendWs(ws: WebSocket | undefined, payload: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastOnlineDevices() {
  const entries = Array.from(peersBySocketId.values());
  for (const recipient of entries) {
    const others = entries
      .filter((p) => p.deviceId !== recipient.deviceId)
      .map((p) => ({
        deviceId: p.deviceId,
        displayName: p.displayName,
        deviceKind: p.deviceKind,
        accentColor: p.accentColor,
        osLabel: p.osLabel,
        lastSeen: p.lastSeen,
        isSameNetwork: p.ipGroup === recipient.ipGroup,
      }));
    sendWs(recipient.ws, { type: 'devices:update', devices: others });
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Baseline security headers & explicit origin validation
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    const originCheck = validateRequestOrigin(req);
    if (originCheck.origin && originCheck.allowed) {
      res.setHeader('Access-Control-Allow-Origin', originCheck.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Owner-Token, X-Share-Token, X-Passcode');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'Retry-After, Content-Disposition');
    } else if (req.headers.origin && IS_PROD && req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'Origin not allowed.' });
    }
    if (req.method === 'OPTIONS') {
      if (req.headers.origin && !originCheck.allowed) return res.sendStatus(403);
      return res.sendStatus(204);
    }
    next();
  });

  // Multer storage for relay uploads with strict confinement
  const storage = multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const sessionId = String(req.params.sessionId || '');
        const dir = safeResolveSessionDir(sessionId);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      } catch (err) {
        cb(err as Error, RELAY_BASE_DIR);
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(sanitizeFilename(file.originalname)).slice(0, 12);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  function createUploadMiddleware(maxFileBytes: number) {
    return multer({
      storage,
      limits: {
        fileSize: maxFileBytes,
        files: 1,
      },
    }).single('file');
  }

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      activeSessions: sessionsById.size,
      connectedDevices: peersBySocketId.size,
      maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
      maxSessionSizeBytes: MAX_SESSION_SIZE_BYTES,
    });
  });

  // Create session via HTTP (used for link-only relay transfers or fallback)
  app.post('/api/sessions', createRateLimiter(60_000, 30, 'create-session'), (req, res) => {
    try {
      const { files, expiry, passcode, mode, bundleAsZip, sender } = req.body || {};
      if (!Array.isArray(files) || files.length === 0) {
        return res.status(400).json({ error: 'Select at least one file to create a transfer session.' });
      }
      if (files.length > MAX_FILES_PER_SESSION) {
        return res.status(400).json({ error: `Maximum ${MAX_FILES_PER_SESSION} files per transfer.` });
      }

      const normalizedFiles: StoredFile[] = [];
      let totalSize = 0;
      for (const f of files) {
        const safeName = sanitizeFilename(String(f.name || 'file'));
        const safeSize = Math.max(0, Number(f.size || 0));
        if (safeSize > MAX_FILE_SIZE_BYTES) {
          return res.status(400).json({ error: `"${safeName}" exceeds the 250 MB relay limit.` });
        }
        totalSize += safeSize;
        normalizedFiles.push({
          id: typeof f.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(f.id) ? f.id : crypto.randomUUID(),
          name: safeName,
          relativePath: sanitizeRelativePath(String(f.relativePath || safeName), safeName),
          size: safeSize,
          mimeType: typeof f.mimeType === 'string' ? f.mimeType.slice(0, 120) : 'application/octet-stream',
          uploaded: false,
          downloads: 0,
        });
      }

      if (mode === 'relay' && totalSize > MAX_SESSION_SIZE_BYTES) {
        return res.status(400).json({ error: 'Total relay upload exceeds the 500 MB session limit.' });
      }

      const sessionId = crypto.randomUUID();
      const code = generateUniqueCode();
      const shareToken = crypto.randomBytes(16).toString('hex');
      const ownerToken = crypto.randomBytes(24).toString('hex');
      const createdAt = Date.now();
      const expiresAt = createdAt + expiryToDurationMs(expiry);

      const hasPass = typeof passcode === 'string' && passcode.trim().length > 0;
      const hashed = hasPass ? hashPasscode(passcode.trim().slice(0, 64)) : undefined;

      const session: TransferSession = {
        sessionId,
        code,
        shareToken,
        ownerToken,
        passcodeSalt: hashed?.salt,
        passcodeHash: hashed?.hash,
        mode: mode === 'relay' ? 'relay' : 'p2p',
        bundleAsZip: Boolean(bundleAsZip),
        createdAt,
        expiresAt,
        sender: {
          deviceId: String(sender?.deviceId || 'web').slice(0, 64),
          displayName: String(sender?.displayName || 'Sender Device').slice(0, 64),
          deviceKind: ['desktop', 'laptop', 'tablet', 'mobile'].includes(sender?.deviceKind) ? sender.deviceKind : 'desktop',
          accentColor: /^#[0-9a-fA-F]{6}$/.test(sender?.accentColor || '') ? sender.accentColor : '#2563eb',
          osLabel: String(sender?.osLabel || 'Browser').slice(0, 32),
        },
        authorizedReceivers: new Set<string>(),
        failedPasscodeAttempts: 0,
        passcodeLockedUntil: 0,
        files: normalizedFiles,
        totalSize,
        relayReady: false,
        status: 'waiting',
      };

      sessionsById.set(sessionId, session);
      sessionIdByCode.set(code, sessionId);
      sessionIdByToken.set(shareToken, sessionId);

      res.status(201).json({
        ...serializePublicSession(session),
        ownerToken,
      });
    } catch {
      res.status(500).json({ error: 'Could not create transfer session.' });
    }
  });

  // Lookup session by 6-digit code, sessionId, or shareToken
  app.get('/api/sessions/:identifier', createRateLimiter(60_000, 40, 'lookup-session'), (req, res) => {
    const session = findSessionByIdentifier(String(req.params.identifier || ''));
    if (!session || Date.now() >= session.expiresAt) {
      if (session) deleteSession(session.sessionId);
      return res.status(404).json({ error: 'Transfer not found or expired.' });
    }

    const lock = isPasscodeLocked(session);
    if (session.passcodeHash && lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec));
      return res.status(429).json({
        error: `Too many incorrect passcode attempts. Try again in ${lock.retryAfterSec}s.`,
        requiresPasscode: true,
      });
    }

    const passcode = typeof req.headers['x-passcode'] === 'string' ? req.headers['x-passcode'] : typeof req.query.passcode === 'string' ? req.query.passcode : undefined;
    const token = typeof req.headers['x-share-token'] === 'string' ? req.headers['x-share-token'] : typeof req.query.token === 'string' ? req.query.token : undefined;

    const tokenMatches = Boolean(token && safeEqual(token, session.shareToken));
    const needsPasscode = Boolean(session.passcodeHash && !verifyPasscode(session, passcode));

    if (needsPasscode) {
      if (passcode) {
        const nextLock = recordFailedPasscodeAttempt(session);
        if (nextLock.locked) {
          res.setHeader('Retry-After', String(nextLock.retryAfterSec));
          return res.status(429).json({
            error: `Too many incorrect passcode attempts. Locked for ${nextLock.retryAfterSec}s.`,
            requiresPasscode: true,
          });
        }
      }
      return res.status(401).json({
        error: passcode ? 'Incorrect passcode.' : 'This transfer is protected by a passcode.',
        requiresPasscode: true,
        sessionId: session.sessionId,
        code: session.code,
        sender: session.sender,
        expiresAt: session.expiresAt,
      });
    }

    if (session.passcodeHash) resetPasscodeFailures(session);

    if (session.passcodeHash || tokenMatches || req.params.identifier.replace(/\D/g, '') === session.code || req.params.identifier === session.sessionId) {
      return res.json(serializePublicSession(session));
    }

    return res.status(403).json({ error: 'Access denied.' });
  });

  // Upload one file to temporary relay storage (sender ownerToken + pre-upload quota enforced)
  app.post(
    '/api/sessions/:sessionId/upload',
    createRateLimiter(60_000, 120, 'upload-file'),
    (req, res, next) => {
      const session = sessionsById.get(String(req.params.sessionId || ''));
      if (!session || Date.now() >= session.expiresAt) {
        return res.status(404).json({ error: 'Transfer session not found or expired.' });
      }
      const ownerToken = String(req.headers['x-owner-token'] || '');
      if (!ownerToken || !safeEqual(ownerToken, session.ownerToken)) {
        return res.status(403).json({ error: 'Unauthorized upload token.' });
      }

      // Pre-upload session quota check BEFORE writing bytes to disk
      const usedBytes = getSessionUploadedBytes(session);
      const remainingBytes = MAX_SESSION_SIZE_BYTES - usedBytes;
      if (remainingBytes <= 0) {
        res.setHeader('Connection', 'close');
        return res.status(413).json({ error: 'Total relay session size limit (500 MB) reached.' });
      }

      const maxAllowedThisFile = Math.min(MAX_FILE_SIZE_BYTES, remainingBytes);
      const contentLengthHeader = req.headers['content-length'];
      if (contentLengthHeader) {
        const declaredBytes = Number(contentLengthHeader);
        if (Number.isFinite(declaredBytes) && declaredBytes > maxAllowedThisFile + MULTIPART_OVERHEAD_TOLERANCE_BYTES) {
          res.setHeader('Connection', 'close');
          return res.status(413).json({
            error: `Upload exceeds remaining session quota (${Math.floor(maxAllowedThisFile / (1024 * 1024))} MB allowed).`,
          });
        }
      }

      // Enforce streaming byte limit mid-upload even when Content-Length is absent
      const dynamicUpload = createUploadMiddleware(maxAllowedThisFile);
      dynamicUpload(req, res, (err) => {
        if (err) return next(err);
        next();
      });
    },
    (req, res) => {
      const session = sessionsById.get(String(req.params.sessionId || ''));
      const uploadedFile = req.file;
      if (!session || !uploadedFile) {
        return res.status(400).json({ error: 'No file received.' });
      }

      const fileId = String(req.body?.fileId || '');
      const relativePath = sanitizeRelativePath(String(req.body?.relativePath || uploadedFile.originalname), uploadedFile.originalname);
      let entry = session.files.find((f) => f.id === fileId);

      const usedBytes = session.files.reduce((sum, f) => sum + (f.uploaded && f.id !== entry?.id ? f.size : 0), 0);
      if (usedBytes + uploadedFile.size > MAX_SESSION_SIZE_BYTES) {
        fs.rmSync(uploadedFile.path, { force: true });
        return res.status(413).json({ error: 'Total relay session size limit (500 MB) exceeded.' });
      }

      if (!entry) {
        entry = {
          id: fileId && /^[a-zA-Z0-9_-]{3,64}$/.test(fileId) ? fileId : crypto.randomUUID(),
          name: sanitizeFilename(uploadedFile.originalname),
          relativePath,
          size: uploadedFile.size,
          mimeType: uploadedFile.mimetype || 'application/octet-stream',
          diskPath: uploadedFile.filename,
          uploaded: true,
          downloads: 0,
        };
        session.files.push(entry);
      } else {
        entry.diskPath = uploadedFile.filename;
        entry.size = uploadedFile.size;
        entry.relativePath = relativePath;
        entry.mimeType = uploadedFile.mimetype || entry.mimeType;
        entry.uploaded = true;
      }

      session.totalSize = session.files.reduce((sum, f) => sum + f.size, 0);
      session.relayReady = session.files.some((f) => f.uploaded);
      session.mode = 'relay';

      // Notify connected receiver if waiting
      if (session.receiverSocketId) {
        const peer = peersBySocketId.get(session.receiverSocketId);
        sendWs(peer?.ws, {
          type: 'session:relay-ready',
          session: serializePublicSession(session),
        });
      }

      res.json({
        ok: true,
        file: {
          id: entry.id,
          name: entry.name,
          size: entry.size,
          uploaded: true,
        },
        relayReady: session.relayReady,
      });
    },
  );

  // Download single file from relay
  app.get('/api/sessions/:sessionId/files/:fileId', createRateLimiter(60_000, 120, 'download-file'), (req, res) => {
    const session = sessionsById.get(String(req.params.sessionId || ''));
    if (!session || Date.now() >= session.expiresAt) {
      if (session) deleteSession(session.sessionId);
      return res.status(404).json({ error: 'Transfer not found or expired.' });
    }

    const lock = isPasscodeLocked(session);
    if (session.passcodeHash && lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec));
      return res.status(429).json({ error: `Too many incorrect passcode attempts. Try again in ${lock.retryAfterSec}s.` });
    }

    const token = typeof req.query.token === 'string' ? req.query.token : typeof req.headers['x-share-token'] === 'string' ? req.headers['x-share-token'] : '';
    const passcode = typeof req.query.passcode === 'string' ? req.query.passcode : typeof req.headers['x-passcode'] === 'string' ? req.headers['x-passcode'] : '';
    if (!token || !safeEqual(token, session.shareToken)) {
      return res.status(403).json({ error: 'Invalid or missing transfer token.' });
    }
    if (!verifyPasscode(session, passcode)) {
      if (passcode) {
        const nextLock = recordFailedPasscodeAttempt(session);
        if (nextLock.locked) {
          res.setHeader('Retry-After', String(nextLock.retryAfterSec));
          return res.status(429).json({
            error: `Too many incorrect passcode attempts. Locked for ${nextLock.retryAfterSec}s.`,
          });
        }
      }
      return res.status(401).json({ error: 'Valid passcode required.' });
    }
    if (session.passcodeHash) resetPasscodeFailures(session);

    const file = session.files.find((f) => f.id === req.params.fileId);
    if (!file || !file.uploaded || !file.diskPath) {
      return res.status(404).json({ error: 'File not available on relay.' });
    }

    try {
      const diskFullPath = safeResolveDiskFile(session.sessionId, file.diskPath);
      if (!fs.existsSync(diskFullPath)) {
        return res.status(404).json({ error: 'Temporary file has already been cleaned up.' });
      }
      file.downloads += 1;
      const safeName = sanitizeFilename(file.name).replace(/"/g, "'");
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
      res.setHeader('Content-Length', String(fs.statSync(diskFullPath).size));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      fs.createReadStream(diskFullPath).pipe(res);
    } catch {
      res.status(400).json({ error: 'Invalid file request.' });
    }
  });

  // Download all session files as a single streamed ZIP archive
  app.get('/api/sessions/:sessionId/zip', createRateLimiter(60_000, 30, 'download-zip'), (req, res) => {
    const session = sessionsById.get(String(req.params.sessionId || ''));
    if (!session || Date.now() >= session.expiresAt) {
      if (session) deleteSession(session.sessionId);
      return res.status(404).json({ error: 'Transfer not found or expired.' });
    }

    const lock = isPasscodeLocked(session);
    if (session.passcodeHash && lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec));
      return res.status(429).json({ error: `Too many incorrect passcode attempts. Try again in ${lock.retryAfterSec}s.` });
    }

    const token = typeof req.query.token === 'string' ? req.query.token : typeof req.headers['x-share-token'] === 'string' ? req.headers['x-share-token'] : '';
    const passcode = typeof req.query.passcode === 'string' ? req.query.passcode : typeof req.headers['x-passcode'] === 'string' ? req.headers['x-passcode'] : '';
    if (!token || !safeEqual(token, session.shareToken)) {
      return res.status(403).json({ error: 'Invalid or missing transfer token.' });
    }
    if (!verifyPasscode(session, passcode)) {
      if (passcode) {
        const nextLock = recordFailedPasscodeAttempt(session);
        if (nextLock.locked) {
          res.setHeader('Retry-After', String(nextLock.retryAfterSec));
          return res.status(429).json({
            error: `Too many incorrect passcode attempts. Locked for ${nextLock.retryAfterSec}s.`,
          });
        }
      }
      return res.status(401).json({ error: 'Valid passcode required.' });
    }
    if (session.passcodeHash) resetPasscodeFailures(session);

    const readyFiles = session.files.filter((f) => f.uploaded && f.diskPath);
    if (readyFiles.length === 0) {
      return res.status(404).json({ error: 'No relay files ready to archive.' });
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="airbeam-${session.code}.zip"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.on('error', () => {
      if (!res.headersSent) res.status(500).json({ error: 'ZIP generation failed.' });
      else res.end();
    });
    archive.pipe(res);

    const usedNames = new Set<string>();
    for (const file of readyFiles) {
      try {
        const diskFullPath = safeResolveDiskFile(session.sessionId, file.diskPath!);
        if (!fs.existsSync(diskFullPath)) continue;
        let entryName = file.relativePath || file.name;
        if (usedNames.has(entryName)) {
          const ext = path.extname(entryName);
          const stem = entryName.slice(0, entryName.length - ext.length);
          entryName = `${stem}-${file.id.slice(0, 4)}${ext}`;
        }
        usedNames.add(entryName);
        archive.file(diskFullPath, { name: entryName });
      } catch {
        // Skip invalid entry
      }
    }

    void archive.finalize();
  });

  // Delete / cancel session and wipe temporary files
  app.delete('/api/sessions/:sessionId', (req, res) => {
    const session = sessionsById.get(String(req.params.sessionId || ''));
    if (!session) return res.json({ ok: true });
    const ownerToken = String(req.headers['x-owner-token'] || '');
    if (!ownerToken || !safeEqual(ownerToken, session.ownerToken)) {
      return res.status(403).json({ error: 'Unauthorized delete request.' });
    }
    deleteSession(session.sessionId);
    res.json({ ok: true });
  });

  // Upload error handler (multer size limits)
  app.use((err: Error & { code?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File exceeds the maximum relay size or remaining 500 MB session quota.' });
    }
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload error.' });
    }
    next();
  });

  // WebSocket signaling server attached to same HTTP server (max 256 KB frames + origin check)
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: WS_MAX_PAYLOAD_BYTES,
    verifyClient: (info, done) => {
      const originCheck = validateRequestOrigin(info.req);
      if (!originCheck.allowed) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      done(true);
    },
  });

  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err.message);
  });

  wss.on('connection', (ws, req) => {
    const socketId = crypto.randomUUID();
    const clientIp = getClientIp(req);
    const ipGroup = getIpGroup(clientIp);
    let isAlive = true;

    const heartbeat = setInterval(() => {
      if (!isAlive) {
        clearInterval(heartbeat);
        ws.terminate();
        return;
      }
      isAlive = false;
      ws.ping();
    }, 25_000);

    ws.on('error', (err: Error & { code?: string }) => {
      if (err?.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1009, 'Message too big');
        }
        return;
      }
      console.error(`WebSocket client error (${socketId}):`, err?.message || err);
      clearInterval(heartbeat);
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    });

    ws.on('pong', () => {
      isAlive = true;
    });

    ws.on('message', (raw) => {
      // General per-socket WebSocket message rate limit
      if (!checkRateLimit(`ws-msg:${socketId}`, 60_000, 180).allowed) {
        sendWs(ws, { type: 'error', message: 'Rate limit exceeded. Slow down signaling requests.' });
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const type = String(msg.type || '');

      if (type === 'ping') {
        sendWs(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (type === 'register' || type === 'profile:update') {
        const deviceId = String(msg.deviceId || socketId).slice(0, 64);
        const existingSocket = socketIdByDeviceId.get(deviceId);
        if (existingSocket && existingSocket !== socketId) {
          peersBySocketId.delete(existingSocket);
        }
        const profile: PeerProfile = {
          deviceId,
          displayName: String(msg.displayName || 'Device').trim().slice(0, 48) || 'Device',
          deviceKind: ['desktop', 'laptop', 'tablet', 'mobile'].includes(String(msg.deviceKind))
            ? (String(msg.deviceKind) as PeerProfile['deviceKind'])
            : 'desktop',
          accentColor: /^#[0-9a-fA-F]{6}$/.test(String(msg.accentColor || '')) ? String(msg.accentColor) : '#2563eb',
          osLabel: String(msg.osLabel || 'Browser').slice(0, 32),
          ipGroup,
          lastSeen: Date.now(),
          ws,
        };
        peersBySocketId.set(socketId, profile);
        socketIdByDeviceId.set(deviceId, socketId);
        sendWs(ws, { type: 'registered', socketId, deviceId });
        broadcastOnlineDevices();
        return;
      }

      if (type === 'session:create') {
        const createLimit = checkRateLimit(`ws-create:${clientIp}`, 60_000, 15);
        if (!createLimit.allowed) {
          sendWs(ws, { type: 'error', message: `Too many sessions created. Retry in ${createLimit.retryAfterSec}s.` });
          return;
        }
        const filesRaw = Array.isArray(msg.files) ? msg.files : [];
        if (filesRaw.length === 0 || filesRaw.length > MAX_FILES_PER_SESSION) {
          sendWs(ws, { type: 'error', message: 'Select between 1 and 100 files.' });
          return;
        }
        const peer = peersBySocketId.get(socketId);
        const files: StoredFile[] = filesRaw.map((f: Record<string, unknown>) => {
          const safeName = sanitizeFilename(String(f.name || 'file'));
          return {
            id: typeof f.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(f.id) ? f.id : crypto.randomUUID(),
            name: safeName,
            relativePath: sanitizeRelativePath(String(f.relativePath || safeName), safeName),
            size: Math.max(0, Number(f.size || 0)),
            mimeType: String(f.mimeType || 'application/octet-stream').slice(0, 120),
            uploaded: false,
            downloads: 0,
          };
        });
        const totalSize = files.reduce((sum, f) => sum + f.size, 0);
        const sessionId = crypto.randomUUID();
        const code = generateUniqueCode();
        const shareToken = crypto.randomBytes(16).toString('hex');
        const ownerToken = crypto.randomBytes(24).toString('hex');
        const passcodeStr = typeof msg.passcode === 'string' && msg.passcode.trim().length > 0 ? msg.passcode.trim().slice(0, 64) : '';
        const hashed = passcodeStr ? hashPasscode(passcodeStr) : undefined;
        const createdAt = Date.now();
        const expiresAt = createdAt + expiryToDurationMs(String(msg.expiry || '1h'));

        const session: TransferSession = {
          sessionId,
          code,
          shareToken,
          ownerToken,
          passcodeSalt: hashed?.salt,
          passcodeHash: hashed?.hash,
          mode: msg.mode === 'relay' ? 'relay' : 'p2p',
          bundleAsZip: Boolean(msg.bundleAsZip),
          createdAt,
          expiresAt,
          sender: peer
            ? {
                deviceId: peer.deviceId,
                displayName: peer.displayName,
                deviceKind: peer.deviceKind,
                accentColor: peer.accentColor,
                osLabel: peer.osLabel,
              }
            : {
                deviceId: 'web',
                displayName: 'Sender Device',
                deviceKind: 'desktop',
                accentColor: '#2563eb',
                osLabel: 'Browser',
              },
          senderSocketId: socketId,
          authorizedReceivers: new Set<string>(),
          failedPasscodeAttempts: 0,
          passcodeLockedUntil: 0,
          files,
          totalSize,
          relayReady: false,
          status: 'waiting',
        };

        sessionsById.set(sessionId, session);
        sessionIdByCode.set(code, sessionId);
        sessionIdByToken.set(shareToken, sessionId);

        sendWs(ws, {
          type: 'session:created',
          session: {
            ...serializePublicSession(session),
            ownerToken,
          },
        });
        return;
      }

      if (type === 'session:attach-sender') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        const ownerToken = String(msg.ownerToken || '');
        if (session && ownerToken && safeEqual(ownerToken, session.ownerToken)) {
          session.senderSocketId = socketId;
        }
        return;
      }

      if (type === 'session:join') {
        const ipLimit = checkRateLimit(`ws-join-ip:${clientIp}`, 60_000, 20);
        const sockLimit = checkRateLimit(`ws-join-sock:${socketId}`, 60_000, 10);
        if (!ipLimit.allowed || !sockLimit.allowed) {
          const wait = Math.max(ipLimit.retryAfterSec, sockLimit.retryAfterSec);
          sendWs(ws, { type: 'session:error', message: `Too many join attempts. Please retry in ${wait}s.` });
          return;
        }

        const identifier = String(msg.code || msg.sessionId || msg.token || '');
        const session = findSessionByIdentifier(identifier);
        if (!session || Date.now() >= session.expiresAt) {
          if (session) deleteSession(session.sessionId);
          sendWs(ws, { type: 'session:error', message: 'Transfer code not found or expired.' });
          return;
        }
        if (session.status === 'cancelled' || session.status === 'declined' || session.status === 'expired') {
          sendWs(ws, { type: 'session:error', message: 'This transfer is no longer active.' });
          return;
        }

        const lock = isPasscodeLocked(session);
        if (session.passcodeHash && lock.locked) {
          sendWs(ws, {
            type: 'session:error',
            message: `Too many incorrect passcode attempts. Locked for ${lock.retryAfterSec}s.`,
          });
          return;
        }

        const passcode = typeof msg.passcode === 'string' ? msg.passcode : undefined;
        if (!verifyPasscode(session, passcode)) {
          if (passcode) {
            const nextLock = recordFailedPasscodeAttempt(session);
            if (nextLock.locked) {
              sendWs(ws, {
                type: 'session:error',
                message: `Too many incorrect passcode attempts. Locked for ${nextLock.retryAfterSec}s.`,
              });
              return;
            }
          }
          sendWs(ws, {
            type: 'session:passcode-required',
            sessionId: session.sessionId,
            code: session.code,
            message: passcode ? 'Incorrect passcode. Please try again.' : 'Enter the passcode to unlock this transfer.',
          });
          return;
        }

        if (session.passcodeHash) resetPasscodeFailures(session);

        session.authorizedReceivers.add(socketId);
        session.receiverSocketId = socketId;
        session.status = 'connected';
        const receiverPeer = peersBySocketId.get(socketId);
        sendWs(ws, { type: 'session:found', session: serializePublicSession(session) });
        if (session.senderSocketId && session.senderSocketId !== socketId) {
          const senderPeer = peersBySocketId.get(session.senderSocketId);
          sendWs(senderPeer?.ws, {
            type: 'peer:joined',
            sessionId: session.sessionId,
            peer: receiverPeer
              ? {
                  deviceId: receiverPeer.deviceId,
                  displayName: receiverPeer.displayName,
                  deviceKind: receiverPeer.deviceKind,
                  osLabel: receiverPeer.osLabel,
                  accentColor: receiverPeer.accentColor,
                }
              : { deviceId: 'receiver', displayName: 'Receiver Device', deviceKind: 'desktop', osLabel: 'Browser', accentColor: '#2563eb' },
          });
        }
        return;
      }

      if (type === 'session:accept') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!session || Date.now() >= session.expiresAt) return;
        if (!session.authorizedReceivers.has(socketId)) {
          sendWs(ws, { type: 'session:error', message: 'Join and verify the transfer before accepting.' });
          return;
        }
        session.receiverSocketId = socketId;
        session.status = 'transferring';
        if (session.senderSocketId) {
          const senderPeer = peersBySocketId.get(session.senderSocketId);
          const receiverPeer = peersBySocketId.get(socketId);
          sendWs(senderPeer?.ws, {
            type: 'session:accepted',
            sessionId: session.sessionId,
            peerName: receiverPeer?.displayName || 'Receiver',
            peerDeviceId: receiverPeer?.deviceId,
            preferRelay: Boolean(msg.preferRelay),
          });
        }
        return;
      }

      if (type === 'session:decline') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!session || !session.authorizedReceivers.has(socketId)) {
          sendWs(ws, { type: 'error', message: 'Unauthorized session action.' });
          return;
        }
        session.status = 'declined';
        if (session.senderSocketId) {
          sendWs(peersBySocketId.get(session.senderSocketId)?.ws, {
            type: 'session:declined',
            sessionId: session.sessionId,
          });
        }
        return;
      }

      if (type === 'session:cancel') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!session) return;
        const isSender = socketId === session.senderSocketId;
        const isReceiver = session.authorizedReceivers.has(socketId);
        if (!isSender && !isReceiver) {
          sendWs(ws, { type: 'error', message: 'Unauthorized session cancel request.' });
          return;
        }
        session.status = 'cancelled';
        const targetId = isSender ? session.receiverSocketId : session.senderSocketId;
        if (targetId) {
          sendWs(peersBySocketId.get(targetId)?.ws, {
            type: 'session:cancelled',
            sessionId: session.sessionId,
          });
        }
        return;
      }

      if (type === 'session:request-relay') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!session || !session.senderSocketId) return;
        if (!session.authorizedReceivers.has(socketId)) {
          sendWs(ws, { type: 'error', message: 'Unauthorized relay request.' });
          return;
        }
        sendWs(peersBySocketId.get(session.senderSocketId)?.ws, {
          type: 'session:request-relay',
          sessionId: session.sessionId,
        });
        return;
      }

      if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!session) return;
        const isSender = socketId === session.senderSocketId;
        const isReceiver = session.authorizedReceivers.has(socketId);

        if (type === 'webrtc:offer' && !isSender) {
          sendWs(ws, { type: 'error', message: 'Only the transfer sender can send an offer.' });
          return;
        }
        if (type === 'webrtc:answer' && !isReceiver) {
          sendWs(ws, { type: 'error', message: 'Only an authorized receiver can send an answer.' });
          return;
        }
        if (type === 'webrtc:ice' && !isSender && !isReceiver) {
          sendWs(ws, { type: 'error', message: 'Unauthorized ICE signaling message.' });
          return;
        }

        const targetSocketId = isSender ? session.receiverSocketId : session.senderSocketId;
        if (targetSocketId) {
          sendWs(peersBySocketId.get(targetSocketId)?.ws, {
            type,
            sessionId: session.sessionId,
            payload: msg.payload,
          });
        }
        return;
      }

      if (type === 'transfer:complete') {
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!session) return;
        const isSender = socketId === session.senderSocketId;
        const isReceiver = session.authorizedReceivers.has(socketId);
        if (!isSender && !isReceiver) {
          sendWs(ws, { type: 'error', message: 'Unauthorized transfer completion event.' });
          return;
        }
        session.status = 'completed';
        const targetId = isSender ? session.receiverSocketId : session.senderSocketId;
        if (targetId) {
          sendWs(peersBySocketId.get(targetId)?.ws, {
            type: 'transfer:complete',
            sessionId: session.sessionId,
          });
        }
        return;
      }

      if (type === 'device:invite') {
        const inviteLimit = checkRateLimit(`ws-invite:${socketId}`, 60_000, 10);
        if (!inviteLimit.allowed) {
          sendWs(ws, { type: 'error', message: `Too many invites sent. Retry in ${inviteLimit.retryAfterSec}s.` });
          return;
        }
        const targetDeviceId = String(msg.targetDeviceId || '');
        const targetSocketId = socketIdByDeviceId.get(targetDeviceId);
        const sender = peersBySocketId.get(socketId);
        const session = sessionsById.get(String(msg.sessionId || ''));
        if (!targetSocketId || !sender || !session || Date.now() >= session.expiresAt) {
          sendWs(ws, { type: 'error', message: 'Target device is no longer online or session expired.' });
          return;
        }
        if (session.senderSocketId !== socketId) {
          sendWs(ws, { type: 'error', message: 'Only the session owner can invite devices to this transfer.' });
          return;
        }
        sendWs(peersBySocketId.get(targetSocketId)?.ws, {
          type: 'device:invite',
          inviteId: crypto.randomUUID(),
          sessionId: session.sessionId,
          code: session.code,
          shareToken: session.shareToken,
          from: {
            deviceId: sender.deviceId,
            displayName: sender.displayName,
            deviceKind: sender.deviceKind,
            accentColor: sender.accentColor,
            osLabel: sender.osLabel,
            lastSeen: sender.lastSeen,
          },
          fileCount: session.files.length,
          totalSize: session.totalSize,
          firstFileName: session.files[0]?.name || 'file',
          hasPasscode: Boolean(session.passcodeHash),
          timestamp: Date.now(),
        });
        return;
      }
    });

    ws.on('close', () => {
      clearInterval(heartbeat);
      // Clean up stale socket references across active sessions
      for (const session of sessionsById.values()) {
        session.authorizedReceivers.delete(socketId);
        if (session.receiverSocketId === socketId) {
          session.receiverSocketId = undefined;
        }
      }
      const peer = peersBySocketId.get(socketId);
      if (peer && socketIdByDeviceId.get(peer.deviceId) === socketId) {
        socketIdByDeviceId.delete(peer.deviceId);
      }
      peersBySocketId.delete(socketId);
      broadcastOnlineDevices();
    });
  });

  // Mount Vite middleware in development, static dist in production
  if (!IS_PROD) {
    // Ensure Vite middleware does not spin up a separate HMR WS on port 24678
    // or collide with our /ws signaling server behind the HTTPS reverse proxy.
    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Prevent Vite 8's injected /@vite/client from opening a dead HMR WebSocket
    // (wss://<host>:24678) when HMR is disabled in middleware mode.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const code = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middleware mode */',
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(code);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtml);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({ ok: true, service: 'airbeam-api' });
      });
      app.get('*', (_req, res) => {
        res.status(404).json({ error: 'Not found.' });
      });
    }
  }

  const shutdown = () => {
    wss.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Airbeam server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Airbeam server:', err);
  process.exit(1);
});
