import React from 'react';
import {
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Laptop,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { DeviceKind } from '../types';
import { getFileCategory } from '../utils/format';

export const DeviceIcon: React.FC<{ kind: DeviceKind; className?: string }> = ({ kind, className = 'w-5 h-5' }) => {
  switch (kind) {
    case 'mobile':
      return <Smartphone className={className} />;
    case 'tablet':
      return <Tablet className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'desktop':
    default:
      return <Monitor className={className} />;
  }
};

export const FileTypeIcon: React.FC<{ mimeType: string; name: string; className?: string }> = ({
  mimeType,
  name,
  className = 'w-5 h-5',
}) => {
  const category = getFileCategory(mimeType, name);
  switch (category) {
    case 'image':
      return <FileImage className={className} />;
    case 'video':
      return <FileVideo className={className} />;
    case 'audio':
      return <FileAudio className={className} />;
    case 'archive':
      return <FileArchive className={className} />;
    case 'document':
      return <FileText className={className} />;
    default:
      return <FileCode2 className={className} />;
  }
};

export const AirbeamMark: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <rect width="36" height="36" rx="9" fill="#1D4ED8" />
    <path d="M8.5 13h5l9 10h4.5" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.5 23h5l9-10h4.5" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M23.5 9.5l3.5 3.5-3.5 3.5" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M23.5 19.5l3.5 3.5-3.5 3.5" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
