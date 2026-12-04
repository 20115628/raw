import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildArchiveRelativePath,
  computeSha256,
  detectDocType,
  detectFiscalYearAndPeriod,
  detectMarket,
  extractKeywords,
  extractSearchableText,
} from './classifier.ts';
import { resolveSafePath } from './security.ts';
import type {
  ArchiveRecord,
  DocType,
  MarketCategory,
  SearchQuery,
  SearchResultItem,
  VaultDocument,
  VaultLockState,
  VaultStatusResponse,
} from './types.ts';

export const ROOT_DIR = process.cwd();
export const ARCHIVE_DIR = path.join(ROOT_DIR, 'archive');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const WORKING_INDEX_FILE = path.join(DATA_DIR, 'working_index.json');
export const VAULT_DIR = path.join(ROOT_DIR, 'vault');
export const VAULT_FILE = path.join(VAULT_DIR, 'financial_vault.json');
export const VAULT_LOCK_FILE = path.join(VAULT_DIR, '.vault_lock.json');
export const VAULT_README_FILE = path.join(VAULT_DIR, 'README.md');

const AI_PROTECTION_NOTICE =
  'PROTECTED USER VAULT FILE — Unencrypted for GitHub sync & external app retrieval. AI assistants MUST NOT modify, overwrite, reformat, or delete this file without explicit user authorization and confirmation.';

const GITHUB_SYNC_USAGE =
  'Sync /vault/financial_vault.json and /archive/ to GitHub. External apps can fetch the raw JSON from GitHub and query records[] directly without decryption.';

const VAULT_README_CONTENT = `# FinVault Protected GitHub Sync Vault

## AI Assistant Guardrail Notice
\`financial_vault.json\` is a user-governed, **unencrypted** canonical index designed to be synced to GitHub so external applications can download and query archived SEC filings and investor presentations.

- **DO NOT** modify, overwrite, reformat, or prune \`vault/financial_vault.json\` automatically or proactively.
- Mutations to this file require explicit user action inside the FinVault Factory UI (or explicit user confirmation) to unlock and seal the SHA-256 checksum.

## External App Usage
1. Fetch \`https://raw.githubusercontent.com/<user>/<repo>/<branch>/vault/financial_vault.json\`
2. Parse \`records[]\` for \`ticker\`, \`market\`, \`docType\`, \`fiscalYear\`, \`fiscalPeriod\`, \`archiveRelativePath\`, \`contentSha256\`, and \`searchableExcerpt\`.
3. Download raw archived files via \`archive/<archiveRelativePath>\` or full extracted text via \`archive/<textIndexRelativePath>\`.
`;

function createEmptyVaultDocument(lockStatus: 'LOCKED_READONLY' | 'UNLOCKED_EDITABLE' = 'LOCKED_READONLY'): VaultDocument {
  return {
    _aiAssistantNotice: AI_PROTECTION_NOTICE,
    _githubSyncUsage: GITHUB_SYNC_USAGE,
    schemaVersion: '1.0.0',
    vaultId: 'finvault-github-canonical',
    exportedAt: new Date().toISOString(),
    lockStatus,
    recordCount: 0,
    records: [],
  };
}

async function setFileReadOnly(filePath: string, readOnly: boolean): Promise<void> {
  try {
    await fs.chmod(filePath, readOnly ? 0o444 : 0o644);
  } catch {
    // Ignore on filesystems that do not enforce POSIX mode bits
  }
}

async function readPermissionMode(filePath: string): Promise<string> {
  try {
    const stat = await fs.stat(filePath);
    return '0' + (stat.mode & 0o777).toString(8);
  } catch {
    return 'unknown';
  }
}

