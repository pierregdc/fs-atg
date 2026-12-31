import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

class MockEventEmitter {
  constructor() {
    this.listeners = new Set();
    this.event = listener => {
      this.listeners.add(listener);
      return { dispose: () => this.listeners.delete(listener) };
    };
  }
  fire(value) {
    for (const listener of [...this.listeners]) listener(value);
  }
  dispose() {
    this.listeners.clear();
  }
}

async function bundleExtensionModules(vscode) {
  const dir = await mkdtemp(join(tmpdir(), 'fs-atg-panel-cache-'));
  const entry = join(dir, 'entry.ts');
  const outfile = join(dir, 'bundle.cjs');
  const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
  await writeFile(entry, `
    export { FranceStudentClient, FsError } from ${JSON.stringify(join(srcDir, 'api.ts'))};
    export { QuotaGuard } from ${JSON.stringify(join(srcDir, 'quota.ts'))};
    export { Orchestrator } from ${JSON.stringify(join(srcDir, 'orchestrator.ts'))};
    export { PanelProvider } from ${JSON.stringify(join(srcDir, 'panel.ts'))};
  `, 'utf8');
  await build({
    entryPoints: [entry],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['vscode'],
    outfile,
  });
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return vscode;
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return {
      mods: require(outfile),
      dispose: () => rm(dir, { recursive: true, force: true }),
    };
  } finally {
    Module._load = originalLoad;
  }
}

