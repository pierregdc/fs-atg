/**
 * Local loopback bridge between France Student [ATG] (MCP + Sidecar Panel)
 * and the optional France Student Chrome Extension (`fs_chrome`).
 *
 * Architecture:
 * - Zero external dependencies (Node.js built-in `node:http`).
 * - Binds strictly to 127.0.0.1 (never exposed on LAN).
 * - Multi-process safe: if another fs-atg process (panel or MCP server) already
 *   owns the port, calls transparently proxy to it over loopback HTTP.
 * - MV3-friendly long-polling (`GET /ext/poll` + `POST /ext/result`) so Chrome
 *   Manifest V3 Service Workers stay reliable without WebSocket library deps.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logEvent } from './logger.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const CHROME_BRIDGE_HOST = '127.0.0.1';
export const CHROME_BRIDGE_PORT = Math.max(1024, Math.min(65535, Number(process.env.FS_ATG_CHROME_PORT) || 52010));
export const CHROME_SHOTS_DIR = join(__dirname, '.fsatg_chrome_shots');
export const CHROME_INBOX_PATH = join(__dirname, '.fsatg_chrome_inbox.json');
export const CHROME_EXTENSION_ZIP_PATH = join(__dirname, 'assets', 'fs-atg-chrome-extension.zip');

export const CHROME_READ_ACTIONS = Object.freeze([
  'status',
  'tabs',
  'switch',
  'read',
  'extract_markdown',
  'debug_page',
  'screenshot',
  'scroll',
  'wait',
  'console',
  'network',
  'netbody',
  'cookies_info',
  'inbox',
  'clear_inbox',
]);

export const CHROME_WRITE_ACTIONS = Object.freeze([
  'click',
  'type',
  'select',
  'press',
  'goto',
  'newtab',
  'eval',
]);

export const CHROME_ACTIONS = Object.freeze([...CHROME_READ_ACTIONS, ...CHROME_WRITE_ACTIONS]);

const CONNECTED_TTL_MS = 35_000;
const POLL_TIMEOUT_MS = 22_000;
const MAX_INBOX_ITEMS = 15;

let serverInstance = null;
let serverOwned = false;
let serverPort = CHROME_BRIDGE_PORT;

const extState = {
  lastSeenAt: 0,
  extVersion: null,
  readOnly: false,
  activeTab: null,
  tabsCount: 0,
};

const pendingQueue = []; // [{ id, action, args, resolve, reject, timer }]
const inflightMap = new Map(); // id -> { action, resolve, reject, timer }
const waitingPolls = new Set(); // Set<{ res, timer }>

function loadInboxFromDisk() {
  try {
    if (!existsSync(CHROME_INBOX_PATH)) return [];
    const parsed = JSON.parse(readFileSync(CHROME_INBOX_PATH, 'utf-8').replace(/^\uFEFF/, ''));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_INBOX_ITEMS) : [];
  } catch {
    return [];
  }
}

function saveInboxToDisk(items) {
  try {
    writeFileSync(CHROME_INBOX_PATH, JSON.stringify((items || []).slice(0, MAX_INBOX_ITEMS), null, 2), 'utf-8');
  } catch { /* ignore */ }
}

function saveShotDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!m) return null;
  const ext = m[1].toLowerCase() === 'png' ? 'png' : 'jpg';
  const buf = Buffer.from(m[2], 'base64');
  mkdirSync(CHROME_SHOTS_DIR, { recursive: true });
  const filePath = join(CHROME_SHOTS_DIR, `chrome-${Date.now()}-${randomUUID().slice(0, 6)}.${ext}`);
  writeFileSync(filePath, buf);
  return { path: filePath, bytes: buf.length, mime: ext === 'png' ? 'image/png' : 'image/jpeg' };
}

function setCors(req, res) {
  const origin = String(req.headers.origin || '');
  if (
    origin &&
    (origin.startsWith('chrome-extension://') || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-FS-Ext-Version');
  }
}

function sendJson(req, res, statusCode, body) {
  setCors(req, res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Corps JSON trop volumineux.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON invalide.')); }
    });
    req.on('error', reject);
  });
}

