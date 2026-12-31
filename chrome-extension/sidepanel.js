import { setupResearch, selection, resetSelection, startMission, collectSources } from "./lib/mission.js";
// © France Student — Panneau latéral : chat, historique, mode agent navigateur.
import {
  ApiError, uploadFile, ensureOriginRule, setChatTitle, WEB_ORIGIN, DEFAULT_API, getToken, forgetToken, getUserName, firstName, listAgents, listChats, getChat,
  chatStream, cancelStream, sseEvents, syncInstructionBlock, deleteChat,
} from "./lib/api.js";
import { md } from "./lib/markdown.js";
import * as cdp from "./lib/cdp.js";
import {
  READ_ACTIONS, WRITE_ACTIONS, parseCommand, execute, describe, settle, captureTab, INSTRUCTIONS_BLOCK, overlayShow, overlayHide,
} from "./lib/browser.js";
import { SENSITIVE, buildPrompt, review } from "./lib/reviewer.js";

const $ = (id) => document.getElementById(id);
const el = {
  gate: $("gate"), gateMsg: $("gate-msg"), model: $("model"), messages: $("messages"), empty: $("empty"), greeting: $("greeting"),
  input: $("input"), send: $("btn-send"), stop: $("btn-stop"),
  tPage: $("t-page"), tWeb: $("t-web"), tAgent: $("t-agent"),
  activity: $("activity"), activityText: $("activity-text"),
};

const MAX_STEPS = 25;
const MAX_OUTPUT = 40000;
const AGENT_PROVIDERS = ["openai", "anthropic"];

const state = { chatId: null, agents: [], busy: false, abort: null, ctx: { tabId: null }, settings: {}, overlayTab: null, beat: null, cancelConfirm: null, reviewChatId: null, userRequest: "" };

const shortProvider = (a) => {
  const k = String(a?.modelProvider || "").toLowerCase();
  if (k.includes("openai")) return "ChatGPT";
  if (k.includes("anthropic")) return "Claude";
  if (k.includes("google") || k.includes("gemini")) return "Gemini";
  if (k.includes("mistral")) return "Mistral";
  return a?.name || "L'IA";
};

// ---------- Overlay « IA active » sur la page de travail ----------

async function refreshOverlay() {
  const tabId = state.ctx.tabId;
  if (state.overlayTab != null && state.overlayTab !== tabId) await overlayHide(state.overlayTab);
  state.overlayTab = tabId;
  if (tabId != null) await overlayShow(tabId, `${shortProvider(currentAgent())} est actif sur cette fenêtre`);
}
async function clearOverlay() {
  clearInterval(state.beat);
  state.beat = null;
  const t = state.overlayTab;
  state.overlayTab = null;
  if (t != null) await overlayHide(t);
}

function stopRun() {
  if (!state.busy) return;
  state.abort?.abort();
  state.cancelConfirm?.();
  if (state.chatId && state.inMainStream) cancelStream(state.chatId);
}

// ---------- Réglages ----------

const DEFAULT_SETTINGS = { mode: "manual", readonly: false, reviewerId: null, allowHosts: [], apiBase: DEFAULT_API, manualToken: "", agentId: null, tPage: false, tWeb: false, tAgent: false };

async function loadSettings() {
  state.settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return state.settings;
}
const saveSettings = (patch) => {
  Object.assign(state.settings, patch);
  return chrome.storage.local.set(patch);
};

// ---------- Affichage ----------

function scrollDown() {
  el.messages.scrollTop = el.messages.scrollHeight;
}
function hideEmpty() {
  el.empty.hidden = true;
}
function addNode(cls, html, text) {
  hideEmpty();
  const d = document.createElement("div");
  d.className = cls;
  if (html !== undefined) d.innerHTML = html;
  else d.textContent = text;
  el.messages.appendChild(d);
  scrollDown();
  return d;
}
const addUser = (text) => addNode("msg user", undefined, text);
const notice = (text, err = false) => addNode(`notice${err ? " err" : ""}`, undefined, text);
function newAssistant() {
  const node = addNode("msg assistant", "");
  return { node, render(t) { node.innerHTML = md(t); scrollDown(); } };
}
function clearChat() {
  resetSelection();
  el.messages.querySelectorAll(":scope > :not(#empty)").forEach((n) => n.remove());
  el.empty.hidden = false;
  state.chatId = null;
  state.primed = false;
}

function setActivity(text) {
  if (text === null) { el.activity.hidden = true; return; }
  el.activityText.textContent = text;
  el.activity.hidden = false;
}

function setBusy(b) {
  state.busy = b;
  for (const id of ["btn-history", "btn-settings", "model-btn", "t-agent", "t-web", "t-page"]) $(id).disabled = b;
  el.tAgent.disabled = b || selection().tabs.length > 0;
  $("research").hidden = b;
  $("mode-bar").inert = b;
  el.send.hidden = b;
  el.stop.hidden = !b;
  setActivity(b ? "Réflexion…" : null);
}

const GATE_DEFAULT = "L'assistant utilise ton compte France Student.";
function setGate(connected, msg) {
  document.body.classList.toggle("gated", !connected);
  el.gateMsg.textContent = msg || GATE_DEFAULT;
}

function setGreeting(name) {
  const f = firstName(name);
  el.greeting.textContent = "";
  el.greeting.append("Salut", ...(f ? [" ", Object.assign(document.createElement("em"), { textContent: f })] : []));
}

// ---------- Guide de démarrage et aide ----------

