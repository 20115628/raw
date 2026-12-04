import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArchiveExplorerPanel } from './components/ArchiveExplorerPanel';
import { FetchIngestPanel } from './components/FetchIngestPanel';
import { OfflineSearchPanel } from './components/OfflineSearchPanel';
import { ProtectedVaultPanel } from './components/ProtectedVaultPanel';
import {
  MARKET_LABELS,
  formatBytes,
  type ActiveTab,
  type SearchResultItem,
  type VaultStatusResponse,
} from './types';

const OFFLINE_CACHE_KEY = 'finvault_offline_snapshot_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('fetch');
  const [archiveItems, setArchiveItems] = useState<SearchResultItem[]>(() => {
    try {
      const cached = localStorage.getItem(OFFLINE_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as SearchResultItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore local cache read failure
    }
    return [];
  });
  const [loadingArchive, setLoadingArchive] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<VaultStatusResponse | null>(null);
  const [loadingVault, setLoadingVault] = useState(true);

  const refreshAll = useCallback(async () => {
    setLoadingArchive(true);
    setLoadingVault(true);
    try {
      const [archiveRes, vaultRes] = await Promise.all([
        fetch('/api/archive/search'),
        fetch('/api/vault/status'),
      ]);

      if (archiveRes.ok) {
        const archiveData = await archiveRes.json();
        const results = (archiveData.results || []) as SearchResultItem[];
        setArchiveItems(results);
        try {
          localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(results));
        } catch {
          // ignore quota exceeded
        }
      }

      if (vaultRes.ok) {
        const vData = (await vaultRes.json()) as VaultStatusResponse;
        setVaultStatus(vData);
      }
    } catch {
      // When offline, keep localStorage snapshot intact
    } finally {
      setLoadingArchive(false);
      setLoadingVault(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const stats = useMemo(() => {
    const totalBytes = archiveItems.reduce((sum, item) => sum + item.record.byteSize, 0);
    const byMarket: Record<'SEC_US' | 'TW_IR' | 'GLOBAL_IR', number> = {
      SEC_US: 0,
      TW_IR: 0,
      GLOBAL_IR: 0,
    };
    for (const item of archiveItems) {
      byMarket[item.record.market] = (byMarket[item.record.market] || 0) + 1;
    }
    return {
      totalCount: archiveItems.length,
      totalBytes,
      byMarket,
    };
  }, [archiveItems]);

  async function handleCommitSelected(
    recordIds: string[],
    confirmationPhrase: string,
    autoRelock: boolean
  ) {
    const res = await fetch('/api/vault/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recordIds, confirmationPhrase, autoRelock }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '寫入保險櫃失敗');
    await refreshAll();
  }

  async function handleDeleteWorking(recordId: string) {
    const res = await fetch(`/api/archive/records/${encodeURIComponent(recordId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || '刪除暫存記錄失敗');
    }
    await refreshAll();
  }

  async function handleLockAction(action: 'lock' | 'unlock', confirmationPhrase?: string) {
    const res = await fetch('/api/vault/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, confirmationPhrase }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '更新鎖定狀態失敗');
    setVaultStatus(data as VaultStatusResponse);
  }

  async function handleRemoveFromVault(recordId: string, confirmationPhrase: string) {
    const res = await fetch('/api/vault/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recordId, confirmationPhrase }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '移除保險櫃記錄失敗');
    await refreshAll();
  }

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'fetch', label: '抓取與匯入' },
    { id: 'archive', label: '分類存檔庫' },
    { id: 'search', label: '離線檢索' },
    { id: 'vault', label: 'GitHub 保險櫃' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('fetch');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            財報數據工廠
          </a>

          {/* Zone 2: 4 single-line text nav links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {navItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <a
              href="/api/vault/download"
              className="inline-block rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              下載保險櫃 JSON
            </a>
          </div>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <div className="mx-auto flex max-w-[1440px] flex-col gap-8 px-6 py-8 lg:flex-row">
        {/* Left Factory Sidebar */}
        <aside className="w-full shrink-0 space-y-6 lg:w-64">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">本地歸檔統計</div>
            <dl className="mt-3 space-y-3 text-sm">
              <div className="flex items-baseline justify-between">
                <dt className="text-slate-600">已分類財報</dt>
                <dd className="font-mono font-semibold text-slate-900">{stats.totalCount} 筆</dd>
              </div>
              <div className="flex items-baseline justify-between">
                <dt className="text-slate-600">磁碟占用</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {formatBytes(stats.totalBytes)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between border-t border-slate-100 pt-2.5">
                <dt className="text-slate-600">保險櫃收錄</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {vaultStatus ? `${vaultStatus.vaultDocument.recordCount} 筆` : '-'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">自動分類目錄樹</div>
            <ul className="mt-3 space-y-2 text-xs">
              {(['SEC_US', 'TW_IR', 'GLOBAL_IR'] as const).map((market) => (
                <li key={market} className="flex items-center justify-between text-slate-700">
                  <span>
                    <span className="font-mono font-medium text-slate-900">{market}/</span>
                    <span className="ml-1.5 text-slate-500">{MARKET_LABELS[market]}</span>
                  </span>
                  <span className="font-mono text-slate-600">{stats.byMarket[market]}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">保險櫃防改鎖定</div>
            <div className="mt-2 text-sm font-semibold">
              {vaultStatus?.lockState.locked ? (
                <span className="text-emerald-700">已上鎖 · 唯讀 0444</span>
              ) : (
                <span className="text-amber-700">已解鎖 · 允許寫入</span>
              )}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500">
              vault/financial_vault.json
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('vault')}
              className="mt-3 text-xs font-medium text-blue-700 hover:underline"
            >
              管理保險櫃權限與 GitHub 同步
            </button>
          </div>
        </aside>

        {/* Primary Viewport */}
        <main className="min-w-0 flex-1">
          {activeTab === 'fetch' && (
            <FetchIngestPanel
              onArchived={() => void refreshAll()}
              onNavigateArchive={() => setActiveTab('archive')}
            />
          )}

          {activeTab === 'archive' && (
            <ArchiveExplorerPanel
              items={archiveItems}
              loading={loadingArchive}
              onCommitSelected={handleCommitSelected}
              onDeleteWorking={handleDeleteWorking}
              onGoFetch={() => setActiveTab('fetch')}
            />
          )}

          {activeTab === 'search' && <OfflineSearchPanel cachedItems={archiveItems} />}

          {activeTab === 'vault' && (
            <ProtectedVaultPanel
              vaultStatus={vaultStatus}
              loading={loadingVault}
              onLockAction={handleLockAction}
              onRemoveRecord={handleRemoveFromVault}
            />
          )}
        </main>
      </div>
    </div>
  );
}
