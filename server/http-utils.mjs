import path from 'node:path';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { HttpError } from './store.mjs';
import { BINARY_ARTIFACT_JSON_LIMIT } from './artifact-content.mjs';
import { STORED_ATTACHMENT_LIMIT } from './attachments.mjs';

export function respond(res, status, value, headers = {}) {
  const data = typeof value === 'string' ? value : JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(data);
}

export async function readJson(req, maxBytes = 2 * 1024 * 1024) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new HttpError(415, '写入操作需要 application/json', 'json_required');
  }
  // Drain an oversized request without retaining more bytes. Throwing inside the
  // iterator destroys the stream and can turn the intended 413 into client EPIPE.
  let bytes = 0;
  const parts = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= maxBytes) parts.push(chunk);
  }
  if (bytes > maxBytes) throw new HttpError(413, `请求超过 ${maxBytes / 1024 / 1024} MB`);
  try {
    const value = JSON.parse(Buffer.concat(parts).toString() || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new HttpError(400, 'JSON 请求格式无效');
  }
}

export function createRequestGuard({ getPort, getParentPort }) {
  return function guard(req) {
    const ports = new Set(
      [getPort() ?? 58645, '58645', '58644', getParentPort?.()].filter(Boolean).map(String),
    );
    let host;
    try {
      host = new URL(`http://${req.headers.host}`);
    } catch {
      throw new HttpError(403, '无效本机请求', 'origin_denied');
    }
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host.hostname) || !ports.has(host.port)) {
      throw new HttpError(403, '仅接受本机应用请求', 'origin_denied');
    }
    const financeCallback =
      req.method === 'GET' &&
      req.headers['sec-fetch-mode'] === 'navigate' &&
      req.headers['sec-fetch-dest'] === 'document' &&
      /^\/api\/(?:spaces\/personal\/)?finance\/connections\/(?:moomoo|truelayer)\/callback(?:\?|$)/.test(
        req.url || '',
      );
    if (req.headers['sec-fetch-site'] === 'cross-site' && !financeCallback) {
      throw new HttpError(403, '不接受跨站请求', 'origin_denied');
    }
    if (req.headers.origin) {
      let origin;
      try {
        origin = new URL(req.headers.origin);
      } catch {
        throw new HttpError(403, '来源无效', 'origin_denied');
      }
      if (
        !(
          financeCallback &&
          ((req.url || '').includes('/moomoo/callback')
            ? origin.origin === 'https://webapi.moomoo.com'
            : ['https://app.truelayer.com', 'https://app.truelayer-sandbox.com'].includes(
                origin.origin,
              ))
        ) &&
        (origin.protocol !== 'http:' ||
          !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname) ||
          !ports.has(origin.port))
      ) {
        throw new HttpError(403, '来源不在本机应用范围', 'origin_denied');
      }
    }
  };
}

export function serveStaticDist(req, res, url, distDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '方法不支持');
  const requested = path.resolve(distDir, '.' + url.pathname);
  if (requested !== distDir && !requested.startsWith(distDir + path.sep))
    throw new HttpError(403, '路径超出范围');
  const file =
    existsSync(requested) && statSync(requested).isFile()
      ? requested
      : path.join(distDir, 'index.html');
  if (!existsSync(file)) {
    respond(res, 200, {
      name: 'SecondU',
      message: '后端已启动。开发界面位于 http://127.0.0.1:58644；构建后可在此打开桌面界面。',
    });
    return;
  }
  const mime =
    {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.wasm': 'application/wasm',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.woff2': 'font/woff2',
      '.json': 'application/json',
    }[path.extname(file)] ?? 'application/octet-stream';
  const data = readFileSync(file);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function requestBodyLimit({ resource, key, action, parts, method }) {
  if (resource === 'capabilities' && key === 'preview') return 28 * 1024 * 1024;
  if (resource === 'artifacts' && !key && method === 'POST') return BINARY_ARTIFACT_JSON_LIMIT;
  if (resource === 'attachments' && !key && parts.length === 2 && method === 'POST')
    return Math.ceil(STORED_ATTACHMENT_LIMIT / 3) * 4 + 4096;
  if (resource === 'settings' && key === 'artwork' && parts.length === 3 && method === 'PUT')
    return 12 * 1024 * 1024;
  if (
    (resource === 'agents' && action === 'avatar' && method === 'POST') ||
    (resource === 'profile' && method === 'PUT')
  )
    return 4 * 1024 * 1024 + 4096;
  return 2 * 1024 * 1024;
}
