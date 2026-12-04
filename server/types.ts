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

export interface SearchQuery {
  q?: string;
  market?: MarketCategory | 'ALL';
  docType?: DocType | 'ALL';
  fiscalYear?: string;
  ticker?: string;
  inVaultOnly?: boolean;
}

export interface SearchResultItem {
  record: ArchiveRecord;
  inVault: boolean;
  matchScore: number;
  matchedSnippet: string;
}
