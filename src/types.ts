export type AppView = 'home' | 'send' | 'receive' | 'transfers' | 'devices' | 'settings';

export type DeviceKind = 'desktop' | 'laptop' | 'tablet' | 'mobile';

export type DeliveryMode = 'p2p' | 'relay';

export type ExpiryOption = '10m' | '1h' | '24h';

export type TransferStatus =
  | 'queued'
  | 'waiting'
  | 'connecting'
  | 'uploading'
  | 'transferring'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'declined';

export type TransferDirection = 'send' | 'receive';

export type LanguageCode = 'en' | 'es' | 'fr' | 'de' | 'pt';

export interface UserProfile {
  deviceId: string;
  displayName: string;
  deviceKind: DeviceKind;
  accentColor: string;
  osLabel: string;
  defaultExpiry: ExpiryOption;
  notificationsEnabled: boolean;
  autoAcceptFavorites: boolean;
}

export interface OnlineDevice {
  deviceId: string;
  displayName: string;
  deviceKind: DeviceKind;
  accentColor: string;
  osLabel: string;
  lastSeen: number;
  isSameNetwork?: boolean;
}

export interface SavedDevice {
  deviceId: string;
  displayName: string;
  customAlias?: string;
  deviceKind: DeviceKind;
  accentColor: string;
  osLabel: string;
  isFavorite: boolean;
  lastConnectedAt: number;
  transferCount: number;
}

export interface TransferFileMeta {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  mimeType: string;
  uploaded?: boolean;
}

export interface QueuedLocalFile {
  id: string;
  file: File;
  name: string;
  relativePath: string;
  size: number;
  mimeType: string;
  previewUrl?: string;
}

export interface ReceivedFileItem {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  mimeType: string;
  blobUrl?: string;
  blob?: Blob;
  relayDownloadUrl?: string;
  downloaded?: boolean;
}

export interface SessionInfo {
  sessionId: string;
  code: string;
  shareToken: string;
  ownerToken?: string;
  mode: DeliveryMode;
  expiresAt: number;
  hasPasscode: boolean;
  bundleAsZip: boolean;
  sender: {
    deviceId: string;
    displayName: string;
    deviceKind: DeviceKind;
    osLabel: string;
    accentColor: string;
  };
  files: TransferFileMeta[];
  relayReady: boolean;
  status: string;
  totalSize: number;
}

export interface TransferRecord {
  id: string;
  sessionId: string;
  code: string;
  direction: TransferDirection;
  peerName: string;
  peerDeviceId?: string;
  mode: DeliveryMode;
  status: TransferStatus;
  fileCount: number;
  primaryFileName: string;
  files: TransferFileMeta[];
  totalBytes: number;
  transferredBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  progress: number;
  startedAt: number;
  completedAt?: number;
  errorMessage?: string;
  shareToken?: string;
  expiresAt?: number;
  receivedFiles?: ReceivedFileItem[];
}

export interface IncomingInvite {
  inviteId: string;
  sessionId: string;
  code: string;
  shareToken: string;
  from: OnlineDevice;
  fileCount: number;
  totalSize: number;
  firstFileName: string;
  hasPasscode: boolean;
  timestamp: number;
}

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  description?: string;
}