async function createHarness(t, { chatId = 'chat-1', usagePercent = 42, extensionPath } = {}) {
  const counts = {
    chatContext: 0,
    compactChatContext: 0,
    secretGet: 0,
    hasKey: 0,
    postMessage: 0,
  };
  let workspaceUri = 'file:///workspace-a';
  const posted = [];
  let chatContextHandler = async id => {
    counts.chatContext += 1;
    return new Response(JSON.stringify({ chatId: id, usagePercent }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    const method = (init?.method || 'GET').toUpperCase();
    if (target.includes('/chats/') && target.endsWith('/context')) {
      const id = target.split('/chats/')[1].split('/context')[0];
      if (method === 'POST') {
        counts.compactChatContext += 1;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return chatContextHandler(id);
    }
    if (target.endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'haiku-1' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (target.endsWith('/user/usage')) {
      return new Response(JSON.stringify({ remainingPercent: 88 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  t.after(() => { globalThis.fetch = origFetch; });

  const vscode = {
    EventEmitter: MockEventEmitter,
    ConfigurationTarget: { Global: 1 },
    workspace: {
      get workspaceFolders() {
        return [{ uri: { toString: () => workspaceUri } }];
      },
      getConfiguration: () => ({ get: (_key, fallback) => fallback, update: async () => {} }),
      onDidChangeConfiguration: () => ({ dispose: () => {} }),
    },
    window: {
      showWarningMessage: () => {},
      setStatusBarMessage: () => {},
    },
    commands: { executeCommand: async () => {} },
  };

  const { mods, dispose } = await bundleExtensionModules(vscode);
  t.after(dispose);

  const secrets = {
    get: async () => { counts.secretGet += 1; return 'fs-test-key'; },
    store: async () => {},
    delete: async () => {},
  };
  const workspaceStateMap = new Map();
  if (chatId) workspaceStateMap.set('fsatg.directChats', { [workspaceUri]: chatId });
  const ctx = {
    secrets,
    globalState: { get: (_k, d) => d, update: async () => {} },
    workspaceState: {
      get: (k, d) => (workspaceStateMap.has(k) ? workspaceStateMap.get(k) : d),
      update: async (k, v) => { workspaceStateMap.set(k, v); },
    },
  };

  const client = new mods.FranceStudentClient(secrets);
  const origHasKey = client.hasKey.bind(client);
  client.hasKey = async () => {
    counts.hasKey += 1;
    return origHasKey();
  };
  const quota = new mods.QuotaGuard(client);
  const log = { write: () => {}, open: () => {}, dispose: () => {} };
  const orch = new mods.Orchestrator(client, quota, log, ctx);
  const panel = new mods.PanelProvider(client, quota, orch, extensionPath);
  t.after(() => {
    panel.dispose();
    orch.dispose();
  });

  function createView(visible = true) {
    const visibilityEmitter = new MockEventEmitter();
    const disposeEmitter = new MockEventEmitter();
    const messageEmitter = new MockEventEmitter();
    const view = {
      visible,
      webview: {
        options: {},
        html: '',
        onDidReceiveMessage: messageEmitter.event,
        postMessage: payload => {
          counts.postMessage += 1;
          posted.push(payload);
          return Promise.resolve(true);
        },
      },
      onDidChangeVisibility: visibilityEmitter.event,
      onDidDispose: disposeEmitter.event,
      setVisible(next) {
        view.visible = next;
        visibilityEmitter.fire(undefined);
      },
      fireDispose() {
        disposeEmitter.fire(undefined);
      },
      sendMessage(msg) {
        messageEmitter.fire(msg);
      },
    };
    return view;
  }

  return {
    mods,
    client,
    quota,
    orch,
    panel,
    counts,
    posted,
    workspaceStateMap,
    createView,
    setWorkspaceUri: next => { workspaceUri = next; },
    setChatContextHandler: fn => { chatContextHandler = fn; },
    resetCounts: () => {
      counts.chatContext = 0;
      counts.compactChatContext = 0;
      counts.secretGet = 0;
      counts.hasKey = 0;
      counts.postMessage = 0;
      posted.length = 0;
    },
  };
}

test('PanelProvider: hidden legacy view skips pushes, network calls, and SecretStorage reads', async t => {
  const h = await createHarness(t);
  await h.orch.models();
  h.resetCounts();

  const view = h.createView(false);
  h.panel.resolveWebviewView(view);

  for (let i = 0; i < 5; i++) {
    h.orch.emitter.fire({ id: 'job-1', status: 'running' });
    await wait(20);
  }
  await wait(180);

  assert.equal(h.counts.postMessage, 0);
  assert.equal(h.counts.chatContext, 0);
  assert.equal(h.counts.secretGet, 0);

  // Becoming visible pushes the latest state right away.
  view.setVisible(true);
  await wait(180);

  assert.equal(h.counts.postMessage, 1);
  assert.equal(h.counts.chatContext, 1);
  assert.equal(h.counts.hasKey, 1);
  assert.equal(h.posted[0].type, 'state');
  assert.equal(h.posted[0].hasKey, true);
  assert.deepEqual(h.posted[0].session, { chatId: 'chat-1', usagePercent: 42 });
});

test('PanelProvider: sidecar iframe mode skips pushes, network calls, and SecretStorage reads', async t => {
  const extDir = await mkdtemp(join(tmpdir(), 'fs-atg-sidecar-test-'));
  t.after(() => rm(extDir, { recursive: true, force: true }));
  await writeFile(join(extDir, 'sidecar_host.mjs'), `
    console.log('FSATG_PANEL_URL=http://127.0.0.1:43210/');
    setInterval(() => {}, 1000);
  `, 'utf8');

  const h = await createHarness(t, { extensionPath: extDir });
  await h.orch.models();
  h.resetCounts();

  const view = h.createView(true);
  h.panel.resolveWebviewView(view);

  for (let i = 0; i < 5; i++) {
    h.orch.emitter.fire({ id: 'job-1', status: 'running' });
    await wait(20);
  }
  await wait(180);

  assert.equal(h.counts.postMessage, 0);
  assert.equal(h.counts.chatContext, 0);
  assert.equal(h.counts.secretGet, 0);
});

test('PanelProvider: visible streaming caches session status and calls hasKey at most once per push', async t => {
  const h = await createHarness(t);
  await h.orch.models();
  h.resetCounts();

  const view = h.createView(true);
  h.panel.resolveWebviewView(view);

  for (let i = 0; i < 4; i++) {
    h.orch.emitter.fire({ id: 'job-1', status: 'running' });
    await wait(140);
  }
  await wait(160);

  assert.equal(h.counts.postMessage, 4);
  assert.equal(h.counts.chatContext, 1, 'session status must be cached within TTL during streaming');
  assert.equal(h.counts.hasKey, 4, 'state() must call hasKey() at most once per refresh');
  assert.equal(h.counts.secretGet, 5, '1 SecretStorage read for the single chatContext + 1 per push');
});

test('PanelProvider: overlapping pushes coalesce without concurrent state() calls and cancel on dispose', async t => {
  const h = await createHarness(t);
  await h.orch.models();
  h.resetCounts();

  let activeStateCalls = 0;
  let maxConcurrent = 0;
  let releaseFirst;
  const firstEntered = new Promise(resolve => {
    const origHasKey = h.client.hasKey.bind(h.client);
    let first = true;
    h.client.hasKey = async () => {
      activeStateCalls += 1;
      maxConcurrent = Math.max(maxConcurrent, activeStateCalls);
      try {
        if (first) {
          first = false;
          resolve();
          await new Promise(r => { releaseFirst = r; });
        }
        return await origHasKey();
      } finally {
        activeStateCalls -= 1;
      }
    };
  });

  const view = h.createView(true);
  h.panel.resolveWebviewView(view);

  h.orch.emitter.fire({ id: 'job-1', status: 'running' });
  await firstEntered;

  // Fire several events while the first state() is still in flight.
  for (let i = 0; i < 5; i++) {
    h.orch.emitter.fire({ id: 'job-1', status: 'running' });
  }
  await wait(160);
  assert.equal(maxConcurrent, 1, 'state() must never run concurrently');
  assert.equal(h.counts.postMessage, 0);

  releaseFirst();
  await wait(80);
  assert.equal(maxConcurrent, 1);
  assert.equal(h.counts.postMessage, 2, 'first in-flight push plus one coalesced trailing refresh');

  // Pending push timer is cleared on view dispose.
  h.resetCounts();
  h.orch.emitter.fire({ id: 'job-1', status: 'running' });
  view.fireDispose();
  await wait(180);
  assert.equal(h.counts.postMessage, 0);
});

test('Orchestrator.session: TTL cache, in-flight deduplication, invalidation, workspace switch, and error handling', async t => {
  const h = await createHarness(t, { chatId: 'chat-a', usagePercent: 31 });
  await h.orch.models();
  h.resetCounts();

  // Concurrent calls share a single in-flight request.
  const [r1, r2, r3] = await Promise.all([
    h.orch.session('status'),
    h.orch.session('status'),
    h.orch.session('status'),
  ]);
  assert.deepEqual(r1, { chatId: 'chat-a', usagePercent: 31 });
  assert.deepEqual(r2, { chatId: 'chat-a', usagePercent: 31 });
  assert.deepEqual(r3, { chatId: 'chat-a', usagePercent: 31 });
  assert.equal(h.counts.chatContext, 1);

  // Cached within TTL.
  const cached = await h.orch.session('status');
  assert.deepEqual(cached, { chatId: 'chat-a', usagePercent: 31 });
  assert.equal(h.counts.chatContext, 1);

  // force = true bypasses cache.
  const forced = await h.orch.session('status', true);
  assert.deepEqual(forced, { chatId: 'chat-a', usagePercent: 31 });
  assert.equal(h.counts.chatContext, 2);

  // refreshDiagnostics() forces a fresh session reading.
  await h.orch.refreshDiagnostics();
  assert.equal(h.counts.chatContext, 3);

  // Explicit panel session message forces a fresh session reading.
  const view = h.createView(true);
  h.panel.resolveWebviewView(view);
  view.sendMessage({ type: 'session', action: 'status' });
  await wait(50);
  assert.equal(h.counts.chatContext, 4);

  // compact invalidates cache and fetches live status.
  await h.orch.session('compact');
  assert.equal(h.counts.compactChatContext, 1);
  assert.equal(h.counts.chatContext, 5);

  // Workspace switch / chatId change ignores previous chatId cache.
  h.workspaceStateMap.set('fsatg.directChats', {
    'file:///workspace-a': 'chat-a',
    'file:///workspace-b': 'chat-b',
  });
  h.setWorkspaceUri('file:///workspace-b');
  const switched = await h.orch.session('status');
  assert.deepEqual(switched, { chatId: 'chat-b', usagePercent: 31 });
  assert.equal(h.counts.chatContext, 6);

  // session('new') removes chatId and invalidates cache.
  const reset = await h.orch.session('new');
  assert.deepEqual(reset, { chatId: undefined, usagePercent: undefined });
  assert.equal(h.counts.chatContext, 6);

  // Failed chatContext response is not cached.
  h.workspaceStateMap.set('fsatg.directChats', { 'file:///workspace-b': 'chat-err' });
  let shouldFail = true;
  h.setChatContextHandler(async () => {
    h.counts.chatContext += 1;
    if (shouldFail) {
      return new Response(JSON.stringify({ error: 'boom' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ usagePercent: 55 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  const failed = await h.orch.session('status');
  assert.deepEqual(failed, { chatId: 'chat-err', usagePercent: undefined });
  assert.equal(h.counts.chatContext, 7);

  shouldFail = false;
  const recovered = await h.orch.session('status');
  assert.deepEqual(recovered, { chatId: 'chat-err', usagePercent: 55 });
  assert.equal(h.counts.chatContext, 8);
});
