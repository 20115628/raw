import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { downloadSecDocument, fetchSecFilings, searchSecCompanies } from './server/secEdgar.ts';
import { sanitizeFilename, validatePublicUrl } from './server/security.ts';
import type { DocType, MarketCategory } from './server/types.ts';
import {
  VAULT_FILE,
  archiveDocumentBuffer,
  commitToVault,
  deleteWorkingRecord,
  getVaultStatus,
  initializeStorage,
  readRecordTextContent,
  readWorkingIndex,
  removeFromVault,
  resolveRecordRawFile,
  searchOfflineArchive,
  toggleVaultLock,
} from './server/vaultManager.ts';

const PORT = 3000;

async function startServer() {
  await initializeStorage();

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'offline-capable-factory' });
  });

  // SEC EDGAR Company Ticker Search
  app.get('/api/sec/companies', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const matches = await searchSecCompanies(q);
      res.json({ matches });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'SEC 公司索引查詢失敗',
      });
    }
  });

  // SEC EDGAR Company Filings List
  app.get('/api/sec/filings', async (req, res) => {
    try {
      const cik = typeof req.query.cik === 'string' ? req.query.cik : '';
      if (!cik) {
        res.status(400).json({ error: '缺少 CIK 代號參數' });
        return;
      }
      const formsRaw = typeof req.query.forms === 'string' ? req.query.forms : '10-K,10-Q,8-K,20-F,6-K';
      const forms = formsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const limit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;

      const working = await readWorkingIndex();
      const archivedKeys = new Set(
        working
          .filter((r) => r.accessionNumber)
          .map((r) => `${r.accessionNumber}::${r.originalFilename}`)
      );

      const data = await fetchSecFilings({ cik, forms, limit, archivedKeys });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'SEC 申報清單取得失敗',
      });
    }
  });

  // Fetch & Auto-Archive SEC Filing
  app.post('/api/fetch/sec', async (req, res) => {
    try {
      const body = req.body as {
        cik?: string;
        ticker?: string;
        companyName?: string;
        accessionNumber?: string;
        form?: string;
        filingDate?: string;
        reportDate?: string;
        primaryDocument?: string;
        edgarUrl?: string;
      };

      if (!body.edgarUrl || !body.ticker || !body.primaryDocument) {
        res.status(400).json({ error: '缺少必要的 SEC 檔案下載參數' });
        return;
      }

      const { buffer, mimeType } = await downloadSecDocument(body.edgarUrl);
      const allowedForm = (['10-K', '10-Q', '8-K', '20-F', '6-K'] as const).find(
        (f) => f === (body.form || '').toUpperCase()
      );

      const result = await archiveDocumentBuffer({
        buffer,
        originalFilename: body.primaryDocument,
        mimeType,
        ticker: body.ticker,
        companyName: body.companyName || body.ticker,
        cik: body.cik || null,
        sourceType: 'SEC_EDGAR',
        sourceUrl: body.edgarUrl,
        filingDate: body.filingDate,
        reportDate: body.reportDate,
        accessionNumber: body.accessionNumber || null,
        hintDocType: allowedForm,
        hintMarket: 'SEC_US',
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'SEC 檔案抓取歸檔失敗',
      });
    }
  });

  // Fetch & Auto-Archive Public IR Presentation / Earnings Deck URL (SSRF Protected)
  app.post('/api/fetch/url', async (req, res) => {
    try {
      const body = req.body as {
        url?: string;
        ticker?: string;
        companyName?: string;
        docType?: DocType;
        market?: MarketCategory;
        fiscalPeriod?: string;
        filingDate?: string;
      };

      if (!body.url) {
        res.status(400).json({ error: '請輸入公開財報或法說會簡報 URL' });
        return;
      }

      const validatedUrl = await validatePublicUrl(body.url);
      const response = await fetch(validatedUrl.toString(), {
        headers: {
          'User-Agent': 'FinVaultFactory/1.0 (+https://finvault.local)',
          Accept: 'application/pdf,text/html,application/json,text/plain,*/*',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(25000),
      });

      if (response.status >= 300 && response.status < 400) {
        res.status(400).json({
          error: '目標連結回傳重新導向，基於安全原則請直接貼上最終檔案直連網址。',
        });
        return;
      }

      if (!response.ok) {
        res.status(502).json({ error: `遠端伺服器回應錯誤 (HTTP ${response.status})` });
        return;
      }

      const contentLength = response.headers.get('content-length');
      if (contentLength && Number.parseInt(contentLength, 10) > 20 * 1024 * 1024) {
        res.status(413).json({ error: '遠端檔案超過 20MB 限制' });
        return;
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.byteLength > 20 * 1024 * 1024) {
        res.status(413).json({ error: '遠端檔案超過 20MB 限制' });
        return;
      }

      const mimeType = response.headers.get('content-type') || 'application/octet-stream';
      const urlPathName = path.basename(validatedUrl.pathname) || 'ir_document';
      const extGuess = mimeType.includes('pdf')
        ? '.pdf'
        : mimeType.includes('html')
          ? '.html'
          : mimeType.includes('json')
            ? '.json'
            : '.txt';
      const originalFilename = sanitizeFilename(
        urlPathName.includes('.') ? urlPathName : `${urlPathName}${extGuess}`
      );

      const result = await archiveDocumentBuffer({
        buffer,
        originalFilename,
        mimeType,
        ticker: body.ticker || 'IR_PUBLIC',
        companyName: body.companyName || body.ticker || validatedUrl.hostname,
        sourceType: 'PUBLIC_URL',
        sourceUrl: validatedUrl.toString(),
        filingDate: body.filingDate,
        hintDocType: body.docType,
        hintMarket: body.market,
        hintFiscalPeriod: body.fiscalPeriod,
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '公開連結抓取失敗',
      });
    }
  });

  // Ingest Local File Upload
  app.post('/api/ingest/upload', async (req, res) => {
    try {
      const body = req.body as {
        filename?: string;
        mimeType?: string;
        base64Content?: string;
        ticker?: string;
        companyName?: string;
        docType?: DocType;
        market?: MarketCategory;
        fiscalPeriod?: string;
        filingDate?: string;
      };

      if (!body.filename || !body.base64Content) {
        res.status(400).json({ error: '缺少上傳檔案名稱或檔案內容' });
        return;
      }

      const buffer = Buffer.from(body.base64Content, 'base64');
      if (buffer.byteLength === 0 || buffer.byteLength > 20 * 1024 * 1024) {
        res.status(400).json({ error: '檔案大小需介於 1 byte 至 20MB 之間' });
        return;
      }

      const result = await archiveDocumentBuffer({
        buffer,
        originalFilename: sanitizeFilename(body.filename),
        mimeType: body.mimeType || 'application/octet-stream',
        ticker: body.ticker || 'LOCAL',
        companyName: body.companyName || body.ticker || '本地匯入機構',
        sourceType: 'LOCAL_UPLOAD',
        sourceUrl: `local://upload/${sanitizeFilename(body.filename)}`,
        filingDate: body.filingDate,
        hintDocType: body.docType,
        hintMarket: body.market,
        hintFiscalPeriod: body.fiscalPeriod,
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '檔案匯入歸檔失敗',
      });
    }
  });

  // Offline Search & Archive Listing
  app.get('/api/archive/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const market = (typeof req.query.market === 'string' ? req.query.market : 'ALL') as MarketCategory | 'ALL';
      const docType = (typeof req.query.docType === 'string' ? req.query.docType : 'ALL') as DocType | 'ALL';
      const fiscalYear = typeof req.query.fiscalYear === 'string' ? req.query.fiscalYear : 'ALL';
      const ticker = typeof req.query.ticker === 'string' ? req.query.ticker : '';
      const inVaultOnly = req.query.inVaultOnly === 'true';

      const results = await searchOfflineArchive({
        q,
        market,
        docType,
        fiscalYear,
        ticker,
        inVaultOnly,
      });
      res.json({ results });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '離線檢索失敗',
      });
    }
  });

  // Read Extracted Full Text Offline
  app.get('/api/archive/records/:id/text', async (req, res) => {
    try {
      const data = await readRecordTextContent(req.params.id);
      res.json(data);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '找不到檔案全文內容',
      });
    }
  });

  // Download Raw Archived File
  app.get('/api/archive/records/:id/download', async (req, res) => {
    try {
      const { record, absolutePath } = await resolveRecordRawFile(req.params.id);
      res.download(absolutePath, path.basename(record.archiveRelativePath));
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '找不到原始歸檔檔案',
      });
    }
  });

  // Delete Working Archive Record (Never modifies Protected Vault)
  app.delete('/api/archive/records/:id', async (req, res) => {
    try {
      await deleteWorkingRecord(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : '刪除暫存歸檔失敗',
      });
    }
  });

  // Protected GitHub Vault Status & Content
  app.get('/api/vault/status', async (_req, res) => {
    try {
      const status = await getVaultStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '讀取保險櫃狀態失敗',
      });
    }
  });

  // Download Unencrypted financial_vault.json
  app.get('/api/vault/download', async (_req, res) => {
    try {
      await fs.access(VAULT_FILE);
      res.download(VAULT_FILE, 'financial_vault.json');
    } catch {
      res.status(404).json({ error: '找不到保險櫃檔案' });
    }
  });

  // Lock / Unlock Protected Vault (Requires explicit phrase UNLOCK-VAULT)
  app.post('/api/vault/lock', async (req, res) => {
    try {
      const body = req.body as { action?: 'lock' | 'unlock'; confirmationPhrase?: string };
      if (body.action !== 'lock' && body.action !== 'unlock') {
        res.status(400).json({ error: '無效的保險櫃操作指令' });
        return;
      }
      const status = await toggleVaultLock({
        action: body.action,
        confirmationPhrase: body.confirmationPhrase,
      });
      res.json(status);
    } catch (err) {
      res.status(423).json({
        error: err instanceof Error ? err.message : '保險櫃鎖定狀態變更失敗',
      });
    }
  });

  // Commit Approved Archive Records to Protected Vault (Requires COMMIT-TO-VAULT)
  app.post('/api/vault/commit', async (req, res) => {
    try {
      const body = req.body as {
        recordIds?: string[];
        confirmationPhrase?: string;
        autoRelock?: boolean;
      };
      const result = await commitToVault({
        recordIds: Array.isArray(body.recordIds) ? body.recordIds : [],
        confirmationPhrase: body.confirmationPhrase || '',
        autoRelock: body.autoRelock,
      });
      res.json(result);
    } catch (err) {
      res.status(423).json({
        error: err instanceof Error ? err.message : '寫入保險櫃遭保護機制拒絕',
      });
    }
  });

  // Remove Record from Unlocked Vault
  app.post('/api/vault/remove', async (req, res) => {
    try {
      const body = req.body as { recordId?: string; confirmationPhrase?: string };
      if (!body.recordId) {
        res.status(400).json({ error: '缺少 recordId' });
        return;
      }
      const status = await removeFromVault({
        recordId: body.recordId,
        confirmationPhrase: body.confirmationPhrase || '',
      });
      res.json(status);
    } catch (err) {
      res.status(423).json({
        error: err instanceof Error ? err.message : '移除保險櫃記錄遭拒絕',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinVault Factory running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
