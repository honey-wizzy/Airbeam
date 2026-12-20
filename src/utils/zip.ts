import JSZip from 'jszip';
import { ReceivedFileItem } from '../types';

export function triggerBrowserDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadFilesAsZip(
  files: ReceivedFileItem[],
  zipFilename: string,
  onProgress?: (pct: number) => void,
): Promise<void> {
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const item of files) {
    let data: Blob | ArrayBuffer | null = null;
    if (item.blob) {
      data = item.blob;
    } else if (item.blobUrl) {
      const resp = await fetch(item.blobUrl);
      data = await resp.blob();
    } else if (item.relayDownloadUrl) {
      const resp = await fetch(item.relayDownloadUrl);
      if (!resp.ok) throw new Error(`Failed to fetch ${item.name}`);
      data = await resp.blob();
    }
    if (!data) continue;

    let entryPath = item.relativePath || item.name;
    if (usedNames.has(entryPath)) {
      const dot = entryPath.lastIndexOf('.');
      entryPath = dot > 0 ? `${entryPath.slice(0, dot)}-${item.id.slice(0, 4)}${entryPath.slice(dot)}` : `${entryPath}-${item.id.slice(0, 4)}`;
    }
    usedNames.add(entryPath);
    zip.file(entryPath, data);
  }

  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } },
    (meta) => onProgress?.(Math.round(meta.percent)),
  );
  const url = URL.createObjectURL(blob);
  triggerBrowserDownload(url, zipFilename);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
