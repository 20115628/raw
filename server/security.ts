import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const cleaned = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (cleaned === '::1' || cleaned === '::' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
    return true;
  }
  if (cleaned.startsWith('::ffff:')) {
    return isPrivateOrBlockedIpv4(cleaned.slice(7));
  }
  if (net.isIPv4(cleaned)) {
    return isPrivateOrBlockedIpv4(cleaned);
  }
  if (net.isIPv6(cleaned)) {
    return false;
  }
  return true;
}

export async function validatePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('無效的網址格式，請輸入完整的 https:// 公開連結。');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('僅允許 http 或 https 協定。');
  }

  if (parsed.username || parsed.password) {
    throw new Error('不允許包含認證資訊的 URL。');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('基於安全規範，禁止存取本地或內部網路位址。');
  }

  if (net.isIP(host) && isPrivateOrBlockedIp(host)) {
    throw new Error('禁止存取私有網段或中繼資料 IP 位址。');
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      throw new Error('無法解析目標網域。');
    }
    for (const rec of records) {
      if (isPrivateOrBlockedIp(rec.address)) {
        throw new Error('目標網域解析至受保護的私有 IP 位址，已攔截請求。');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('已攔截')) {
      throw err;
    }
    throw new Error(`網域解析失敗：${host}`);
  }

  return parsed;
}

export function resolveSafePath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const cleanedRelative = relativePath.replace(/^[/\\]+/, '');
  const resolvedTarget = path.resolve(resolvedBase, cleanedRelative);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('偵測到非法路徑存取，已拒絕操作。');
  }
  return resolvedTarget;
}

export function sanitizeSegment(input: string, fallback = 'UNKNOWN'): string {
  const normalized = input
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized.slice(0, 48) || fallback;
}

export function sanitizeFilename(input: string, fallback = 'document.txt'): string {
  const base = path.basename(input.trim()) || fallback;
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '');
  return cleaned.slice(0, 120) || fallback;
}
