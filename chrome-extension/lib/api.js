// © France Student — Client de l'API France Student pour l'extension Chrome.
// Auth : le navigateur est déjà connecté à ia.francestudent.org ; on échange le cookie de session
// contre un jeton d'accès court (GET /api/auth/api-token), comme le client de bureau.
// Jamais de mot de passe stocké. Jeton manuel possible en secours (réglages).

export const DEFAULT_API = "https://api.francestudent.org";
export const WEB_ORIGIN = "https://ia.francestudent.org";

export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let tokenCache = null; // { token, exp } (secondes)

const num = (v) => {
  if (typeof v === "number" && v > 0) return Math.floor(v);
  if (typeof v === "string" && /^\d+$/.test(v.trim())) return parseInt(v, 10);
  return null;
};

/** Extrait { token, exp } d'une réponse /api/auth/api-token (même logique que le client de bureau). */
export function parseTokenJson(j, now = Date.now() / 1000) {
  const token = typeof j?.accessToken === "string" ? j.accessToken.trim() : "";
  if (!token) return null;
  let exp = num(j.expiresAt);
  if (exp && exp > 1e12) exp = Math.floor(exp / 1000);
  if (!exp || exp <= now) {
    const inN = num(j.expiresIn);
    exp = inN ? now + inN : now + 300;
  }
  return { token, exp };
}

async function opts() {
  return chrome.storage.local.get({ apiBase: DEFAULT_API, manualToken: "" });
}


const FS_HEADERS = { Accept: "application/json", "francestudent-client-platform": "web_fs_ai", "francestudent-client-version": "4005601" };

/** Choix A : appel direct depuis l'extension (cookies FS + règle DNR qui impose l'origine du site). Aucun onglet. */
async function fetchDirect(path) {
  await ensureOriginRule();
  let headers = { ...FS_HEADERS };
  try {
    const c = await chrome.cookies?.get({ url: WEB_ORIGIN, name: "francestudent-device-id" });
    if (c?.value) headers["francestudent-device-id"] = decodeURIComponent(c.value);
  } catch (_) { /* cookie absent */ }
  const r = await fetch(`${WEB_ORIGIN}${path}`, { credentials: "include", headers });
  let json = null;
  try { json = await r.json(); } catch (_) { /* pas de JSON */ }
  return { status: r.status, json };
}

/** Choix B : onglet FS (existant, sinon onglet inactif refermé aussitôt). */
async function fetchViaTab(path) {
  let tab = (await chrome.tabs.query({ url: `${WEB_ORIGIN}/*` }))[0];
  let created = false;
  if (!tab) {
    tab = await chrome.tabs.create({ url: `${WEB_ORIGIN}/`, active: false });
    created = true;
    await new Promise((resolve) => {
      const done = (id, info) => { if (id === tab.id && info.status === "complete") { chrome.tabs.onUpdated.removeListener(done); resolve(); } };
      chrome.tabs.onUpdated.addListener(done);
      setTimeout(() => { chrome.tabs.onUpdated.removeListener(done); resolve(); }, 15000);
    });
  }
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      args: [path, FS_HEADERS],
      func: async (p, base) => {
        const dev = (document.cookie.match(/(?:^|;\s*)francestudent-device-id=([^;]+)/) || [])[1] || "";
        const headers = { ...base };
        if (dev) headers["francestudent-device-id"] = decodeURIComponent(dev);
        try {
          const r = await fetch(p, { credentials: "include", headers });
          let json = null;
          try { json = await r.json(); } catch (_) { /* pas de JSON */ }
          return { status: r.status, json };
        } catch (e) {
          return { status: 0, json: null };
        }
      },
    });
    return res?.result || { status: 0, json: null };
  } finally {
    if (created) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/** Choix C : document hors écran contenant une iframe du site FS (script injecté dans l'iframe fait l'appel). */
async function fetchViaOffscreen(path) {
  if (!chrome.offscreen) return { status: 0, json: null };
  try {
    await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["IFRAME_SCRIPTING"], justification: "Appeler l'API France Student depuis l'origine du site." });
  } catch (e) {
    if (!/single|already/i.test(String(e?.message))) throw e;
  }
  const id = Math.random().toString(36).slice(2);
  try {
    return await new Promise((resolve) => {
      const onMsg = (m) => { if (m?.type === "fs-bridge-result" && m.id === id) { chrome.runtime.onMessage.removeListener(onMsg); resolve({ status: m.status, json: m.json }); } };
      chrome.runtime.onMessage.addListener(onMsg);
      setTimeout(() => { chrome.runtime.onMessage.removeListener(onMsg); resolve({ status: 0, json: null }); }, 20000);
      chrome.runtime.sendMessage({ type: "fs-bridge-request", id, path, headers: FS_HEADERS }).catch(() => {});
    });
  } finally {
    chrome.offscreen.closeDocument().catch(() => {});
  }
}

