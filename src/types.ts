export type MarketCategory = 'SEC_US' | 'TW_IR' | 'GLOBAL_IR';

export type DocType =
  | '10-K'
  | '10-Q'
  | '8-K'
  | '20-F'
  | '6-K'
  | 'EARNINGS_DECK'
  | 'TRANSCRIPT'
  | 'OTHER';

export interface ArchiveRecord {
  id: string;
  ticker: string;
  companyName: string;
  cik: string | null;
  market: MarketCategory;
  docType: DocType;
  fiscalYear: string;
  fiscalPeriod: string;
  filingDate: string;
  accessionNumber: string | null;
  sourceType: 'SEC_EDGAR' | 'PUBLIC_URL' | 'LOCAL_UPLOAD';
  sourceUrl: string;
  originalFilename: string;
  archiveRelativePath: string;
  textIndexRelativePath: string;
  mimeType: string;
  byteSize: number;
  contentSha256: string;
  keywords: string[];
  searchableExcerpt: string;
  textLength: number;
  archivedAt: string;
}

export interface VaultLockState {
  locked: boolean;
  sealedSha256: string;
  lastModifiedByUserAt: string;
  lastActionNote: string;
  recordCount: number;
  guardPolicy: string;
}

export interface VaultDocument {
  _aiAssistantNotice: string;
  _githubSyncUsage: string;
  schemaVersion: string;
  vaultId: string;
  exportedAt: string;
  lockStatus: 'LOCKED_READONLY' | 'UNLOCKED_EDITABLE';
  recordCount: number;
  records: ArchiveRecord[];
}

export interface VaultStatusResponse {
  lockState: VaultLockState;
  currentFileSha256: string;
  integrityValid: boolean;
  filePermissionMode: string;
  vaultFilePath: string;
  vaultDocument: VaultDocument;
}

export interface SecCompanyMatch {
  cik: string;
  ticker: string;
  title: string;
}

export interface SecFilingItem {
  accessionNumber: string;
  form: string;
  filingDate: string;
  reportDate: string;
  primaryDocument: string;
  primaryDocDescription: string;
  size: number;
  edgarUrl: string;
  alreadyArchived: boolean;
}

export interface SearchResultItem {
  record: ArchiveRecord;
  inVault: boolean;
  matchScore: number;
  matchedSnippet: string;
}

export type ActiveTab = 'fetch' | 'archive' | 'search' | 'vault';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  '10-K': '10-K 年報',
  '10-Q': '10-Q 季報',
  '8-K': '8-K 重大訊息',
  '20-F': '20-F 外國企業年報',
  '6-K': '6-K 外國企業申報',
  EARNINGS_DECK: '法說會簡報',
  TRANSCRIPT: '法說會逐字稿',
  OTHER: '其他公開財報',
};

export const MARKET_LABELS: Record<MarketCategory, string> = {
  SEC_US: '美股 SEC EDGAR',
  TW_IR: '台股／中文法說',
  GLOBAL_IR: '海外公開簡報',
};
