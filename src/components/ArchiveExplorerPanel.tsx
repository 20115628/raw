import { useMemo, useState } from 'react';
import { Download, Eye, FolderOpen, Lock, Trash2 } from 'lucide-react';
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

interface ArchiveExplorerPanelProps {
  items: SearchResultItem[];
  loading: boolean;
  onCommitSelected: (recordIds: string[], confirmationPhrase: string, autoRelock: boolean) => Promise<void>;
  onDeleteWorking: (recordId: string) => Promise<void>;
  onGoFetch: () => void;
}

export function ArchiveExplorerPanel({
  items,
  loading,
  onCommitSelected,
  onDeleteWorking,
  onGoFetch,
}: ArchiveExplorerPanelProps) {
  const [marketFilter, setMarketFilter] = useState<MarketCategory | 'ALL'>('ALL');
  const [docTypeFilter, setDocTypeFilter] = useState<DocType | 'ALL'>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeRecord, setActiveRecord] = useState<ArchiveRecord | null>(null);

  // Explicit commit modal state
  const [commitModalOpen, setCommitModalOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [autoRelock, setAutoRelock] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const years = useMemo(() => {
    const set = new Set(items.map((i) => i.record.fiscalYear));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter(({ record }) => {
      if (marketFilter !== 'ALL' && record.market !== marketFilter) return false;
      if (docTypeFilter !== 'ALL' && record.docType !== docTypeFilter) return false;
      if (yearFilter !== 'ALL' && record.fiscalYear !== yearFilter) return false;
      return true;
    });
  }, [items, marketFilter, docTypeFilter, yearFilter]);

  function toggleSelection(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAllFiltered() {
    const filteredIds = filteredItems.map((i) => i.record.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredIds])));
    }
  }

  async function handleConfirmCommit() {
    setModalError(null);
    setCommitting(true);
    try {
      await onCommitSelected(selectedIds, confirmInput.trim(), autoRelock);
      setStatusMessage(`已明確授權寫入 ${selectedIds.length} 筆財報至 GitHub 保險櫃。`);
      setSelectedIds([]);
      setConfirmInput('');
      setCommitModalOpen(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : '寫入保險櫃失敗');
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            自動分類存檔庫
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            依 <span className="font-mono text-xs">市場 / 代號 / 年份 / 文件類型</span> 自動分層歸檔於本地磁碟。勾選已驗證文件並手動授權後，才會寫入 GitHub 保險櫃。
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setConfirmInput('');
                setCommitModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Lock className="h-4 w-4" />
              授權寫入保險櫃 ({selectedIds.length})
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {statusMessage}
        </div>
      )}

      {/* Faceted Taxonomy Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(['ALL', 'SEC_US', 'TW_IR', 'GLOBAL_IR'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMarketFilter(m)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                marketFilter === m
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m === 'ALL' ? '全部市場' : MARKET_LABELS[m]}
            </button>
          ))}
        </div>

        <select
          aria-label="依文件類型篩選"
          value={docTypeFilter}
          onChange={(e) => setDocTypeFilter(e.target.value as DocType | 'ALL')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="ALL">全部文件類型</option>
          {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="依年份篩選"
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="ALL">全部年度</option>
          {years.map((y) => (
            <option key={y} value={y}>
              FY {y}
            </option>
          ))}
        </select>

        <div className="ml-auto font-mono text-xs text-slate-500">
          顯示 {filteredItems.length} / {items.length} 筆存檔
        </div>
      </div>

      {/* Data Grid */}
      {loading ? (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-6">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-10 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <FolderOpen className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">尚無符合條件的分類存檔</h2>
          <p className="mt-1 text-sm text-slate-500">
            請先從 SEC EDGAR、公開法說會連結或本地匯入檔案抓取財報，系統將自動分類並建立離線檢索索引。
          </p>
          <button
            type="button"
            onClick={onGoFetch}
            className="mt-5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            前往抓取財報
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="全選目前篩選結果"
                      checked={
                        filteredItems.length > 0 &&
                        filteredItems.every((i) => selectedIds.includes(i.record.id))
                      }
                      onChange={toggleSelectAllFiltered}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                  </th>
                  <th className="px-4 py-3">代號 / 機構</th>
                  <th className="px-4 py-3">分類 / 期別</th>
                  <th className="px-4 py-3">發布日期</th>
                  <th className="px-4 py-3">分類存檔路徑</th>
                  <th className="px-4 py-3 text-right">檔案大小</th>
                  <th className="px-4 py-3">保險櫃狀態</th>
                  <th className="px-4 py-3 text-right">檢視與操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredItems.map(({ record, inVault }) => {
                  const checked = selectedIds.includes(record.id);
                  return (
                    <tr key={record.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`選取 ${record.ticker} ${record.originalFilename}`}
                          checked={checked}
                          onChange={() => toggleSelection(record.id)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {record.ticker}
                        </div>
                        <div className="max-w-[180px] truncate text-xs text-slate-500">
                          {record.companyName}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {record.docType} · {record.fiscalPeriod}
                        </div>
                        <div className="text-xs text-slate-500">{MARKET_LABELS[record.market]}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {record.filingDate}
                      </td>
                      <td className="max-w-[260px] px-4 py-3">
                        <div className="truncate font-mono text-xs text-slate-700" title={record.archiveRelativePath}>
                          archive/{record.archiveRelativePath}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          SHA {record.contentSha256.slice(0, 12)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatBytes(record.byteSize)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            inVault ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {inVault ? '已入保險櫃' : '僅暫存歸檔'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveRecord(record)}
                            title="離線檢視全文"
                            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <a
                            href={`/api/archive/records/${encodeURIComponent(record.id)}/download`}
                            title="下載原始檔案"
                            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => void onDeleteWorking(record.id)}
                            title="移除暫存索引（不影響保險櫃）"
                            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Explicit Commit Confirmation Modal */}
      {commitModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="確認寫入保險櫃"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              明確授權寫入 GitHub 保險櫃
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              為防止任何自動化工具或 AI 助手未經允許修改 <span className="font-mono text-xs">vault/financial_vault.json</span>，請輸入授權確認指令以寫入選取的 <span className="font-mono font-semibold">{selectedIds.length}</span> 筆財報。
            </p>

            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              確認指令：<span className="font-mono font-semibold text-slate-900">COMMIT-TO-VAULT</span>
            </div>

            <input
              type="text"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder="請輸入 COMMIT-TO-VAULT"
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />

            <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={autoRelock}
                onChange={(e) => setAutoRelock(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              寫入完成後立即自動上鎖（恢復唯讀權限 0444 並封存 SHA-256）
            </label>

            {modalError && (
              <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {modalError}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCommitModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={committing || confirmInput.trim() !== 'COMMIT-TO-VAULT'}
                onClick={() => void handleConfirmCommit()}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {committing ? '寫入並計算校驗碼中...' : '確認寫入保險櫃'}
              </button>
            </div>
          </div>
        </div>
      )}

      <TextReaderDrawer record={activeRecord} onClose={() => setActiveRecord(null)} />
    </div>
  );
}