/** Appel GET vers le site FS : A (direct) → B (onglet) → C (hors écran). Retourne le premier résultat exploitable. */
async function webFetchJson(path) {
  let last = { status: 0, json: null };
  for (const step of [fetchDirect, fetchViaTab, fetchViaOffscreen]) {
    try {
      const r = await step(path);
      if (r.status === 200 && r.json) return r;
      if (r.status) last = r;
    } catch (_) { /* étape suivante */ }
  }
  return last;
}

export async function getToken(force = false) {
  const { manualToken } = await opts();
  if (manualToken && manualToken.trim()) return manualToken.replace(/^Bearer\s+/i, "").trim();
  const now = Date.now() / 1000;
  if (!force && tokenCache && tokenCache.exp - 30 > now) return tokenCache.token;
  let j = null;
  try {
    // Le serveur refuse (403) les requêtes dont l'origine n'est pas le site lui-même :
    // on exécute donc l'appel dans un onglet ia.francestudent.org, comme le ferait le site.
    const r = await webFetchJson("/api/auth/api-token");
    if (r.status === 401 || r.status === 403) throw new ApiError(401, "Non connecté à France Student.");
    if (r.status >= 300) throw new ApiError(r.status, `France Student a répondu HTTP ${r.status} (jeton d'accès).`);
    j = r.json;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, "Réseau indisponible : impossible de joindre France Student." + (e && e.message ? ` (${e.message})` : ""));
  }
  const t = parseTokenJson(j, now);
  if (!t) throw new ApiError(401, "Non connecté à France Student.");
  tokenCache = t;
  return t.token;
}

/** Nom affiché de l'utilisateur : session web (next-auth), sinon contenu du jeton. Chaîne vide si inconnu. */
export async function getUserName() {
  try {
    const r = await webFetchJson("/api/auth/session");
    if (r.status === 200 && r.json?.user?.name) return String(r.json.user.name);
  } catch (_) { /* on essaie le jeton */ }
  try {
    const part = (await getToken()).split(".")[1];
    if (part) {
      const j = JSON.parse(decodeURIComponent(escape(atob(part.replace(/-/g, "+").replace(/_/g, "/")))));
      if (j?.name) return String(j.name);
    }
  } catch (_) { /* jeton opaque */ }
  return "";
}

/** Prénom depuis un nom complet ; vide si c'est une adresse e-mail ou rien. */
export function firstName(full) {
  const n = String(full || "").trim();
  if (!n || n.includes("@")) return "";
  const f = n.split(/\s+/)[0];
  return f.charAt(0).toUpperCase() + f.slice(1);
}

export function forgetToken() {
  tokenCache = null;
}

async function raw(path, init = {}, retry = true) {
  const { apiBase } = await opts();
  const token = await getToken(!retry);
  const headers = { Authorization: `Bearer ${token}`, ...(init.headers || {}) };
  let res;
  try {
    res = await fetch(`${(apiBase || DEFAULT_API).replace(/\/$/, "")}${path}`, { ...init, headers });
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    throw new ApiError(0, "Réseau indisponible : impossible de joindre l'API France Student.");
  }
  if (res.status === 401 && retry) {
    forgetToken();
    return raw(path, init, false);
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let code;
    const txt = await res.text().catch(() => "");
    try {
      const j = JSON.parse(txt);
      msg = j.message || j.error || msg;
      code = j.code;
    } catch (_) {
      if (txt && txt.length < 200) msg = txt.trim() || msg;   // corps texte (ex. « Invalid CORS request »)
    }
    throw new ApiError(res.status, msg, code);
  }
  return res;
}

export async function getJson(path) {
  return (await raw(path, { headers: { Accept: "application/json" } })).json();
}

