import fs from 'node:fs/promises';
import path from 'node:path';
import type { SecCompanyMatch, SecFilingItem } from './types.ts';

const SEC_USER_AGENT = 'FinVaultFactory/1.0 (archive-operator@finvault-factory.local)';
const CACHE_FILE = path.join(process.cwd(), 'data', 'sec_tickers_cache.json');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface RawSecTickerEntry {
  cik_str: number;
  ticker: string;
  title: string;
}

let memoryTickers: SecCompanyMatch[] | null = null;

async function loadTickerDirectory(): Promise<SecCompanyMatch[]> {
  if (memoryTickers && memoryTickers.length > 0) {
    return memoryTickers;
  }

  try {
    const stat = await fs.stat(CACHE_FILE);
    if (Date.now() - stat.mtimeMs < CACHE_TTL_MS) {
      const raw = await fs.readFile(CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as SecCompanyMatch[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        memoryTickers = parsed;
        return parsed;
      }
    }
  } catch {
    // Cache miss or stale
  }

  try {
    const response = await fetch('https://www.sec.gov/files/company_tickers.json', {
      headers: {
        'User-Agent': SEC_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      throw new Error(`SEC company_tickers returned HTTP ${response.status}`);
    }

    const data = (await response.json()) as Record<string, RawSecTickerEntry>;
    const list: SecCompanyMatch[] = Object.values(data).map((item) => ({
      cik: String(item.cik_str).padStart(10, '0'),
      ticker: String(item.ticker).toUpperCase(),
      title: String(item.title),
    }));

    await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await fs.writeFile(CACHE_FILE, JSON.stringify(list), 'utf8');
    memoryTickers = list;
    return list;
  } catch (err) {
    // Fallback to stale cache if offline
    try {
      const raw = await fs.readFile(CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as SecCompanyMatch[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        memoryTickers = parsed;
        return parsed;
      }
    } catch {
      // No cache available
    }
    throw err instanceof Error ? err : new Error('無法連線至 SEC EDGAR 公司索引');
  }
}

export async function searchSecCompanies(query: string): Promise<SecCompanyMatch[]> {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const all = await loadTickerDirectory();

  const exactTicker = all.filter((c) => c.ticker === q);
  const prefixTicker = all.filter((c) => c.ticker !== q && c.ticker.startsWith(q));
  const titleMatch = all.filter(
    (c) => !c.ticker.startsWith(q) && (c.title.toUpperCase().includes(q) || c.cik.includes(q))
  );

  return [...exactTicker, ...prefixTicker, ...titleMatch].slice(0, 15);
}

interface SecSubmissionsPayload {
  cik: string;
  name: string;
  tickers?: string[];
  filings?: {
    recent?: {
      accessionNumber: string[];
      filingDate: string[];
      reportDate: string[];
      form: string[];
      size: number[];
      primaryDocument: string[];
      primaryDocDescription: string[];
    };
  };
}

export async function fetchSecFilings(params: {
  cik: string;
  forms?: string[];
  limit?: number;
  archivedKeys?: Set<string>;
}): Promise<{ companyName: string; ticker: string; cik: string; filings: SecFilingItem[] }> {
  const cik10 = params.cik.replace(/\D/g, '').padStart(10, '0');
  const cikNum = String(Number.parseInt(cik10, 10));
  const url = `https://data.sec.gov/submissions/CIK${cik10}.json`;

  const response = await fetch(url, {
    headers: {
      'User-Agent': SEC_USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`無法取得 SEC Submissions (HTTP ${response.status})`);
  }

  const payload = (await response.json()) as SecSubmissionsPayload;
  const recent = payload.filings?.recent;
  const targetForms = new Set((params.forms && params.forms.length > 0 ? params.forms : ['10-K', '10-Q', '8-K', '20-F', '6-K']).map((f) => f.toUpperCase()));
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 80);

  const items: SecFilingItem[] = [];
  if (recent && Array.isArray(recent.accessionNumber)) {
    for (let i = 0; i < recent.accessionNumber.length; i++) {
      const form = (recent.form[i] || '').toUpperCase();
      if (!targetForms.has(form)) continue;

      const accessionNumber = recent.accessionNumber[i];
      const primaryDocument = recent.primaryDocument[i] || 'index.html';
      const accNoDashes = accessionNumber.replace(/-/g, '');
      const edgarUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDashes}/${primaryDocument}`;

      items.push({
        accessionNumber,
        form,
        filingDate: recent.filingDate[i] || '',
        reportDate: recent.reportDate[i] || recent.filingDate[i] || '',
        primaryDocument,
        primaryDocDescription: recent.primaryDocDescription[i] || form,
        size: Number(recent.size[i] || 0),
        edgarUrl,
        alreadyArchived: params.archivedKeys ? params.archivedKeys.has(`${accessionNumber}::${primaryDocument}`) : false,
      });

      if (items.length >= limit) break;
    }
  }

  return {
    companyName: payload.name || `CIK ${cik10}`,
    ticker: (payload.tickers && payload.tickers[0]) || cik10,
    cik: cik10,
    filings: items,
  };
}

export async function downloadSecDocument(edgarUrl: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const parsed = new URL(edgarUrl);
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'www.sec.gov') {
    throw new Error('僅允許從 www.sec.gov 下載官方財報檔案。');
  }

  const response = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': SEC_USER_AGENT,
      Accept: '*/*',
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`SEC 檔案下載失敗 (HTTP ${response.status})`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader && Number.parseInt(contentLengthHeader, 10) > 20 * 1024 * 1024) {
    throw new Error('檔案超過 20MB 單檔上限，已取消下載。');
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.byteLength > 20 * 1024 * 1024) {
    throw new Error('檔案超過 20MB 單檔上限，已取消歸檔。');
  }

  const mimeType = response.headers.get('content-type') || 'text/html; charset=utf-8';
  return { buffer, mimeType };
}
