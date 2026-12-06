import type { IncomingMessage, ServerResponse } from 'node:http';

const GM_BASE = 'https://api.guerrillamail.com/ajax.php';

export async function handleGuerrillaProxy(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  try {
    const rawUrl = req.url || '';
    const queryIdx = rawUrl.indexOf('?');
    const query = queryIdx >= 0 ? rawUrl.slice(queryIdx) : '';
    const targetUrl = `${GM_BASE}${query}`;

    const upstream = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) N3ONTempMail/1.0',
      },
    });

    const text = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(text);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal menghubungi server GuerrillaMail',
      })
    );
  }
}
