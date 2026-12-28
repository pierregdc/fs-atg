import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const SIDECAR_MAIN = process.env.FSATG_SIDECAR_MAIN
  || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'fs-atg', 'sidecars', 'fs_atg_panel', 'main.mjs');

if (!fs.existsSync(SIDECAR_MAIN)) {
  console.error(`FSATG_PANEL_ERROR=Sidecar introuvable : ${SIDECAR_MAIN}`);
  process.exit(1);
}

const VIRTUAL_ID = 'virtual:fsatg-sidecar-sdk';

const shimSource = `
import crypto from 'node:crypto';
import http from 'node:http';

const SESSION_TOKEN = (() => {
  const fromEnv = typeof process.env.FSATG_PANEL_TOKEN === 'string'
    ? process.env.FSATG_PANEL_TOKEN.trim()
    : '';
  delete process.env.FSATG_PANEL_TOKEN;
  return fromEnv || crypto.randomBytes(32).toString('hex');
})();

function extractRequestToken(req) {
  const custom = req.headers['x-fsatg-token'];
  if (typeof custom === 'string' && custom.trim()) return custom.trim();
  const sidecar = req.headers['x-sidecar-token'];
  if (typeof sidecar === 'string' && sidecar.trim()) return sidecar.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string') {
    const m = /^Bearer\\s+(.+)$/i.exec(auth.trim());
    if (m && m[1].trim()) return m[1].trim();
  }
  return '';
}

function isValidToken(candidate, expected) {
  if (typeof candidate !== 'string' || !candidate || !expected) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

export class Response {
  constructor(body, opts = {}) {
    this.body = body;
    this.status = opts.status || 200;
    this.contentType = opts.contentType || 'text/plain; charset=utf-8';
    this.headers = opts.headers || {};
  }
}

export class SidecarApp {
  constructor() {
    this.pages = new Map();
    this.apis = new Map();
  }
  page(routePath, handler) {
    this.pages.set(routePath, handler);
  }
  api(routePath, handler, method = 'POST') {
    const m = String(method || 'POST').toUpperCase();
    this.apis.set(m + ' ' + routePath, handler);
  }
  allowedMethodsFor(pathname) {
    const methods = new Set();
    if (this.pages.has(pathname)) methods.add('GET');
    for (const key of this.apis.keys()) {
      const idx = key.indexOf(' ');
      if (idx > 0 && key.slice(idx + 1) === pathname) {
        methods.add(key.slice(0, idx));
      }
    }
    return [...methods];
  }
  run() {
    let boundPort = Number(process.env.FSATG_PANEL_PORT || 0);
    const server = http.createServer(async (req, res) => {
      try {
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : boundPort;
        const expectedHost = '127.0.0.1:' + actualPort;
        const expectedOrigin = 'http://' + expectedHost;

        const hostHeader = typeof req.headers.host === 'string'
          ? req.headers.host.trim().toLowerCase()
          : '';
        if (!actualPort || hostHeader !== expectedHost) {
          sendJson(res, 403, { ok: false, error: 'Forbidden: invalid Host header', code: 'FORBIDDEN_HOST' });
          return;
        }

        if (req.headers.origin !== undefined) {
          const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
          if (originHeader !== expectedOrigin) {
            sendJson(res, 403, { ok: false, error: 'Forbidden: untrusted Origin', code: 'FORBIDDEN_ORIGIN' });
            return;
          }
        }

        const url = new URL(req.url || '/', expectedOrigin);
        const pathname = url.pathname;
        const method = (req.method || 'GET').toUpperCase();

        if (method === 'OPTIONS') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
          return;
        }

        if (pathname === '/api' || pathname.startsWith('/api/')) {
          const token = extractRequestToken(req);
          if (!isValidToken(token, SESSION_TOKEN)) {
            sendJson(res, 401, { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' });
            return;
          }
        }

        // Match pages (GET)
        if (method === 'GET' && this.pages.has(pathname)) {
          const out = await this.pages.get(pathname)(Object.fromEntries(url.searchParams));
          if (out instanceof Response) {
            const headers = { 'Content-Type': out.contentType, ...out.headers };
            const etag = headers.ETag || headers.etag;
            const inm = String(req.headers['if-none-match'] || '').trim();
            if (etag && inm && inm.split(',').map((s) => s.trim()).includes(etag)) {
              res.writeHead(304, headers);
              res.end();
              return;
            }
            res.writeHead(out.status, headers);
            res.end(out.body);
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(String(out ?? ''));
          }
          return;
        }

        // Match APIs (exact method only — never cross-method fallback)
        const apiKey = method + ' ' + pathname;
        const handler = this.apis.get(apiKey);
        if (handler) {
          let data = {};
          if (method === 'GET') {
            data = Object.fromEntries(url.searchParams);
          } else {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (raw) {
              try { data = JSON.parse(raw); } catch { data = {}; }
            }
          }
          const result = await handler(data);
          sendJson(res, 200, result ?? null);
          return;
        }

        const allowed = this.allowedMethodsFor(pathname);
        if (allowed.length > 0) {
          sendJson(
            res,
            405,
            { ok: false, error: 'Method not allowed: ' + method + ' ' + pathname, code: 'METHOD_NOT_ALLOWED' },
            { Allow: allowed.join(', ') },
          );
          return;
        }

        sendJson(res, 404, { ok: false, error: 'Not found: ' + pathname, code: 'NOT_FOUND' });
      } catch (err) {
        const status = Number(err?.status) || 500;
        const payload = {
          ok: false,
          error: err?.message || String(err),
          code: err?.code || 'INTERNAL_ERROR',
        };
        if (!res.headersSent) {
          res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        }
        res.end(JSON.stringify(payload));
      }
    });

    const port = Number(process.env.FSATG_PANEL_PORT || 0);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      boundPort = typeof addr === 'object' && addr ? addr.port : port;
      process.stdout.write('FSATG_PANEL_URL=http://127.0.0.1:' + boundPort + '/\\n');
    });

    const shutdown = () => {
      try { server.close(); } catch {}
      process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
    process.stdin.on('end', shutdown);
  }
}
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sidecar_sdk') {
      return { url: VIRTUAL_ID, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === VIRTUAL_ID) {
      return { format: 'module', source: shimSource, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// Change cwd to the sidecar folder so any relative paths behave identically
process.chdir(path.dirname(SIDECAR_MAIN));
await import(pathToFileURL(SIDECAR_MAIN).href);
