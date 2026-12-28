import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST_SCRIPT = path.join(ROOT_DIR, 'sidecar_host.mjs');
const SIDECAR_MAIN = path.join(ROOT_DIR, 'plugin', 'sidecars', 'fs_atg_panel', 'main.mjs');

function rawRequest({ port, method = 'GET', reqPath = '/', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: reqPath,
      headers,
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function startSidecar({ token, canaryKey = 'DUMMY_CANARY_KEY_CWE942_306' } = {}) {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'fsatg-sidecar-sec-'));
  const env = {
    ...process.env,
    FS_ATG_STATE_DIR: stateDir,
    FS_ATG_API_KEY: canaryKey,
    FSATG_SIDECAR_MAIN: SIDECAR_MAIN,
    FSATG_PANEL_PORT: '0',
  };
  if (token !== undefined) env.FSATG_PANEL_TOKEN = token;
  else delete env.FSATG_PANEL_TOKEN;

  const proc = spawn(process.execPath, [HOST_SCRIPT], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
  });

  let stdout = '';
  let stderr = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { proc.kill(); } catch {}
      reject(new Error(`Timeout starting sidecar_host.mjs: ${stderr}`));
    }, 15_000);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      const m = /FSATG_PANEL_URL=(http:\/\/127\.0\.0\.1:(\d+)\/)/.exec(stdout);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`sidecar_host exited early (${code}): ${stderr}`));
    });
  });

  const parsed = new URL(url);
  const port = Number(parsed.port);

  async function stop() {
    try { proc.kill('SIGTERM'); } catch {}
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 2000);
      proc.once('exit', () => { clearTimeout(t); resolve(); });
    });
    await rm(stateDir, { recursive: true, force: true });
  }

  return { proc, url, port, origin: parsed.origin, host: parsed.host, stdout, stop };
}

