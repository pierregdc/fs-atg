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
import http from 'node:http';
import crypto from 'node:crypto';

const SIDECAR_TOKEN = crypto.randomBytes(32).toString('hex');
const COOKIE_NAME = 'fsatg_sid';

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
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
  run() {
    let boundPort = Number(process.env.FSATG_PANEL_PORT || 0);
    const isAllowedHost = (hostHeader) => {
      const h = String(hostHeader || '').trim().toLowerCase();
      return h === '127.0.0.1:' + boundPort || h === 'localhost:' + boundPort;
    };
    const isAllowedOrigin = (originHeader) => {
      const o = String(originHeader || '').trim().toLowerCase();
      if (!o) return true;
      return o === 'http://127.0.0.1:' + boundPort || o === 'http://localhost:' + boundPort;
    };
    const isAuthorized = (req) => {
      const headerTok = String(req.headers['x-sidecar-token'] || '');
      if (safeEqual(headerTok, SIDECAR_TOKEN)) return true;
      const cookies = parseCookies(req.headers.cookie);
      return safeEqual(cookies[COOKIE_NAME] || '', SIDECAR_TOKEN);
    };

    const server = http.createServer(async (req, res) => {
      try {
        if (!isAllowedHost(req.headers.host)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Forbidden host' }));
          return;
        }
        const url = new URL(req.url || '/', 'http://127.0.0.1:' + boundPort);
        const pathname = url.pathname;
        const method = (req.method || 'GET').toUpperCase();
        const origin = String(req.headers.origin || '');

        if (origin && !isAllowedOrigin(origin)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Forbidden origin' }));
          return;
        }
        if (method === 'OPTIONS') {
          if (origin && isAllowedOrigin(origin)) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sidecar-Token');
            res.setHeader('Vary', 'Origin');
            res.writeHead(204);
          } else {
            res.writeHead(403);
          }
          res.end();
          return;
        }
        if (origin && isAllowedOrigin(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
        }

        // Inject per-process token into /preload.js when serving locally
        if (method === 'GET' && pathname === '/preload.js') {
          const js = 'window.__ANTIGRAVITY_SIDECAR_CONFIG__={token:' + JSON.stringify(SIDECAR_TOKEN) + '};';
          res.writeHead(200, {
            'Content-Type': 'text/javascript; charset=utf-8',
            'Cache-Control': 'no-store',
            'Set-Cookie': COOKIE_NAME + '=' + encodeURIComponent(SIDECAR_TOKEN) + '; HttpOnly; SameSite=Strict; Path=/',
          });
          res.end(js);
          return;
        }

        // Match pages (GET)
        if (method === 'GET' && this.pages.has(pathname)) {
          const out = await this.pages.get(pathname)(Object.fromEntries(url.searchParams));
          const extraHeaders = pathname === '/'
            ? { 'Set-Cookie': COOKIE_NAME + '=' + encodeURIComponent(SIDECAR_TOKEN) + '; HttpOnly; SameSite=Strict; Path=/' }
            : {};
          if (out instanceof Response) {
            const headers = { 'Content-Type': out.contentType, ...out.headers, ...extraHeaders };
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
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...extraHeaders });
            res.end(String(out ?? ''));
          }
          return;
        }

        // Match APIs — strictly require valid per-process token or HttpOnly SameSite=Strict cookie
        const apiKey = method + ' ' + pathname;
        const handler = this.apis.get(apiKey) || this.apis.get('POST ' + pathname) || this.apis.get('GET ' + pathname);
        if (handler || pathname.startsWith('/api/')) {
          if (!isAuthorized(req)) {
            res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: false, error: 'Unauthorized: missing or invalid sidecar token', code: 'UNAUTHORIZED' }));
            return;
          }
        }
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
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(result ?? null));
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Not found: ' + pathname }));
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
