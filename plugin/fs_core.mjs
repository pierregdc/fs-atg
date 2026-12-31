import tls from 'node:tls';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearStateCredential,
  clearWebSession,
  deleteAccountSecret,
  keychainSupported,
  readAccountSecret,
  readWebSession,
  resolveStateCredential,
  sanitizeAccountId,
  saveAccountSecret,
  saveStateCredential,
  saveWebSession,
  stateCredentialStatus,
} from './credential_store.mjs';
import {
  buildClientIdentityHeaders,
  CONNECTION_SOURCES,
  detectOfficialDesktopApp,
  launchOrFocusDesktopApp,
  normalizeConnectionSource,
  openChatInDesktopApp,
  openExternalUrl,
  readOfficialDesktopDeviceId,
  readOfficialDesktopVersion,
} from './desktop_bridge.mjs';
import { logEvent } from './logger.mjs';
import { fitToolOutputs, PERMISSION_MODES } from './tools_engine.mjs';
import {
  BUILTIN_WALLPAPERS,
  WEB_SEARCH_PRESETS,
  activateRateLimitCredit,
  applyWebSearchPreset,
  backupUserStateToVault,
  buildComplexityDirective,
  buildPromptBoosterRequest,
  cancelRemoteChatStream,
  computeFleetHistoryStats,
  controlDeskDock as manageDeskDockSandbox,
  deleteCustomWallpaper,
  detectPromptLanguage,
  explainRouteInPlainFrench,
  fetchDeskDockStatus,
  fetchLiveAlertsAndNotes,
  fetchRateLimitCredits,
  fetchSavedMessages,
  fetchTokenUsageAnalytics,
  fetchWebSearchDomains,
  forkChatFromMessage,
  getUserDataDir,
  listWallpapers,
  pruneStaleDirectChats,
  readWallpaperFile,
  resolveOptimalPromptCompression,
  restoreUserStateFromVault,
  saveCustomWallpaper,
  searchCloudChats,
  shouldUseVault,
  syncWorkspaceToFsProject,
  toggleSavedMessage,
} from './fs_innovations.mjs';

export {
  BUILTIN_WALLPAPERS,
  CONNECTION_SOURCES,
  WEB_SEARCH_PRESETS,
  activateRateLimitCredit,
  applyWebSearchPreset,
  backupUserStateToVault,
  buildClientIdentityHeaders,
  buildComplexityDirective,
  buildPromptBoosterRequest,
  cancelRemoteChatStream,
  computeFleetHistoryStats,
  manageDeskDockSandbox,
  deleteCustomWallpaper,
  detectOfficialDesktopApp,
  detectPromptLanguage,
  explainRouteInPlainFrench,
  fetchDeskDockStatus,
  fetchLiveAlertsAndNotes,
  fetchRateLimitCredits,
  fetchSavedMessages,
  fetchTokenUsageAnalytics,
  fetchWebSearchDomains,
  forkChatFromMessage,
  getUserDataDir,
  launchOrFocusDesktopApp,
  listWallpapers,
  normalizeConnectionSource,
  openChatInDesktopApp,
  openExternalUrl,
  pruneStaleDirectChats,
  readOfficialDesktopDeviceId,
  readOfficialDesktopVersion,
  readWallpaperFile,
  resolveOptimalPromptCompression,
  restoreUserStateFromVault,
  saveCustomWallpaper,
  searchCloudChats,
  shouldUseVault,
  syncWorkspaceToFsProject,
  toggleSavedMessage,
};

// Load Windows / OS system root certificates so HTTPS works even when intermediate CAs rely on the OS store.
if (typeof tls.getCACertificates === 'function' && typeof tls.setDefaultCACertificates === 'function') {
  try {
    tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...tls.getCACertificates('system')]);
  } catch { /* ignore */ }
}

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ATG = '[ATG]';
export const CONNECTOR_VERSION = '4.0.0';
export const OFFICIAL_API_BASE_URL = 'https://api.francestudent.ai';
export const OFFICIAL_WEB_ORIGIN = 'https://ia.francestudent.org';
export const FULL_CASCADE_MAX_FALLBACK_MODELS = 15;
export const SESSION_COOKIE_NAMES = Object.freeze([
  '__Secure-authjs.session-token',
  'authjs.session-token',
  '__Secure-next-auth.session-token',
  'next-auth.session-token',
]);
const TOKEN_REFRESH_MARGIN_MS = 240_000;
export const RULES_PATH = join(__dirname, 'rules', 'AGENTS.md');
export const RECENT_MODEL_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const HEAVY_PRIORITY = Object.freeze(['gpt-6.3-astra', 'gpt-6.2-astra', 'astra', 'opus', 'ultra', 'o4', 'o3', 'fable', 'kimi-k3']);
export const MEDIUM_PRIORITY = Object.freeze(['gpt-6.2-sol', 'sonnet', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol', 'terra', 'plus']);
export const LIGHT_PRIORITY = Object.freeze(['gpt-6-luna', 'haiku', 'flash', 'mini', 'luna', 'ministral', 'nano']);
const TIER_PRIORITY = { heavy: HEAVY_PRIORITY, medium: MEDIUM_PRIORITY, light: LIGHT_PRIORITY };
export const TRIGGER_MODES = Object.freeze(['auto', 'on', 'off']);

export function normalizeTriggerMode(val, fallback = 'auto') {
  if (val === true) return 'on';
  if (val === false) return 'off';
  const v = String(val ?? '').trim().toLowerCase();
  if (v === 'on' || v === 'true' || v === 'oui' || v === 'yes' || v === '1') return 'on';
  if (v === 'off' || v === 'false' || v === 'non' || v === 'no' || v === '0') return 'off';
  if (v === 'auto' || v === 'smart') return 'auto';
  return TRIGGER_MODES.includes(fallback) ? fallback : 'auto';
}

export const COOLDOWN_DURATION_MS = 10 * 60 * 1000;
export const UNAVAILABLE_REASON = 'IA non dispo';
export const MODEL_POLICIES = Object.freeze(['allow', 'ask', 'deny']);

const modelCooldowns = new Map();
let globalCooldownMemory = null;

export function recordModelCooldown(modelId, message = '', reason = UNAVAILABLE_REASON) {
  if (!modelId) return;
  let until = Date.now() + COOLDOWN_DURATION_MS;
  const m = /Reset at (\S+?Z)/i.exec(String(message));
  if (m) {
    const parsed = Date.parse(m[1]);
    if (Number.isFinite(parsed) && parsed > Date.now() && parsed - Date.now() <= 2 * 3600_000) {
      until = parsed;
    }
  }
  const entry = { until, reason: reason || UNAVAILABLE_REASON, detail: String(message || '').slice(0, 140) };
  modelCooldowns.set(modelId, entry);
  try {
    const st = loadState();
    st.modelCooldowns = { ...(st.modelCooldowns || {}), [modelId]: entry };
    saveState(st);
  } catch { /* ignore */ }
}

export function getModelCooldown(modelId) {
  let entry = modelCooldowns.get(modelId);
  if (!entry) {
    try {
      const st = loadState();
      entry = st?.modelCooldowns?.[modelId] || null;
      if (entry) modelCooldowns.set(modelId, entry);
    } catch { /* ignore */ }
  }
  if (!entry) return null;
  const until = typeof entry === 'number' ? entry : Number(entry.until || 0);
  if (Date.now() >= until) {
    modelCooldowns.delete(modelId);
    return null;
  }
  return {
    until,
    remainingSec: Math.max(1, Math.ceil((until - Date.now()) / 1000)),
    reason: (typeof entry === 'object' && entry.reason) ? entry.reason : UNAVAILABLE_REASON,
    detail: (typeof entry === 'object' && entry.detail) ? entry.detail : '',
  };
}

export function isModelOnCooldown(modelId) {
  return Boolean(getModelCooldown(modelId));
}

export function clearModelCooldown(modelId) {
  if (!modelId) return;
  modelCooldowns.delete(modelId);
  try {
    const st = loadState();
    if (st?.modelCooldowns && Object.prototype.hasOwnProperty.call(st.modelCooldowns, modelId)) {
      delete st.modelCooldowns[modelId];
      saveState(st);
    }
  } catch { /* ignore */ }
}

export function recordGlobalCooldown(reason = UNAVAILABLE_REASON, detail = '') {
  const until = Date.now() + COOLDOWN_DURATION_MS;
  const entry = {
    until,
    reason: reason || UNAVAILABLE_REASON,
    detail: String(detail || '').slice(0, 160),
    at: Date.now(),
  };
  globalCooldownMemory = entry;
  try {
    const st = loadState();
    st.globalCooldown = entry;
    saveState(st);
  } catch { /* ignore */ }
  logEvent('error', 'core', 'cooldown.global', `Cooldown 10 min activé : ${entry.reason}`, entry);
  return entry;
}

export function clearGlobalCooldown() {
  globalCooldownMemory = null;
  modelCooldowns.clear();
  try {
    const st = loadState();
    if (st.globalCooldown || st.modelCooldowns) {
      delete st.globalCooldown;
      delete st.modelCooldowns;
      saveState(st);
    }
  } catch { /* ignore */ }
}

export function getGlobalCooldown(state = null) {
  const diskState = (() => { try { return loadState(); } catch { return null; } })();
  if (diskState && !diskState.globalCooldown && !state?.globalCooldown) {
    globalCooldownMemory = null;
  }
  const st = state || diskState;
  const entry = st?.globalCooldown || globalCooldownMemory || null;
  if (!entry || !entry.until) return { active: false, reason: null, until: null, remainingSec: 0 };
  if (Date.now() >= Number(entry.until)) {
    globalCooldownMemory = null;
    try {
      const latest = loadState();
      if (latest.globalCooldown) {
        delete latest.globalCooldown;
        saveState(latest);
      }
    } catch { /* ignore */ }
    return { active: false, reason: null, until: null, remainingSec: 0 };
  }
  const remainingSec = Math.max(1, Math.ceil((Number(entry.until) - Date.now()) / 1000));
  return {
    active: true,
    reason: entry.reason || UNAVAILABLE_REASON,
    detail: entry.detail || '',
    until: Number(entry.until),
    remainingSec,
  };
}

export function getModelPolicy(id, state) {
  const explicit = state?.modelPolicies?.[id];
  if (MODEL_POLICIES.includes(explicit)) return explicit;
  const low = String(id).toLowerCase();
  const allowed = (state?.allowedModels || []).map((value) => String(value).toLowerCase()).filter(Boolean);
  const blocked = (state?.blockedModels || []).map((value) => String(value).toLowerCase()).filter(Boolean);
  if (blocked.includes(`ask:${low}`)) return 'ask';
  const denyBlocked = blocked.filter((value) => !value.startsWith('ask:'));
  if ((allowed.length && !allowed.some((value) => low.includes(value))) || denyBlocked.some((value) => low.includes(value))) {
    return 'deny';
  }
  return 'allow';
}

export function modelIsAllowed(id, state, { allowAsk = false } = {}) {
  const p = getModelPolicy(id, state);
  return allowAsk ? p !== 'deny' : p === 'allow';
}

/** Garde-fou absolu : un modèle réglé sur « Non » ne doit jamais recevoir de requête. */
export function assertModelNotDenied(model, state) {
  if (!model) return;
  if (getModelPolicy(model, state) !== 'deny') return;
  const err = new Error(`Modèle « ${model} » désactivé (Non) — jamais utilisé.`);
  err.noPlanB = true;
  err.blockedModel = true;
  err.model = model;
  throw err;
}

/** Champs structurés d'un job « À demander » (partagés MCP + panneau). Alternatives = uniquement des modèles « Oui ». */
export function buildApprovalFields(route, state) {
  const approvalModel = String(route?.model || '');
  const alternatives = (Array.isArray(route?.alternatives) ? route.alternatives : [])
    .filter((id) => id && id !== approvalModel && getModelPolicy(id, state) === 'allow')
    .slice(0, 3);
  const approvalReason = String(route?.reason || '').trim();
  const approvalMessage = `« ${approvalModel} » est réglé sur « À demander » : ton accord est nécessaire avant de l’utiliser.`
    + (alternatives.length ? ` Alternative autorisée : ${alternatives[0]}.` : '');
  return { needsApproval: true, approvalModel, approvalReason, alternatives, approvalMessage };
}

const QUOTA_EXEMPT_MODEL_RE = /(?:mistral|ministral|codestral|devstral|pixtral|magistral)/i;

/** Returns true for Mistral-family models that bypass France Student chat quotas. */
export function isQuotaExemptModel(id, meta = null) {
  const s = String(id || '').trim();
  const provider = String(meta?.provider ?? meta?.owned_by ?? '').trim();
  return QUOTA_EXEMPT_MODEL_RE.test(s) || /^mistral$/i.test(provider);
}

/** False when a model endpoint is known not to execute local clientTools (falls back to patch/text mode). */
export function modelSupportsClientTools(id) {
  return !/\bministral/i.test(String(id || ''));
}

/** Detects France Student chat budget / quota exhaustion errors (Mistral remains usable). */
export function isQuotaExhaustedError(errorOrMessage) {
  const msg = String(errorOrMessage?.message ?? errorOrMessage ?? '');
  return /CHAT_BUDGET_EXHAUSTED|chat[_\s-]?budget[_\s-]?exhausted|budget.*(?:épuisé|epuise|exhausted)|insufficient_quota/i.test(msg);
}

/**
 * Extracts a numeric semantic version from any model ID (present or future),
 * ignoring parameter sizes (14b, 70b, 405b) and build dates (20250514).
 * Examples: gpt-6.2-astra -> 6.2, claude-opus-5-5 -> 5.5, claude-opus-7 -> 7.0, kimi-k3 -> 3.0.
 */
export function extractModelVersion(id) {
  const cleaned = String(id || '')
    .toLowerCase()
    .replace(/\b20\d{6}\b/g, ' ')
    .replace(/\b20\d{2}[-_]\d{2}(?:[-_]\d{2})?\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?b\b/g, ' ');
  const dec = /\b(\d{1,2})\.(\d{1,2})\b/.exec(cleaned);
  if (dec) return Number(dec[1]) + Number(dec[2]) / (dec[2].length === 1 ? 10 : 100);
  const hyph = /(?:^|[-_\s])(\d{1,2})-(\d{1,2})(?:$|[-_\s])/.exec(cleaned);
  if (hyph) return Number(hyph[1]) + Number(hyph[2]) / (hyph[2].length === 1 ? 10 : 100);
  const pref = /(?:gpt|claude|opus|sonnet|haiku|fable|gemini|grok|llama|qwen|mistral|deepseek|kimi|o|k|v|r)[-_\s]?(\d{1,2})(?:\b|[-_])/.exec(cleaned);
  if (pref) return Number(pref[1]);
  const lone = /(?:^|[-_\s])(\d{1,2})(?:$|[-_\s])/.exec(cleaned);
  if (lone) return Number(lone[1]);
  return 0;
}

function extractParamBillions(id) {
  const m = /\b(\d+(?:\.\d+)?)b\b/i.exec(String(id || ''));
  return m ? Number(m[1]) : null;
}

export function detectModelProvider(id, meta = null) {
  const s = String(id || '').toLowerCase();
  const rawProv = String(meta?.provider || meta?.owned_by || '').toLowerCase();
  if (/mistral|ministral|codestral|devstral|pixtral|magistral/i.test(s) || rawProv.includes('mistral')) return 'mistral';
  if (/claude|opus|sonnet|haiku|fable|mythos/i.test(s) || rawProv.includes('anthropic')) return 'anthropic';
  if (/(?:^|\b)(?:gpt|o1|o3|o4|o5|codex|astra|\bsol\b|terra|luna)/i.test(s) || /\b(?:sol|astra|terra|luna)\b/i.test(s) || rawProv.includes('openai')) return 'openai';
  if (/gemini|gemma|imagen/i.test(s) || rawProv.includes('google')) return 'google';
  return 'other';
}

export function isExpensiveClaudeModel(id) {
  return /\b(?:opus|fable)\b/i.test(String(id || ''));
}

/**
 * Computes a universal power score (higher = stronger) so ANY current or unseen
 * future model is automatically sorted strongest -> weakest across heavy -> medium -> light.
 */
export function scoreModelPower(id, { meta = null, state = null, telemetry = null } = {}) {
  const s = String(id || '').toLowerCase();
  const tier = classifyTier(id, state, meta);
  const base = tier === 'heavy' ? 3000 : (tier === 'medium' ? 2000 : 1000);

  let familyBonus = tier === 'heavy' ? 220 : (tier === 'medium' ? 200 : 170);
  if (tier === 'heavy') {
    if (s.includes('opus')) familyBonus = 440;
    else if (s.includes('ultra')) familyBonus = 420;
    else if (s.includes('pro-max') || s.includes('promax')) familyBonus = 405;
    else if (s.includes('astra')) familyBonus = 390;
    else if (/\bo4\b/.test(s)) familyBonus = 385;
    else if (/\bo3\b/.test(s)) familyBonus = 365;
    else if (s.includes('max')) familyBonus = 355;
    else if (s.includes('fable')) familyBonus = 310;
    else if (s.includes('reasoner') || /\br[12]\b/.test(s) || s.includes('thinking')) familyBonus = 300;
    else if (s.includes('pro') || s.includes('large')) familyBonus = 285;
    else if (s.includes('kimi')) familyBonus = 260;
  } else if (tier === 'medium') {
    if (s.includes('sonnet')) familyBonus = 380;
    else if (/\bsol\b/.test(s) || s.includes('sol')) familyBonus = 350;
    else if (s.includes('terra')) familyBonus = 275;
    else if (s.includes('plus')) familyBonus = 260;
    else if (s.includes('medium') || s.includes('maverick')) familyBonus = 245;
    else if (s.includes('4o') || s.includes('codestral')) familyBonus = 230;
  } else {
    if (s.includes('haiku')) familyBonus = 330;
    else if (s.includes('flash')) familyBonus = 300;
    else if (s.includes('mini') && !s.includes('ministral')) familyBonus = 285;
    else if (s.includes('luna')) familyBonus = 270;
    else if (s.includes('lite') || s.includes('small')) familyBonus = 220;
    else if (s.includes('instant') || s.includes('fast') || s.includes('scout')) familyBonus = 200;
    else if (s.includes('ministral')) familyBonus = 155;
    else if (s.includes('nano') || s.includes('tiny') || s.includes('micro')) familyBonus = 140;
  }

  const version = Math.min(15, Math.max(0, extractModelVersion(id)));
  const versionBonus = Math.round(version * 40);

  const paramsB = extractParamBillions(id);
  const paramBonus = paramsB ? Math.min(60, Math.round(Math.log2(Math.max(1, paramsB)) * 7)) : 0;

  const ctx = Number(meta?.contextWindow || 0);
  const ctxBonus = ctx >= 32000 ? Math.min(30, Math.round(Math.log2(ctx / 32000) * 6)) : 0;

  let reliabilityAdj = 0;
  if (telemetry && telemetry.samples >= 3 && typeof telemetry.successRate === 'number') {
    if (telemetry.successRate < 40) reliabilityAdj = -35;
    else if (telemetry.successRate >= 90) reliabilityAdj = 5;
  }

  return base + familyBonus + versionBonus + paramBonus + ctxBonus + reliabilityAdj;
}

export function rankModelsBestToWorst(models = [], state = null, { includeAsk = false, approvedModel = null, metaMap = null } = {}) {
  const unique = [...new Set(models || [])].filter((id) => {
    const p = getModelPolicy(id, state);
    return p === 'allow' || (p === 'ask' && (includeAsk || approvedModel === id));
  });
  const telemetryAll = getModelTelemetry();
  return unique.sort((a, b) => {
    const sa = scoreModelPower(a, { meta: metaMap?.get?.(a) || null, state, telemetry: telemetryAll[a] || null });
    const sb = scoreModelPower(b, { meta: metaMap?.get?.(b) || null, state, telemetry: telemetryAll[b] || null });
    if (sb !== sa) return sb - sa;
    return a.localeCompare(b);
  });
}

function pickTierCandidate(pool, tier, state, metaMap = null, {
  preferredProvider = null,
  preferredPatterns = [],
  avoidExpensiveClaude = false,
  preferAllowOverAsk = true,
} = {}) {
  const tierPool = pool.filter((id) => getModelPolicy(id, state) !== 'deny' && classifyTier(id, state, metaMap?.get?.(id) || null) === tier);
  const ready = tierPool.filter((id) => !isModelOnCooldown(id));
  const readyOrTier = ready.length ? ready : tierPool;
  if (!readyOrTier.length) return null;
  const allowPool = preferAllowOverAsk ? readyOrTier.filter((id) => getModelPolicy(id, state) === 'allow') : [];
  const candidates = allowPool.length ? allowPool : readyOrTier;
  const telemetryAll = getModelTelemetry();
  const useSpecialty = state?.specialtyRouting !== false;
  const pats = Array.isArray(preferredPatterns) ? preferredPatterns.filter(Boolean) : [];
  const selectionScore = (id) => {
    const meta = metaMap?.get?.(id) || null;
    const low = id.toLowerCase();
    let score = scoreModelPower(id, { meta, state, telemetry: telemetryAll[id] || null });
    if (useSpecialty) {
      for (let i = 0; i < pats.length; i++) {
        if (low.includes(String(pats[i]).toLowerCase())) {
          score += Math.max(200, 500 - i * 60);
          break;
        }
      }
      if (preferredProvider && detectModelProvider(id, meta) === preferredProvider) {
        score += 250;
      }
    }
    if (avoidExpensiveClaude && isExpensiveClaudeModel(id)) {
      score -= 900;
    }
    if (low.includes('fable')) {
      score -= 120;
    }
    return score;
  };
  const sorted = [...candidates].sort((a, b) => {
    const sb = selectionScore(b);
    const sa = selectionScore(a);
    if (sb !== sa) return sb - sa;
    return a.localeCompare(b);
  });
  return sorted[0] ?? null;
}

// Shared, inspectable connector metadata (v4 slim surface: 7 zero-overlap tools).
export const MCP_TOOL_CATALOG = Object.freeze([
  { name: 'fs_delegate', label: 'Déléguer (Code, Analyse, Patch, Web)', writesWorkspace: true },
  { name: 'fs_job_status', label: 'Suivi & Annulation de job', writesWorkspace: false },
  { name: 'fs_team', label: 'Équipe multi-agent (droits explicites)', writesWorkspace: true },
  { name: 'fs_undo', label: 'Annuler une écriture (/undo)', writesWorkspace: true },
  { name: 'fs_memory', label: 'Mémoire projet persistante', writesWorkspace: false },
  { name: 'fs_mcp_hub', label: 'Hub MCP Productivité', writesWorkspace: false },
  { name: 'fs_status', label: 'État, Quota, Diagnostic & Économies', writesWorkspace: false },
]);
export const ANTIGRAVITY_QUOTA_VISIBILITY = Object.freeze({
  available: false,
  source: 'Antigravity /usage',
  message: 'Le connecteur ne peut pas lire le quota du compte Antigravity. Mesurez-le avec /usage avant et après une même tâche.',
});
const STATE_DIR = String(process.env.FS_ATG_STATE_DIR || '').trim() || join(__dirname, 'sidecars', 'fs_atg_panel');
export const STATE_PATH = join(STATE_DIR, '.fsatg_state.json');
export const POLICIES_PATH = join(STATE_DIR, '.fsatg_model_policies.json');
export const TELEMETRY_PATH = join(STATE_DIR, '.fsatg_telemetry.json');
export const TELEMETRY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const TELEMETRY_MAX_SAMPLES = 200;

function readTelemetryFile(filePath = TELEMETRY_PATH) {
  try {
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch { /* ignore */ }
  return {};
}

/** Records one generation outcome per model (7-day window, bounded samples, atomic write). */
export function recordModelTelemetry(modelId, sample = {}, { filePath = TELEMETRY_PATH, now = Date.now() } = {}) {
  const id = String(modelId || '').trim();
  if (!id) return false;
  const data = readTelemetryFile(filePath);
  const entry = {
    at: now,
    ok: sample.ok === true,
    ttftMs: Number.isFinite(sample.ttftMs) ? Math.round(sample.ttftMs) : null,
    durationMs: Number.isFinite(sample.durationMs) ? Math.round(sample.durationMs) : null,
    outputTokens: Number.isFinite(sample.outputTokens) ? Math.round(sample.outputTokens) : null,
    status: Number.isFinite(sample.status) ? sample.status : null,
    fallback: sample.fallback === true || [429, 502, 503, 504].includes(Number(sample.status)),
  };
  const kept = (Array.isArray(data[id]) ? data[id] : []).filter((s) => now - Number(s?.at) <= TELEMETRY_WINDOW_MS);
  kept.push(entry);
  data[id] = kept.slice(-TELEMETRY_MAX_SAMPLES);
  const payload = JSON.stringify(data);
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(tmp, payload, 'utf-8');
    try { renameSync(tmp, filePath); } catch { try { unlinkSync(tmp); } catch { /* ignore */ } writeFileSync(filePath, payload, 'utf-8'); }
    return true;
  } catch {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    return false;
  }
}

/** Aggregated per-model stats: { [id]: { samples, tokPerSec, ttftMs, successRate, fallbackCount } }. */
export function getModelTelemetry({ filePath = TELEMETRY_PATH, now = Date.now() } = {}) {
  const data = readTelemetryFile(filePath);
  const out = {};
  for (const [id, list] of Object.entries(data)) {
    const rows = (Array.isArray(list) ? list : []).filter((s) => now - Number(s?.at) <= TELEMETRY_WINDOW_MS);
    if (!rows.length) continue;
    const okRows = rows.filter((s) => s.ok);
    const speed = okRows.filter((s) => s.outputTokens > 0 && s.durationMs > 0);
    const ttft = okRows.filter((s) => Number.isFinite(s.ttftMs));
    const avg = (arr, fn) => (arr.length ? arr.reduce((a, s) => a + fn(s), 0) / arr.length : null);
    const totalTok = speed.reduce((a, s) => a + s.outputTokens, 0);
    const totalSec = speed.reduce((a, s) => a + s.durationMs / 1000, 0);
    out[id] = {
      samples: rows.length,
      tokPerSec: totalSec > 0 ? Math.round((totalTok / totalSec) * 10) / 10 : null,
      ttftMs: ttft.length ? Math.round(avg(ttft, (s) => s.ttftMs)) : null,
      successRate: Math.round((okRows.length / rows.length) * 100),
      fallbackCount: rows.filter((s) => s.fallback).length,
    };
  }
  return out;
}
export const LIVE_PATH = join(STATE_DIR, '.fsatg_live.json');
export const CANCEL_PATH = join(STATE_DIR, '.fsatg_cancels.json');
export const SLOT_DIR = join(STATE_DIR, '.fsatg_slots');
export const LIVE_JOB_TTL_MS = 90_000;

function readCancelMap() {
  try {
    if (existsSync(CANCEL_PATH)) {
      const parsed = JSON.parse(readFileSync(CANCEL_PATH, 'utf-8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const now = Date.now();
        const fresh = {};
        for (const [k, ts] of Object.entries(parsed)) {
          if (now - Number(ts || 0) < 10 * 60_000) fresh[k] = Number(ts);
        }
        return fresh;
      }
    }
  } catch { /* ignore */ }
  return {};
}

export function requestCancelJob(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return false;
  try {
    const map = readCancelMap();
    map[id] = Date.now();
    mkdirSync(dirname(CANCEL_PATH), { recursive: true });
    writeFileSync(CANCEL_PATH, JSON.stringify(map), 'utf-8');
    return true;
  } catch { return false; }
}

export function isJobCancelRequested(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return false;
  return Boolean(readCancelMap()[id]);
}

export function clearCancelRequest(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return;
  try {
    const map = readCancelMap();
    if (map[id]) {
      delete map[id];
      writeFileSync(CANCEL_PATH, JSON.stringify(map), 'utf-8');
    }
  } catch { /* ignore */ }
}

export const BASELINE_MODEL_IDS = new Set([
  'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.6-sol',
  'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.1-terra',
  'claude-opus-5-5', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2',
]);

export const DEFAULT_AGENTS = [
  { id: 66, name: 'gpt-5.6-terra', model: 'gpt-5.6-terra', modelProvider: 'openai' },
  { id: 65, name: 'gpt-5.6-luna', model: 'gpt-5.6-luna', modelProvider: 'openai' },
  { id: 64, name: 'gpt-5.6-sol', model: 'gpt-5.6-sol', modelProvider: 'openai' },
  { id: -1001, name: 'GPT 6 Sol', model: 'gpt-6-sol', modelProvider: 'openai' },
  { id: -1002, name: 'GPT 6 Luna', model: 'gpt-6-luna', modelProvider: 'openai' },
  { id: -1003, name: 'GPT 6.1 Sol', model: 'gpt-6.1-sol', modelProvider: 'openai' },
  { id: -1004, name: 'GPT-6 Astra', model: 'gpt-6-astra', modelProvider: 'openai' },
  { id: -1005, name: 'GPT-6.1 Terra', model: 'gpt-6.1-terra', modelProvider: 'openai' },
  { id: -1006, name: 'GPT-6.2 Astra', model: 'gpt-6.2-astra', modelProvider: 'openai' },
  { id: -1008, name: 'GPT-6.3 Astra', model: 'gpt-6.3-astra', modelProvider: 'openai' },
  { id: -1007, name: 'GPT-6.2 Sol', model: 'gpt-6.2-sol', modelProvider: 'openai' },
  { id: -2001, name: 'Claude Opus 5.5', model: 'claude-opus-5-5', modelProvider: 'anthropic' },
  { id: -2002, name: 'Claude Haiku 5.5', model: 'claude-haiku-5-5', modelProvider: 'anthropic' },
  { id: -2003, name: 'Claude Sonnet 5.5', model: 'claude-sonnet-5-5', modelProvider: 'anthropic' },
  { id: -2005, name: 'Claude Fable 5.2', model: 'claude-fable-5-2', modelProvider: 'anthropic' },
  { id: -4003, name: 'Ministral 3 14B', model: 'ministral-14b-latest', modelProvider: 'Mistral' },
];

/** Official France Student image generation models (from GET /v3/api-docs UserPersonalizationDto.imageGenerationModel). */
export const DEFAULT_IMAGE_MODELS = Object.freeze([
  {
    id: 'gpt-image-2.6-sunburst',
    name: 'GPT Image 2.6 Sunburst',
    provider: 'openai',
    generation: 2.6,
    variant: 'sunburst',
    tier: 'heavy',
    effortLevel: 'max',
    speedLabel: 'Précision max · 4K',
    capabilities: ['4K', 'Typographie', 'SVG', 'GIF animé', 'Édition fine'],
    bestFor: 'Affiches, logos, typographie dense, SVG, GIF animés, rendu production 4K',
  },
  {
    id: 'gpt-image-2.6-flare',
    name: 'GPT Image 2.6 Flare',
    provider: 'openai',
    generation: 2.6,
    variant: 'flare',
    tier: 'medium',
    effortLevel: 'deep',
    speedLabel: 'Ultra-rapide (~6s)',
    capabilities: ['Gen 2.6', 'Rapide', 'Illustrations', 'Prototypage'],
    bestFor: 'Illustrations soignées, concepts visuels rapides, maquettes',
  },
  {
    id: 'gpt-image-2.5-sunburst',
    name: 'GPT Image 2.5 Sunburst',
    provider: 'openai',
    generation: 2.5,
    variant: 'sunburst',
    tier: 'medium',
    effortLevel: 'deep',
    speedLabel: 'Haute fidélité',
    capabilities: ['Cohérence', 'Édition multi-tours', 'Produits'],
    bestFor: 'Visuels produits, cohérence de personnage, retouches précises',
  },
  {
    id: 'gpt-image-2.5-flare',
    name: 'GPT Image 2.5 Flare',
    provider: 'openai',
    generation: 2.5,
    variant: 'flare',
    tier: 'light',
    effortLevel: 'standard',
    speedLabel: 'Rapide & éco',
    capabilities: ['Éco', 'Prototypes', 'Brouillons'],
    bestFor: 'Esquisses rapides, itérations à faible latence',
  },
  {
    id: 'gpt-image-2',
    name: 'GPT Image 2',
    provider: 'openai',
    generation: 2.0,
    variant: 'base',
    tier: 'light',
    effortLevel: 'standard',
    speedLabel: 'Classique',
    capabilities: ['Standard', 'Référence'],
    bestFor: 'Repli standard compatible',
  },
]);

export function scoreImageModelPower(id) {
  const s = String(id || '').toLowerCase();
  const verMatch = /(\d+(?:\.\d+)?)/.exec(s);
  const ver = verMatch ? Number(verMatch[1]) : 1;
  let variantBonus = 5;
  if (/sunburst|ultra|pro|max|hd|recraft|ideogram/i.test(s)) variantBonus = 18;
  else if (/flare|turbo|fast|balanced|flash|schnell|dev/i.test(s)) variantBonus = 10;
  else if (/mini|lite|nano/i.test(s)) variantBonus = 2;
  return Math.round(ver * 100) + variantBonus;
}

export function describeImageModel(id) {
  const clean = String(id || '').trim();
  const known = DEFAULT_IMAGE_MODELS.find((m) => m.id === clean);
  if (known) return { ...known, powerScore: scoreImageModelPower(clean) };
  const low = clean.toLowerCase();
  const verMatch = /(\d+(?:\.\d+)?)/.exec(low);
  const generation = verMatch ? Number(verMatch[1]) : 2;
  const isHigh = /sunburst|ultra|pro|max|hd|recraft|ideogram/i.test(low);
  const isMid = !isHigh && /flare|plus|balanced|flash|turbo|schnell|dev/i.test(low);
  const niceName = clean
    .split(/[-_]+/)
    .map((part) => (/^gpt$/i.test(part) ? 'GPT' : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
  return {
    id: clean,
    name: niceName,
    provider: low.includes('imagen') ? 'google' : (low.includes('flux') ? 'bfl' : 'openai'),
    generation,
    variant: isHigh ? 'sunburst' : (isMid ? 'flare' : 'base'),
    tier: isHigh ? 'heavy' : (isMid ? 'medium' : 'light'),
    effortLevel: isHigh ? 'max' : (isMid ? 'deep' : 'standard'),
    speedLabel: isHigh ? 'Qualité max' : (isMid ? 'Rapide' : 'Standard'),
    capabilities: isHigh ? ['Haute précision', 'Rendu avancé'] : ['Génération IA'],
    bestFor: isHigh ? 'Rendu détaillé et typographie précise' : 'Génération d’images rapide',
    powerScore: scoreImageModelPower(clean),
  };
}

let cachedSwaggerImageIds = null;
let cachedSwaggerImageAt = 0;
const SWAGGER_IMAGE_TTL_MS = 30 * 60_000;

/**
 * Fetches official France Student image generation models dynamically from Swagger OpenAPI
 * (/v3/api-docs UserPersonalizationDto.imageGenerationModel.enum) + active setting (/user/instructions).
 */
export async function fetchImageGenerationModels(state = null, { force = false, fetchImpl = fetch } = {}) {
  let apiEnum = (!force && Array.isArray(cachedSwaggerImageIds) && Date.now() - cachedSwaggerImageAt < SWAGGER_IMAGE_TTL_MS)
    ? cachedSwaggerImageIds
    : null;
  let source = apiEnum ? 'swagger-openapi' : 'local-fallback';

  if (!apiEnum) {
    try {
      const res = await fetchImpl(`${OFFICIAL_API_BASE_URL}/v3/api-docs`, {
        method: 'GET',
        signal: AbortSignal.timeout(12_000),
      });
      if (res?.ok) {
        const spec = await res.json();
        const found = spec?.components?.schemas?.UserPersonalizationDto?.properties?.imageGenerationModel?.enum
          || spec?.components?.schemas?.UserPersonalizationUpdateDto?.properties?.imageGenerationModel?.enum;
        if (Array.isArray(found) && found.length) {
          apiEnum = [...new Set(found.map((x) => String(x || '').trim()).filter(Boolean))];
          cachedSwaggerImageIds = apiEnum;
          cachedSwaggerImageAt = Date.now();
          source = 'swagger-openapi';
        }
      }
    } catch { /* fallback to DEFAULT_IMAGE_MODELS */ }
  }

  let activeModel = null;
  let imageToolEnabled = null;
  if (state) {
    try {
      const pers = await fetchUserPersonalization(state, { force });
      if (pers?.imageGenerationModel) activeModel = String(pers.imageGenerationModel).trim();
      if (typeof pers?.imageGenerationToolEnabled === 'boolean') imageToolEnabled = pers.imageGenerationToolEnabled;
    } catch { /* unauthenticated or endpoint unavailable */ }
  }

  const ids = [...new Set([
    ...(Array.isArray(apiEnum) && apiEnum.length ? apiEnum : DEFAULT_IMAGE_MODELS.map((m) => m.id)),
    ...(activeModel ? [activeModel] : []),
  ])];
  const models = ids
    .map((id) => ({
      ...describeImageModel(id),
      active: Boolean(activeModel && id === activeModel),
    }))
    .sort((a, b) => (b.powerScore - a.powerScore) || a.id.localeCompare(b.id))
    .map((m, idx) => ({ ...m, powerRank: idx + 1 }));

  return {
    available: models.length > 0,
    source,
    models,
    activeModel,
    imageToolEnabled,
    fetchedAt: Date.now(),
  };
}

const HIGH_DETAIL_IMAGE_RE = /\b(4k|hd|ultra|logo|typograph|texte|affiche|poster|menu|packaging|infograph|svg|vector|gif|anim[ée]|inpaint|retouche|pr[ée]cis|produit|publicit|banni[èe]re|couverture|mockup)\b/i;
const QUICK_DRAFT_IMAGE_RE = /\b(brouillon|esquisse|rapide|vite|croquis|draft|sketch|test|aper[çc]u\s+rapide)\b/i;

/** Selects the optimal France Student image generation model based on reasoning effort and prompt complexity. */
export function pickImageGenerationModel(prompt = '', imageModels = null, {
  reasoningEffort = 'auto',
  preferredImageModel = 'auto',
} = {}) {
  const catalog = Array.isArray(imageModels) && imageModels.length
    ? imageModels.map((m) => (typeof m === 'string' ? describeImageModel(m) : { ...describeImageModel(m.id), ...m }))
    : DEFAULT_IMAGE_MODELS.map((m) => ({ ...m, powerScore: scoreImageModelPower(m.id) }));
  const sorted = [...catalog].sort((a, b) => (b.powerScore - a.powerScore) || a.id.localeCompare(b.id));
  const allIds = sorted.map((m) => m.id);

  const pref = String(preferredImageModel || 'auto').trim();
  if (pref && pref !== 'auto' && allIds.includes(pref)) {
    return {
      model: pref,
      fallbackChain: [pref, ...allIds.filter((id) => id !== pref)],
      reason: `modèle image choisi : ${pref}`,
      autoSelected: false,
    };
  }

  const txt = String(prompt || '').trim();
  const eff = normalizeReasoningEffort(reasoningEffort, 'auto');
  const pickMatching = (predicate) => allIds.filter(predicate);
  const isSunburst = (id) => /sunburst|ultra|pro|max|hd|recraft|ideogram/i.test(id);
  const isFlare = (id) => !isSunburst(id) && /flare|turbo|fast|balanced|flash|schnell|dev/i.test(id);
  const uniq = (list) => [...new Set([...list, ...allIds])].filter((id) => allIds.includes(id));

  const sunbursts = pickMatching(isSunburst);
  const flares = pickMatching(isFlare);
  const others = allIds.filter((id) => !isSunburst(id) && !isFlare(id));
  // For Standard / quick drafts, prefer the economical Flare (e.g. 2.5-flare) before newer Flare (2.6-flare), then base, then Sunburst.
  const ecoFlares = flares.length >= 2 ? [...flares.slice(1), flares[0]] : flares;

  let chain;
  let reason;
  if (eff === 'max') {
    // Always #1 highest-generation Sunburst/Pro, then highest-generation Flare, cascading cleanly to base (supports Gen 3.0+).
    chain = uniq([...sunbursts.slice(0, 1), ...allIds]);
    reason = `Maximum → qualité 4K / typographie / SVG-GIF (${chain[0] || 'Sunburst'})`;
  } else if (eff === 'deep') {
    if (HIGH_DETAIL_IMAGE_RE.test(txt)) {
      chain = uniq([...sunbursts, ...flares, ...others]);
      reason = `Approfondi (détail/typo/SVG) → ${chain[0] || 'Sunburst haute précision'}`;
    } else {
      chain = uniq([...flares.slice(0, 1), ...sunbursts.slice(1), ...flares.slice(1), ...others, ...sunbursts.slice(0, 1)]);
      reason = `Approfondi → ${chain[0] || 'Flare'} (rapide & soigné)`;
    }
  } else if (eff === 'standard') {
    chain = uniq([...ecoFlares, ...others, ...sunbursts.slice().reverse()]);
    reason = `Standard → ${chain[0] || 'Flare'} rapide & économe`;
  } else {
    // auto
    if (HIGH_DETAIL_IMAGE_RE.test(txt)) {
      chain = uniq([...sunbursts, ...flares, ...others]);
      reason = `Auto (logo/typo/4K/SVG) → ${chain[0] || 'GPT Image Sunburst'}`;
    } else if (QUICK_DRAFT_IMAGE_RE.test(txt)) {
      chain = uniq([...ecoFlares, ...others, ...sunbursts]);
      reason = `Auto (esquisse rapide) → ${chain[0] || 'GPT Image Flare'}`;
    } else {
      chain = uniq([...flares.slice(0, 1), ...sunbursts.slice(0, 1), ...flares.slice(1), ...others, ...sunbursts.slice(1)]);
      reason = `Auto → ${chain[0] || 'GPT Image Flare'} (équilibré)`;
    }
  }
  return {
    model: chain[0] || 'gpt-image-2.6-flare',
    fallbackChain: chain,
    reason,
    autoSelected: true,
  };
}

/** Downloads a generated image from GET /chats/{chatId}/messages/{messageId}/images/{imageId}. */
export async function downloadGeneratedImage(state, chatId, messageId, imageId, { signal, fetchImpl = fetch } = {}) {
  const cid = String(chatId || '').trim();
  const mid = String(messageId || '').trim();
  const iid = String(imageId || '').trim();
  if (!cid || !mid || !iid) throw new Error('downloadGeneratedImage : chatId, messageId et imageId requis.');
  let apiKey = await resolveAuthToken(state);
  if (!apiKey) throw new Error('Aucune clé API / session France Student enregistrée.');
  const url = `${OFFICIAL_API_BASE_URL}/chats/${encodeURIComponent(cid)}/messages/${encodeURIComponent(mid)}/images/${encodeURIComponent(iid)}`;
  const doGet = (token) => fetchImpl(url, {
    method: 'GET',
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });
  let res = await doGet(apiKey);
  if (res.status === 401 && state?.webSessionConfigured) {
    apiKey = await resolveAuthToken(state, { forceRefresh: true });
    res = await doGet(apiKey);
  }
  if (!res.ok) throw new Error(`Téléchargement image échoué : HTTP ${res.status}`);
  const contentType = res.headers?.get?.('content-type') || 'image/png';
  const buf = Buffer.from(await res.arrayBuffer());
  return { ok: true, contentType, bytes: buf.length, buffer: buf, dataUrl: `data:${contentType};base64,${buf.toString('base64')}`, url };
}

export const REASONING_EFFORTS = Object.freeze(['auto', 'standard', 'deep', 'max']);

export function normalizeReasoningEffort(val, fallback = 'auto') {
  const v = String(val ?? '').trim().toLowerCase();
  if (v === 'auto' || v === 'automatique') return 'auto';
  if (v === 'standard' || v === 'low' || v === 'normal') return 'standard';
  if (v === 'max' || v === 'maximum' || v === 'high' || v === 'xhigh' || v === 'boost') return 'max';
  if (v === 'deep' || v === 'medium' || v === 'approfondi' || v === 'think') return 'deep';
  return REASONING_EFFORTS.includes(fallback) ? fallback : 'auto';
}

const TRIVIAL_QA_RE = /^(?:bonjour|salut|hello|hi|coucou|bonsoir|merci|ok|oui|non|d['’]accord|c['’]est\s+quoi|qu['’]est[- ]ce\s+que|quelle?\s+(?:est|sont)\s+(?:la\s+capitale|le\s+nom|la\s+date|la\s+d[ée]finition|la\s+diff[ée]rence|le\s+r[ôo]le|la\s+couleur)|d[ée]finis?|combien\s+font|synonyme\s+de|qui\s+est|o[ùu]\s+se\s+trouve\s+(?:la|le|l['’]|paris|lyon|france)|tradui[st]\s+(?:en\s+\w+\s*:?\s*)?["«']?[^"»']{1,160}["»']?)/i;
const LIGHT_CODE_EDIT_RE = /(?:\btypo(?:s)?\b|faute\s+d['’]orthographe|orthographe|grammaire|\brenomm[ea]?[rs]?\b|\brename\b|console\.log|ajoute(?:r)?\s+un\s+(?:log|commentaire|import|point[- ]virgule)|supprime(?:r)?\s+un\s+(?:log|commentaire|import|espace)|commentaire(?:s)?|docstring|\b(?:1|une)\s+ligne\b|petite?\s+(?:retouche|correction|modif(?:ication)?|script|fonction|t[âa]che|ajustement)|micro[- ]?(?:retouche|edit|fix)|formate(?:r)?|\blint\b|import(?:s)?\s+inutilis[ée]s?|r[ée]sume(?:r)?\s+en\s+\d|reformule(?:r)?|\breadme(?:\.md)?\b)/i;
const HEAVY_COMPLEXITY_RE = /(?:\b(?:architecture|s[ée]curit[ée]|security|concurrence|deadlock|interblocage|cryptograph\w*|chiffrement|vuln[ée]rabilit[ée]|compilateur)\b|race\s+condition|fuite\s+m[ée]moire|memory\s+leak|algorithme\s+(?:complexe|avanc[ée]|optimal|de\s+graphe|distribu[ée])|programmation\s+dynamique|complexit[ée]\s+asymptotique|preuve\s+math[ée]matique|prouve(?:r)?\s+la\s+convergence|\bth[ée]or[èe]me\b|audit\s+(?:complet|de\s+s[ée]curit[ée])|refonte|migration\s+(?:compl[èe]te|majeure|de\s+sch[ée]ma)|multi[- ]?(?:fichiers?|services?|couches?|modules?|agents?)|syst[èe]me\s+(?:complet|distribu[ée])|application\s+compl[èe]te|extr[êe]mement\s+d[ée]taill[ée]|ultra[- ]?d[ée]taill[ée]|tr[èe]s\s+d[ée]taill[ée]|hyper[- ]?d[ée]taill[ée]|photor[ée]aliste|chef[- ]d['’]œuvre|niveau\s+production|pr[êe]t\s+pour\s+la\s+production|production[- ]ready|de\s+z[ée]ro|from\s+scratch|de\s+bout\s+en\s+bout|end[- ]to[- ]end|tr[èe]s\s+important|code\s+critique|\bshader(?:s)?\b|ray[- ]?(?:marching|tracing)|moteur\s+(?:de\s+jeu|3d|physique)|sc[èe]ne\s+3d\s+compl[èe]te|3d\s+(?:extr[êe]mement|ultra|tr[èe]s|hyper)\s*d[ée]taill[ée])/i;
const BLENDER_HEAVY_RE = /\bblender\b.*(?:d[ée]taill[ée]|r[ée]aliste|photor[ée]aliste|cycles|pbr|shader|complexe|compl[èe]te|rendu\s+final|hdri|subsurf|clearcoat|sculpt)/i;
const MAJOR_WRITING_RE = /\b(?:dissertation|essai\s+(?:complet|approfondi|d[ée]taill[ée])|rapport\s+(?:complet|d[ée]taill[ée]|exhaustif)|article\s+(?:complet|approfondi|de\s+fond|long|de\s+blog)|livre\s+blanc|th[èe]se|roman|nouvelle\s+litt[ée]raire|histoire\s+compl[èe]te|storytelling|sc[ée]nario|po[èe]me|discours|pitch\s+(?:commercial|startup|investisseur)|newsletter|copywriting|lettre\s+de\s+motivation|page\s+de\s+vente|r[ée]cit|conte)\b/i;

const COMPLEXITY_LABELS = Object.freeze({
  trivial: 'Trivial',
  light: 'Léger',
  medium: 'Moyen',
  heavy: 'Critique',
});

/**
 * Evaluates prompt complexity independently of domain specialty (2-axis Smart Auto Router).
 * Returns `{ level: 'trivial' | 'light' | 'medium' | 'heavy', effort: 'standard' | 'deep' | 'max', label, score, reasons }`.
 */
export function scoreTaskComplexity(promptText = '', {
  category = 'general',
  intent = 'general',
  signals = null,
  routingProfile = 'auto',
  model = '',
  executionMode = 'apply',
  hasImages = false,
  filesCount = 0,
  quotaRemainingPct = null,
  quotaSaver = true,
} = {}) {
  const txt = String(promptText || '').trim();
  const reasons = [];

  if (model && isQuotaExemptModel(model)) {
    return { level: 'trivial', effort: 'standard', label: COMPLEXITY_LABELS.trivial, score: 0, reasons: ['modèle hors-quota'] };
  }
  if (['eco', 'fast'].includes(routingProfile)) {
    return { level: 'light', effort: 'standard', label: COMPLEXITY_LABELS.light, score: 15, reasons: [`profil ${routingProfile}`] };
  }

  let score = 45; // baseline medium
  const isHeavyProfile = ['quality', 'security', 'refactor'].includes(routingProfile);
  if (isHeavyProfile) {
    score = Math.max(score, 85);
    reasons.push(`profil ${routingProfile}`);
  }
  if (signals?.isHeavyCode || signals?.isHeavyAlgo || signals?.isHeavyArch) {
    score = Math.max(score, 88);
    reasons.push('signal code lourd');
  }
  if (HEAVY_COMPLEXITY_RE.test(txt)) {
    score = Math.max(score, 85);
    reasons.push('mot-clé critique/détaillé');
  }
  if (BLENDER_HEAVY_RE.test(txt)) {
    score = Math.max(score, 85);
    reasons.push('scène Blender avancée');
  }
  if (MAJOR_WRITING_RE.test(txt)) {
    score = Math.max(score, 84);
    reasons.push('grande rédaction');
  }
  const isTechTask = Boolean(signals?.isCoding || signals?.isCreative3d || signals?.isFrontendUi || signals?.isBackendData || signals?.isIntegrationDevops || signals?.isDataMath);
  const headLine = txt.split(/\n|```|:\s*\n/)[0].trim();
  const isPastedTransform = txt.length > 600
    && headLine.length > 0 && headLine.length < 150
    && /^(?:r[ée]sume(?:r)?|synth[ée]tise(?:r)?|tradui[st]|translate|summarize|corrige\s+(?:l['’]orthographe|la\s+grammaire|le\s+texte|les\s+fautes)|reformule(?:r)?)\b/i.test(headLine)
    && !HEAVY_COMPLEXITY_RE.test(headLine)
    && !MAJOR_WRITING_RE.test(headLine);
  if (isPastedTransform) {
    score = Math.min(score, txt.length > 1800 ? 50 : 30);
    reasons.push('transformation de bloc collé');
  } else if (txt.length > 1800 || (isTechTask && txt.length > 1200)) {
    score = Math.max(score, 80);
    reasons.push(`prompt détaillé (${txt.length} car.)`);
  } else if (txt.length > 750 || (isTechTask && txt.length > 520)) {
    score = Math.max(score, 58);
    reasons.push(`prompt structuré (${txt.length} car.)`);
  }
  if (filesCount >= 6) {
    score = Math.max(score, 82);
    reasons.push(`${filesCount} fichiers`);
  } else if (filesCount >= 4) {
    score = Math.max(score, 60);
    reasons.push(`${filesCount} fichiers`);
  }
  if (hasImages && score < 50) {
    score = 50;
    reasons.push('image jointe');
  }
  if (executionMode === 'plan' && !isHeavyProfile && !signals?.isHeavyCode && score < 78) {
    // Read-only inspections rarely need frontier Opus/Astra unless explicitly heavy or security-critical.
    score = txt.length < 650 && !HEAVY_COMPLEXITY_RE.test(txt) ? Math.min(score, 32) : Math.min(score, 58);
    reasons.push('analyse lecture seule');
  }

  // Only downgrade to trivial/light when NO heavy signal was triggered.
  const hasHeavySignal = score >= 75;
  if (!hasHeavySignal) {
    if (
      txt.length > 0 && txt.length < 180
      && (TRIVIAL_QA_RE.test(txt) || (intent === 'simple_text' && !isTechTask && !hasImages))
      && !isTechTask
    ) {
      score = 10;
      reasons.push('question/texte trivial');
    } else if (
      (intent === 'code_search' && txt.length < 110 && !/architecture|flux|comment\s+fonctionne|trace|analyse\s+approfondie|compar/i.test(txt))
      || (intent === 'web_research' && txt.length < 260 && !/approfondi|comparatif|benchmark|analyse/i.test(txt))
      || (intent === 'light_edit' && txt.length < 360)
      || (txt.length > 0 && txt.length < 220 && LIGHT_CODE_EDIT_RE.test(txt) && !/\b(nouvelle?\s+(?:fonctionnalit|feature|route|endpoint|composant|page|api|table|app(?:lication)?)|base\s+de\s+donn[ée]es|sql|full[- ]?stack)\b/i.test(txt))
      || (txt.length > 0 && txt.length < 110 && !isTechTask && !hasImages && !/\b(refactor|bug|fix|corrig|cr[ée]e|modifi|test|api|sql|script|3d|shader)\b/i.test(txt))
    ) {
      score = 25;
      reasons.push(intent === 'code_search' ? 'exploration rapide' : 'retouche/tâche légère');
    } else if (['creative_3d', 'code_frontend', 'code_backend', 'data_math', 'integration_devops', 'code_arch'].includes(category)) {
      score = Math.max(score, 55);
      reasons.push(`tâche ${category}`);
    }
  }

  // Budget-aware scaling (preserve quota below 35%, while explicit heavy profiles still keep at least medium).
  if (quotaSaver && typeof quotaRemainingPct === 'number' && quotaRemainingPct < 35 && !isHeavyProfile) {
    if (score >= 75 && txt.length < 900) {
      score = 50;
      reasons.push(`budget bas (${Math.round(quotaRemainingPct)} %)`);
    } else if (score >= 40 && score < 75 && txt.length < 480 && !hasImages && !['vision_computer', 'canvas_artifact'].includes(intent)) {
      score = 25;
      reasons.push(`budget bas (${Math.round(quotaRemainingPct)} %)`);
    }
  }

  const level = score >= 75 ? 'heavy' : (score >= 40 ? 'medium' : (score <= 15 ? 'trivial' : 'light'));
  const effort = level === 'heavy' ? 'max' : (level === 'medium' ? 'deep' : 'standard');
  return {
    level,
    effort,
    label: COMPLEXITY_LABELS[level],
    score,
    reasons: reasons.length ? reasons : ['complexité standard'],
  };
}

/** Resolves `'auto'` into concrete `'standard' | 'deep' | 'max'` based on task complexity, model and budget. */
export function resolveEffectiveReasoningEffort(requested = 'auto', {
  promptText = '',
  routingProfile = 'auto',
  model = '',
  quotaRemainingPct = null,
  category = 'general',
  intent = 'general',
  signals = null,
  executionMode = 'apply',
  hasImages = false,
  filesCount = 0,
  quotaSaver = true,
} = {}) {
  const norm = normalizeReasoningEffort(requested, 'auto');
  if (norm !== 'auto') return norm;
  if (model && isQuotaExemptModel(model)) return 'standard';
  if (['eco', 'fast'].includes(routingProfile)) return 'standard';
  if (quotaSaver && typeof quotaRemainingPct === 'number' && quotaRemainingPct < 35 && !['quality', 'security', 'refactor'].includes(routingProfile)) {
    return 'standard';
  }
  return scoreTaskComplexity(promptText, {
    category,
    intent,
    signals,
    routingProfile,
    model,
    executionMode,
    hasImages,
    filesCount,
    quotaRemainingPct,
    quotaSaver,
  }).effort;
}

export function buildReasoningDirective(effort = 'deep', executionMode = 'generate') {
  const eff = resolveEffectiveReasoningEffort(effort);
  if (eff === 'max') {
    return executionMode === 'plan'
      ? ' Vérifie les dépendances importantes et les cas limites.'
      : ' Vérifie la logique, les cas limites et la syntaxe avant de répondre.';
  }
  return '';
}

export const DEFAULT_STATE = {
  stateVersion: 3,
  apiKey: '',
  // Non-secret change marker used to invalidate an in-process Credential
  // Manager cache when another Antigravity surface stores or removes a key.
  credentialVersion: '',
  connectionSource: 'auto',
  desktopAppPath: '',
  activeAccountId: 'default',
  autoAccountFailover: true,
  accounts: [],
  cutoffPercent: 15,
  mode: 'eco',
  routingProfile: 'auto',
  permissionMode: 'acceptEdits',
  autoDelegate: true,
  maxParallel: 3,
  showReasoning: true,
  reasoningEffort: 'auto',
  useClientTools: true,
  computerUseEnabled: true,
  selectedScreenIndex: 0,
  liveComputerMode: false,
  deepThinkingEnabled: true,
  mediaToolsEnabled: true,
  chromeExtensionEnabled: false,
  quotaStrategy: 'fs_priority',
  enableWebSearch: true,
  webSearchMode: 'auto',
  canvasMode: 'auto',
  imageGenMode: 'auto',
  imageModelPreference: 'auto',
  preferredModel: '',
  smartRouting: true,
  quotaSaver: true,
  autoUpdate: true,
  mistralFirstForSimple: true,
  opusEconomyGuard: true,
  specialtyRouting: true,
  compactUi: false,
  liquidGlass: true,
  uiPrefs: {
    theme: '',
    motion: '',
    glassIntensity: '',
    glassMode: false,
    wallpaperId: 'none',
    wallpaperDim: 55,
    wallpaperBlur: 8,
    soundDone: false,
    favorites: [],
    recentModels: [],
    modelsTab: 'catalog',
    settingsTab: 'essential',
  },
  webDomainPreset: 'open',
  autoPromptCompression: true,
  autoSyncFsProject: false,
  autoPcMcpScan: true,
  pcMcpPopupEnabled: true,
  workspaceProjects: {},
  reuseChat: true,
  contextCompactPercent: 45,
  // Minimal does not inject a project map or the content of files.
  contextMode: 'minimal',
  directChats: {},
  directChatTimestamps: {},
  knownModels: {},
  modelPolicies: {},
  allowedModels: [],
  blockedModels: [],
  tiers: {
    light: ['haiku', 'luna', 'mini', 'nano', 'flash', 'ministral', 'lite', 'instant', 'scout'],
    medium: ['sonnet', 'sol', 'terra', 'kimi-k2', 'plus', 'maverick', 'codestral'],
    heavy: ['opus', 'ultra', 'astra', 'fable', 'o4', 'o3', 'kimi-k3', 'deepseek-r1', 'deepseek-r2', 'reasoner'],
  },
  history: [],
};

export function loadModelPoliciesFile(filePath = POLICIES_PATH) {
  try {
    if (existsSync(filePath)) {
      const raw = readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out = {};
        for (const [k, v] of Object.entries(parsed)) {
          const id = String(k).trim();
          if (id && MODEL_POLICIES.includes(v)) out[id] = v;
        }
        return out;
      }
    }
  } catch { /* ignore */ }
  return {};
}

export function saveModelPoliciesFile(policies, filePath = POLICIES_PATH) {
  if (!policies || typeof policies !== 'object' || Array.isArray(policies)) return false;
  const merged = { ...loadModelPoliciesFile(filePath) };
  for (const [k, v] of Object.entries(policies)) {
    const id = String(k).trim();
    if (id && MODEL_POLICIES.includes(v)) merged[id] = v;
  }
  const payload = JSON.stringify(merged, null, 2);
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(tmp, payload, 'utf-8');
    try {
      renameSync(tmp, filePath);
    } catch {
      try { unlinkSync(tmp); } catch { /* ignore */ }
      writeFileSync(filePath, payload, 'utf-8');
    }
    return true;
  } catch {
    try { unlinkSync(tmp); } catch { /* ignore */ }
  }
  return false;
}

export function recoverState() {
  const safe = {
    ...DEFAULT_STATE,
    modelPolicies: loadModelPoliciesFile(),
    permissionMode: 'plan',
    useClientTools: false,
    computerUseEnabled: false,
    chromeExtensionEnabled: false,
    autoAccountFailover: false,
    autoPcMcpScan: false,
    autoDelegate: false,
    lastWorkspaceRoot: '',
    workspaceRootConfirmed: false,
  };
  try {
    const prev = loadState();
    if (prev?.uiPrefs && typeof prev.uiPrefs === 'object') {
      safe.uiPrefs = { ...DEFAULT_STATE.uiPrefs, ...prev.uiPrefs };
    }
  } catch { /* ignore */ }
  saveState(safe);
  return { ok: true };
}

export function loadState() {
  const filePolicies = loadModelPoliciesFile();
  try {
    if (existsSync(STATE_PATH)) {
      const raw = readFileSync(STATE_PATH, 'utf-8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      const merged = {
        ...DEFAULT_STATE,
        ...parsed,
        uiPrefs: {
          ...DEFAULT_STATE.uiPrefs,
          ...(parsed.uiPrefs && typeof parsed.uiPrefs === 'object' ? parsed.uiPrefs : {}),
        },
      };
      const statePolicies = (parsed.modelPolicies && typeof parsed.modelPolicies === 'object' && !Array.isArray(parsed.modelPolicies))
        ? { ...parsed.modelPolicies }
        : {};
      merged.modelPolicies = { ...statePolicies, ...filePolicies };
      for (const entry of merged.blockedModels || []) {
        const str = String(entry || '').trim();
        if (str.toLowerCase().startsWith('ask:')) {
          const id = str.slice(4).trim();
          if (id && !merged.modelPolicies[id]) merged.modelPolicies[id] = 'ask';
        }
      }
      if (Object.keys(merged.modelPolicies).length > 0 && Object.keys(filePolicies).length === 0) {
        saveModelPoliciesFile(merged.modelPolicies);
      }
      const prevVer = Number(parsed.stateVersion || 0);
      if (prevVer < 3) {
        merged.stateVersion = 3;
        merged.useClientTools = true;
        merged.permissionMode = PERMISSION_MODES.includes(parsed.permissionMode) ? parsed.permissionMode : 'acceptEdits';
        merged.opusEconomyGuard = parsed.opusEconomyGuard !== false;
        merged.specialtyRouting = parsed.specialtyRouting !== false;
        const legacyHeavyRemoved = new Set(['gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.2']);
        const baseTiers = { ...DEFAULT_STATE.tiers, ...(merged.tiers || {}) };
        const cleanHeavy = (Array.isArray(baseTiers.heavy) ? baseTiers.heavy : DEFAULT_STATE.tiers.heavy)
          .filter((kw) => !legacyHeavyRemoved.has(String(kw || '').toLowerCase().trim()));
        const nextMedium = Array.isArray(baseTiers.medium) ? [...baseTiers.medium] : [...DEFAULT_STATE.tiers.medium];
        if (!nextMedium.some((kw) => String(kw || '').toLowerCase().trim() === 'sol')) {
          const idx = nextMedium.indexOf('gpt-5.6-sol');
          if (idx >= 0) nextMedium.splice(idx, 1, 'sol');
          else nextMedium.push('sol');
        }
        merged.tiers = {
          light: Array.isArray(baseTiers.light) ? [...baseTiers.light] : [...DEFAULT_STATE.tiers.light],
          medium: nextMedium,
          heavy: cleanHeavy,
        };
        if (parsed.routingProfile === 'quality') {
          merged.routingProfile = 'auto';
        }
        saveState(merged);
      }
      return merged;
    }
    const restored = restoreUserStateFromVault();
    if (restored) {
      const mergedVault = {
        ...DEFAULT_STATE,
        ...restored,
        uiPrefs: {
          ...DEFAULT_STATE.uiPrefs,
          ...(restored.uiPrefs && typeof restored.uiPrefs === 'object' ? restored.uiPrefs : {}),
        },
        modelPolicies: { ...(restored.modelPolicies || {}), ...filePolicies },
      };
      saveState(mergedVault);
      return mergedVault;
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_STATE, uiPrefs: { ...DEFAULT_STATE.uiPrefs }, modelPolicies: filePolicies };
}

export const HISTORY_LIMIT = 50;

function mergeHistoryLists(incoming = [], disk = [], limit = HISTORY_LIMIT) {
  const byId = new Map();
  const add = (item) => {
    if (!item || typeof item !== 'object') return;
    const key = String(item.jobId || item.id || '');
    if (!key) return;
    const prev = byId.get(key);
    if (!prev || Number(item.endedAt || item.createdAt || 0) >= Number(prev.endedAt || prev.createdAt || 0)) {
      byId.set(key, item);
    }
  };
  for (const item of Array.isArray(disk) ? disk : []) add(item);
  for (const item of Array.isArray(incoming) ? incoming : []) add(item);
  return [...byId.values()]
    .sort((a, b) => Number(b.endedAt || b.startedAt || b.createdAt || 0) - Number(a.endedAt || a.startedAt || a.createdAt || 0))
    .slice(0, limit);
}

const WEB_SESSION_FLAG_KEYS = [
  'webSessionConfigured',
  'webSessionUpdatedAt',
  'webSessionStorage',
  'connectionSource',
  'desktopAppPath',
  'activeAccountId',
  'autoAccountFailover',
  'accounts',
  'uiPrefs',
  'webDomainPreset',
  'autoPromptCompression',
  'autoSyncFsProject',
  'workspaceProjects',
  'directChatTimestamps',
];

/**
 * Garde-fou : un objet d'état partiel (ancien snapshot, état reconstruit, etc.) ne doit jamais
 * effacer la session web du fichier disque. Les clés non définies (`undefined`) sont reprises
 * depuis le disque. Seule une déconnexion volontaire (`webSessionConfigured === false`,
 * posé par clearWebSession) laisse le champ tel quel.
 */
function preserveWebSessionFlags(st) {
  if (!st || typeof st !== 'object' || st._ephemeral) return;
  if (st.webSessionConfigured === false) return;
  const missing = WEB_SESSION_FLAG_KEYS.filter((key) => st[key] === undefined);
  if (!missing.length) return;
  try {
    if (!existsSync(STATE_PATH)) return;
    const disk = JSON.parse(readFileSync(STATE_PATH, 'utf-8').replace(/^\uFEFF/, ''));
    for (const key of missing) {
      if (disk?.[key] !== undefined && disk?.[key] !== null) st[key] = disk[key];
    }
  } catch { /* fichier illisible : on n'écrase rien de plus */ }
}

export function saveState(st, { replaceHistory = false } = {}) {
  const incomingPolicies = (st?.modelPolicies && typeof st.modelPolicies === 'object' && !Array.isArray(st.modelPolicies))
    ? st.modelPolicies
    : {};
  if (Object.keys(incomingPolicies).length > 0) {
    saveModelPoliciesFile(incomingPolicies);
  }
  const diskPolicies = loadModelPoliciesFile();
  const mergedPolicies = { ...diskPolicies, ...incomingPolicies };
  preserveWebSessionFlags(st);
  let mergedHistory = Array.isArray(st?.history) ? st.history : [];
  if (st && typeof st === 'object') {
    pruneStaleDirectChats(st);
    try {
      if (existsSync(STATE_PATH)) {
        const diskRaw = JSON.parse(readFileSync(STATE_PATH, 'utf-8').replace(/^\uFEFF/, ''));
        if (!replaceHistory && Array.isArray(diskRaw?.history)) {
          mergedHistory = mergeHistoryLists(mergedHistory, diskRaw.history, HISTORY_LIMIT);
        }
        if (diskRaw?.uiPrefs && typeof diskRaw.uiPrefs === 'object' && st.uiPrefs && typeof st.uiPrefs === 'object') {
          st.uiPrefs = { ...DEFAULT_STATE.uiPrefs, ...diskRaw.uiPrefs, ...st.uiPrefs };
        }
      }
    } catch { /* ignore */ }
  }
  if (st && typeof st === 'object') {
    st.modelPolicies = mergedPolicies;
    st.history = mergedHistory;
  }
  const payload = JSON.stringify(st && typeof st === 'object' ? { ...st, modelPolicies: mergedPolicies, history: mergedHistory } : st, null, 2);
  const tmp = `${STATE_PATH}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(STATE_PATH), { recursive: true });
    writeFileSync(tmp, payload, 'utf-8');
    try {
      renameSync(tmp, STATE_PATH);
    } catch {
      try { unlinkSync(tmp); } catch { /* ignore */ }
      writeFileSync(STATE_PATH, payload, 'utf-8');
    }
    backupUserStateToVault(st);
    return true;
  } catch {
    try { unlinkSync(tmp); } catch { /* ignore */ }
  }
  return false;
}

/** Computes an adaptive tool-turn cap so light tasks finish fast and heavy ones keep enough headroom. */
export function computeAdaptiveToolTurns({ routingProfile = 'auto', reasoningEffort = 'auto', executionMode = 'apply', promptText = '', model = '', filesCount = 0 } = {}) {
  const eff = resolveEffectiveReasoningEffort(reasoningEffort, { promptText, routingProfile, model, executionMode, filesCount });
  if (executionMode === 'plan' && reasoningEffort !== 'max' && !['quality', 'security', 'refactor'].includes(routingProfile)) {
    return filesCount >= 4 ? 10 : 8;
  }
  if (eff === 'max' || ['quality', 'security', 'refactor'].includes(routingProfile)) return 14;
  if (['eco', 'fast'].includes(routingProfile) || eff === 'standard') return 6;
  if (['patch', 'dry-run'].includes(executionMode)) return 6;
  return 8;
}

/**
 * Estimates remaining France Student quota % after a request, right before launch.
 * Calibrated from live /user/usage measurements: 0.2% per server turn on quota models, 0% on Mistral.
 */
export function estimateFsQuotaAfter({
  model = '',
  remainingPct = null,
  promptText = '',
  hasTools = false,
  routingProfile = 'auto',
  reasoningEffort = 'auto',
  enableWebSearch = false,
} = {}) {
  if (typeof remainingPct !== 'number' || !Number.isFinite(remainingPct)) return null;
  if (!String(model || '').trim()) return null;
  const rem = Math.max(0, Math.min(100, remainingPct));
  const exempt = isQuotaExemptModel(model);
  if (exempt) {
    return {
      exempt: true,
      model,
      remainingBeforePct: Number(rem.toFixed(1)),
      deltaPct: 0,
      afterPct: Number(rem.toFixed(1)),
      estTurns: hasTools ? 4 : 1,
      label: `Estimation quota FS après : ${rem.toFixed(1)} % (hors-quota · 0 %)`,
    };
  }
  const eff = resolveEffectiveReasoningEffort(reasoningEffort, { promptText, routingProfile, model, quotaRemainingPct: rem });
  const txt = String(promptText || '').trim();
  const len = txt.length;
  const complex = len > 420 || /\b(refactor|refonte|architecture|audit|complet|tout|tous|toutes|migrat|multi|benchmark|optimis)\b/i.test(txt);
  let estTurns = 1;
  if (hasTools) {
    if (eff === 'max' || ['quality', 'security', 'refactor'].includes(routingProfile)) estTurns = complex ? 8 : 6;
    else if (['eco', 'fast'].includes(routingProfile) || eff === 'standard') estTurns = complex ? 4 : 3;
    else estTurns = complex ? 6 : (len > 140 ? 5 : 3);
  } else if (enableWebSearch) {
    estTurns = 2;
  }
  if (hasTools && enableWebSearch) estTurns += 1;
  const weight = eff === 'max' ? 1.15 : (eff === 'standard' ? 0.95 : 1.0);
  const deltaPct = Math.min(rem, Math.max(0.2, Math.round(estTurns * 0.2 * weight * 10) / 10));
  const afterPct = Math.max(0, Math.round((rem - deltaPct) * 10) / 10);
  return {
    exempt: false,
    model,
    effectiveEffort: eff,
    remainingBeforePct: Number(rem.toFixed(1)),
    deltaPct,
    afterPct,
    estTurns,
    label: `Estimation quota FS après : ~${afterPct.toFixed(1)} % (−${deltaPct.toFixed(1)} % · ~${estTurns} tours · ${model})`,
  };
}

export const QUOTA_STRATEGIES = Object.freeze(['fs_priority', 'balanced', 'fs_only']);

export function normalizeQuotaStrategy(val, fallback = 'fs_priority') {
  const v = String(val ?? '').trim().toLowerCase();
  if (v === 'fs_priority' || v === 'priority' || v === 'fs-priority') return 'fs_priority';
  if (v === 'balanced' || v === 'mix' || v === 'hybrid') return 'balanced';
  if (v === 'fs_only' || v === 'fs-only' || v === 'only' || v === 'strict_fs') return 'fs_only';
  return QUOTA_STRATEGIES.includes(fallback) ? fallback : 'fs_priority';
}

export const QUOTA_STRATEGY_META = Object.freeze({
  fs_priority: Object.freeze({
    id: 'fs_priority',
    label: 'Priorité FS',
    title: 'Utiliser en priorité mes quotas France Student',
    agGainPctLabel: 'Estimation ~65 à 80 % de quota AG (non mesuré)',
    agGainPerTaskLabel: 'Estimation +3 à 5 % AG / tâche (indicatif)',
    fsCostPerTaskLabel: 'Estimation ~0,6 à 1,4 % FS / tâche (0 % sur Mistral observé)',
    agSharePct: 20,
    fsSharePct: 80,
    summary: 'Délègue le code, debug, refactor et analyses à France Student en priorité ; Antigravity garde les micro-réponses (≤ 3 lignes) et outils natifs.',
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Mix',
    title: 'Utiliser un mix France Student + Antigravity',
    agGainPctLabel: 'Estimation ~35 à 50 % de quota AG (non mesuré)',
    agGainPerTaskLabel: 'Estimation +2 à 3 % AG / tâche (indicatif)',
    fsCostPerTaskLabel: 'Estimation ~0,2 à 0,8 % FS / tâche (indicatif)',
    agSharePct: 50,
    fsSharePct: 50,
    summary: 'Antigravity gère les petites retouches (≤ 20 lignes) et questions rapides ; France Student prend les tâches moyennes/lourdes et multi-fichiers.',
  }),
  fs_only: Object.freeze({
    id: 'fs_only',
    label: 'FS seul',
    title: 'Utiliser uniquement France Student (très peu Antigravity)',
    agGainPctLabel: 'Estimation ~85 à 95 % de quota AG (non mesuré)',
    agGainPerTaskLabel: 'Estimation +6 à 9 % AG / grosse tâche (indicatif)',
    fsCostPerTaskLabel: 'Estimation ~0,8 à 2,0 % FS / tâche (0 % sur Mistral observé)',
    agSharePct: 8,
    fsSharePct: 92,
    summary: 'Antigravity agit en simple relais 1-appel (zéro lecture/édition native, réponse ultra-courte 1-3 lignes, bascule modèle de secours selon quota et droits, coût à vérifier).',
  }),
});

/** Keeps rules/AGENTS.md synchronized with Auto/Manual, permission mode & quota strategy (ultra-compact to minimize Antigravity context overhead). */
export function syncAgentsRule(autoDelegate = true, permissionMode = null, quotaStrategy = null) {
  const auto = Boolean(autoDelegate);
  const st = loadState();
  const effectivePerm = PERMISSION_MODES.includes(permissionMode)
    ? permissionMode
    : (st.permissionMode || 'acceptEdits');
  const strategy = normalizeQuotaStrategy(quotaStrategy ?? st.quotaStrategy, 'fs_priority');
  const writesDirectly = effectivePerm === 'acceptEdits' || effectivePerm === 'full';
  const execMode = writesDirectly ? 'apply' : 'plan';
  const scope = strategy === 'balanced'
    ? 'Petites retouches en natif ; délègue automatiquement les tâches moyennes/lourdes et multi-fichiers.'
    : strategy === 'fs_only'
      ? 'Confie systématiquement toutes les tâches techniques et rédactionnelles à France Student.'
      : 'Délègue automatiquement code, debug, refontes, scripts, tests et analyses dès le 1er tour AVANT tout read_file/edit_file/write_file natif.';
  const content = [
    '# France Student [ATG]',
    '',
    auto
      ? `Mode Auto (${strategy}, ${effectivePerm}) — PRIORITAIRE. ${scope}`
      : 'Mode Manuel. Délègue sur `/fs`, « avec FS » ou demande explicite.',
    `- Tâche simple : \`fs_delegate({task, workspaceRoot, files?, executionMode:"${execMode}"})\`. Pas de double travail.`,
    `- Mission multi-agent : \`fs_team({action:"mission",task,workspaceRoot,permissionMode:"${writesDirectly ? 'acceptEdits' : 'plan'}",waitSeconds:0})\`. Analyse : plan. Édition uniquement si demandée. Suivi \`fs_team({action:"status",id})\`.`,
    '- Suivi simple : `fs_job_status` (110s) ; preuves réelles, pas de succès sans résultat. Hub : `fs_mcp_hub`. Stitch/Chrome DevTools pour leur domaine.',
    '- Garde-fous : effort auto, compte et quota autorisés, accord si nécessaire, aucun prix ou gain supposé, aucun repli coûteux silencieux.',
    '',
  ].join('\n');
  mkdirSync(dirname(RULES_PATH), { recursive: true });
  writeFileSync(RULES_PATH, content, 'utf-8');
  try {
    const poolRule = join(homedir(), '.gemini', 'plugin-pool', 'fs-atg', 'rules', 'AGENTS.md');
    if (existsSync(dirname(poolRule)) && resolve(poolRule) !== resolve(RULES_PATH)) {
      writeFileSync(poolRule, content, 'utf-8');
    }
  } catch { /* non-blocking mirror sync */ }
  logEvent('info', 'core', 'settings.rule_synced', `Règle Antigravity mise à jour : mode ${auto ? 'Automatique' : 'Manuel'} (${effectivePerm}, ${strategy}).`, { autoDelegate: auto, permissionMode: effectivePerm, quotaStrategy: strategy });
  return { autoDelegate: auto, permissionMode: effectivePerm, quotaStrategy: strategy, path: RULES_PATH };
}

/** Allows a deployment to keep its credential outside the local JSON state. */
export function effectiveApiKey(state) {
  return String(process.env.FS_ATG_API_KEY || state?.apiKey || '').trim();
}

// A request necessarily holds its credential in memory while it is in flight.
// Cache only the value read from Windows Credential Manager, never serialize it
// into the state file, and clear it whenever the user changes/removes the key.
let credentialCache = '';
let credentialCacheLoaded = false;
let credentialCacheVersion = '';

function restoreCredentialFields(state, previous) {
  state.apiKey = previous.apiKey;
  if (previous.credentialStorage === undefined) delete state.credentialStorage;
  else state.credentialStorage = previous.credentialStorage;
  if (previous.credentialVersion === undefined) delete state.credentialVersion;
  else state.credentialVersion = previous.credentialVersion;
}

/**
 * Resolves the environment variable, a safely migrated legacy value, or the
 * Windows Credential Manager value.  A plaintext legacy value is removed from
 * the JSON state only after the credential store verifies it and this state has
 * been saved successfully.  If local persistence fails, the legacy field stays
 * intact so that no key can be lost.
 */
export async function resolveApiKey(state) {
  const environment = String(process.env.FS_ATG_API_KEY || '').trim();
  if (environment) return environment;
  if (state?._ephemeral === true) return String(state?.apiKey || '').trim();

  const legacy = String(state?.apiKey || '').trim();
  const version = String(state?.credentialVersion || '');
  if (!legacy && credentialCacheLoaded && credentialCacheVersion === version) return credentialCache;

  const previous = {
    apiKey: state?.apiKey,
    credentialStorage: state?.credentialStorage,
    credentialVersion: state?.credentialVersion,
  };
  const result = await resolveStateCredential(state);
  if (result.migrated) {
    state.credentialVersion = randomUUID();
    if (!saveState(state)) {
      restoreCredentialFields(state, previous);
      return legacy;
    }
  }

  // Do not keep an environment credential in a second cache.  It remains the
  // explicit deployment-level override and can change between requests.
  if (result.source === 'windows-credential-manager') {
    credentialCache = result.value;
    credentialCacheLoaded = true;
    credentialCacheVersion = String(state?.credentialVersion || '');
  }
  return result.value;
}

let webAccessCache = { token: '', expiresAtMs: 0, version: '' };
let webRefreshPromise = null;

export function primeWebAccessCache(token, expiresAtMs, version = '') {
  const clean = String(token || '').trim();
  const rawVer = String(version || '');
  const normVer = rawVer && !rawVer.includes(':') ? `default:${rawVer}` : rawVer;
  webAccessCache = clean
    ? { token: clean, expiresAtMs: Number(expiresAtMs) || (Date.now() + 300_000), version: normVer }
    : { token: '', expiresAtMs: 0, version: '' };
}

/** Remaining lifetime (ms) of the cached web access token; 0 when none is cached. */
export function webAccessExpiresInMs() {
  return webAccessCache.token ? Math.max(0, webAccessCache.expiresAtMs - Date.now()) : 0;
}

export function clearWebAccessCache() {
  webAccessCache = { token: '', expiresAtMs: 0, version: '' };
  webRefreshPromise = null;
}

export function parseApiTokenResponse(data, nowMs = Date.now()) {
  const accessToken = String(data?.accessToken ?? '').trim();
  if (!accessToken) return null;
  const rawExpAt = Number(data?.expiresAt);
  let expiresAtMs = (Number.isFinite(rawExpAt) && rawExpAt > 0)
    ? (rawExpAt < 1_000_000_000_000 ? rawExpAt * 1000 : rawExpAt)
    : 0;
  if (!(expiresAtMs > nowMs)) {
    const rawExpIn = Number(data?.expiresIn);
    expiresAtMs = nowMs + (Number.isFinite(rawExpIn) && rawExpIn > 0 ? rawExpIn * 1000 : 300_000);
  }
  return { accessToken, expiresAtMs };
}

export function extractSetCookieValue(headers, names = SESSION_COOKIE_NAMES) {
  let rawList = [];
  if (typeof headers?.getSetCookie === 'function') {
    rawList = headers.getSetCookie();
  } else {
    const headerVal = typeof headers?.get === 'function' ? headers.get('set-cookie') : headers?.['set-cookie'];
    if (Array.isArray(headerVal)) rawList = headerVal;
    else if (typeof headerVal === 'string' && headerVal.trim()) {
      rawList = headerVal.split(/,(?=\s*[^;,\s=]+=)/);
    }
  }
  const found = new Map();
  for (const raw of rawList) {
    const parts = String(raw || '').split(';');
    const pair = parts[0] || '';
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    if (!names.includes(name)) continue;
    const value = pair.slice(eq + 1).trim();
    const attrs = parts.slice(1).map((a) => a.trim());
    const maxAge = attrs.find((a) => /^max-age=/i.test(a));
    const expires = attrs.find((a) => /^expires=/i.test(a));
    const dead = !value
      || (maxAge && Number(maxAge.split('=')[1]) <= 0)
      || (expires && Date.parse(expires.slice(expires.indexOf('=') + 1)) <= Date.now());
    if (dead) found.delete(name);
    else found.set(name, value);
  }
  for (const name of names) {
    if (found.has(name)) return { name, value: found.get(name) };
  }
  return null;
}

export async function fetchAccessTokenFromWebSession(session, { fetchImpl = fetch, state = null } = {}) {
  const sessionToken = String(session?.sessionToken ?? '').trim();
  if (!sessionToken) {
    const err = new Error('Session France Student manquante.');
    err.status = 401;
    err.sessionExpired = true;
    throw err;
  }
  const cookieName = String(session?.cookieName || '__Secure-authjs.session-token').trim() || '__Secure-authjs.session-token';
  const identity = buildClientIdentityHeaders(state, {
    forClientTools: false,
    fallbackDeviceId: String(session?.deviceId || '').trim(),
  });
  const deviceId = String(session?.deviceId || '').trim() || identity.deviceId || randomUUID();
  const cookieParts = [];
  if (Array.isArray(session?.chunks) && session.chunks.length > 0) {
    for (const ch of session.chunks) {
      if (ch?.name && ch?.value) cookieParts.push(`${ch.name}=${ch.value}`);
    }
  } else {
    cookieParts.push(`${cookieName}=${sessionToken}`);
  }
  if (Array.isArray(session?.extraCookies)) {
    for (const c of session.extraCookies) {
      if (c?.name && c?.value && c.name !== 'francestudent-device-id') {
        cookieParts.push(`${c.name}=${c.value}`);
      }
    }
  }
  cookieParts.push(`francestudent-device-id=${deviceId}`);
  const cookieStr = cookieParts.join('; ');
  const res = await fetchImpl(`${OFFICIAL_WEB_ORIGIN}/api/auth/api-token`, {
    method: 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    headers: {
      Cookie: cookieStr,
      Accept: '*/*',
      Origin: OFFICIAL_WEB_ORIGIN,
      Referer: `${OFFICIAL_WEB_ORIGIN}/`,
      ...identity.headers,
      'francestudent-device-id': deviceId,
    },
  });
  if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) {
    const err = new Error('Session France Student expirée ou refusée — reconnecte-toi dans Réglages.');
    err.status = 401;
    err.sessionExpired = true;
    throw err;
  }
  if (!res.ok) {
    const errBody = (await res.text().catch(() => '')).slice(0, 180);
    const err = new Error(`api-token HTTP ${res.status}${errBody ? ` — ${errBody}` : ''}`);
    err.status = res.status;
    throw err;
  }
  let data;
  try {
    data = await res.json();
  } catch {
    const err = new Error('Réponse api-token illisible (JSON attendu).');
    err.status = 401;
    err.sessionExpired = true;
    throw err;
  }
  const parsed = parseApiTokenResponse(data);
  if (!parsed) {
    const err = new Error('Session France Student invalide (aucun accessToken reçu).');
    err.status = 401;
    err.sessionExpired = true;
    throw err;
  }
  const renewed = extractSetCookieValue(res.headers);
  return {
    accessToken: parsed.accessToken,
    expiresAtMs: parsed.expiresAtMs,
    renewedCookie: renewed?.value ?? null,
    renewedCookieName: renewed?.name ?? null,
  };
}

function authCacheVersion(activeIdOrState, maybeState) {
  if (activeIdOrState && typeof activeIdOrState === 'object') {
    const id = sanitizeAccountId(activeIdOrState.activeAccountId || 'default');
    return `${id}:${String(activeIdOrState.credentialVersion || '')}`;
  }
  const id = sanitizeAccountId(activeIdOrState || maybeState?.activeAccountId || 'default');
  return `${id}:${String(maybeState?.credentialVersion || '')}`;
}

export async function saveWebSessionAndPrime(state, session, accessToken, expiresAtMs) {
  const result = await saveWebSession(state, session);
  await clearStateCredential(state).catch(() => {});
  state.credentialVersion = randomUUID();
  if (!saveState(state)) {
    throw new Error('La session est enregistrée, mais l’état local n’a pas pu être mis à jour.');
  }
  credentialCache = '';
  credentialCacheLoaded = false;
  credentialCacheVersion = '';
  primeWebAccessCache(accessToken, expiresAtMs, authCacheVersion(state));
  logEvent('info', 'core', 'auth.web_session_saved', 'Session France Student longue durée enregistrée.');
  return result;
}

export function listAccounts(state = loadState()) {
  const raw = Array.isArray(state?.accounts) ? state.accounts : [];
  const activeId = sanitizeAccountId(state?.activeAccountId || 'default');
  const byId = new Map();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = sanitizeAccountId(item.id);
    byId.set(id, {
      id,
      label: String(item.label || (id === 'default' ? 'Compte principal' : id)).trim(),
      email: String(item.email || '').trim() || null,
      mode: String(item.mode || 'web-session'),
      source: normalizeConnectionSource(item.source || state?.connectionSource, 'auto'),
      addedAt: Number(item.addedAt) || Date.now(),
      lastUsedAt: Number(item.lastUsedAt) || null,
      lastQuotaPct: Number.isFinite(Number(item.lastQuotaPct)) ? Number(item.lastQuotaPct) : null,
      lastQuotaAt: Number(item.lastQuotaAt) || null,
      cooldownUntil: Number(item.cooldownUntil) || null,
      active: id === activeId,
    });
  }

  const primaryConfigured = Boolean(
    state?.webSessionConfigured ||
    state?.webSession?.sessionToken ||
    state?.apiKey ||
    state?.credentialStorage === 'windows-credential-manager'
  );
  if (primaryConfigured && !byId.has('default')) {
    byId.set('default', {
      id: 'default',
      label: 'Compte principal',
      email: null,
      mode: state?.webSessionConfigured ? 'web-session' : 'api-key',
      source: normalizeConnectionSource(state?.connectionSource, 'auto'),
      addedAt: Number(state?.webSessionUpdatedAt) || Date.now(),
      lastUsedAt: Date.now(),
      lastQuotaPct: null,
      lastQuotaAt: null,
      cooldownUntil: null,
      active: activeId === 'default',
    });
  }

  return [...byId.values()].map((a) => ({ ...a, active: a.id === activeId }));
}

export async function upsertAccountProfile(state, {
  id = '',
  label = '',
  email = '',
  source = 'auto',
  apiKey = '',
  webSession = null,
  accessToken = '',
  expiresAtMs = 0,
  setActive = true,
} = {}) {
  const accountId = id ? sanitizeAccountId(id) : `acc-${Date.now().toString(36).slice(-5)}`;
  const existing = listAccounts(state);
  const saved = await saveAccountSecret(state, accountId, { apiKey, webSession });

  const now = Date.now();
  const nextList = existing.filter((a) => a.id !== accountId);
  const prev = existing.find((a) => a.id === accountId);
  const cleanLabel = String(label || prev?.label || (accountId === 'default' ? 'Compte principal' : `Compte ${nextList.length + 1}`)).trim();
  nextList.push({
    id: accountId,
    label: cleanLabel,
    email: String(email || prev?.email || '').trim() || null,
    mode: saved.mode,
    source: normalizeConnectionSource(source || prev?.source || state?.connectionSource, 'auto'),
    addedAt: prev?.addedAt || now,
    lastUsedAt: setActive ? now : (prev?.lastUsedAt || null),
    lastQuotaPct: prev?.lastQuotaPct ?? null,
    lastQuotaAt: prev?.lastQuotaAt ?? null,
    cooldownUntil: null,
  });

  state.accounts = nextList.map(({ active, ...rest }) => rest);
  if (setActive) {
    state.activeAccountId = accountId;
    state.credentialVersion = randomUUID();
    credentialCache = saved.mode === 'api-key' ? String(apiKey || '').trim() : '';
    credentialCacheLoaded = saved.mode === 'api-key';
    credentialCacheVersion = String(state.credentialVersion);
    if (accessToken) {
      primeWebAccessCache(accessToken, expiresAtMs, authCacheVersion(accountId, state));
    } else {
      clearWebAccessCache();
    }
  }
  if (state._ephemeral !== true) saveState(state);
  logEvent('info', 'auth', 'auth.account_upserted', `Compte France Student enregistré : ${cleanLabel} (${accountId}).`);
  return { ok: true, id: accountId, label: cleanLabel, mode: saved.mode, accounts: listAccounts(state) };
}

export function switchActiveAccount(state, accountId) {
  const targetId = sanitizeAccountId(accountId);
  const accounts = listAccounts(state);
  const found = accounts.find((a) => a.id === targetId);
  if (!found) {
    throw new Error(`Compte introuvable : ${targetId}`);
  }
  const now = Date.now();
  state.accounts = accounts.map(({ active, ...rest }) => ({
    ...rest,
    lastUsedAt: rest.id === targetId ? now : rest.lastUsedAt,
  }));
  state.activeAccountId = targetId;
  state.credentialVersion = randomUUID();
  // Reset direct chat cache when switching user so we never post to another user's chatId
  state.directChats = {};
  credentialCache = '';
  credentialCacheLoaded = false;
  credentialCacheVersion = '';
  clearWebAccessCache();
  if (state._ephemeral !== true) saveState(state);
  logEvent('info', 'auth', 'auth.account_switched', `Compte actif basculé vers : ${found.label} (${targetId}).`);
  return { ok: true, activeAccountId: targetId, account: { ...found, active: true }, accounts: listAccounts(state) };
}

export async function removeAccountProfile(state, accountId) {
  const targetId = sanitizeAccountId(accountId);
  await deleteAccountSecret(state, targetId);
  const remaining = listAccounts(state).filter((a) => a.id !== targetId);
  state.accounts = remaining.map(({ active, ...rest }) => rest);
  if (sanitizeAccountId(state.activeAccountId || 'default') === targetId) {
    const next = remaining[0]?.id || 'default';
    state.activeAccountId = next;
    state.directChats = {};
  }
  state.credentialVersion = randomUUID();
  credentialCache = '';
  credentialCacheLoaded = false;
  credentialCacheVersion = '';
  clearWebAccessCache();
  if (state._ephemeral !== true) saveState(state);
  logEvent('info', 'auth', 'auth.account_removed', `Compte supprimé : ${targetId}.`);
  return { ok: true, activeAccountId: state.activeAccountId, accounts: listAccounts(state) };
}

export function updateAccountQuotaSnapshot(state, remainingPct) {
  if (!state || typeof state !== 'object' || !Number.isFinite(Number(remainingPct))) return;
  const activeId = sanitizeAccountId(state.activeAccountId || 'default');
  const accounts = listAccounts(state);
  if (!accounts.length) return;
  const now = Date.now();
  state.accounts = accounts.map(({ active, ...rest }) => (
    rest.id === activeId
      ? { ...rest, lastQuotaPct: Math.round(Number(remainingPct) * 10) / 10, lastQuotaAt: now }
      : rest
  ));
  if (state._ephemeral !== true) saveState(state);
}

export function tryFailoverAccount(state, { reason = 'quota', excludeIds = [] } = {}) {
  if (!state || state.autoAccountFailover === false) return { switched: false, reason: 'disabled' };
  const currentId = sanitizeAccountId(state.activeAccountId || 'default');
  const excluded = new Set([currentId, ...excludeIds.map(sanitizeAccountId)]);
  const cutoff = Number(state.cutoffPercent ?? 15);
  const now = Date.now();
  const candidates = listAccounts(state).filter((a) => {
    if (excluded.has(a.id)) return false;
    if (a.cooldownUntil && a.cooldownUntil > now) return false;
    if (a.lastQuotaPct != null && a.lastQuotaPct <= cutoff) return false;
    return true;
  });
  if (!candidates.length) return { switched: false, reason: 'no_healthy_backup' };
  // Prefer highest known remaining quota (or unknown = fresh candidate)
  candidates.sort((a, b) => (b.lastQuotaPct ?? 100) - (a.lastQuotaPct ?? 100));
  const next = candidates[0];
  // Mark old account cooldown briefly so we don't ping-pong
  if (reason === 'auth_401' || reason === 'cooldown') {
    state.accounts = listAccounts(state).map(({ active, ...rest }) => (
      rest.id === currentId ? { ...rest, cooldownUntil: now + 10 * 60 * 1000 } : rest
    ));
  }
  const switched = switchActiveAccount(state, next.id);
  logEvent('warn', 'auth', 'auth.account_failover', `Bascule auto (${reason}) : ${currentId} → ${next.label} (${next.id}).`);
  return { switched: true, from: currentId, to: next.id, label: next.label, accounts: switched.accounts };
}

export async function resolveAuthToken(state, { forceRefresh = false, fetchImpl = fetch, persist = true } = {}) {
  const environment = String(process.env.FS_ATG_API_KEY || '').trim();
  if (environment) return environment;

  const activeId = sanitizeAccountId(state?.activeAccountId || 'default');
  const version = authCacheVersion(activeId, state);

  // Multi-account path for secondary profiles
  if (activeId !== 'default') {
    if (
      !forceRefresh &&
      webAccessCache.token &&
      webAccessCache.version === version &&
      webAccessCache.expiresAtMs - Date.now() > TOKEN_REFRESH_MARGIN_MS
    ) {
      return webAccessCache.token;
    }
    const secret = await readAccountSecret(state, activeId);
    if (secret.mode === 'web-session' && secret.webSession?.sessionToken) {
      const runRefresh = async () => {
        const fresh = await fetchAccessTokenFromWebSession(secret.webSession, { fetchImpl, state });
        if (fresh.renewedCookie && fresh.renewedCookie !== secret.webSession.sessionToken) {
          const updatedSession = {
            ...secret.webSession,
            sessionToken: fresh.renewedCookie,
            cookieName: fresh.renewedCookieName || secret.webSession.cookieName,
            updatedAt: Date.now(),
          };
          if (persist && state && state._ephemeral !== true) {
            await saveAccountSecret(state, activeId, { webSession: updatedSession }).catch(() => {});
            state.credentialVersion = randomUUID();
            saveState(state);
          }
        }
        primeWebAccessCache(fresh.accessToken, fresh.expiresAtMs, `${activeId}:${String(state?.credentialVersion || '')}`);
        return fresh.accessToken;
      };
      webRefreshPromise ??= runRefresh().finally(() => {
        webRefreshPromise = null;
      });
      return await webRefreshPromise;
    }
    if (secret.mode === 'api-key' && secret.apiKey) {
      return secret.apiKey;
    }
    return '';
  }

  const hasWebHint = Boolean(state?.webSessionConfigured || state?.webSession?.sessionToken);
  if (
    !forceRefresh &&
    hasWebHint &&
    webAccessCache.token &&
    webAccessCache.version === version &&
    webAccessCache.expiresAtMs - Date.now() > TOKEN_REFRESH_MARGIN_MS
  ) {
    return webAccessCache.token;
  }

  let session = null;
  if (hasWebHint || (!state?.apiKey && !state?.credentialStorage)) {
    session = await readWebSession(state);
  }
  if (session?.sessionToken) {
    const runRefresh = async () => {
      const fresh = await fetchAccessTokenFromWebSession(session, { fetchImpl, state });
      if (fresh.renewedCookie && fresh.renewedCookie !== session.sessionToken) {
        const updatedSession = {
          ...session,
          sessionToken: fresh.renewedCookie,
          cookieName: fresh.renewedCookieName || session.cookieName,
          updatedAt: Date.now(),
        };
        if (persist && state && state._ephemeral !== true) {
          await saveWebSession(state, updatedSession).catch(() => {});
          state.credentialVersion = randomUUID();
          saveState(state);
        } else if (state && typeof state === 'object') {
          state.webSession = updatedSession;
          state.webSessionUpdatedAt = updatedSession.updatedAt;
        }
      }
      primeWebAccessCache(fresh.accessToken, fresh.expiresAtMs, `${activeId}:${String(state?.credentialVersion || '')}`);
      return fresh.accessToken;
    };
    webRefreshPromise ??= runRefresh().finally(() => {
      webRefreshPromise = null;
    });
    return await webRefreshPromise;
  }

  return await resolveApiKey(state);
}

/** A status-only representation suitable for the panel and MCP diagnostics. */
export async function apiCredentialStatus(state) {
  if (String(process.env.FS_ATG_API_KEY || '').trim()) {
    return { configured: true, mode: 'environment', storage: 'environment', sessionActive: false, activeAccountId: 'environment' };
  }
  const activeId = sanitizeAccountId(state?.activeAccountId || 'default');
  if (activeId !== 'default') {
    const secret = await readAccountSecret(state, activeId).catch(() => ({ mode: 'none' }));
    if (secret.mode === 'web-session') {
      return {
        configured: true,
        mode: 'web-session',
        storage: keychainSupported() ? 'windows-credential-manager' : 'state-file',
        sessionActive: true,
        activeAccountId: activeId,
        sessionUpdatedAt: secret.webSession?.updatedAt || null,
      };
    }
    if (secret.mode === 'api-key') {
      return {
        configured: true,
        mode: 'api-key',
        storage: keychainSupported() ? 'windows-credential-manager' : 'state-file',
        sessionActive: false,
        activeAccountId: activeId,
      };
    }
    return { configured: false, mode: 'none', storage: 'windows-credential-manager', sessionActive: false, activeAccountId: activeId };
  }
  const hasWebHint = Boolean(state?.webSessionConfigured || state?.webSession?.sessionToken);
  let sessionUnreadable = false;
  const webSession = hasWebHint || (!state?.apiKey && !state?.credentialStorage)
    ? await readWebSession(state, { reportErrors: true }).catch(() => { sessionUnreadable = true; return null; })
    : null;
  if (webSession?.sessionToken) {
    return {
      configured: true,
      mode: 'web-session',
      storage: state?.webSessionStorage || (keychainSupported() ? 'windows-credential-manager' : 'state-file'),
      sessionActive: true,
      activeAccountId: 'default',
      sessionUpdatedAt: state?.webSessionUpdatedAt || webSession.updatedAt || null,
    };
  }
  const value = await resolveApiKey(state);
  if (value) {
    return {
      configured: true,
      mode: 'api-key',
      storage: state?.apiKey ? 'state-file' : 'windows-credential-manager',
      sessionActive: false,
    };
  }
  const status = await stateCredentialStatus(state);
  const configured = Boolean(status.configured);
  return {
    configured,
    mode: configured ? 'api-key' : (sessionUnreadable || status.unreadable ? 'unavailable' : 'none'),
    storage: status.storage,
    sessionActive: false,
  };
}

/** Stores a new user-entered key (or upgrades a pasted next-auth session cookie) without ever persisting secrets in Windows JSON state. */
export async function saveApiKey(state, value) {
  let cleaned = String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();
  cleaned = cleaned.replace(/^Bearer\s+/i, '').trim();
  const cookieMatch = /(?:^|;\s*)(?:__Secure-)?(?:authjs|next-auth)\.session-token=([^;\s]+)/i.exec(cleaned);
  if (cookieMatch) cleaned = cookieMatch[1].trim();
  if (!cleaned) throw new Error('La clé ou le jeton est vide.');

  if (!cleaned.startsWith('sk-') && cleaned.length >= 20) {
    for (const cookieName of SESSION_COOKIE_NAMES) {
      try {
        const tok = await fetchAccessTokenFromWebSession({
          sessionToken: cleaned,
          cookieName,
        });
        const sessionRes = await saveWebSessionAndPrime(
          state,
          {
            sessionToken: tok.renewedCookie || cleaned,
            cookieName: tok.renewedCookieName || cookieName,
            deviceId: randomUUID(),
            updatedAt: Date.now(),
          },
          tok.accessToken,
          tok.expiresAtMs
        );
        return { ...sessionRes, mode: 'web-session' };
      } catch { /* fallback to standard API key if not a valid web session cookie */ }
    }
  }

  const result = await saveStateCredential(state, cleaned);
  await clearWebSession(state).catch(() => {});
  clearWebAccessCache();
  state.credentialVersion = randomUUID();
  if (!saveState(state)) {
    throw new Error('La clé est protégée, mais l’état local n’a pas pu être mis à jour. Réessaie avant de fermer Antigravity.');
  }
  credentialCache = cleaned;
  credentialCacheLoaded = true;
  credentialCacheVersion = String(state.credentialVersion);
  return result;
}

/** Removes locally managed credentials (manual key and web session); an environment variable remains untouched. */
export async function removeApiKey(state) {
  await clearStateCredential(state);
  await clearWebSession(state);
  clearWebAccessCache();
  state.credentialVersion = randomUUID();
  if (!saveState(state)) {
    throw new Error('La clé a été retirée du trousseau, mais l’état local n’a pas pu être mis à jour. Réessaie avant de fermer Antigravity.');
  }
  credentialCache = '';
  credentialCacheLoaded = false;
  credentialCacheVersion = '';
}

export function estimateTokens(text) {
  // Deliberately local and approximate: it is an indication before sending,
  // not a billable-usage claim from the provider.
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

/**
 * Compresse localement les espaces/sauts de ligne redondants hors blocs de code
 * pour économiser des tokens en entrée sur France Student sans altérer le sens.
 */
export function compactPromptText(text) {
  const src = String(text || '');
  if (src.length < 180) return src.trim();
  const parts = src.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, idx) => (idx % 2 === 1
      ? part
      : part.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ')))
    .join('')
    .trim();
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  if (signal) {
    if (signal.aborted) { clearTimeout(timer); reject(new Error('Annulé.')); return; }
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Annulé.')); }, { once: true });
  }
});

function slotLimit(state) {
  return state?.mode === 'eco' ? 1 : Math.max(1, Math.min(6, Number(state?.maxParallel ?? 3)));
}

function clearStaleSlots() {
  try {
    if (!existsSync(SLOT_DIR)) return;
    const now = Date.now();
    for (const entry of readdirSync(SLOT_DIR)) {
      const path = join(SLOT_DIR, entry);
      try {
        // A process that dies cannot release its lease. Two hours is far above
        // normal requests and protects against an orphaned local lock.
        if (now - statSync(path).mtimeMs > 2 * 60 * 60 * 1000) unlinkSync(path);
      } catch { /* another process may have released it */ }
    }
  } catch { /* scheduler is best-effort; the API remains the authority */ }
}

export function globalSlotStatus(state) {
  clearStaleSlots();
  try {
    const active = existsSync(SLOT_DIR) ? readdirSync(SLOT_DIR).filter((name) => name.endsWith('.lease')).length : 0;
    return { active, limit: slotLimit(state) };
  } catch {
    return { active: 0, limit: slotLimit(state) };
  }
}

/**
 * Cross-process semaphore shared by the side panel and the MCP server.
 * It prevents each process from independently opening its own maxParallel
 * streams. File creation with wx is atomic on Windows and POSIX.
 */
export async function acquireGlobalSlot(state, owner, signal) {
  const limit = slotLimit(state);
  mkdirSync(SLOT_DIR, { recursive: true });
  for (;;) {
    clearStaleSlots();
    for (let index = 0; index < limit; index++) {
      const path = join(SLOT_DIR, `slot-${index}.lease`);
      try {
        const fd = openSync(path, 'wx', 0o600);
        closeSync(fd);
        writeFileSync(path, JSON.stringify({ owner, startedAt: Date.now() }), 'utf8');
        let released = false;
        return {
          index,
          release() {
            if (released) return;
            released = true;
            try { unlinkSync(path); } catch { /* already cleared */ }
          },
        };
      } catch (e) {
        if (e?.code !== 'EEXIST') throw e;
      }
    }
    await sleep(250, signal);
  }
}

/** Accept old array snapshots, but expire them from their file timestamp. */
export function liveJobsFromSnapshot(snapshot, now = Date.now(), modifiedAt = 0) {
  if (Array.isArray(snapshot)) {
    return modifiedAt && now - modifiedAt <= LIVE_JOB_TTL_MS ? snapshot : [];
  }
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.jobs)) return [];
  const heartbeatAt = Number(snapshot.heartbeatAt ?? 0);
  return heartbeatAt && now - heartbeatAt <= LIVE_JOB_TTL_MS ? snapshot.jobs : [];
}

export function readLiveJobs() {
  const jobs = new Map();
  let names;
  try {
    names = readdirSync(STATE_DIR).filter(name => /^\.fsatg_live(?:_\d+)?\.json$/.test(name));
  } catch { return []; }
  for (const name of names) {
    const path = join(STATE_DIR, name);
    try {
      const modified = statSync(path).mtimeMs;
      if (Date.now() - modified > LIVE_JOB_TTL_MS) continue;
      const snapshot = JSON.parse(readFileSync(path, 'utf8'));
      for (const job of liveJobsFromSnapshot(snapshot, Date.now(), modified)) {
        jobs.set(job.jobId || job.id, job);
      }
    } catch { /* A client may close while the panel refreshes. */ }
  }
  return [...jobs.values()];
}

export function writeLiveJobs(list) {
  const path = join(STATE_DIR, '.fsatg_live_' + process.pid + '.json');
  try {
    if (!list.length) {
      if (existsSync(path)) unlinkSync(path);
      return;
    }
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(path + '.tmp', JSON.stringify({ heartbeatAt: Date.now(), jobs: list }), 'utf8');
    renameSync(path + '.tmp', path);
  } catch { /* Activity reporting must not interrupt a generation. */ }
}

export function remainingPercents(obj, out = [], depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 5) return out;
  if (typeof obj.remainingPercent === 'number') out.push(obj.remainingPercent);
  else if (typeof obj.usedPercent === 'number') out.push(100 - obj.usedPercent);
  const pick = (re) => {
    for (const [k, v] of Object.entries(obj)) if (re.test(k) && typeof v === 'number') return v;
    return undefined;
  };
  const limit = pick(/^(limit|max|quota|budget|total)$/i);
  const used = pick(/^(used|usage|consumed|spent|current)$/i);
  const remaining = pick(/^(remaining|left|available)$/i);
  if (limit && limit > 0) {
    if (remaining !== undefined) out.push((100 * remaining) / limit);
    else if (used !== undefined) out.push(100 * (1 - used / limit));
  }
  for (const v of Object.values(obj)) if (v && typeof v === 'object') remainingPercents(v, out, depth + 1);
  return out;
}

export async function fsJson(state, method, path, body, signal) {
  let apiKey = await resolveAuthToken(state);
  if (!apiKey) throw new Error('Aucune clé API / session France Student enregistrée.');
  const base = OFFICIAL_API_BASE_URL;
  const identity = buildClientIdentityHeaders(state, { forClientTools: false });
  const doRequest = (token) => fetch(base + path, {
    method,
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      ...identity.headers,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let res = await doRequest(apiKey);
  if (res.status === 401) {
    await res.text().catch(() => {});
    const refreshed = await resolveAuthToken(state, { forceRefresh: true }).catch(() => '');
    if (refreshed && refreshed !== apiKey) {
      apiKey = refreshed;
      res = await doRequest(apiKey);
    }
  }
  if (!res.ok) {
    const txt = (await res.text().catch(() => '')).slice(0, 220);
    throw new Error(`HTTP ${res.status}${txt ? ' — ' + txt : ''}`);
  }
  const txt = await res.text();
  return txt ? JSON.parse(txt) : undefined;
}

const UPLOAD_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
const UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

export function guessUploadMimeType(filePath) {
  return UPLOAD_MIME_TYPES[extname(String(filePath || '')).toLowerCase()] || 'application/octet-stream';
}

/**
 * Envoie un fichier local (capture d'écran, image) vers France Student
 * (POST /filesv2, multipart, champ "file") et renvoie son identifiant,
 * à passer ensuite dans `fileIds` de streamGeneration.
 */
export async function uploadFileToFs(state, filePath, { signal } = {}) {
  const p = String(filePath || '').trim();
  if (!p) throw new Error('uploadFileToFs : chemin de fichier manquant.');
  if (!existsSync(p)) throw new Error(`uploadFileToFs : fichier introuvable (${p}).`);
  const size = statSync(p).size;
  if (!size) throw new Error(`uploadFileToFs : fichier vide (${p}).`);
  if (size > UPLOAD_MAX_BYTES) throw new Error(`uploadFileToFs : fichier trop gros (${Math.round(size / 1024 / 1024)} Mo > 20 Mo).`);
  let apiKey = await resolveAuthToken(state);
  if (!apiKey) throw new Error('Aucune clé API / session France Student enregistrée.');
  const bytes = readFileSync(p);
  const mimeType = guessUploadMimeType(p);
  const fileName = basename(p);
  const doUpload = (token) => {
    // FormData doit être recréé à chaque tentative (le corps est consommé).
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mimeType }), fileName);
    return fetch(`${OFFICIAL_API_BASE_URL}/filesv2`, {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  };
  let res = await doUpload(apiKey);
  if (res.status === 401 && state?.webSessionConfigured) {
    await res.body?.cancel?.().catch(() => {});
    apiKey = await resolveAuthToken(state, { forceRefresh: true });
    res = await doUpload(apiKey);
  }
  if (!res.ok) {
    const txt = (await res.text().catch(() => '')).slice(0, 220);
    throw new Error(`Upload /filesv2 échoué : HTTP ${res.status}${txt ? ' — ' + txt : ''}`);
  }
  const raw = await res.text();
  let fileObj;
  try { fileObj = raw ? JSON.parse(raw) : null; } catch { fileObj = null; }
  const id = fileObj?.id ?? fileObj?.file?.id ?? fileObj?.data?.id;
  if (!id) throw new Error(`Upload /filesv2 : réponse sans identifiant de fichier (${raw.slice(0, 160)}).`);
  logEvent('info', 'core', 'files.uploaded', `Fichier envoyé (${fileName}, ${size} octets) → ${id}.`, { fileName, size, mimeType });
  return String(id);
}

export const VISION_LIVE_INSTRUCTIONS = `\n\nMode Computer Use Autonome (France Student pilote le PC Windows) :
À chaque tour, tu reçois une capture d'écran JPEG compressée (dimensions exactes indiquées dans le contexte) ainsi que, si disponible, la liste des fenêtres ouvertes et les contrôles UIA.
Quand un clic vient d'être exécuté au tour précédent, un VISEUR ROUGE avec un point central et l'étiquette "(x, y)" est dessiné sur la capture à l'endroit exact où le clic a atterri : vérifie-le immédiatement pour savoir si la cible a été touchée ou s'il faut ajuster !
Réponds TOUJOURS par une phrase ultra-courte décrivant ce que tu vois, suivie d'UN SEUL bloc JSON strict indiquant la prochaine action :
- Cliquer sur un bouton nommé (le plus fiable) : {"action":"ui_click","name":"...","title":"..."}
- Cliquer à des coordonnées sur l'image capturée : {"action":"click","x":640,"y":360,"coordSpace":"image"} (ou "double_click" / "right_click")
- Activer une fenêtre : {"action":"focus_window","title":"Deezer"}
- Raccourci clavier (ex: ouvrir menu Démarrer / recherche Windows) : {"action":"hotkey","keys":"ctrl+esc"} ou {"action":"key","key":"enter"}
- Taper du texte : {"action":"type","text":"Deezer"}
- Attendre l'ouverture d'une fenêtre : {"action":"wait_for","windowTitle":"Deezer","timeoutMs":5000}
- Lire le texte à l'écran si flou : {"action":"ocr_screen"}
- Si la tâche est terminée : {"action":"done","summary":"Deezer est ouvert et prêt."}
- Si action sensible (paiement, suppression, envoi de message, mot de passe) : {"action":"confirm","reason":"..."}
Privilégie les actions les plus économes en tours (ex: focus_window ou hotkey Win + type + Enter au lieu de 5 clics successifs). Ne donne jamais plus d'UN objet JSON par tour.`;

/**
 * Prépare les pièces jointes visuelles d'un job (capture d'écran + images
 * locales), les envoie sur /filesv2 et renvoie leurs identifiants.
 * Les dépendances sont injectées pour rester testable sans écran ni réseau.
 */
export async function prepareVisionAttachments({
  job,
  state,
  permissionMode = 'acceptEdits',
  executeComputerAction,
  uploadFile = uploadFileToFs,
  onThought = () => {},
} = {}) {
  const paths = [];
  const errors = [];
  if (job?.attachScreenshot) {
    const screenIndex = Number.isInteger(job.screenIndex) ? job.screenIndex : Number(state?.selectedScreenIndex ?? 0) || 0;
    try {
      if (typeof executeComputerAction !== 'function') throw new Error('Computer Use indisponible.');
      const res = await executeComputerAction(
        { action: 'screenshot', screenIndex },
        { permissionMode, computerUseEnabled: state?.computerUseEnabled !== false },
      );
      if (res?.path) {
        paths.push(res.path);
        onThought(`Capture écran jointe (Écran #${(res.screenIndex ?? screenIndex) + 1}${res.screensCount ? `/${res.screensCount}` : ''}, ${res.width}x${res.height}${res.protectedSurface ? ', surface protégée' : ''})`);
      }
    } catch (e) {
      errors.push(`Capture écran impossible : ${e?.message || e}`);
    }
  }
  for (const p of Array.isArray(job?.imagePaths) ? job.imagePaths : []) {
    const s = String(p || '').trim();
    if (s) paths.push(isAbsolute(s) || !job?.workspaceRoot ? s : join(job.workspaceRoot, s));
  }
  const fileIds = [];
  for (const p of paths.slice(0, 6)) {
    try {
      fileIds.push(await uploadFile(state, p));
    } catch (e) {
      errors.push(`Image non envoyée (${basename(p)}) : ${e?.message || e}`);
    }
  }
  for (const err of errors) onThought(err);
  if (paths.length > 6) onThought(`Seules les 6 premières images ont été jointes (${paths.length} fournies).`);
  return { fileIds, paths, errors };
}

export function chatBudgetPercent(usage) {
  const chatPct = typeof usage?.chatBudget?.remainingPercent === 'number'
    ? usage.chatBudget.remainingPercent
    : (typeof usage?.chatBudget?.usedPercent === 'number' ? 100 - usage.chatBudget.usedPercent : null);
  return Number.isFinite(chatPct) ? Math.max(0, Math.min(100, chatPct)) : null;
}

export async function fetchQuotaSnapshot(state) {
  const [usage, tokens] = await Promise.all([
    fsJson(state, 'GET', '/user/usage'),
    fsJson(state, 'GET', '/user/tokenusage').catch(() => undefined),
  ]);
  const chatPct = chatBudgetPercent(usage);
  if (Number.isFinite(chatPct)) {
    updateAccountQuotaSnapshot(state, chatPct);
  }
  return {
    remainingPct: chatPct,
    resetAt: usage?.chatBudget?.resetAt ?? null,
    powerUpActive: Boolean(usage?.rateLimitPowerUpActive),
    totalTokens: tokens?.totalTokenCount ?? null,
    reasoningTokens: tokens?.reasoningTokenCount ?? null,
    sources: Number.isFinite(chatPct) ? 1 : 0,
    at: Date.now(),
  };
}

export function fetchChatContext(state, chatId) {
  return fsJson(state, 'GET', `/chats/${chatId}/context`);
}

export function compactChatContext(state, chatId) {
  return fsJson(state, 'POST', `/chats/${chatId}/context`);
}

/** Deletes a France Student chat (best-effort cleanup for orphan chats created by failed fallback attempts). */
export async function deleteChat(state, chatId) {
  const id = String(chatId || '').trim();
  if (!id) return false;
  try {
    await fsJson(state, 'DELETE', `/chats/${encodeURIComponent(id)}`);
    return true;
  } catch {
    return false;
  }
}

let cachedPersonalization = null;
let cachedPersonalizationAt = 0;

/** Reads native France Student user settings (Canvas documentToolsEnabled, imageGenerationToolEnabled, gptReasoning, webSearchMode, promptCompression). */
export async function fetchUserPersonalization(state, { force = false } = {}) {
  if (!force && cachedPersonalization && Date.now() - cachedPersonalizationAt < 60_000) {
    return cachedPersonalization;
  }
  const res = await fsJson(state, 'GET', '/user/instructions');
  cachedPersonalization = res || null;
  cachedPersonalizationAt = Date.now();
  return cachedPersonalization;
}

/** Updates native France Student user personalization settings (partial PATCH /user/instructions). */
export async function updateUserPersonalization(state, patch = {}) {
  if (!patch || typeof patch !== 'object' || !Object.keys(patch).length) return cachedPersonalization;
  const res = await fsJson(state, 'PATCH', '/user/instructions', patch);
  cachedPersonalization = res || { ...(cachedPersonalization || {}), ...patch };
  cachedPersonalizationAt = Date.now();
  return cachedPersonalization;
}

/**
 * Syncs France Student native Canvas (documentToolsEnabled) and Image Generation
 * (imageGenerationToolEnabled) only when the desired value differs from the cached server state.
 * Best-effort: never fails a request if the token lacks /user/instructions scope.
 */
export async function syncNativeCapabilities(state, {
  enableCanvas = null,
  enableImageGen = null,
  imageGenerationModel = null,
  gptReasoning = null,
  promptCompression = null,
} = {}) {
  if (enableCanvas === null && enableImageGen === null && !imageGenerationModel && !gptReasoning && !promptCompression) {
    return { synced: false };
  }
  try {
    const cur = await fetchUserPersonalization(state).catch(() => null);
    const patch = {};
    if (typeof enableCanvas === 'boolean' && (!cur || cur.documentToolsEnabled !== enableCanvas)) {
      patch.documentToolsEnabled = enableCanvas;
    }
    if (typeof enableImageGen === 'boolean' && (!cur || cur.imageGenerationToolEnabled !== enableImageGen)) {
      patch.imageGenerationToolEnabled = enableImageGen;
    }
    if (typeof imageGenerationModel === 'string' && imageGenerationModel.trim() && (!cur || cur.imageGenerationModel !== imageGenerationModel.trim())) {
      patch.imageGenerationModel = imageGenerationModel.trim();
    }
    if (typeof gptReasoning === 'string' && ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(gptReasoning) && (!cur || cur.gptReasoning !== gptReasoning)) {
      patch.gptReasoning = gptReasoning;
    }
    if (typeof promptCompression === 'string' && ['off', 'lite', 'standard', 'ultra'].includes(promptCompression) && (!cur || cur.promptCompression !== promptCompression)) {
      patch.promptCompression = promptCompression;
    }
    if (!Object.keys(patch).length) return { synced: false, unchanged: true, current: cur };
    const updated = await updateUserPersonalization(state, patch);
    return { synced: true, patch, current: updated };
  } catch (e) {
    return { synced: false, error: String(e?.message || e).slice(0, 180) };
  }
}

/** Remote Cloud MCP Servers hosted inside France Student (/mcp/servers). */
export async function fetchCloudMcpServers(state) {
  const res = await fsJson(state, 'GET', '/mcp/servers');
  return asList(res);
}

export function buildFsCloudMcpPayload({
  label,
  serverLabel: labelAlias,
  server_label: labelSnake,
  name: nameAlias,
  url,
  serverUrl: urlAlias,
  server_url: urlSnake,
  description = '',
  server_description: descSnake = '',
  headers = null,
  enabled = true,
} = {}) {
  const serverLabel = String(label || labelAlias || labelSnake || nameAlias || '').trim().slice(0, 64);
  const serverUrl = String(url || urlAlias || urlSnake || '').trim();
  if (!serverLabel || !serverUrl) throw new Error('Nom et URL du serveur MCP requis.');
  if (!/^https?:\/\//i.test(serverUrl)) throw new Error('URL MCP invalide (http:// ou https:// attendu).');
  return {
    server_label: serverLabel,
    server_url: serverUrl,
    server_description: String(description || descSnake || `Serveur MCP ${serverLabel}`).trim().slice(0, 500),
    enabled: Boolean(enabled),
    ...(headers && typeof headers === 'object' && Object.keys(headers).length ? { headers } : {}),
  };
}

export async function addCloudMcpServer(state, payload) {
  return fsJson(state, 'POST', '/mcp/servers', payload);
}

export async function updateCloudMcpServer(state, serverId, payload) {
  return fsJson(state, 'POST', `/mcp/servers/${encodeURIComponent(String(serverId || ''))}`, payload);
}

export async function deleteCloudMcpServer(state, serverId) {
  return fsJson(state, 'DELETE', `/mcp/servers/${encodeURIComponent(String(serverId || ''))}`);
}

/** France Student DeskDock virtual PC (/deskdock). Handles 403 beta-gated accounts cleanly. */
export async function fetchDeskDock(state) {
  try {
    const data = await fsJson(state, 'GET', '/deskdock');
    return { available: true, data };
  } catch (e) {
    const msg = String(e?.message || e);
    return { available: false, betaGated: /403|UNAUTHORIZED_ACCESS|deskdock/i.test(msg), error: msg.slice(0, 220) };
  }
}

export async function controlDeskDock(state, action = 'status') {
  const act = String(action || 'status').toLowerCase();
  if (act === 'status') return fetchDeskDock(state);
  try {
    if (act === 'create') return { available: true, data: await fsJson(state, 'POST', '/deskdock') };
    if (act === 'start') return { available: true, data: await fsJson(state, 'POST', '/deskdock/start') };
    if (act === 'stop') return { available: true, data: await fsJson(state, 'POST', '/deskdock/stop') };
    if (act === 'delete') return { available: true, data: await fsJson(state, 'DELETE', '/deskdock') };
    throw new Error(`Action DeskDock inconnue : ${action}`);
  } catch (e) {
    const msg = String(e?.message || e);
    return { available: false, betaGated: /403|UNAUTHORIZED_ACCESS|deskdock/i.test(msg), error: msg.slice(0, 220) };
  }
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.results)) return value.results;
  if (Array.isArray(value?.models)) return value.models;
  if (Array.isArray(value?.files)) return value.files;
  return [];
}

/**
 * The public catalog endpoints have evolved independently. Keep their raw
 * metadata available without making model routing depend on a single shape.
 */
export async function fetchModelCatalog(state) {
  const [modelsRes, v1Res] = await Promise.all([
    fsJson(state, 'GET', '/models').catch(() => null),
    fsJson(state, 'GET', '/v1/models').catch(() => null),
  ]);
  const v1Map = new Map();
  for (const m of asList(v1Res)) {
    if (m?.id) v1Map.set(m.id, m);
  }
  const primaryList = asList(modelsRes);
  if (primaryList.length) {
    const seen = new Set();
    const merged = primaryList.map((m) => {
      if (m?.id) seen.add(m.id);
      const extra = v1Map.get(m.id) || null;
      return {
        ...(extra ? {
          name: extra.name,
          family: extra.family,
          cost: extra.cost ?? null,
          modalities: extra.modalities ?? null,
          reasoning: Boolean(extra.reasoning),
        } : {}),
        ...m,
        created: m.created || extra?.created || 0,
      };
    });
    for (const [id, extra] of v1Map.entries()) {
      if (!seen.has(id) && !id.startsWith('ag/') && !id.startsWith('cb/')) {
        merged.push(extra);
      }
    }
    return { available: true, source: '/models', models: merged, raw: modelsRes };
  }
  // Fallback only if /models is empty: exclude Antigravity (ag/*) and WorkBuddy (cb/*) proxies.
  const fsOnly = asList(v1Res).filter((m) => m?.id && !m.id.startsWith('ag/') && !m.id.startsWith('cb/'));
  return {
    available: fsOnly.length > 0,
    source: fsOnly.length ? '/v1/models' : null,
    models: fsOnly,
    raw: v1Res,
  };
}

/** Real server-side stream pressure; local slots remain the safety fallback. */
export async function fetchChatStreamMetrics(state) {
  const metrics = await fsJson(state, 'GET', '/metrics/chat-streams').catch(() => null);
  return { available: metrics !== null, source: '/metrics/chat-streams', metrics };
}

/** Read-only discovery endpoints. Nothing here creates, enables, uploads or deletes remote resources. */
export async function fetchRemoteCatalog(state, resource = 'all') {
  // Endpoint assumptions are deliberately explicit. Each one is a GET-only
  // list call; an unsupported account/version is reported per resource.
  const paths = {
    skills: '/skills',
    projects: '/projects',
    mcpServers: '/mcp/servers',
    files: '/filesv2',
  };
  const requested = resource === 'all' ? Object.keys(paths) : [resource];
  const out = {};
  await Promise.all(requested.map(async (key) => {
    const path = paths[key];
    if (!path) return;
    try {
      const raw = await fsJson(state, 'GET', path);
      out[key] = { available: true, source: path, items: asList(raw), raw };
    } catch (error) {
      // An account may legitimately not expose a beta/catalog endpoint.
      out[key] = { available: false, source: path, items: [], error: String(error?.message ?? error).slice(0, 220) };
    }
  }));
  return out;
}

/** Bounds read-only catalog output so discovery itself never floods an agent context. */
export function compactCatalog(value, depth = 0) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > 600 ? `${value.slice(0, 600)}…` : value;
  if (depth >= 4) return '[tronqué]';
  if (Array.isArray(value)) return value.slice(0, 60).map((item) => compactCatalog(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value).slice(0, 40)) out[key] = compactCatalog(item, depth + 1);
    return out;
  }
  return String(value);
}

export function defaultModelsBundle() {
  const agentMap = new Map();
  const metaMap = new Map();
  const ids = [];
  for (const a of DEFAULT_AGENTS) {
    agentMap.set(a.model, a.id);
    metaMap.set(a.model, {
      id: a.model,
      name: a.name,
      provider: a.modelProvider,
      contextWindow: null,
      isDefault: false,
      apiCreatedAt: null,
    });
    ids.push(a.model);
  }
  return { ids, agentMap, metaMap, available: false, source: 'local-fallback' };
}

function normalizeTimestampMs(raw) {
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) {
    return num > 1e12 ? num : num * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export async function fetchAgentsAndModels(state) {
  const [agents, fsModels, v1] = await Promise.all([
    fsJson(state, 'GET', '/chats/agents').catch(() => null),
    fsJson(state, 'GET', '/models').catch(() => null),
    fsJson(state, 'GET', '/v1/models').catch(() => null),
  ]);
  const rawModels = asList(fsModels);
  const metadataById = new Map(rawModels.filter((model) => model?.id).map((model) => [model.id, model]));
  const v1Meta = new Map();
  for (const m of v1?.data ?? []) {
    if (!m?.id) continue;
    v1Meta.set(m.id, {
      createdAt: normalizeTimestampMs(m.created ?? m.createdAt ?? m.addedAt),
      cost: m.cost && typeof m.cost === 'object' ? m.cost : null,
      modalities: m.modalities && typeof m.modalities === 'object' ? m.modalities : null,
      reasoning: typeof m.reasoning === 'boolean' ? m.reasoning : undefined,
    });
  }
  const agentMap = new Map();
  const metaMap = new Map();
  const ids = [];

  // Only France Student chat models (/chats/agents), enriched with real API metadata from /v1/models.
  if (Array.isArray(agents) && agents.length) {
    for (const a of agents) {
      if (a?.isActive === false) continue;
      const modelId = String(a?.model || a?.name || '').trim();
      if (!modelId) continue;
      if (!metaMap.has(modelId)) {
        const listed = metadataById.get(modelId);
        const extra = v1Meta.get(modelId) || null;
        agentMap.set(modelId, a.id);
        metaMap.set(modelId, {
          id: modelId,
          name: String(a.name || modelId),
          provider: String(a.modelProvider || listed?.owned_by || detectModelProvider(modelId)),
          contextWindow: typeof a.contextWindow === 'number' ? a.contextWindow : (listed?.contextWindow ?? null),
          isDefault: Boolean(a.isDefault),
          apiCreatedAt: normalizeTimestampMs(a.createdAt ?? a.created ?? a.addedAt) ?? extra?.createdAt ?? null,
          cost: listed?.cost ?? extra?.cost ?? null,
          modalities: listed?.modalities ?? extra?.modalities ?? null,
          reasoning: extra?.reasoning,
        });
        ids.push(modelId);
      }
    }
  }

  // Merge any active France Student /models entry not listed in /chats/agents.
  for (const m of rawModels) {
    if (!m?.id || m.isActive === false || metaMap.has(m.id)) continue;
    const extra = v1Meta.get(m.id) || null;
    const output = m.modalities?.output ?? extra?.modalities?.output;
    if (Array.isArray(output) && output.length && !output.includes('text')) continue;
    if (DEFAULT_IMAGE_MODELS.some((image) => image.id === m.id)) continue;
    metaMap.set(m.id, {
      id: m.id,
      name: m.name || m.id,
      provider: m.owned_by || detectModelProvider(m.id),
      contextWindow: typeof m.contextWindow === 'number' ? m.contextWindow : null,
      isDefault: false,
      apiCreatedAt: normalizeTimestampMs(m.created ?? m.createdAt ?? m.addedAt) ?? extra?.createdAt ?? null,
      cost: m.cost ?? extra?.cost ?? null,
      modalities: m.modalities ?? extra?.modalities ?? null,
      reasoning: m.reasoning !== undefined ? Boolean(m.reasoning) : extra?.reasoning,
    });
    ids.push(m.id);
  }

  if (ids.length) {
    return {
      ids,
      agentMap,
      metaMap,
      available: true,
      source: 'francestudent',
    };
  }
  return defaultModelsBundle();
}

/**
 * Enriches the model list with ID, tier, universal powerScore/powerRank (sorted
 * strictly strongest -> weakest for current AND future unseen models), real API
 * creation date when present, local first-seen date otherwise, and a 14-day "Nouveau" badge.
 */
export function enrichModelsCatalog(ids, metaMap, state, apiModelsRaw = [], { persist = true } = {}) {
  const rawMap = new Map();
  for (const item of apiModelsRaw || []) {
    if (item?.id) rawMap.set(item.id, item);
  }
  const known = { ...(state?.knownModels || {}) };
  const telemetryAll = getModelTelemetry();
  let changed = false;
  const now = Date.now();
  const rows = [];

  for (const id of ids || []) {
    const meta = metaMap?.get(id);
    const raw = rawMap.get(id);
    const apiCreatedAt = normalizeTimestampMs(meta?.apiCreatedAt ?? raw?.createdAt ?? raw?.created ?? raw?.addedAt);
    let rec = known[id];
    if (!rec) {
      const isBaseline = BASELINE_MODEL_IDS.has(id);
      rec = {
        firstSeenAt: isBaseline ? null : now,
        baseline: isBaseline,
        ...(apiCreatedAt ? { apiCreatedAt } : {}),
      };
      known[id] = rec;
      changed = true;
    } else if (apiCreatedAt && !rec.apiCreatedAt) {
      rec = { ...rec, apiCreatedAt };
      known[id] = rec;
      changed = true;
    }
    const tier = classifyTier(id, state, meta);
    const policy = getModelPolicy(id, state);
    const addedAt = apiCreatedAt ?? rec.firstSeenAt ?? null;
    const addedSource = apiCreatedAt ? 'api' : (rec.firstSeenAt ? 'detected' : 'unknown');
    const isNew = apiCreatedAt
      ? (now - apiCreatedAt <= RECENT_MODEL_WINDOW_MS)
      : Boolean(!rec.baseline && rec.firstSeenAt && (now - rec.firstSeenAt <= RECENT_MODEL_WINDOW_MS));
    const telemetry = telemetryAll[id] ?? null;
    // Catalog sorting uses pure intrinsic model power so newer/stronger models always stay at the top.
    const powerScore = scoreModelPower(id, { meta, state, telemetry: null });
    const rawCost = raw?.cost ?? meta?.cost ?? null;
    const costObj = rawCost && typeof rawCost === 'object' ? {
      input: typeof rawCost.input === 'number' ? rawCost.input : null,
      output: typeof rawCost.output === 'number' ? rawCost.output : null,
      cacheRead: typeof rawCost.cache_read === 'number' ? rawCost.cache_read : (typeof rawCost.cacheRead === 'number' ? rawCost.cacheRead : null),
    } : null;
    const rawMod = raw?.modalities ?? meta?.modalities ?? null;
    const modalities = rawMod && typeof rawMod === 'object' ? rawMod : null;
    const reasoningFlag = raw?.reasoning !== undefined
      ? Boolean(raw.reasoning)
      : (meta?.reasoning !== undefined ? Boolean(meta.reasoning) : tier !== 'light');
    rows.push({
      id,
      name: meta?.name || raw?.name || id,
      provider: meta?.provider || raw?.owned_by || (id.startsWith('claude') ? 'anthropic' : 'openai'),
      tier,
      powerScore,
      quotaExempt: isQuotaExemptModel(id, meta),
      policy,
      blocked: policy === 'deny',
      contextWindow: meta?.contextWindow ?? null,
      cost: costObj,
      modalities,
      reasoning: reasoningFlag,
      bestCategories: modelBestCategories(id, meta),
      addedAt,
      addedSource,
      isNew,
      telemetry,
    });
  }

  if (changed && state) {
    state.knownModels = known;
    if (persist) saveState(state);
  }

  // Always sorted strictly strongest -> weakest (including newly released models), keeping isNew badge intact.
  rows.sort((a, b) => {
    if (b.powerScore !== a.powerScore) return b.powerScore - a.powerScore;
    return a.id.localeCompare(b.id);
  });
  rows.forEach((row, idx) => { row.powerRank = idx + 1; });
  return rows;
}

const INTEGRATION_DEVOPS_RE = /(?:\bmcp\b|webhook|oauth|ci\/cd|github\s+actions|docker|kubernetes|\bk8s\b|terraform|ansible|nginx|caddy|cloudflare|stripe|supabase|firebase|graphql|openapi|swagger|sdk|connecteur|int[ée]gration|int[ée]grer|d[ée]plo(?:iement|yer)|pipeline|automatisation|cron|workflow|n8n|zapier|migration\s+(?:api|cloud|serveur)|serveur\s+mcp)/i;
const DATA_MATH_RE = /(?:statistique|probabilit[ée]|alg[èe]bre|calcul(?:e|er)?\s+(?:diff[ée]rentiel|int[ée]gral|matriciel|l['’]int[ée]grale|la\s+d[ée]riv[ée]e|la\s+limite|de\s+probabilit)|\bint[ée]grale\b|\bd[ée]riv[ée]e\b|\bconvergence\b|\bmatrice\b|th[ée]or[èe]me|preuve\s+math|prouve(?:r)?\s+(?:la|le|que|l['’])|d[ée]montre(?:r)?|mod[èe]le\s+math|[ée]quation|optimisation\s+lin[ée]aire|analyse\s+(?:de\s+donn[ée]es|financi[èe]re|statistique|csv|excel)|pandas|numpy|machine\s+learning|r[ée]gression|benchmark\s+chiffr[ée]|cryptograph|chiffrement|audit\s+de\s+s[ée]curit[ée]|vuln[ée]rabilit[ée])/i;
const CREATIVE_3D_RE = /(?:\bblender\b|\bbpy\b|\bsculta\b|\bclipen\b|\bjolteon\b|\bagentcad\b|\bopenkatana\b|\bwasd[- ]engine\b|\bgodot\b|\ben\s+3d\b|mod[èe]le\s+3d|sc[èe]ne\s+3d|rendu\s+(?:3d|cycles|eevee|openpbr)|b-?rep|\bstep\b|\bstl\b|ffmpeg|montage\s+vid[ée]o|hyperframes|animation\s+(?:3d|vid[ée]o)|shader|three\.?js|webgl|synth[èe]se\s+vocale|audio\s+wav|podcast|sc[ée]nario\s+cr[ée]atif)/i;
const CODE_REWRITE_RE = /(?:r[ée][ée]cri[st]|refactoris|refonte|architecture|multi[- ]?fichiers?|revue\s+de\s+code|code\s+review|audit\s+(?:code|d[ée]p[ôo]t)|migration\s+(?:compl[èe]te|majeure|de\s+code)|conception\s+(?:syst[èe]me|logicielle))/i;

/**
 * Benchmark-backed 12-category routing matrix (late-2026 France Student catalog).
 * Every category defines a complete ordered quota-model ladder (best -> worst) while
 * keeping Mistral strictly separated in its own 0%-quota lane.
 */
export const CATEGORY_ROUTING_MATRIX = Object.freeze({
  code_arch: {
    id: 'code_arch',
    label: 'Code & Architecture',
    shortLabel: 'Code / Archi',
    icon: 'code',
    description: 'Réécriture, refactoring multi-fichiers, conception logicielle, revues de code critiques',
    benchmarkNote: 'Claude Opus 5.5 leader SWE / FrontierCode (1M ctx) ; Sonnet 5.5 meilleur rapport coût/qualité',
    defaultAutoEffort: 'max',
    mistralEligibleInStandard: false,
    ladder: [
      'claude-opus-5-5', 'claude-fable-5-2', 'claude-mythos-5-2', 'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus', 'gpt-6-astra',
      'claude-sonnet-5-5', 'gpt-6.2-sol', 'claude-sonnet', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol',
      'gpt-6.1-terra', 'gpt-5.6-terra', 'gpt-5.4', 'claude-haiku-5-5', 'gpt-6-luna', 'gpt-5.6-luna', 'claude-haiku', 'gpt-5.4-mini', 'gpt-5.4-nano',
    ],
  },
  code_backend: {
    id: 'code_backend',
    label: 'Backend, Debug & Algos',
    shortLabel: 'Backend / Debug',
    icon: 'terminal',
    description: 'Correction de bugs, SQL, endpoints serveur, scripts CLI, tests unitaires, algorithmes',
    benchmarkNote: 'GPT-6.3 Astra leader logique & debug système ; GPT-6.2 Sol top SWE équilibré ($2/$10)',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: false,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus-5-5', 'gpt-6-astra', 'claude-fable-5-2', 'claude-opus',
      'gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-sol', 'gpt-6-sol', 'claude-sonnet', 'gpt-6.1-terra', 'gpt-5.6-sol',
      'gpt-5.6-terra', 'gpt-5.4', 'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'gpt-5.4-mini', 'claude-haiku', 'gpt-5.4-nano',
    ],
  },
  code_frontend: {
    id: 'code_frontend',
    label: 'Frontend, UI/UX & Canvas',
    shortLabel: 'UI / Frontend',
    icon: 'layout',
    description: 'Interfaces web, CSS/Tailwind, React/Svelte/Vue, animations, Canvas HTML/SVG/Mermaid',
    benchmarkNote: 'Claude Opus & Sonnet 5.5 référence esthétique UI/UX ; GPT-6.2 Sol & Terra solides en repli',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: false,
    ladder: [
      'claude-opus-5-5', 'claude-fable-5-2', 'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus', 'gpt-6-astra',
      'claude-sonnet-5-5', 'claude-sonnet', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra',
      'claude-haiku-5-5', 'gpt-6-luna', 'claude-haiku', 'gpt-5.6-luna', 'gpt-5.4-mini',
    ],
  },
  web_research: {
    id: 'web_research',
    label: 'Recherche Web & Veille',
    shortLabel: 'Recherche Web',
    icon: 'globe',
    description: 'Recherche internet approfondie, comparatifs, actualités, sources croisées & synthèses',
    benchmarkNote: 'GPT-6.3 Astra & Sol meilleurs en recherche web active & structuration ; Opus 5.5 top synthèse 1M',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: true,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus-5-5', 'gpt-6-astra', 'claude-fable-5-2',
      'gpt-6.2-sol', 'gpt-6.1-sol', 'claude-sonnet-5-5', 'gpt-6-sol', 'gpt-6.1-terra', 'claude-sonnet', 'gpt-5.6-sol', 'gpt-5.6-terra',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'claude-haiku', 'gpt-5.4-mini',
    ],
  },
  text_writing: {
    id: 'text_writing',
    label: 'Texte, Docs & Rédaction',
    shortLabel: 'Texte / Docs',
    icon: 'file-text',
    description: 'Rédaction pro/créative, documentation, README, synthèse, reformulation, traduction',
    benchmarkNote: 'Claude Fable 5.2 leader plume naturelle, synthèse & nuance ; Sonnet 5.5 équilibré ; Mistral (coût à vérifier) / Haiku en éco',
    defaultAutoEffort: 'standard',
    mistralEligibleInStandard: true,
    ladder: [
      'claude-fable-5-2', 'claude-mythos-5-2', 'claude-opus-5-5', 'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus', 'gpt-6-astra',
      'claude-sonnet-5-5', 'claude-sonnet', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'gpt-5.6-sol',
      'claude-haiku-5-5', 'gpt-6-luna', 'claude-haiku', 'gpt-5.6-luna', 'gpt-5.4-mini',
    ],
  },
  integration_devops: {
    id: 'integration_devops',
    label: 'Intégration, API & DevOps',
    shortLabel: 'Intégration / API',
    icon: 'plug',
    description: 'Connecteurs MCP, API REST/GraphQL, webhooks, OAuth, Docker, CI/CD, automatisation',
    benchmarkNote: 'GPT-6.3 Astra & Sol leaders orchestration d’outils, schémas stricts & pipelines automatisés',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: false,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus-5-5', 'gpt-6-astra', 'claude-fable-5-2',
      'gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'claude-sonnet', 'gpt-5.6-sol', 'gpt-5.6-terra',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'claude-haiku', 'gpt-5.4-mini',
    ],
  },
  vision_computer: {
    id: 'vision_computer',
    label: 'Vision, OCR & Bureau',
    shortLabel: 'Vision / Bureau',
    icon: 'eye',
    description: 'Captures d’écran, Computer Use Windows, lecture de documents/PDF, analyse visuelle UI',
    benchmarkNote: 'GPT-6.3 Astra leader OSWorld ; GPT-6.1 Terra spécialiste vision 3× plus rapide et 2× moins cher',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: false,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra', 'claude-opus-5-5', 'claude-fable-5-2',
      'gpt-6.1-terra', 'gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-terra', 'gpt-5.6-sol',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'claude-haiku',
    ],
  },
  data_math: {
    id: 'data_math',
    label: 'Données, Maths & Sécurité',
    shortLabel: 'Maths / Sécu',
    icon: 'cpu',
    description: 'Preuves mathématiques, algorithmes complexes, statistiques, cryptographie, audits sécurité',
    benchmarkNote: 'GPT-6.3 Astra & Claude Opus 5.5 au sommet sur FrontierMath, GPQA Diamond et audits',
    defaultAutoEffort: 'max',
    mistralEligibleInStandard: false,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus-5-5', 'gpt-6-astra', 'claude-fable-5-2', 'claude-mythos-5-2',
      'gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'gpt-5.6-sol',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'claude-haiku',
    ],
  },
  image_generation: {
    id: 'image_generation',
    label: 'Génération d’Images IA',
    shortLabel: 'Images IA',
    icon: 'image',
    description: 'Illustrations, logos, affiches, typographie, SVG, GIF animés, édition multi-tours (API FS)',
    benchmarkNote: 'Max → gpt-image-2.6-sunburst (4K/SVG/GIF) · Approfondi → 2.6-flare · Standard → 2.5-flare',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: false,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra', 'claude-opus-5-5',
      'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-sol', 'claude-sonnet-5-5',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna',
    ],
    imageModels: {
      max: 'gpt-image-2.6-sunburst',
      deep: 'gpt-image-2.6-flare',
      standard: 'gpt-image-2.5-flare',
      auto: 'gpt-image-2.6-flare / 2.6-sunburst',
    },
  },
  code_search: {
    id: 'code_search',
    label: 'Exploration & Triage rapide',
    shortLabel: 'Exploration',
    icon: 'search',
    description: 'Inspection de dépôt, recherche de fichiers/symboles, git status/diff, questions ciblées',
    benchmarkNote: 'Ultra-rapide : GPT-6 Luna / Claude Haiku 5.5 ou Mistral (coût à vérifier) en Standard ; Terra/Sol en Approfondi',
    defaultAutoEffort: 'standard',
    mistralEligibleInStandard: true,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus-5-5', 'gpt-6-astra',
      'gpt-6.1-terra', 'gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-sol', 'gpt-6-sol',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'claude-haiku',
    ],
  },
  creative_3d: {
    id: 'creative_3d',
    label: '3D Blender, Vidéo & Médias',
    shortLabel: '3D / Médias',
    icon: 'box',
    description: '3D (Blender, Sculta, Jolteon, AgentCAD), 2D (Clipen), vidéo (FFmpeg, HyperFrames, OpenKatana), jeux (WASD/Godot)',
    benchmarkNote: 'Claude Opus/Sonnet 5.5 + GPT-6.3 Astra/Sol excellent en code créatif, 3D bpy et animation',
    defaultAutoEffort: 'deep',
    mistralEligibleInStandard: false,
    ladder: [
      'claude-opus-5-5', 'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-fable-5-2', 'gpt-6-astra',
      'claude-sonnet-5-5', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-sol',
      'claude-haiku-5-5', 'gpt-6-luna', 'gpt-5.6-luna',
    ],
  },
  general: {
    id: 'general',
    label: 'Polyvalent / Général',
    shortLabel: 'Général',
    icon: 'compass',
    description: 'Tâches mixtes, questions variées, assistance polyvalente et planification quotidienne',
    benchmarkNote: 'GPT-6.3 Astra / Opus 5.5 en Max · GPT-6.2 Sol / Sonnet 5.5 en Approfondi · Luna/Mistral en Standard',
    defaultAutoEffort: 'standard',
    mistralEligibleInStandard: true,
    ladder: [
      'gpt-6.3-astra', 'gpt-6.2-astra', 'claude-opus-5-5', 'gpt-6-astra', 'claude-fable-5-2',
      'gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-sol', 'gpt-5.6-sol',
      'gpt-6-luna', 'claude-haiku-5-5', 'gpt-5.6-luna', 'claude-haiku',
    ],
  },
});

export const TASK_CATEGORIES = Object.freeze(Object.keys(CATEGORY_ROUTING_MATRIX));

/** Returns concise specialty tags for a model ID based on the benchmark matrix (current & future families). */
export function modelBestCategories(id, meta = null) {
  const low = String(id || '').toLowerCase();
  if (isQuotaExemptModel(id, meta)) {
    if (/codestral|devstral/i.test(low)) return ['Code 0 %', 'Autocomplétion', 'Secours 0 %'];
    if (/pixtral/i.test(low)) return ['Vision 0 %', 'Documents', 'Secours 0 %'];
    if (/magistral/i.test(low)) return ['Maths & Logique 0 %', 'Raisonnement', 'Secours 0 %'];
    return ['Quotidien & Résumé', 'Veille simple', 'Hors-quota 0 %'];
  }
  if (low.includes('fable') || low.includes('mythos')) return ['Rédaction & Synthèse', 'Plume naturelle', 'Architecture'];
  if (low.includes('opus')) return ['Code / Archi', 'UI / Frontend', '3D & Créatif'];
  if (low.includes('6.2-astra') || (low.includes('astra') && !low.includes('5')) || /\bo[345]\b/i.test(low)) return ['Backend / Maths', 'Recherche Web', 'API & Vision'];
  if (low.includes('sonnet')) return ['Code & UI', 'Rédaction pro', 'Équilibré'];
  if (low.includes('6.2-sol')) return ['Backend / SQL', 'API & Web', 'Maths équilibré'];
  if (low.includes('terra')) return ['Vision / Bureau', 'Exploration 3×', 'Éco rapide'];
  if (/gemini/i.test(low)) return /flash/i.test(low) ? ['Grand contexte', 'Vision rapide', 'Veille'] : ['Multimodal & PDF', 'Grand contexte', 'Maths & Web'];
  if (/deepseek-r|qwq|reasoner/i.test(low)) return ['Maths & Preuves', 'Algos complexes', 'Debug'];
  if (/coder|codex/i.test(low)) return ['Code pur', 'Backend / Tests', 'Refactoring'];
  if (/grok/i.test(low)) return ['Veille temps réel', 'Recherche Web', 'Synthèse'];
  if (low.includes('sol')) return ['Code & API', 'Équilibré'];
  if (low.includes('haiku')) return ['Code & UI rapide', 'Texte · Éco'];
  if (low.includes('luna')) return ['API & Triage', 'Ultra-éco'];
  return ['Polyvalent'];
}

/**
 * Future-proof specialty affinity bonus for any current or unseen future model (Claude 6, GPT-7,
 * Gemini 3/4, DeepSeek R2/V4, Grok 4, Qwen 3, Codestral/Devstral/Magistral/Pixtral, o5, etc.).
 */
export function scoreCategoryAffinity(modelId, categoryId, meta = null) {
  const s = String(modelId || '').toLowerCase();
  const prov = detectModelProvider(modelId, meta);
  const cat = String(categoryId || 'general');

  // Mistral specialized families (used within the separate 0%-quota lane)
  if (prov === 'mistral') {
    if (/codestral|devstral/.test(s)) {
      return ['code_arch', 'code_backend', 'code_frontend', 'integration_devops', 'code_search'].includes(cat) ? 340 : 110;
    }
    if (/pixtral/.test(s)) return cat === 'vision_computer' ? 350 : 120;
    if (/magistral/.test(s)) return ['data_math', 'code_backend'].includes(cat) ? 340 : 130;
    if (/large/.test(s)) return ['text_writing', 'web_research', 'general'].includes(cat) ? 260 : 180;
    return ['text_writing', 'code_search', 'web_research', 'general'].includes(cat) ? 210 : 140;
  }

  // Anthropic: Fable/Mythos = editorial/writing #1; Opus/Sonnet/Haiku = SWE, Architecture, UI/UX, 3D
  if (prov === 'anthropic') {
    if (/fable|mythos/.test(s)) {
      if (cat === 'text_writing') return 420;
      if (cat === 'code_arch' || cat === 'creative_3d') return 250;
      if (cat === 'code_frontend') return 230;
      return 140;
    }
    if (['code_arch', 'code_frontend', 'creative_3d'].includes(cat)) return 275;
    if (cat === 'text_writing') return 240;
    return 125;
  }

  // OpenAI: Astra/o-series = Math/Backend/API/Web/Vision #1; Sol = balanced API/SQL/Web; Terra = Vision/Exploration
  if (prov === 'openai') {
    if (/terra/.test(s)) {
      if (['vision_computer', 'code_search'].includes(cat)) return 310;
      if (['code_frontend', 'web_research'].includes(cat)) return 210;
      return 165;
    }
    if (/astra|\bo[345]\b|codex/.test(s)) {
      if (['code_backend', 'data_math', 'integration_devops'].includes(cat)) return 295;
      if (['web_research', 'vision_computer', 'image_generation', 'general'].includes(cat)) return 270;
      return 150;
    }
    if (['code_backend', 'integration_devops', 'web_research', 'data_math', 'general', 'code_search'].includes(cat)) return 245;
    if (cat === 'vision_computer') return 215;
    return 145;
  }

  // Google Gemini (present or future Gemini 3.x / 4.x): native multimodal, massive context, web & math
  if (prov === 'google') {
    if (['vision_computer', 'web_research', 'code_search'].includes(cat)) return 290;
    if (['data_math', 'text_writing', 'general'].includes(cat)) return 250;
    if (['code_frontend', 'code_arch', 'code_backend'].includes(cat)) return 220;
    return 180;
  }

  // Other frontier families (DeepSeek R1/R2/V4, Qwen Coder/QwQ, Grok 3/4, Kimi K3, Llama 4/5)
  if (/deepseek-r|qwq|reasoner|thinking/.test(s)) {
    if (['data_math', 'code_backend'].includes(cat)) return 285;
    if (cat === 'code_arch') return 235;
    return 150;
  }
  if (/coder/.test(s)) {
    return ['code_backend', 'code_arch', 'code_frontend', 'integration_devops'].includes(cat) ? 265 : 130;
  }
  if (/grok/.test(s)) {
    return ['web_research', 'general', 'data_math'].includes(cat) ? 255 : 165;
  }
  return 160;
}

function exactLadderIndex(modelId, ladder = []) {
  const low = String(modelId || '').toLowerCase();
  return ladder.findIndex((p) => low === String(p).toLowerCase());
}

function matchLadderPosition(modelId, ladder = []) {
  const exact = exactLadderIndex(modelId, ladder);
  if (exact >= 0) return exact;
  const low = String(modelId || '').toLowerCase();
  const sub = ladder.findIndex((p) => low.includes(String(p).toLowerCase()));
  return sub >= 0 ? sub + 0.5 : 999;
}

/**
 * Builds the COMPLETE ordered availability fallback chain for a given category and reasoning effort.
 * - Keeps Mistral strictly separated in `mistralChain` (never mixed into paid tiers).
 * - Orders paid/quota models according to the category's benchmark ladder + starting effort:
 *   - 'max'      : Heavy (best->worst) -> Medium (best->worst) -> Light (best->worst)
 *   - 'deep'     : Medium (best Approfondi->worst) -> Light (best->worst) [-> Heavy only if none else]
 *   - 'standard' : Light (best Standard->worst) -> Medium (economical first) [-> Heavy only if none else]
 *   - 'auto'     : uses resolvedEffort (defaults to category.defaultAutoEffort)
 */
export function buildCategoryFallbackChain(categoryId, availableModels = [], state = null, {
  effort = 'max',
  metaMap = null,
  includeAsk = true,
  approvedModel = null,
  preferReadyFirst = true,
  includeMistralAtEnd = false,
  degradedProviders = [],
} = {}) {
  const cat = CATEGORY_ROUTING_MATRIX[categoryId] || CATEGORY_ROUTING_MATRIX.general;
  const effNorm = normalizeReasoningEffort(effort, cat.defaultAutoEffort || 'deep');
  const eff = effNorm === 'auto' ? (cat.defaultAutoEffort || 'deep') : effNorm;

  const unique = [...new Set((availableModels || []).map((m) => String(m || '').trim()).filter(Boolean))].filter((id) => {
    const p = getModelPolicy(id, state);
    return p === 'allow' || (p === 'ask' && (includeAsk || approvedModel === id));
  });

  const mistralRaw = unique.filter((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null));
  const quotaRaw = unique.filter((id) => !isQuotaExemptModel(id, metaMap?.get?.(id) || null));

  const mistralPriority = ['mistral-large-4', 'mistral-large', 'mistral-medium', 'codestral', 'mistral-small', 'ministral-14b', 'ministral-8b', 'ministral-3b'];
  const mistralChain = [...mistralRaw].sort((a, b) => {
    const sa = scoreModelPower(a, { meta: metaMap?.get?.(a) || null, state }) + scoreCategoryAffinity(a, cat.id, metaMap?.get?.(a) || null);
    const sb = scoreModelPower(b, { meta: metaMap?.get?.(b) || null, state }) + scoreCategoryAffinity(b, cat.id, metaMap?.get?.(b) || null);
    if (sb !== sa) return sb - sa;
    const pa = matchLadderPosition(a, mistralPriority);
    const pb = matchLadderPosition(b, mistralPriority);
    return pa - pb;
  });

  const effectiveCatScore = (id) => (
    scoreModelPower(id, { meta: metaMap?.get?.(id) || null, state })
    + scoreCategoryAffinity(id, cat.id, metaMap?.get?.(id) || null)
  );

  const sortByCategory = (list) => [...list].sort((a, b) => {
    const ea = exactLadderIndex(a, cat.ladder);
    const eb = exactLadderIndex(b, cat.ladder);
    // Exact known baseline pairs preserve their verified benchmark ladder; unseen/future models compete by power + specialty affinity.
    if (ea >= 0 && eb >= 0) return ea - eb;
    const sa = effectiveCatScore(a);
    const sb = effectiveCatScore(b);
    if (sb !== sa) return sb - sa;
    const pa = matchLadderPosition(a, cat.ladder);
    const pb = matchLadderPosition(b, cat.ladder);
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });

  const heavy = sortByCategory(quotaRaw.filter((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'heavy'));
  const medium = sortByCategory(quotaRaw.filter((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'medium'));
  const light = sortByCategory(quotaRaw.filter((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'light'));

  let chain;
  if (eff === 'max') {
    chain = [...heavy, ...medium, ...light];
  } else if (eff === 'deep') {
    // Starts from the best Approfondi (Medium) model down to the lightest; never burns Heavy unless zero Medium/Light exist.
    chain = (medium.length || light.length) ? [...medium, ...light] : [...heavy];
  } else {
    // 'standard': Starts from best Standard (Light) down, then economical Medium (Terra -> Sol -> Sonnet) as fallback.
    const mediumEco = [...medium].sort((a, b) => {
      const aTerra = /terra/i.test(a) ? 0 : 1;
      const bTerra = /terra/i.test(b) ? 0 : 1;
      if (aTerra !== bTerra) return aTerra - bTerra;
      return matchLadderPosition(a, cat.ladder) - matchLadderPosition(b, cat.ladder);
    });
    chain = (light.length || mediumEco.length) ? [...light, ...mediumEco] : [...heavy];
  }

  if (preferReadyFirst) {
    const ready = chain.filter((id) => !isModelOnCooldown(id));
    const cooled = chain.filter((id) => isModelOnCooldown(id));
    chain = [...ready, ...cooled];
  }

  const degradedSet = new Set(Array.isArray(degradedProviders) ? degradedProviders.map((p) => String(p || '').toLowerCase()) : []);
  if (degradedSet.size > 0 && chain.length > 1) {
    const healthy = chain.filter((id) => !degradedSet.has(detectModelProvider(id, metaMap?.get?.(id) || null)));
    const degraded = chain.filter((id) => degradedSet.has(detectModelProvider(id, metaMap?.get?.(id) || null)));
    if (healthy.length) chain = [...healthy, ...degraded];
  }

  const fullChain = includeMistralAtEnd ? [...chain, ...mistralChain] : chain;
  return {
    category: cat.id,
    effort: eff,
    chain: fullChain,
    quotaChain: chain,
    mistralChain,
    tiers: { heavy, medium, light },
  };
}

/**
 * Returns the complete active Auto fleet across ALL allowed models (0% -> Light -> Balanced -> Specialist -> Flagship)
 * so users clearly see every model Auto can orchestrate, never just 2 hardcoded models.
 */
export function getAutoFleetOverview(availableModels = [], state = null, metaMap = null, { degradedProviders = [] } = {}) {
  const degradedSet = new Set((degradedProviders || []).map((p) => String(p || '').toLowerCase()));
  const telemetryAll = getModelTelemetry();
  const pool = [...new Set((availableModels || []).map((m) => String(m || '').trim()).filter(Boolean))]
    .filter((id) => getModelPolicy(id, state) === 'allow');

  const roleFor = (id, tier, exempt) => {
    const low = id.toLowerCase();
    if (exempt) {
      if (/codestral|devstral/.test(low)) return 'Code 0 %';
      if (/pixtral/.test(low)) return 'Vision 0 %';
      return '0 % · Simple';
    }
    if (low.includes('fable') || low.includes('mythos')) return 'Plume · Texte';
    if (low.includes('opus')) return 'Archi · 3D';
    if (low.includes('astra') || /\bo[345]\b/.test(low)) return 'Maths · Algos';
    if (low.includes('sonnet')) return 'UI · Code';
    if (low.includes('sol')) return 'Backend · Web';
    if (low.includes('terra')) return 'Vision · Explo';
    if (low.includes('haiku')) return 'Léger · UI';
    if (low.includes('luna')) return 'Léger · API';
    if (/gemini/i.test(low)) return /flash/i.test(low) ? 'Rapide · Contexte' : 'Multimodal';
    if (/deepseek|qwq/i.test(low)) return 'Logique · Maths';
    if (/grok/i.test(low)) return 'Web · Actu';
    return tier === 'heavy' ? 'Fort' : (tier === 'light' ? 'Léger' : 'Équilibré');
  };

  const tierOrder = { exempt: 0, light: 1, medium: 2, heavy: 3 };
  return pool.map((id) => {
    const meta = metaMap?.get?.(id) || null;
    const exempt = isQuotaExemptModel(id, meta);
    const tier = exempt ? 'exempt' : classifyTier(id, state, meta);
    const provider = detectModelProvider(id, meta);
    const cooldown = getModelCooldown(id);
    const health = cooldown?.active ? 'cooldown' : (degradedSet.has(provider) ? 'degraded' : 'ok');
    const t = telemetryAll[id] || null;
    return {
      id,
      name: meta?.name || id,
      provider,
      tier,
      quotaExempt: exempt,
      role: roleFor(id, tier, exempt),
      powerScore: scoreModelPower(id, { meta, state }),
      health,
      ttftMs: t?.avgTtftMs ?? null,
    };
  }).sort((a, b) => {
    if (tierOrder[a.tier] !== tierOrder[b.tier]) return tierOrder[a.tier] - tierOrder[b.tier];
    return (b.powerScore - a.powerScore) || a.id.localeCompare(b.id);
  });
}

/** Computes the next stronger model to escalate a completed response in 1 click. */
export function getEscalationModel(currentModel, categoryId = 'general', availableModels = [], state = null, metaMap = null) {
  const cur = String(currentModel || '').trim();
  const pool = (availableModels || []).filter((id) => getModelPolicy(id, state) === 'allow' && !isModelOnCooldown(id));
  if (!pool.length) return null;
  const curExempt = isQuotaExemptModel(cur, metaMap?.get?.(cur) || null);
  const curTier = curExempt ? 'exempt' : classifyTier(cur, state, metaMap?.get?.(cur) || null);
  const curProv = detectModelProvider(cur, metaMap?.get?.(cur) || null);

  const pickEffort = curTier === 'exempt' ? 'standard' : (curTier === 'light' ? 'deep' : 'max');
  const chainInfo = buildCategoryFallbackChain(categoryId, pool, state, {
    effort: pickEffort,
    metaMap,
    includeAsk: false,
    preferReadyFirst: true,
  });
  const candidates = chainInfo.quotaChain.filter((id) => id !== cur);
  if (!candidates.length) return null;

  if (curTier === 'exempt') {
    return candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'light')
      || candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'medium')
      || candidates[0];
  }
  if (curTier === 'light') {
    return candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'medium')
      || candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'heavy')
      || candidates[0];
  }
  if (curTier === 'medium') {
    return candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'heavy')
      || candidates[0];
  }
  return candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'heavy' && detectModelProvider(id, metaMap?.get?.(id) || null) !== curProv)
    || candidates.find((id) => classifyTier(id, state, metaMap?.get?.(id) || null) === 'heavy')
    || null;
}

/** Picks 2 complementary specialists from different providers for 1-click Duel comparison. */
export function pickDuelPair(rawPrompt, availableModels = [], state = null, {
  metaMap = null,
  quotaRemainingPct = null,
  cutoffPercent = null,
} = {}) {
  const primary = pickModel(rawPrompt, availableModels, state, undefined, {
    metaMap,
    quotaRemainingPct,
    cutoffPercent,
  });
  const pool = (availableModels || []).filter((id) => getModelPolicy(id, state) === 'allow' && !isModelOnCooldown(id));
  const pProv = detectModelProvider(primary.model, metaMap?.get?.(primary.model) || null);
  const pTier = primary.quotaBypass ? 'exempt' : primary.tier;
  const effort = pTier === 'heavy' ? 'max' : (pTier === 'light' ? 'standard' : 'deep');
  const chain = buildCategoryFallbackChain(primary.category, pool, state, {
    effort,
    metaMap,
    includeAsk: false,
    preferReadyFirst: true,
  });
  const list = primary.quotaBypass ? [...chain.mistralChain, ...chain.quotaChain] : chain.quotaChain;
  const challenger = list.find((id) => id !== primary.model && detectModelProvider(id, metaMap?.get?.(id) || null) !== pProv && classifyTier(id, state, metaMap?.get?.(id) || null) === pTier)
    || list.find((id) => id !== primary.model && detectModelProvider(id, metaMap?.get?.(id) || null) !== pProv)
    || list.find((id) => id !== primary.model)
    || null;
  return {
    primary: primary.model,
    challenger,
    category: primary.category,
    categoryLabel: primary.categoryLabel,
    complexity: primary.complexity,
  };
}

/**
 * Multi-Agent v3.0.0: auto-assigns complementary specialist models across team roles
 * (avoiding putting every worker on the same model when no explicit model was forced).
 */
export function assignTeamModels(members = [], availableModels = [], state = null, {
  metaMap = null,
  quotaRemainingPct = null,
  cutoffPercent = null,
  degradedProviders = [],
} = {}) {
  const pool = [...new Set((availableModels || []).map((m) => String(m || '').trim()).filter(Boolean))]
    .filter((id) => getModelPolicy(id, state) === 'allow' && !isModelOnCooldown(id));
  const used = new Set();
  const usedProviders = new Map();

  return (Array.isArray(members) ? members : []).map((member) => {
    if (member?.model && String(member.model).trim()) {
      const explicit = String(member.model).trim();
      used.add(explicit);
      return { ...member, assignedModel: explicit, autoAssigned: false };
    }
    const role = String(member?.role || '');
    const task = String(member?.task || '');
    const combined = `${role} : ${task}`;
    const lowRole = role.toLowerCase();

    // Free Mistral 0% lane for lightweight QA/critique/review roles when user has budget-saving roles
    const wantsZero = /\b(0\s*%|gratuit|mistral|relecture|critique\s+rapide|v[ée]rificateur\s+rapide)\b/i.test(lowRole);
    if (wantsZero) {
      const ex = pool.find((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null) && !used.has(id))
        || pool.find((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null));
      if (ex) {
        used.add(ex);
        return { ...member, assignedModel: ex, autoAssigned: true, assignedReason: 'Relecture/critique 0 %' };
      }
    }

    const picked = pickModel(combined, pool.length ? pool : availableModels, state, undefined, {
      metaMap,
      quotaRemainingPct,
      cutoffPercent,
      degradedProviders,
      executionMode: 'plan',
    });
    let chosen = picked.model;
    // Encourage multi-model & multi-provider diversity across sibling roles in the same team
    if (used.has(chosen)) {
      const chain = (picked.quotaBypass ? picked.mistralFallbackChain : picked.fallbackChain) || [];
      const altSameTierDiffProv = chain.find((id) => !used.has(id) && getModelPolicy(id, state) === 'allow' && !usedProviders.has(detectModelProvider(id, metaMap?.get?.(id) || null)));
      const altFresh = chain.find((id) => !used.has(id) && getModelPolicy(id, state) === 'allow');
      if (altSameTierDiffProv) chosen = altSameTierDiffProv;
      else if (altFresh) chosen = altFresh;
    }
    used.add(chosen);
    const prov = detectModelProvider(chosen, metaMap?.get?.(chosen) || null);
    usedProviders.set(prov, (usedProviders.get(prov) || 0) + 1);
    return {
      ...member,
      assignedModel: chosen,
      autoAssigned: true,
      assignedReason: picked.plainReason || picked.categoryLabel || 'Spécialiste Auto',
    };
  });
}

/**
 * Produces a compact, token-efficient synthesis of a multi-agent team run
 * so Antigravity gets every worker's verified findings in a single compact payload.
 */
export function buildTeamSynthesis(team, jobsById = new Map()) {
  const members = Array.isArray(team?.members) ? team.members : [];
  let doneCount = 0;
  let errorCount = 0;
  let runningCount = 0;
  let totalActions = 0;
  const modelsUsed = new Set();

  const digests = members.map((m) => {
    const job = jobsById?.get?.(m.jobId) || null;
    const status = job?.status || m.status || 'queued';
    if (status === 'done') doneCount++;
    else if (status === 'error' || status === 'cancelled') errorCount++;
    else runningCount++;
    const model = job?.model || m.model || null;
    if (model) modelsUsed.add(model);
    const actionsCount = Array.isArray(job?.activityLog) ? job.activityLog.length : 0;
    totalActions += actionsCount;
    const rawResp = String(job?.response || job?.summary || m.summary || '').trim();
    const snippet = rawResp.length > 1800 ? `${rawResp.slice(0, 1800)}…` : rawResp;
    return {
      jobId: m.jobId,
      role: m.role,
      status,
      model,
      elapsedSec: job?.startedAt ? Math.max(0, Math.round(((job.endedAt || Date.now()) - job.startedAt) / 1000)) : null,
      actionsCount,
      ...(snippet ? { summary: snippet } : {}),
      ...(job?.error || m.error ? { error: job?.error || m.error } : {}),
    };
  });

  return {
    teamId: team?.id || null,
    title: team?.title || 'Équipe France Student',
    complete: runningCount === 0 && members.length > 0,
    counts: { total: members.length, done: doneCount, error: errorCount, running: runningCount },
    modelsUsed: [...modelsUsed],
    totalActions,
    members: digests,
  };
}

/**
 * Generates the complete live routing summary table for ALL 12 categories × 4 reasoning efforts,
 * plus image generation models and the separate Mistral 0%-quota lane.
 */
export function getRoutingSummaryMatrix(availableModels = null, state = null, {
  metaMap = null,
  imageModels = null,
} = {}) {
  const pool = Array.isArray(availableModels) && availableModels.length
    ? availableModels
    : DEFAULT_AGENTS.map((a) => a.model);
  const imgCatalog = Array.isArray(imageModels) && imageModels.length ? imageModels : DEFAULT_IMAGE_MODELS;
  const rows = TASK_CATEGORIES.map((catId) => {
    const cat = CATEGORY_ROUTING_MATRIX[catId];
    const maxChain = buildCategoryFallbackChain(catId, pool, state, { effort: 'max', metaMap, includeAsk: true, preferReadyFirst: false });
    const deepChain = buildCategoryFallbackChain(catId, pool, state, { effort: 'deep', metaMap, includeAsk: true, preferReadyFirst: false });
    const stdChain = buildCategoryFallbackChain(catId, pool, state, { effort: 'standard', metaMap, includeAsk: true, preferReadyFirst: false });
    const autoEff = cat.defaultAutoEffort || 'deep';
    const autoChain = autoEff === 'max' ? maxChain : (autoEff === 'standard' ? stdChain : deepChain);
    const mistralLead = maxChain.mistralChain[0] || null;
    const isImg = catId === 'image_generation';
    return {
      id: cat.id,
      label: cat.label,
      shortLabel: cat.shortLabel,
      icon: cat.icon,
      description: cat.description,
      benchmarkNote: cat.benchmarkNote,
      defaultAutoEffort: autoEff,
      mistralEligibleInStandard: Boolean(cat.mistralEligibleInStandard),
      mistralModel: mistralLead,
      primary: {
        max: maxChain.quotaChain[0] || mistralLead || null,
        deep: deepChain.quotaChain[0] || mistralLead || null,
        standard: (cat.mistralEligibleInStandard && state?.mistralFirstForSimple !== false && mistralLead)
          ? mistralLead
          : (stdChain.quotaChain[0] || mistralLead || null),
        auto: (autoEff === 'standard' && cat.mistralEligibleInStandard && state?.mistralFirstForSimple !== false && mistralLead)
          ? mistralLead
          : (autoChain.quotaChain[0] || mistralLead || null),
      },
      chains: {
        max: maxChain.quotaChain,
        deep: deepChain.quotaChain,
        standard: stdChain.quotaChain,
        auto: autoChain.quotaChain,
      },
      ...(isImg ? (() => {
        const imgMax = pickImageGenerationModel('affiche 4k logo', imgCatalog, { reasoningEffort: 'max' });
        const imgDeep = pickImageGenerationModel('illustration moderne', imgCatalog, { reasoningEffort: 'deep' });
        const imgStd = pickImageGenerationModel('esquisse rapide', imgCatalog, { reasoningEffort: 'standard' });
        const imgAutoDef = pickImageGenerationModel('illustration', imgCatalog, { reasoningEffort: 'auto' });
        const imgAutoHi = pickImageGenerationModel('logo 4k svg', imgCatalog, { reasoningEffort: 'auto' });
        return {
          imageModels: {
            max: imgMax.model,
            deep: imgDeep.model,
            standard: imgStd.model,
            auto: `${imgAutoDef.model} / ${imgAutoHi.model}`,
          },
          imageChains: {
            max: imgMax.fallbackChain,
            deep: imgDeep.fallbackChain,
            standard: imgStd.fallbackChain,
            auto: imgAutoDef.fallbackChain,
          },
        };
      })() : {}),
    };
  });
  const mistralPool = buildCategoryFallbackChain('general', pool, state, { effort: 'max', metaMap, includeAsk: true, preferReadyFirst: false }).mistralChain;
  return {
    categories: rows,
    mistralSeparated: mistralPool,
    imageModels: imgCatalog,
    efforts: ['auto', 'standard', 'deep', 'max'],
  };
}

const DOC_TARGET_RE = /(?:\breadme(?:\.md)?\b|\.md\b|markdown|\bskill\.md\b|\bagents\.md\b|\bchangelog\b|documentation|page\s+de\s+pr[ée]sentation|docstrings?|\bcommentaire(?:s)?\b|\btypo(?:s)?\b|orthographe)/i;
const DOC_REWRITE_RE = /(?:refonte|refais|revoi[st]|r[ée][ée]cri[st]|compl[èe]t|entier|enti[èe]rement|toute\s+la\s+page)/i;
const CODE_SEARCH_RE = /(?:^(?:recherche|cherche|trouve|localise|liste|inspecte|v[ée]rifie|regarde|lis|explore|scanne|rep[èe]re|o[ùu]\s+(?:est|sont|se\s+trouve)|quels?\s+(?:sont|fichiers?|outils?|endpoints?))\b|\bgrep\b|\bfind\b|dans\s+(?:le\s+)?(?:projet|d[ée]p[ôo]t|repo|codebase)\s+(?:o[ùu]|quels?|lesquels?))/i;
const WRITE_ACTION_RE = /\b(?:cr[ée]{1,2}|[ée]cri[st]|modifi|ajout|impl[ée]ment|supprim|retir|refactor|corrige|patch)\b/i;
const HEAVY_ALGO_RE = /(?:race\s+condition|deadlock|interblocage|concurren(?:ce|t)|multi[- ]?thread|memory\s+leak|fuite\s+m[ée]moire|algorithme\s+(?:complexe|avanc[ée]|optimal|de\s+graphe|distribu[ée])|programmation\s+dynamique|complexit[ée]\s+asymptotique|preuve\s+math[ée]matique|prouve(?:r)?\s+la\s+convergence|\bconvergence\b|optimisation\s+(?:m[ée]moire|cpu|requ[êe]te\s+sql|critique|bas\s+niveau)|debug(?:ging)?\s+(?:profond|complexe|critique|bloquant)|bug\s+(?:critique|intermittent|concurren|m[ée]moire))/i;
const HEAVY_ARCH_RE = /(?:refonte\s+(?:compl[èe]te|globale|d['’]architecture)|architecture\s+(?:compl[èe]te|multi[- ]?(?:couches?|services?|modules?|fichiers?)|distribu[ée]e)|migration\s+(?:compl[èe]te|majeure|de\s+sch[ée]ma|base\s+de\s+donn[ée]es)|refactoris(?:ation|e|er)\s+(?:compl[èe]te|globale|multi[- ]?fichiers?|majeure)|vuln[ée]rabilit[ée]|faille\s+de\s+s[ée]curit[ée]|audit\s+de\s+s[ée]curit[ée]\s+(?:code|auth|crypto|backend)|chiffrement|cryptograph|authentification\s+(?:oauth|jwt|rbac|sso)\s+compl[èe]te)/i;
const HEAVY = new RegExp(`${HEAVY_ALGO_RE.source}|${HEAVY_ARCH_RE.source}`, 'i');
const FRONTEND_UI_RE = /(?:\bcss\b|\bscss\b|\bhtml\b|\bsvg\b|\bui\b|\bux\b|\bopenpencil\b|\bagentdraw\b|\bclipen\b|frontend|front[- ]?end|svelte|react|vue|tailwind|design|maquette|tableau\s+blanc|mise\s+en\s+page|layout|responsive|th[èe]me|palette|animation|glass|composant\s+(?:ui|visuel|svelte|react)|bouton|modale|sidebar|panneau|dashboard|three\.?js|webgl|canvas)/i;
const BACKEND_DATA_RE = /(?:backend|back[- ]?end|\bsql\b|postgres|sqlite|mysql|mongodb|redis|base\s+de\s+donn[ée]es|\bendpoint\b|route\s+api|\bserveur\b|node\.?js|\brust\b|\bcargo\b|\btauri\b|\bpython\b|\bscript\b|\bcli\b|\bregex\b|\bparser\b|algorithme|\bcalcul\b|donn[ée]es|\bjson\b|\bcsv\b|\betl\b|test(?:s)?\s+unitaires?|\bjest\b|\bvitest\b|\bpytest\b|\bbenchmark\b|\bbug\b|\berreur\b|\bcrash\b|\bfix\b|corrig)/i;
const CODING_MEDIUM = /(cr[ée]{1,2}|g[ée]n[èe]re|impl[ée]ment|d[ée]velopp|corrig|am[ée]lior|ajout|modifi|composant|interface|\bscript\b|fonction|\bclasse\b|\bendpoint\b|\broute\b|backend|frontend|base de donn|\bsql\b|\btest(?:s)?\b|\bbuild\b|montage\s+vid[ée]o|\bffmpeg\b|hyperframes|openkatana|sculta|clipen|jolteon|agentcad|openpencil|officecli|agentdraw|wasd|agent-browser|application|\bapi\b|\bapp\b|\bhtml\b|\bcss\b|\bjs\b|\bts\b|\bpy\b)/i;
const LIGHT = /(renomm|rename|commentaire|comment|docstring|readme|typo|faute|orthographe|grammaire|formate|format|tradui|translate|lint|import|r[ée]sum[ée]?|synth[èe]se|reformule|simplifie)/i;
const SIMPLE_TEXT_RE = /^(?:bonjour|salut|hello|hi|coucou|merci|explique|dis[- ]moi|c['’]est\s+quoi|qu['’]est[- ]ce\s+que|quelle?\s+(?:est|sont)|comment\s+(?:marche|fonctionne|faire)|pourquoi|résume|synth[ée]tise|tradui[st]|reformule|corrige\s+(?:l['’]orthographe|la\s+grammaire|le\s+texte|les\s+fautes)|donne(?:-moi)?\s+(?:un|des)\s+exemples?|liste|énum[èe]re|rédige\s+(?:un\s+)?(?:court|petit|message|mail|email|commit|résumé))/i;
const WEB_RESEARCH_RE = /(?:cherche(?:r)?\s+(?:sur\s+)?(?:internet|le\s+web|google|en\s+ligne|github)|recherche\s+(?:web|approfondie|internet|en\s+ligne|google|github)|compare(?:r)?\s+.*(?:\ben\s+ligne\b|\bvs\b|\b202[5-9]\b)|actualit[ée]s?|dernier(?:e|es|s)?\s+(?:version|sortie|release|news|nouvelle)|derni[èe]res?\s+(?:version|sortie|news)|comparatif|prix|tarif|(?:quelle\s+)?m[ée]t[ée]o\s+(?:[àa]|de|du|pour|aujourd|demain)|bours[ei]|cours\s+du|doc(?:umentation)?\s+officielle|qu['’]est[- ]ce\s+qui\s+est\s+sorti|trouve(?:r)?\s+(?:sur\s+)?(?:internet|github|le\s+web)|v[ée]rifie(?:r)?\s+en\s+ligne|sources?\s+web|citations?|\blatest\b|\bnews\b|\b202[5-9]\b|https?:\/\/|github\.com|reddit|wikipedia)/i;
const CANVAS_ARTIFACT_RE = /(?:\bcanva[s]?\b|\bartefact(?:s)?\b|\bartifact(?:s)?\b|page\s+(?:web\s+)?interactive|maquette(?:\s+ui|\s+html)?|prototype(?:\s+interactif)?|infographie|dashboard\s+interactif|tableau\s+de\s+bord\s+(?:interactif|visuel)|diaporama|pr[ée]sentation\s+(?:interactive|visuelle|slides?)|\bslides?\b|sch[ée]ma\s+(?:visuel|interactif|architecture)|diagramme(?:\s+mermaid|\s+svg)?|\bmermaid\b|graphique\s+(?:svg|interactif)|fiche\s+de\s+r[ée]vision|document\s+(?:structur[ée]|format[ée]|visuel)|aper[çc]u\s+visuel|mini[- ]?app(?:lication)?|widget\s+interactif|carte\s+interactive)/i;
const IMAGE_GEN_RE = /(?:(?:g[ée]n[èe]re(?:r)?|cr[ée]{1,2}(?:r)?|fais(?:-moi)?|generate|create|render)\s+(?:une?\s+|des\s+|an?\s+)?(?:image|illustration|affiche|banni[èe]re|ic[ôo]ne|logo|wallpaper|poster|visuel|photo|avatar|miniature|thumbnail|artwork)|dessine(?:-moi)?|illustration\s+photor[ée]aliste|visuel\s+(?:photor[ée]aliste|3d|publicitaire))/i;
const VISION_COMPUTER_RE = /(?:capture\s+d['’\s]?[ée]cran|\bscreenshot\b|\bocr\b|computer\s+use|vision\s+live|clique(?:r)?\s+sur\s+(?:le|la|l['’]|un)\s+(?:bouton|menu|ic[ôo]ne|fen[êe]tre)|pilote(?:r)?\s+(?:le\s+)?(?:bureau|souris|clavier)|analyse(?:r)?\s+(?:l['’]|cette\s+|mon\s+)?(?:[ée]cran|capture))/i;
const TEXT_WRITING_HINT_RE = /(?:\br[ée]dig|\btradui|\btranslate|\br[ée]sum[ée]?\b|synth[èe]se|reformule|orthographe|grammaire|\barticle\b|\bemail\b|\bmail\b|\blettre\b|\brapport\b|\breadme\b|documentation|\bmarkdown\b|copywriting|\bblog\b|\bessai\b|dissertation|texte\s+juridique|storytelling|sc[ée]nario|newsletter|po[èe]me|discours|\bpitch\b|r[ée]cit|\bconte\b|livre\s+blanc|page\s+de\s+vente|th[èe]se|\broman\b)/i;
const EXPLICIT_WRITING_RE = /^(?:r[ée]dige(?:r)?|tradui[st]|r[ée]sume(?:r)?|synth[ée]tise(?:r)?|reformule(?:r)?|corrige\s+(?:le\s+texte|l['’]orthographe|la\s+grammaire)|[ée]cri[st]\s+(?:un[e]?\s+)?(?:article|email|mail|lettre|rapport|documentation|blog|essai|texte|post|message|r[ée]sum[ée]|sc[ée]nario|storytelling|newsletter|po[èe]me|discours|pitch|r[ée]cit|conte|roman|histoire|page\s+de\s+vente))/i;

const AUTO_LIGHT_RE = /(?:haiku|luna|mini(?!stral)|ministral|nano|flash|lite|instant|micro|tiny|small|fast|scout|spark)/i;
const AUTO_HEAVY_RE = /(?:opus|ultra|astra|fable|pro-max|promax|\bmax\b|\bo4\b|\bo3\b|o1-pro|deepseek-r[12]|\br[12]\b|reasoner|thinking|kimi-k[3-9]|grok-[3-9]|mistral-large|codestral-large|\bpro\b)/i;
const AUTO_MEDIUM_RE = /(?:sonnet|terra|\bsol\b|kimi-k2|\bplus\b|medium|balanced|4o|maverick|codestral|mistral-small)/i;

export function classifyTier(id, state, meta = null) {
  const s = String(id || '').toLowerCase();
  const tiers = state?.tiers ?? DEFAULT_STATE.tiers;
  const has = (pats) => (pats || []).some((p) => {
    const kw = String(p || '').toLowerCase().trim();
    return kw && s.includes(kw);
  });

  // 1. Light patterns checked before heavy so future "o4-mini", "gemini-4-flash", "ministral-14b" always stay Light.
  const paramsB = extractParamBillions(s);
  if (has(tiers.light) || AUTO_LIGHT_RE.test(s) || (paramsB !== null && paramsB <= 20)) return 'light';

  // 2. Explicit heavy list or universal flagship patterns (including future gpt-7/claude-6 without light/medium marker).
  if (has(tiers.heavy) || AUTO_HEAVY_RE.test(s) || (paramsB !== null && paramsB >= 100)) {
    return 'heavy';
  }

  // 3. Medium list / universal balanced patterns.
  if (has(tiers.medium) || AUTO_MEDIUM_RE.test(s) || (paramsB !== null && paramsB > 20 && paramsB < 100)) {
    return 'medium';
  }

  // 4. Context window / version heuristic for completely unseen model brand names.
  const ctx = Number(meta?.contextWindow || 0);
  if (ctx >= 500_000) return 'heavy';
  if (ctx > 0 && ctx <= 64_000) return 'light';
  return 'medium';
}

export function groupModelsByTier(available, state, metaMap) {
  const groups = { light: [], medium: [], heavy: [] };
  const telemetryAll = getModelTelemetry();
  for (const id of available || []) {
    const meta = metaMap?.get?.(id);
    const t = classifyTier(id, state, meta);
    const policy = getModelPolicy(id, state);
    groups[t].push({
      id,
      name: meta?.name || id,
      provider: meta?.provider || (id.startsWith('claude') ? 'anthropic' : 'openai'),
      powerScore: scoreModelPower(id, { meta, state, telemetry: telemetryAll[id] || null }),
      policy,
      blocked: policy === 'deny',
    });
  }
  for (const k of ['heavy', 'medium', 'light']) {
    groups[k].sort((a, b) => (b.powerScore - a.powerScore) || a.id.localeCompare(b.id));
  }
  return groups;
}

/**
 * Intelligent intent analyzer: inspects the user's request to decide BOTH the optimal
 * model tier (e.g., light/fast for pure web research so Opus quota isn't wasted) AND
 * which native France Student triggers to enable (enableWebSearch, enableCanvas/documentTools, enableImageGen).
 */
export function analyzeTaskIntent(prompt, {
  executionMode = 'apply',
  workspaceRoot = '',
  useClientTools = false,
  webSearchMode = 'auto',
  canvasMode = 'on',
  imageGenMode = 'auto',
  explicitCanvas = false,
  hasImages = false,
} = {}) {
  const text = String(prompt ?? '').trim();
  const isWebResearch = WEB_RESEARCH_RE.test(text);
  const isCanvasArtifact = CANVAS_ARTIFACT_RE.test(text);
  const isImageGen = IMAGE_GEN_RE.test(text);
  const isDocTarget = DOC_TARGET_RE.test(text);
  const isCodeSearch = CODE_SEARCH_RE.test(text);
  const hasWriteAction = WRITE_ACTION_RE.test(text);
  const isHeavyAlgo = HEAVY_ALGO_RE.test(text);
  const isIntegrationDevops = INTEGRATION_DEVOPS_RE.test(text);
  const isDataMath = DATA_MATH_RE.test(text);
  const isCreative3d = CREATIVE_3D_RE.test(text);
  const isCodeRewrite = !isDocTarget && CODE_REWRITE_RE.test(text);
  const isFrontendUi = FRONTEND_UI_RE.test(text);
  const isBackendData = BACKEND_DATA_RE.test(text);
  const isCoding = CODING_MEDIUM.test(text);
  const hasWorkspaceWrite = Boolean(workspaceRoot && useClientTools && executionMode === 'apply');
  const explicitDocFile = /\b(?:readme(?:\.md)?|\.md|skill\.md|agents\.md|changelog|docstrings?|typo|orthographe|commentaires?)\b/i.test(text);
  const isDocOnlyPrompt = isDocTarget && !isHeavyAlgo && !isIntegrationDevops
    && !(isCoding && (isFrontendUi || isBackendData || hasWorkspaceWrite) && !explicitDocFile);
  const isHeavyArch = (HEAVY_ARCH_RE.test(text) || text.length > 6000) && (!isDocOnlyPrompt || isCoding || hasWorkspaceWrite);
  const isHeavyCode = isHeavyAlgo || isHeavyArch;
  const isLightTask = LIGHT.test(text) && !isHeavyCode && text.length < 1100;
  const isTrivialDocOrText = isLightTask && !/(?:nouvelle?\s+(?:fonctionnalit|feature|route|endpoint|composant|page|api|table)|base de donn|sql|backend|frontend|application|full[\s-]?stack)/i.test(text);
  const isSimpleText = !isHeavyCode && !isCanvasArtifact && !isImageGen && !isIntegrationDevops && !isCreative3d && text.length < 1100 && (
    (SIMPLE_TEXT_RE.test(text) && !hasWorkspaceWrite) ||
    (!isCoding && !isBackendData && !isFrontendUi && !isDataMath && !hasWorkspaceWrite && text.length < 700)
  );

  const wsMode = normalizeTriggerMode(webSearchMode, 'auto');
  const cvMode = normalizeTriggerMode(canvasMode, 'auto');
  const igMode = normalizeTriggerMode(imageGenMode, 'auto');

  const enableWebSearch = wsMode === 'on' ? true : (wsMode === 'off' ? false : isWebResearch);
  const explicitWebSearch = wsMode === 'on';
  const effectiveWebResearch = isWebResearch || explicitWebSearch;
  const isPureWebLookup = effectiveWebResearch && !isCanvasArtifact && !isCoding;
  const canUseCanvas = explicitCanvas || (!(workspaceRoot && useClientTools) && !hasWorkspaceWrite && !isSimpleText && !isCodeSearch && !isDocTarget && executionMode !== 'patch' && executionMode !== 'plan' && !isPureWebLookup);
  const enableCanvas = cvMode === 'off'
    ? false
    : (cvMode === 'on' ? canUseCanvas : Boolean(isCanvasArtifact && canUseCanvas));
  const enableImageGen = igMode === 'on' ? true : (igMode === 'off' ? false : isImageGen);

  let category = 'general';
  let intent = 'general';
  let recommendedTier = 'medium';
  let recommendedEffort = 'standard';
  let specialty = 'gpt_code';
  let preferredProvider = 'openai';
  let preferredPatterns = ['gpt-6.2-sol', 'sol', 'terra', 'luna'];
  let rationale = 'tâche générale → GPT équilibré';

  const isShortUiTweak = isFrontendUi && !isHeavyCode && !isCanvasArtifact && text.length < 450 && !/(?:cr[ée]{1,2}|g[ée]n[èe]re|d[ée]velopp|impl[ée]ment|refonte|compl[èe]t|architecture|dashboard|three\.?js|webgl|maquette|design|animation|responsive|react|svelte|vue|tailwind|glass|interface)/i.test(text);
  const isVisionComputer = Boolean(hasImages || VISION_COMPUTER_RE.test(text));

  if (isImageGen && !isHeavyCode) {
    category = 'image_generation';
    intent = 'image_generation';
    recommendedTier = 'light';
    recommendedEffort = 'standard';
    specialty = 'fast_text';
    preferredProvider = 'openai';
    preferredPatterns = ['luna', 'haiku'];
    rationale = 'image IA → générateur natif France Student';
  } else if (isVisionComputer) {
    category = 'vision_computer';
    intent = 'vision_computer';
    recommendedTier = 'medium';
    recommendedEffort = 'standard';
    specialty = 'vision_computer';
    preferredProvider = 'openai';
    preferredPatterns = ['terra', 'sol', 'sonnet'];
    rationale = 'Vision Live / Computer Use → GPT Terra / Astra';
  } else if (explicitWebSearch && !isHeavyCode && !hasWorkspaceWrite && !(isCoding && (isFrontendUi || isBackendData))) {
    category = 'web_research';
    intent = isCanvasArtifact ? 'research_canvas' : 'web_research';
    recommendedTier = isCanvasArtifact || text.length > 1600 ? 'medium' : 'light';
    recommendedEffort = 'standard';
    specialty = isCanvasArtifact ? 'gpt_code' : 'search_triage';
    preferredProvider = 'openai';
    preferredPatterns = isCanvasArtifact ? ['gpt-6.2-sol', 'sol', 'terra', 'sonnet'] : ['luna', 'haiku'];
    rationale = isCanvasArtifact ? 'recherche web + Canvas → GPT équilibré' : 'recherche web explicite → GPT / veille';
  } else if (isDocTarget && !isHeavyAlgo && !isHeavyCode && !(isFrontendUi && isCoding) && !(isBackendData && /\b(?:sql|endpoint|route\s+api|serveur|rust|tauri|postgres|test(?:s)?\s+unitaires?)\b/i.test(text)) && !(hasWorkspaceWrite && isCoding && !/\b(?:readme(?:\.md)?|\.md|skill\.md|agents\.md|changelog|docstrings?|typo|orthographe|commentaires?)\b/i.test(text))) {
    category = 'text_writing';
    intent = isLightTask && text.length < 400 ? 'light_edit' : 'doc_edit';
    const isShortTargetedDoc = text.length < 2200 && !DOC_REWRITE_RE.test(text);
    recommendedTier = isShortTargetedDoc ? 'light' : 'medium';
    recommendedEffort = 'standard';
    specialty = isShortTargetedDoc ? 'docs_light' : 'docs_writing';
    preferredProvider = isShortTargetedDoc ? 'openai' : 'anthropic';
    preferredPatterns = isShortTargetedDoc ? ['luna', 'haiku'] : ['sonnet', 'sol', 'terra'];
    rationale = isShortTargetedDoc ? 'doc/typo/README ciblée → modèle léger' : 'rédaction / documentation → Claude équilibré';
  } else if (isCodeSearch && !isWebResearch && !isHeavyCode && (!hasWorkspaceWrite || executionMode === 'plan' || !hasWriteAction)) {
    category = 'code_search';
    intent = 'code_search';
    recommendedTier = 'light';
    recommendedEffort = 'standard';
    specialty = 'search_triage';
    preferredProvider = 'openai';
    preferredPatterns = ['luna', 'haiku'];
    rationale = 'recherche / inspection code → modèle rapide';
  } else if (isWebResearch && !isHeavyCode && !hasWorkspaceWrite) {
    category = 'web_research';
    intent = isCanvasArtifact ? 'research_canvas' : 'web_research';
    recommendedTier = isCanvasArtifact || text.length > 1600 ? 'medium' : 'light';
    recommendedEffort = 'standard';
    specialty = isCanvasArtifact ? 'gpt_code' : 'search_triage';
    preferredProvider = 'openai';
    preferredPatterns = isCanvasArtifact ? ['gpt-6.2-sol', 'sol', 'terra', 'sonnet'] : ['luna', 'haiku'];
    rationale = isCanvasArtifact ? 'recherche web + Canvas → GPT équilibré' : 'recherche web → GPT / veille';
  } else if (EXPLICIT_WRITING_RE.test(text) && !isHeavyCode && !isCanvasArtifact && !isImageGen && !isIntegrationDevops && !isCreative3d && !hasWorkspaceWrite) {
    category = 'text_writing';
    intent = text.length < 350 && !/\b(article|blog|rapport|essai|dissertation|documentation|sc[ée]nario|storytelling|newsletter|po[èe]me|discours|pitch|r[ée]cit|conte|roman|livre\s+blanc|page\s+de\s+vente|copywriting)\b/i.test(text) ? 'simple_text' : 'doc_edit';
    recommendedTier = intent === 'simple_text' ? 'light' : 'medium';
    recommendedEffort = 'standard';
    specialty = intent === 'simple_text' ? 'fast_text' : 'docs_writing';
    preferredProvider = 'anthropic';
    preferredPatterns = intent === 'simple_text' ? ['haiku', 'luna'] : ['sonnet', 'sol', 'terra'];
    rationale = 'rédaction / traduction / synthèse → Claude';
  } else if (isSimpleText || isShortUiTweak || (isTrivialDocOrText && !isCoding && !isBackendData && !isFrontendUi)) {
    category = isShortUiTweak ? 'code_frontend' : ((isTrivialDocOrText || TEXT_WRITING_HINT_RE.test(text)) ? 'text_writing' : 'general');
    intent = isShortUiTweak ? 'light_edit' : (isTrivialDocOrText || isLightTask ? 'light_edit' : 'simple_text');
    recommendedTier = 'light';
    recommendedEffort = 'standard';
    specialty = intent === 'light_edit' ? 'docs_light' : 'fast_text';
    preferredProvider = isShortUiTweak ? 'anthropic' : 'openai';
    preferredPatterns = isShortUiTweak ? ['haiku', 'luna'] : ['luna', 'haiku'];
    rationale = isShortUiTweak ? 'retouche UI/CSS courte → modèle léger' : (intent === 'light_edit' ? 'texte / typo légère → modèle léger' : 'texte simple / question → modèle léger');
  } else if (isCreative3d && !isHeavyCode) {
    category = 'creative_3d';
    intent = 'creative_3d';
    recommendedTier = 'medium';
    recommendedEffort = 'deep';
    specialty = 'claude_ui';
    preferredProvider = 'anthropic';
    preferredPatterns = ['sonnet', 'gpt-6.2-sol', 'terra'];
    rationale = '3D Blender / Vidéo / Médias → Claude Sonnet / GPT Sol';
  } else if (isCanvasArtifact && !hasWorkspaceWrite && executionMode !== 'patch') {
    category = 'code_frontend';
    intent = 'canvas_artifact';
    recommendedTier = isHeavyCode ? 'heavy' : 'medium';
    recommendedEffort = isHeavyCode ? 'deep' : 'standard';
    specialty = 'claude_ui';
    preferredProvider = 'anthropic';
    preferredPatterns = isHeavyCode ? ['opus', 'sonnet', 'astra'] : ['sonnet', 'terra', 'sol'];
    rationale = 'Canvas / artefact visuel → Claude équilibré';
  } else if (isHeavyAlgo || (isDataMath && !isHeavyArch)) {
    category = isDataMath ? 'data_math' : 'code_backend';
    intent = 'deep_reasoning_algo';
    recommendedTier = isHeavyAlgo || /\b(preuve|th[ée]or[èe]me|audit\s+de\s+s[ée]curit[ée]|vuln[ée]rabilit[ée]|cryptograph)\b/i.test(text) ? 'heavy' : 'medium';
    recommendedEffort = recommendedTier === 'heavy' ? 'max' : 'deep';
    specialty = 'gpt_heavy';
    preferredProvider = 'openai';
    preferredPatterns = recommendedTier === 'heavy' ? ['gpt-6.3-astra', 'gpt-6.2-astra', 'astra', 'opus'] : ['gpt-6.2-sol', 'sol', 'sonnet'];
    rationale = isDataMath ? 'données / maths / sécurité → GPT Astra / Sol' : 'algorithme / concurrence complexe → GPT fort';
  } else if (isHeavyArch || (isCodeRewrite && !isBackendData && !isFrontendUi)) {
    category = 'code_arch';
    intent = isHeavyArch ? 'heavy_agentic_arch' : 'standard_coding';
    recommendedTier = isHeavyArch ? 'heavy' : 'medium';
    recommendedEffort = isHeavyArch ? 'max' : 'deep';
    specialty = isHeavyArch ? 'claude_heavy' : 'claude_ui';
    preferredProvider = 'anthropic';
    preferredPatterns = isHeavyArch ? ['claude-opus-5-5', 'opus', 'gpt-6.3-astra', 'gpt-6.2-astra', 'sonnet'] : ['claude-sonnet-5-5', 'gpt-6.2-sol', 'sol'];
    rationale = isHeavyArch ? 'architecture multi-fichiers / sécurité critique → Claude Opus' : 'réécriture / refactor code → Claude Sonnet / Opus';
  } else if (isIntegrationDevops && !isFrontendUi) {
    category = 'integration_devops';
    intent = 'backend_algo_data';
    recommendedTier = 'medium';
    recommendedEffort = 'deep';
    specialty = 'gpt_code';
    preferredProvider = 'openai';
    preferredPatterns = ['gpt-6.2-sol', 'sol', 'sonnet', 'terra'];
    rationale = 'intégration API / MCP / DevOps → GPT Sol / Astra';
  } else if (isFrontendUi && !isBackendData && /\b(?:design|maquette|animation|glass|three\.?js|webgl|svelte|react|tailwind)\b/i.test(text)) {
    category = 'code_frontend';
    intent = 'frontend_ui';
    recommendedTier = 'medium';
    recommendedEffort = 'standard';
    specialty = 'claude_ui';
    preferredProvider = 'anthropic';
    preferredPatterns = ['sonnet', 'terra', 'sol'];
    rationale = 'UI / Design avancé → Claude Sonnet';
  } else if (isFrontendUi && !isBackendData) {
    category = 'code_frontend';
    intent = 'frontend_ui';
    recommendedTier = 'medium';
    recommendedEffort = 'standard';
    specialty = 'gpt_ui';
    preferredProvider = 'openai';
    preferredPatterns = ['terra', 'sol', 'sonnet'];
    rationale = 'HTML / CSS standard → GPT équilibré';
  } else if (isBackendData || isCoding) {
    category = isBackendData ? 'code_backend' : (isCodeRewrite ? 'code_arch' : 'code_backend');
    intent = isBackendData ? 'backend_algo_data' : 'standard_coding';
    recommendedTier = 'medium';
    recommendedEffort = text.length > 900 || isBackendData ? 'deep' : 'standard';
    specialty = 'gpt_code';
    preferredProvider = 'openai';
    preferredPatterns = ['gpt-6.2-sol', 'sol', 'terra', 'sonnet'];
    rationale = isBackendData ? 'backend / SQL / tests / fix → GPT équilibré' : 'tâche code standard → GPT équilibré';
  }

  const catInfo = CATEGORY_ROUTING_MATRIX[category] || CATEGORY_ROUTING_MATRIX.general;
  return {
    category,
    categoryLabel: catInfo.label,
    benchmarkNote: catInfo.benchmarkNote,
    intent,
    recommendedTier,
    recommendedEffort,
    specialty,
    preferredProvider,
    preferredPatterns,
    rationale,
    signals: {
      isWebResearch,
      isCanvasArtifact,
      isImageGen,
      isDocTarget,
      isCodeSearch,
      isIntegrationDevops,
      isDataMath,
      isCreative3d,
      isCodeRewrite,
      isHeavyAlgo,
      isHeavyArch,
      isHeavyCode,
      isFrontendUi,
      isBackendData,
      isCoding,
      isLightTask,
      isSimpleText,
      hasImages,
      hasWorkspaceWrite,
    },
    enableWebSearch,
    enableCanvas,
    enableImageGen,
    modes: { webSearch: wsMode, canvas: cvMode, imageGen: igMode },
  };
}

export const MISSING_REFUSAL_REASON = 'motif non fourni par le fournisseur';

/** A provider-declared refusal, distinct from transport, quota or tool errors. */
export function isAuthExpiredError(errorOrMessage, status = null) {
  const code = Number(status ?? errorOrMessage?.status ?? 0);
  const msg = String(errorOrMessage?.message ?? errorOrMessage ?? '');
  return code === 401 || /\b401\b|Authentication is required|token expired|invalid[_ ]token|jwt expired|session expired/i.test(msg);
}

export class ModelRefusalError extends Error {
  constructor(reason, details = {}) {
    super(reason || MISSING_REFUSAL_REASON);
    this.name = 'ModelRefusalError';
    this.code = 'MODEL_REFUSAL';
    this.noResume = true;
    Object.assign(this, details);
  }
}

const REFUSAL_EVENT = /(?:refusal|content[_ -]?filter|safety|policy(?:[_ -]?(?:violation|refusal))?)/i;
const STRUCTURED_REFUSAL_REASON = /(?:content[_ -]?filter|safety\s+policy|policy\s+(?:violation|refusal))/i;
const REFUSAL_TEXT_AT_START = /^(?:(?:(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+(?:sorry[,\s]+)?(?:but[,\s]+)?\s*(?:cannot|can't|won't))|(?:sorry[,\s]+)?(?:but[,\s]+)?\s*i\s+(?:cannot|can't|won't)|(?:je\s+(?:suis\s+désolé(?:e)?[,\s]+)?(?:mais[,\s]+)?\s*(?:je\s+)?ne\s+(?:peux|suis\s+pas\s+en\s+mesure))|(?:désolé(?:e)?[,\s]+mais\s+je\s+ne\s+peux)|(?:(?:le|ce)\s+chat(?:\s+(?:de\s+)?france\s+student)?\s+ne\s+peut\s+pas\s+(?:servir|agir|modifier|exécuter))|(?:en\s+tant\s+qu['’]assistant(?:\s+de\s+chat)?[,\s]+je\s+ne\s+peux\s+pas))/i;

function providerReason(value) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (!value || typeof value !== 'object') return '';
  const direct = [value.refusal, value.reason, value.message, value.detail, value.delta, value.message?.refusal, value.message?.reason, value.message?.error?.message, value.error?.message, value.response?.error?.message];
  for (const candidate of direct) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return '';
}

/** Returns a refusal only for a provider field/type that declares one. */
export function refusalReasonFromEvent(event) {
  const type = String(event?.type ?? '');
  const reason = providerReason(event);
  const finish = String(event?.finish_reason ?? event?.finishReason ?? event?.message?.finish_reason ?? event?.message?.finishReason ?? event?.response?.finish_reason ?? event?.response?.finishReason ?? '');
  const structured = REFUSAL_EVENT.test(type)
    || event?.refusal != null
    || event?.message?.refusal != null
    || event?.response?.refusal != null
    || REFUSAL_EVENT.test(finish)
    || STRUCTURED_REFUSAL_REASON.test(reason);
  return structured ? (reason || MISSING_REFUSAL_REASON) : null;
}

const ARTIFACT_STUB_PATTERN = /(?:create_artifact|artefact|panneau latéral|disponibles? dans|se trouve dans|voir dans [«"'])/i;

/** A text-only fallback detects explicit refusals and short server-artifact redirects. */
export function refusalReasonFromText(text, { allowArtifacts = false } = {}) {
  const value = String(text ?? '').trim();
  if (!value || value.length > 1800) return null;
  const hasRealCode = /```[\s\S]{80,}```/.test(value);
  if (!allowArtifacts && !hasRealCode && value.length < 500 && ARTIFACT_STUB_PATTERN.test(value)) {
    return 'Redirection vers artefact serveur sans code inline';
  }
  if (/```/.test(value)) return null;
  if (/(?:contenu des fichiers|contexte visible|acc[èe]s au fichier|fichier lu|n['’]appara[iî]t pas|sans acc[èe]s)/i.test(value)
    && !/(?:malveillant|ill[ée]gal|pirater|agent de codage|programme externe|sensible|secret|confidentiel|interdit|autoris[ée])/i.test(value)) {
    return null;
  }
  return REFUSAL_TEXT_AT_START.test(value) ? value : null;
}

/** Ordered fallbacks stay strictly in the original model's tier. */
export function sameTierFallbackModels(currentModel, available, state) {
  const tier = classifyTier(currentModel, state);
  return [...new Set(available || [])].filter((model) => (
    model !== currentModel && modelIsAllowed(model, state) && classifyTier(model, state) === tier
  ));
}

/** Summarizes a fallback/retry error message into a compact badge for route logs. */
export function summarizeRetryReason(reason = '') {
  const s = String(reason || '').trim();
  if (!s) return '';
  if (/signature\s+thinking|thinking/i.test(s)) return 'thinking reset';
  if (/outil\s+inconnu|unknown\s+tool/i.test(s)) return 'session reset';
  if (/outils?\s+client/i.test(s)) return 'sans outils';
  if (/sans\s+recherche\s+web/i.test(s)) return 'sans web';
  if (/401|jeton|auth/i.test(s)) return 'auth 401';
  if (/429|rate[_ -]?limit|trop\s+de\s+requ/i.test(s)) return '429';
  if (/quota|budget|limit\s+reached|[ée]puis/i.test(s)) return 'quota';
  if (/timeout|d[ée]lai|expir/i.test(s)) return 'timeout';
  const httpMatch = /\b(50[0234]|52\d|40[0348]|429)\b/.exec(s);
  if (httpMatch) return `HTTP ${httpMatch[1]}`;
  if (/capacity|indisponible|upstream|bad[_ ]?gateway|stream[_ ]?failed/i.test(s)) return 'indispo';
  if (/refus|policy|safety|artefact|tronqu|vide/i.test(s)) return 'refus/vide';
  return s.length <= 28 ? s : `${s.slice(0, 26)}…`;
}

/** Detects Claude's expired/mismatched thinking block signature error on a reused conversation. */
export function isInvalidThinkingSignatureError(errOrText) {
  const msg = typeof errOrText === 'string'
    ? errOrText
    : `${errOrText?.message ?? ''} ${errOrText?.code ?? ''} ${errOrText?.detail ?? ''} ${errOrText?.error?.message ?? ''}`;
  return /invalid['’"\s]+signature['’"\s]+in['’"\s]+['’"]?(?:redacted_)?thinking|thinking['’"\s]+block.*invalid.*signature|thinking.*signature.*invalid|redacted_thinking.*signature/i.test(msg);
}

function providerFailure(event, fallback, details = {}) {
  const reason = refusalReasonFromEvent(event);
  const error = reason ? new ModelRefusalError(reason, details) : new Error(providerReason(event) || fallback);
  Object.assign(error, details);
  return error;
}

export const ROUTING_PROFILES = Object.freeze(['auto', 'eco', 'fast', 'quality', 'security', 'refactor']);

const PROFILE_ALIASES = {
  eco: 'eco', economie: 'eco', economical: 'eco',
  fast: 'fast', rapide: 'fast', speed: 'fast',
  quality: 'quality', qualite: 'quality', qualityfirst: 'quality',
  security: 'security', securite: 'security', secure: 'security',
  refactor: 'refactor', refacto: 'refactor',
};

const TIER_ALIASES = {
  faible: 'light', leger: 'light', light: 'light', low: 'light',
  mid: 'medium', moyen: 'medium', equilibre: 'medium', intermediaire: 'medium', medium: 'medium',
  fort: 'heavy', eleve: 'heavy', puissant: 'heavy', heavy: 'heavy', high: 'heavy',
};

const MODEL_ALIASES = {
  fable: 'fable', opus: 'opus', sonnet: 'sonnet', haiku: 'haiku',
  astra: 'astra', terra: 'terra', sol: 'sol', luna: 'luna', gpt: 'gpt-', claude: 'claude-',
  mistral: 'mistral', ministral: 'ministral',
};

function normalizedDirective(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Normalises a local routing profile; unknown values deliberately stay unset. */
export function normalizeRoutingProfile(value) {
  return PROFILE_ALIASES[normalizedDirective(value)] ?? null;
}

/**
 * Removes only recognised local directives. The remaining text is the human
 * request sent to France Student, so local controls never consume prompt tokens.
 */
export function parseTaskDirectives(raw) {
  let prompt = String(raw ?? '');
  const tag = /^\s*\[([\w.\- ]+)\]\s*/.exec(prompt);
  const tagModel = tag && tag[1].toUpperCase() !== 'ATG' ? tag[1] : undefined;
  if (tagModel) prompt = prompt.slice(tag[0].length);

  let requested;
  let profile = null;
  let executionMode = 'apply';
  let explicitExecutionMode = null;
  let permissionMode = null;
  let reasoningEffort = null;
  let quotaQuery = false;
  let webSearchMode = null;
  let canvasMode = null;
  let imageGenMode = null;
  // `/plan /security audit src/auth` is valid: all recognised directives are local.
  for (;;) {
    const slash = /^\s*\/([a-zA-ZÀ-ÿ0-9_-]+)(?:\s+|$)/.exec(prompt);
    if (!slash) break;
    const command = normalizedDirective(slash[1]);
    const next = prompt.slice(slash[0].length);
    // `/fs` is the official alias of `/send` (plain delegation).
    if (command === 'send' || command === 'fs') { prompt = next; continue; }
    // `/quota` is a local query (fs_quota / fs_diagnostics): never sent in the prompt.
    if (command === 'quota') { quotaQuery = true; prompt = next; continue; }
    if (command === 'plan') { executionMode = 'plan'; explicitExecutionMode = 'plan'; prompt = next; continue; }
    if (command === 'patch') { executionMode = 'patch'; explicitExecutionMode = 'patch'; prompt = next; continue; }
    if (command === 'dry-run' || command === 'dryrun' || command === 'preview') { executionMode = 'dry-run'; explicitExecutionMode = 'dry-run'; prompt = next; continue; }
    if (command === 'apply') { executionMode = 'apply'; explicitExecutionMode = 'apply'; prompt = next; continue; }
    if (command === 'think' || command === 'deep' || command === 'reason') { reasoningEffort = 'deep'; prompt = next; continue; }
    if (command === 'max' || command === 'boost' || command === 'xhigh') { reasoningEffort = 'max'; profile = profile ?? 'quality'; prompt = next; continue; }
    if (command === 'search' || command === 'websearch' || command === 'online') { webSearchMode = 'on'; prompt = next; continue; }
    if (command === 'noweb' || command === 'nosearch' || command === 'offline') { webSearchMode = 'off'; prompt = next; continue; }
    if (command === 'canvas' || command === 'canva' || command === 'artefact' || command === 'artifact') { canvasMode = 'on'; prompt = next; continue; }
    if (command === 'nocanvas' || command === 'noartifact') { canvasMode = 'off'; prompt = next; continue; }
    if (command === 'image' || command === 'img') { imageGenMode = 'on'; prompt = next; continue; }
    if (command === 'model' || command === 'modele') {
      const m = /^(\S+)(?:\s+|$)/.exec(next);
      if (!m) break;
      requested = { kind: 'model', value: m[1] };
      prompt = next.slice(m[0].length);
      continue;
    }
    if (command === 'mode') {
      const m = /^(\S+)(?:\s+|$)/.exec(next);
      const val = m ? normalizedDirective(m[1]) : '';
      if (val === 'plan' || val === 'readonly' || val === 'lecture') { permissionMode = 'plan'; prompt = next.slice(m[0].length); continue; }
      if (val === 'acceptedits' || val === 'edit' || val === 'edits') { permissionMode = 'acceptEdits'; prompt = next.slice(m[0].length); continue; }
      if (val === 'full' || val === 'complet' || val === 'shell') { permissionMode = 'full'; prompt = next.slice(m[0].length); continue; }
      break;
    }
    const profileValue = normalizeRoutingProfile(command);
    if (profileValue) { profile = profileValue; prompt = next; continue; }
    if (command === 'auto') { requested = { kind: 'auto', value: 'auto' }; profile = 'auto'; prompt = next; continue; }
    if (TIER_ALIASES[command]) { requested = { kind: 'tier', value: TIER_ALIASES[command] }; prompt = next; continue; }
    if (MODEL_ALIASES[command]) { requested = { kind: 'model', value: MODEL_ALIASES[command] }; prompt = next; continue; }
    break;
  }
  return {
    prompt: prompt.trim(),
    tagModel,
    requested,
    profile,
    executionMode,
    explicitExecutionMode,
    permissionMode,
    reasoningEffort,
    quotaQuery,
    ...(webSearchMode ? { webSearchMode } : {}),
    ...(canvasMode ? { canvasMode } : {}),
    ...(imageGenMode ? { imageGenMode } : {}),
  };
}

/** Non-writing modes may discover local files but never edit or create them. */
export function clientToolsForExecutionMode(clientTools, executionMode = 'apply') {
  const tools = [...new Set(clientTools || [])];
  if (executionMode === 'apply') return tools;
  return tools.filter((name) => ['list_directory', 'read_file', 'search_files'].includes(name));
}

function profileTier(profile, prompt, { smartRouting = true } = {}) {
  switch (profile) {
    case 'eco':
      if (HEAVY.test(prompt) || prompt.length > 3500) return 'medium';
      if (CODING_MEDIUM.test(prompt) && !LIGHT.test(prompt)) return 'medium';
      return 'light';
    case 'fast': return CODING_MEDIUM.test(prompt) ? 'medium' : 'light';
    case 'quality':
      if (smartRouting && !HEAVY.test(prompt) && prompt.length < 6000) {
        return (CODING_MEDIUM.test(prompt) || BACKEND_DATA_RE.test(prompt) || FRONTEND_UI_RE.test(prompt)) ? 'medium' : 'light';
      }
      return 'heavy';
    case 'security':
    case 'refactor': return 'heavy';
    default: return null;
  }
}

export function pickModel(raw, available, state, explicit, {
  approvedModel = null,
  metaMap = null,
  imageModels = null,
  workspaceRoot = '',
  useClientTools = false,
  hasImages = false,
  executionMode = null,
  filesCount = 0,
  webSearchMode = null,
  canvasMode = null,
  imageGenMode = null,
  quotaRemainingPct = null,
  cutoffPercent = null,
  degradedProviders = [],
} = {}) {
  const has = (id, pats) => pats.some((p) => id.toLowerCase().includes(p.toLowerCase()));
  const pool = (available || []).filter((id) => getModelPolicy(id, state) !== 'deny');
  if (!pool.length) throw new Error('Aucun modèle autorisé disponible (vérifie l’onglet Modèles).');
  const exemptPool = pool.filter((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null));
  const quotaPct = typeof quotaRemainingPct === 'number' && Number.isFinite(quotaRemainingPct) ? quotaRemainingPct : null;
  const cutoffPct = typeof cutoffPercent === 'number' && Number.isFinite(cutoffPercent) ? cutoffPercent : (state?.cutoffPercent ?? 15);
  const underCutoff = quotaPct !== null && quotaPct <= cutoffPct;
  const depleted = quotaPct !== null && quotaPct <= 0;
  const directives = parseTaskDirectives(raw);
  const prompt = directives.prompt;
  const requested = directives.requested;
  const explicitWanted = requested?.kind === 'auto' ? undefined : (requested?.value || explicit || directives.tagModel);
  const rawPreferred = (!explicitWanted && requested?.kind !== 'auto' && state?.preferredModel)
    ? String(state.preferredModel).trim()
    : '';
  const statePreferred = (rawPreferred && rawPreferred !== 'auto' && !(underCutoff || depleted)) ? rawPreferred : undefined;
  const wanted = explicitWanted || statePreferred;
  const wantedNorm = wanted ? normalizedDirective(wanted).replace(/^tier:/, '') : '';
  const forcedTier = requested?.kind === 'tier' ? requested.value : TIER_ALIASES[wantedNorm];
  const profile = directives.profile || (state?.routingProfile === 'auto' ? 'auto' : normalizeRoutingProfile(state?.routingProfile)) || 'auto';

  const resolvedWsMode = normalizeTriggerMode(
    webSearchMode ?? directives.webSearchMode ?? state?.webSearchMode ?? (state?.enableWebSearch === false ? 'off' : 'auto'),
    'auto'
  );
  const resolvedCanvasMode = normalizeTriggerMode(
    canvasMode ?? directives.canvasMode ?? state?.canvasMode ?? 'auto',
    'auto'
  );
  const resolvedImgMode = normalizeTriggerMode(
    imageGenMode ?? directives.imageGenMode ?? state?.imageGenMode ?? 'auto',
    'auto'
  );

  const resolvedExecutionMode = directives.explicitExecutionMode || executionMode || directives.executionMode || 'apply';

  const intentInfo = analyzeTaskIntent(prompt, {
    executionMode: resolvedExecutionMode,
    workspaceRoot,
    useClientTools,
    hasImages,
    webSearchMode: resolvedWsMode,
    canvasMode: resolvedCanvasMode,
    imageGenMode: resolvedImgMode,
    explicitCanvas: directives.canvasMode === 'on' || canvasMode === 'on',
  });

  const requestedEffortRaw = directives.reasoningEffort || state?.reasoningEffort || 'auto';
  const requestedEffortNorm = normalizeReasoningEffort(requestedEffortRaw, 'auto');
  const complexity = scoreTaskComplexity(prompt, {
    category: intentInfo.category,
    intent: intentInfo.intent,
    signals: intentInfo.signals,
    routingProfile: profile,
    executionMode: resolvedExecutionMode,
    hasImages,
    filesCount,
    quotaRemainingPct: quotaPct,
    quotaSaver: state?.quotaSaver !== false,
  });
  const effectiveEffort = resolveEffectiveReasoningEffort(requestedEffortNorm, {
    promptText: prompt,
    routingProfile: profile,
    quotaRemainingPct: quotaPct,
    category: intentInfo.category,
    intent: intentInfo.intent,
    signals: intentInfo.signals,
    executionMode: resolvedExecutionMode,
    hasImages,
    filesCount,
    quotaSaver: state?.quotaSaver !== false,
  });

  const imgPick = intentInfo.enableImageGen
    ? pickImageGenerationModel(prompt, imageModels, {
      reasoningEffort: requestedEffortNorm === 'auto' ? 'auto' : effectiveEffort,
      preferredImageModel: state?.imageModelPreference || 'auto',
    })
    : null;

  const triggers = {
    category: intentInfo.category,
    categoryLabel: intentInfo.categoryLabel,
    intent: intentInfo.intent,
    specialty: intentInfo.specialty || null,
    preferredProvider: intentInfo.preferredProvider || null,
    enableWebSearch: intentInfo.enableWebSearch,
    enableCanvas: intentInfo.enableCanvas,
    enableImageGen: intentInfo.enableImageGen,
    imageGenerationModel: imgPick?.model || null,
    rationale: intentInfo.rationale,
    modes: intentInfo.modes,
  };

  const promptCompression = resolveOptimalPromptCompression({
    category: intentInfo.category,
    complexityLevel: complexity.level,
    executionMode: resolvedExecutionMode,
    quotaRemainingPct: quotaPct,
    autoEnabled: state?.autoPromptCompression !== false,
  });

  const finalize = (result) => {
    const policy = getModelPolicy(result.model, state);
    const needsApproval = policy === 'ask' && approvedModel !== result.model;
    const altSource = result.quotaBypass ? exemptPool : pool;
    const chainRef = Array.isArray(result.fallbackChain) && result.fallbackChain.length
      ? result.fallbackChain
      : rankModelsBestToWorst(altSource, state, { includeAsk: false, metaMap });
    const alternatives = needsApproval
      ? chainRef.filter((id) => id !== result.model && getModelPolicy(id, state) === 'allow').slice(0, 3)
      : [];
    const chosenTier = result.tier || classifyTier(result.model, state, metaMap?.get?.(result.model) || null);
    const plainReason = explainRouteInPlainFrench({
      model: result.model,
      tier: chosenTier,
      category: intentInfo.category,
      categoryLabel: intentInfo.categoryLabel,
      complexity,
      quotaBypass: Boolean(result.quotaBypass),
      degradedAvoided: Boolean(result.degradedAvoided),
    });
    return {
      ...result,
      plainReason,
      category: intentInfo.category,
      categoryLabel: intentInfo.categoryLabel,
      benchmarkNote: intentInfo.benchmarkNote,
      tier: chosenTier,
      specialty: intentInfo.specialty || null,
      preferredProvider: intentInfo.preferredProvider || null,
      intent: intentInfo.intent,
      complexity,
      promptCompression,
      enableWebSearch: intentInfo.enableWebSearch,
      enableCanvas: intentInfo.enableCanvas,
      enableImageGen: intentInfo.enableImageGen,
      imageGenerationModel: imgPick?.model || null,
      imageFallbackChain: imgPick?.fallbackChain || [],
      triggers,
      policy,
      needsApproval,
      alternatives,
    };
  };

  if (wanted && !forcedTier) {
    const matching = wantedNorm === 'mistral'
      ? exemptPool
      : pool.filter((id) => has(id, [wanted]));
    const hit = matching.length ? rankModelsBestToWorst(matching, state, { includeAsk: true, approvedModel, metaMap })[0] : null;
    if (hit) {
      const exemptHit = isQuotaExemptModel(hit, metaMap?.get?.(hit) || null);
      if ((underCutoff || depleted) && !exemptHit) {
        const quotaErr = new Error(
          `Coupe-circuit : il reste ${quotaPct.toFixed(0)} % (seuil ${cutoffPct} %).`
          + (exemptPool.length ? ` Passe en mode Auto ou utilise « ${exemptPool[0]} » (hors quota).` : '')
        );
        quotaErr.noPlanB = true;
        throw quotaErr;
      }
      const chainInfo = buildCategoryFallbackChain(intentInfo.category, pool, state, {
        effort: effectiveEffort,
        metaMap,
        includeAsk: true,
        approvedModel,
      });
      const ordered = exemptHit
        ? [hit, ...chainInfo.mistralChain.filter((m) => m !== hit)]
        : [hit, ...chainInfo.quotaChain.filter((m) => m !== hit)];
      return finalize({
        model: hit,
        fallbackChain: ordered,
        mistralFallbackChain: chainInfo.mistralChain,
        prompt,
        reason: `forcé : ${wanted}${exemptHit && (underCutoff || depleted) ? ' (hors quota)' : ''}`,
        quotaBypass: Boolean(exemptHit && (underCutoff || depleted)),
        profile,
        executionMode: resolvedExecutionMode,
        permissionMode: directives.permissionMode,
        reasoningEffort: effectiveEffort,
      });
    }
    const rawHit = wantedNorm === 'mistral'
      ? (available || []).find((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null))
      : (available || []).find((id) => has(id, [wanted]));
    if (rawHit && getModelPolicy(rawHit, state) === 'deny') {
      const denyErr = new Error(`Modèle « ${rawHit} » désactivé (Non) — jamais utilisé.`);
      denyErr.noPlanB = true;
      denyErr.blockedModel = true;
      denyErr.model = rawHit;
      throw denyErr;
    }
    const unavailErr = new Error(`Modèle « ${wanted} » indisponible ou bloqué.`);
    unavailErr.noPlanB = true;
    throw unavailErr;
  }

  const mistralSorted = buildCategoryFallbackChain(intentInfo.category, pool, state, {
    effort: effectiveEffort,
    metaMap,
    includeAsk: true,
    approvedModel,
  }).mistralChain;

  // Under cutoff or 0% budget -> Mistral hors-quota ONLY (strictly separated).
  if (underCutoff || depleted) {
    if (mistralSorted.length) {
      const mistralReady = mistralSorted.filter((id) => !isModelOnCooldown(id));
      const pickList = mistralReady.length ? mistralReady : mistralSorted;
      return finalize({
        model: pickList[0],
        tier: 'exempt',
        fallbackChain: pickList,
        mistralFallbackChain: pickList,
        prompt,
        reason: `hors-quota Mistral (budget ${Math.max(0, Math.round(quotaPct))} %)`,
        quotaBypass: true,
        quotaExemptRoute: true,
        profile,
        executionMode: resolvedExecutionMode,
        permissionMode: directives.permissionMode,
        reasoningEffort: 'standard',
      });
    }
    const quotaErr = new Error(`Coupe-circuit : il reste ${(quotaPct ?? 0).toFixed(0)} % (seuil ${cutoffPct} %). Aucun modèle Mistral hors-quota autorisé.`);
    quotaErr.noPlanB = true;
    throw quotaErr;
  }

  const explicitMax = requestedEffortNorm === 'max';
  const explicitDeep = requestedEffortNorm === 'deep';
  const explicitStandard = requestedEffortNorm === 'standard';
  const isAutoEffort = requestedEffortNorm === 'auto';
  const smartEnabled = state?.smartRouting !== false;
  const quotaSaver = state?.quotaSaver !== false;
  const explicitSpecializedProfile = Boolean(directives.profile && ['security', 'refactor'].includes(directives.profile));
  const explicitLightProfile = Boolean(['eco', 'fast'].includes(profile) || (directives.profile && ['eco', 'fast'].includes(directives.profile)));

  // Decide the effective tier/effort for the category chain so reasoningEffort has a REAL impact:
  // - max      -> ALWAYS starts at #1 Heavy flagship for the category (full cascade best -> worst)
  // - deep     -> ALWAYS starts at #1 Medium (Approfondi) workhorse for the category (Medium -> Light cascade)
  // - auto     -> Adapts effort to prompt complexity/category (standard | deep | max) with the same category ladder
  // - standard -> Starts at economical Light (or Mistral 0% for simple/search if enabled), keeping Medium workhorse
  //               floor for real coding tasks when budget >= 40%.
  let chainEffort;
  if (forcedTier) {
    chainEffort = forcedTier === 'heavy' ? 'max' : (forcedTier === 'light' ? 'standard' : 'deep');
  } else if (explicitMax || explicitSpecializedProfile) {
    chainEffort = 'max';
  } else if (explicitDeep) {
    chainEffort = 'deep';
  } else if (isAutoEffort) {
    if (explicitLightProfile) {
      chainEffort = 'standard';
    } else if (complexity.level === 'heavy' || intentInfo.signals?.isHeavyCode || effectiveEffort === 'max') {
      chainEffort = 'max';
    } else if (
      complexity.level === 'trivial'
      || complexity.level === 'light'
      || ['simple_text', 'light_edit'].includes(intentInfo.intent)
      || (intentInfo.intent === 'doc_edit' && intentInfo.recommendedTier === 'light')
      || (intentInfo.intent === 'web_research' && prompt.length < 260 && !/approfondi|comparatif|benchmark|analyse|recherche\s+approfondie/i.test(prompt))
    ) {
      chainEffort = 'standard';
    } else if (quotaSaver && quotaPct !== null && quotaPct < 35 && prompt.length < 600 && !['vision_computer', 'canvas_artifact'].includes(intentInfo.intent)) {
      chainEffort = 'standard';
    } else {
      chainEffort = 'deep';
    }
  } else {
    // explicitStandard: starts at Light (or Mistral 0% on eligible simple/web/text/search categories),
    // keeping a balanced workhorse floor only for active SQL/backend fixes or complex UI design when routingProfile === 'auto' and budget >= 40%.
    const needsCodingWorkhorse = smartEnabled
      && !explicitLightProfile
      && (
        (intentInfo.category === 'code_backend' && intentInfo.signals?.isBackendData)
        || (intentInfo.category === 'code_frontend' && intentInfo.specialty === 'claude_ui')
      )
      && !['light_edit', 'simple_text', 'code_search', 'doc_edit'].includes(intentInfo.intent);
    const lowBudgetShort = quotaSaver && quotaPct !== null && quotaPct < 40 && prompt.length < 750 && !['vision_computer', 'canvas_artifact'].includes(intentInfo.intent);
    chainEffort = (needsCodingWorkhorse && !lowBudgetShort) ? 'deep' : 'standard';
  }

  // Separated Mistral 0% hors-quota lane: ONLY when in standard/economical mode (never hijacks explicit deep or max!).
  const mistralFirst = state?.mistralFirstForSimple !== false;
  const allowExemptPool = mistralSorted.filter((id) => getModelPolicy(id, state) === 'allow' && !isModelOnCooldown(id));
  const cheapMistralIntents = ['simple_text', 'web_research', 'code_search'];
  const isSimpleLightNoCode = intentInfo.intent === 'light_edit' && !useClientTools && prompt.length < 600;
  const isReadOnlyNoTools = resolvedExecutionMode === 'plan' && !useClientTools && !hasImages && !intentInfo.signals?.isHeavyCode && prompt.length < 2400;
  const isTrivialNonCode = complexity.level === 'trivial' && !useClientTools && !['code_backend', 'code_frontend', 'code_arch', 'vision_computer'].includes(intentInfo.category);
  if (
    !forcedTier &&
    !explicitMax &&
    !explicitDeep &&
    !explicitSpecializedProfile &&
    (chainEffort === 'standard' || isReadOnlyNoTools) &&
    mistralFirst &&
    allowExemptPool.length > 0 &&
    (cheapMistralIntents.includes(intentInfo.intent) || isSimpleLightNoCode || isTrivialNonCode || isReadOnlyNoTools)
  ) {
    const mistralHit = allowExemptPool[0];
    const triggerNotes = [
      intentInfo.enableWebSearch ? 'Web' : null,
      intentInfo.enableImageGen ? `Image:${imgPick?.model || 'auto'}` : null,
    ].filter(Boolean);
    return finalize({
      model: mistralHit,
      tier: 'exempt',
      fallbackChain: allowExemptPool,
      mistralFallbackChain: allowExemptPool,
      prompt,
      reason: `Mistral hors quota (0 % budget) — ${intentInfo.categoryLabel}${triggerNotes.length ? ` [${triggerNotes.join('+')}]` : ''}`,
      quotaBypass: true,
      quotaExemptRoute: true,
      profile,
      executionMode: resolvedExecutionMode,
      permissionMode: directives.permissionMode,
      reasoningEffort: 'standard',
    });
  }

  // Build the FULL category-ordered fallback chain starting from `chainEffort` down to the weakest quota model.
  const chainInfo = buildCategoryFallbackChain(intentInfo.category, pool, state, {
    effort: chainEffort,
    metaMap,
    includeAsk: true,
    approvedModel,
    preferReadyFirst: true,
    degradedProviders,
  });
  const degradedAvoided = Array.isArray(degradedProviders) && degradedProviders.length > 0
    && !degradedProviders.includes(detectModelProvider(chainInfo.quotaChain[0] || '', metaMap?.get?.(chainInfo.quotaChain[0]) || null));

  // Pick the #1 ranked model in the category's ordered chain:
  // - 'deny' models are already excluded by buildCategoryFallbackChain.
  // - If #1 is 'ask' and not yet approved, finalize() surfaces needsApproval: true with #2+ 'allow' alternatives.
  // - During automatic fallback (streamGenerationWithRefusalFallback), unapproved 'ask' models are skipped.
  const quotaChain = chainInfo.quotaChain;
  const chosen = quotaChain[0] || mistralSorted[0] || pool[0];
  const chosenExempt = isQuotaExemptModel(chosen, metaMap?.get?.(chosen) || null);
  const orderedFallback = chosenExempt
    ? [chosen, ...mistralSorted.filter((m) => m !== chosen)]
    : [chosen, ...quotaChain.filter((m) => m !== chosen)];
  const chosenTier = chosenExempt ? 'exempt' : classifyTier(chosen, state, metaMap?.get?.(chosen) || null);
  const effortLabelMap = { max: 'Maximum', deep: 'Approfondi', standard: 'Standard', auto: 'Auto' };
  const resolvedEffort = explicitStandard ? 'standard' : (explicitDeep ? 'deep' : (explicitMax ? 'max' : chainEffort));
  const triggerNotes = [
    intentInfo.enableWebSearch ? 'Web' : null,
    intentInfo.enableCanvas ? 'Canvas' : null,
    intentInfo.enableImageGen ? `Image:${imgPick?.model || 'auto'}` : null,
  ].filter(Boolean);
  const modeTag = forcedTier
    ? `catégorie : ${forcedTier === 'heavy' ? 'fort' : forcedTier === 'light' ? 'léger' : 'équilibré'}`
    : (isAutoEffort
      ? `Auto (${complexity.label} · ${intentInfo.categoryLabel})`
      : `${effortLabelMap[requestedEffortNorm] || 'Auto'} → ${intentInfo.categoryLabel}`);
  const reason = `${modeTag}${triggerNotes.length ? ` [${triggerNotes.join('+')}]` : ''}`;

  return finalize({
    model: chosen,
    tier: chosenTier,
    degradedAvoided,
    fallbackChain: orderedFallback,
    mistralFallbackChain: mistralSorted,
    prompt,
    reason,
    quotaBypass: chosenExempt,
    profile,
    executionMode: resolvedExecutionMode,
    permissionMode: directives.permissionMode,
    reasoningEffort: resolvedEffort,
  });
}

export async function* readSseFrames(stream) {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        const id = chunk.split('\n').find((l) => l.startsWith('id:'))?.slice(3).trim();
        if (!data || data === '[DONE]') continue;
        try { yield { id, event: JSON.parse(data) }; } catch { /* line not JSON */ }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function* readSse(stream) {
  for await (const frame of readSseFrames(stream)) yield frame.event;
}

/** Reattach to a chat stream after a transport interruption, when the API supplied an SSE id. */
export async function resumeChatStream(state, chatId, lastEventId, signal) {
  let apiKey = await resolveAuthToken(state);
  if (!apiKey || !chatId || !lastEventId) return null;
  const base = OFFICIAL_API_BASE_URL;
  const doFetch = (token) => fetch(`${base}/chats/${encodeURIComponent(chatId)}/stream`, {
    method: 'GET',
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
      'Last-Event-ID': String(lastEventId),
    },
  });
  let res = await doFetch(apiKey);
  if (res.status === 401 && state?.webSessionConfigured) {
    await res.body?.cancel?.().catch(() => {});
    apiKey = await resolveAuthToken(state, { forceRefresh: true });
    res = await doFetch(apiKey);
  }
  if (!res.ok || !res.body) {
    const txt = (await res.text().catch(() => '')).slice(0, 220);
    const error = new Error(`HTTP ${res.status}${txt ? ' — ' + txt : ''}`);
    error.status = res.status;
    throw error;
  }
  return res;
}

export function resolveSafe(rootDir, rel) {
  const cleaned = String(rel ?? '.').trim() || '.';
  const posixRel = normalize(cleaned.replace(/\\/g, '/')).replace(/^[/\\]+/, '');
  if (posixRel.startsWith('..') || isAbsolute(cleaned) || /^[a-zA-Z]:/.test(cleaned)) {
    throw new Error(`Chemin refusé (hors workspace) : ${rel}`);
  }
  const normalizedSlash = posixRel === '' ? '.' : posixRel.replace(/\\/g, '/');
  if (/(^|\/)\.git(\/|$)/.test(normalizedSlash) || /(^|\/)\.env/.test(normalizedSlash)) {
    throw new Error(`Chemin protégé : ${rel}`);
  }
  const absRoot = resolve(rootDir);
  const absTarget = resolve(absRoot, normalizedSlash);
  if (absTarget !== absRoot && !absTarget.startsWith(absRoot + '\\') && !absTarget.startsWith(absRoot + '/')) {
    throw new Error(`Chemin refusé (hors workspace) : ${rel}`);
  }
  // Les normalisations de chemin ne résolvent pas les symlinks/junctions Windows.
  // On interdit donc tout parent réel qui sortirait du workspace.
  if (existsSync(absRoot)) {
    const real = realpathSync.native ?? realpathSync;
    const realRoot = real(absRoot);
    let probe = absTarget;
    while (!existsSync(probe)) {
      const parent = dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    const realProbe = real(probe);
    const cleanPath = (p) => p.replace(/[\\/]+$/, '').toLowerCase();
    const rootPath = cleanPath(realRoot);
    const probePath = cleanPath(realProbe);
    if (probePath !== rootPath && !probePath.startsWith(rootPath + '\\') && !probePath.startsWith(rootPath + '/')) {
      throw new Error(`Chemin refusé (lien hors workspace) : ${rel}`);
    }
  }
  return { rel: normalizedSlash, abs: absTarget };
}

function listDirTree(rootDir, relPath, depth, currentDepth = 1, out = []) {
  const { abs } = resolveSafe(rootDir, relPath || '.');
  const entries = readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (e.isSymbolicLink() || e.name === '.git' || e.name === 'node_modules' || e.name.startsWith('.env')) continue;
    const childAbs = join(abs, e.name);
    const childRel = relative(rootDir, childAbs).replace(/\\/g, '/');
    out.push(e.isDirectory() ? `${childRel}/` : childRel);
    if (out.length >= 400) break;
    if (e.isDirectory() && currentDepth < depth) {
      listDirTree(rootDir, childRel, depth, currentDepth + 1, out);
    }
  }
  return out;
}

/** A small path-only index for the optional intelligent context mode. */
export function workspaceSketch(rootDir, limit = 120) {
  if (!rootDir) return [];
  try {
    return listDirTree(rootDir, '.', 2).slice(0, Math.max(1, Math.min(240, limit)));
  } catch {
    return [];
  }
}

const SYMBOL_INDEX_EXTENSIONS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts',
  '.py', '.go', '.rs', '.java', '.cs', '.php', '.rb', '.swift', '.kt',
]);
const SYMBOL_INDEX_IGNORED = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.cache']);
const MAX_SYMBOL_INDEX_FILE_BYTES = 96 * 1024;
const MAX_SYMBOL_INDEX_READ_CHARS = 24 * 1024;

function uniqueIndexValues(values, limit) {
  return [...new Set(values.filter(Boolean))].slice(0, limit);
}

function extractSymbolFacts(source) {
  const symbols = [];
  const imports = [];
  const symbolPatterns = [
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
    /^\s*(?:async\s+def|def|class)\s+([A-Za-z_][\w]*)/gm,
    /^\s*(?:pub\s+)?(?:fn|func|struct|trait|interface|type)\s+([A-Za-z_][\w]*)/gm,
  ];
  for (const pattern of symbolPatterns) {
    for (const match of source.matchAll(pattern)) symbols.push(match[1]);
  }
  const importPatterns = [
    /\b(?:import|export)\s+(?:[^'"\n]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*(?:from|import)\s+([A-Za-z_][\w.]*)/gm,
  ];
  for (const pattern of importPatterns) {
    for (const match of source.matchAll(pattern)) imports.push(match[1]);
  }
  return { symbols: uniqueIndexValues(symbols, 10), imports: uniqueIndexValues(imports, 8) };
}

function collectSymbolIndexFiles(rootDir, dir, files, maxFiles) {
  if (files.length >= maxFiles) return;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (files.length >= maxFiles || entry.isSymbolicLink() || entry.name.startsWith('.env')) continue;
    if (SYMBOL_INDEX_IGNORED.has(entry.name)) continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSymbolIndexFiles(rootDir, abs, files, maxFiles);
      continue;
    }
    if (!SYMBOL_INDEX_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
    try {
      if (statSync(abs).size <= MAX_SYMBOL_INDEX_FILE_BYTES) files.push(abs);
    } catch { /* file disappeared while indexing */ }
  }
}

/**
 * Builds a deliberately small local symbol/import index for smart context.
 * It transmits identifiers and relative paths only, never source text; minimal
 * and targeted modes do not call this function.
 */
export function workspaceSymbolIndex(rootDir, limit = 40) {
  if (!rootDir) return [];
  const maxEntries = Math.max(1, Math.min(80, Number(limit) || 40));
  try {
    const root = resolveSafe(rootDir, '.').abs;
    const candidates = [];
    collectSymbolIndexFiles(root, root, candidates, Math.min(240, maxEntries * 4));
    const entries = [];
    for (const abs of candidates) {
      if (entries.length >= maxEntries) break;
      try {
        const source = readFileSync(abs, 'utf-8').slice(0, MAX_SYMBOL_INDEX_READ_CHARS);
        const facts = extractSymbolFacts(source);
        if (!facts.symbols.length && !facts.imports.length) continue;
        entries.push({ path: relative(root, abs).replace(/\\/g, '/'), ...facts });
      } catch { /* unreadable/binary source files do not block the task */ }
    }
    return entries;
  } catch {
    return [];
  }
}

/** Formats an already bounded symbol index without ever including source code. */
export function formatWorkspaceSymbolIndex(entries, maxChars = 6_000) {
  const lines = [];
  let used = 0;
  for (const entry of entries || []) {
    const sections = [];
    if (entry?.symbols?.length) sections.push(`symboles : ${entry.symbols.join(', ')}`);
    if (entry?.imports?.length) sections.push(`imports : ${entry.imports.join(', ')}`);
    if (!sections.length || !entry?.path) continue;
    const line = `${entry.path} — ${sections.join(' ; ')}`;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join('\n');
}

function searchInWorkspace(rootDir, query, subPath = '.', maxResults = 50) {
  const { abs } = resolveSafe(rootDir, subPath || '.');
  const needle = String(query).toLowerCase();
  const hits = [];
  const walk = (dir) => {
    if (hits.length >= maxResults) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (hits.length >= maxResults) break;
      if (e.isSymbolicLink() || e.name === '.git' || e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.env')) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      try {
        if (statSync(full).size > 512 * 1024) continue;
        const lines = readFileSync(full, 'utf-8').split(/\r?\n/);
        const rel = relative(rootDir, full).replace(/\\/g, '/');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line.toLowerCase().includes(needle)) {
            hits.push(`${rel}:${i + 1}: ${line.slice(0, 220)}`);
            if (hits.length >= maxResults) break;
          }
        }
      } catch { /* ignore binary/unreadable */ }
    }
  };
  walk(abs);
  return hits.length ? hits.join('\n') : 'Aucun résultat.';
}

export function executeClientTool(rootDir, call, writtenSet) {
  const args = call?.arguments ?? {};
  try {
    switch (call.name) {
      case 'list_directory': {
        const depth = Math.max(1, Math.min(3, Number(args.depth ?? 1)));
        const items = listDirTree(rootDir, args.path ?? '.', depth);
        return { output: items.join('\n') || '(dossier vide)', isError: false };
      }
      case 'read_file': {
        const { abs } = resolveSafe(rootDir, args.path);
        if (statSync(abs).size > 512 * 1024) return { output: 'Fichier trop volumineux : utilise search_files ou une plage ciblée.', isError: true };
        const lines = readFileSync(abs, 'utf-8').split(/\r?\n/);
        const start = Math.max(1, Number(args.start_line ?? 1));
        const end = Math.min(lines.length, Number(args.end_line ?? lines.length), start + 799);
        const numbered = [];
        for (let i = start; i <= end; i++) numbered.push(`${i}: ${lines[i - 1]}`);
        return { output: numbered.join('\n'), isError: false };
      }
      case 'search_files': {
        const max = Math.max(1, Math.min(100, Number(args.max_results ?? 50)));
        return { output: searchInWorkspace(rootDir, String(args.query ?? ''), args.path ?? '.', max), isError: false };
      }
      case 'write_file': {
        const { rel, abs } = resolveSafe(rootDir, args.path);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, String(args.content ?? ''), 'utf-8');
        writtenSet?.add(rel);
        return { output: `Fichier écrit : ${rel}`, isError: false };
      }
      case 'edit_file': {
        const { rel, abs } = resolveSafe(rootDir, args.path);
        const cur = readFileSync(abs, 'utf-8');
        const oldT = String(args.old_text ?? '');
        const newT = String(args.new_text ?? '');
        if (!oldT || !cur.includes(oldT)) {
          return { output: `old_text introuvable dans ${rel}`, isError: true };
        }
        const next = args.replace_all ? cur.split(oldT).join(newT) : cur.replace(oldT, newT);
        writeFileSync(abs, next, 'utf-8');
        writtenSet?.add(rel);
        return { output: `Fichier modifié : ${rel}`, isError: false };
      }
      default:
        return { output: `Outil non supporté : ${call.name}`, isError: true };
    }
  } catch (e) {
    return { output: String(e?.message ?? e), isError: true };
  }
}

/**
 * Keeps provider-reported usage separate from our local estimate. We never
 * synthesise a billable count when the provider omitted a field.
 */
export function normalizeProviderTokenUsage(usage) {
  if (!usage || typeof usage !== 'object') return null;
  const value = (keys) => {
    for (const key of keys) {
      const candidate = Number(usage[key]);
      if (Number.isFinite(candidate) && candidate >= 0) return candidate;
    }
    return undefined;
  };
  const inputTokens = value(['input_tokens', 'prompt_tokens', 'inputTokens', 'promptTokenCount']);
  const outputTokens = value(['output_tokens', 'completion_tokens', 'outputTokens', 'candidatesTokenCount']);
  const totalTokens = value(['total_tokens', 'totalTokens', 'totalTokenCount']);
  const reasoningTokens = value(['reasoning_tokens', 'reasoningTokens', 'reasoningTokenCount']);
  if ([inputTokens, outputTokens, totalTokens, reasoningTokens].every((item) => item === undefined)) return null;
  return {
    source: 'provider',
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
  };
}

/** A local prompt-only estimate before sending, plus provider usage after it responds. */
export function tokenMeasurementForPrompt(prompt, usage) {
  return {
    localPromptEstimateTokens: estimateTokens(prompt),
    providerUsage: normalizeProviderTokenUsage(usage),
  };
}

const DEFAULT_STREAM_TIMEOUT_MS = 120_000;
export const DEFAULT_TOOLS_STREAM_TIMEOUT_MS = 240_000;

function normalizeApiToolCall(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const callId = raw.callId ?? raw.call_id;
  const name = raw.name;
  if (typeof callId !== 'string' || !callId || typeof name !== 'string' || !name) return null;
  let args = raw.arguments ?? {};
  let argsError = null;
  if (typeof args === 'string') {
    try { args = args.trim() ? JSON.parse(args) : {}; }
    catch { argsError = 'Arguments JSON invalides.'; args = {}; }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    argsError ??= 'Les arguments doivent être un objet JSON.';
    args = {};
  }
  const call = { callId, name, arguments: args };
  if (argsError) call.argsError = argsError;
  return call;
}

function extractApiToolCalls(message) {
  const list = message?.toolCalls;
  return Array.isArray(list) ? list.map(normalizeApiToolCall).filter(Boolean) : [];
}

async function cancelChatStreamBestEffort(base, apiKey, chatId) {
  if (!chatId || !apiKey) return;
  try {
    await fetch(`${base}/chats/${encodeURIComponent(chatId)}/stream/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch { /* best-effort server cancel */ }
}

export async function streamGeneration({
  state,
  model,
  agentMap,
  instructions,
  alwaysSendInstructions = false,
  prompt,
  chatId: existingChatId,
  preserveChat = false,
  projectId,
  fileIds = [],
  clientTools = [],
  executeToolCall = null,
  returnToolCalls = false,
  maxToolTurns = 12,
  enableWebSearch,
  enableCanvas,
  enableImageGen,
  imageGenerationModel,
  requireImageModel = false,
  reasoningEffort,
  syncReasoning = false,
  promptCompression = null,
  signal,
  timeoutMs,
  onText,
  onReasoning,
  onChatId,
  onToolCall,
  onWebSearch,
  onImageGenerated,
  onCanvasDocument,
  onCanvasProgress,
}) {
  assertModelNotDenied(model, state);
  const base = OFFICIAL_API_BASE_URL;
  let apiKey = await resolveAuthToken(state);
  if (!apiKey) throw new Error('Aucune clé API / session France Student enregistrée.');
  const agentId = agentMap?.get(model);
  const attachedFileIds = Array.isArray(fileIds) ? fileIds.map((f) => String(f || '').trim()).filter(Boolean) : [];
  const localPromptEstimateTokens = estimateTokens(prompt);
  let activeChatId = existingChatId ?? null;
  const effectiveWebSearch = typeof enableWebSearch === 'boolean'
    ? enableWebSearch
    : (state?.enableWebSearch !== undefined ? Boolean(state.enableWebSearch) : undefined);
  const effectiveCanvas = typeof enableCanvas === 'boolean' ? enableCanvas : false;
  const effectiveImageGen = typeof enableImageGen === 'boolean' ? enableImageGen : undefined;

  const effectiveTimeoutMs = Math.max(
    10_000,
    Number(timeoutMs) || (Array.isArray(clientTools) && clientTools.length ? DEFAULT_TOOLS_STREAM_TIMEOUT_MS : DEFAULT_STREAM_TIMEOUT_MS)
  );
  const timeoutCtrl = new AbortController();
  let timeoutTimer = null;
  const refreshTimeout = () => {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    timeoutTimer = setTimeout(() => {
      const err = new Error(`Délai dépassé (${Math.round(effectiveTimeoutMs / 1000)}s).`);
      err.retryable = true;
      timeoutCtrl.abort(err);
    }, effectiveTimeoutMs);
  };
  refreshTimeout();
  const onParentAbort = () => {
    timeoutCtrl.abort(new Error('Annulé.'));
    if (activeChatId) void cancelChatStreamBestEffort(base, apiKey, activeChatId);
  };
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutTimer);
      throw new Error('Annulé.');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const effectiveSignal = timeoutCtrl.signal;

  const eff = resolveEffectiveReasoningEffort(reasoningEffort ?? state?.reasoningEffort, {
    promptText: prompt,
    routingProfile: state?.routingProfile || 'auto',
    model,
  });
  const apiEffort = eff === 'max' ? 'high' : (eff === 'deep' ? 'medium' : 'low');

  const runOpenAiResponses = async () => {
    const body = {
      model,
      instructions,
      stream: true,
      input: [{ role: 'user', content: [{ type: 'input_text', text: prompt }] }],
    };
    if (state.showReasoning !== false && (eff !== 'standard' || state?.quotaSaver === false)) {
      body.reasoning = { effort: apiEffort, summary: 'auto' };
    }
    if (effectiveWebSearch === true) body.tools = [{ type: 'web_search' }];
    const doResponses = (token) => fetch(base + '/v1/responses', {
      method: 'POST',
      signal: effectiveSignal,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
    });
    let res = await doResponses(apiKey);
    if (res.status === 401) {
      await res.body?.cancel?.().catch(() => {});
      const refreshed = await resolveAuthToken(state, { forceRefresh: true }).catch(() => null);
      if (refreshed && refreshed !== apiKey) {
        apiKey = refreshed;
        res = await doResponses(apiKey);
      }
    }
    if (!res.ok || !res.body) {
      const txt = (await res.text().catch(() => '')).slice(0, 220);
      throw providerFailure({ message: txt }, `HTTP ${res.status}${txt ? ' — ' + txt : ''}`, { status: res.status });
    }
    let text = '';
    let usage = null;
    for await (const ev of readSse(res.body)) {
      refreshTimeout();
      if (ev?.type === 'response.output_text.delta') {
        const d = ev.delta ?? '';
        text += d;
        onText?.(d);
      } else if (ev?.type === 'response.reasoning_summary_text.delta') {
        onReasoning?.(ev.delta ?? '');
      } else if (ev?.type === 'response.output_refusal.delta' || ev?.type === 'response.refusal.delta') {
        throw providerFailure(ev, MISSING_REFUSAL_REASON);
      } else if (ev?.type === 'response.completed') {
        usage = ev.response?.usage ?? null;
      } else if (ev?.type === 'response.failed' || ev?.type === 'error') {
        throw providerFailure(ev, 'Échec de génération.');
      }
    }
    const refusal = refusalReasonFromText(text, { allowArtifacts: effectiveCanvas });
    if (refusal) throw new ModelRefusalError(refusal);
    return {
      text,
      usage,
      written: [],
      triggeredCapabilities: { webSearch: Boolean(effectiveWebSearch), canvas: effectiveCanvas, imageGen: Boolean(effectiveImageGen) },
      tokenMeasurement: tokenMeasurementForPrompt(prompt, usage),
    };
  };

  // Mode strictement sans écriture ni clientTools : uniquement des phrases normales.
  const runChatStream = async (id, chatIdToUse) => {
    let chatId = chatIdToUse ?? null;
    activeChatId = chatId;
    const toolsList = Array.isArray(clientTools) && clientTools.length && (typeof executeToolCall === 'function' || returnToolCalls)
      ? [...clientTools]
      : [];
    let lastNonEmptyTurnText = '';
    let combinedText = '';
    let aggregateUsage = null;
    let toolTurns = 0;
    const filesRead = new Set();
    let lastRead = '';
    let edited = false;
    const webSearchSources = [];
    const webSearchQueries = [];
    const generatedImages = [];
    const canvasDocuments = [];
    const seenSourceUrls = new Set();
    const seenCanvasIds = new Set();

    const recordCanvasDoc = (rawId, toolName, argsObj) => {
      if (!argsObj || typeof argsObj !== 'object') return;
      const content = String(argsObj.content ?? argsObj.code ?? argsObj.text ?? argsObj.new_content ?? '').trim();
      if (!content) return;
      const key = String(rawId || `${toolName}:${argsObj.title || ''}:${content.length}`);
      if (seenCanvasIds.has(key)) return;
      seenCanvasIds.add(key);
      const rawKind = String(argsObj.kind ?? argsObj.language ?? argsObj.type ?? '').trim().toLowerCase();
      const lang = rawKind === 'code'
        ? String(argsObj.language || '').trim().toLowerCase() || (content.startsWith('<!DOCTYPE') || content.startsWith('<html') ? 'html' : 'txt')
        : (rawKind || (content.startsWith('<!DOCTYPE') || content.startsWith('<html') ? 'html' : (content.startsWith('<svg') ? 'svg' : 'md')));
      const doc = {
        id: String(rawId || `doc-${canvasDocuments.length + 1}`),
        tool: String(toolName || 'createDocument'),
        title: String(argsObj.title || argsObj.name || 'Document Canvas').slice(0, 120),
        kind: lang,
        content,
      };
      canvasDocuments.push(doc);
      onCanvasDocument?.(doc);
    };

    // Sync native France Student documentToolsEnabled (Canvas) / imageGenerationToolEnabled / imageGenerationModel / gptReasoning when requested.
    const wantGptReasoning = syncReasoning === true && !isQuotaExemptModel(model) && detectModelProvider(model) === 'openai'
      ? apiEffort
      : null;
    if (typeof enableCanvas === 'boolean' || typeof enableImageGen === 'boolean' || imageGenerationModel || wantGptReasoning || promptCompression) {
      const capabilities = await syncNativeCapabilities(state, {
        enableCanvas: typeof enableCanvas === 'boolean' ? enableCanvas : null,
        enableImageGen: typeof enableImageGen === 'boolean' ? enableImageGen : null,
        imageGenerationModel: typeof imageGenerationModel === 'string' ? imageGenerationModel : null,
        gptReasoning: wantGptReasoning,
        promptCompression,
      }).catch((error) => ({ error: error.message }));
      if (requireImageModel && (capabilities?.error || capabilities?.current?.imageGenerationModel !== imageGenerationModel)) {
        throw new Error('France Student n’a pas confirmé le modèle de génération choisi.');
      }
    }

    const addUsage = (tu) => {
      if (!tu) return;
      const inT = tu.promptTokenCount ?? tu.input_tokens;
      const outT = tu.candidatesTokenCount ?? tu.output_tokens;
      const totT = tu.totalTokenCount ?? tu.total_tokens;
      const reasT = tu.reasoningTokenCount ?? tu.reasoning_tokens;
      if (inT == null && outT == null && totT == null) return;
      aggregateUsage ??= {};
      for (const [key, count] of Object.entries({ input_tokens: inT, output_tokens: outT, total_tokens: totT, reasoning_tokens: reasT })) {
        if (typeof count === 'number') aggregateUsage[key] = (aggregateUsage[key] ?? 0) + count;
      }
    };

    const consumeTurn = async (res, turn = { text: '', toolCalls: [] }, allowResume = true) => {
      if (!res.ok || !res.body) {
        const txt = (await res.text().catch(() => '')).slice(0, 600);
        const fail = providerFailure({ message: txt }, `HTTP ${res.status}${txt ? ' — ' + txt : ''}`, { status: res.status, chatId });
        if (isInvalidThinkingSignatureError(txt)) {
          fail.invalidThinkingSignature = true;
          fail.noResume = true;
          fail.retryable = true;
        } else if (res.status === 400 && /client tools are not supported/i.test(txt)) {
          fail.clientToolsUnsupported = true;
          fail.retryable = true;
        } else if (res.status === 403 && /client[_ ]?tools|2026_11_client_tools/i.test(txt)) {
          fail.clientToolsAccountDisabled = true;
          fail.retryable = true;
        }
        throw fail;
      }
      const ct = String(res.headers?.get?.('content-type') ?? '');
      if (/application\/json/i.test(ct)) {
        const data = await res.json();
        const cid = data?.chat_id ?? data?.chatId;
        if (cid) {
          chatId = cid;
          activeChatId = cid;
          onChatId?.(cid);
        }
        const msg = data?.message ?? data;
        const refusal = refusalReasonFromEvent(data);
        if (refusal) throw new ModelRefusalError(refusal, { chatId });
        if (typeof msg?.reasoning === 'string' && msg.reasoning) onReasoning?.(msg.reasoning);
        if (typeof msg?.content === 'string' && msg.content) {
          turn.text += msg.content;
          combinedText += (combinedText ? '\n' : '') + msg.content;
          onText?.(msg.content);
        }
        turn.toolCalls = extractApiToolCalls(msg);
        addUsage(msg?.tokenUsage ?? data?.response?.usage ?? data?.usage);
        if (turn.text.trim()) lastNonEmptyTurnText = turn.text;
        return turn;
      }
      let lastEventId;
      let completed = false;
      try {
        for await (const frame of readSseFrames(res.body)) {
          refreshTimeout();
          if (frame.id) lastEventId = frame.id;
          const ev = frame.event;
          if (ev?.type === 'stream.open' && ev.chat_id) {
            chatId = ev.chat_id;
            activeChatId = chatId;
            onChatId?.(chatId);
          } else if (ev?.type === 'response.output_text.delta') {
            const d = ev.delta ?? '';
            turn.text += d;
            combinedText += d;
            onText?.(d);
          } else if (ev?.type === 'response.output_text.done' && !turn.text && ev.text) {
            turn.text += ev.text;
            combinedText += ev.text;
            onText?.(ev.text);
          } else if (ev?.type === 'response.function_call_arguments.delta') {
            const d = ev.delta ?? '';
            if (d) onCanvasProgress?.(d.length);
          } else if (ev?.type === 'response.output_item.done' && ev.item?.type === 'function_call') {
            const fnName = String(ev.item.name || '');
            if (/^(?:createDocument|updateDocument|editDocument|create_artifact)$/i.test(fnName)) {
              let parsedArgs = ev.item.arguments;
              if (typeof parsedArgs === 'string') {
                try { parsedArgs = JSON.parse(parsedArgs); } catch { parsedArgs = null; }
              }
              if (parsedArgs) recordCanvasDoc(ev.item.call_id || ev.item.id, fnName, parsedArgs);
            }
          } else if (ev?.type === 'response.web_search_call.searching' || ev?.type === 'response.web_search_call.in_progress') {
            onWebSearch?.({ status: 'searching' });
          } else if (ev?.type === 'response.output_item.done' && ev.item?.type === 'web_search_call') {
            const act = ev.item.action || {};
            const qs = [...(Array.isArray(act.queries) ? act.queries : []), ...(act.query ? [act.query] : [])].filter(Boolean);
            for (const q of qs) if (!webSearchQueries.includes(q)) webSearchQueries.push(q);
            for (const src of act.sources || []) {
              const url = String(src?.url || '').trim();
              if (url && !seenSourceUrls.has(url)) {
                seenSourceUrls.add(url);
                webSearchSources.push({ title: String(src?.title || url).slice(0, 140), url });
              }
            }
            onWebSearch?.({ status: ev.item.status || 'completed', queries: qs, sourcesCount: webSearchSources.length });
          } else if (ev?.type === 'response.output_item.done' && ev.item?.type === 'image_generation_call') {
            const img = {
              id: ev.item.id,
              status: ev.item.status || 'completed',
              revisedPrompt: ev.item.revised_prompt || '',
              resultAvailable: Boolean(ev.item.result_available),
              model: imageGenerationModel || null,
            };
            generatedImages.push(img);
            onImageGenerated?.(img);
          } else if (
            ev?.type === 'response.reasoning_summary_text.delta' ||
            ev?.type === 'response.reasoning.delta' ||
            ev?.type === 'reasoning.delta' ||
            ev?.type === 'thinking.delta'
          ) {
            onReasoning?.(ev.delta ?? ev.text ?? '');
          } else if (ev?.type === 'completed' || ev?.type === 'response.completed' || ev?.type === 'stream.completed') {
            const refusal = refusalReasonFromEvent(ev);
            if (refusal) throw new ModelRefusalError(refusal, { chatId });
            completed = true;
            const completedMsgId = ev.message?.id || null;
            if (typeof ev.message?.reasoning === 'string' && ev.message.reasoning) {
              onReasoning?.(ev.message.reasoning);
            }
            if (!turn.text && ev.message?.content) {
              turn.text = String(ev.message.content);
              combinedText += (combinedText ? '\n' : '') + turn.text;
            }
            // Attach messageId & official image download path to generated images
            if (completedMsgId && generatedImages.length) {
              for (const gi of generatedImages) {
                if (!gi.messageId) gi.messageId = completedMsgId;
                if (!gi.chatId && chatId) gi.chatId = chatId;
                if (gi.id && chatId && !gi.apiPath) {
                  gi.apiPath = `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(completedMsgId)}/images/${encodeURIComponent(gi.id)}`;
                }
              }
            }
            // Also inspect completed message parts for any Canvas createDocument / updateDocument or image payload
            if (Array.isArray(ev.message?.parts)) {
              for (const part of ev.message.parts) {
                const fnName = String(part?.toolName || part?.name || '');
                if (/^(?:createDocument|updateDocument|editDocument|create_artifact)$/i.test(fnName)) {
                  const argsObj = part?.input || part?.args || part?.arguments || part?.result || null;
                  if (argsObj && typeof argsObj === 'object') {
                    recordCanvasDoc(part.toolCallId || part.id, fnName, argsObj);
                  }
                } else if (part?.type === 'tool-imageGeneration' && part?.output?.id) {
                  const realId = String(part.output.id).trim();
                  const callId = String(part.toolCallId || '').trim();
                  const apiUrl = part.output.url || part.output.contentUrl || (chatId && completedMsgId ? `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(completedMsgId)}/images/${encodeURIComponent(realId)}` : null);
                  const existing = generatedImages.find((g) => (callId && g.id === callId) || g.id === realId);
                  if (existing) {
                    existing.toolCallId = existing.toolCallId || callId || null;
                    existing.id = realId;
                    existing.messageId = completedMsgId || existing.messageId;
                    existing.chatId = chatId || existing.chatId;
                    if (apiUrl) existing.apiPath = apiUrl;
                    if (part.output.revisedPrompt) existing.revisedPrompt = part.output.revisedPrompt;
                  } else if (realId) {
                    const imgObj = {
                      id: realId,
                      toolCallId: callId || null,
                      chatId: chatId || null,
                      messageId: completedMsgId,
                      status: 'completed',
                      revisedPrompt: part.output.revisedPrompt || part.input?.revisedPrompt || '',
                      resultAvailable: true,
                      model: imageGenerationModel || null,
                      ...(apiUrl ? { apiPath: apiUrl } : {}),
                    };
                    generatedImages.push(imgObj);
                    onImageGenerated?.(imgObj);
                  }
                } else if (part?.type === 'image' || part?.imageId || part?.image_id) {
                  const imgId = String(part.imageId || part.image_id || part.id || '').trim();
                  if (imgId && !generatedImages.some((g) => g.id === imgId)) {
                    const imgObj = {
                      id: imgId,
                      chatId: chatId || null,
                      messageId: completedMsgId,
                      status: 'completed',
                      revisedPrompt: part.revisedPrompt || part.revised_prompt || '',
                      resultAvailable: true,
                      model: imageGenerationModel || null,
                      ...(chatId && completedMsgId ? { apiPath: `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(completedMsgId)}/images/${encodeURIComponent(imgId)}` } : {}),
                    };
                    generatedImages.push(imgObj);
                    onImageGenerated?.(imgObj);
                  }
                }
              }
            }
            turn.toolCalls = extractApiToolCalls(ev.message);
            addUsage(ev.message?.tokenUsage ?? ev.response?.usage ?? ev.usage);
          } else if (ev?.type === 'response.output_refusal.delta' || ev?.type === 'response.refusal.delta') {
            throw providerFailure(ev, MISSING_REFUSAL_REASON, { chatId });
          } else if (ev?.type === 'error' || ev?.type === 'response.failed') {
            const error = providerFailure(ev, 'Échec de génération.', { chatId });
            if (isInvalidThinkingSignatureError(error)) {
              error.invalidThinkingSignature = true;
              error.retryable = true;
            }
            error.noResume = true;
            throw error;
          } else if (ev?.type === 'cancelled') {
            const error = new Error('Génération annulée.');
            error.noResume = true;
            throw error;
          }
        }
      } catch (error) {
        if (allowResume && !error?.noResume && chatId && lastEventId && !effectiveSignal.aborted) {
          const resumed = await resumeChatStream(state, chatId, lastEventId, effectiveSignal);
          return consumeTurn(resumed, turn, false);
        }
        throw error;
      }
      if (!completed) {
        const error = new Error('Flux SSE interrompu avant la fin.');
        if (allowResume && chatId && lastEventId && !effectiveSignal.aborted) {
          const resumed = await resumeChatStream(state, chatId, lastEventId, effectiveSignal);
          return consumeTurn(resumed, turn, false);
        }
        throw error;
      }
      if (turn.text.trim()) lastNonEmptyTurnText = turn.text;
      return turn;
    };

    const clientIdentity = buildClientIdentityHeaders(state, { forClientTools: toolsList.length > 0 });
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...clientIdentity.headers,
    };

    const continuing = Boolean(chatId);
    // Keep prompt clean & natural (no heavy robotic boilerplate that causes refusals or "non distribué").
    // When alwaysSendInstructions is true (explicit Agent profiles / Orchestre), put system instructions first and always include them even when continuing without tools.
    const cleanInstr = String(instructions || '').trim();
    const initialContent = cleanInstr
      ? (alwaysSendInstructions ? `${cleanInstr}\n\n---\n\n${prompt}` : `${prompt}\n\n(${cleanInstr})`)
      : prompt;
    const firstPayload = continuing
      ? {
        content: (toolsList.length || alwaysSendInstructions) ? initialContent : prompt,
        agentId: id,
        enableCanvas: effectiveCanvas,
        ...(effectiveWebSearch !== undefined ? { enableWebSearch: effectiveWebSearch } : {}),
        ...(toolsList.length ? { clientTools: toolsList } : {}),
        ...(attachedFileIds.length ? { files: attachedFileIds } : {}),
      }
      : {
        agentId: id,
        enableCanvas: effectiveCanvas,
        ...(effectiveWebSearch !== undefined ? { enableWebSearch: effectiveWebSearch } : {}),
        initialContent,
        ...(projectId ? { projectId } : {}),
        ...(toolsList.length ? { clientTools: toolsList } : {}),
        ...(attachedFileIds.length ? { files: attachedFileIds } : {}),
      };

    const ensureFreshToken = async () => {
      if (webAccessCache.token && webAccessCache.expiresAtMs - Date.now() <= TOKEN_REFRESH_MARGIN_MS) {
        const refreshed = await resolveAuthToken(state, { forceRefresh: true }).catch(() => null);
        if (refreshed) {
          apiKey = refreshed;
          headers.Authorization = `Bearer ${apiKey}`;
        }
      }
    };

    const postChat = async (url, payload) => {
      await ensureFreshToken();
      let res = await fetch(url, {
        method: 'POST',
        signal: effectiveSignal,
        headers,
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        await res.body?.cancel?.().catch(() => {});
        const refreshed = await resolveAuthToken(state, { forceRefresh: true }).catch(() => null);
        if (refreshed && refreshed !== apiKey) {
          apiKey = refreshed;
          headers.Authorization = `Bearer ${apiKey}`;
          res = await fetch(url, {
            method: 'POST',
            signal: effectiveSignal,
            headers,
            body: JSON.stringify(payload),
          });
        }
        // If still 401 and multi-account failover has a healthy backup account, switch seamlessly (only on new stream)
        if (res.status === 401 && url.endsWith('/chats/stream')) {
          const failover = tryFailoverAccount(state, { reason: 'auth_401' });
          if (failover.switched) {
            await res.body?.cancel?.().catch(() => {});
            const nextToken = await resolveAuthToken(state, { forceRefresh: true }).catch(() => null);
            if (nextToken) {
              apiKey = nextToken;
              headers.Authorization = `Bearer ${apiKey}`;
              res = await fetch(url, {
                method: 'POST',
                signal: effectiveSignal,
                headers,
                body: JSON.stringify(payload),
              });
            }
          }
        }
      }
      return res;
    };

    let turn = await consumeTurn(await postChat(base + (continuing ? `/chats/${chatId}` : '/chats/stream'), firstPayload));

    while (!returnToolCalls && typeof executeToolCall === 'function' && turn.toolCalls?.length && toolsList.length && toolTurns < maxToolTurns && !effectiveSignal.aborted) {
      toolTurns += 1;
      const rawResults = [];
      for (const call of turn.toolCalls.slice(0, 32)) {
        if (effectiveSignal.aborted) break;
        onToolCall?.({ turn: toolTurns, name: call.name, args: call.arguments });
        refreshTimeout();
        const result = toolsList.includes(call.name)
          ? await executeToolCall(call)
          : { output: `Outil non autorisé : ${call.name}`, isError: true };
        if (!result?.isError && ['edit_file', 'write_file'].includes(call.name)) edited = true;
        if (!result?.isError && call.name === 'read_file' && typeof call.arguments?.path === 'string') {
          const path = call.arguments.path;
          filesRead.add(path);
          const line = Array.from(String(result?.output ?? '').matchAll(/^(\d+)\t/gm)).at(-1)?.[1];
          if (line) lastRead = `${path}:${line}`;
        }
        refreshTimeout();
        rawResults.push({
          callId: call.callId,
          output: String(result?.output ?? ''),
          ...(result?.isError ? { isError: true } : {}),
        });
      }
      if (!rawResults.length || !chatId) break;
      const toolResults = fitToolOutputs(rawResults);
      turn = await consumeTurn(await postChat(`${base}/chats/${encodeURIComponent(chatId)}`, { toolResults, clientTools: toolsList }));
    }

    let finalText = toolTurns > 0 ? (lastNonEmptyTurnText || combinedText) : combinedText;
    // Append complete copyable code blocks from native France Student Canvas documents (createDocument / updateDocument).
    if (canvasDocuments.length) {
      const blocks = [];
      for (const doc of canvasDocuments) {
        if (!finalText.includes(doc.content.slice(0, 80))) {
          const fence = doc.kind === 'markdown' ? 'md' : (doc.kind || '');
          blocks.push(`### Canvas : ${doc.title}\n\`\`\`${fence}\n${doc.content}\n\`\`\``);
        }
      }
      if (blocks.length) {
        finalText = finalText.trim() ? `${finalText.trim()}\n\n${blocks.join('\n\n')}` : blocks.join('\n\n');
      }
    }
    const budgetUsed = !returnToolCalls && toolTurns > 0 && toolTurns >= maxToolTurns;
    const toolLimitReached = Boolean(budgetUsed && turn.toolCalls?.length);
    const includeResume = toolLimitReached || (budgetUsed && toolsList.includes('edit_file') && !edited);
    const returnedToolCalls = returnToolCalls && Array.isArray(turn.toolCalls) ? turn.toolCalls : [];
    if (!toolTurns && !returnedToolCalls.length) {
      const refusal = refusalReasonFromText(finalText, { allowArtifacts: effectiveCanvas || canvasDocuments.length > 0 });
      if (refusal) throw new ModelRefusalError(refusal, { chatId });
    }

    return {
      text: finalText,
      toolCalls: returnedToolCalls,
      usage: aggregateUsage,
      written: [],
      toolTurns,
      ...(includeResume ? {
        toolLimitReached, filesRead: [...filesRead],
        nextHint: [lastRead && `Dernière ligne lue : ${lastRead}.`, toolLimitReached ? `Action interrompue : ${turn.toolCalls[0].name}. Vérifier l’état du projet avant de reprendre.` : 'Budget utilisé sans écriture. Vérifier si une modification reste nécessaire.'].filter(Boolean).join(' '),
      } : {}),
      chatId,
      webSearchSources,
      webSearchQueries,
      generatedImages,
      canvasDocuments,
      triggeredCapabilities: {
        webSearch: Boolean(effectiveWebSearch),
        canvas: effectiveCanvas || canvasDocuments.length > 0,
        imageGen: Boolean(effectiveImageGen),
      },
      tokenMeasurement: {
        localPromptEstimateTokens,
        providerUsage: normalizeProviderTokenUsage(aggregateUsage),
      },
    };
  };

  const tryChatCleanly = async (id, chatId) => {
    try {
      return await runChatStream(id, chatId);
    } catch (e) {
      const status = Number(e?.status ?? 0);
      const isThinkingSig = Boolean(e?.invalidThinkingSignature) || isInvalidThinkingSignatureError(e);
      if (!preserveChat && chatId && !effectiveSignal.aborted && isThinkingSig) {
        logEvent('warn', 'core', 'stream.thinking_signature_reset', `Session ${chatId} réinitialisée automatiquement (signature thinking expirée, ${model}).`, { model, chatId, status: status || 400 });
        return await runChatStream(id, undefined);
      }
      if (!preserveChat && chatId && !effectiveSignal.aborted && !(e instanceof ModelRefusalError) && !e?.clientToolsUnsupported && !e?.clientToolsAccountDisabled && (status === 400 || status === 404 || status === 410 || status >= 500)) {
        logEvent('warn', 'core', 'chat.reset_on_error', `Session ${chatId} réinitialisée après erreur HTTP ${status || '?'} (${model}).`, { model, chatId, status });
        return await runChatStream(id, undefined);
      }
      throw e;
    }
  };

  try {
    if ((projectId || preserveChat) && (agentId === undefined || agentId === null)) {
      throw new Error('Ce modèle ne dispose pas d’un agent France Student pour cette conversation ou ce projet.');
    }
    if (attachedFileIds.length && (agentId === undefined || agentId === null)) {
      // /v1/responses ne sait pas lire les fichiers /filesv2 : on force /chats/stream.
      const fallbackId = agentMap?.size ? agentMap.values().next().value : undefined;
      if (fallbackId === undefined || fallbackId === null) {
        throw new Error(`Pièces jointes impossibles avec ${model} : aucun agent France Student disponible pour /chats/stream.`);
      }
      logEvent('info', 'core', 'stream.files_force_chat', `${attachedFileIds.length} fichier(s) joint(s) : passage forcé par /chats/stream (${model}).`, { model, files: attachedFileIds.length });
      return await tryChatCleanly(fallbackId, existingChatId);
    }
    if (agentId !== undefined && agentId !== null) {
      return await tryChatCleanly(agentId, existingChatId);
    }
    try {
      return await runOpenAiResponses();
    } catch (e) {
      if (e?.status === 401 && agentMap?.size) {
        const fallbackId = agentMap.values().next().value;
        return await tryChatCleanly(fallbackId, existingChatId);
      }
      throw e;
    }
  } finally {
    clearTimeout(timeoutTimer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

export function pickFallbackModel({
  current,
  reason = '',
  startTier = 'medium',
  tried = new Set(),
  skippedQuota = new Set(),
  rankedAll = [],
  state = null,
  onlyExempt = false,
  sawQuotaExhausted = false,
  metaMap = null,
} = {}) {
  const restrictExempt = onlyExempt || sawQuotaExhausted || isQuotaExhaustedError(reason);
  const untried = (rankedAll || []).filter((c) => (
    !tried.has(c) &&
    !skippedQuota.has(c) &&
    getModelPolicy(c, state) !== 'deny' &&
    (!restrictExempt || isQuotaExemptModel(c, metaMap?.get?.(c) || null))
  ));
  if (!untried.length) return null;
  const ready = untried.filter((c) => !isModelOnCooldown(c));
  const pool = ready.length ? ready : untried;

  if (isQuotaExhaustedError(reason) || restrictExempt) {
    const exempt = pool.find((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null));
    if (exempt) return exempt;
  }

  const tierOf = (id) => classifyTier(id, state, metaMap?.get?.(id) || null);
  const curProv = current ? detectModelProvider(current, metaMap?.get?.(current) || null) : null;
  const isUpstreamOutage = /502|503|504|BAD_GATEWAY|no responses upstream has available capacity|rate_limit_error|TOO_MANY_REQUESTS|\b429\b/i.test(String(reason));
  const preferOtherProvider = (list) => {
    if (!list.length) return null;
    if (curProv && isUpstreamOutage) {
      const alt = list.find((id) => detectModelProvider(id, metaMap?.get?.(id) || null) !== curProv);
      if (alt) return alt;
    }
    if (curProv) {
      const alt = list.find((id) => detectModelProvider(id, metaMap?.get?.(id) || null) !== curProv);
      if (alt) return alt;
    }
    return list[0];
  };

  if (startTier === 'light') {
    const lightPool = pool.filter((id) => tierOf(id) === 'light');
    if (lightPool.length) return preferOtherProvider(lightPool);
    const medPool = pool.filter((id) => tierOf(id) === 'medium');
    if (medPool.length) return preferOtherProvider(medPool);
    // Bounded fallback: never jump from light directly to heavy (Opus / Fable / Astra).
    return null;
  }

  const economyGuard = state?.opusEconomyGuard !== false;
  const sortHeavyEcoFirst = (list) => [...list].sort((a, b) => {
    const aExp = isExpensiveClaudeModel(a) ? 1 : 0;
    const bExp = isExpensiveClaudeModel(b) ? 1 : 0;
    if (economyGuard && aExp !== bExp) return aExp - bExp;
    return 0;
  });

  if (startTier === 'medium') {
    const medPool = pool.filter((id) => tierOf(id) === 'medium');
    if (medPool.length) return preferOtherProvider(medPool);
    const lightPool = pool.filter((id) => tierOf(id) === 'light');
    const heavyPool = sortHeavyEcoFirst(pool.filter((id) => tierOf(id) === 'heavy' && !/fable/i.test(id)));
    if (isUpstreamOutage) {
      if (lightPool.length) return preferOtherProvider(lightPool);
      if (heavyPool.length) return heavyPool[0];
    } else {
      if (heavyPool.length) return heavyPool[0];
      if (lightPool.length) return preferOtherProvider(lightPool);
    }
    return null;
  }

  // startTier === 'heavy'
  const heavyPool = sortHeavyEcoFirst(pool.filter((id) => tierOf(id) === 'heavy'));
  if (heavyPool.length) return preferOtherProvider(heavyPool);
  const medPool = pool.filter((id) => tierOf(id) === 'medium');
  if (medPool.length) return preferOtherProvider(medPool);
  const lightPool = pool.filter((id) => tierOf(id) === 'light');
  return lightPool[0] ?? pool[0] ?? null;
}

/**
 * Retries refusals, empty completions, 502/429/upstream errors or timeouts while
 * respecting the starting model tier (never escalating from light to Opus).
 * If no model succeeds, activates a 10-minute cooldown with motif "IA non dispo".
 */
export const DEFAULT_MAX_FALLBACK_MODELS = 3;

export async function streamGenerationWithRefusalFallback({
  availableModels = [],
  fallbackChain = null,
  mistralFallbackChain = null,
  approvedModel = null,
  quotaBypass = false,
  quotaRemainingPct = null,
  maxFallbackAttempts = DEFAULT_MAX_FALLBACK_MODELS,
  onRetry,
  streamImpl = streamGeneration,
  deleteChatImpl = deleteChat,
  ...request
}) {
  assertModelNotDenied(request.model, request.state);
  const gc = getGlobalCooldown(request.state);
  if (gc.active) {
    const mins = Math.max(1, Math.ceil(gc.remainingSec / 60));
    const cdErr = new Error(`${UNAVAILABLE_REASON} (cooldown 10 min actif : réessaie dans ~${mins} min)`);
    cdErr.noPlanB = true;
    cdErr.reason = UNAVAILABLE_REASON;
    cdErr.cooldownUntil = gc.until;
    throw cdErr;
  }

  const onlyExempt = Boolean(
    quotaBypass ||
    (typeof quotaRemainingPct === 'number' && Number.isFinite(quotaRemainingPct) && quotaRemainingPct <= 0)
  );
  const filteredCustom = Array.isArray(fallbackChain) && fallbackChain.length
    ? [...new Set(fallbackChain.map((id) => String(id || '').trim()).filter(Boolean))].filter((id) => {
      const p = getModelPolicy(id, request.state);
      return (p === 'allow' || (p === 'ask' && approvedModel === id)) && (!onlyExempt || isQuotaExemptModel(id));
    })
    : [];
  const customChain = filteredCustom.length ? filteredCustom : null;
  const mistralReserve = [...new Set([
    ...(Array.isArray(mistralFallbackChain) ? mistralFallbackChain : []),
    ...(availableModels || []).filter((id) => isQuotaExemptModel(id)),
  ])].filter((id) => {
    const p = getModelPolicy(id, request.state);
    return p === 'allow' || (p === 'ask' && approvedModel === id);
  });
  const rankedAll = customChain
    ? [...new Set([...customChain, ...mistralReserve])]
    : rankModelsBestToWorst(
      availableModels?.length ? availableModels : [request.model].filter(Boolean),
      request.state,
      { includeAsk: false, approvedModel }
    ).filter((id) => getModelPolicy(id, request.state) !== 'deny' && (!onlyExempt || isQuotaExemptModel(id)));
  if (!rankedAll.length && (onlyExempt || !request.model)) {
    const noneErr = new Error(
      onlyExempt
        ? 'Budget chat à 0 % (ou sous réserve) : aucun modèle hors-quota Mistral autorisé (vérifie l’onglet Modèles).'
        : 'Aucun modèle autorisé disponible (tous réglés sur « Non » ou « À demander »).'
    );
    noneErr.noPlanB = true;
    if (onlyExempt) noneErr.quotaExhausted = true;
    throw noneErr;
  }
  const tried = new Set();
  const skippedQuota = new Set();
  const skippedProvider = new Set();
  const refusals = [];
  let sawQuotaExhausted = onlyExempt;
  const orderedQuotaList = customChain || rankedAll;
  let model = request.model && (!onlyExempt || isQuotaExemptModel(request.model)) && rankedAll.includes(request.model)
    ? request.model
    : (orderedQuotaList[0] || rankedAll[0] || request.model);
  if (isModelOnCooldown(model)) {
    if (customChain) {
      const firstReady = customChain.find((m) => !isModelOnCooldown(m));
      if (firstReady) model = firstReady;
    } else {
      const startTierCand = classifyTier(model, request.state);
      const firstReady = rankedAll.find((m) => !isModelOnCooldown(m) && classifyTier(m, request.state) === startTierCand)
        || rankedAll.find((m) => !isModelOnCooldown(m) && classifyTier(m, request.state) !== 'heavy')
        || rankedAll.find((m) => !isModelOnCooldown(m));
      if (firstReady) model = firstReady;
    }
  }
  const startTier = classifyTier(model, request.state);
  const initialPersistentChatId = request.chatId || null;
  let chatId = request.chatId;
  let activeRequest = { ...request };
  const baseOnText = request.onText;
  const baseOnChatId = request.onChatId;
  const fallbackCap = Math.max(1, Number(maxFallbackAttempts) || DEFAULT_MAX_FALLBACK_MODELS);
  const maxAttempts = Math.min(Math.max(1, (customChain ? customChain.length : rankedAll.length) || 1), fallbackCap);

  const pickNextBestToWorst = (current, reason = '') => {
    const restrictExempt = onlyExempt || sawQuotaExhausted || isQuotaExhaustedError(reason);
    if (restrictExempt) {
      const exemptUntried = mistralReserve.filter((c) => !tried.has(c) && getModelPolicy(c, request.state) !== 'deny');
      const readyEx = exemptUntried.filter((c) => !isModelOnCooldown(c));
      return (readyEx[0] || exemptUntried[0]) ?? null;
    }
    if (customChain) {
      // Strictly follow the category + reasoning-effort ordered ladder from starting tier -> worst (Mistral kept separate).
      const untried = customChain.filter((c) => !tried.has(c) && !skippedQuota.has(c) && !skippedProvider.has(c) && getModelPolicy(c, request.state) !== 'deny');
      if (!untried.length) return null;
      const ready = untried.filter((c) => !isModelOnCooldown(c));
      return (ready[0] || untried[0]) ?? null;
    }
    return pickFallbackModel({
      current,
      reason,
      startTier,
      tried,
      skippedQuota: skippedProvider.size ? new Set([...skippedQuota, ...skippedProvider]) : skippedQuota,
      rankedAll,
      state: request.state,
      onlyExempt,
      sawQuotaExhausted,
    });
  };

  const cleanupOrphanChat = async (orphanId, failedModel) => {
    const id = String(orphanId || '').trim();
    if (!id || id === initialPersistentChatId) return;
    try {
      const deleted = await deleteChatImpl(request.state, id);
      if (deleted) {
        logEvent('info', 'core', 'chat.orphan_deleted', `Conversation orpheline supprimée après repli (${failedModel}).`, { chatId: id, model: failedModel });
      }
    } catch { /* best effort */ }
  };

  for (;;) {
    tried.add(model);
    const attemptNum = tried.size;
    const t0 = Date.now();
    let firstTokenAt = null;
    let attemptCreatedChatId = null;
    let performedAction = false;
    const attemptReq = {
      ...activeRequest,
      executeToolCall: activeRequest.executeToolCall && (async call => {
        const result = await activeRequest.executeToolCall(call);
        if (!result?.isError && ['edit_file', 'write_file', 'run_command'].includes(call.name)) performedAction = true;
        return result;
      }),
      onText: (d) => { if (firstTokenAt === null) firstTokenAt = Date.now(); return baseOnText?.(d); },
      onChatId: (cid) => {
        if (cid && cid !== chatId) attemptCreatedChatId = cid;
        return baseOnChatId?.(cid);
      },
    };
    logEvent('info', 'core', 'stream.attempt', `Essai ${attemptNum}/${maxAttempts} avec ${model} (cascade meilleur -> pire).`, { model, attempt: attemptNum, maxAttempts, hasChatId: Boolean(chatId), clientTools: Boolean(activeRequest.clientTools?.length) });
    try {
      const result = await streamImpl({
        ...attemptReq,
        model,
        chatId,
      });
      if (result?.chatId && result.chatId !== chatId) attemptCreatedChatId = result.chatId;
      const trimmedText = String(result?.text ?? '').trim();
      const hasCanvasDocs = Array.isArray(result?.canvasDocuments) && result.canvasDocuments.length > 0;
      const hasReturnedTools = Array.isArray(result?.toolCalls) && result.toolCalls.length > 0;
      if (!trimmedText && !(result?.toolTurns > 0) && !hasCanvasDocs && !hasReturnedTools) {
        const emptyErr = new Error('Réponse vide reçue du modèle.');
        emptyErr.retryable = true;
        if (result?.chatId) emptyErr.chatId = result.chatId;
        throw emptyErr;
      }
      const promptText = String(activeRequest.prompt ?? '');
      const instrText = String(activeRequest.instructions ?? '');
      const expectsCodeBlock = /TARGET:/i.test(instrText)
        || (/(?:écris|génère|crée|code|script|fonction|composant|fichier|html|css|javascript|typescript|python)\b/i.test(promptText) && promptText.length > 60);
      if (!result?.toolTurns && !hasCanvasDocs && !hasReturnedTools && expectsCodeBlock && trimmedText.length < 65 && !trimmedText.includes('```')) {
        const stubErr = new Error('Réponse trop courte/tronquée sans bloc de code.');
        stubErr.retryable = true;
        if (result?.chatId) stubErr.chatId = result.chatId;
        throw stubErr;
      }
      recordModelTelemetry(model, {
        ok: true,
        ttftMs: firstTokenAt === null ? null : firstTokenAt - t0,
        durationMs: Date.now() - t0,
        outputTokens: Number(result?.usage?.output_tokens ?? result?.usage?.completion_tokens) || Math.ceil(String(result?.text ?? '').length / 4),
      });
      logEvent('info', 'core', 'stream.done', `Réponse reçue de ${model} (${result.text.length} car., ${Math.round((Date.now() - t0) / 1000)}s).`, {
        model,
        chars: result.text.length,
        durationMs: Date.now() - t0,
        toolTurns: result.toolTurns ?? 0,
        usage: result.usage ?? null,
      });
      return { ...result, model, refusals, attemptedModels: [...tried] };
    } catch (error) {
      if (performedAction) {
        error.noPlanB = true;
        throw error;
      }
      const orphanChatId = attemptCreatedChatId || (error?.chatId && error.chatId !== chatId ? error.chatId : null);
      if (orphanChatId) {
        await cleanupOrphanChat(orphanChatId, model);
      }
      if (error?.blockedModel || request.preserveChat) throw error;
      const isRefusal = error instanceof ModelRefusalError;
      const status = Number(error?.status ?? 0);
      const msg = String(error?.message ?? '');

      // If a persistent chatId held incompatible tool history or an expired Claude thinking signature, retry once on a clean isolated chat before failing or cooling down.
      const isThinkingSigErr = Boolean(error?.invalidThinkingSignature) || isInvalidThinkingSignatureError(error);
      if (chatId && !activeRequest.signal?.aborted && (/Unknown tool requested/i.test(msg) || isThinkingSigErr)) {
        const evCode = isThinkingSigErr ? 'stream.thinking_signature_reset' : 'chat.reset_unknown_tool';
        const reasonLabel = isThinkingSigErr ? 'Session réinitialisée (signature thinking expirée)' : 'Session réinitialisée (outil inconnu)';
        logEvent('warn', 'core', evCode, `Historique chat incompatible avec ${model} (${reasonLabel}) ; réessai sur session neuve isolée.`, { model, chatId });
        chatId = undefined;
        onRetry?.({ from: model, to: model, reason: reasonLabel, attempt: attemptNum });
        continue;
      }

      // If a quota-exempt model fails while enableWebSearch is active (budget 0%), retry once cleanly without webSearch on the same exempt model instead of touching quota models.
      if (onlyExempt && activeRequest.enableWebSearch && !activeRequest.signal?.aborted && !activeRequest._retriedWithoutWebSearch) {
        logEvent('warn', 'core', 'websearch.exempt_fallback', `Recherche web indisponible sur ${model} (hors-quota) ; réessai sans recherche web.`, { model });
        activeRequest = {
          ...activeRequest,
          enableWebSearch: false,
          _retriedWithoutWebSearch: true,
        };
        chatId = undefined;
        onRetry?.({ from: model, to: model, reason: 'Hors-quota : réessai sans recherche web', attempt: attemptNum });
        continue;
      }

      const isQuotaErr = isQuotaExhaustedError(error);
      if (isQuotaErr) sawQuotaExhausted = true;
      const isUnavailableOr502 =
        status === 429 ||
        status >= 500 ||
        /502|503|504|BAD_GATEWAY|TOO_MANY_REQUESTS|rate_limit_error|limit reached|no responses upstream has available capacity|upstream|capacity|STREAM_FAILED|\b429\b/i.test(msg);

      if (isUnavailableOr502) {
        if (!(isQuotaErr && isQuotaExemptModel(model))) {
          recordModelCooldown(model, msg, UNAVAILABLE_REASON);
        }
        if (isQuotaErr && !isQuotaExemptModel(model)) {
          // Shared France Student chat budget is exhausted: skip other quota-subject models immediately and jump to Mistral.
          for (const sibling of rankedAll) {
            if (!tried.has(sibling) && !isQuotaExemptModel(sibling)) {
              skippedQuota.add(sibling);
            }
          }
        } else if (/^gpt/i.test(model) && /no responses upstream has available capacity/i.test(msg)) {
          // Bulk-cooldown OpenAI GPT siblings without inflating `tried.size` so healthy Anthropic/Mistral models still get tried immediately!
          for (const sibling of rankedAll) {
            if (!tried.has(sibling) && /^gpt/i.test(sibling)) {
              skippedProvider.add(sibling);
              recordModelCooldown(sibling, msg, UNAVAILABLE_REASON);
            }
          }
        }
      }
      if (!activeRequest.signal?.aborted) {
        recordModelTelemetry(model, { ok: false, status: status || null, fallback: isUnavailableOr502, durationMs: Date.now() - t0 });
      }

      const editing = activeRequest.clientTools?.includes('edit_file');
      if (editing && error?.clientToolsAccountDisabled) {
        error.noPlanB = true;
        throw error;
      }
      // Account lacks clientTools (or quota-exempt Mistral refuses clientTools): retry cleanly once in inline/patch mode without clientTools.
      if (!editing && activeRequest.clientTools?.length && !activeRequest.signal?.aborted && (
        error?.clientToolsAccountDisabled ||
        error?.clientToolsUnsupported ||
        (isQuotaExemptModel(model) && isRefusal)
      )) {
        logEvent('warn', 'core', 'client_tools.disabled_fallback', `Outils client indisponibles (${model}) ; bascule en mode texte/patch.`, { model });
        activeRequest = {
          ...activeRequest,
          clientTools: [],
          executeToolCall: null,
          ...(activeRequest.fallbackInstructions ? { instructions: activeRequest.fallbackInstructions } : {}),
        };
        chatId = undefined;
        onRetry?.({ from: model, to: model, reason: 'Outils client désactivés -> mode texte/patch', attempt: attemptNum });
        continue;
      }

      const isAuthErr = (status === 401 || status === 403 || isAuthExpiredError(error, status)) && !error?.clientToolsAccountDisabled;
      if (isAuthExpiredError(error, status) && !activeRequest._retriedAuthRefresh && !activeRequest.signal?.aborted) {
        const refreshed = await resolveAuthToken(request.state, { forceRefresh: true }).catch(() => null);
        if (refreshed) {
          logEvent('warn', 'core', 'auth.retry_after_401', `Jeton rafraîchi après 401 sur ${model} ; réessai propre.`, { model });
          activeRequest = { ...activeRequest, _retriedAuthRefresh: true };
          chatId = undefined;
          onRetry?.({ from: model, to: model, reason: 'Jeton rafraîchi après 401', attempt: attemptNum });
          continue;
        }
      }
      const isTransient = !isAuthErr && (
        isUnavailableOr502 ||
        Boolean(error?.retryable) ||
        Boolean(error?.clientToolsUnsupported) ||
        /Flux SSE interrompu|Délai dépassé|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg)
      );

      if (isRefusal) {
        refusals.push({ model, reason: msg || MISSING_REFUSAL_REASON });
        logEvent('warn', 'core', 'stream.refusal', `Refus sur ${model} : ${msg || MISSING_REFUSAL_REASON}`, { model, attempt: attemptNum });
      } else {
        logEvent('error', 'core', 'stream.error', `Échec sur ${model} : ${msg}`, { model, status: status || null, attempt: attemptNum });
      }
      error.refusals = refusals;
      error.attemptedModels = [...tried];

      if (activeRequest.signal?.aborted || (!isRefusal && !isTransient)) {
        throw error;
      }

      const nextRaw = pickNextBestToWorst(model, msg);
      // Plafonne la cascade à fallbackCap modèles (avec +1 tolérance si saut vers Mistral hors-quota)
      const capReached = tried.size >= fallbackCap && !(sawQuotaExhausted && nextRaw && isQuotaExemptModel(nextRaw));
      const next = capReached ? null : nextRaw;
      if (!next) {
        if (editing && error?.clientToolsUnsupported) {
          error.noPlanB = true;
          throw error;
        }
        if (activeRequest.clientTools?.length && (error?.clientToolsUnsupported || error?.clientToolsAccountDisabled)) {
          activeRequest = {
            ...activeRequest,
            clientTools: [],
            executeToolCall: null,
            ...(activeRequest.fallbackInstructions ? { instructions: activeRequest.fallbackInstructions } : {}),
          };
          chatId = undefined;
          onRetry?.({ from: model, to: model, reason: 'Outils client indisponibles -> repli texte/patch', attempt: attemptNum });
          continue;
        }
        if (sawQuotaExhausted && !rankedAll.some((id) => isQuotaExemptModel(id))) {
          const quotaOutErr = new Error('Budget chat France Student épuisé et aucun modèle Mistral hors-quota autorisé (vérifie l’onglet Modèles).');
          quotaOutErr.noPlanB = true;
          quotaOutErr.quotaExhausted = true;
          quotaOutErr.attemptedModels = [...tried];
          quotaOutErr.refusals = refusals;
          throw quotaOutErr;
        }
        // N'active pas le cooldown global pour une erreur client 400 (ex: toolResults désynchronisé) ou une annulation.
        const errStatus = Number(error?.status ?? 0);
        const isClientShapeBug = (errStatus === 400 || /\b400\b|toolResults|invalid_request/i.test(msg));
        if (isClientShapeBug) {
          error.noPlanB = true;
          error.attemptedModels = [...tried];
          error.refusals = refusals;
          throw error;
        }
        // Aucun modèle n'a fonctionné du meilleur au pire -> Cooldown global de 10 min avec motif "IA non dispo"
        const cd = recordGlobalCooldown(UNAVAILABLE_REASON, msg);
        const allFailedErr = new Error(`${UNAVAILABLE_REASON} — aucun modèle disponible après test du meilleur au moins fort (${tried.size} modèles testés, cooldown 10 min activé).`);
        allFailedErr.noPlanB = true;
        allFailedErr.reason = UNAVAILABLE_REASON;
        allFailedErr.cooldownUntil = cd.until;
        allFailedErr.attemptedModels = [...tried];
        allFailedErr.refusals = refusals;
        throw allFailedErr;
      }

      const reason = isRefusal ? (msg || MISSING_REFUSAL_REASON) : (isUnavailableOr502 ? `${UNAVAILABLE_REASON} (${msg.slice(0, 80)})` : msg.slice(0, 120));
      logEvent('warn', 'core', 'stream.fallback', `Bascule ${model} → ${next} (essai ${tried.size + 1}/${maxAttempts}).`, { from: model, to: next, reason });
      onRetry?.({ from: model, to: next, reason, attempt: tried.size + 1 });
      if (activeRequest.clientTools?.length && !modelSupportsClientTools(next)) {
        if (editing) throw error;
        activeRequest = {
          ...activeRequest,
          clientTools: [],
          executeToolCall: null,
          ...(activeRequest.fallbackInstructions ? { instructions: activeRequest.fallbackInstructions } : {}),
        };
      }
      model = next;
      chatId = undefined;
    }
  }
}

/**
 * Computes the exact model test order and display label for availability analysis (Test IA),
 * shared by both testModelsAvailability() and the sidecar /api/models/test endpoint so UI
 * progress (currentModel, total, orderLabel) is 100% consistent from the first tick.
 */
export function orderModelsForAvailabilityTest(models = [], state = null, {
  reasoningEffort = null,
  category = 'general',
  respectEffortOrder = false,
  includeDenied = false,
} = {}) {
  const uniqueModels = [...new Set((models || []).map((m) => String(m || '').trim()).filter(Boolean))];
  const effNorm = normalizeReasoningEffort(reasoningEffort ?? state?.reasoningEffort ?? 'auto', 'auto');
  const effectiveEffort = effNorm === 'auto' ? 'max' : effNorm;
  const orderState = includeDenied && state
    ? { ...state, modelPolicies: {}, blockedModels: [], allowedModels: [] }
    : state;

  if (respectEffortOrder) {
    // Effort-ordered availability analysis:
    // - max / auto : best Heavy -> Medium -> Light, then Mistral (0%) separated
    // - deep       : best Approfondi (Medium) -> Light, then Mistral (0%) separated
    // - standard   : best Standard (Light) -> economical Medium, then Mistral (0%) separated
    const chainInfo = buildCategoryFallbackChain(category || 'general', uniqueModels, orderState, {
      effort: effectiveEffort,
      includeAsk: true,
      preferReadyFirst: false,
    });
    const remaining = uniqueModels.filter((m) => !chainInfo.quotaChain.includes(m) && !chainInfo.mistralChain.includes(m));
    const ordered = [...chainInfo.quotaChain, ...chainInfo.mistralChain, ...(effectiveEffort === 'max' ? remaining : [])];
    const orderLabel = effNorm === 'deep'
      ? 'Approfondi (meilleur équilibré → léger) + Mistral (coût à vérifier)'
      : (effNorm === 'standard'
        ? 'Standard (meilleur léger → éco) + Mistral (coût à vérifier)'
        : 'Meilleur → moins bon (Fort → Léger) + Mistral (coût à vérifier)');
    return { ordered, orderLabel, effectiveEffort, reasoningEffort: effNorm };
  }

  // Default legacy mode: open the single shared conversation on Ministral 0% first, then quota models best -> worst.
  const chainInfo = buildCategoryFallbackChain(category || 'general', uniqueModels, orderState, {
    effort: 'max',
    includeAsk: true,
    preferReadyFirst: false,
  });
  return {
    ordered: [...chainInfo.mistralChain, ...chainInfo.quotaChain],
    orderLabel: 'Mistral (coût à vérifier) + meilleur → moins bon',
    effectiveEffort,
    reasoningEffort: effNorm,
  };
}

/**
 * Tests availability of France Student models by sending a minimal prompt ("yo")
 * inside the fewest possible conversations (1 shared conversation reused across all
 * models via agentId switching) and automatically deleting the temporary test chat(s)
 * afterward so 0 conversation clutter remains in the user's France Student history.
 */
export async function testModelsAvailability({
  state,
  models = [],
  agentMap = null,
  prompt = 'yo',
  reasoningEffort = null,
  category = 'general',
  respectEffortOrder = false,
  includeDenied = false,
  cleanupChats = true,
  timeoutMs = 18_000,
  signal = null,
  onProgress = null,
  readRemainingBudget = null,
  metaMap = null,
  streamImpl = streamGeneration,
  deleteChatImpl = deleteChat,
} = {}) {
  const { ordered, orderLabel, reasoningEffort: effNorm } = orderModelsForAvailabilityTest(models, state, {
    reasoningEffort,
    category,
    respectEffortOrder,
    includeDenied,
  });
  const createdChats = new Set();
  let chatsCleaned = 0;
  let skippedForBudget = 0;
  let budgetBlocked = false;
  const results = [];
  let sharedChatId = null;

  try {
    for (let i = 0; i < ordered.length; i++) {
      if (signal?.aborted) break;
      const modelId = ordered[i];
      if (!isQuotaExemptModel(modelId, metaMap?.get(modelId)) && readRemainingBudget) {
        if (!budgetBlocked) {
          const remaining = await readRemainingBudget();
          if (signal?.aborted) break;
          budgetBlocked = !Number.isFinite(remaining) || remaining <= (state?.cutoffPercent ?? 15);
        }
        if (budgetBlocked) {
          skippedForBudget++;
          continue;
        }
      }
      const t0 = Date.now();
      const attemptChatId = sharedChatId;
      let sawNewChatId = null;
      const runOnce = async (useChatId) => streamImpl({
        state,
        model: modelId,
        agentMap,
        prompt,
        chatId: useChatId || undefined,
        reasoningEffort: 'standard',
        syncReasoning: false,
        enableWebSearch: false,
        enableCanvas: false,
        enableImageGen: false,
        timeoutMs,
        signal,
        onChatId: (cid) => {
          if (cid) {
            createdChats.add(cid);
            if (!useChatId || cid !== useChatId) sawNewChatId = cid;
          }
        },
      });

      let entry;
      try {
        let res;
        try {
          res = await runOnce(attemptChatId);
        } catch (firstErr) {
          const stCode = Number(firstErr?.status ?? 0);
          // If the shared chat itself rejected the agent switch (400/404/410), retry once on a fresh chat
          if (attemptChatId && !signal?.aborted && (stCode === 400 || stCode === 404 || stCode === 410)) {
            res = await runOnce(null);
          } else {
            throw firstErr;
          }
        }
        const cid = res?.chatId || sawNewChatId || attemptChatId;
        if (cid) {
          createdChats.add(cid);
          if (!sharedChatId) sharedChatId = cid;
        }
        const latencyMs = Date.now() - t0;
        const replyText = String(res?.text ?? '').trim();
        if (!replyText) {
          const emptyErr = new Error('Réponse vide');
          emptyErr.status = 502;
          throw emptyErr;
        }
        recordModelTelemetry(modelId, { ok: true, durationMs: latencyMs, outputTokens: Math.max(1, Math.ceil(replyText.length / 4)) });
        clearModelCooldown(modelId);
        entry = {
          id: modelId,
          ok: true,
          latencyMs,
          replyPreview: replyText.slice(0, 80),
          error: null,
          status: 200,
          quotaExempt: isQuotaExemptModel(modelId),
          chatReused: Boolean(attemptChatId && cid === attemptChatId),
        };
      } catch (err) {
        if (err?.chatId) createdChats.add(err.chatId);
        const latencyMs = Date.now() - t0;
        const status = Number(err?.status ?? 0) || null;
        const msg = String(err?.message || 'Indisponible').slice(0, 140);
        const isQuota = isQuotaExhaustedError(err);
        const isUnavailable = status === 429 || (status && status >= 500) || /502|503|504|capacity|upstream|rate_limit|timeout|Délai dépassé/i.test(msg);
        if (!signal?.aborted) {
          recordModelTelemetry(modelId, { ok: false, status, fallback: Boolean(isUnavailable), durationMs: latencyMs });
          if (isUnavailable && !(isQuota && isQuotaExemptModel(modelId))) {
            recordModelCooldown(modelId, msg, UNAVAILABLE_REASON);
          }
        }
        entry = {
          id: modelId,
          ok: false,
          latencyMs,
          replyPreview: '',
          error: msg,
          status,
          quotaExhausted: isQuota,
          quotaExempt: isQuotaExemptModel(modelId),
          chatReused: Boolean(attemptChatId),
        };
      }
      results.push(entry);
      onProgress?.({
        done: i + 1,
        total: ordered.length,
        currentModel: ordered[i + 1] || null,
        entry,
        results: [...results],
        chatsCreated: createdChats.size,
      });
    }
  } finally {
    if (cleanupChats && createdChats.size) {
      for (const cid of createdChats) {
        try {
          if (await deleteChatImpl(state, cid) !== false) chatsCleaned++;
        } catch { /* Keep failed deletions visible in the summary. */ }
      }
    }
  }

  const availableCount = results.filter((r) => r.ok).length;
  return {
    ok: true,
    prompt,
    reasoningEffort: effNorm,
    category,
    orderLabel,
    orderedModels: ordered,
    total: ordered.length,
    done: results.length,
    availableCount,
    unavailableCount: results.length - availableCount,
    chatsCreated: createdChats.size,
    skippedForBudget,
    chatsCleaned,
    results,
    testedAt: Date.now(),
  };
}

/**
 * Measures the exact static prompt footprint of this plugin in Antigravity
 * (rules/AGENTS.md, skills frontmatter, agent prompt, and exposed MCP tool count).
 */
export function measureAntigravityFootprint(pluginRoot = __dirname) {
  let rulesBytes = 0;
  let agentBytes = 0;
  let skillsCount = 0;
  let skillsIndexBytes = 0;
  let legacyScanServers = 0;
  try {
    const r = join(pluginRoot, 'rules', 'AGENTS.md');
    if (existsSync(r)) rulesBytes = statSync(r).size;
  } catch { /* ignore */ }
  try {
    const a = join(pluginRoot, 'agents', 'france-student.md');
    if (existsSync(a)) agentBytes = statSync(a).size;
  } catch { /* ignore */ }
  try {
    const sDir = join(pluginRoot, 'skills');
    if (existsSync(sDir)) {
      for (const entry of readdirSync(sDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const md = join(sDir, entry.name, 'SKILL.md');
        if (!existsSync(md)) continue;
        skillsCount++;
        const raw = readFileSync(md, 'utf8');
        const m = raw.match(/description:\s*([^\n]+)/);
        skillsIndexBytes += entry.name.length + (m ? m[1].length : 0) + 60;
      }
    }
  } catch { /* ignore */ }
  try {
    const cfgPath = join(pluginRoot, 'mcp_config.json');
    if (existsSync(cfgPath)) {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      legacyScanServers = Object.keys(cfg?.mcpServers || {}).filter((k) => /^fs-scan-/i.test(k)).length;
    }
  } catch { /* ignore */ }
  const toolCount = MCP_TOOL_CATALOG.length;
  const alwaysInPromptTokens = Math.round((rulesBytes + skillsIndexBytes) / 4) + toolCount * 8;
  const v3BaselineTokens = 2_450; // v3.0.0 measured: 186 MCP tools + 23 skills + verbose AGENTS.md
  const reductionPct = Math.max(0, Math.min(99, Math.round((1 - alwaysInPromptTokens / v3BaselineTokens) * 100)));
  return {
    version: CONNECTOR_VERSION,
    toolCount,
    skillsCount,
    legacyScanServers,
    rulesBytes,
    agentBytes,
    skillsIndexBytes,
    alwaysInPromptTokens,
    v3BaselineTokens,
    overheadReductionPct: reductionPct,
  };
}

/**
 * Estimates net Antigravity tokens conservatively saved by offloading work
 * directly (clientTools edits/writes) or via compact response synthesis,
 * using real measured request/response and offloaded file byte counts when available.
 */
export function estimateAntigravityJobSavings(job, { waitedInline = false, partsCount = 1 } = {}) {
  const outputChars = Number(job?.receivedChars ?? 0);
  const responseTokens = Math.max(0, Math.round(outputChars / 4));
  const mode = String(job?.executionMode || 'generate');
  const isPlanOrReadOnly = mode === 'plan' || mode === 'dry-run';
  const isPatch = mode === 'patch';
  const filesWritten = Array.isArray(job?.filesWritten) ? job.filesWritten : [];
  const writtenChars = filesWritten.reduce((acc, f) => acc + Number(f?.charsWritten ?? 0), 0);
  const commandsRun = Array.isArray(job?.commandsRun) ? job.commandsRun : [];
  const commandOutputChars = commandsRun.reduce((acc, c) => acc + String(c?.output || '').length, 0);
  const toolTurns = Number(job?.toolTurns ?? 0);
  const agPromptChars = Number(job?.agRequestChars ?? String(job?.task || '').length);
  const agReceiptChars = Number(job?.agResponseChars ?? Math.min(outputChars, 2600));
  const agDirectCostTokens = Math.round((agPromptChars + agReceiptChars) / 4);

  if (filesWritten.length > 0 || toolTurns > 0) {
    // Autonomous execution: Antigravity skipped reading, coding, running commands, and writing files directly;
    // it only sent the short task brief and read back the compact completion receipt.
    const savedWriteTokens = Math.round(writtenChars / 4);
    const savedCmdTokens = Math.round(commandOutputChars / 4);
    const savedToolTurnsTokens = Math.max(1, toolTurns) * 850 + 1_200 + savedCmdTokens;
    const summaryReadCost = Math.max(Math.round(responseTokens * 0.4), agDirectCostTokens);
    const netSaved = Math.max(0, savedToolTurnsTokens + savedWriteTokens - summaryReadCost);
    const turnsSavedEst = (waitedInline ? 1 : 0) + Math.max(2, toolTurns);
    const observed = {
      outputChars,
      writtenChars,
      commandOutputChars,
      filesWrittenCount: filesWritten.length,
      commandsCount: commandsRun.length,
      toolTurns,
    };
    return {
      source: 'estimated-heuristic',
      observed,
      turnsSavedEst,
      agDirectCostTokens,
      fsOffloadedChars: writtenChars + commandOutputChars + outputChars,
      inputTokensSavedEst: Math.max(0, savedToolTurnsTokens - summaryReadCost),
      outputTokensSavedEst: savedWriteTokens,
      totalTokensSavedEst: netSaved,
    };
  }

  const offloadedFiles = Array.isArray(job?.files) ? Math.min(6, job.files.length) : 0;
  const avoidedFileReadTokens = offloadedFiles * 600;
  const avoidedExplorationTokens = (isPlanOrReadOnly
    ? 2_200
    : (isPatch ? 2_600 : (responseTokens >= 300 ? 2_800 : 900))) + avoidedFileReadTokens;
  const readCostTokens = Math.round(responseTokens * (isPlanOrReadOnly ? 0.35 : (isPatch ? 0.45 : 0.65)));
  const netSaved = Math.max(0, avoidedExplorationTokens + Math.round(responseTokens * 0.8) - readCostTokens);
  const turnsSavedEst = (waitedInline ? 1 : 0) + Math.max(1, Number(partsCount) || 1);
  return {
    source: 'estimated-heuristic',
    observed: {
      outputChars,
      writtenChars: 0,
      commandOutputChars: 0,
      filesWrittenCount: 0,
      commandsCount: 0,
      toolTurns: 0,
    },
    turnsSavedEst,
    agDirectCostTokens,
    fsOffloadedChars: outputChars,
    inputTokensSavedEst: Math.max(0, avoidedExplorationTokens - readCostTokens),
    outputTokensSavedEst: Math.round(responseTokens * 0.8),
    totalTokensSavedEst: netSaved,
  };
}

export function recordAntigravitySavings(state, jobSavings, { isZeroQuota = false } = {}) {
  if (!state || !jobSavings) return state;
  const prev = state.antigravitySavings || {};
  state.antigravitySavings = {
    jobsOffloaded: Number(prev.jobsOffloaded ?? 0) + 1,
    mistralZeroQuotaCalls: Number(prev.mistralZeroQuotaCalls ?? 0) + (isZeroQuota ? 1 : 0),
    turnsSavedEst: Number(prev.turnsSavedEst ?? 0) + Number(jobSavings.turnsSavedEst ?? 0),
    inputTokensSavedEst: Number(prev.inputTokensSavedEst ?? 0) + Number(jobSavings.inputTokensSavedEst ?? 0),
    outputTokensSavedEst: Number(prev.outputTokensSavedEst ?? 0) + Number(jobSavings.outputTokensSavedEst ?? 0),
    totalTokensSavedEst: Number(prev.totalTokensSavedEst ?? 0) + Number(jobSavings.totalTokensSavedEst ?? 0),
    agDirectCostTokensTotal: Number(prev.agDirectCostTokensTotal ?? 0) + Number(jobSavings.agDirectCostTokens ?? 0),
    fsOffloadedCharsTotal: Number(prev.fsOffloadedCharsTotal ?? 0) + Number(jobSavings.fsOffloadedChars ?? 0),
    updatedAt: Date.now(),
  };
  return state;
}

const FILE_RE = /<<<FILE[ \t]+([^\n]+)\n([\s\S]*?)\n?>>>END/g;

export function parseFileBlocks(text) {
  const out = [];
  for (const m of text.matchAll(FILE_RE)) out.push({ path: m[1].trim(), content: m[2] });
  return out;
}

export function stripFileBlocks(text) {
  return text.replace(FILE_RE, (_m, p) => `[fichier : ${p.trim()}]`).trim();
}

export function writeFileBlocks(rootDir, blocks) {
  if (!blocks.length || !rootDir) return [];
  const written = [];
  for (const b of blocks) {
    const { rel, abs } = resolveSafe(rootDir, b.path);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, b.content, 'utf-8');
    written.push(rel);
  }
  return written;
}

const SENSITIVE_COMPUTER_RE = /\b(paiement|payer|carte bancaire|virement|supprimer définitivement|formatage|mot de passe|password|checkout|purchase|delete forever)\b/i;

/**
 * Extrait un objet JSON d'action Computer Use depuis la réponse texte de France Student.
 * Accepte les blocs ```json ... ``` ou un objet JSON inline contenant "action".
 */
export function parseComputerActionJson(text) {
  const src = String(text || '').trim();
  if (!src) return null;
  const fenced = [...src.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const candidates = [...fenced];
  // Extraire aussi les objets JSON équilibrés simples contenant "action"
  const braceStarts = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '{') braceStarts.push(i);
  }
  for (const start of braceStarts) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let j = start; j < src.length; j++) {
      const ch = src[j];
      if (inStr) {
        if (esc) { esc = false; }
        else if (ch === '\\') { esc = true; }
        else if (ch === '"') { inStr = false; }
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            const slice = src.slice(start, j + 1);
            if (/"action"\s*:/.test(slice)) candidates.push(slice);
            break;
          }
        }
      }
    }
  }
  for (const raw of candidates) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && typeof obj.action === 'string' && obj.action.trim()) {
        return { ...obj, action: obj.action.trim().toLowerCase() };
      }
    } catch { /* ignore invalid json slice */ }
  }
  if (!/(?:NON|PAS)\s+TERMIN[ÉE]E?/iu.test(src) && /(?:^|[^\p{L}])TERMIN[ÉE]E?(?:$|[^\p{L}])/iu.test(src)) {
    return { action: 'done', summary: src.slice(0, 300) };
  }
  return null;
}

/**
 * Convertit une coordonnée (x, y) renvoyée par France Student (soit dans le repère de
 * l'image JPEG redimensionnée, soit en coordonnées absolues bureau) vers les pixels
 * absolus du bureau Windows.
 */
export function mapImageCoordToDesktop(x, y, shotMeta, coordSpace = 'auto') {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return { x: null, y: null };
  const originX = Number(shotMeta?.originX ?? shotMeta?.screenBounds?.x ?? 0) || 0;
  const originY = Number(shotMeta?.originY ?? shotMeta?.screenBounds?.y ?? 0) || 0;
  const imgW = Number(shotMeta?.width ?? 0) || 0;
  const imgH = Number(shotMeta?.height ?? 0) || 0;
  const capW = Number(shotMeta?.captureWidth ?? imgW) || imgW;
  const capH = Number(shotMeta?.captureHeight ?? imgH) || imgH;
  const scaleX = Number(shotMeta?.scaleX ?? (imgW > 0 ? capW / imgW : 1)) || 1;
  const scaleY = Number(shotMeta?.scaleY ?? (imgH > 0 ? capH / imgH : 1)) || 1;

  const space = String(coordSpace || 'auto').toLowerCase();
  const isImageSpace = space === 'image' || (space === 'auto' && imgW > 0 && imgH > 0 && nx >= 0 && ny >= 0 && nx <= imgW + 2 && ny <= imgH + 2 && (scaleX > 1.01 || scaleY > 1.01 || originX !== 0 || originY !== 0));
  if (isImageSpace) {
    return {
      x: Math.round(originX + nx * scaleX),
      y: Math.round(originY + ny * scaleY),
    };
  }
  return { x: Math.round(nx), y: Math.round(ny) };
}

/**
 * Boucle autonome et économe Computer Use pilotée par France Student (Vision) :
 * - 1 seule discussion sur ia.francestudent.org (même chatId réutilisé à chaque étape)
 * - Captures JPEG redimensionnées (maxWidth 1280, ~60-80 Ko au lieu de 3 Mo PNG)
 * - Viseur rouge "(x, y)" dessiné sur la capture suivante à l'endroit exact du clic précédent
 * - Contexte léger (fenêtres ouvertes + UIA résumé au 1er tour) pour privilégier les actions rapides
 * - Arrêt automatique si terminé, erreur bloquante ou action sensible demandant confirmation.
 */
export async function runAutonomousComputerLoop({
  state,
  goal,
  agentInstructions = undefined,
  model = 'gpt-6.1-terra',
  chatId = undefined,
  screenIndex = 0,
  windowTitle = undefined,
  maxSteps = 6,
  maxWidth = 1280,
  quality = 75,
  permissionMode = 'acceptEdits',
  reasoningEffort = 'standard',
  enforceGrant = false,
  signal = undefined,
  executeComputerAction,
  uploadFile = uploadFileToFs,
  streamTurn = null,
  onStep = () => {},
  onThought = () => {},
} = {}) {
  if (typeof executeComputerAction !== 'function') {
    throw new Error('runAutonomousComputerLoop : executeComputerAction requis.');
  }
  const limit = Math.max(1, Math.min(12, Number(maxSteps) || 6));
  const computerOpts = {
    permissionMode,
    computerUseEnabled: state?.computerUseEnabled !== false,
    enforceGrant: Boolean(enforceGrant),
  };
  const steps = [];
  let currentChatId = chatId || undefined;
  let activeModel = model || 'gpt-6.1-terra';
  let lastClickMarker = null;
  let lastActionSummary = '';
  let lastActionSignature = '';
  let repeatedActionCount = 0;
  let finalText = '';
  let finished = false;
  let stopReason = 'max_steps';
  let needsConfirmation = false;
  let confirmationReason = '';

  const runStream = streamTurn || ((req) => streamGenerationWithRefusalFallback({ state, ...req }));

  // Contexte initial ultra-compact : fenêtres ouvertes (aide France Student à faire focus_window directement en 1 tour)
  let initialWindows = [];
  try {
    const winRes = await executeComputerAction({ action: 'windows' }, { ...computerOpts, signal });
    initialWindows = (winRes?.windows || []).slice(0, 15).map((w) => `${w.processName}: "${w.title}"`);
  } catch (e) { if (signal?.aborted) throw new Error('Annulé.'); /* best-effort */ }

  for (let stepIdx = 1; stepIdx <= limit; stepIdx++) {
    if (signal?.aborted) throw new Error('Annulé.');

    // 1. Capture JPEG légère avec viseur rouge sur le clic précédent (si applicable)
    onThought(`Étape ${stepIdx}/${limit} : capture écran${lastClickMarker ? ` avec viseur (${lastClickMarker.x},${lastClickMarker.y})` : ''}...`);
    const shot = await executeComputerAction({
      action: 'screenshot',
      screenIndex,
      windowTitle,
      format: 'jpeg',
      maxWidth,
      quality,
      ...(lastClickMarker ? { marker: lastClickMarker } : {}),
    }, { ...computerOpts, signal });

    if (!shot?.ok || !shot?.path) {
      throw new Error(`Capture écran échouée à l'étape ${stepIdx} : ${shot?.error || 'inconnue'}`);
    }

    const fileId = await uploadFile(state, shot.path, { signal });

    // 2. Prompt ultra-compact pour économiser les tokens
    const promptLines = [];
    if (stepIdx === 1) {
      promptLines.push(`Objectif utilisateur : ${String(goal || '').trim()}`);
      if (initialWindows.length) {
        promptLines.push(`Fenêtres ouvertes : ${initialWindows.join(' | ')}`);
      }
    } else {
      promptLines.push(`Résultat étape ${stepIdx - 1} : ${lastActionSummary}`);
      if (lastClickMarker) {
        promptLines.push(`Le viseur ROUGE sur la capture montre exactement où le clic (${lastClickMarker.x}, ${lastClickMarker.y}) a atterri. Vérifie si cela a fonctionné.`);
      }
      if (repeatedActionCount >= 2) {
        promptLines.push('ATTENTION (stagnation détectée) : la même action vient d’être répétée sans effet visible. Change de stratégie (ex. ui_tree, ui_click, ui_set_value, ocr_screen ou focus_window).');
      }
    }
    promptLines.push(`Capture jointe : ${shot.width}x${shot.height}px (origine bureau ${shot.originX ?? 0},${shot.originY ?? 0}, échelle ${shot.scaleX ?? 1}x${shot.scaleY ?? 1}, taille ${Math.round((shot.bytes || 0) / 1024)} Ko).`);
    promptLines.push(`Indique ta prochaine action JSON unique (ou {"action":"done","summary":"..."} si l'objectif est atteint).`);

    // 3. Appel France Student dans la MÊME discussion (currentChatId)
    const stepInstructions = stepIdx === 1
      ? [String(agentInstructions || '').trim(), VISION_LIVE_INSTRUCTIONS].filter(Boolean).join('\n\n')
      : undefined;
    const turnRes = await runStream({
      model: activeModel,
      prompt: promptLines.join('\n'),
      chatId: currentChatId,
      instructions: stepInstructions,
      alwaysSendInstructions: Boolean(stepIdx === 1 && agentInstructions),
      fileIds: [fileId],
      enableWebSearch: false,
      reasoningEffort,
      signal,
    });

    if (turnRes?.chatId) currentChatId = turnRes.chatId;
    if (turnRes?.model) activeModel = turnRes.model;
    finalText = String(turnRes?.text || '').trim();

    const parsed = parseComputerActionJson(finalText);
    const stepRecord = {
      step: stepIdx,
      screenshotPath: shot.path,
      screenshotBytes: shot.bytes || 0,
      markerDrawn: Boolean(shot.markerDrawn),
      model: activeModel,
      response: finalText.slice(0, 500),
      parsedAction: parsed,
      result: null,
    };

    if (!parsed) {
      stepRecord.result = { ok: false, stopped: 'no_action_json' };
      steps.push(stepRecord);
      onStep(stepRecord);
      stopReason = 'no_action_json';
      break;
    }

    if (parsed.action === 'done') {
      stepRecord.result = { ok: true, done: true, summary: parsed.summary || finalText };
      steps.push(stepRecord);
      onStep(stepRecord);
      finished = true;
      stopReason = 'done';
      finalText = parsed.summary || finalText;
      break;
    }

    if (parsed.action === 'confirm' || SENSITIVE_COMPUTER_RE.test(JSON.stringify(parsed))) {
      needsConfirmation = true;
      stopReason = 'needs_confirmation';
      confirmationReason = parsed.reason || 'Action sensible détectée — confirmation utilisateur requise.';
      stepRecord.result = { ok: false, needsConfirmation: true, reason: confirmationReason };
      steps.push(stepRecord);
      onStep(stepRecord);
      finalText = `Confirmation requise avant de continuer : ${confirmationReason}`;
      break;
    }

    // 4. Exécution locale de l'action demandée par France Student (allowlist stricte : zéro outputPath/pid/hwnd injecté)
    const ALLOWED_KEYS_BY_ACTION = {
      screen_info: [], windows: [],
      focus_window: ['title', 'processName'],
      ui_tree: ['title', 'processName', 'maxElements'],
      ui_click: ['name', 'automationId', 'controlType', 'title', 'processName', 'useInvoke'],
      ui_set_value: ['name', 'automationId', 'controlType', 'title', 'processName', 'value', 'text'],
      wait_for: ['name', 'title', 'windowTitle', 'processName', 'timeoutMs', 'pollMs'],
      ocr_screen: ['title', 'windowTitle', 'processName'],
      mouse_move: ['x', 'y'], click: ['x', 'y'], double_click: ['x', 'y'], right_click: ['x', 'y'],
      drag: ['x', 'y', 'toX', 'toY'],
      scroll: ['x', 'y', 'deltaY'],
      type: ['text'],
      key: ['key'], hotkey: ['keys', 'key'],
      clipboard_get: [], clipboard_set: ['text'],
    };
    const allowedKeys = Object.hasOwn(ALLOWED_KEYS_BY_ACTION, parsed.action)
      ? ALLOWED_KEYS_BY_ACTION[parsed.action]
      : null;
    if (!allowedKeys) {
      stopReason = 'blocked_by_guardrail';
      finalText = `Action refusée par allowlist : ${parsed.action}`;
      break;
    }
    const execParams = { action: parsed.action };
    for (const k of allowedKeys) {
      if (parsed[k] !== undefined && parsed[k] !== null) execParams[k] = parsed[k];
    }
    let clickPoint = null;
    if (['click', 'double_click', 'right_click', 'mouse_move', 'scroll'].includes(parsed.action) && parsed.x != null && parsed.y != null) {
      const mapped = mapImageCoordToDesktop(parsed.x, parsed.y, shot, parsed.coordSpace || 'image');
      execParams.x = mapped.x;
      execParams.y = mapped.y;
      if (['click', 'double_click', 'right_click'].includes(parsed.action)) {
        clickPoint = { x: mapped.x, y: mapped.y, label: `(${mapped.x},${mapped.y})` };
      }
    } else if (parsed.action === 'drag' && parsed.x != null && parsed.y != null && parsed.toX != null && parsed.toY != null) {
      const m1 = mapImageCoordToDesktop(parsed.x, parsed.y, shot, parsed.coordSpace || 'image');
      const m2 = mapImageCoordToDesktop(parsed.toX, parsed.toY, shot, parsed.coordSpace || 'image');
      execParams.x = m1.x;
      execParams.y = m1.y;
      execParams.toX = m2.x;
      execParams.toY = m2.y;
      clickPoint = { x: m2.x, y: m2.y, label: `drop(${m2.x},${m2.y})` };
    }

    const actionSig = JSON.stringify([execParams.action, execParams.x ?? null, execParams.y ?? null, execParams.name ?? '', execParams.automationId ?? '', execParams.text ?? '', execParams.key ?? execParams.keys ?? '']);
    repeatedActionCount = actionSig === lastActionSignature ? repeatedActionCount + 1 : 1;
    lastActionSignature = actionSig;

    onThought(`Étape ${stepIdx}/${limit} : exécution ${execParams.action}${clickPoint ? ` à (${clickPoint.x}, ${clickPoint.y})` : ''}...`);
    let execRes;
    try {
      execRes = await executeComputerAction(execParams, { ...computerOpts, signal });
    } catch (e) {
      if (signal?.aborted) throw new Error('Annulé.');
      execRes = { ok: false, blocked: Boolean(e?.blocked), error: String(e?.message || e) };
    }

    if (execRes?.matched?.x != null && execRes?.matched?.y != null) {
      clickPoint = { x: execRes.matched.x, y: execRes.matched.y, label: execRes.matched.name || `(${execRes.matched.x},${execRes.matched.y})` };
    }
    lastClickMarker = clickPoint;

    stepRecord.result = execRes;
    steps.push(stepRecord);
    onStep(stepRecord);

    if (execRes?.ok === false) {
      lastActionSummary = `Action ${execParams.action} échouée : ${execRes.error || 'erreur inconnue'}`;
      if (execRes.blocked === true || /arrêt d’urgence|autorisation de fenêtre|hors périmètre|expirée/i.test(String(execRes.error || ''))) {
        stopReason = 'blocked_by_guardrail';
        finalText = `Action bloquée par le confinement PC : ${execRes.error || 'hors périmètre'}`;
        break;
      }
    } else if (execParams.action === 'ocr_screen') {
      lastActionSummary = `OCR lu (${execRes.lineCount ?? 0} lignes) : ${String(execRes.text || '').slice(0, 600)}`;
    } else if (execParams.action === 'ui_tree') {
      const topCtrls = (execRes.controls || []).slice(0, 20).map((c) => `${c.controlType}:"${c.name || c.automationId}"(${c.x},${c.y})`).join(', ');
      lastActionSummary = `UIA "${execRes.windowTitle}" (${execRes.count} contrôles) : ${topCtrls}`;
    } else {
      lastActionSummary = `Action ${execParams.action} exécutée (${clickPoint ? `clic ${clickPoint.x},${clickPoint.y}` : execRes.title || execRes.key || 'ok'}).`;
    }

    // Courte pause pour laisser Windows afficher l'effet du clic/raccourci avant la capture suivante
    if (stepIdx < limit && !signal?.aborted) {
      await sleep(450, signal);
    }
  }

  return {
    ok: finished && !needsConfirmation,
    finished,
    stopReason,
    needsConfirmation,
    confirmationReason,
    chatId: currentChatId,
    model: activeModel,
    stepsCount: steps.length,
    steps,
    text: finalText || (finished ? 'Tâche Computer Use terminée.' : `Boucle Computer Use arrêtée (${stopReason}) après ${steps.length} étape(s).`),
  };
}