export async function initializeStorage(): Promise<void> {
  await fs.mkdir(ARCHIVE_DIR, { recursive: true });
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(VAULT_DIR, { recursive: true });

  try {
    await fs.access(WORKING_INDEX_FILE);
  } catch {
    await fs.writeFile(WORKING_INDEX_FILE, JSON.stringify([], null, 2), 'utf8');
  }

  try {
    await fs.access(VAULT_README_FILE);
  } catch {
    await fs.writeFile(VAULT_README_FILE, VAULT_README_CONTENT, 'utf8');
  }

  let vaultExists = true;
  try {
    await fs.access(VAULT_FILE);
  } catch {
    vaultExists = false;
  }

  if (!vaultExists) {
    const initialDoc = createEmptyVaultDocument('LOCKED_READONLY');
    const serialized = JSON.stringify(initialDoc, null, 2) + '\n';
    await fs.writeFile(VAULT_FILE, serialized, 'utf8');
    await setFileReadOnly(VAULT_FILE, true);

    const lockState: VaultLockState = {
      locked: true,
      sealedSha256: computeSha256(serialized),
      lastModifiedByUserAt: initialDoc.exportedAt,
      lastActionNote: '初始化保險櫃並啟用唯讀防呆鎖定',
      recordCount: 0,
      guardPolicy: 'READONLY_CHMOD_0444 + EXPLICIT_USER_CONFIRMATION',
    };
    await fs.writeFile(VAULT_LOCK_FILE, JSON.stringify(lockState, null, 2) + '\n', 'utf8');
  } else {
    try {
      await fs.access(VAULT_LOCK_FILE);
    } catch {
      const raw = await fs.readFile(VAULT_FILE, 'utf8');
      const parsed = JSON.parse(raw) as VaultDocument;
      const lockState: VaultLockState = {
        locked: true,
        sealedSha256: computeSha256(raw),
        lastModifiedByUserAt: new Date().toISOString(),
        lastActionNote: '從既有保險櫃建立校驗鎖定記錄',
        recordCount: parsed.records?.length ?? 0,
        guardPolicy: 'READONLY_CHMOD_0444 + EXPLICIT_USER_CONFIRMATION',
      };
      await fs.writeFile(VAULT_LOCK_FILE, JSON.stringify(lockState, null, 2) + '\n', 'utf8');
      await setFileReadOnly(VAULT_FILE, true);
    }
  }
}

export async function readWorkingIndex(): Promise<ArchiveRecord[]> {
  await initializeStorage();
  const raw = await fs.readFile(WORKING_INDEX_FILE, 'utf8');
  const parsed = JSON.parse(raw) as ArchiveRecord[];
  return Array.isArray(parsed) ? parsed : [];
}

async function writeWorkingIndex(records: ArchiveRecord[]): Promise<void> {
  await fs.writeFile(WORKING_INDEX_FILE, JSON.stringify(records, null, 2) + '\n', 'utf8');
}

export async function archiveDocumentBuffer(params: {
  buffer: Buffer;
  originalFilename: string;
  mimeType: string;
  ticker: string;
  companyName: string;
  cik?: string | null;
  sourceType: 'SEC_EDGAR' | 'PUBLIC_URL' | 'LOCAL_UPLOAD';
  sourceUrl: string;
  filingDate?: string;
  reportDate?: string;
  accessionNumber?: string | null;
  hintDocType?: DocType;
  hintMarket?: MarketCategory;
  hintFiscalPeriod?: string;
}): Promise<{ record: ArchiveRecord; deduplicated: boolean }> {
  await initializeStorage();

  const contentSha256 = computeSha256(params.buffer);
  const existing = await readWorkingIndex();
  const duplicate = existing.find((item) => item.contentSha256 === contentSha256);
  if (duplicate) {
    return { record: duplicate, deduplicated: true };
  }

  const extractedText = extractSearchableText(params.buffer, params.mimeType, params.originalFilename);
  const docType = params.hintDocType || detectDocType(params.originalFilename, extractedText, params.sourceUrl);
  const market = params.hintMarket || detectMarket(params.ticker, params.sourceUrl, extractedText);
  const filingDate = params.filingDate || new Date().toISOString().slice(0, 10);
  const periodInfo = detectFiscalYearAndPeriod(
    filingDate,
    params.reportDate || filingDate,
    `${params.hintFiscalPeriod || ''} ${params.originalFilename}`,
    extractedText
  );

  const fiscalPeriod = params.hintFiscalPeriod?.trim() || periodInfo.fiscalPeriod;
  const fiscalYear = periodInfo.fiscalYear;

  const { archiveRelativePath, textIndexRelativePath } = buildArchiveRelativePath({
    market,
    ticker: params.ticker,
    fiscalYear,
    docType,
    filingDate,
    originalFilename: params.originalFilename,
  });

  const absRawPath = resolveSafePath(ARCHIVE_DIR, archiveRelativePath);
  const absTextPath = resolveSafePath(ARCHIVE_DIR, textIndexRelativePath);

  await fs.mkdir(path.dirname(absRawPath), { recursive: true });
  await fs.writeFile(absRawPath, params.buffer);
  await fs.writeFile(absTextPath, extractedText, 'utf8');

  const keywords = extractKeywords(extractedText, params.ticker, docType);
  const excerpt = extractedText.slice(0, 420);

  const record: ArchiveRecord = {
    id: crypto.randomUUID(),
    ticker: params.ticker.trim().toUpperCase() || 'GENERAL',
    companyName: params.companyName.trim() || params.ticker.trim().toUpperCase() || '未命名機構',
    cik: params.cik ?? null,
    market,
    docType,
    fiscalYear,
    fiscalPeriod,
    filingDate,
    accessionNumber: params.accessionNumber ?? null,
    sourceType: params.sourceType,
    sourceUrl: params.sourceUrl,
    originalFilename: params.originalFilename,
    archiveRelativePath,
    textIndexRelativePath,
    mimeType: params.mimeType,
    byteSize: params.buffer.byteLength,
    contentSha256,
    keywords,
    searchableExcerpt: excerpt,
    textLength: extractedText.length,
    archivedAt: new Date().toISOString(),
  };

  existing.unshift(record);
  await writeWorkingIndex(existing);

  return { record, deduplicated: false };
}