function localStatusSnapshot() {
  const now = Date.now();
  const connected = extState.lastSeenAt > 0 && (now - extState.lastSeenAt) < CONNECTED_TTL_MS;
  const inbox = loadInboxFromDisk();
  return {
    ok: true,
    connected,
    port: serverPort,
    extVersion: extState.extVersion,
    readOnly: Boolean(extState.readOnly),
    activeTab: extState.activeTab,
    tabsCount: extState.tabsCount,
    lastSeenMsAgo: extState.lastSeenAt ? Math.max(0, now - extState.lastSeenAt) : null,
    inboxCount: inbox.length,
    zipAvailable: existsSync(CHROME_EXTENSION_ZIP_PATH),
    zipPath: existsSync(CHROME_EXTENSION_ZIP_PATH) ? CHROME_EXTENSION_ZIP_PATH : null,
  };
}

function flushWaitingPolls() {
  if (!pendingQueue.length || !waitingPolls.size) return;
  const waiter = waitingPolls.values().next().value;
  if (!waiter) return;
  waitingPolls.delete(waiter);
  clearTimeout(waiter.timer);
  const batch = pendingQueue.splice(0, 4).map((item) => {
    inflightMap.set(item.id, item);
    return { id: item.id, action: item.action, args: item.args };
  });
  sendJson(waiter.req, waiter.res, 200, { ok: true, commands: batch });
}

function enqueueLocalCommand(action, args = {}, timeoutMs = 25_000) {
  const st = localStatusSnapshot();
  if (!st.connected) {
    return Promise.reject(new Error(
      `Extension Chrome France Student non connectée (port ${serverPort}). `
      + 'Installe/active l’extension Chrome dans chrome://extensions et vérifie que « Pont ATG (MCP) » est activé.',
    ));
  }
  return new Promise((resolve, reject) => {
    const id = randomUUID().slice(0, 10);
    const timer = setTimeout(() => {
      const idx = pendingQueue.findIndex((p) => p.id === id);
      if (idx >= 0) pendingQueue.splice(idx, 1);
      inflightMap.delete(id);
      reject(new Error(`Délai dépassé (${Math.round(timeoutMs / 1000)} s) pour l’action Chrome « ${action} ».`));
    }, Math.max(2_000, Math.min(60_000, Number(timeoutMs) || 25_000)));
    pendingQueue.push({ id, action, args: args || {}, resolve, reject, timer });
    flushWaitingPolls();
  });
}