export async function sendJson(method, path, body) {
  const res = await raw(path, {
    method,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  return res.json().catch(() => ({}));
}

export const listAgents = () => getJson("/chats/agents");
export const listChats = (limit = 30) => getJson(`/chats?limit=${limit}`);
export const getChat = (id) => getJson(`/chats/${encodeURIComponent(id)}`);
export async function deleteChat(id) {
  await raw(`/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export async function setChatTitle(id, title) {
  await sendJson("PATCH", `/chats/${encodeURIComponent(id)}`, { title: String(title).slice(0, 60) });
}
export const getInstructions = () => getJson("/user/instructions");

export async function cancelStream(chatId) {
  try {
    await raw(`/chats/${encodeURIComponent(chatId)}/stream/cancel`, { method: "POST" });
  } catch (_) {
    /* idempotent, on ignore */
  }
}

/** Ouvre un flux SSE (nouveau chat si chatId absent). `body` suit ChatCreateDto / ChatMessageRequestDto. */
export async function chatStream(chatId, body, signal) {
  const path = chatId ? `/chats/${encodeURIComponent(chatId)}` : "/chats/stream";
  const hasTools = Array.isArray(body?.clientTools) && body.clientTools.length > 0;
  return raw(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...(hasTools ? {
        "francestudent-client-platform": "cli",
        "francestudent-client-version": "74ea860",
      } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
}

/** Découpe un flux SSE en évènements { type, data }. Les lignes de commentaire (keepalive) sont ignorées. */
export function parseSseBlock(block) {
  let event = "";
  const data = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (!data.length) return null;
  let json;
  try {
    json = JSON.parse(data.join("\n"));
  } catch (_) {
    return null;
  }
  return { type: event || json.type || "", data: json };
}

export async function* sseEvents(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const ev = parseSseBlock(buf.slice(0, i));
      buf = buf.slice(i + 2);
      if (ev) yield ev;
    }
  }
  if (buf.trim()) {
    const ev = parseSseBlock(buf);
    if (ev) yield ev;
  }
}

// ---------- Instructions personnalisées : bloc balisé (comme le client de bureau) ----------

export const BLOCK_BEGIN = "<<<FSNAV:AUTO:v1>>>";
export const BLOCK_END = "<<<FSNAV:END:v1>>>";
const API_LIMIT = 10000;

export function stripBlock(text) {
  let out = "";
  let rest = text || "";
  for (;;) {
    const a = rest.indexOf(BLOCK_BEGIN);
    if (a < 0) return (out + rest).trimEnd();
    out += rest.slice(0, a);
    const b = rest.indexOf(BLOCK_END, a);
    if (b < 0) return out.trimEnd(); // bloc tronqué : retiré jusqu'à la fin
    rest = rest.slice(b + BLOCK_END.length);
  }
}

export function withBlock(text, block) {
  const base = stripBlock(text);
  const full = `${base ? base + "\n\n" : ""}${BLOCK_BEGIN}\n${block}\n${BLOCK_END}`;
  if (full.length > API_LIMIT) throw new ApiError(0, "Tes instructions personnalisées sont trop longues pour ajouter le bloc navigateur.");
  return full;
}

export async function syncInstructionBlock(block /* string | null */) {
  const cur = await getInstructions();
  const next = block ? withBlock(cur.customInstructions || "", block) : stripBlock(cur.customInstructions || "");
  if (next === (cur.customInstructions || "")) return;
  await sendJson("PATCH", "/user/instructions", { customInstructions: next });
}

/**
 * Le serveur FS refuse (403 « Invalid CORS request ») les POST/PATCH/DELETE dont l'origine est celle de
 * l'extension. Comme le client de bureau, on présente l'origine du site FS pour les appels à l'API.
 */
export async function ensureOriginRule() {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [1, 2, 3],
      addRules: [{
        id: 2,
        priority: 1,
        action: { type: "modifyHeaders", requestHeaders: [{ header: "Origin", operation: "set", value: WEB_ORIGIN }] },
        condition: { urlFilter: "||ia.francestudent.org/api/auth/", resourceTypes: ["xmlhttprequest"], initiatorDomains: [chrome.runtime.id] },
      }, {
        id: 1,
        priority: 1,
        action: { type: "modifyHeaders", requestHeaders: [{ header: "Origin", operation: "set", value: WEB_ORIGIN }] },
        condition: { urlFilter: "||api.francestudent.org/", resourceTypes: ["xmlhttprequest"], initiatorDomains: [chrome.runtime.id] },
      }, {
        id: 3,
        priority: 1,
        action: { type: "modifyHeaders", requestHeaders: [{ header: "Origin", operation: "set", value: WEB_ORIGIN }] },
        condition: { urlFilter: "||api.francestudent.ai/", resourceTypes: ["xmlhttprequest"], initiatorDomains: [chrome.runtime.id] },
      }],
    });
  } catch (_) { /* non bloquant */ }
}

export async function uploadFile(blob, filename) {
  const fd = new FormData();
  fd.append("file", blob, filename);
  const res = await raw("/filesv2", { method: "POST", headers: { Accept: "application/json" }, body: fd });
  const j = await res.json();
  if (!j?.id) throw new ApiError(0, "Envoi du fichier : réponse inattendue.");
  return j.id;
}
