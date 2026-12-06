// © France Student — Outils développeur du navigateur pour le mode agent (console, réseau, JavaScript).
// Utilise chrome.debugger (protocole DevTools). Chrome affiche une bannière tant que l'agent est attaché.

const VERSION = "1.3";
const MAX_LOG = 300;
const sessions = new Map(); // tabId -> { logs: [], net: [], byId: Map }
let listening = false;

const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));
const push = (arr, item) => { arr.push(item); if (arr.length > MAX_LOG) arr.shift(); };

function fmtArg(a) {
  if (!a) return "";
  if (a.value !== undefined) return typeof a.value === "string" ? a.value : JSON.stringify(a.value);
  return a.description || a.unserializableValue || a.type || "";
}

function onEvent(src, method, p) {
  const s = sessions.get(src.tabId);
  if (!s) return;
  const now = Date.now();
  switch (method) {
    case "Runtime.consoleAPICalled":
      push(s.logs, { t: now, level: p.type, text: cut(p.args.map(fmtArg).join(" "), 600) });
      break;
    case "Runtime.exceptionThrown":
      push(s.logs, { t: now, level: "exception", text: cut(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "Exception", 600) });
      break;
    case "Log.entryAdded":
      push(s.logs, { t: now, level: p.entry.level, text: cut(`${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ""}`, 600) });
      break;
    case "Network.requestWillBeSent": {
      const rec = { id: ++s.n, requestId: p.requestId, method: p.request.method, url: p.request.url, type: p.type || "", status: null, mime: "", error: "", t0: p.timestamp };
      push(s.net, rec);
      s.byId.set(p.requestId, rec);
      break;
    }
    case "Network.responseReceived": {
      const r = s.byId.get(p.requestId);
      if (r) { r.status = p.response.status; r.mime = p.response.mimeType || ""; }
      break;
    }
    case "Network.loadingFinished": {
      const r = s.byId.get(p.requestId);
      if (r) r.ms = Math.round((p.timestamp - r.t0) * 1000);
      break;
    }
    case "Network.loadingFailed": {
      const r = s.byId.get(p.requestId);
      if (r) r.error = p.errorText || "échec";
      break;
    }
    default:
  }
}

export async function hasPermission() {
  try { return !!chrome.debugger && (await chrome.permissions.contains({ permissions: ["debugger"] })); } catch (_) { return false; }
}

export const send = (tabId, method, params = {}) => chrome.debugger.sendCommand({ tabId }, method, params);

/** Attache le débogueur à l'onglet (une seule fois) et commence à enregistrer console et réseau. */
export async function ensure(tabId) {
  if (sessions.has(tabId)) return;
  if (!(await hasPermission())) throw new Error("Permission « débogueur » non accordée : désactive puis réactive Agent pour l'accepter.");
  if (!listening) {
    chrome.debugger.onEvent.addListener(onEvent);
    chrome.debugger.onDetach.addListener((src) => sessions.delete(src.tabId));
    listening = true;
  }
  try {
    await chrome.debugger.attach({ tabId }, VERSION);
  } catch (e) {
    throw new Error(`Impossible d'attacher le débogueur à cet onglet (${e.message}). Ferme les outils développeur de cet onglet puis réessaie.`);
  }
  sessions.set(tabId, { logs: [], net: [], byId: new Map(), n: 0 });
  for (const m of ["Runtime.enable", "Log.enable", "Network.enable", "Page.enable"]) await send(tabId, m).catch(() => {});
}

export async function detachAll() {
  const ids = [...sessions.keys()];
  sessions.clear();
  await Promise.all(ids.map((tabId) => chrome.debugger.detach({ tabId }).catch(() => {})));
}

const hhmmss = (t) => new Date(t).toLocaleTimeString("fr-FR");

export function formatConsole(tabId, { limit = 40, level = "" } = {}) {
  const s = sessions.get(tabId);
  let rows = s ? s.logs : [];
  if (level) rows = rows.filter((r) => r.level === level || (level === "error" && r.level === "exception"));
  rows = rows.slice(-Math.min(Math.max(Number(limit) || 40, 1), 200));
  if (!rows.length) return "Console vide (aucun message depuis que l'agent est attaché à l'onglet).";
  return rows.map((r) => `${hhmmss(r.t)} [${r.level}] ${r.text}`).join("\n");
}

export function formatNetwork(tabId, { limit = 40, filter = "", failedOnly = false } = {}) {
  const s = sessions.get(tabId);
  let rows = s ? s.net : [];
  if (filter) rows = rows.filter((r) => r.url.toLowerCase().includes(String(filter).toLowerCase()));
  if (failedOnly) rows = rows.filter((r) => r.error || (r.status && r.status >= 400));
  rows = rows.slice(-Math.min(Math.max(Number(limit) || 40, 1), 200));
  if (!rows.length) return "Aucune requête réseau enregistrée (depuis que l'agent est attaché à l'onglet).";
  return rows.map((r) => `#${r.id} ${r.method} ${r.status ?? "…"} ${r.type} ${cut(r.url, 160)}${r.ms != null ? ` ${r.ms}ms` : ""}${r.error ? ` ERREUR ${r.error}` : ""}`).join("\n");
}

export async function responseBody(tabId, id) {
  const s = sessions.get(tabId);
  const rec = s?.net.find((r) => r.id === Number(id));
  if (!rec) throw new Error(`Requête #${id} introuvable (voir fsbrowser network).`);
  const r = await send(tabId, "Network.getResponseBody", { requestId: rec.requestId });
  const body = r.base64Encoded ? "(contenu binaire non affiché)" : r.body;
  return `#${rec.id} ${rec.method} ${rec.url} → ${rec.status}\n${cut(body, 12000)}`;
}

export async function evaluate(tabId, code) {
  const r = await send(tabId, "Runtime.evaluate", { expression: String(code), returnByValue: true, awaitPromise: true, userGesture: true, timeout: 10000 });
  if (r.exceptionDetails) throw new Error(cut(r.exceptionDetails.exception?.description || r.exceptionDetails.text || "Exception JavaScript", 800));
  const v = r.result;
  if (v.type === "undefined") return "undefined";
  const out = v.value !== undefined ? (typeof v.value === "string" ? v.value : JSON.stringify(v.value)) : (v.description || v.type);
  return cut(out, 12000);
}