function handleRequest(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url || '/', `http://${CHROME_BRIDGE_HOST}:${serverPort}`);
  const path = url.pathname;

  if (req.method === 'GET' && path === '/atg/status') {
    sendJson(req, res, 200, localStatusSnapshot());
    return;
  }

  if (req.method === 'GET' && path === '/atg/inbox') {
    const items = loadInboxFromDisk();
    sendJson(req, res, 200, { ok: true, count: items.length, items });
    return;
  }

  if (req.method === 'POST' && path === '/atg/inbox/clear') {
    saveInboxToDisk([]);
    sendJson(req, res, 200, { ok: true, cleared: true });
    return;
  }

  if (req.method === 'POST' && path === '/atg/exec') {
    void (async () => {
      try {
        const body = await readJsonBody(req);
        const action = String(body?.action || '').trim();
        if (!CHROME_ACTIONS.includes(action)) {
          sendJson(req, res, 400, { ok: false, error: `Action Chrome inconnue : « ${action} ».` });
          return;
        }
        const out = await enqueueLocalCommand(action, body?.args || {}, body?.timeoutMs || 25_000);
        sendJson(req, res, 200, { ok: true, action, ...out });
      } catch (err) {
        sendJson(req, res, 502, { ok: false, error: String(err?.message || err) });
      }
    })();
    return;
  }

  // Chrome Extension heartbeat + long-poll for queued MCP commands
  if (req.method === 'POST' && path === '/ext/poll') {
    void (async () => {
      try {
        const body = await readJsonBody(req);
        extState.lastSeenAt = Date.now();
        if (body?.extVersion) extState.extVersion = String(body.extVersion).slice(0, 32);
        if (typeof body?.readOnly === 'boolean') extState.readOnly = body.readOnly;
        if (body?.activeTab && typeof body.activeTab === 'object') {
          extState.activeTab = {
            id: body.activeTab.id ?? null,
            title: String(body.activeTab.title || '').slice(0, 140),
            url: String(body.activeTab.url || '').slice(0, 300),
          };
        }
        if (Number.isFinite(Number(body?.tabsCount))) extState.tabsCount = Number(body.tabsCount);

        if (pendingQueue.length) {
          const batch = pendingQueue.splice(0, 4).map((item) => {
            inflightMap.set(item.id, item);
            return { id: item.id, action: item.action, args: item.args };
          });
          sendJson(req, res, 200, { ok: true, commands: batch });
          return;
        }

        const waitMs = body?.immediate ? 0 : Math.min(POLL_TIMEOUT_MS, Math.max(0, Number(body?.waitMs ?? POLL_TIMEOUT_MS)));
        if (waitMs <= 0) {
          sendJson(req, res, 200, { ok: true, commands: [] });
          return;
        }

        const waiter = { req, res, timer: null };
        waiter.timer = setTimeout(() => {
          waitingPolls.delete(waiter);
          sendJson(req, res, 200, { ok: true, commands: [] });
        }, waitMs);
        waitingPolls.add(waiter);
        req.on('close', () => {
          if (waitingPolls.delete(waiter)) clearTimeout(waiter.timer);
        });
      } catch (err) {
        sendJson(req, res, 400, { ok: false, error: String(err?.message || err) });
      }
    })();
    return;
  }

  // Chrome Extension posts result of an executed command
  if (req.method === 'POST' && path === '/ext/result') {
    void (async () => {
      try {
        const body = await readJsonBody(req);
        extState.lastSeenAt = Date.now();
        const id = String(body?.id || '').trim();
        const entry = inflightMap.get(id);
        if (!entry) {
          sendJson(req, res, 200, { ok: true, ignored: true });
          return;
        }
        inflightMap.delete(id);
        clearTimeout(entry.timer);
        if (body?.ok === false) {
          entry.reject(new Error(String(body?.error || 'Erreur dans l’extension Chrome.')));
        } else {
          const shot = body?.screenshotDataUrl ? saveShotDataUrl(body.screenshotDataUrl) : null;
          entry.resolve({
            output: body?.output ?? '',
            data: body?.data ?? null,
            ...(shot ? { screenshotPath: shot.path, screenshotBytes: shot.bytes, screenshotMime: shot.mime } : {}),
            ...(body?.tab ? { tab: body.tab } : {}),
          });
        }
        sendJson(req, res, 200, { ok: true });
      } catch (err) {
        sendJson(req, res, 400, { ok: false, error: String(err?.message || err) });
      }
    })();
    return;
  }

  // Chrome Extension pushes page/selection/debug context directly to ATG inbox
  if (req.method === 'POST' && path === '/ext/push') {
    void (async () => {
      try {
        const body = await readJsonBody(req);
        extState.lastSeenAt = Date.now();
        const shot = body?.screenshotDataUrl ? saveShotDataUrl(body.screenshotDataUrl) : null;
        const item = {
          id: randomUUID().slice(0, 8),
          at: Date.now(),
          type: String(body?.type || 'page').slice(0, 32),
          title: String(body?.title || '').slice(0, 180),
          url: String(body?.url || '').slice(0, 500),
          note: String(body?.note || '').slice(0, 1000),
          text: String(body?.text || '').slice(0, 16_000),
          markdown: String(body?.markdown || '').slice(0, 16_000),
          consoleErrors: Array.isArray(body?.consoleErrors) ? body.consoleErrors.slice(0, 40) : [],
          failedRequests: Array.isArray(body?.failedRequests) ? body.failedRequests.slice(0, 40) : [],
          ...(shot ? { screenshotPath: shot.path } : {}),
        };
        const items = [item, ...loadInboxFromDisk()].slice(0, MAX_INBOX_ITEMS);
        saveInboxToDisk(items);
        logEvent('info', 'chrome', 'chrome.inbox.push', `Contexte Chrome reçu (${item.type}) : ${item.title || item.url}`, { id: item.id, url: item.url });
        sendJson(req, res, 200, { ok: true, id: item.id, inboxCount: items.length });
      } catch (err) {
        sendJson(req, res, 400, { ok: false, error: String(err?.message || err) });
      }
    })();
    return;
  }

  sendJson(req, res, 404, { ok: false, error: 'Route bridge Chrome introuvable.' });
}

