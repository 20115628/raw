import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, FileUp, Globe, Search } from 'lucide-react';
import {
  formatBytes,
  type ArchiveRecord,
  type DocType,
  type MarketCategory,
  type SecCompanyMatch,
  type SecFilingItem,
} from '../types';

interface FetchIngestPanelProps {
  onArchived: (record: ArchiveRecord, deduplicated: boolean) => void;
  onNavigateArchive: () => void;
}

type IngestMode = 'sec' | 'url' | 'upload';

const SEC_FORMS = ['10-K', '10-Q', '8-K', '20-F', '6-K'];

export function FetchIngestPanel({ onArchived, onNavigateArchive }: FetchIngestPanelProps) {
  const [mode, setMode] = useState<IngestMode>('sec');

  // SEC EDGAR State
  const [tickerQuery, setTickerQuery] = useState('');
  const [searchingCompanies, setSearchingCompanies] = useState(false);
  const [companyMatches, setCompanyMatches] = useState<SecCompanyMatch[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<SecCompanyMatch | null>(null);
  const [selectedForms, setSelectedForms] = useState<string[]>(['10-K', '10-Q', '8-K', '20-F', '6-K']);
  const [loadingFilings, setLoadingFilings] = useState(false);
  const [filings, setFilings] = useState<SecFilingItem[]>([]);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // Public URL State
  const [publicUrl, setPublicUrl] = useState('');
  const [urlTicker, setUrlTicker] = useState('');
  const [urlCompany, setUrlCompany] = useState('');
  const [urlDocType, setUrlDocType] = useState<DocType | ''>('');
  const [urlMarket, setUrlMarket] = useState<MarketCategory | ''>('');
  const [urlFiscalPeriod, setUrlFiscalPeriod] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);

  // Local Upload State
  const [uploadTicker, setUploadTicker] = useState('');
  const [uploadCompany, setUploadCompany] = useState('');
  const [uploadDocType, setUploadDocType] = useState<DocType | ''>('');
  const [uploadMarket, setUploadMarket] = useState<MarketCategory | ''>('');
  const [uploadFiscalPeriod, setUploadFiscalPeriod] = useState('');
  const [uploadFilingDate, setUploadFilingDate] = useState(new Date().toISOString().slice(0, 10));
  const [uploadingFile, setUploadingFile] = useState(false);

  // Feedback
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  async function handleSearchCompany(e: FormEvent) {
    e.preventDefault();
    if (!tickerQuery.trim()) return;
    setFeedback(null);
    setSearchingCompanies(true);
    try {
      const res = await fetch(`/api/sec/companies?q=${encodeURIComponent(tickerQuery.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '查詢失敗');
      setCompanyMatches(data.matches || []);
      if ((data.matches || []).length === 0) {
        setFeedback({ type: 'error', message: `查無符合「${tickerQuery}」的 SEC 申報公司。` });
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'SEC 公司查詢錯誤' });
    } finally {
      setSearchingCompanies(false);
    }
  }

  async function handleLoadFilings(company: SecCompanyMatch, formsOverride?: string[]) {
    setSelectedCompany(company);
    setLoadingFilings(true);
    setFeedback(null);
    const activeForms = formsOverride ?? selectedForms;
    try {
      const res = await fetch(
        `/api/sec/filings?cik=${encodeURIComponent(company.cik)}&forms=${encodeURIComponent(activeForms.join(','))}&limit=30`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '無法載入申報紀錄');
      setFilings(data.filings || []);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'SEC 申報列表載入失敗' });
    } finally {
      setLoadingFilings(false);
    }
  }

  function toggleFormFilter(form: string) {
    const next = selectedForms.includes(form)
      ? selectedForms.filter((f) => f !== form)
      : [...selectedForms, form];
    if (next.length === 0) return;
    setSelectedForms(next);
    if (selectedCompany) {
      void handleLoadFilings(selectedCompany, next);
    }
  }

  async function handleDownloadFiling(item: SecFilingItem) {
    if (!selectedCompany) return;
    const key = `${item.accessionNumber}::${item.primaryDocument}`;
    setDownloadingKey(key);
    setFeedback(null);
    try {
      const res = await fetch('/api/fetch/sec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cik: selectedCompany.cik,
          ticker: selectedCompany.ticker,
          companyName: selectedCompany.title,
          accessionNumber: item.accessionNumber,
          form: item.form,
          filingDate: item.filingDate,
          reportDate: item.reportDate,
          primaryDocument: item.primaryDocument,
          edgarUrl: item.edgarUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '抓取失敗');

      setFilings((prev) =>
        prev.map((f) =>
          f.accessionNumber === item.accessionNumber && f.primaryDocument === item.primaryDocument
            ? { ...f, alreadyArchived: true }
            : f
        )
      );

      onArchived(data.record, Boolean(data.deduplicated));
      setFeedback({
        type: 'success',
        message: data.deduplicated
          ? `檔案內容已存在於暫存歸檔庫：${data.record.archiveRelativePath}`
          : `已自動分類歸檔至 archive/${data.record.archiveRelativePath}`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : '抓取歸檔失敗' });
    } finally {
      setDownloadingKey(null);
    }
  }

  async function handleFetchPublicUrl(e: FormEvent) {
    e.preventDefault();
    if (!publicUrl.trim()) return;
    setFetchingUrl(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/fetch/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: publicUrl.trim(),
          ticker: urlTicker.trim() || undefined,
          companyName: urlCompany.trim() || undefined,
          docType: urlDocType || undefined,
          market: urlMarket || undefined,
          fiscalPeriod: urlFiscalPeriod.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '公開連結抓取失敗');
      onArchived(data.record, Boolean(data.deduplicated));
      setPublicUrl('');
      setFeedback({
        type: 'success',
        message: data.deduplicated
          ? `偵測到相同 SHA-256 檔案，略過重複存檔：${data.record.archiveRelativePath}`
          : `已完成抓取並分類歸檔至 archive/${data.record.archiveRelativePath}`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : '連結抓取失敗' });
    } finally {
      setFetchingUrl(false);
    }
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setFeedback(null);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const base64Content = btoa(binary);

      const res = await fetch('/api/ingest/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Content,
          ticker: uploadTicker.trim() || undefined,
          companyName: uploadCompany.trim() || undefined,
          docType: uploadDocType || undefined,
          market: uploadMarket || undefined,
          fiscalPeriod: uploadFiscalPeriod.trim() || undefined,
          filingDate: uploadFilingDate || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '檔案匯入失敗');
      onArchived(data.record, Boolean(data.deduplicated));
      setFeedback({
        type: 'success',
        message: `本地檔案已自動分類並建立離線檢索索引：archive/${data.record.archiveRelativePath}`,
      });
      e.target.value = '';
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : '檔案匯入失敗' });
    } finally {
      setUploadingFile(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            公開財報與法說簡報抓取引擎
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            抓取 SEC EDGAR 申報原件、法說會簡報 URL 或匯入本地檔案，系統自動依市場／代號／年份／文件類型歸檔至暫存區，不主動更動保險櫃。
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('sec');
              setFeedback(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'sec'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            SEC EDGAR 財報
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('url');
              setFeedback(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'url'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            公開簡報 URL
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('upload');
              setFeedback(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'upload'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            本地檔案匯入
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <span>{feedback.message}</span>
          {feedback.type === 'success' && (
            <button
              type="button"
              onClick={onNavigateArchive}
              className="text-xs font-semibold text-emerald-800 underline underline-offset-4 hover:text-emerald-950 whitespace-nowrap shrink-0"
            >
              前往分類存檔庫檢視
            </button>
          )}
        </div>
      )}

      {mode === 'sec' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <form onSubmit={handleSearchCompany} className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={tickerQuery}
                  onChange={(e) => setTickerQuery(e.target.value)}
                  placeholder="輸入美股代號、公司英文名稱或 CIK（例如：AAPL、NVDA、TSM、MSFT）"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
              <button
                type="submit"
                disabled={searchingCompanies || !tickerQuery.trim()}
                className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {searchingCompanies ? '查詢 SEC 索引中...' : '搜尋 SEC 申報公司'}
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>快速範例：</span>
              {['AAPL', 'NVDA', 'TSM', 'MSFT', 'GOOGL', 'META'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTickerQuery(preset)}
                  className="font-mono text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  {preset}
                </button>
              ))}
            </div>

            {companyMatches.length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-4">
                <div className="mb-2 text-xs font-medium text-slate-500">
                  點選公司以載入近期 SEC 財報申報清單（10-K / 10-Q / 8-K / 20-F / 6-K）
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {companyMatches.map((company) => {
                    const isSelected = selectedCompany?.cik === company.cik;
                    return (
                      <button
                        key={company.cik}
                        type="button"
                        onClick={() => void handleLoadFilings(company)}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/60 text-slate-900'
                            : 'border-slate-200 bg-slate-50/50 text-slate-800 hover:border-slate-300 hover:bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-sm font-semibold text-slate-900">
                            {company.ticker}
                          </div>
                          <div className="truncate text-xs text-slate-600">{company.title}</div>
                        </div>
                        <span className="font-mono text-xs text-slate-400 shrink-0">
                          CIK {company.cik}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {selectedCompany && (
            <div className="rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {selectedCompany.ticker} · {selectedCompany.title}
                  </h2>
                  <p className="font-mono text-xs text-slate-500">
                    SEC CIK {selectedCompany.cik} · 來源 data.sec.gov/submissions
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {SEC_FORMS.map((form) => {
                    const active = selectedForms.includes(form);
                    return (
                      <button
                        key={form}
                        type="button"
                        onClick={() => toggleFormFilter(form)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {form}
                      </button>
                    );
                  })}
                </div>
              </div>

              {loadingFilings ? (
                <div className="space-y-3 p-6">
                  {[1, 2, 3, 4].map((row) => (
                    <div key={row} className="h-10 animate-pulse rounded-md bg-slate-100" />
                  ))}
                </div>
              ) : filings.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  此篩選條件下無申報檔案，請調整表單類型篩選器。
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="px-6 py-3">表單類型</th>
                        <th className="px-4 py-3">申報日期</th>
                        <th className="px-4 py-3">報告期間</th>
                        <th className="px-4 py-3">主要文件</th>
                        <th className="px-4 py-3 text-right">大小</th>
                        <th className="px-6 py-3 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filings.map((item) => {
                        const rowKey = `${item.accessionNumber}::${item.primaryDocument}`;
                        const isDownloading = downloadingKey === rowKey;
                        return (
                          <tr key={rowKey} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                              {item.form}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                              {item.filingDate}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                              {item.reportDate || '-'}
                            </td>
                            <td className="max-w-xs px-4 py-3">
                              <div className="truncate font-mono text-xs text-slate-800">
                                {item.primaryDocument}
                              </div>
                              <div className="truncate text-xs text-slate-500">
                                {item.primaryDocDescription}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 whitespace-nowrap">
                              {formatBytes(item.size)}
                            </td>
                            <td className="px-6 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={() => void handleDownloadFiling(item)}
                                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  item.alreadyArchived
                                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'bg-blue-700 text-white hover:bg-blue-800'
                                } disabled:opacity-50`}
                              >
                                <Download className="h-3.5 w-3.5" />
                                {isDownloading
                                  ? '抓取歸檔中...'
                                  : item.alreadyArchived
                                    ? '已歸檔 (重新驗證)'
                                    : '抓取並分類存檔'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {mode === 'url' && (
        <form onSubmit={handleFetchPublicUrl} className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
            <Globe className="mt-0.5 h-5 w-5 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                公開法說會簡報／財報直連 URL 抓取
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                支援公開 PDF 簡報、HTML 業績新聞稿、JSON/TXT 財報原件（僅允許公開 https/http 位址，系統自動擷取純文字建立離線全文檢索）。
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                公開檔案 URL（必填）
              </label>
              <input
                type="url"
                required
                value={publicUrl}
                onChange={(e) => setPublicUrl(e.target.value)}
                placeholder="https://investor.example.com/files/Q3-2025-Earnings-Presentation.pdf"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                股票代號 / Ticker（例如 2330.TW 或 TSMC）
              </label>
              <input
                type="text"
                value={urlTicker}
                onChange={(e) => setUrlTicker(e.target.value)}
                placeholder="自動判斷或手動指定"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">公司名稱</label>
              <input
                type="text"
                value={urlCompany}
                onChange={(e) => setUrlCompany(e.target.value)}
                placeholder="例如：台積電 / Apple Inc."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">文件分類（可選自動偵測）</label>
              <select
                value={urlDocType}
                onChange={(e) => setUrlDocType(e.target.value as DocType | '')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">自動分類偵測</option>
                <option value="EARNINGS_DECK">法說會簡報 (EARNINGS_DECK)</option>
                <option value="TRANSCRIPT">法說會逐字稿 (TRANSCRIPT)</option>
                <option value="10-K">10-K 年報</option>
                <option value="10-Q">10-Q 季報</option>
                <option value="8-K">8-K 重大訊息</option>
                <option value="20-F">20-F 外國企業年報</option>
                <option value="6-K">6-K 外國企業申報</option>
                <option value="OTHER">其他公開財報</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">市場分類（可選自動偵測）</label>
              <select
                value={urlMarket}
                onChange={(e) => setUrlMarket(e.target.value as MarketCategory | '')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">自動分類偵測</option>
                <option value="TW_IR">台股／中文法說 (TW_IR)</option>
                <option value="SEC_US">美股 SEC (SEC_US)</option>
                <option value="GLOBAL_IR">海外公開簡報 (GLOBAL_IR)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">財報期別（例如 Q3 2025）</label>
              <input
                type="text"
                value={urlFiscalPeriod}
                onChange={(e) => setUrlFiscalPeriod(e.target.value)}
                placeholder="自動解析或填寫 Q3 2025 / FY2025"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <button
              type="submit"
              disabled={fetchingUrl || !publicUrl.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {fetchingUrl ? '下載並解析分類中...' : '抓取並分類存檔'}
            </button>
          </div>
        </form>
      )}

      {mode === 'upload' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
            <FileUp className="mt-0.5 h-5 w-5 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                本地法說會簡報／公開財報檔案匯入
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                若部分台股公開資訊觀測站或機構 IR 簡報需手動下載，可於此直接匯入 PDF、HTML、TXT、JSON、CSV 檔，系統會自動分類並建立離線檢索索引。
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">股票代號 / Ticker</label>
              <input
                type="text"
                value={uploadTicker}
                onChange={(e) => setUploadTicker(e.target.value)}
                placeholder="例如：2330.TW"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">公司名稱</label>
              <input
                type="text"
                value={uploadCompany}
                onChange={(e) => setUploadCompany(e.target.value)}
                placeholder="例如：台積電"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">發布日期</label>
              <input
                type="date"
                value={uploadFilingDate}
                onChange={(e) => setUploadFilingDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">文件分類</label>
              <select
                value={uploadDocType}
                onChange={(e) => setUploadDocType(e.target.value as DocType | '')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">自動分類偵測</option>
                <option value="EARNINGS_DECK">法說會簡報 (EARNINGS_DECK)</option>
                <option value="TRANSCRIPT">法說會逐字稿 (TRANSCRIPT)</option>
                <option value="10-K">10-K 年報</option>
                <option value="10-Q">10-Q 季報</option>
                <option value="8-K">8-K 重大訊息</option>
                <option value="OTHER">其他公開財報</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">市場分類</label>
              <select
                value={uploadMarket}
                onChange={(e) => setUploadMarket(e.target.value as MarketCategory | '')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">自動分類偵測</option>
                <option value="TW_IR">台股／中文法說 (TW_IR)</option>
                <option value="SEC_US">美股 SEC (SEC_US)</option>
                <option value="GLOBAL_IR">海外公開簡報 (GLOBAL_IR)</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">財報期別</label>
              <input
                type="text"
                value={uploadFiscalPeriod}
                onChange={(e) => setUploadFiscalPeriod(e.target.value)}
                placeholder="例如：Q4 2025"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center transition-colors hover:border-blue-500 hover:bg-blue-50/40">
            <FileUp className="h-6 w-6 text-slate-400" />
            <span className="mt-2 text-sm font-medium text-slate-800">
              {uploadingFile ? '正在自動分類並建立離線檢索索引...' : '點擊選擇財報或法說簡報檔案（上限 20MB）'}
            </span>
            <span className="mt-1 font-mono text-xs text-slate-500">
              支援格式：.pdf · .html · .htm · .txt · .json · .csv · .md
            </span>
            <input
              type="file"
              disabled={uploadingFile}
              accept=".pdf,.html,.htm,.txt,.json,.csv,.md,.xml"
              onChange={handleFileSelect}
              className="sr-only"
            />
          </label>
        </div>
      )}
    </div>
  );
}
