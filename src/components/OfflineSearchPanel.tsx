import { useEffect, useState, type FormEvent } from 'react';
import { Download, Eye, Search, WifiOff } from 'lucide-react';
import {
  DOC_TYPE_LABELS,
  MARKET_LABELS,
  formatBytes,
  type ArchiveRecord,
  type DocType,
  type MarketCategory,
  type SearchResultItem,
} from '../types';
import { TextReaderDrawer } from './TextReaderDrawer';

interface OfflineSearchPanelProps {
  cachedItems: SearchResultItem[];
}

export function OfflineSearchPanel({ cachedItems }: OfflineSearchPanelProps) {
  const [queryText, setQueryText] = useState('');
  const [market, setMarket] = useState<MarketCategory | 'ALL'>('ALL');
  const [docType, setDocType] = useState<DocType | 'ALL'>('ALL');
  const [fiscalYear, setFiscalYear] = useState('ALL');
  const [inVaultOnly, setInVaultOnly] = useState(false);
  const [pureLocalOfflineMode, setPureLocalOfflineMode] = useState(false);

  const [results, setResults] = useState<SearchResultItem[]>(cachedItems);
  const [searching, setSearching] = useState(false);
  const [activeRecord, setActiveRecord] = useState<ArchiveRecord | null>(null);

  const years = Array.from(new Set(cachedItems.map((i) => i.record.fiscalYear))).sort((a, b) =>
    b.localeCompare(a)
  );

  function runLocalBrowserSearch() {
    const q = queryText.trim().toLowerCase();
    const filtered = cachedItems
      .filter(({ record, inVault }) => {
        if (inVaultOnly && !inVault) return false;
        if (market !== 'ALL' && record.market !== market) return false;
        if (docType !== 'ALL' && record.docType !== docType) return false;
        if (fiscalYear !== 'ALL' && record.fiscalYear !== fiscalYear) return false;
        if (!q) return true;
        const haystack =
          `${record.ticker} ${record.companyName} ${record.docType} ${record.fiscalPeriod} ${record.originalFilename} ${record.keywords.join(' ')} ${record.searchableExcerpt}`.toLowerCase();
        return haystack.includes(q);
      })
      .map((item) => {
        if (!q) return item;
        const text = item.record.searchableExcerpt;
        const idx = text.toLowerCase().indexOf(q);
        const snippet =
          idx >= 0
            ? (idx > 60 ? '...' : '') +
              text.slice(Math.max(0, idx - 60), Math.min(text.length, idx + q.length + 180)) +
              (idx + q.length + 180 < text.length ? '...' : '')
            : text;
        return {
          ...item,
          matchedSnippet: snippet,
        };
      });
    setResults(filtered);
  }

  async function executeSearch(e?: FormEvent) {
    if (e) e.preventDefault();

    if (pureLocalOfflineMode || !navigator.onLine) {
      runLocalBrowserSearch();
      return;
    }

    setSearching(true);
    try {
      const params = new URLSearchParams();
      if (queryText.trim()) params.set('q', queryText.trim());
      if (market !== 'ALL') params.set('market', market);
      if (docType !== 'ALL') params.set('docType', docType);
      if (fiscalYear !== 'ALL') params.set('fiscalYear', fiscalYear);
      if (inVaultOnly) params.set('inVaultOnly', 'true');

      const res = await fetch(`/api/archive/search?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '檢索失敗');
      setResults(data.results || []);
    } catch {
      // Seamless fallback to local browser snapshot when offline
      runLocalBrowserSearch();
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    void executeSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, docType, fiscalYear, inVaultOnly, pureLocalOfflineMode, cachedItems.length]);

  function highlightSnippet(text: string) {
    const q = queryText.trim();
    if (!q || q.length < 2) return text;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);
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
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            離線全文檢索系統
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            不連網即可直接檢索已歸檔之 SEC 財報、法說簡報與保險櫃索引；支援關鍵字全文匹配與多維度交叉篩選。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPureLocalOfflineMode((prev) => !prev)}
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            pureLocalOfflineMode
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <WifiOff className="h-3.5 w-3.5" />
          {pureLocalOfflineMode ? '純瀏覽器離線檢索：啟用中' : '切換純瀏覽器離線模式'}
        </button>
      </div>

      {/* Search Bar & Filters */}
      <form
        onSubmit={executeSearch}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="輸入公司代號、營收、毛利率、Capex、10-K 內文關鍵字進行離線檢索..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {searching ? '檢索中...' : '執行離線檢索'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <select
            aria-label="市場分類"
            value={market}
            onChange={(e) => setMarket(e.target.value as MarketCategory | 'ALL')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">全部市場</option>
            {Object.entries(MARKET_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="文件類型"
            value={docType}
            onChange={(e) => setDocType(e.target.value as DocType | 'ALL')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">全部文件類型</option>
            {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="年度"
            value={fiscalYear}
            onChange={(e) => setFiscalYear(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-medium text-slate-700"
          >
            <option value="ALL">全部年度</option>
            {years.map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={inVaultOnly}
              onChange={(e) => setInVaultOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            僅檢索保險櫃內已封存資料
          </label>

          <span className="ml-auto font-mono text-xs text-slate-500">
            命中 {results.length} 筆離線記錄
          </span>
        </div>
      </form>

      {/* Results List */}
      {results.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
          找不到符合「{queryText || '目前篩選條件'}」的離線財報或簡報內容。
        </div>
      ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {results.map(({ record, inVault, matchedSnippet }) => (
            <div key={record.id} className="p-5 transition-colors hover:bg-slate-50/60">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-slate-900">{record.ticker}</span>
                    <span aria-hidden="true">·</span>
                    <span>{record.companyName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{record.docType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{record.fiscalPeriod}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{record.filingDate}</span>
                    <span aria-hidden="true">·</span>
                    <span className={inVault ? 'font-medium text-emerald-700' : 'text-slate-500'}>
                      {inVault ? '已入保險櫃' : '暫存索引'}
                    </span>
                  </div>

                  <h3 className="mt-1.5 text-sm font-semibold text-slate-900">
                    {record.originalFilename}
                  </h3>

                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    {highlightSnippet(matchedSnippet)}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span>archive/{record.archiveRelativePath}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(record.byteSize)}</span>
                    <span aria-hidden="true">·</span>
                    <span>索引字數 {record.textLength.toLocaleString()}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveRecord(record)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    檢視全文
                  </button>
                  <a
                    href={`/api/archive/records/${encodeURIComponent(record.id)}/download`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下載原檔
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <TextReaderDrawer
        record={activeRecord}
        highlightQuery={queryText}
        offlineSnapshotText={activeRecord?.searchableExcerpt}
        onClose={() => setActiveRecord(null)}
      />
    </div>
  );
}
