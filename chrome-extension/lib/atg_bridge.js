// © France Student [ATG] — Pont MCP local bidirectionnel (Chrome Extension <-> Antigravity / fs-atg).
// Communique uniquement avec 127.0.0.1 (boucle locale), jamais sur le réseau.

import * as browser from "./browser.js";
import * as cdp from "./cdp.js";

export const DEFAULT_ATG_PORT = 52010;
const EXT_VERSION = chrome.runtime?.getManifest?.()?.version || "1.2.0";

let polling = false;
let connected = false;
let lastError = "";
let workingTabId = null;

export async function getAtgConfig() {
  const s = await chrome.storage.local.get(["atgBridgeEnabled", "atgBridgePort", "readOnly"]);
  return {
    enabled: s.atgBridgeEnabled !== false,
    port: Math.max(1024, Math.min(65535, Number(s.atgBridgePort) || DEFAULT_ATG_PORT)),
    readOnly: Boolean(s.readOnly),
  };
}

export function getAtgStatus() {
  return { connected, polling, lastError, extVersion: EXT_VERSION };
}

function baseUrl(port) {
  return `http://127.0.0.1:${port}`;
}

async function resolveTargetTab(explicitTabId = null) {
  if (explicitTabId) {
    const t = await chrome.tabs.get(Number(explicitTabId)).catch(() => null);
    if (t) return t;
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (active) return active;
  if (workingTabId) {
    const prev = await chrome.tabs.get(workingTabId).catch(() => null);
    if (prev) return prev;
  }
  const all = await chrome.tabs.query({}).catch(() => []);
  return all.find((t) => browser.isScriptable(t.url)) || all[0] || null;
}

// ---------- Extracteur Markdown propre (injecté dans l'onglet actif) ----------
function domToMarkdown(maxChars) {
  const root =
    document.querySelector("article, main, [role='main'], .markdown-body, .prose") ||
    document.body;
  if (!root) return { url: location.href, title: document.title, markdown: "" };

  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "CANVAS", "IFRAME", "NAV", "FOOTER", "ASIDE"]);
  const lines = [];
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      const t = clean(node.nodeValue);
      if (t) lines.push(t);
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (SKIP.has(tag)) return;
    const st = getComputedStyle(node);
    if (st.display === "none" || st.visibility === "hidden") return;

    if (/^H[1-6]$/.test(tag)) {
      const lvl = Number(tag[1]);
      const txt = clean(node.innerText);
      if (txt) lines.push(`\n${"#".repeat(lvl)} ${txt}\n`);
      return;
    }
    if (tag === "PRE") {
      const code = String(node.innerText || "").trim();
      if (code) lines.push(`\n\`\`\`\n${code.slice(0, 4000)}\n\`\`\`\n`);
      return;
    }
    if (tag === "LI") {
      const txt = clean(node.innerText);
      if (txt) lines.push(`- ${txt}`);
      return;
    }
    if (tag === "A") {
      const txt = clean(node.innerText);
      const href = node.href || "";
      if (txt && href && /^https?:\/\//i.test(href)) {
        lines.push(`[${txt}](${href})`);
        return;
      }
    }
    if (tag === "P" || tag === "BLOCKQUOTE") {
      const txt = clean(node.innerText);
      if (txt) lines.push(tag === "BLOCKQUOTE" ? `\n> ${txt}\n` : `\n${txt}\n`);
      return;
    }
    for (const child of node.childNodes) walk(child);
  }

  walk(root);
  const md = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars || 14000);
  return { url: location.href, title: document.title, markdown: md };
}

async function runMarkdownExtract(tabId, maxChars = 14000) {
  const tab = await chrome.tabs.get(tabId);
  if (!browser.isScriptable(tab.url)) {
    throw new Error("Page interne du navigateur non scriptable.");
  }
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: domToMarkdown,
    args: [Math.min(Math.max(Number(maxChars) || 14000, 1000), 30000)],
  });
  return res?.result || { url: tab.url, title: tab.title, markdown: "" };
}

