import { useState } from 'react';
import { Check, Copy, Download, Lock, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import { formatBytes, type VaultStatusResponse } from '../types';

interface ProtectedVaultPanelProps {
  vaultStatus: VaultStatusResponse | null;
  loading: boolean;
  onLockAction: (action: 'lock' | 'unlock', confirmationPhrase?: string) => Promise<void>;
  onRemoveRecord: (recordId: string, confirmationPhrase: string) => Promise<void>;
}

export function ProtectedVaultPanel({
  vaultStatus,
  loading,
  onLockAction,
  onRemoveRecord,
}: ProtectedVaultPanelProps) {
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockInput, setUnlockInput] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);

  if (loading || !vaultStatus) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70" />
        <div className="h-64 animate-pulse rounded-xl bg-slate-200/70" />
      </div>
    );
  }

  const { lockState, currentFileSha256, integrityValid, filePermissionMode, vaultFilePath, vaultDocument } =
    vaultStatus;

  const githubUsageSnippet = `// 外部 App 直接從 GitHub 讀取不加密保險櫃（無須解密）
const res = await fetch("https://raw.githubusercontent.com/<USER>/<REPO>/main/vault/financial_vault.json");
const vault = await res.json();

// 離線或快速依股票代號與文件類型過濾檢索
const apple10K = vault.records.filter(
  (r) => r.ticker === "AAPL" && r.docType === "10-K"
);`;

  async function handleUnlockSubmit() {
    setModalError(null);
    setBusy(true);
    try {
      await onLockAction('unlock', unlockInput.trim());
      setUnlockInput('');
      setUnlockModalOpen(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : '解鎖失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleLockNow() {
    setBusy(true);
    try {
      await onLockAction('lock');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopySnippet() {
    await navigator.clipboard.writeText(githubUsageSnippet);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            GitHub 同步保險櫃（唯讀防改保護）
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            固定保留 <span className="font-mono text-xs">{vaultFilePath}</span> 作為純明文不加密標準索引，供同步 GitHub 與其他 App 直接下載檢索，預設鎖定為唯讀權限防止任何未授權異動。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/api/vault/download"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            下載 financial_vault.json
          </a>

          {lockState.locked ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setModalError(null);
                setUnlockInput('');
                setUnlockModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Unlock className="h-3.5 w-3.5" />
              手動解鎖保險櫃
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLockNow()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              立即上鎖並封存 (0444)
            </button>
          )}
        </div>
      </div>

      {/* Vault Integrity & Guardrail Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">保護鎖定狀態</div>
          <div
            className={`mt-1.5 flex items-center gap-1.5 text-sm font-semibold ${
              lockState.locked ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {lockState.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            {lockState.locked ? '已上鎖（唯讀保護）' : '已解鎖（允許人工異動）'}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">
            檔案權限模式：{filePermissionMode}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">SHA-256 完整性校驗</div>
          <div
            className={`mt-1.5 flex items-center gap-1.5 text-sm font-semibold ${
              integrityValid ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            {integrityValid ? '校驗一致（未遭擅自竄改）' : '警告：檔案與封存雜湊不符'}
          </div>
          <div className="mt-1 truncate font-mono text-xs text-slate-500" title={currentFileSha256}>
            {currentFileSha256.slice(0, 20)}...
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">保險櫃已收錄財報</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900">
            {vaultDocument.recordCount} 筆
          </div>
          <div className="mt-1 text-xs text-slate-500">純明文 JSON（無加密）</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">最近一次授權異動</div>
          <div className="mt-1.5 font-mono text-xs font-medium text-slate-900">
            {lockState.lastModifiedByUserAt.replace('T', ' ').slice(0, 19)} UTC
          </div>
          <div className="mt-1 truncate text-xs text-slate-500" title={lockState.lastActionNote}>
            {lockState.lastActionNote}
          </div>
        </div>
      </div>

      {/* AI Protection Policy & GitHub Integration Guide */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            防 AI 擅自修改機制說明
          </h2>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
            <li>
              1. <strong className="text-slate-900">檔案層唯讀鎖定</strong>：上鎖時自動對 <span className="font-mono">vault/financial_vault.json</span> 套用 <span className="font-mono">chmod 0444</span> 唯讀權限，並將密封雜湊寫入 <span className="font-mono">.vault_lock.json</span>。
            </li>
            <li>
              2. <strong className="text-slate-900">工作暫存區完全隔離</strong>：抓取 SEC 財報、法說簡報與自動分類皆寫入 <span className="font-mono">data/working_index.json</span>，絕不自動觸碰保險櫃檔案。
            </li>
            <li>
              3. <strong className="text-slate-900">雙重顯式授權指令</strong>：API 端拒絕所有無授權寫入，唯有使用者手動點擊確認並輸入 <span className="font-mono">COMMIT-TO-VAULT</span> 或 <span className="font-mono">UNLOCK-VAULT</span> 才放行。
            </li>
            <li>
              4. <strong className="text-slate-900">檔案標頭警示</strong>：檔案頂層嵌入 <span className="font-mono">_aiAssistantNotice</span> 明文告示，避免任何外部 AI 編輯器主動重排或覆寫。
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              GitHub 同步與其他 App 檢索呼叫範例
            </h2>
            <button
              type="button"
              onClick={() => void handleCopySnippet()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCode ? '已複製' : '複製程式碼'}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
            {githubUsageSnippet}
          </pre>
        </div>
      </div>

      {/* Vault Records Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              保險櫃封存清單（{vaultDocument.records.length} 筆）
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowRawJson((prev) => !prev)}
            className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
          >
            {showRawJson ? '切換為清單檢視' : '預覽原始 financial_vault.json'}
          </button>
        </div>

        {showRawJson ? (
          <pre className="max-h-[520px] overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100">
            {JSON.stringify(vaultDocument, null, 2)}
          </pre>
        ) : vaultDocument.records.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            保險櫃目前為空。請先至「分類存檔庫」勾選已抓取的財報，點擊「授權寫入保險櫃」即可同步封存至此檔案。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">代號 / 公司</th>
                  <th className="px-4 py-3">類型 / 期別</th>
                  <th className="px-4 py-3">發布日期</th>
                  <th className="px-4 py-3">GitHub 相對路徑</th>
                  <th className="px-4 py-3 text-right">大小</th>
                  <th className="px-5 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {vaultDocument.records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {rec.ticker}
                      </div>
                      <div className="max-w-[180px] truncate text-xs text-slate-500">
                        {rec.companyName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {rec.docType} · {rec.fiscalPeriod}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {rec.filingDate}
                    </td>
                    <td className="max-w-[260px] truncate px-4 py-3 font-mono text-xs text-slate-700">
                      archive/{rec.archiveRelativePath}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatBytes(rec.byteSize)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <a
                          href={`/api/archive/records/${encodeURIComponent(rec.id)}/download`}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          下載原檔
                        </a>
                        {!lockState.locked && (
                          <button
                            type="button"
                            onClick={() => void onRemoveRecord(rec.id, 'COMMIT-TO-VAULT')}
                            title="從解鎖的保險櫃移除"
                            className="rounded-md border border-red-200 p-1 text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Explicit Unlock Modal */}
      {unlockModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="解鎖保險櫃"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">解除保險櫃唯讀鎖定</h2>
            <p className="mt-2 text-sm text-slate-600">
              解鎖後將解除 <span className="font-mono text-xs">0444</span> 唯讀權限以供維護或移除記錄。請輸入解鎖指令以確認此為使用者明確操作：
            </p>
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              解鎖確認指令：<span className="font-mono font-semibold text-slate-900">UNLOCK-VAULT</span>
            </div>
            <input
              type="text"
              value={unlockInput}
              onChange={(e) => setUnlockInput(e.target.value)}
              placeholder="請輸入 UNLOCK-VAULT"
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            {modalError && (
              <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {modalError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnlockModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy || unlockInput.trim() !== 'UNLOCK-VAULT'}
                onClick={() => void handleUnlockSubmit()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? '解鎖中...' : '確認解鎖'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
