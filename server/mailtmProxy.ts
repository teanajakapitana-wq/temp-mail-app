import type { IncomingMessage, ServerResponse } from 'node:http';

const MAILTM_BASE = 'https://api.mail.tm';
const DOMAIN_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedDomains: { body: string; contentType: string; expiresAt: number } | null = null;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429 || attempt === maxRetries) {
      return res;
    }
    lastRes = res;
    const retryAfterSec = Number(res.headers.get('retry-after'));
    const waitMs =
      !Number.isNaN(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 4000)
        : 1200 * (attempt + 1);
    await sleep(waitMs);
  }
  return lastRes!;
}

export async function handleMailTmProxy(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  try {
    const rawUrl = req.url || '/';
    const normalizedPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    const method = req.method || 'GET';

    // Serve cached /domains to avoid hammering Mail.tm rate limits
    if (
      method === 'GET' &&
      (normalizedPath === '/domains' || normalizedPath.startsWith('/domains?')) &&
      cachedDomains &&
      Date.now() < cachedDomains.expiresAt
    ) {
      res.statusCode = 200;
      res.setHeader('Content-Type', cachedDomains.contentType);
      res.end(cachedDomains.body);
      return;
    }

    const targetUrl = `${MAILTM_BASE}${normalizedPath}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (req.headers.authorization) {
      headers.Authorization = req.headers.authorization;
    }

    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      body = await readBody(req);
      if (body) {
        headers['Content-Type'] = 'application/json';
      }
    }

    const upstream = await fetchWithRetry(targetUrl, {
      method,
      headers,
      body: body && body.length > 0 ? body : undefined,
    });

    const contentType = upstream.headers.get('content-type') || 'application/json';
    const text = await upstream.text();

    if (
      upstream.ok &&
      method === 'GET' &&
      (normalizedPath === '/domains' || normalizedPath.startsWith('/domains?'))
    ) {
      cachedDomains = {
        body: text,
        contentType,
        expiresAt: Date.now() + DOMAIN_CACHE_TTL_MS,
      };
    }

    if (upstream.status === 429) {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error:
            'Terlalu banyak request ke Mail.tm (HTTP 429). Tunggu 5–10 detik lalu klik Refresh atau Acak Baru.',
        })
      );
      return;
    }

    res.statusCode = upstream.status;
    res.setHeader('Content-Type', contentType);
    res.end(text);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Gagal menghubungi server Mail.tm',
      })
    );
  }
}