test('sidecar_host enforces strict Host/Origin checks, per-launch token auth, and exact HTTP methods', async (t) => {
  const token = crypto.randomBytes(32).toString('hex');
  const canaryKey = 'DUMMY_CANARY_KEY_CWE942_306';
  const sidecar = await startSidecar({ token, canaryKey });
  t.after(() => sidecar.stop());

  // 1. Cross-origin OPTIONS preflight must be rejected with 403 and no ACAO header
  const preflight = await rawRequest({
    port: sidecar.port,
    method: 'OPTIONS',
    reqPath: '/api/key',
    headers: {
      Host: sidecar.host,
      Origin: 'https://example.invalid',
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(preflight.status, 403);
  assert.equal(preflight.headers['access-control-allow-origin'], undefined);
  assert.equal(preflight.headers['cache-control'], 'no-store');

  // 2. Cross-origin POST /api/key and /api/mcp-hub rejected with 403 (even if token were guessed)
  for (const [reqPath, payload] of [
    ['/api/key', '{"action":"reveal"}'],
    ['/api/mcp-hub', '{"action":"list"}'],
  ]) {
    const res = await rawRequest({
      port: sidecar.port,
      method: 'POST',
      reqPath,
      headers: {
        Host: sidecar.host,
        Origin: 'https://example.invalid',
        'Content-Type': 'application/json',
        'X-FSATG-Token': token,
      },
      body: payload,
    });
    assert.equal(res.status, 403, `expected 403 for cross-origin ${reqPath}`);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(res.body.includes(canaryKey), false);
  }

  // 3. Origin: null rejected with 403
  const nullOrigin = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/api/state',
    headers: {
      Host: sidecar.host,
      Origin: 'null',
      'X-FSATG-Token': token,
    },
  });
  assert.equal(nullOrigin.status, 403);
  assert.equal(nullOrigin.headers['access-control-allow-origin'], undefined);

  // 4. DNS rebinding / mismatched Host header rejected with 403
  for (const badHost of ['attacker.example', `attacker.example:${sidecar.port}`, '127.0.0.1:1', 'localhost:' + sidecar.port]) {
    const res = await rawRequest({
      port: sidecar.port,
      method: 'POST',
      reqPath: '/api/key',
      headers: {
        Host: badHost,
        'Content-Type': 'application/json',
        'X-FSATG-Token': token,
      },
      body: '{"action":"reveal"}',
    });
    assert.equal(res.status, 403, `expected 403 for Host: ${badHost}`);
    assert.equal(res.body.includes(canaryKey), false);
  }

  // 5. Missing or invalid token on /api/* returns 401 with Cache-Control: no-store
  for (const [method, reqPath, body] of [
    ['POST', '/api/key', '{"action":"reveal"}'],
    ['GET', '/api/state', ''],
    ['POST', '/api/mcp-hub', '{"action":"list"}'],
    ['GET', '/api/chrome/download', ''],
  ]) {
    const noTok = await rawRequest({
      port: sidecar.port,
      method,
      reqPath,
      headers: { Host: sidecar.host, 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(noTok.status, 401, `expected 401 without token on ${method} ${reqPath}`);
    assert.equal(noTok.headers['cache-control'], 'no-store');
    assert.equal(noTok.headers['access-control-allow-origin'], undefined);
    assert.equal(noTok.body.includes(canaryKey), false);

    const badTok = await rawRequest({
      port: sidecar.port,
      method,
      reqPath,
      headers: {
        Host: sidecar.host,
        'Content-Type': 'application/json',
        'X-FSATG-Token': '0'.repeat(token.length),
      },
      body,
    });
    assert.equal(badTok.status, 401, `expected 401 with bad token on ${method} ${reqPath}`);
  }

  // 6. Valid token via X-FSATG-Token with same-origin Origin succeeds on POST /api/key
  const validKey = await rawRequest({
    port: sidecar.port,
    method: 'POST',
    reqPath: '/api/key',
    headers: {
      Host: sidecar.host,
      Origin: sidecar.origin,
      'Content-Type': 'application/json',
      'X-FSATG-Token': token,
    },
    body: '{"action":"reveal"}',
  });
  assert.equal(validKey.status, 200);
  assert.equal(validKey.headers['cache-control'], 'no-store');
  assert.equal(validKey.headers['access-control-allow-origin'], undefined);

  // 7. Valid token via Authorization: Bearer succeeds on GET /api/state and GET /api/diagnostics
  const validState = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/api/state',
    headers: {
      Host: sidecar.host,
      Origin: sidecar.origin,
      Authorization: `Bearer ${token}`,
    },
  });
  assert.equal(validState.status, 200);
  assert.equal(validState.headers['cache-control'], 'no-store');

  const validDiag = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/api/diagnostics',
    headers: {
      Host: sidecar.host,
      'X-FSATG-Token': token,
    },
  });
  assert.equal(validDiag.status, 200);

  const validMcpDiag = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/api/mcp-diagnostics',
    headers: {
      Host: sidecar.host,
      'X-FSATG-Token': token,
    },
  });
  assert.equal(validMcpDiag.status, 200);

  // 8. Cross-method fallback removed: GET on POST-only /api/key returns 405
  const wrongMethodPostOnly = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/api/key',
    headers: {
      Host: sidecar.host,
      'X-FSATG-Token': token,
    },
  });
  assert.equal(wrongMethodPostOnly.status, 405);
  assert.equal(wrongMethodPostOnly.headers.allow, 'POST');
  assert.equal(wrongMethodPostOnly.body.includes(canaryKey), false);

  // POST on GET-only /api/state returns 405
  const wrongMethodGetOnly = await rawRequest({
    port: sidecar.port,
    method: 'POST',
    reqPath: '/api/state',
    headers: {
      Host: sidecar.host,
      'X-FSATG-Token': token,
    },
  });
  assert.equal(wrongMethodGetOnly.status, 405);
  assert.equal(wrongMethodGetOnly.headers.allow, 'GET');

  // 9. Static panel pages and scripts load with 200 for valid Host without custom header
  const homePage = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/',
    headers: { Host: sidecar.host },
  });
  assert.equal(homePage.status, 200);
  assert.match(homePage.body, /\/panel-api\.js/);

  const panelApiScript = await rawRequest({
    port: sidecar.port,
    method: 'GET',
    reqPath: '/panel-api.js',
    headers: { Host: sidecar.host },
  });
  assert.equal(panelApiScript.status, 200);
  assert.match(panelApiScript.body, /X-FSATG-Token/);
});

test('sidecar_host generates a random token automatically when FSATG_PANEL_TOKEN is unset and never prints it', async (t) => {
  const sidecar = await startSidecar({ token: undefined });
  t.after(() => sidecar.stop());

  assert.doesNotMatch(sidecar.stdout, /TOKEN/i);

  const res = await rawRequest({
    port: sidecar.port,
    method: 'POST',
    reqPath: '/api/key',
    headers: {
      Host: sidecar.host,
      'Content-Type': 'application/json',
    },
    body: '{"action":"reveal"}',
  });
  assert.equal(res.status, 401);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  assert.equal(res.body.includes('DUMMY_CANARY_KEY_CWE942_306'), false);
});
