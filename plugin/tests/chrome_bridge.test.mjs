import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHROME_ACTIONS,
  CHROME_EXTENSION_ZIP_PATH,
  CHROME_READ_ACTIONS,
  CHROME_WRITE_ACTIONS,
  ensureChromeBridgeServer,
  executeChromeAction,
  getChromeBridgeStatus,
  stopChromeBridgeServer,
} from '../chrome_bridge.mjs';
import { DEFAULT_STATE, MCP_TOOL_CATALOG } from '../fs_core.mjs';

const PLUGIN_DIR = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const REPO_DIR = join(PLUGIN_DIR, '..');

test('Manifest Chrome du dépôt', { skip: !existsSync(join(REPO_DIR, 'chrome-extension')) && !existsSync(join(REPO_DIR, '.git')) && 'Plugin installé seul' }, () => {
  const manifest = JSON.parse(readFileSync(join(REPO_DIR, 'chrome-extension', 'manifest.json'), 'utf-8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '1.3.0');
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.host_permissions.includes('http://127.0.0.1/*'));
});

test('v2.11.0 Extension Chrome (fs_chrome) : pont MCP local, commandes, boîte de réception, sécurité plan & archive ZIP', async () => {
  assert.ok(MCP_TOOL_CATALOG.some((t) => t.name === 'fs_chrome'));
  assert.ok(CHROME_READ_ACTIONS.includes('debug_page'));
  assert.ok(CHROME_READ_ACTIONS.includes('extract_markdown'));
  assert.ok(CHROME_WRITE_ACTIONS.includes('click'));
  assert.ok(CHROME_ACTIONS.includes('inbox'));

  // 1. Archive ZIP téléchargeable & manifest MV3 v1.3.0 valides
  assert.ok(existsSync(CHROME_EXTENSION_ZIP_PATH), 'fs-atg-chrome-extension.zip manquant');
  assert.ok(statSync(CHROME_EXTENSION_ZIP_PATH).size > 40_000, 'Archive ZIP trop petite');
  // 2. Enregistrement MCP & carte UI dans le panneau
  const mcpSrc = readFileSync(join(PLUGIN_DIR, 'mcp_server.mjs'), 'utf-8');
  assert.match(mcpSrc, /registerTool\(\s*'fs_chrome'/);
  const html = readFileSync(join(PLUGIN_DIR, 'sidecars', 'fs_atg_panel', 'index.html'), 'utf-8');
  assert.match(html, /id="chromeExtDownloadBtn"/);
  assert.match(html, /\/api\/chrome\/download/);

  // 3. Optionnel par défaut (chromeExtensionEnabled === false) & blocage écriture en mode plan
  assert.equal(DEFAULT_STATE.chromeExtensionEnabled, false);
  const disabledStatus = await executeChromeAction({ action: 'status' }, { chromeExtensionEnabled: false });
  assert.equal(disabledStatus.ok, true);
  assert.equal(disabledStatus.enabled, false);
  await assert.rejects(
    () => executeChromeAction({ action: 'read' }, { chromeExtensionEnabled: false }),
    /optionnelle désactivée/i,
  );
  await assert.rejects(
    () => executeChromeAction({ action: 'click', ref: 1 }, { permissionMode: 'plan', chromeExtensionEnabled: true }),
    /Lecture seule \(plan\)/i,
  );

  // 4. Test bout-en-bout du pont HTTP loopback (127.0.0.1) : heartbeat -> commande -> résultat -> push inbox
  const testPort = 52199;
  const started = await ensureChromeBridgeServer({ port: testPort });
  assert.equal(started.ok, true);
  assert.equal(started.owned, true);
  try {
    // Heartbeat de l'extension simulée
    const hb = await fetch(`http://127.0.0.1:${testPort}/ext/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extVersion: '1.3.0',
        readOnly: false,
        tabsCount: 4,
        activeTab: { id: 42, title: 'App Locale', url: 'http://localhost:3000' },
        immediate: true,
      }),
    });
    assert.equal(hb.status, 200);
    const st = await getChromeBridgeStatus({ port: testPort });
    assert.equal(st.connected, true);
    assert.equal(st.tabsCount, 4);
    assert.equal(st.activeTab.url, 'http://localhost:3000');

    // Simule un long-poll qui répond à une commande debug_page
    const pollPromise = fetch(`http://127.0.0.1:${testPort}/ext/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extVersion: '1.3.0', waitMs: 4000 }),
    }).then((r) => r.json());

    const execPromise = executeChromeAction({ action: 'debug_page', failedOnly: true }, { port: testPort, permissionMode: 'acceptEdits' });

    const polled = await pollPromise;
    assert.equal(polled.ok, true);
    assert.equal(polled.commands.length, 1);
    assert.equal(polled.commands[0].action, 'debug_page');

    await fetch(`http://127.0.0.1:${testPort}/ext/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: polled.commands[0].id,
        ok: true,
        output: 'URL : http://localhost:3000\n=== Console ===\nTypeError: boom',
        tab: { id: 42, title: 'App Locale', url: 'http://localhost:3000' },
      }),
    });

    const execRes = await execPromise;
    assert.equal(execRes.ok, true);
    assert.match(execRes.output, /TypeError: boom/);

    // Push depuis Chrome (bouton → ATG) puis lecture + nettoyage inbox
    const pushRes = await fetch(`http://127.0.0.1:${testPort}/ext/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'page', title: 'Doc API', url: 'https://example.com', markdown: '# Hello' }),
    }).then((r) => r.json());
    assert.equal(pushRes.ok, true);

    const inbox = await executeChromeAction({ action: 'inbox' }, { port: testPort });
    assert.ok(inbox.count >= 1);
    assert.equal(inbox.items[0].title, 'Doc API');

    const cleared = await executeChromeAction({ action: 'clear_inbox' }, { port: testPort });
    assert.equal(cleared.cleared, true);
  } finally {
    stopChromeBridgeServer();
  }
});