async function runDebugPage(tabId, args = {}) {
  const tab = await chrome.tabs.get(tabId);
  let snap = null;
  if (browser.isScriptable(tab.url)) {
    snap = await browser.snapshot(tabId).catch(() => null);
  }
  let consoleText = "";
  let networkText = "";
  let cdpAttached = false;
  try {
    await cdp.ensure(tabId);
    cdpAttached = true;
    consoleText = cdp.formatConsole(tabId, { limit: Number(args.limit) || 35, level: args.level || "" });
    networkText = cdp.formatNetwork(tabId, { limit: Number(args.limit) || 35, failedOnly: args.failedOnly !== false });
  } catch (e) {
    consoleText = `DevTools non attaché : ${e.message}`;
  }
  const summary = [
    `URL : ${tab.url || ""}`,
    `Titre : ${tab.title || ""}`,
    `Onglet : #${tabId} · DevTools : ${cdpAttached ? "actif" : "indisponible"}`,
    "",
    "=== Console ===",
    consoleText,
    "",
    "=== Réseau (échecs / 4xx-5xx) ===",
    networkText || "(aucune requête en échec)",
    "",
    snap ? `=== Page (${snap.elements.length} éléments interactifs, scroll ${snap.scrollY}/${snap.scrollHeight}px) ===\n${snap.text.slice(0, 2500)}` : "=== Page non scriptable ===",
  ].join("\n");

  return {
    output: summary,
    data: {
      tabId,
      url: tab.url,
      title: tab.title,
      cdpAttached,
      console: consoleText,
      network: networkText,
      elementsCount: snap?.elements?.length ?? 0,
    },
  };
}

async function runCookiesInfo(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.url || !/^https?:\/\//i.test(tab.url)) {
    return { output: "Aucun cookie HTTP(S) sur cette page.", data: { cookies: [] } };
  }
  const cookies = await chrome.cookies.getAll({ url: tab.url });
  const safe = cookies.map((c) => ({
    name: c.name,
    domain: c.domain,
    path: c.path,
    secure: Boolean(c.secure),
    httpOnly: Boolean(c.httpOnly),
    sameSite: c.sameSite,
    session: Boolean(c.session),
  }));
  const text = safe.length
    ? safe.map((c) => `${c.name} (${c.domain}${c.path}) ${c.httpOnly ? "HttpOnly " : ""}${c.secure ? "Secure" : ""}`.trim()).join("\n")
    : "Aucun cookie trouvé pour cette origine.";
  return { output: text, data: { url: tab.url, count: safe.length, cookies: safe } };
}

async function blobToDataUrl(blob) {
  if (!blob) return null;
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type || "image/jpeg"};base64,${btoa(bin)}`;
}

async function executeMcpCommand(cmd, cfg) {
  const action = String(cmd?.action || "").trim();
  const args = cmd?.args && typeof cmd.args === "object" ? cmd.args : {};

  if (cfg.readOnly && browser.WRITE_ACTIONS.has(action)) {
    throw new Error(`Action « ${action} » bloquée : mode Lecture seule activé dans l'extension Chrome.`);
  }

  const target = await resolveTargetTab(args.tabId);
  if (!target && action !== "newtab" && action !== "tabs") {
    throw new Error("Aucun onglet Chrome actif disponible.");
  }

  const ctx = { tabId: target?.id ?? workingTabId, shot: null };
  if (ctx.tabId && browser.isScriptable(target?.url)) {
    void browser.overlayShow(ctx.tabId, `ATG MCP · ${action}`);
  }

  try {
    if (action === "extract_markdown") {
      const md = await runMarkdownExtract(ctx.tabId, args.maxChars);
      return {
        output: `# ${md.title}\nURL : ${md.url}\n\n${md.markdown}`,
        data: md,
        tab: { id: ctx.tabId, title: md.title, url: md.url },
      };
    }
    if (action === "debug_page") {
      const dbg = await runDebugPage(ctx.tabId, args);
      return { ...dbg, tab: { id: ctx.tabId, title: target?.title, url: target?.url } };
    }
    if (action === "cookies_info") {
      const ck = await runCookiesInfo(ctx.tabId);
      return { ...ck, tab: { id: ctx.tabId, title: target?.title, url: target?.url } };
    }

    const output = await browser.execute(action, args, ctx);
    workingTabId = ctx.tabId;
    const screenshotDataUrl = ctx.shot ? await blobToDataUrl(ctx.shot) : null;
    const freshTab = ctx.tabId ? await chrome.tabs.get(ctx.tabId).catch(() => target) : target;
    return {
      output,
      ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
      ...(freshTab ? { tab: { id: freshTab.id, title: freshTab.title, url: freshTab.url } } : {}),
    };
  } finally {
    if (ctx.tabId) {
      setTimeout(() => { void browser.overlayHide(ctx.tabId); }, 1200);
    }
  }
}

