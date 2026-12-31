import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const panelDir = new URL('../plugin/sidecars/fs_atg_panel/', import.meta.url);
const panelPath = new URL('index.html', panelDir);
const panelPreScripts = ['panel-state.js', 'panel-api.js'].map((name) => ({
  name,
  code: readFileSync(new URL(name, panelDir), 'utf8'),
}));
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse',
]);

function camelToDash(s) {
  return s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

function parseAttributes(raw) {
  const attrs = new Map();
  const re = /([:@\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.set(name, val);
  }
  return attrs;
}

function createPanelHarness(html) {
  const metrics = {
    getBoundingClientRect: 0,
    readAfterWriteTransitions: 0,
    innerHTMLWrites: 0,
    innerHTMLById: Object.create(null),
    pillStyleWrites: 0,
    dirtyLayout: false,
    rectOffsetX: 0,
    opLog: [],
    recordOps: false,
  };

  function markWrite(detail = 'write') {
    metrics.dirtyLayout = true;
    if (metrics.recordOps) metrics.opLog.push({ type: 'write', detail });
  }

  function resetMetrics() {
    metrics.getBoundingClientRect = 0;
    metrics.readAfterWriteTransitions = 0;
    metrics.innerHTMLWrites = 0;
    metrics.innerHTMLById = Object.create(null);
    metrics.pillStyleWrites = 0;
    metrics.dirtyLayout = false;
    metrics.opLog = [];
  }

  function matchesSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    sel = sel.trim();
    if (!sel || sel === '*') return true;
    const notMatches = [];
    sel = sel.replace(/:not\(([^)]+)\)/g, (_, inner) => {
      notMatches.push(inner.trim());
      return '';
    });
    for (const neg of notMatches) {
      if (matchesSimple(el, neg)) return false;
    }
    const attrMatches = [];
    sel = sel.replace(/\[([^\]]+)\]/g, (_, inner) => {
      attrMatches.push(inner.trim());
      return '';
    });
    for (const attrExpr of attrMatches) {
      const eqIdx = attrExpr.indexOf('=');
      if (eqIdx === -1) {
        if (!el.hasAttribute(attrExpr)) return false;
      } else {
        const k = attrExpr.slice(0, eqIdx).trim();
        const v = attrExpr.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (el.getAttribute(k) !== v) return false;
      }
    }
    const tokens = sel.match(/(^[a-zA-Z0-9_-]+)|([#.][a-zA-Z0-9_-]+)/g) || [];
    for (const tok of tokens) {
      if (tok.startsWith('#')) {
        if (el.id !== tok.slice(1)) return false;
      } else if (tok.startsWith('.')) {
        if (!el.classList.contains(tok.slice(1))) return false;
      } else {
        if (el.tagName !== tok.toUpperCase()) return false;
      }
    }
    return true;
  }

  function matchesComplex(el, selector, scopeEl = null) {
    for (const part of selector.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith(':scope')) {
        const rest = trimmed.slice(':scope'.length).trim();
        if (rest.startsWith('>')) {
          const childSel = rest.slice(1).trim();
          if (el.parentElement === scopeEl && matchesSimple(el, childSel)) return true;
        } else if (matchesSimple(el, rest)) {
          return true;
        }
        continue;
      }
      const steps = trimmed.replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
      let cur = el;
      let i = steps.length - 1;
      if (!matchesSimple(cur, steps[i])) continue;
      i--;
      let ok = true;
      while (i >= 0) {
        if (steps[i] === '>') {
          i--;
          cur = cur.parentElement;
          if (!cur || !matchesSimple(cur, steps[i])) { ok = false; break; }
          i--;
        } else {
          let anc = cur.parentElement;
          let found = false;
          while (anc) {
            if (matchesSimple(anc, steps[i])) { cur = anc; found = true; break; }
            anc = anc.parentElement;
          }
          if (!found) { ok = false; break; }
          i--;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...cls) {
      let changed = false;
      for (const c of cls) if (c && !this._set.has(c)) { this._set.add(c); changed = true; }
      if (changed) markWrite('classList.add');
    }
    remove(...cls) {
      let changed = false;
      for (const c of cls) if (this._set.delete(c)) changed = true;
      if (changed) markWrite('classList.remove');
    }
    toggle(c, force) {
      const want = force === undefined ? !this._set.has(c) : Boolean(force);
      if (want) this.add(c); else this.remove(c);
      return want;
    }
    contains(c) { return this._set.has(c); }
    toString() { return [...this._set].join(' '); }
  }

  class MockElement {
    constructor(tagName) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.parentElement = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._textContent = '';
      this._innerHTML = '';
      this.value = '';
      this.checked = false;
      this.defaultChecked = false;
      this.disabled = false;
      this.tabIndex = 0;
      this.clientLeft = 0;
      this.clientTop = 0;
      this.offsetHeight = 32;
      this.offsetWidth = 120;
      this.classList = new MockClassList(this);
      this.options = [];
      const el = this;
      this._styleProps = new Map();
      this.style = new Proxy(this._styleProps, {
        get(target, prop) {
          if (prop === 'setProperty') {
            return (k, v) => {
              target.set(k, String(v));
              markWrite(`style.setProperty:${k}`);
              if (el.classList.contains('nav-pill-indicator')) metrics.pillStyleWrites++;
            };
          }
          if (prop === 'removeProperty') {
            return (k) => { target.delete(k); markWrite(`style.removeProperty:${k}`); };
          }
          if (prop === 'getPropertyValue') {
            return (k) => target.get(k) || '';
          }
          return target.get(camelToDash(String(prop))) || '';
        },
        set(target, prop, val) {
          target.set(camelToDash(String(prop)), String(val));
          markWrite(`style.${String(prop)}`);
          if (el.classList.contains('nav-pill-indicator')) metrics.pillStyleWrites++;
          return true;
        },
      });
      this.dataset = new Proxy({}, {
        get(_, prop) {
          return el._attrs.get('data-' + camelToDash(String(prop)));
        },
        set(_, prop, val) {
          el._attrs.set('data-' + camelToDash(String(prop)), String(val));
          return true;
        },
        deleteProperty(_, prop) {
          el._attrs.delete('data-' + camelToDash(String(prop)));
          return true;
        },
      });
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._syncFrom(v); markWrite('className'); }
    get hidden() { return this._attrs.has('hidden'); }
    set hidden(v) {
      const cur = this._attrs.has('hidden');
      if (Boolean(v) !== cur) {
        if (v) this._attrs.set('hidden', ''); else this._attrs.delete('hidden');
        markWrite('hidden');
      }
    }
    get open() { return this._attrs.has('open'); }
    set open(v) {
      const cur = this._attrs.has('open');
      if (Boolean(v) !== cur) {
        if (v) this._attrs.set('open', ''); else this._attrs.delete('open');
        markWrite('open');
      }
    }
    get inert() { return this._attrs.has('inert'); }
    set inert(v) {
      if (v) this._attrs.set('inert', ''); else this._attrs.delete('inert');
      markWrite('inert');
    }
    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this._attrs.set('title', String(v)); }
    get textContent() { return this._textContent; }
    set textContent(v) { this._textContent = String(v ?? ''); markWrite('textContent'); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      metrics.innerHTMLWrites++;
      if (this.id) metrics.innerHTMLById[this.id] = (metrics.innerHTMLById[this.id] || 0) + 1;
      markWrite(`innerHTML:${this.id || this.tagName}`);
      this.children = [];
      parseFragmentInto(this._innerHTML, this);
    }
    get firstElementChild() { return this.children[0] || null; }
    setAttribute(k, v) {
      const key = k.toLowerCase();
      this._attrs.set(key, String(v));
      if (key === 'class') this.classList._syncFrom(v);
      if (key === 'value') this.value = String(v);
      if (key === 'checked') { this.checked = true; this.defaultChecked = true; }
      markWrite(`setAttribute:${key}`);
    }
    removeAttribute(k) { this._attrs.delete(k.toLowerCase()); markWrite(`removeAttribute:${k}`); }
    getAttribute(k) {
      const key = k.toLowerCase();
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(k.toLowerCase()); }
    append(...nodes) {
      for (const n of nodes) {
        if (n instanceof MockElement) {
          n.parentElement = this;
          this.children.push(n);
        }
      }
      markWrite('append');
    }
    appendChild(n) { this.append(n); return n; }
    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (n instanceof MockElement) {
          n.parentElement = this;
          this.children.unshift(n);
        }
      }
      markWrite('prepend');
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    insertBefore(node, ref) {
      if (!(node instanceof MockElement)) return node;
      if (node.parentElement) node.remove();
      node.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
      markWrite('insertBefore');
      return node;
    }
    before(...nodes) {
      if (!this.parentElement) return;
      for (const n of nodes) {
        if (n instanceof MockElement) this.parentElement.insertBefore(n, this);
      }
    }
    after(...nodes) {
      if (!this.parentElement) return;
      const parent = this.parentElement;
      const idx = parent.children.indexOf(this);
      let ref = idx >= 0 ? parent.children[idx + 1] || null : null;
      for (const n of nodes) {
        if (n instanceof MockElement) parent.insertBefore(n, ref);
      }
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
      markWrite('remove');
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesComplex(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) { return matchesComplex(this, sel); }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesComplex(ch, sel, this)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getBoundingClientRect() {
      metrics.getBoundingClientRect++;
      if (metrics.recordOps) metrics.opLog.push({ type: 'read', detail: this.id || this.tagName });
      if (metrics.dirtyLayout) {
        metrics.readAfterWriteTransitions++;
        metrics.dirtyLayout = false;
      }
      const idx = this.parentElement ? Math.max(0, this.parentElement.children.indexOf(this)) : 0;
      const left = 10 + idx * 60 + metrics.rectOffsetX;
      return { left, top: 10, width: 58, height: 28, right: left + 58, bottom: 38 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatchEvent(ev) {
      const list = this._listeners.get(ev.type) || [];
      for (const fn of list) fn(ev);
    }
    focus() {}
    blur() {}
    scrollIntoView() {}
    animate() { return { cancel() {} }; }
  }

  class MockDetailsElement extends MockElement {
    constructor() { super('DETAILS'); }
  }

  function parseFragmentInto(markup, root) {
    const stack = [root];
    const tagRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)([^>]*?)(\/?)>/g;
    let m;
    while ((m = tagRe.exec(markup))) {
      if (m[0].startsWith('<!--')) continue;
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName === closeTag) { stack.length = i; break; }
        }
        continue;
      }
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      const selfClose = Boolean(m[4]) || VOID_TAGS.has(tag);
      const el = tag === 'details' ? new MockDetailsElement() : new MockElement(tag);
      const attrs = parseAttributes(attrStr);
      for (const [k, v] of attrs) el.setAttribute(k, v);
      const parent = stack[stack.length - 1];
      el.parentElement = parent;
      parent.children.push(el);
      if (tag === 'select') el.options = [new MockElement('option')];
      if (!selfClose) stack.push(el);
    }
  }

  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<script\b/i);
  const body = new MockElement('body');
  const documentElement = new MockElement('html');
  documentElement.append(body);
  parseFragmentInto(bodyMatch ? bodyMatch[1] : '', body);

  const idCache = new Map();
  function findById(node, id) {
    if (node.id === id) return node;
    for (const ch of node.children) {
      const r = findById(ch, id);
      if (r) return r;
    }
    return null;
  }

  const docListeners = new Map();
  const document = {
    body,
    documentElement,
    hidden: false,
    fonts: { ready: Promise.resolve() },
    createElement: (tag) => (String(tag).toLowerCase() === 'details' ? new MockDetailsElement() : new MockElement(tag)),
    getElementById: (id) => {
      const cached = idCache.get(id);
      if (cached && cached.id === id) return cached;
      const found = findById(body, id);
      if (found) idCache.set(id, found);
      return found;
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent: (ev) => {
      for (const fn of docListeners.get(ev.type) || []) fn(ev);
    },
  };

  const storage = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };

  const rafQueue = [];
  const timerQueue = [];
  const winListeners = new Map();
  let fakeNow = 1_770_000_000_000;
  const FakeDate = class extends Date {
    constructor(...args) {
      super(...(args.length ? args : [fakeNow]));
    }
    static now() { return fakeNow; }
  };

  const sandbox = {
    console,
    Math,
    Date: FakeDate,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    Promise,
    Error,
    RegExp,
    Intl,
    URL,
    URLSearchParams,
    Headers,
    AbortController,
    crypto: globalThis.crypto,
    encodeURIComponent,
    decodeURIComponent,
    HTMLDetailsElement: MockDetailsElement,
    Option: class Option extends MockElement { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } },
    Event: class Event { constructor(type) { this.type = type; } },
    document,
    localStorage,
    navigator: { clipboard: { writeText: async () => {} } },
    location: { reload() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => 'rgb(15, 17, 23)' }),
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    setTimeout: (cb, ms) => { timerQueue.push({ cb, ms }); return timerQueue.length; },
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) }),
    Notification: { permission: 'denied' },
    scrollTo: () => {},
    innerWidth: 420,
    innerHeight: 800,
    scrollY: 0,
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchWindowEvent: (type, ev) => {
      for (const fn of winListeners.get(type) || []) fn(ev);
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map((m) => m[1])
    .filter((s) => s.trim().length > 100);
  vm.createContext(sandbox);
  for (const pre of panelPreScripts) {
    vm.runInContext(pre.code, sandbox, { filename: `panel/${pre.name}` });
  }
  vm.runInContext(scripts[0], sandbox, { filename: 'panel/index.html' });
  while (rafQueue.length) rafQueue.shift()();

  return {
    sandbox,
    document,
    metrics,
    resetMetrics,
    flushRafs() { while (rafQueue.length) rafQueue.shift()(); },
    flushTimers() { while (timerQueue.length) timerQueue.shift().cb(); },
    advanceTime(ms) { fakeNow += ms; },
    getNow() { return fakeNow; },
  };
}

