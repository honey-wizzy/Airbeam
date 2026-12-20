import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { formatBytes, getFileCategory } from '../utils/format';

export interface PreviewTarget {
  name: string;
  size: number;
  mimeType: string;
  url: string;
  downloadUrl?: string;
}

export const FilePreviewModal: React.FC<{
  target: PreviewTarget | null;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const [textContent, setTextContent] = useState<string | null>(null);

  useEffect(() => {
    setTextContent(null);
    if (!target) return;
    if (target.mimeType.startsWith('text/') || /\.(txt|md|json|csv|log)$/i.test(target.name)) {
      if (target.size <= 512 * 1024) {
        fetch(target.url)
          .then((r) => r.text())
          .then((txt) => setTextContent(txt.slice(0, 20_000)))
          .catch(() => setTextContent('Unable to preview this text file.'));
      }
    }
  }, [target]);

  if (!target) return null;

  const category = getFileCategory(target.mimeType, target.name);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Preview ${target.name}`}
        className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{target.name}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatBytes(target.size)} · {target.mimeType || 'Binary file'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={target.downloadUrl || target.url}
              download={target.name}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-50 dark:bg-slate-950/60">
          {category === 'image' && (
            <img
              src={target.url}
              alt={target.name}
              referrerPolicy="no-referrer"
              className="max-h-[60vh] w-auto rounded-lg object-contain"
            />
          )}
          {category === 'video' && (
            <video src={target.url} controls className="max-h-[60vh] w-full rounded-lg bg-black" />
          )}
          {category === 'audio' && (
            <div className="w-full max-w-md py-8">
              <audio src={target.url} controls className="w-full" />
            </div>
          )}
          {textContent !== null && (
            <pre className="w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-auto whitespace-pre-wrap leading-relaxed">
              {textContent}
            </pre>
          )}
          {category !== 'image' && category !== 'video' && category !== 'audio' && textContent === null && (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-300">Inline preview isn&apos;t available for this file format.</p>
              <a
                href={target.downloadUrl || target.url}
                download={target.name}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                <Download className="w-4 h-4" />
                <span>Download File</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