const GUIDE_STEPS = [
  { t: "Bienvenue", html: "<p>Cet assistant utilise ton compte France Student. Voici l'essentiel en 4 étapes.</p><ol><li>Garde un onglet <b>ia.francestudent.org</b> ouvert et connecté.</li><li>Si l'écran de connexion revient, connecte-toi sur le site puis clique sur <b>J'ai terminé, vérifier</b>.</li></ol>" },
  { t: "Ouvrir l'assistant", html: "<ol><li>Clique sur l'icône <b>France Student</b> dans la barre de Chrome.</li><li>Tu ne la vois pas ? Clique sur le puzzle, puis sur la punaise à côté de France Student.</li><li>Raccourci : <b>Ctrl+Maj+F</b> (Cmd+Maj+F sur Mac).</li></ol>" },
  { t: "Poser une question", html: "<ol><li>Choisis le modèle en bas, à côté de son logo.</li><li>L'icône page ajoute le contenu de la page ouverte.</li><li>L'icône globe autorise la recherche web.</li><li>Clic droit sur une page : résumer ou expliquer un texte sélectionné.</li></ol>" },
  { t: "Le mode agent", html: "<p>Coche <b>Agent</b> pour que l’IA lise la page, clique et saisisse à ta place. Choisis ensuite le mode : <b>Manuel</b> (tu valides tout), <b>Semi-auto</b> (un second modèle trie) ou <b>Auto</b>.</p><p>Ce mode doit être activé sur ton compte par France Student (outils côté client). Si tu vois une erreur 403, une aide s'affiche.</p>" },
];
let guideStep = 0;
function renderGuide() {
  const g = GUIDE_STEPS[guideStep];
  $("gd-title").textContent = g.t;
  $("gd-body").innerHTML = g.html;           // contenu fixe, écrit dans ce fichier
  $("gd-dots").replaceChildren(...GUIDE_STEPS.map((_, i) => Object.assign(document.createElement("i"), { className: i <= guideStep ? "on" : "" })));
  $("gd-next").textContent = guideStep === GUIDE_STEPS.length - 1 ? "Terminer" : "Suivant";
}
function openGuide() { guideStep = 0; renderGuide(); $("guide").hidden = false; }
function closeGuide() { $("guide").hidden = true; chrome.storage.local.set({ guideSeen: true }); }
async function maybeShowGuide() {
  const { guideSeen } = await chrome.storage.local.get({ guideSeen: false });
  if (!guideSeen) openGuide();
}

/** Aide affichée quand le serveur refuse le mode agent (403). */
function agentHelp() {
  const node = addNode("help-card", "");
  const h = document.createElement("h4"); h.textContent = "Le mode agent n'est pas activé sur ton compte";
  const p = document.createElement("p"); p.textContent = "France Student doit activer les « outils côté client » pour ton compte. Ce n'est pas un bug de l'extension.";
  const ol = document.createElement("ol");
  ["Décoche Agent dans la barre du bas : le chat normal fonctionne déjà.", "Demande à l'équipe France Student d'activer l'option 2026_11_client_tools sur ton compte.", "Une fois activée, recoche Agent et renvoie ton message."].forEach((t) => { const li = document.createElement("li"); li.textContent = t; ol.append(li); });
  const row = document.createElement("div"); row.className = "row";
  const b = document.createElement("button"); b.className = "btn primary"; b.textContent = "Désactiver Agent";
  b.onclick = () => { if (el.tAgent.checked) el.tAgent.click(); b.disabled = true; b.textContent = "Agent désactivé"; };
  row.append(b);
  node.append(h, p, ol, row);
  scrollDown();
}

// ---------- Connexion et modèles ----------

async function connect(manual = false) {
  try {
    await getToken();
    await loadAgents();
    setGate(true);
    getUserName().then(setGreeting).catch(() => {});
    maybeShowGuide();
    return true;
  } catch (e) {
    setGate(false, e.status === 401 || e.status === undefined ? (manual ? "Connexion non détectée. Connecte-toi sur ia.francestudent.org dans Chrome, puis clique sur « J'ai terminé, vérifier »." : undefined) : e.message);
    return false;
  }
}

const providerLabel = (p) => {
  const k = String(p || "").toLowerCase();
  if (k.includes("openai")) return "OpenAI";
  if (k.includes("anthropic")) return "Anthropic";
  if (k.includes("google") || k.includes("gemini")) return "Google";
  return "Autres";
};
const isAgentCapable = (a) => !!a && AGENT_PROVIDERS.some((p) => String(a.modelProvider || "").toLowerCase().includes(p));
const currentAgent = () => state.agents.find((a) => String(a.id) === el.model.value);

/** Clé du logo d'un modèle : d'après le fournisseur, sinon d'après le nom du modèle. */
function logoKey(a) {
  const t = `${a?.modelProvider || ""} ${a?.name || ""} ${a?.model || ""}`.toLowerCase();
  if (/openai|gpt/.test(t)) return "openai";
  if (/anthropic|claude/.test(t)) return "anthropic";
  if (/mistral|ministral|magistral|codestral/.test(t)) return "mistral";
  if (/google|gemini/.test(t)) return "google";
  return null;
}
/** Logo officiel dans assets/providers/<clé>.svg ; sinon pastille neutre avec l'initiale. */
function fillLogo(box, a) {
  box.textContent = String(a?.name || a?.modelProvider || "?").charAt(0).toUpperCase();
  const key = logoKey(a);
  if (!key) return;
  const img = new Image();
  img.alt = "";
  img.onload = () => { box.textContent = ""; box.append(img); };
  img.src = chrome.runtime.getURL(`assets/providers/${key}.svg`);
}
function renderLogo() {
  const a = currentAgent();
  const box = $("model-logo");
  box.title = shortProvider(a);
  fillLogo(box, a);
  $("model-name").textContent = a ? (a.name || a.model || `Modèle ${a.id}`) : "Modèle";
}

// ---------- Sélecteur de modèle (liste groupée avec recherche) ----------