export async function ensureChromeBridgeServer({ port = CHROME_BRIDGE_PORT } = {}) {
  serverPort = port;
  if (serverInstance) return { ok: true, owned: serverOwned, port: serverPort };
  return new Promise((resolve) => {
    const srv = http.createServer(handleRequest);
    srv.on('error', (err) => {
      if (err?.code === 'EADDRINUSE') {
        serverOwned = false;
        resolve({ ok: true, owned: false, proxied: true, port: serverPort });
      } else {
        resolve({ ok: false, owned: false, port: serverPort, error: String(err?.message || err) });
      }
    });
    srv.listen(serverPort, CHROME_BRIDGE_HOST, () => {
      serverInstance = srv;
      serverOwned = true;
      srv.unref?.();
      logEvent('info', 'chrome', 'chrome.bridge.started', `Pont Chrome Extension démarré sur http://${CHROME_BRIDGE_HOST}:${serverPort}.`, { port: serverPort });
      resolve({ ok: true, owned: true, port: serverPort });
    });
  });
}

export function stopChromeBridgeServer() {
  for (const w of waitingPolls) {
    clearTimeout(w.timer);
    try { w.res.end(); } catch { /* ignore */ }
  }
  waitingPolls.clear();
  if (serverInstance) {
    try { serverInstance.close(); } catch { /* ignore */ }
    serverInstance = null;
    serverOwned = false;
  }
}

async function fetchBridgeJson(path, { method = 'GET', body = null, timeoutMs = 28_000 } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${CHROME_BRIDGE_HOST}:${serverPort}${path}`, {
      method,
      signal: ac.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function getChromeBridgeStatus({ port = serverPort } = {}) {
  serverPort = port;
  if (serverOwned) return localStatusSnapshot();
  try {
    return await fetchBridgeJson('/atg/status', { timeoutMs: 3_000 });
  } catch {
    return localStatusSnapshot();
  }
}

export async function executeChromeAction(params = {}, { permissionMode = 'acceptEdits', chromeExtensionEnabled = true, port = serverPort } = {}) {
  serverPort = port;
  const action = String(params?.action || 'status').trim().toLowerCase();
  if (!CHROME_ACTIONS.includes(action)) {
    throw new Error(`Action fs_chrome inconnue : « ${action} ». Actions : ${CHROME_ACTIONS.join(', ')}.`);
  }

  if (chromeExtensionEnabled === false) {
    if (action === 'status') {
      return {
        ok: true,
        enabled: false,
        connected: false,
        port: serverPort,
        zipAvailable: existsSync(CHROME_EXTENSION_ZIP_PATH),
        message: 'Extension Chrome optionnelle désactivée (module non obligatoire). Active-la dans Réglages → Extension Chrome et télécharge le .zip pour l’utiliser.',
      };
    }
    throw new Error('Extension Chrome optionnelle désactivée. Active « Extension Chrome (fs_chrome) » dans Réglages → Essentiel puis télécharge le .zip.');
  }

  if (permissionMode === 'plan' && CHROME_WRITE_ACTIONS.includes(action)) {
    throw new Error(`Action Chrome « ${action} » bloquée en mode Lecture seule (plan). Passe en mode Édition ou Complet.`);
  }

  if (action === 'status') {
    return await getChromeBridgeStatus({ port: serverPort });
  }

  if (action === 'inbox') {
    if (serverOwned) {
      const items = loadInboxFromDisk();
      return { ok: true, action: 'inbox', count: items.length, items };
    }
    try {
      return await fetchBridgeJson('/atg/inbox', { timeoutMs: 4_000 });
    } catch {
      const items = loadInboxFromDisk();
      return { ok: true, action: 'inbox', count: items.length, items };
    }
  }

  if (action === 'clear_inbox') {
    if (serverOwned) {
      saveInboxToDisk([]);
      return { ok: true, action: 'clear_inbox', cleared: true };
    }
    try {
      return await fetchBridgeJson('/atg/inbox/clear', { method: 'POST', body: {}, timeoutMs: 4_000 });
    } catch {
      saveInboxToDisk([]);
      return { ok: true, action: 'clear_inbox', cleared: true };
    }
  }

  // Forward browser action to the Chrome extension (directly if owned, or via loopback proxy)
  const { action: _ignored, timeoutMs, ...args } = params || {};
  if (serverOwned) {
    const out = await enqueueLocalCommand(action, args, timeoutMs || 25_000);
    return { ok: true, action, ...out };
  }
  return await fetchBridgeJson('/atg/exec', {
    method: 'POST',
    body: { action, args, timeoutMs: timeoutMs || 25_000 },
    timeoutMs: (Number(timeoutMs) || 25_000) + 3_000,
  });
}