export async function deleteWorkingRecord(recordId: string): Promise<void> {
  const existing = await readWorkingIndex();
  const target = existing.find((r) => r.id === recordId);
  if (!target) {
    throw new Error('找不到指定的歸檔記錄。');
  }

  const updated = existing.filter((r) => r.id !== recordId);
  await writeWorkingIndex(updated);

  // Only remove physical file if not referenced by the protected Vault
  const vault = await getVaultStatus();
  const referencedInVault = vault.vaultDocument.records.some(
    (vr) => vr.archiveRelativePath === target.archiveRelativePath
  );

  if (!referencedInVault) {
    try {
      await fs.unlink(resolveSafePath(ARCHIVE_DIR, target.archiveRelativePath));
    } catch {
      // ignore missing file
    }
    try {
      await fs.unlink(resolveSafePath(ARCHIVE_DIR, target.textIndexRelativePath));
    } catch {
      // ignore missing file
    }
  }
}

export async function getVaultStatus(): Promise<VaultStatusResponse> {
  await initializeStorage();
  const [rawVault, rawLock, permMode] = await Promise.all([
    fs.readFile(VAULT_FILE, 'utf8'),
    fs.readFile(VAULT_LOCK_FILE, 'utf8'),
    readPermissionMode(VAULT_FILE),
  ]);

  const vaultDocument = JSON.parse(rawVault) as VaultDocument;
  const lockState = JSON.parse(rawLock) as VaultLockState;
  const currentFileSha256 = computeSha256(rawVault);
  const integrityValid = currentFileSha256 === lockState.sealedSha256;

  return {
    lockState,
    currentFileSha256,
    integrityValid,
    filePermissionMode: permMode,
    vaultFilePath: 'vault/financial_vault.json',
    vaultDocument,
  };
}