const GROUP_ORDER = ["OpenAI", "Anthropic", "Google", "Autres"];
let activeModelIdx = -1;
function getModelOptions() {
  return [...$("model-list").querySelectorAll('[role="option"]')];
}
function setActiveModelOption(index, scroll = true) {
  const opts = getModelOptions();
  opts.forEach((o) => o.classList.remove("active"));
  if (!opts.length || index < 0) {
    activeModelIdx = -1;
    $("model-q").removeAttribute("aria-activedescendant");
    return;
  }
  const clamped = ((index % opts.length) + opts.length) % opts.length;
  activeModelIdx = clamped;
  const opt = opts[clamped];
  opt.classList.add("active");
  $("model-q").setAttribute("aria-activedescendant", opt.id);
  if (scroll) opt.scrollIntoView({ block: "nearest" });
}
function renderModelList(filter = "") {
  const q = filter.trim().toLowerCase();
  const list = $("model-list");
  list.replaceChildren();
  const groups = new Map();
  for (const a of state.agents) {
    const name = a.name || a.model || `Modèle ${a.id}`;
    if (q && !name.toLowerCase().includes(q)) continue;
    const g = providerLabel(a.modelProvider);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ a, name });
  }
  if (!groups.size) {
    setActiveModelOption(-1, false);
    const empty = Object.assign(document.createElement("div"), { className: "mempty", textContent: "Aucun modèle trouvé." });
    empty.setAttribute("role", "presentation");
    list.append(empty);
    return;
  }
  let optIdx = 0;
  let selectedIdx = -1;
  [...groups.keys()].sort((x, y) => GROUP_ORDER.indexOf(x) - GROUP_ORDER.indexOf(y)).forEach((g, gi) => {
    const groupEl = document.createElement("div");
    groupEl.setAttribute("role", "group");
    const headingId = `model-group-${gi}`;
    groupEl.setAttribute("aria-labelledby", headingId);
    const heading = Object.assign(document.createElement("div"), { id: headingId, className: "mgroup", textContent: g });
    groupEl.append(heading);
    for (const { a, name } of groups.get(g)) {
      const isSelected = String(a.id) === el.model.value;
      if (isSelected) selectedIdx = optIdx;
      const b = document.createElement("button");
      b.type = "button";
      b.id = `model-opt-${optIdx++}`;
      b.className = "mitem" + (isSelected ? " sel" : "");
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(isSelected));
      b.tabIndex = -1;
      const logo = Object.assign(document.createElement("span"), { className: "plogo" });
      logo.setAttribute("aria-hidden", "true");
      fillLogo(logo, a);
      const label = Object.assign(document.createElement("span"), { className: "mname", textContent: name });
      b.append(logo, label);
      if (isSelected) {
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("class", "ck"); svg.setAttribute("aria-hidden", "true");
        const path = document.createElementNS(ns, "path"); path.setAttribute("d", "M5 12.5l4.5 4.5L19 7.5"); svg.append(path); b.append(svg);
      }
      b.onclick = () => { el.model.value = String(a.id); el.model.onchange(); closeModelPop(true); };
      groupEl.append(b);
    }
    list.append(groupEl);
  });
  setActiveModelOption(selectedIdx >= 0 ? selectedIdx : 0, false);
}
function openModelPop() {
  if (state.busy) return;
  $("model-q").value = "";
  renderModelList();
  $("model-pop").hidden = false;
  $("model-btn").setAttribute("aria-expanded", "true");
  $("model-q").setAttribute("aria-expanded", "true");
  $("model-q").focus();
  list_scroll_to_selected();
}
function list_scroll_to_selected() { $("model-list").querySelector(".sel")?.scrollIntoView({ block: "center" }); }
function closeModelPop(restoreFocus = false) {
  $("model-pop").hidden = true;
  $("model-btn").setAttribute("aria-expanded", "false");
  $("model-q").setAttribute("aria-expanded", "false");
  $("model-q").removeAttribute("aria-activedescendant");
  activeModelIdx = -1;
  if (restoreFocus) $("model-btn").focus();
}

async function loadAgents() {
  let agents = await listAgents();
  agents = (Array.isArray(agents) ? agents : []).filter((a) => a.isActive !== false);
  state.agents = agents;
  el.model.innerHTML = "";
  for (const a of agents) {
    const o = document.createElement("option");
    o.value = String(a.id);
    o.textContent = a.name || a.model || `Modèle ${a.id}`;
    el.model.appendChild(o);
  }
  const want = state.settings.agentId ?? agents.find((a) => a.isDefault)?.id ?? agents[0]?.id;
  if (want !== undefined) el.model.value = String(want);
  if (!el.model.value && agents[0]) el.model.value = String(agents[0].id);
  renderLogo();
}

// ---------- Confirmations du mode agent ----------

function confirmAction(text, host, why, onceOnly = false) {
  return new Promise((resolve) => {
    const box = addNode("confirm", "");
    state.cancelConfirm = () => { box.remove(); state.cancelConfirm = null; resolve("no"); };
    const p = document.createElement("p");
    p.textContent = text;
    const row = document.createElement("div");
    row.className = "row";
    const mk = (label, val) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = () => { box.remove(); state.cancelConfirm = null; resolve(val); };
      row.appendChild(b);
    };
    mk("Autoriser", "once");
    mk("Refuser", "no");
    if (host && !onceOnly) mk(`Toujours sur ${host}`, "site");
    if (why) {
      const w = document.createElement("p");
      w.className = "why";
      w.textContent = `Pourquoi on te demande : ${why}`;
      box.append(p, w, row);
    } else box.append(p, row);
    scrollDown();
  });
}

function summarize(action, args, info) {
  const target = info ? `« ${info.label || info.tag} »${info.href ? ` (${info.href})` : ""}` : args.ref ? `[${args.ref}]` : "";
  switch (action) {
    case "click": return `Cliquer sur ${target}`;
    case "type": return `Saisir « ${String(args.text ?? "").slice(0, 80)} » dans ${target}${args.submit ? " et envoyer" : ""}`;
    case "select": return `Choisir « ${args.value} » dans ${target}`;
    case "press": return `Appuyer sur ${args.key || "Enter"}`;
    case "goto": return `Aller sur ${args.url}`;
    case "newtab": return `Ouvrir ${args.url} dans un nouvel onglet`;
    case "read": return "Lecture de la page";
    case "scroll": return "Défilement de la page";
    case "tabs": return "Liste des onglets";
    case "switch": return "Changement d'onglet";
    case "wait": return "Attente";
    case "screenshot": return "Mise en page de l'écran";
    case "console": return "Lecture de la console";
    case "network": return "Lecture des requêtes réseau";
    case "netbody": return `Lecture de la réponse réseau #${args.id}`;
    case "eval": return `Exécuter du JavaScript : ${String(args.code ?? "").slice(0, 120)}`;
    default: return `${action} ${JSON.stringify(args)}`;
  }
}

