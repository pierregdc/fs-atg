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
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = url.pathname;
        const method = (req.method || 'GET').toUpperCase();

        // CORS for local webview embedding
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        if (method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        // Match pages (GET)
        if (method === 'GET' && this.pages.has(pathname)) {
          const out = await this.pages.get(pathname)(Object.fromEntries(url.searchParams));
          if (out instanceof Response) {
            const headers = { 'Content-Type': out.contentType, ...out.headers };
            res.writeHead(out.status, headers);
            res.end(out.body);
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(String(out ?? ''));
          }
          return;
        }

        // Match APIs (exact method, then fallback)
        const apiKey = method + ' ' + pathname;
        const handler = this.apis.get(apiKey) || this.apis.get('POST ' + pathname) || this.apis.get('GET ' + pathname);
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
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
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