export async function pushContextToAtg({ type = "page", tabId = null, selectionText = "", note = "", includeScreenshot = false } = {}) {
  const cfg = await getAtgConfig();
  const tab = await resolveTargetTab(tabId);
  if (!tab) throw new Error("Aucun onglet actif à envoyer.");

  let text = String(selectionText || "").trim();
  let markdown = "";
  let consoleErrors = [];
  let failedRequests = [];
  let screenshotDataUrl = null;

  if (type === "debug_page") {
    const dbg = await runDebugPage(tab.id, { failedOnly: true });
    text = dbg.output;
    consoleErrors = String(dbg.data?.console || "").split("\n").filter(Boolean).slice(0, 30);
    failedRequests = String(dbg.data?.network || "").split("\n").filter(Boolean).slice(0, 30);
  } else if (!text && browser.isScriptable(tab.url)) {
    const md = await runMarkdownExtract(tab.id, 14000).catch(() => null);
    markdown = md?.markdown || "";
    text = markdown || (await browser.pageContext(tab.id).catch(() => ({ text: "" }))).text;
  }

  if (includeScreenshot) {
    const blob = await browser.captureTab(tab.id).catch(() => null);
    if (blob) screenshotDataUrl = await blobToDataUrl(blob);
  }

  const res = await fetch(`${baseUrl(cfg.port)}/ext/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type,
      title: tab.title || "",
      url: tab.url || "",
      note,
      text,
      markdown,
      consoleErrors,
      failedRequests,
      ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
    }),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || "Pont France Student [ATG] injoignable sur 127.0.0.1.");
  }
  connected = true;
  lastError = "";
  return data;
}

async function pollOnce() {
  const cfg = await getAtgConfig();
  if (!cfg.enabled) {
    connected = false;
    return 15_000;
  }
  const [activeTab, allTabs] = await Promise.all([
    resolveTargetTab().catch(() => null),
    chrome.tabs.query({}).catch(() => []),
  ]);
  const res = await fetch(`${baseUrl(cfg.port)}/ext/poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-FS-Ext-Version": EXT_VERSION },
    body: JSON.stringify({
      extVersion: EXT_VERSION,
      readOnly: cfg.readOnly,
      tabsCount: allTabs.length,
      activeTab: activeTab ? { id: activeTab.id, title: activeTab.title || "", url: activeTab.url || "" } : null,
      waitMs: 18_000,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  connected = true;
  lastError = "";

  const cmds = Array.isArray(payload?.commands) ? payload.commands : [];
  for (const cmd of cmds) {
    try {
      const result = await executeMcpCommand(cmd, cfg);
      await fetch(`${baseUrl(cfg.port)}/ext/result`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cmd.id, ok: true, ...result }),
      });
    } catch (err) {
      await fetch(`${baseUrl(cfg.port)}/ext/result`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cmd.id, ok: false, error: String(err?.message || err) }),
      }).catch(() => {});
    }
  }
  return 150;
}

export function startAtgBridge() {
  if (polling) return;
  polling = true;
  void (async () => {
    let backoffMs = 2_000;
    while (polling) {
      try {
        const nextDelay = await pollOnce();
        backoffMs = 2_000;
        await new Promise((r) => setTimeout(r, nextDelay));
      } catch (err) {
        connected = false;
        lastError = String(err?.message || "ATG non démarré");
        await new Promise((r) => setTimeout(r, backoffMs));
        backoffMs = Math.min(10_000, Math.round(backoffMs * 1.5));
      }
    }
  })();
}