/** Modèle du vérificateur : réglage, sinon un modèle rapide différent du modèle principal, sinon le principal. */
function pickReviewer() {
  const cur = currentAgent();
  const chosen = state.agents.find((a) => a.id === state.settings.reviewerId);
  if (chosen) return chosen.id;
  const others = state.agents.filter((a) => a.id !== cur?.id && isAgentCapable(a));
  const fast = others.find((a) => /mini|flash|haiku|fast|nano|small/i.test(`${a.name} ${a.model}`));
  return (fast || others[0] || cur).id;
}

const hostOf = (u) => { try { return new URL(u).hostname; } catch (_) { return ""; } };

/** Traite un appel d'outil client. Renvoie { callId, output, isError }. */
async function handleToolCall(tc) {
  const callId = tc.callId || tc.call_id;
  const fail = (msg) => ({ callId, output: msg, isError: true });
  if (tc.name !== "run_command")
    return fail("Outil indisponible dans le navigateur : seules les commandes `fsbrowser` sont exécutées.");
  let a = tc.arguments;
  if (typeof a === "string") { try { a = JSON.parse(a); } catch (_) { a = {}; } }
  const parsed = parseCommand(a?.command);
  if (!parsed) return fail("Commande refusée : l'extension n'exécute pas de commandes système, uniquement `fsbrowser <action> <json>`.");
  if (parsed.error) return fail(parsed.error);
  const { action, args } = parsed;
  if (!READ_ACTIONS.has(action) && !WRITE_ACTIONS.has(action))
    return fail(`Action inconnue « ${action} ».`);

  try {
    const actionLabels = {
      click: "Clic", type: "Saisie", select: "Sélection", press: "Touche clavier",
      goto: "Navigation", newtab: "Nouvel onglet", read: "Lecture de la page",
      scroll: "Défilement", tabs: "Liste des onglets", switch: "Changement d’onglet",
      wait: "Attente", screenshot: "Capture de la page",
    };
    const host = ["goto", "newtab"].includes(action) ? hostOf(args.url) : "";
    const end = state.mission.step([actionLabels[action] || "Outil navigateur", host].filter(Boolean).join(" · "));
    const result = await performBrowserAction(action, args, callId, fail);
    end(!result.isError);
    return result;
  } catch (error) {
    return fail(error.message);
  }
}

async function performBrowserAction(action, args, callId, fail) {
  try {
    if (state.ctx.tabId == null) await pickTab();
    await refreshOverlay();

    setActivity("Utilise le navigateur…");
    if (WRITE_ACTIONS.has(action)) {
      if (state.settings.readonly) {
        addNode("action ko", undefined, "Action refusée en lecture seule.");
        return fail("Mode lecture seule : l'utilisateur n'autorise aucune action.");
      }
      let info = null;
      if (["click", "type", "select"].includes(action)) info = await describe(state.ctx.tabId, Number(args.ref)).catch(() => null);
      if (info?.secret && action === "type") {
        addNode("action ko", undefined, "Saisie refusée dans un champ sensible.");
        return fail("Saisie refusée : champ mot de passe ou carte bancaire. L'utilisateur doit le remplir lui-même.");
      }
      const line = summarize(action, args, info);
      const tab = await chrome.tabs.get(state.ctx.tabId).catch(() => null);
      const host = ["goto", "newtab"].includes(action) ? hostOf(args.url) : info?.host || hostOf(tab?.url);
      const mode = state.settings.mode;
      const trusted = host && state.settings.allowHosts.includes(host);
      let decision = "ask";
      let why = "";
      const sensitive = action === "eval" || action === "press" || args.submit ||
        SENSITIVE.test([info?.label, info?.href, args.url, args.text].join(" "));
      if (sensitive) why = "Cette action nécessite ton accord explicite.";
      else if (mode === "auto") decision = "allow";
      else if (trusted && mode !== "manual") decision = "allow";
      else if (mode === "semi") {
          setActivity("Vérification de l'action…");
          const r = await review({
            agentId: pickReviewer(),
            chatId: state.reviewChatId,
            prompt: buildPrompt({ request: state.userRequest, host, action: line }),
            signal: state.abort?.signal,
          });
          state.reviewChatId = r.chatId || state.reviewChatId;
          decision = r.decision;
          why = r.reason;
          setActivity("Utilise le navigateur…");
      }
      if (decision === "ask") {
        await state.mission.checkpoint();
        const d = await confirmAction(`Le modèle veut : ${line}`, host, why, sensitive || mode === "manual");
        if (d === "no") {
          addNode("action ko", undefined, `${line} — refusé`);
          return fail("Action refusée par l'utilisateur.");
        }
        if (d === "site" && host) await saveSettings({ allowHosts: [...new Set([...state.settings.allowHosts, host])] });
      }
    }
    await state.mission.checkpoint();
    let out = await execute(action, args, state.ctx);
    await refreshOverlay(); // la page a pu se recharger ou l'onglet de travail a changé
    if (out.length > MAX_OUTPUT) out = out.slice(0, MAX_OUTPUT) + "\n[…coupé : demande une zone plus précise]";
    return { callId, output: out };
  } catch (e) {
    addNode("action ko", undefined, `${action} — ${e.message}`);
    return fail(e.message || "Erreur lors de l'action.");
  }
}

async function pickTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  state.ctx.tabId = t?.id ?? null;
  return t;
}

// ---------- Envoi et boucle d'agent ----------