function makeSampleState(now) {
  const modelCatalog = Array.from({ length: 30 }, (_, i) => ({
    id: `model-${i + 1}`,
    name: `Model ${i + 1}`,
    provider: i % 3 === 0 ? 'Anthropic' : i % 3 === 1 ? 'OpenAI' : 'Mistral',
    tier: i < 10 ? 'heavy' : i < 20 ? 'medium' : 'light',
    quotaExempt: i >= 26,
    contextWindow: 128000,
    isNew: i === 0,
    bestCategories: ['code_arch', 'web_research'],
  }));
  const categories = Array.from({ length: 12 }, (_, i) => ({
    id: i === 0 ? 'code_arch' : i === 1 ? 'web_research' : i === 2 ? 'image_generation' : `cat_${i}`,
    label: `Catégorie ${i + 1}`,
    shortLabel: `Cat ${i + 1}`,
    description: `Description ${i + 1}`,
    primary: { max: 'model-1', deep: 'model-11', standard: 'model-21', auto: 'model-11' },
    chains: {
      max: ['model-1', 'model-2', 'model-3'],
      deep: ['model-11', 'model-12', 'model-21'],
      standard: ['model-21', 'model-27'],
      auto: ['model-11', 'model-21'],
    },
    imageModels: i === 2
      ? { max: 'gpt-image-2.6-sunburst', deep: 'gpt-image-2.6-flare', standard: 'gpt-image-2.5-flare', auto: 'gpt-image-2.6-flare' }
      : undefined,
  }));
  return {
    ok: true,
    hasKey: true,
    mode: 'eco',
    routingProfile: 'auto',
    permissionMode: 'acceptEdits',
    reasoningEffort: 'deep',
    quotaStrategy: 'fs_priority',
    webSearchMode: 'auto',
    canvasMode: 'on',
    imageGenMode: 'auto',
    autoDelegate: true,
    cutoff: 15,
    quota: { remainingPct: 72, at: now - 30_000 },
    modelAvailability: { available: true },
    modelCatalog,
    models: modelCatalog.map((m) => m.id),
    tierModels: {
      heavy: modelCatalog.filter((m) => m.tier === 'heavy'),
      medium: modelCatalog.filter((m) => m.tier === 'medium'),
      light: modelCatalog.filter((m) => m.tier === 'light'),
    },
    imageModels: [
      { id: 'gpt-image-2.6-sunburst', name: 'GPT Image 2.6 Sunburst' },
      { id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare' },
    ],
    imageModelsMeta: { activeModel: 'gpt-image-2.6-flare' },
    imageModelPreference: 'auto',
    routingMatrix: { categories, mistralSeparated: ['ministral-14b-latest'] },
    undoEntries: Array.from({ length: 5 }, (_, i) => ({ id: `u-${i}`, rel: `src/file${i}.ts`, action: 'edit', at: now - 120_000 })),
    directChats: { 'workspace:demo::claude-sonnet': 'chat-123', 'workspace:demo::gpt-6.2-sol': 'chat-456' },
    modelTest: {
      running: false,
      finishedAt: now - 60_000,
      done: 30,
      total: 30,
      availableCount: 28,
      unavailableCount: 2,
      chatsCreated: 1,
      chatsCleaned: 1,
      results: { 'model-1': { ok: true }, 'model-11': { ok: true } },
    },
    active: [],
    history: [],
    updateStatus: { ok: true, localVersion: '2.20.1', updateAvailable: false },
  };
}

test('steady-state render ticks avoid redundant innerHTML writes and batch liquid-pill reads across tabs', async () => {
  const html = await readFile(panelPath, 'utf8');
  const h = createPanelHarness(html);
  h.sandbox.__state = makeSampleState(h.getNow());
  vm.runInContext('stateLoad = "ready"; S = __state; render();', h.sandbox);
  h.flushRafs();

  const guardedIds = ['undoPopoverList', 'routingPreviewGrid', 'routingMatrixBody', 'directChatsList', 'modelTestBar'];

  for (const scenario of [
    { name: 'dash', setup: 'switchTab("dash");', maxRectsPerTick: 4 },
    { name: 'settings', setup: 'switchTab("settings");', maxRectsPerTick: 4 },
    { name: 'models_catalog', setup: 'switchTab("models"); switchModelsSubTab("catalog");', maxRectsPerTick: 4 },
    { name: 'models_matrix', setup: 'switchTab("models"); switchModelsSubTab("matrix");', maxRectsPerTick: 4 },
  ]) {
    vm.runInContext(scenario.setup + ' render();', h.sandbox);
    h.flushRafs();
    h.resetMetrics();

    const ticks = 25;
    for (let i = 0; i < ticks; i++) {
      vm.runInContext('render();', h.sandbox);
      h.flushRafs();
    }

    for (const id of guardedIds) {
      assert.equal(h.metrics.innerHTMLById[id] || 0, 0, `${scenario.name}: expected 0 redundant innerHTML writes on #${id}`);
    }
    assert.equal(h.metrics.pillStyleWrites, 0, `${scenario.name}: expected 0 redundant pill style writes on steady-state ticks`);
    assert.ok(
      h.metrics.getBoundingClientRect <= ticks * scenario.maxRectsPerTick,
      `${scenario.name}: expected <= ${ticks * scenario.maxRectsPerTick} getBoundingClientRect calls, got ${h.metrics.getBoundingClientRect}`
    );
    assert.ok(
      h.metrics.readAfterWriteTransitions <= ticks,
      `${scenario.name}: expected at most 1 batched layout read transition per tick (${ticks}), got ${h.metrics.readAfterWriteTransitions}`
    );
  }
});

test('refreshAllLiquidPills performs all layout reads strictly before any style/DOM writes and skips hidden/closed/inert containers', async () => {
  const html = await readFile(panelPath, 'utf8');
  const h = createPanelHarness(html);
  h.sandbox.__state = makeSampleState(h.getNow());
  vm.runInContext('stateLoad = "ready"; S = __state; switchTab("dash"); render();', h.sandbox);
  h.flushRafs();

  // Open a details fold and force a geometry shift so all visible pills must write styles
  const quickOptsFold = h.document.getElementById('quickOptsFold');
  assert.ok(quickOptsFold, 'expected #quickOptsFold details element');
  quickOptsFold.open = true;
  h.metrics.rectOffsetX = 12;
  h.resetMetrics();
  h.metrics.recordOps = true;

  vm.runInContext('refreshAllLiquidPills(document, false);', h.sandbox);

  const firstWriteIdx = h.metrics.opLog.findIndex((op) => op.type === 'write');
  const lastReadIdx = h.metrics.opLog.reduce((acc, op, idx) => (op.type === 'read' ? idx : acc), -1);
  assert.ok(lastReadIdx >= 0, 'expected visible pills to be measured');
  assert.ok(firstWriteIdx > lastReadIdx, `expected all reads (last=${lastReadIdx}) before first write (first=${firstWriteIdx})`);
  assert.equal(h.metrics.readAfterWriteTransitions, 0, 'expected zero read-after-write transitions inside refreshAllLiquidPills');

  // Verify inert model drawers are skipped on Models tab
  h.metrics.recordOps = false;
  vm.runInContext('switchTab("models"); switchModelsSubTab("catalog"); render();', h.sandbox);
  h.flushRafs();
  const cards = h.document.getElementById('modelList').querySelectorAll('.model-card');
  assert.equal(cards.length, 30, 'expected 30 rendered model cards');
  h.resetMetrics();
  vm.runInContext('refreshAllLiquidPills($("modelList"), false);', h.sandbox);
  assert.equal(h.metrics.getBoundingClientRect, 0, 'collapsed [inert] model cards must skip getBoundingClientRect');

  // Expanding one model card removes inert and positions its pill immediately
  const firstCard = cards[0];
  firstCard.querySelector('.mc-details').inert = false;
  h.resetMetrics();
  h.sandbox.__card = firstCard;
  vm.runInContext('refreshAllLiquidPills(__card, false);', h.sandbox);
  assert.equal(h.metrics.getBoundingClientRect, 2, 'expanded model card should measure its .policy-seg pill immediately');
});

test('guarded innerHTML writers still update when state or relative timestamps change', async () => {
  const html = await readFile(panelPath, 'utf8');
  const h = createPanelHarness(html);
  h.sandbox.__state = makeSampleState(h.getNow());
  vm.runInContext('stateLoad = "ready"; S = __state; switchTab("models"); switchModelsSubTab("matrix"); render();', h.sandbox);
  h.flushRafs();
  h.resetMetrics();

  // 1. Undo popover updates when relative time label changes (advance clock by 5 minutes)
  h.advanceTime(5 * 60_000);
  vm.runInContext('render();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.undoPopoverList, 1, 'undoPopoverList should update when fmtAgo label changes');

  // Steady-state tick right after should not rewrite
  vm.runInContext('render();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.undoPopoverList, 1, 'undoPopoverList should skip when unchanged');

  // 2. Direct chats updates when S.directChats changes
  h.sandbox.__state.directChats['workspace:demo::claude-opus'] = 'chat-789';
  vm.runInContext('render();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.directChatsList, 1, 'directChatsList should update on new chat entry');

  // 3. Model test bar updates across running -> progress (and matrix updates because S.modelTest.results changed)
  h.sandbox.__state.modelTest = { running: true, done: 3, total: 30, currentModel: 'model-4', availableCount: 2, chatsCreated: 1 };
  vm.runInContext('render();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.modelTestBar, 1, 'modelTestBar should update when test starts running');
  assert.equal(h.metrics.innerHTMLById.routingMatrixBody, 1, 'routingMatrixBody should update when modelTest.results changes');
  vm.runInContext('render();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.modelTestBar, 1, 'modelTestBar should skip when progress is unchanged');
  assert.equal(h.metrics.innerHTMLById.routingMatrixBody, 1, 'routingMatrixBody should skip when modelTest.results is unchanged');
  h.sandbox.__state.modelTest.done = 4;
  vm.runInContext('render();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.modelTestBar, 2, 'modelTestBar should update when progress advances');

  // 4. Routing matrix updates on search query and expanded category change
  h.document.getElementById('matrixSearch').value = 'Catégorie 1';
  vm.runInContext('renderRoutingMatrix();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.routingMatrixBody, 2, 'routingMatrixBody should update on search query change');
  vm.runInContext('renderRoutingMatrix();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.routingMatrixBody, 2, 'routingMatrixBody should skip on identical query');
  vm.runInContext('expandedMatrixCats.add("code_arch"); renderRoutingMatrix();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.routingMatrixBody, 3, 'routingMatrixBody should update when category expands');

  // 5. Routing preview skips while hidden, updates once unhidden and when effort changes
  vm.runInContext('switchTab("dash");', h.sandbox);
  const previewGrid = h.document.getElementById('routingPreviewGrid');
  const hiddenBridge = previewGrid.closest('[hidden]');
  assert.ok(hiddenBridge, 'routingPreviewGrid starts inside a hidden compatibility container');
  assert.equal(h.metrics.innerHTMLById.routingPreviewGrid || 0, 0, 'routingPreviewGrid skips while hidden');
  hiddenBridge.hidden = false;
  const closedDetails = previewGrid.closest('details:not([open])');
  if (closedDetails) closedDetails.open = true;
  vm.runInContext('renderRoutingPreview();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.routingPreviewGrid, 1, 'routingPreviewGrid renders when visible');
  vm.runInContext('renderRoutingPreview();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.routingPreviewGrid, 1, 'routingPreviewGrid skips when effort/models unchanged');
  h.sandbox.__state.reasoningEffort = 'max';
  vm.runInContext('renderRoutingPreview();', h.sandbox);
  assert.equal(h.metrics.innerHTMLById.routingPreviewGrid, 2, 'routingPreviewGrid updates when reasoningEffort changes');
});

test('animated clicks bypass render batching, details toggle positions pills, and theme changes update tints', async () => {
  const html = await readFile(panelPath, 'utf8');
  const h = createPanelHarness(html);
  h.sandbox.__state = makeSampleState(h.getNow());
  vm.runInContext('stateLoad = "ready"; S = __state; switchTab("dash"); render();', h.sandbox);
  h.flushRafs();

  // Animated syncLiquidPill runs immediately even if pendingRenderPills is active
  h.resetMetrics();
  vm.runInContext('pendingRenderPills = new Set(); syncLiquidPill($("mainTabs"), { animate: true, popIcon: true }); pendingRenderPills = null;', h.sandbox);
  assert.equal(h.metrics.getBoundingClientRect, 2, 'animated syncLiquidPill must bypass render deferral');

  // Opening a <details> triggers the document toggle listener and positions its pills
  const quickOptsFold = h.document.getElementById('quickOptsFold');
  quickOptsFold.open = true;
  h.resetMetrics();
  h.document.dispatchEvent({ type: 'toggle', target: quickOptsFold });
  assert.ok(h.metrics.getBoundingClientRect >= 2, 'opening <details> must immediately position its liquid pills');

  // Toggling ui-liquid-glass updates pill tints even when geometry is unchanged
  h.resetMetrics();
  h.document.body.classList.add('ui-liquid-glass');
  vm.runInContext('refreshAllLiquidPills(document, false);', h.sandbox);
  assert.ok(h.metrics.pillStyleWrites >= 3, 'toggling ui-liquid-glass must update --pill-bg/--pill-tint/--pill-border');

  // Receiving theme-change message invalidates pillLastRect and re-applies styles
  h.resetMetrics();
  h.sandbox.dispatchWindowEvent('message', { data: { type: 'theme-change' } });
  h.flushTimers();
  h.flushRafs();
  assert.ok(h.metrics.pillStyleWrites >= 3, 'theme-change message must invalidate pill cache and re-apply pill styles');
});