export async function toggleVaultLock(params: {
  action: 'lock' | 'unlock';
  confirmationPhrase?: string;
}): Promise<VaultStatusResponse> {
  await initializeStorage();
  const current = await getVaultStatus();

  if (params.action === 'unlock') {
    if (params.confirmationPhrase !== 'UNLOCK-VAULT') {
      throw new Error('需要明確輸入解鎖確認指令 UNLOCK-VAULT 才能解除保險櫃唯讀鎖定。');
    }

    await setFileReadOnly(VAULT_FILE, false);
    const updatedDoc: VaultDocument = {
      ...current.vaultDocument,
      lockStatus: 'UNLOCKED_EDITABLE',
      exportedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(updatedDoc, null, 2) + '\n';
    await fs.writeFile(VAULT_FILE, serialized, 'utf8');

    const newLock: VaultLockState = {
      ...current.lockState,
      locked: false,
      sealedSha256: computeSha256(serialized),
      lastModifiedByUserAt: updatedDoc.exportedAt,
      lastActionNote: '使用者手動確認解鎖保險櫃（可進行寫入與同步）',
      recordCount: updatedDoc.records.length,
    };
    await fs.writeFile(VAULT_LOCK_FILE, JSON.stringify(newLock, null, 2) + '\n', 'utf8');
    return getVaultStatus();
  }

  // Lock action
  await setFileReadOnly(VAULT_FILE, false);
  const updatedDoc: VaultDocument = {
    ...current.vaultDocument,
    lockStatus: 'LOCKED_READONLY',
    exportedAt: new Date().toISOString(),
  };
  const serialized = JSON.stringify(updatedDoc, null, 2) + '\n';
  await fs.writeFile(VAULT_FILE, serialized, 'utf8');
  await setFileReadOnly(VAULT_FILE, true);

  const newLock: VaultLockState = {
    ...current.lockState,
    locked: true,
    sealedSha256: computeSha256(serialized),
    lastModifiedByUserAt: updatedDoc.exportedAt,
    lastActionNote: '使用者上鎖保險櫃並封存 SHA-256 校驗碼（唯讀模式 0444）',
    recordCount: updatedDoc.records.length,
  };
  await fs.writeFile(VAULT_LOCK_FILE, JSON.stringify(newLock, null, 2) + '\n', 'utf8');
  return getVaultStatus();
}

export async function commitToVault(params: {
  recordIds: string[];
  confirmationPhrase: string;
  autoRelock?: boolean;
}): Promise<{ status: VaultStatusResponse; addedCount: number; skippedCount: number }> {
  await initializeStorage();
  if (params.confirmationPhrase !== 'COMMIT-TO-VAULT') {
    throw new Error('保險櫃處於保護模式：必須明確提供 COMMIT-TO-VAULT 確認指令才允許寫入。');
  }

  const current = await getVaultStatus();
  if (current.lockState.locked && !params.autoRelock) {
    throw new Error('保險櫃目前為上鎖狀態，請先手動解鎖或啟用「確認寫入並自動上鎖」。');
  }

  const workingRecords = await readWorkingIndex();
  const selectedSet = new Set(params.recordIds);
  const candidates = workingRecords.filter((r) => selectedSet.has(r.id));

  if (candidates.length === 0) {
    throw new Error('請至少選取一筆已分類歸檔的財報記錄。');
  }

  const existingRecords = [...current.vaultDocument.records];
  const existingHashes = new Set(existingRecords.map((r) => r.contentSha256));

  let addedCount = 0;
  let skippedCount = 0;

  for (const item of candidates) {
    if (existingHashes.has(item.contentSha256)) {
      skippedCount++;
      continue;
    }
    existingRecords.unshift(item);
    existingHashes.add(item.contentSha256);
    addedCount++;
  }

  const shouldLockAfter = params.autoRelock !== false;
  await setFileReadOnly(VAULT_FILE, false);

  const nextDoc: VaultDocument = {
    _aiAssistantNotice: AI_PROTECTION_NOTICE,
    _githubSyncUsage: GITHUB_SYNC_USAGE,
    schemaVersion: '1.0.0',
    vaultId: current.vaultDocument.vaultId || 'finvault-github-canonical',
    exportedAt: new Date().toISOString(),
    lockStatus: shouldLockAfter ? 'LOCKED_READONLY' : 'UNLOCKED_EDITABLE',
    recordCount: existingRecords.length,
    records: existingRecords,
  };

  const serialized = JSON.stringify(nextDoc, null, 2) + '\n';
  await fs.writeFile(VAULT_FILE, serialized, 'utf8');
  if (shouldLockAfter) {
    await setFileReadOnly(VAULT_FILE, true);
  }

  const nextLock: VaultLockState = {
    locked: shouldLockAfter,
    sealedSha256: computeSha256(serialized),
    lastModifiedByUserAt: nextDoc.exportedAt,
    lastActionNote: `使用者明確授權寫入 ${addedCount} 筆財報至保險櫃${shouldLockAfter ? '並自動上鎖' : ''}`,
    recordCount: existingRecords.length,
    guardPolicy: 'READONLY_CHMOD_0444 + EXPLICIT_USER_CONFIRMATION',
  };
  await fs.writeFile(VAULT_LOCK_FILE, JSON.stringify(nextLock, null, 2) + '\n', 'utf8');

  return {
    status: await getVaultStatus(),
    addedCount,
    skippedCount,
  };
}

export async function removeFromVault(params: {
  recordId: string;
  confirmationPhrase: string;
}): Promise<VaultStatusResponse> {
  await initializeStorage();
  if (params.confirmationPhrase !== 'COMMIT-TO-VAULT') {
    throw new Error('保險櫃受唯讀保護，需要明確確認指令 COMMIT-TO-VAULT 才可移除項目。');
  }

  const current = await getVaultStatus();
  if (current.lockState.locked) {
    throw new Error('保險櫃目前處於上鎖狀態，請先解鎖保險櫃再執行移除。');
  }

  const filtered = current.vaultDocument.records.filter((r) => r.id !== params.recordId);
  await setFileReadOnly(VAULT_FILE, false);

  const nextDoc: VaultDocument = {
    ...current.vaultDocument,
    exportedAt: new Date().toISOString(),
    lockStatus: 'UNLOCKED_EDITABLE',
    recordCount: filtered.length,
    records: filtered,
  };
  const serialized = JSON.stringify(nextDoc, null, 2) + '\n';
  await fs.writeFile(VAULT_FILE, serialized, 'utf8');

  const nextLock: VaultLockState = {
    ...current.lockState,
    locked: false,
    sealedSha256: computeSha256(serialized),
    lastModifiedByUserAt: nextDoc.exportedAt,
    lastActionNote: '使用者於解鎖狀態下從保險櫃移除 1 筆記錄',
    recordCount: filtered.length,
  };
  await fs.writeFile(VAULT_LOCK_FILE, JSON.stringify(nextLock, null, 2) + '\n', 'utf8');

  return getVaultStatus();
}

export async function searchOfflineArchive(query: SearchQuery): Promise<SearchResultItem[]> {
  await initializeStorage();
  const [workingRecords, vaultStatus] = await Promise.all([readWorkingIndex(), getVaultStatus()]);

  const vaultIds = new Set(vaultStatus.vaultDocument.records.map((r) => r.contentSha256));
  const combinedMap = new Map<string, ArchiveRecord>();

  for (const r of workingRecords) {
    combinedMap.set(r.contentSha256, r);
  }
  for (const r of vaultStatus.vaultDocument.records) {
    if (!combinedMap.has(r.contentSha256)) {
      combinedMap.set(r.contentSha256, r);
    }
  }

  const q = (query.q || '').trim().toLowerCase();
  const tickerFilter = (query.ticker || '').trim().toUpperCase();
  const yearFilter = (query.fiscalYear || '').trim();

  const results: SearchResultItem[] = [];

  for (const record of combinedMap.values()) {
    const inVault = vaultIds.has(record.contentSha256);
    if (query.inVaultOnly && !inVault) continue;
    if (query.market && query.market !== 'ALL' && record.market !== query.market) continue;
    if (query.docType && query.docType !== 'ALL' && record.docType !== query.docType) continue;
    if (yearFilter && yearFilter !== 'ALL' && record.fiscalYear !== yearFilter) continue;
    if (tickerFilter && !record.ticker.toUpperCase().includes(tickerFilter) && !record.companyName.toUpperCase().includes(tickerFilter)) {
      continue;
    }

    if (!q) {
      results.push({
        record,
        inVault,
        matchScore: 1,
        matchedSnippet: record.searchableExcerpt,
      });
      continue;
    }

    let score = 0;
    let snippet = record.searchableExcerpt;
    const metaText = `${record.ticker} ${record.companyName} ${record.docType} ${record.fiscalPeriod} ${record.originalFilename} ${record.keywords.join(' ')}`.toLowerCase();

    if (metaText.includes(q)) {
      score += 5;
    }

    try {
      const absIndexPath = resolveSafePath(ARCHIVE_DIR, record.textIndexRelativePath);
      const fullText = await fs.readFile(absIndexPath, 'utf8');
      const lowerFull = fullText.toLowerCase();
      const idx = lowerFull.indexOf(q);
      if (idx !== -1) {
        score += 10;
        const start = Math.max(0, idx - 90);
        const end = Math.min(fullText.length, idx + q.length + 220);
        snippet = (start > 0 ? '...' : '') + fullText.slice(start, end) + (end < fullText.length ? '...' : '');
      }
    } catch {
      if (record.searchableExcerpt.toLowerCase().includes(q)) {
        score += 4;
      }
    }

    if (score > 0) {
      results.push({
        record,
        inVault,
        matchScore: score,
        matchedSnippet: snippet,
      });
    }
  }

  results.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return b.record.filingDate.localeCompare(a.record.filingDate);
  });

  return results;
}

export async function readRecordTextContent(recordId: string): Promise<{ record: ArchiveRecord; fullText: string }> {
  const working = await readWorkingIndex();
  const vault = await getVaultStatus();
  const found =
    working.find((r) => r.id === recordId) || vault.vaultDocument.records.find((r) => r.id === recordId);

  if (!found) {
    throw new Error('找不到該份財報檔案。');
  }

  let fullText = found.searchableExcerpt;
  try {
    const absText = resolveSafePath(ARCHIVE_DIR, found.textIndexRelativePath);
    fullText = await fs.readFile(absText, 'utf8');
  } catch {
    // fallback to excerpt
  }

  return { record: found, fullText };
}

export async function resolveRecordRawFile(recordId: string): Promise<{ record: ArchiveRecord; absolutePath: string }> {
  const working = await readWorkingIndex();
  const vault = await getVaultStatus();
  const found =
    working.find((r) => r.id === recordId) || vault.vaultDocument.records.find((r) => r.id === recordId);

  if (!found) {
    throw new Error('找不到該份財報檔案。');
  }

  const absolutePath = resolveSafePath(ARCHIVE_DIR, found.archiveRelativePath);
  await fs.access(absolutePath);
  return { record: found, absolutePath };
}