async function consume(res) {
  const out = { chatId: null, text: "", toolCalls: [], error: null, cancelled: false, done: false };
  let bubble = null;
  for await (const { type, data } of sseEvents(res)) {
    switch (type) {
      case "stream.open":
      case "response.created":
        out.chatId = data.chat_id || out.chatId;
        break;
      case "response.queued":
        setActivity(data.message || "En file d'attente…");
        break;
      case "response.reasoning_summary_text.delta":
        setActivity("Réflexion…");
        break;
      case "response.web_search_call.searching":
        setActivity("Recherche sur le web…");
        if (!out.searchEnd) out.searchEnd = state.mission?.step("Recherche Web lancée");
        break;
      case "response.output_text.delta":
        bubble = bubble || newAssistant();
        setActivity("Rédaction…");
        out.text += data.delta || "";
        bubble.render(out.text);
        break;
      case "completed": {
        const m = data.message || {};
        if (m.content && m.content !== out.text) {
          bubble = bubble || newAssistant();
          out.text = m.content;
          bubble.render(out.text);
        }
        out.node = bubble?.node;
        out.toolCalls = Array.isArray(m.toolCalls) ? m.toolCalls : [];
        out.chatId = data.chat_id || out.chatId;
        out.searchEnd?.(true);
        out.done = true;
        return out;
      }
      case "error":
        out.error = data;
        return out;
      case "cancelled":
        out.cancelled = true;
        return out;
      default:
        break; // types inconnus ignorés, comme demandé par l'API
    }
  }
  if (!out.done) out.error = { message: "Le flux s'est interrompu avant la fin de la réponse.", retryable: true };
  return out;
}

function explainError(e) {
  if (e instanceof ApiError) {
    if (e.status === 401) return "Session expirée : reconnecte-toi à France Student.";
    if (e.status === 403 && /cors/i.test(e.message)) return "France Student a refusé la requête (403 CORS). Recharge l'extension dans chrome://extensions puis réessaie.";
    if (e.status === 403) return `Accès refusé (403) : ${e.message}. Le mode agent demande peut-être que les outils côté client soient activés sur ton compte.`;
    if (e.status === 400) return `Requête refusée (400) : ${e.message}. Ce modèle ne supporte peut-être pas le mode agent.`;
    if (e.status === 429) return "Limite d'utilisation atteinte. Réessaie plus tard.";
    return e.message;
  }
  return e?.message || "Erreur inconnue.";
}

