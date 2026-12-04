import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { formatBytes, type ArchiveRecord } from '../types';

interface TextReaderDrawerProps {
  record: ArchiveRecord | null;
  highlightQuery?: string;
  offlineSnapshotText?: string;
  onClose: () => void;
}

export function TextReaderDrawer({
  record,
  highlightQuery,
  offlineSnapshotText,
  onClose,
}: TextReaderDrawerProps) {
  const [fullText, setFullText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!record) return;
    const targetId = record.id;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/archive/records/${encodeURIComponent(targetId)}/text`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '讀取全文失敗');
        if (!cancelled) {
          setFullText(data.fullText || '');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (offlineSnapshotText) {
            setFullText(offlineSnapshotText);
          } else {
            setError(err instanceof Error ? err.message : '無法讀取全文');
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [record, offlineSnapshotText]);

  if (!record) return null;

  function renderHighlightedText(text: string) {
    const q = (highlightQuery || '').trim();
    if (!q || q.length < 2) return text;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.slice(0, 60000).split(regex);
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark key={idx} className="bg-amber-200 px-0.5 text-slate-950">
          {part}
        </mark>
      ) : (
        part
      )
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
      role="dialog"
      aria-modal="true"
      aria-label="離線文件全文檢視"
    >
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-900">{record.ticker}</span>
              <span aria-hidden="true">·</span>
              <span>{record.docType}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{record.fiscalPeriod}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{record.filingDate}</span>
            </div>
            <h3 className="mt-1 truncate text-base font-semibold text-slate-900">
              {record.companyName} — {record.originalFilename}
            </h3>
            <div className="mt-1 font-mono text-xs text-slate-500">
              archive/{record.archiveRelativePath} · {formatBytes(record.byteSize)} · SHA-256{' '}
              {record.contentSha256.slice(0, 16)}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`/api/archive/records/${encodeURIComponent(record.id)}/download`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              下載原檔
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="關閉檢視"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
          {loading ? (
            <div className="space-y-2">
              <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-200" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-slate-200" />
            </div>
          ) : error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              {error}
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white p-5 font-mono text-xs leading-relaxed text-slate-800">
              {renderHighlightedText(fullText)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
