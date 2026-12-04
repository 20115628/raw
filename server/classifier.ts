import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { sanitizeFilename, sanitizeSegment } from './security.ts';
import type { DocType, MarketCategory } from './types.ts';

const HTML_ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&mdash;': '—',
  '&ndash;': '–',
  '&rsquo;': "'",
  '&lsquo;': "'",
  '&rdquo;': '"',
  '&ldquo;': '"',
};

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&[a-zA-Z0-9#]+;/g, (entity) => {
      if (HTML_ENTITY_MAP[entity]) return HTML_ENTITY_MAP[entity];
      const numMatch = /^&#(\d+);$/.exec(entity);
      if (numMatch) {
        const code = Number.parseInt(numMatch[1], 10);
        return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
      }
      const hexMatch = /^&#x([0-9a-fA-F]+);$/.exec(entity);
      if (hexMatch) {
        const code = Number.parseInt(hexMatch[1], 16);
        return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
      }
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTextFromPdfBuffer(buffer: Buffer): string {
  const chunks: string[] = [];
  const latin = buffer.toString('latin1');

  // Extract metadata fields if present
  const titleMatch = /\/Title\s*\(([^()]{1,200})\)/.exec(latin);
  if (titleMatch) {
    chunks.push(titleMatch[1]);
  }

  // Decompress FlateDecode streams safely to find readable text blocks
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let inspectedStreams = 0;

  while ((match = streamRegex.exec(latin)) !== null && inspectedStreams < 60) {
    inspectedStreams++;
    const rawStream = Buffer.from(match[1], 'latin1');
    let textStream = '';
    try {
      textStream = zlib.inflateSync(rawStream).toString('latin1');
    } catch {
      textStream = match[1];
    }

    // Collect parenthesized PDF text literals (Tj / TJ)
    const literalRegex = /\(([^()\\]{2,240})\)/g;
    let lit: RegExpExecArray | null;
    while ((lit = literalRegex.exec(textStream)) !== null) {
      const cleaned = lit[1].replace(/[^\x20-\x7E\u4E00-\u9FFF]+/g, ' ').trim();
      if (cleaned.length >= 2 && /[a-zA-Z0-9\u4E00-\u9FFF]/.test(cleaned)) {
        chunks.push(cleaned);
      }
      if (chunks.join(' ').length > 60000) break;
    }
    if (chunks.join(' ').length > 60000) break;
  }

  const combined = chunks.join(' ').replace(/\s+/g, ' ').trim();
  return combined || 'PDF 原始檔案已完整歸檔（二進位簡報／財報文件）。';
}

export function extractSearchableText(buffer: Buffer, mimeType: string, filename: string): string {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = filename.toLowerCase();

  if (lowerMime.includes('pdf') || lowerName.endsWith('.pdf')) {
    return extractTextFromPdfBuffer(buffer);
  }

  const rawText = buffer.toString('utf8');

  if (
    lowerMime.includes('html') ||
    lowerMime.includes('xml') ||
    lowerName.endsWith('.htm') ||
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.xml') ||
    lowerName.endsWith('.xhtml')
  ) {
    const stripped = rawText
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    return decodeHtmlEntities(stripped).slice(0, 250000);
  }

  if (lowerMime.includes('json') || lowerName.endsWith('.json')) {
    try {
      const parsed = JSON.parse(rawText);
      return JSON.stringify(parsed, null, 2).slice(0, 250000);
    } catch {
      return rawText.slice(0, 250000);
    }
  }

  return rawText.replace(/\s+/g, ' ').trim().slice(0, 250000);
}

export function detectDocType(hint: string, textSample: string, sourceUrl = ''): DocType {
  const combined = `${hint} ${sourceUrl} ${textSample.slice(0, 4000)}`.toUpperCase();

  if (/\b10-K\b|FORM\s+10-K|ANNUAL\s+REPORT/.test(combined)) return '10-K';
  if (/\b10-Q\b|FORM\s+10-Q|QUARTERLY\s+REPORT/.test(combined)) return '10-Q';
  if (/\b20-F\b|FORM\s+20-F/.test(combined)) return '20-F';
  if (/\b6-K\b|FORM\s+6-K/.test(combined)) return '6-K';
  if (/\b8-K\b|FORM\s+8-K/.test(combined)) return '8-K';
  if (
    /TRANSCRIPT|EARNINGS\s+CALL|CONFERENCE\s+CALL|逐字稿|法說會問答/.test(combined)
  ) {
    return 'TRANSCRIPT';
  }
  if (
    /INVESTOR\s+PRESENTATION|EARNINGS\s+PRESENTATION|SLIDE|DECK|法說|簡報|法人說明會|EX-?99/.test(
      combined
    )
  ) {
    return 'EARNINGS_DECK';
  }
  return 'OTHER';
}

export function detectMarket(ticker: string, sourceUrl: string, textSample: string): MarketCategory {
  const upperTicker = ticker.toUpperCase();
  const upperUrl = sourceUrl.toUpperCase();
  if (
    upperUrl.includes('SEC.GOV') ||
    upperUrl.includes('EDGAR')
  ) {
    return 'SEC_US';
  }
  if (
    /\.TW$|\.TWO$|^\d{4}$/.test(upperTicker) ||
    upperUrl.includes('TWSE') ||
    upperUrl.includes('MOPS') ||
    /[\u4E00-\u9FFF]/.test(textSample.slice(0, 2000))
  ) {
    return 'TW_IR';
  }
  return 'GLOBAL_IR';
}

export function detectFiscalYearAndPeriod(
  filingDate: string,
  reportDate: string,
  hint: string,
  textSample: string
): { fiscalYear: string; fiscalPeriod: string } {
  const refDate = reportDate || filingDate || '';
  const combined = `${hint} ${textSample.slice(0, 2500)}`.toUpperCase();

  const fyMatch = /\bFY\s*(20\d{2})\b|\b(20\d{2})\s*年/.exec(combined);
  const qMatch = /\bQ([1-4])\s*['’]?(20\d{2})\b|\b(20\d{2})\s*Q([1-4])\b|第([一二三四1-4])季/.exec(combined);

  let fiscalYear = '';
  if (fyMatch) {
    fiscalYear = fyMatch[1] || fyMatch[2] || '';
  } else if (qMatch) {
    fiscalYear = qMatch[2] || qMatch[3] || '';
  } else if (/^(20\d{2})/.test(refDate)) {
    fiscalYear = refDate.slice(0, 4);
  } else {
    fiscalYear = String(new Date().getFullYear());
  }

  let fiscalPeriod = `FY${fiscalYear}`;
  if (qMatch) {
    const qNum = qMatch[1] || qMatch[4] || qMatch[5] || '';
    const mapCn: Record<string, string> = { 一: '1', 二: '2', 三: '3', 四: '4' };
    const normalizedQ = mapCn[qNum] || qNum;
    if (normalizedQ) {
      fiscalPeriod = `Q${normalizedQ} ${fiscalYear}`;
    }
  } else if (/10-K|20-F|年報/.test(combined)) {
    fiscalPeriod = `FY${fiscalYear}`;
  } else if (/^\d{4}-(\d{2})-\d{2}$/.test(refDate)) {
    const month = Number.parseInt(refDate.slice(5, 7), 10);
    const quarter = Math.min(4, Math.max(1, Math.ceil(month / 3)));
    fiscalPeriod = `Q${quarter} ${fiscalYear}`;
  }

  return { fiscalYear, fiscalPeriod };
}

export function extractKeywords(text: string, ticker: string, docType: DocType): string[] {
  const dictionary = [
    'revenue',
    'net income',
    'operating income',
    'gross margin',
    'cash flow',
    'balance sheet',
    'capex',
    'eps',
    'guidance',
    'ebitda',
    'assets',
    'liabilities',
    'shareholders equity',
    '營收',
    '毛利率',
    '營業利益',
    '稅後淨利',
    '每股盈餘',
    '資本支出',
    '現金流量',
    '法說會',
    '資產負債表',
  ];

  const lower = text.slice(0, 40000).toLowerCase();
  const found = new Set<string>([ticker.toUpperCase(), docType]);
  for (const term of dictionary) {
    if (lower.includes(term)) {
      found.add(term);
    }
    if (found.size >= 12) break;
  }
  return Array.from(found);
}

export function buildArchiveRelativePath(params: {
  market: MarketCategory;
  ticker: string;
  fiscalYear: string;
  docType: DocType;
  filingDate: string;
  originalFilename: string;
}): { archiveRelativePath: string; textIndexRelativePath: string } {
  const safeMarket = sanitizeSegment(params.market, 'GLOBAL_IR');
  const safeTicker = sanitizeSegment(params.ticker, 'GENERAL');
  const safeYear = sanitizeSegment(params.fiscalYear, String(new Date().getFullYear()));
  const safeType = sanitizeSegment(params.docType, 'OTHER');
  const safeDate = sanitizeSegment(params.filingDate || new Date().toISOString().slice(0, 10), 'UNDATED');
  const safeName = sanitizeFilename(params.originalFilename, 'filing.txt');
  const stampedName = `${safeDate}_${safeName}`;

  const dir = `${safeMarket}/${safeTicker}/${safeYear}/${safeType}`;
  return {
    archiveRelativePath: `${dir}/${stampedName}`,
    textIndexRelativePath: `${dir}/${stampedName}.index.txt`,
  };
}

export function computeSha256(content: Buffer | string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}