state.attachments = [];
function renderAtts() {
  const box = document.getElementById("atts");
  box.hidden = !state.attachments.length;
  box.replaceChildren(...state.attachments.map((a, i) => {
    const d = document.createElement("div"); d.className = "att";
    if (a.thumb) { const im = document.createElement("img"); im.src = a.thumb; im.alt = ""; d.append(im); }
    const n = document.createElement("span"); n.textContent = a.name; d.append(n);
    const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.title = "Retirer"; x.setAttribute("aria-label", `Retirer ${a.name}`);
    x.onclick = () => { state.attachments.splice(i, 1); renderAtts(); };
    d.append(x); return d;
  }));
}
async function addFiles(files) {
  for (const f of files) {
    try {
      notice(`Envoi de ${f.name}…`);
      const id = await uploadFile(f, f.name);
      state.attachments.push({ id, name: f.name, thumb: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
      renderAtts();
    } catch (e) { notice(`${f.name} : ${explainError(e)}`, true); }
  }
}
document.getElementById("btn-attach").onclick = () => document.getElementById("file-in").click();
document.getElementById("file-in").onchange = (e) => { addFiles([...e.target.files]); e.target.value = ""; };
document.addEventListener("paste", (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });

async function run(content, displayText, chipText, googleQuery) {
  const fileIds = state.attachments.map((a) => a.id);
  const names = state.attachments.map((a) => a.name);
  const sources = selection();
  const agent = currentAgent();
  if (!agent) return notice("Aucun modèle disponible.", true);
  const agentOn = !sources.tabs.length && el.tAgent.checked && isAgentCapable(agent);
  const tools = agentOn ? ["run_command"] : undefined;
  let primedNow = false;
  if (agentOn && !state.primed) { primedNow = true; content = `${INSTRUCTIONS_BLOCK}\n\n---\nDemande de l'utilisateur :\n${content}`; state.primed = true; }

  state.userRequest = displayText;
  state.reviewChatId = null;
  addUser(displayText);
  if (names.length && !chipText) chipText = `Pièces jointes : ${names.join(", ")}`;
  if (chipText) { addNode("chip-ctx", undefined, chipText); }
  setBusy(true);
  state.abort = new AbortController();
  const signal = state.abort.signal;
  let answer = "";
  let previousTurn;
  let failedTurns = 0;
  let synthesize;
  let toolResults = null;
  const shotIds = [];
  if (agentOn || sources.tabs.length || el.tWeb.checked) {
    state.mission = startMission(addNode("mission-wrap"), signal);
  }
  try {
    if (sources.tabs.length) {
      ({ content, synthesize } = await collectSources(sources, content, agent.id, state.mission, signal));
      resetSelection();
      el.tAgent.disabled = true;
    }
    if (agentOn) {
      if (googleQuery) {
        const finishSearch = state.mission.step("Ouverture de Google");
        const url = "https://www.google.com/search?q=" + encodeURIComponent(googleQuery);
        const tab = await chrome.tabs.create({ url });
        state.ctx.tabId = tab.id;
        await settle(tab.id);
        await state.mission.checkpoint();
        const loaded = await chrome.tabs.get(tab.id);
        if (loaded.status !== "complete" || new URL(loaded.url).hostname !== "www.google.com") {
          throw new Error("Termine l’ouverture de Google dans l’onglet puis relance la recherche.");
        }
        finishSearch(true);
      } else {
        await pickTab();
      }
      if (state.ctx.tabId != null) cdp.ensure(state.ctx.tabId).catch(() => {});
      await refreshOverlay();
      state.beat = setInterval(refreshOverlay, 5000);
    }
    for (let step = 0; step < MAX_STEPS; step++) {
      await state.mission?.checkpoint();
      signal.throwIfAborted();
      let body;
      if (!state.chatId) {
        body = { agentId: agent.id, initialContent: content, enableWebSearch: el.tWeb.checked };
        if (fileIds.length) body.files = fileIds;
      } else if (toolResults) {
        body = { toolResults };
        if (shotIds.length) body.files = shotIds.splice(0);
      } else {
        body = { content, agentId: agent.id, enableWebSearch: el.tWeb.checked };
        if (fileIds.length) body.files = fileIds;
      }
      if (tools) body.clientTools = tools;
      const endTurn = synthesize ? synthesize() : state.mission?.step(
        step === 0 ? "Analyse de la demande" : "Analyse des résultats");
      state.inMainStream = true;
      const res = await chatStream(state.chatId, body, state.abort.signal);
      if (step === 0 && fileIds.length) {
        state.attachments = state.attachments.filter(file => !fileIds.includes(file.id));
        renderAtts();
      }
      const out = await consume(res);
      state.inMainStream = false;
      if (out.chatId) state.chatId = out.chatId;
      if (previousTurn?.text && previousTurn.text === out.text) previousTurn.node?.remove();
      previousTurn = out;
      endTurn?.(out.done && !out.error && !out.cancelled);
      if (out.error) {
        notice(out.error.message || "Erreur du service.", true);
        if (out.error.account_disabled) notice("Ton compte a été désactivé par la modération.", true);
        break;
      }
      if (out.cancelled) { state.abort.abort(); notice("Génération arrêtée."); break; }
      if (out.toolCalls.length && !agentOn) throw new Error("Outil indisponible en lecture seule.");
      if (!out.toolCalls.length) {
        answer = out.text;
        if (tools && step === 0) notice("Le modèle a répondu sans appeler les outils de navigation.");
        break;
      }
      toolResults = [];
      for (const tc of out.toolCalls) {
        if (state.abort.signal.aborted) break;
        await state.mission?.checkpoint();
        toolResults.push(await handleToolCall(tc));
        if (state.ctx.shot && !signal.aborted) {
          await state.mission?.checkpoint();
          try { shotIds.push(await uploadFile(state.ctx.shot, "capture.jpg")); } catch (_) {}
          state.ctx.shot = null;
        }
      }
      if (state.abort.signal.aborted) { notice("Arrêté."); break; }
      failedTurns = toolResults.length && toolResults.every(result => result.isError) ? failedTurns + 1 : 0;
      if (failedTurns >= 3) {
        notice("Mission interrompue après trois tours sans action réussie. Vérifie la page et les autorisations.", true);
        break;
      }
      if (step === MAX_STEPS - 1) notice(`Limite de ${MAX_STEPS} étapes atteinte.`);
    }
  } catch (e) {
    if (e?.name === "AbortError") notice("Arrêté.");
    else {
      if (e?.status === 403 && el.tAgent.checked && !/cors/i.test(e.message)) agentHelp(); else notice(explainError(e), true);
      if (e?.status === 401) { forgetToken(); setGate(false); }
    }
  } finally {
    state.inMainStream = false;
    state.mission?.finish(answer);
    state.mission = null;
    state.ctx.shot = null;
    await clearOverlay().catch(() => {});
    cdp.detachAll();
    if (primedNow && !state.chatId) state.primed = false;
    if (primedNow && state.chatId) setChatTitle(state.chatId, displayText).catch(() => {});
    if (state.reviewChatId) { deleteChat(state.reviewChatId).catch(() => {}); state.reviewChatId = null; }
    setBusy(false);
    state.abort = null;
    state.cancelConfirm = null;
  }
}

async function send(text, googleQuery) {
  text = (text ?? el.input.value).trim();
  if (!text || state.busy || state.preparing) return;
  state.preparing = true;
  try {
    await prepareSend(text, googleQuery);
  } finally { state.preparing = false; }
}

async function prepareSend(text, googleQuery) {
  if (!(await getToken().catch(() => null))) return setGate(false);
  el.input.value = "";
  autosize();
  let content = text;
  let chip = null;
  if (el.tPage.checked) {
    try {
      const tab = await pickTab();
      const blob = await captureTab(tab.id);
      state.attachments.push({ id: await uploadFile(blob, "capture.jpg"), name: "Capture de la page", thumb: URL.createObjectURL(blob) });
      chip = `Capture jointe : ${(tab.title || "page").slice(0, 60)}`;
    } catch (e) {
      notice(`Capture non jointe : ${e.message}`, true);
    }
  }
  if (googleQuery) {
    if (!el.tAgent.checked || !isAgentCapable(currentAgent()) || selection().tabs.length) {
      return notice("Active un modèle compatible avec le mode agent.", true);
    }
    content += "\nLis la page de résultats Google ouverte. Consulte les résultats pertinents, compare les sources et cite uniquement les pages réellement consultées. Signale les limites de ta recherche.";
  }
  await run(content, text, chip, googleQuery);
}

// ---------- Historique ----------

async function openHistory() {
  $("history").hidden = false;
  const box = $("history-list");
  box.textContent = "Chargement…";
  try {
    const h = await listChats(40);
    box.innerHTML = "";
    for (const c of h.chats || []) {
      const b = document.createElement("button");
      b.className = "hist";
      b.textContent = c.title || "Sans titre";
      const sm = document.createElement("small");
      sm.textContent = c.lastMessageAt ? new Date(c.lastMessageAt).toLocaleString("fr-FR") : "";
      b.appendChild(sm);
      b.onclick = () => loadChat(c.id);
      box.appendChild(b);
    }
    if (!box.children.length) box.textContent = "Aucune conversation.";
  } catch (e) {
    box.textContent = explainError(e);
  }
}

async function loadChat(id) {
  $("history").hidden = true;
  clearChat();
  try {
    const c = await getChat(id);
    state.chatId = c.id || id;
    if (c.agent?.id !== undefined && state.agents.some((a) => a.id === c.agent.id)) { el.model.value = String(c.agent.id); renderLogo(); }
    for (const m of c.chatMessages || []) {
      if (m.role === "user") {
        if (!m.content && m.toolResults?.length) continue;
        addUser((m.content || "").replace(/^\[Extension navigateur France Student[\s\S]*?---\nDemande de l'utilisateur :\n/, "").replace(/^Contexte — page web .*\n"""[\s\S]*?\n"""\n\n/, ""));
      } else if (m.role === "assistant" && m.content) {
        newAssistant().render(m.content);
      }
    }
  } catch (e) {
    notice(explainError(e), true);
  }
}

// ---------- Réglages (tiroir) ----------

function openSettings() {
  const s = state.settings;
  $("s-readonly").checked = s.readonly;
  const rv = $("s-reviewer");
  rv.innerHTML = "";
  rv.append(new Option("Choix automatique", ""));
  for (const a of state.agents.filter(isAgentCapable)) rv.append(new Option(a.name || a.model, String(a.id)));
  rv.value = s.reviewerId == null ? "" : String(s.reviewerId);
  $("s-hosts").value = s.allowHosts.join("\n");
  $("s-api").value = s.apiBase;
  $("s-token").value = s.manualToken;
  chrome.storage.local.get(["atgBridgeEnabled", "atgBridgePort"]).then((atgCfg) => {
    if ($("s-atg-enabled")) $("s-atg-enabled").checked = atgCfg?.atgBridgeEnabled !== false;
    if ($("s-atg-port")) $("s-atg-port").value = String(Number(atgCfg?.atgBridgePort) || 52010);
  }).catch(() => {});
  refreshAtgBadge();
  $("s-msg").textContent = "";
  $("settings").hidden = false;
}

async function saveSettingsForm() {
  const hosts = $("s-hosts").value.split("\n").map((h) => h.trim().toLowerCase()).filter(Boolean);
  const api = $("s-api").value.trim() || DEFAULT_API;
  if (!/^https:\/\//.test(api)) return ($("s-msg").textContent = "L'adresse de l'API doit commencer par https://");
  const ro = $("s-readonly").checked;
  const atgEnabled = $("s-atg-enabled") ? $("s-atg-enabled").checked : true;
  const atgPort = Math.max(1024, Math.min(65535, Number($("s-atg-port")?.value) || 52010));
  await chrome.storage.local.set({ readOnly: ro, atgBridgeEnabled: atgEnabled, atgBridgePort: atgPort });
  await saveSettings({ readonly: ro, reviewerId: $("s-reviewer").value ? Number($("s-reviewer").value) : null, allowHosts: hosts, apiBase: api, manualToken: $("s-token").value.trim() });
  forgetToken();
  $("s-msg").textContent = "Enregistré.";
  refreshAtgBadge();
  connect();
}

function refreshAtgBadge() {
  chrome.runtime.sendMessage({ type: "atg-status" }, (res) => {
    const on = Boolean(res?.connected);
    if ($("atg-dot")) $("atg-dot").classList.toggle("on", on);
    if ($("s-atg-status")) {
      $("s-atg-status").textContent = on
        ? `Pont ATG connecté (extension v${res.extVersion || "1.3.0"})`
        : `Pont ATG en attente (${res?.lastError || "lance Antigravity / fs-atg"})`;
    }
  });
}

async function pushToAtgFromUi(type = "page") {
  try {
    const res = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "atg-push", payload: { type } }, resolve);
    });
    if (!res?.ok) throw new Error(res?.error || "Pont ATG indisponible");
    notice(type === "debug_page" ? "Diagnostic DevTools envoyé à Antigravity [ATG]." : "Page envoyée à Antigravity [ATG] (boîte de réception fs_chrome).");
    if ($("s-msg")) $("s-msg").textContent = "Envoyé à Antigravity [ATG].";
    refreshAtgBadge();
  } catch (e) {
    notice(`Envoi ATG impossible : ${e.message}`, true);
    if ($("s-msg")) $("s-msg").textContent = `Erreur ATG : ${e.message}`;
  }
}

async function removeBlock() {
  try {
    await syncInstructionBlock(null);
    $("s-msg").textContent = "Bloc retiré de tes instructions personnalisées.";
  } catch (e) {
    $("s-msg").textContent = explainError(e);
  }
}

// ---------- Interrupteurs ----------

async function ensureAllSites() {
  try {
    const want = { origins: ["<all_urls>"], permissions: ["debugger"] };
    if (await chrome.permissions.contains(want)) return true;
    return await chrome.permissions.request(want);
  } catch (_) {
    return false;
  }
}

function renderMode() {
  $("mode-bar").hidden = !el.tAgent.checked;
  const radios = [...document.querySelectorAll("#mode-bar [data-mode]")];
  const hasMatch = radios.some((b) => b.dataset.mode === state.settings.mode);
  radios.forEach((b, idx) => {
    const checked = hasMatch ? b.dataset.mode === state.settings.mode : idx === 0;
    b.setAttribute("aria-checked", String(checked));
    b.tabIndex = checked ? 0 : -1;
  });
}

function askAutoWarning() {
  return new Promise((resolve) => {
    const box = $("auto-warn");
    box.hidden = false;
    $("aw-ok").focus();
    $("aw-ok").onclick = () => { box.hidden = true; resolve(true); };
    $("aw-cancel").onclick = () => { box.hidden = true; resolve(false); };
  });
}

async function setMode(m) {
  if (m === "auto" && !(await askAutoWarning())) return;
  await saveSettings({ mode: m });
  renderMode();
}

async function onToggleAgent() {
  if (!el.tAgent.checked) {
    renderMode();
    await saveSettings({ tAgent: false });
    syncInstructionBlock(null).catch(() => {});
    return;
  }
  const granted = await ensureAllSites(); // doit rester le premier await (geste utilisateur)
  if (!granted) { el.tAgent.checked = false; return notice("Autorisation d'accès aux sites refusée : mode agent désactivé.", true); }
  if (!isAgentCapable(currentAgent())) {
    el.tAgent.checked = false;
    return notice("Le mode agent fonctionne avec les modèles ChatGPT (OpenAI) et Claude.", true);
  }
  try {
    syncInstructionBlock(null).catch(() => {});   // les consignes sont envoyées avec le premier message : on retire l'ancien bloc des instructions
    await saveSettings({ tAgent: true });
    renderMode();
    notice({ manual: "Mode agent activé : chaque action te sera demandée.", semi: "Mode agent activé en semi-auto : un second modèle vérifie les actions.", auto: "Mode agent activé en automatique." }[state.settings.mode]);
  } catch (e) {
    el.tAgent.checked = false;
    notice(`Mode agent indisponible : ${explainError(e)}`, true);
  }
}

async function onTogglePage() {
  if (el.tPage.checked && !(await ensureAllSites())) {
    el.tPage.checked = false;
    return notice("Autorisation refusée : impossible de lire la page.", true);
  }
  saveSettings({ tPage: el.tPage.checked });
}

// ---------- Initialisation ----------

function autosize() {
  el.input.style.height = "auto";
  el.input.style.height = Math.min(el.input.scrollHeight, 160) + "px";
}

async function consumePending() {
  if (state.busy || state.preparing || selection().tabs.length) return;
  const { pendingPrompt } = await chrome.storage.session.get("pendingPrompt");
  if (!pendingPrompt || Date.now() - pendingPrompt.at > 30000) return;
  await chrome.storage.session.remove("pendingPrompt");
  if (!(await connect())) return;
  el.tPage.checked = !!pendingPrompt.attachPage;
  send(pendingPrompt.text);
}

async function init() {
  setupResearch(async query => {
    if (state.busy || state.preparing) return;
    if (state.attachments.length || el.tPage.checked || el.input.value.trim()) {
      notice("Envoie ou efface ton brouillon et les pièces jointes avant la recherche.", true);
      return;
    }
    if (state.settings.readonly) return notice("La navigation Google nécessite de quitter le mode lecture seule.", true);
    if (!el.tAgent.checked) {
      el.tAgent.checked = true;
      await onToggleAgent();
    }
    if (!el.tAgent.checked || selection().tabs.length) return;
    $("research").open = false;
    await send("Recherche sur Google : " + query, query);
  });
  ensureOriginRule();
  await loadSettings();
  el.tPage.checked = state.settings.tPage;
  el.tWeb.checked = state.settings.tWeb;
  const has = await chrome.permissions.contains({ origins: ["<all_urls>"], permissions: ["debugger"] });
  el.tPage.checked = el.tPage.checked && has;
  el.tAgent.checked = false; // le mode agent se réactive à la main à chaque ouverture
  if (state.settings.mode === "auto") await saveSettings({ mode: "semi" }); // l'auto n'est jamais restauré
  document.querySelectorAll("#mode-bar [data-mode]").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  const modeSeg = document.querySelector("#mode-bar .seg");
  modeSeg?.addEventListener("keydown", async (e) => {
    const radios = [...modeSeg.querySelectorAll('[role="radio"]')];
    const current = e.target.closest('[role="radio"]');
    const idx = radios.indexOf(current);
    if (idx === -1) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") nextIdx = (idx + 1) % radios.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") nextIdx = (idx - 1 + radios.length) % radios.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = radios.length - 1;
    else if (e.key === " ") nextIdx = idx;
    else return;
    e.preventDefault();
    const nextBtn = radios[nextIdx];
    nextBtn.focus();
    await setMode(nextBtn.dataset.mode);
    const active = radios.find((b) => b.getAttribute("aria-checked") === "true");
    if (active && document.activeElement !== active) active.focus();
  });
  renderMode();
  await connect();

  el.send.onclick = () => send();
  el.stop.onclick = stopRun;
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.type === "fs-stop" && sender.id === chrome.runtime.id) stopRun();
  });
  el.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  el.input.addEventListener("input", autosize);
  $("model-btn").onclick = () => ($("model-pop").hidden ? openModelPop() : closeModelPop());
  $("model-q").addEventListener("input", (e) => renderModelList(e.target.value));
  $("model-q").addEventListener("keydown", (e) => {
    const opts = getModelOptions();
    if (!opts.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveModelOption(activeModelIdx < 0 ? 0 : activeModelIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveModelOption(activeModelIdx < 0 ? opts.length - 1 : activeModelIdx - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveModelOption(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveModelOption(opts.length - 1);
    } else if (e.key === "Enter") {
      if (activeModelIdx >= 0 && opts[activeModelIdx]) {
        e.preventDefault();
        opts[activeModelIdx].click();
      }
    }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("model-pop").hidden) { e.preventDefault(); closeModelPop(true); } });
  document.addEventListener("pointerdown", (e) => { if (!$("model-pop").hidden && !e.target.closest("#model-pop, #model-btn")) closeModelPop(); });
  el.model.onchange = () => {
    renderLogo();
    saveSettings({ agentId: Number(el.model.value) });
    if (el.tAgent.checked && !isAgentCapable(currentAgent())) { el.tAgent.checked = false; onToggleAgent(); }
  };
  el.tWeb.onchange = () => saveSettings({ tWeb: el.tWeb.checked });
  el.tPage.onchange = onTogglePage;
  el.tAgent.onchange = onToggleAgent;
  $("btn-new").onclick = () => { if (!state.busy) clearChat(); };
  $("btn-history").onclick = openHistory;
  $("history-close").onclick = () => ($("history").hidden = true);
  $("btn-settings").onclick = openSettings;
  if ($("btn-atg-push")) $("btn-atg-push").onclick = () => void pushToAtgFromUi("page");
  if ($("s-atg-debug")) $("s-atg-debug").onclick = () => void pushToAtgFromUi("debug_page");
  refreshAtgBadge();
  setInterval(refreshAtgBadge, 6000);
  $("settings-close").onclick = () => ($("settings").hidden = true);
  $("s-save").onclick = saveSettingsForm;
  $("s-remove-block").onclick = removeBlock;
  $("s-guide").onclick = () => { $("settings").hidden = true; openGuide(); };
  $("gd-skip").onclick = closeGuide;
  $("gd-next").onclick = () => { if (guideStep >= GUIDE_STEPS.length - 1) closeGuide(); else { guideStep++; renderGuide(); } };
  $("btn-login").onclick = () => chrome.tabs.create({ url: WEB_ORIGIN });
  $("btn-retry").onclick = () => connect(true);
  $("btn-token-toggle").onclick = () => { $("token-box").hidden = !$("token-box").hidden; };
  $("g-token-ok").onclick = async () => {
    const t = $("g-token").value.trim();
    if (!t) return;
    await saveSettings({ manualToken: t });
    forgetToken();
    connect();
  };
  document.querySelectorAll(".suggest").forEach((c) => {
    c.onclick = () => { el.tPage.checked = true; onTogglePage().then(() => send(c.dataset.prompt)); };
  });
  chrome.storage.onChanged.addListener((ch, area) => { if (area === "session" && ch.pendingPrompt?.newValue) consumePending(); });
  consumePending();
}

init();
