import { acquireProjectMutation, createProjectCheckpoint, listProjectCheckpoints, previewProjectRestore, restoreProjectCheckpoint } from '../../project_checkpoints.mjs';
import { release, contradictions } from '../../task_runtime.mjs';
import { stageReview, loadReview, applyReview, undoReview, compareReview } from '../../review_store.mjs';
import { guidePatch, guidedActions } from '../../guided_modes.mjs';
import { browserConsent, connectorConsent } from '../../browser_consent.mjs';
import { projectActions } from './project_actions.mjs';
import { deferredStore, publicDeferredItems } from '../../deferred_work.mjs';
import { accountActions, executeAccountAction } from './account.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import {
  ATG,
  ANTIGRAVITY_QUOTA_VISIBILITY,
  BUILTIN_WALLPAPERS,
  CONNECTOR_VERSION,
  DEFAULT_IMAGE_MODELS,
  FULL_CASCADE_MAX_FALLBACK_MODELS,
  MCP_TOOL_CATALOG,
  MODEL_POLICIES,
  OFFICIAL_API_BASE_URL,
  QUOTA_STRATEGIES,
  QUOTA_STRATEGY_META,
  REASONING_EFFORTS,
  TRIGGER_MODES,
  WEB_SEARCH_PRESETS,
  acquireGlobalSlot,
  activateRateLimitCredit,
  apiCredentialStatus,
  applyWebSearchPreset,
  assignTeamModels,
  buildComplexityDirective,
  buildPromptBoosterRequest,
  buildReasoningDirective,
  buildTeamSynthesis,
  cancelRemoteChatStream,
  classifyTier,
  clearGlobalCooldown,
  compactChatContext,
  computeAdaptiveToolTurns,
  computeFleetHistoryStats,
  manageDeskDockSandbox,
  deleteCustomWallpaper,
  detectOfficialDesktopApp,
  detectPromptLanguage,
  estimateFsQuotaAfter,
  enrichModelsCatalog,
  estimateAntigravityJobSavings,
  estimateTokens,
  fetchAgentsAndModels,
  fetchChatContext,
  chatBudgetPercent,
  fetchDeskDockStatus,
  fetchImageGenerationModels,
  downloadGeneratedImage,
  fetchModelCatalog,
  fetchQuotaSnapshot,
  fetchUserPersonalization,
  fsJson,
  getGlobalCooldown,
  getModelCooldown,
  getModelPolicy,
  getModelTelemetry,
  fetchLiveAlertsAndNotes,
  fetchRateLimitCredits,
  fetchSavedMessages,
  fetchTokenUsageAnalytics,
  fetchWebSearchDomains,
  forkChatFromMessage,
  getAutoFleetOverview,
  getEscalationModel,
  getRoutingSummaryMatrix,
  globalSlotStatus,
  groupModelsByTier,
  isQuotaExemptModel,
  launchOrFocusDesktopApp,
  listAccounts,
  listWallpapers,
  loadModelPoliciesFile,
  loadState,
  measureAntigravityFootprint,
  modelSupportsClientTools,
  normalizeConnectionSource,
  normalizeProviderTokenUsage,
  normalizeQuotaStrategy,
  normalizeReasoningEffort,
  normalizeTriggerMode,
  openChatInDesktopApp,
  openExternalUrl,
  orderModelsForAvailabilityTest,
  parseFileBlocks,
  parseTaskDirectives,
  pickDuelPair,
  pickModel,
  readLiveJobs,
  readWallpaperFile,
  recordAntigravitySavings,
  recoverState,
  removeAccountProfile,
  removeApiKey,
  requestCancelJob,
  resolveApiKey,
  saveApiKey,
  saveCustomWallpaper,
  saveModelPoliciesFile,
  resolveAuthToken,
  saveState,
  searchCloudChats,
  streamGeneration,
  streamGenerationWithRefusalFallback,
  summarizeRetryReason,
  switchActiveAccount,
  syncAgentsRule,
  syncWorkspaceToFsProject,
  testModelsAvailability,
  toggleSavedMessage,
  updateUserPersonalization,
  upsertAccountProfile,
  webAccessExpiresInMs,
  HISTORY_LIMIT,
  buildApprovalFields,
  prepareVisionAttachments,
  runAutonomousComputerLoop,
  uploadFileToFs,
  VISION_LIVE_INSTRUCTIONS,
} from '../../fs_core.mjs';
import {
  applyGithubUpdate,
  checkAndAutoApplyGithubUpdate,
  checkForGithubUpdate,
  readLocalPluginVersion,
  readUpdateMeta,
} from '../../updater.mjs';
import { executeMediaAction } from '../../media_tools.mjs';
import { checkBetaModules } from '../../beta_checks.mjs';
import { clientStatus, installForTargets } from '../../cli.mjs';
import { clearLogs, countRecentErrors, logEvent, readLogs } from '../../logger.mjs';
import {
  cancelBrowserLogin,
  getBrowserLoginStatus,
  startBrowserLogin,
} from '../../browser_auth.mjs';
import {
  addProjectNote,
  buildTurn1Annex,
  clearProjectMemory,
  getProjectMemory,
  observePromptSignals,
  previewMemory,
  removeProjectNote,
  reviseFact,
  setPreprompt,
} from '../../memory_store.mjs';
import {
  PERMISSION_MODES,
  buildToolInstructions,
  recordActivity, recordToolActivity, recordToolResult,
  isWriteRequested,
  createWorkspaceToolRunner,
  getUndoDiff,
  listUndoEntries,
  toolsForPermissionMode,
  undoLastChange,
} from '../../tools_engine.mjs';
import { desktopAccess, executeComputerAction, getComputerControlProfile } from '../../computer_use.mjs';
import {
  AGENT_ICON_GALLERY,
  buildAgentExecutionBrief,
  deleteAgent,
  getAgent,
  listAgents,
  resetAgent,
  saveAgent,
  toggleAgent,
} from '../../agents_store.mjs';
import { executeCanvasAction } from '../../canvas_tools.mjs';
import { executeThinkingAction, getThinkingSnapshot } from '../../thinking_tools.mjs';
import { executeMcpHubAction, MCP_HUB_CATALOG } from '../../mcp_hub.mjs';
import { buildLocalBeginnerGuide, detectAntigravityPlugins, findUnifiedConnectorById, humanizeMcpSetup } from '../../pc_mcp_scanner.mjs';
let pcScanCacheSummary = null;
let pcScanInFlight = null;
function buildPcScanSummary(res) {
  if (!res?.ok) return null;
  const newApps = (Array.isArray(res.items) ? res.items : [])
    .filter((it) => it.decision === 'new')
    .slice(0, 20)
    .map((it) => ({
      id: it.id,
      name: it.name,
      categoryLabel: it.categoryLabel || it.category || '',
      description: it.description || '',
      badge: it.readiness?.badge || 'Prêt',
      needsApiKey: Boolean(it.readiness?.needsApiKey),
      missingKeys: Array.isArray(it.readiness?.missingKeys) ? it.readiness.missingKeys : [],
      antigravityAssistPrompt: it.readiness?.antigravityAssistPrompt || null,
    }));
  return {
    scannedAt: res.scannedAt,
    totalDetected: res.totalDetected,
    newCount: res.newCount,
    allowedCount: res.allowedCount,
    onDemandCount: res.onDemandCount,
    newApps,
  };
}
function refreshPcScanSummaryBg(force = false) {
  if (pcScanInFlight && !force) return pcScanInFlight;
  pcScanInFlight = executeMcpHubAction({ action: 'scan_pc', force })
    .then((res) => {
      if (res?.ok) pcScanCacheSummary = buildPcScanSummary(res);
      return res;
    })
    .catch(() => null)
    .finally(() => { pcScanInFlight = null; });
  return pcScanInFlight;
}
const PC_SCAN_INTERVAL_MS = 5 * 60 * 1000;
const pcScanAutoTimer = setInterval(() => {
  try {
    const st = loadState();
    if (st.autoPcMcpScan !== false) void refreshPcScanSummaryBg(true);
  } catch { /* ignore */ }
}, PC_SCAN_INTERVAL_MS);
pcScanAutoTimer.unref?.();
import {
  CHROME_EXTENSION_ZIP_PATH,
  ensureChromeBridgeServer,
  executeChromeAction,
  getChromeBridgeStatus,
  stopChromeBridgeServer,
} from '../../chrome_bridge.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
function serviceMtime() {
  try { return statSync(fileURLToPath(import.meta.url)).mtimeMs; } catch { return 0; }
}
const loadedServiceMtime = serviceMtime();

let state = loadState();
let quotaCache = null;
let modelCache = null;
let catalogCache = null;
let imageModelsCache = null;
let updateStatusCache = readUpdateMeta().lastResult || {
  ok: true,
  localVersion: readLocalPluginVersion(),
  updateAvailable: false,
};
const jobs = new Map();
const running = new Map();
const queue = [];
let modelTestController = null;
let modelTestState = {
  running: false,
  startedAt: null,
  finishedAt: null,
  currentModel: null,
  done: 0,
  total: 0,
  availableCount: 0,
  unavailableCount: 0,
  chatsCreated: 0,
  chatsCleaned: 0,
  results: {},
  error: null,
};


const PANEL_INSTRUCTIONS = `Réponds de façon directe et concise en français (pas de blabla), avec le code complet si demandé.`;

const PANEL_CANVAS_INSTRUCTIONS = `Réponds clairement en français. Mets le code ou document complet dans un document Canvas (createDocument) ou en bloc Markdown prêt à copier.`;

const PANEL_PLAN_INSTRUCTIONS = `Propose un plan court et clair (étapes et fichiers clés), sans écrire tout le code.`;

const PANEL_WEB_RESEARCH_INSTRUCTIONS = `Réponds en français de façon claire, structurée et sourcée à partir de la recherche web (privilégie les sources officielles/primaires et cite les liens).`;

const PANEL_PATCH_INSTRUCTIONS = `Donne uniquement les extraits à modifier au format TARGET: puis REPLACE: en blocs de code.`;

const EXECUTION_MODES = new Set(['generate', 'apply', 'plan', 'patch', 'dry-run']);
const ROUTING_PROFILES = new Set(['auto', 'eco', 'fast', 'quality', 'security', 'refactor']);

function profileState(st, profile) {
  const routingProfile = ROUTING_PROFILES.has(profile) ? profile
    : (ROUTING_PROFILES.has(st.routingProfile) ? st.routingProfile : 'auto');
  return { ...st, routingProfile };
}

function panelInstructions(executionMode, {
  reasoningEffort = 'auto',
  enableCanvas = false,
  enableWebSearch = false,
  complexityLevel = 'medium',
  category = 'general',
  promptText = '',
} = {}) {
  const isEn = detectPromptLanguage(promptText) === 'en';
  const base = enableCanvas
    ? PANEL_CANVAS_INSTRUCTIONS
    : (enableWebSearch
      ? PANEL_WEB_RESEARCH_INSTRUCTIONS
      : (executionMode === 'plan'
        ? PANEL_PLAN_INSTRUCTIONS
        : (executionMode === 'patch'
          ? PANEL_PATCH_INSTRUCTIONS
          : (isEn ? 'Reply directly and concisely in English (no fluff), providing complete executable code when requested.' : PANEL_INSTRUCTIONS))));
  return base
    + buildReasoningDirective(reasoningEffort, executionMode)
    + buildComplexityDirective({ complexityLevel, category, executionMode, hasTools: false });
}

function normalizeDelegation(task, requestedMode, requestedProfile, requestedPerm, requestedEffort) {
  const rawTask = String(task ?? '').trim();
  const directives = parseTaskDirectives(rawTask);
  const executionMode = EXECUTION_MODES.has(requestedMode) ? requestedMode : directives.executionMode;
  const routingProfile = ROUTING_PROFILES.has(requestedProfile) ? requestedProfile
    : (ROUTING_PROFILES.has(directives.profile) ? directives.profile : undefined);
  const permissionMode = PERMISSION_MODES.includes(requestedPerm) ? requestedPerm
    : (PERMISSION_MODES.includes(directives.permissionMode) ? directives.permissionMode : undefined);
  const reasoningEffort = REASONING_EFFORTS.includes(requestedEffort) ? requestedEffort
    : (REASONING_EFFORTS.includes(directives.reasoningEffort) ? directives.reasoningEffort : undefined);
  return { task: directives.prompt, rawTask, executionMode, routingProfile, permissionMode, reasoningEffort };
}

// ─── Ciblage explicite du projet (workspaceRoot) ─────────────────────────────
// `lastWorkspaceRoot` reste le chemin mémorisé (compat). `workspaceRootConfirmed` indique qu'il a été
// choisi explicitement (panneau ou fs_delegate MCP) : sans confirmation, aucune écriture silencieuse.

/** Erreur API portant un statut HTTP et un corps `{ ok: false, error, code, ... }`. */
class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.statusCode = status;
    this.code = code;
    this.ok = false;
    Object.assign(this, extra);
  }
}

const WORKSPACE_REASONS = {
  not_absolute: 'le chemin doit être absolu (ex. C:\\Users\\moi\\projet)',
  not_found: 'le dossier est introuvable',
  not_directory: 'ce chemin n’est pas un dossier',
  invalid: 'chemin invalide',
};

/** Valide un chemin de workspace : absolu, existant, dossier. Ne lève jamais. */
function inspectWorkspacePath(raw) {
  const input = String(raw ?? '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!input) return { input: '', root: '', valid: false, reason: 'empty' };
  if (input.includes('\0')) return { input, root: '', valid: false, reason: 'invalid' };
  if (!isAbsolute(input)) return { input, root: '', valid: false, reason: 'not_absolute' };
  const root = resolve(input);
  try {
    if (!statSync(root).isDirectory()) return { input, root: '', valid: false, reason: 'not_directory' };
  } catch {
    return { input, root: '', valid: false, reason: 'not_found' };
  }
  return { input, root, valid: true, reason: null };
}

/** Vue publique du workspace mémorisé (exposée par /api/state, /api/settings, /api/workspace). */
function workspaceView(st, { permissionMode, useClientTools } = {}) {
  const stored = String(st?.lastWorkspaceRoot || '').trim();
  const info = stored ? inspectWorkspacePath(stored) : null;
  const valid = Boolean(info?.valid);
  const confirmed = valid && st?.workspaceRootConfirmed === true;
  const writeMode = isWriteRequested(
    permissionMode ?? st?.permissionMode,
    undefined,
    useClientTools ?? (st?.useClientTools !== false),
  );
  return {
    workspaceRoot: stored || null,
    workspaceName: stored ? (basename(stored.replace(/[\\/]+$/, '')) || stored) : null,
    workspaceRootValid: valid,
    workspaceRootConfirmed: confirmed,
    workspaceRootSource: confirmed ? (st?.workspaceRootSource || 'panel') : null,
    workspaceRootConfirmedAt: confirmed ? (st?.workspaceRootConfirmedAt ?? null) : null,
    workspaceWriteBlocked: writeMode && !confirmed,
  };
}

function persistWorkspace(st, root, source = 'panel') {
  st.lastWorkspaceRoot = root;
  st.workspaceRootConfirmed = true;
  st.workspaceRootSource = source;
  st.workspaceRootConfirmedAt = Date.now();
}

function clearWorkspace(st) {
  st.lastWorkspaceRoot = null;
  delete st.workspaceRootConfirmed;
  delete st.workspaceRootSource;
  delete st.workspaceRootConfirmedAt;
}

/** Applique un `workspaceRoot` reçu du panneau sur `st` (chaîne vide/null = effacer). Lève ApiError 400 si invalide. */
function applyWorkspaceUpdate(st, raw, source = 'panel') {
  if (raw === null || String(raw).trim() === '') {
    clearWorkspace(st);
    return false;
  }
  const info = inspectWorkspacePath(raw);
  if (!info.valid) {
    throw new ApiError(400, 'WORKSPACE_INVALID', `Workspace invalide : ${WORKSPACE_REASONS[info.reason] || WORKSPACE_REASONS.invalid}.`, {
      workspaceRoot: info.input,
      reason: info.reason,
    });
  }
  persistWorkspace(st, info.root, source);
  return true;
}

/**
 * Détermine le workspace cible d'une demande.
 * - `workspaceRoot` explicite : doit être valide (sinon 400), considéré comme confirmé.
 * - sinon : on n'utilise le chemin mémorisé que s'il a déjà été confirmé.
 * - si `requireForWrite` et aucun workspace confirmé : 400 `WORKSPACE_REQUIRED` (jamais d'écriture silencieuse).
 */
function resolveTargetWorkspace(explicitRaw, st, { requireForWrite = false } = {}) {
  const explicitInput = String(explicitRaw ?? '').trim();
  if (explicitInput) {
    const info = inspectWorkspacePath(explicitInput);
    if (!info.valid) {
      throw new ApiError(400, 'WORKSPACE_INVALID', `Workspace invalide : ${WORKSPACE_REASONS[info.reason] || WORKSPACE_REASONS.invalid}.`, {
        workspaceRoot: info.input,
        reason: info.reason,
      });
    }
    return { root: info.root, explicit: true, confirmed: true };
  }
  const view = workspaceView(st);
  if (view.workspaceRootValid && view.workspaceRootConfirmed) {
    return { root: resolve(view.workspaceRoot), explicit: false, confirmed: true };
  }
  if (requireForWrite) {
    const suggestion = view.workspaceRootValid ? view.workspaceRoot : null;
    throw new ApiError(
      400,
      'WORKSPACE_REQUIRED',
      suggestion
        ? `Workspace non confirmé : renseigne ou confirme le dossier du projet (« ${suggestion} ») avant d’autoriser l’écriture, ou passe en mode Lecture / /plan.`
        : 'Aucun workspace défini : renseigne le dossier du projet (chemin absolu) avant d’autoriser l’écriture, ou passe en mode Lecture / /plan.',
      { writeRequested: true, workspaceRoot: view.workspaceRoot, suggestedWorkspaceRoot: suggestion },
    );
  }
  return { root: view.workspaceRootValid ? resolve(view.workspaceRoot) : '', explicit: false, confirmed: false };
}

function panelModelKey(modelId, projectId) {
  const m = String(modelId || '').trim().toLowerCase();
  return projectId ? `panel::project::${projectId}::${m}` : (m ? `panel::${m}` : 'panel');
}

async function preparePanelChat(st, modelId, projectId, onCompacted) {
  if (st.reuseChat === false) return undefined;
  const fullKey = panelModelKey(modelId, projectId);
  const chatId = st.directChats?.[fullKey];
  if (!chatId) return undefined;
  try {
    const context = await fetchChatContext(st, chatId);
    const threshold = Number(st.contextCompactPercent ?? 45);
    if (typeof context?.usagePercent === 'number' && context.usagePercent >= threshold) {
      await compactChatContext(st, chatId);
      onCompacted();
    }
    return chatId;
  } catch (e) {
    if (String(e?.message ?? e).includes('HTTP 404')) {
      delete st.directChats[fullKey];
      saveState(st);
      return undefined;
    }
    return chatId;
  }
}

function rememberPanelChat(chatId, modelId, projectId) {
  if (!chatId) return;
  const st = loadState();
  if (st.reuseChat === false) return;
  const fullKey = panelModelKey(modelId, projectId);
  st.directChats = { ...(st.directChats || {}), [fullKey]: chatId, panel: chatId };
  st.directChatTimestamps = { ...(st.directChatTimestamps || {}), [fullKey]: Date.now(), panel: Date.now() };
  saveState(st);
}

function forgetPanelChat(chatId) {
  if (!chatId) return;
  const st = loadState();
  let changed = false;
  for (const [k, id] of Object.entries(st.directChats || {})) {
    if (id === chatId) {
      delete st.directChats[k];
      changed = true;
    }
  }
  if (changed) saveState(st);
}

let sessionContextCache = null;

async function panelSession(action = 'status') {
  state = loadState();
  const panelKeys = Object.keys(state.directChats || {}).filter((k) => k === 'panel' || k.startsWith('panel::'));
  const chatId = state.directChats?.panel || (panelKeys.length ? state.directChats[panelKeys[panelKeys.length - 1]] : undefined);
  if (action === 'new') {
    if (panelKeys.length) {
      for (const k of panelKeys) delete state.directChats[k];
      saveState(state);
    }
    logEvent('info', 'panel', 'session.new', 'Session du panneau réinitialisée.');
    return { chatId: null, usagePercent: null, message: 'La prochaine demande ouvrira une nouvelle session.' };
  }
  if (!chatId) {
    sessionContextCache = null;
    return { chatId: null, usagePercent: null, message: 'Aucune session active.' };
  }
  const version = state.credentialVersion;
  if (action === 'status' && sessionContextCache?.chatId === chatId &&
      sessionContextCache.version === version && Date.now() - sessionContextCache.at < 30_000) {
    return sessionContextCache.result;
  }
  if (action === 'compact') {
    await compactChatContext(state, chatId);
    logEvent('info', 'panel', 'session.compact', `Contexte panneau compacté (${chatId}).`, { chatId });
  }
  const context = await fetchChatContext(state, chatId).catch(() => ({}));
  const result = { chatId, usagePercent: context?.usagePercent ?? null, message: null };
  sessionContextCache = { chatId, version, at: Date.now(), result };
  return result;
}

async function diagnosticsSnapshot() {
  const st = loadState();
  const credential = await apiCredentialStatus(st);
  let quota = null;
  let api = { verified: false, checkedAt: null, error: null };
  let models = { available: false, source: credential.configured ? 'unverified' : 'not-authenticated', count: 0, checkedAt: null, error: null };
  if (credential.configured) {
    try {
      quota = await fetchQuotaSnapshot(st);
      api = { verified: true, checkedAt: Date.now(), error: null };
    } catch (error) {
      api = { verified: false, checkedAt: Date.now(), error: String(error?.message ?? error).slice(0, 220) };
      logEvent('error', 'panel', 'diagnostics.api_error', api.error);
    }
    try {
      const bundle = await fetchAgentsAndModels(st);
      models = {
        available: bundle.available === true,
        source: bundle.source ?? 'unknown',
        count: bundle.ids?.length ?? 0,
        checkedAt: Date.now(),
        error: null,
      };
    } catch (error) {
      models = { ...models, checkedAt: Date.now(), error: String(error?.message ?? error).slice(0, 220) };
      logEvent('error', 'panel', 'diagnostics.models_error', models.error);
    }
  }
  const session = await panelSession('status').catch(() => ({ chatId: null, usagePercent: null }));
  return {
    credential,
    api,
    models,
    quota: quota ? { remainingPct: quota.remainingPct ?? null, resetAt: quota.resetAt ?? null } : null,
    mcp: {
      name: 'fs-atg',
      version: CONNECTOR_VERSION,
      transport: 'stdio',
      registration: 'declared',
      readOnlyWorkspace: (st.permissionMode || 'acceptEdits') === 'plan' || st.useClientTools === false,
      toolCount: MCP_TOOL_CATALOG.length,
      tools: MCP_TOOL_CATALOG,
      activeJobs: jobs.size,
      queuedJobs: queue.length,
      slots: globalSlotStatus(st),
    },
    antigravityQuota: ANTIGRAVITY_QUOTA_VISIBILITY,
    autoDelegate: st.autoDelegate !== false,
    recentErrors24h: countRecentErrors(),
    session: { savedChatReference: Boolean(session.chatId), usagePercent: session.usagePercent ?? null },
  };
}

const QUOTA_CACHE_TTL_MS = 90_000;
const QUOTA_RETRY_DELAY_MS = 15_000;
let quotaRetryAt = 0;
let quotaInFlight = null;

async function fetchQuota(force = false) {
  state = loadState();
  const credential = await apiCredentialStatus(state);
  if (!credential.configured) {
    quotaCache = null;
    return null;
  }
  const now = Date.now();
  if (!force && quotaCache && now - quotaCache.at < QUOTA_CACHE_TTL_MS) return quotaCache;
  if (!force && quotaRetryAt > now) return quotaCache ? { ...quotaCache, stale: true } : null;
  if (quotaInFlight) return await quotaInFlight;
  quotaInFlight = (async () => {
    try {
      const snap = await fetchQuotaSnapshot(state);
      if (snap && typeof snap.remainingPct === 'number') {
        quotaCache = { ...snap, stale: false };
        quotaRetryAt = 0;
        return quotaCache;
      }
      quotaRetryAt = Date.now() + QUOTA_RETRY_DELAY_MS;
      return quotaCache ? { ...quotaCache, stale: true } : snap;
    } catch (err) {
      quotaRetryAt = Date.now() + QUOTA_RETRY_DELAY_MS;
      if (quotaCache) return { ...quotaCache, stale: true };
      throw err;
    } finally {
      quotaInFlight = null;
    }
  })();
  return await quotaInFlight;
}

// Garde-fou : modelCache / catalogCache ne contiennent JAMAIS un résultat échoué ou vide.
// Un échec transitoire ne remplace donc pas le dernier catalogue valide (l'onglet Modèles ne tombe plus à 0).
const MODEL_CACHE_TTL_MS = 10 * 60_000;
const MODEL_RETRY_DELAY_MS = 15_000; // anti-martelage uniquement : l'échec n'est pas mis en cache
let modelRetryAt = 0;
let catalogRetryAt = 0;

function bundleIsUsable(bundle) {
  return Boolean(bundle?.available && bundle.ids?.length);
}

async function fetchModels(force = false) {
  state = loadState();
  const credential = await apiCredentialStatus(state);
  if (!credential.configured) {
    modelCache = null;
    return { ids: [], agentMap: new Map(), metaMap: new Map(), available: false, source: 'not-authenticated', at: Date.now() };
  }
  if (!force && modelCache && Date.now() - modelCache.at < MODEL_CACHE_TTL_MS) return modelCache;
  const failed = () => ({ ids: [], agentMap: new Map(), metaMap: new Map(), available: false, source: 'unavailable', at: Date.now() });
  if (!force && Date.now() < modelRetryAt) return modelCache || failed();
  let bundle = null;
  let failure = null;
  try {
    bundle = await fetchAgentsAndModels(state);
  } catch (error) {
    failure = error;
  }
  if (bundleIsUsable(bundle)) {
    modelCache = { ...bundle, at: Date.now() };
    modelRetryAt = 0;
    return modelCache;
  }
  modelRetryAt = Date.now() + MODEL_RETRY_DELAY_MS;
  logEvent('warn', 'panel', 'models.refresh_failed', failure ? String(failure?.message ?? failure).slice(0, 220) : 'Liste de modèles vide ou indisponible : dernier catalogue valide conservé.', { hadCache: Boolean(modelCache) });
  if (modelCache) return modelCache;
  if (failure) throw failure;
  return { ...failed(), source: bundle?.source ?? 'unavailable' };
}

async function fetchRawCatalog(force = false) {
  state = loadState();
  const credential = await apiCredentialStatus(state);
  if (!credential.configured) {
    catalogCache = null;
    return { models: [], at: Date.now() };
  }
  if (!force && catalogCache && Date.now() - catalogCache.at < MODEL_CACHE_TTL_MS) return catalogCache;
  if (!force && Date.now() < catalogRetryAt) return catalogCache || { models: [], at: Date.now() };
  const res = await fetchModelCatalog(state).catch(() => null);
  if (Array.isArray(res?.models) && res.models.length) {
    catalogCache = { models: res.models, at: Date.now() };
    catalogRetryAt = 0;
    return catalogCache;
  }
  catalogRetryAt = Date.now() + MODEL_RETRY_DELAY_MS;
  return catalogCache || { models: [], at: Date.now() };
}

async function fetchImageModelsCached(force = false) {
  state = loadState();
  if (!force && imageModelsCache && Date.now() - imageModelsCache.at < MODEL_CACHE_TTL_MS) {
    return imageModelsCache;
  }
  const credential = await apiCredentialStatus(state);
  const res = await fetchImageGenerationModels(credential.configured ? state : null, { force }).catch(() => ({
    available: true,
    source: 'local-fallback',
    models: DEFAULT_IMAGE_MODELS.map((m, idx) => ({ ...m, powerRank: idx + 1, active: false })),
    activeModel: null,
    imageToolEnabled: null,
  }));
  imageModelsCache = { ...res, at: Date.now() };
  return imageModelsCache;
}

function publicView(j) {
  const end = j.endedAt ?? Date.now();
  const tokenMeasurement = j.tokenMeasurement ?? {
    localPromptEstimateTokens: j.inputEstimateTokens ?? null,
    providerUsage: normalizeProviderTokenUsage(j.usage),
  };
  return {
    jobId: j.id || j.jobId,
    client: j.client,
    id: j.id || j.jobId,
    chatId: j.chatId ?? null,
    title: j.title,
    task: j.task || '',
    status: j.status,
    model: j.model,
    requestedModel: j.explicitModel ?? null,
    route: j.routeReason,
    plainReason: j.plainReason ?? null,
    category: j.category ?? null,
    categoryLabel: j.categoryLabel ?? null,
    complexity: j.complexity ?? null,
    elapsedSec: (j.startedAt || j.createdAt) ? Math.max(0, Math.round((end - (j.startedAt || j.createdAt)) / 1000)) : 0,
    receivedChars: j.receivedChars || 0,
    response: j.response ?? j.summary ?? '',
    summary: j.summary,
    filesWritten: j.filesWritten ?? [],
    ...(j.nextHint ? { toolLimitReached: Boolean(j.toolLimitReached), filesRead: j.filesRead ?? [], nextHint: j.nextHint } : {}),
    commandsRun: j.commandsRun ?? [],
    activityLog: j.activityLog ?? [],
    checklist: j.checklist ?? [],
    checkpoint: j.checkpoint ?? null,
    checkpointError: j.checkpointError ?? null,
    workspaceRoot: j.workspaceRoot ?? null,
    activityPhase: j.activityPhase ?? null,
    toolTurns: j.toolTurns ?? 0,
    permissionMode: j.permissionMode ?? null,
    reasoningEffort: j.reasoningEffort ?? null,
    lastThoughts: (j.thoughts || []).slice(-8),
    thoughts: (j.thoughts || []).slice(-12),
    error: j.error,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    usage: j.usage,
    quotaEstimate: j.quotaEstimate ?? null,
    tokenUsage: {
      inputEstimateTokens: tokenMeasurement.localPromptEstimateTokens ?? j.inputEstimateTokens ?? null,
      provider: tokenMeasurement.providerUsage ?? null,
    },
    inputEstimateTokens: j.inputEstimateTokens,
    contextMode: j.contextMode,
    executionMode: j.executionMode ?? 'generate',
    routingProfile: j.routingProfile ?? null,
    slot: j.slot,
    refusals: j.refusals ?? [],
    attemptedModels: j.attemptedModels ?? (j.model ? [j.model] : []),
    triggeredCapabilities: j.triggeredCapabilities ?? null,
    webSearchSources: j.webSearchSources ?? [],
    generatedImages: j.generatedImages ?? [],
    imageJob: Boolean(j.imageJob),
    imagePrompt: j.imagePrompt ?? null,
    requestedImageModel: j.requestedImageModel ?? null,
    canvasDocuments: j.canvasDocuments ?? [],
    canvasPreview: j.canvasPreview ?? null,
    computerSteps: j.computerSteps ?? null,
    antigravitySavings: j.antigravitySavings ?? null,
  };
}

function finishJob(job, status) {
  job.status = status;
  job.endedAt = Date.now();
  running.delete(job.id);
  jobs.delete(job.id);
  state = loadState();
  if (job.toolLimitReached && job.chatId) {
    for (const [key, id] of Object.entries(state.directChats || {})) {
      if (id === job.chatId) delete state.directChats[key];
    }
  }
  if (status === 'done') {
    const durMs = job.startedAt ? Math.max(0, job.endedAt - job.startedAt) : undefined;
    const fw = job.filesWritten?.length || 0;
    const cm = job.commandsRun?.length || 0;
    const wb = job.webSearchSources?.length || 0;
    const doneDetail = [
      fw ? `${fw} fichier(s)` : '',
      cm ? `${cm} cmd` : '',
      wb ? `${wb} source(s)` : '',
      !fw && !cm && !wb && job.response?.length ? `${job.response.length} car.` : '',
    ].filter(Boolean).join(' · ');
    recordActivity(job, 'Terminé', { kind: 'done', status: 'ok', detail: doneDetail || 'Réponse prête', durationMs: durMs });
    job.antigravitySavings = estimateAntigravityJobSavings(job, { waitedInline: false, partsCount: 1 });
    recordAntigravitySavings(state, job.antigravitySavings, { isZeroQuota: isQuotaExemptModel(job.model) });
    logEvent('info', 'panel', 'panel.job.done', `Job panneau ${job.id} terminé (${job.model}, ${job.response?.length ?? 0} car.).`, {
      jobId: job.id,
      model: job.model,
      chars: job.response?.length ?? 0,
    });
  } else if (status === 'error') {
    recordActivity(job, 'Échec de la tâche', { kind: 'error', status: 'error', detail: job.error || 'Erreur inconnue' });
    logEvent('error', 'panel', 'panel.job.error', `Job panneau ${job.id} en échec : ${job.error || 'inconnu'}`, {
      jobId: job.id,
      model: job.model,
      attemptedModels: job.attemptedModels ?? [],
      refusals: job.refusals ?? [],
    });
  } else if (status === 'cancelled') {
    recordActivity(job, 'Annulé par l’utilisateur', { kind: 'error', status: 'info' });
    logEvent('warn', 'panel', 'panel.job.cancelled', `Job panneau ${job.id} annulé.`, { jobId: job.id });
  }
  if (job.teamId) {
    void deferred.recordMember(job.teamId, publicDeferredItems([{
      jobId: job.id,
      status,
      model: job.model || null,
      summary: String(job.summary || job.response || '').slice(0, 220),
      error: job.error ? String(job.error).slice(0, 200) : undefined,
    }])[0]).catch(() => {});
  }
  const stored = {
    ...job,
    response: String(job.response ?? ''),
    summary: String(job.summary ?? '').slice(0, 400),
    thoughts: (job.thoughts || []).slice(-12),
  };
  state.history = [stored, ...(state.history || []).filter((h) => String(h?.jobId || h?.id || '') !== String(job.id))].slice(0, HISTORY_LIMIT);
  saveState(state);
  pump();
}

async function runJob(job) {
  const ac = new AbortController();
  running.set(job.id, ac);
  job.status = 'waiting';
  let thoughtBuf = '';
  const flushThought = () => {
    const t = thoughtBuf.trim();
    if (t) { job.thoughts.push(t); job.thoughts = job.thoughts.slice(-20); }
    thoughtBuf = '';
  };

  try {
    state = profileState(loadState(), job.routingProfile);
    const q = await fetchQuota();
    const [{ ids, agentMap, metaMap }, imgBundle] = await Promise.all([
      fetchModels(),
      fetchImageModelsCached().catch(() => ({ models: DEFAULT_IMAGE_MODELS })),
    ]);
    state = profileState(loadState(), job.routingProfile);
    const effectiveEffort = normalizeReasoningEffort(job.reasoningEffort || state.reasoningEffort, 'auto');
    state.reasoningEffort = effectiveEffort;
    const wsRoot = job.imageJob ? '' : (job.workspaceRoot || (workspaceView(state).workspaceRootConfirmed ? state.lastWorkspaceRoot : '') || '');
    const preUseTools = Boolean(state.useClientTools !== false && wsRoot && job.executionMode !== 'patch');
    const hasImages = Boolean(job.attachScreenshot || job.imagePaths?.length || job.liveComputerMode);
    if (job.requestedImageModel && !imgBundle.models?.some((model) => model.id === job.requestedImageModel)) {
      throw new Error('Le générateur choisi est indisponible. Actualise les modèles d’image.');
    }
    const routingState = job.imageJob ? { ...state, imageModelPreference: job.requestedImageModel || 'auto' } : state;
    const alertsSnap = await fetchLiveAlertsAndNotes(OFFICIAL_API_BASE_URL, fsJson, state).catch(() => ({ degradedProviders: [] }));
    const route = pickModel(job.rawTask ?? job.task, ids, routingState, job.explicitModel, {
      approvedModel: job.approveModel || null,
      metaMap,
      imageModels: imgBundle?.models || null,
      workspaceRoot: wsRoot,
      useClientTools: preUseTools,
      hasImages,
      executionMode: job.executionMode ?? null,
      filesCount: job.files?.length || 0,
      webSearchMode: job.webSearchMode ?? null,
      canvasMode: job.canvasMode ?? null,
      imageGenMode: job.imageGenMode ?? null,
      quotaRemainingPct: q?.remainingPct ?? null,
      cutoffPercent: state.cutoffPercent ?? 15,
      degradedProviders: alertsSnap?.degradedProviders || [],
    });
    if (route.quotaBypass) {
      job.thoughts.push(`Budget chat (${q?.remainingPct?.toFixed?.(0) ?? 0} %) : bascule hors-quota sur ${route.model}.`);
    }
    if (route.needsApproval) {
      // Sécurité : ne jamais transformer « À demander » en erreur technique.
      job.model = route.model;
      job.routeReason = route.reason;
      Object.assign(job, buildApprovalFields(route, state));
      job.approvalPrompt = job.rawTask ?? job.task;
      job.summary = job.approvalMessage;
      finishJob(job, 'needs_approval');
      return;
    }
    job.model = route.model;
    job.category = route.category || 'general';
    job.categoryLabel = route.categoryLabel || null;
    job.imageGenerationModel = route.imageGenerationModel || null;
    job.routeReason = route.reason;
    job.plainReason = route.plainReason || null;
    job.complexity = route.complexity || null;
    job.routingProfile = route.profile === 'auto' ? null : route.profile;
    job.executionMode = job.executionMode ?? route.executionMode ?? 'generate';
    job.permissionMode = job.permissionMode ?? route.permissionMode ?? (PERMISSION_MODES.includes(state.permissionMode) ? state.permissionMode : 'acceptEdits');
    job.reasoningEffort = route.reasoningEffort ?? effectiveEffort;
    job.triggeredCapabilities = {
      category: route.category || 'general',
      categoryLabel: route.categoryLabel || null,
      intent: route.intent || 'general',
      specialty: route.specialty || null,
      webSearch: Boolean(route.enableWebSearch),
      canvas: Boolean(route.enableCanvas),
      imageGen: Boolean(route.enableImageGen),
      imageGenerationModel: route.imageGenerationModel || null,
    };
    job.contextMode = 'minimal';
    recordActivity(job, `Routage · ${route.model}`, {
      kind: 'route',
      status: 'ok',
      detail: route.plainReason || route.categoryLabel || route.reason,
    });

    const useTools = Boolean(
      modelSupportsClientTools(route.model) &&
      state.useClientTools !== false &&
      wsRoot &&
      job.executionMode !== 'patch' &&
      !route.enableCanvas
    );
    const clientTools = useTools ? toolsForPermissionMode(job.permissionMode, job.executionMode, job.capabilities || null) : [];
    job.quotaEstimate = estimateFsQuotaAfter({
      model: route.model,
      remainingPct: q?.remainingPct ?? null,
      promptText: route.prompt,
      hasTools: clientTools.length > 0,
      routingProfile: job.routingProfile,
      reasoningEffort: job.reasoningEffort,
      enableWebSearch: Boolean(route.enableWebSearch),
    });
    if (job.quotaEstimate?.label) {
      job.thoughts.push(job.quotaEstimate.label);
      job.thoughts = job.thoughts.slice(-20);
    }
    const runner = clientTools.length
      ? createWorkspaceToolRunner({
        workspaceRoot: wsRoot,
        permissionMode: job.permissionMode,
        capabilities: job.capabilities || null,
        jobId: job.id,
        onMutation: (list) => { recordActivity(job, 'Fichier modifié'); job.filesWritten = list; job.activityPhase = 'file_done'; },
        onCommand: (list) => { recordActivity(job, 'Fin de commande · code ' + (list.at(-1)?.exitCode ?? 'inconnu')); job.commandsRun = list; job.activityPhase = 'command_done'; },
        onChecklist: (list) => { job.checklist = list; job.activityPhase = 'plan'; },
      })
      : null;

    logEvent('info', 'panel', 'panel.job.start', `Démarrage job panneau ${job.id} (${route.model}).`, { jobId: job.id, model: route.model, tools: clientTools.length, reasoningEffort: job.reasoningEffort, triggers: job.triggeredCapabilities });

    const explicitChat = job.resumeChatId && state.directChats?.[panelModelKey(route.model, job.projectId)] === job.resumeChatId
      ? job.resumeChatId : undefined;
    if (job.resumeChatId && !explicitChat) {
      throw new Error('La conversation ne correspond plus au modèle retenu. Reprends-la ou démarre une nouvelle session.');
    }
    const usePersistent = !job.imageJob && job.executionMode !== 'dry-run' && state.reuseChat !== false;
    const chatId = explicitChat || (usePersistent
      ? await preparePanelChat(state, route.model, job.projectId, () => job.thoughts.push('Contexte de session compacté.'))
      : undefined);
    if (chatId) job.chatId = chatId;

    let finalPrompt = route.prompt;
    if (wsRoot && !chatId) {
      try { observePromptSignals(wsRoot, route.prompt); } catch { /* ignore */ }
      const annex = buildTurn1Annex(wsRoot, { includeShortContext: Boolean(clientTools.length) });
      if (annex) finalPrompt += `\n\n${annex}`;
    }
    let visionFileIds = job.fsFileIds || [];
    if (job.attachScreenshot || job.imagePaths?.length) {
      const vision = await prepareVisionAttachments({
        job: { ...job, workspaceRoot: wsRoot || job.workspaceRoot },
        state,
        permissionMode: job.permissionMode || state.permissionMode || 'acceptEdits',
        executeComputerAction,
        uploadFile: uploadFileToFs,
        onThought: (t) => { job.thoughts.push(t); job.thoughts = job.thoughts.slice(-20); },
      });
      visionFileIds = [...new Set([...visionFileIds, ...vision.fileIds])];
      job.attachedFiles = vision.fileIds.length;
    }
    const visionLive = Boolean(job.liveComputerMode || visionFileIds.length);
    const maxToolTurns = computeAdaptiveToolTurns(job);
    const visionSuffix = visionLive ? VISION_LIVE_INSTRUCTIONS : '';
    job.inputEstimateTokens = estimateTokens(finalPrompt);

    job.thoughts.push('En attente d’un créneau France Student partagé.');
    const lease = await acquireGlobalSlot(state, `panel-${job.id}`, ac.signal);
    let releaseProject;
    job.slot = lease.index + 1;
    job.status = 'running';
    job.activityPhase = 'working';
    job.startedAt = Date.now();
    let liveText = '';
    let result;
    try {
      if (clientTools.length && isWriteRequested(job.permissionMode, job.executionMode, state.useClientTools)) {
        releaseProject = await acquireProjectMutation(wsRoot, { wait: true, signal: ac.signal });
        try {
          job.checkpoint = await createProjectCheckpoint(wsRoot, { jobId: job.id, title: job.title });
        } catch (error) {
          job.checkpointError = error.message;
          logEvent('warn', 'panel', 'checkpoint.skipped', error.message, { jobId: job.id });
        }
      }

      if (job.liveComputerMode && job.permissionMode !== 'plan') {
        const screenIdx = Number.isInteger(job.screenIndex) ? job.screenIndex : (Number(state.selectedScreenIndex ?? 0) || 0);
        const loopRes = await runAutonomousComputerLoop({
          state,
          goal: route.prompt,
          model: route.model,
          chatId,
          screenIndex: screenIdx,
          maxSteps: job.maxComputerSteps || 6,
          permissionMode: job.permissionMode || state.permissionMode || 'acceptEdits',
          reasoningEffort: job.reasoningEffort || 'standard',
          signal: ac.signal,
          executeComputerAction,
          uploadFile: uploadFileToFs,
          streamTurn: (req) => streamGenerationWithRefusalFallback({
            state,
            model: req.model,
            approvedModel: job.approveModel || null,
            availableModels: ids,
            quotaBypass: Boolean(route.quotaBypass),
            quotaRemainingPct: q?.remainingPct ?? null,
            agentMap,
            instructions: req.instructions,
            prompt: req.prompt,
            fileIds: req.fileIds,
            chatId: req.chatId,
            enableWebSearch: false,
            signal: req.signal,
            onChatId: (cid) => {
              if (job.chatId && cid && job.chatId !== cid) forgetPanelChat(job.chatId);
              job.chatId = cid;
              if (usePersistent && cid) rememberPanelChat(cid, job.model || route.model, job.projectId);
            },
            onText: (d) => {
              job.activityPhase = 'response';
              job.receivedChars += d.length;
              liveText += d;
              job.summary = `[Computer Use] ${liveText.slice(-260)}`;
            },
          }),
          onThought: (t) => { job.thoughts.push(t); job.thoughts = job.thoughts.slice(-20); },
          onStep: (s) => {
            job.computerSteps = [...(job.computerSteps || []), s];
            job.toolTurns = job.computerSteps.length;
          },
        });
        flushThought();
        job.chatId = loopRes.chatId ?? job.chatId;
        job.model = loopRes.model ?? job.model;
        if (usePersistent && loopRes.chatId) rememberPanelChat(loopRes.chatId, job.model || route.model, job.projectId);
        job.computerSteps = loopRes.steps;
        job.toolTurns = loopRes.stepsCount;
        job.response = String(loopRes.text || '').slice(0, 160_000);
        job.summary = job.response.slice(0, 400);
        quotaCache = null;
        void fetchQuota(true).catch(() => null);
        finishJob(job, 'done');
        return;
      }
      try {
        result = await streamGenerationWithRefusalFallback({
          state,
          model: route.model,
          fallbackChain: route.fallbackChain,
          mistralFallbackChain: route.mistralFallbackChain,
          maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, ids.length),
          approvedModel: job.approveModel || null,
          availableModels: ids,
          quotaBypass: Boolean(route.quotaBypass),
          quotaRemainingPct: q?.remainingPct ?? null,
          agentMap,
          instructions: (clientTools.length
            ? buildToolInstructions({ clientTools, workspaceRoot: wsRoot, files: job.files, maxToolTurns })
              + buildComplexityDirective({ complexityLevel: route.complexity?.level || 'medium', category: route.category, executionMode: job.executionMode, hasTools: true })
            : panelInstructions(job.executionMode, {
              reasoningEffort: job.reasoningEffort,
              enableCanvas: Boolean(route.enableCanvas),
              enableWebSearch: Boolean(route.enableWebSearch && (route.category === 'web_research' || job.webSearchMode === 'on')),
              complexityLevel: route.complexity?.level || 'medium',
              category: route.category || 'general',
              promptText: route.prompt,
            })) + visionSuffix,
          fallbackInstructions: panelInstructions(job.executionMode, {
            reasoningEffort: job.reasoningEffort,
            enableCanvas: Boolean(route.enableCanvas),
            enableWebSearch: Boolean(route.enableWebSearch && (route.category === 'web_research' || job.webSearchMode === 'on')),
            complexityLevel: route.complexity?.level || 'medium',
            category: route.category || 'general',
            promptText: route.prompt,
          }) + visionSuffix,
          fileIds: visionFileIds,
          projectId: job.projectId,
          prompt: finalPrompt,
          chatId,
          preserveChat: Boolean(explicitChat),
          clientTools,
          enableWebSearch: Boolean(route.enableWebSearch),
          enableCanvas: Boolean(route.enableCanvas),
          enableImageGen: route.enableImageGen ? true : undefined,
          imageGenerationModel: route.imageGenerationModel || undefined,
          reasoningEffort: route.reasoningEffort || job.reasoningEffort || undefined,
          promptCompression: route.promptCompression || null,
          syncReasoning: true,
          executeToolCall: runner ? async (call) => {
            const t0 = Date.now();
            const res = await runner.execute(call);
            recordToolResult(job, call.name, call.arguments, res, Date.now() - t0);
            return res;
          } : null,
          maxToolTurns,
          onToolCall: ({ turn, name, args }) => {
            recordToolActivity(job, name, args);
            job.activityPhase = name === 'run_command' ? 'command'
              : ['read_file', 'list_directory', 'search_files'].includes(name) ? 'read'
              : ['edit_file', 'write_file'].includes(name) ? 'edit' : 'tool';
            job.thoughts.push(`Outil #${turn} : ${name}`);
            job.thoughts = job.thoughts.slice(-20);
          },
          onWebSearch: ({ status, queries, sourcesCount }) => {
            const qText = queries?.length ? `« ${queries[0].slice(0, 56)} »` : '';
            recordActivity(job, status === 'completed' ? 'Recherche Web terminée' : status === 'failed' ? 'Recherche Web échouée' : 'Recherche Web', {
              kind: 'web',
              status: status === 'completed' ? 'ok' : status === 'failed' ? 'error' : 'running',
              detail: [qText, sourcesCount ? `${sourcesCount} source(s)` : ''].filter(Boolean).join(' · '),
            });
            job.activityPhase = status === 'completed' ? 'web_done' : 'web';
            const label = queries?.length ? `Recherche Web : ${queries[0].slice(0, 60)}` : `Recherche Web (${status || 'actif'})`;
            job.thoughts.push(sourcesCount ? `${label} · ${sourcesCount} sources` : label);
            job.thoughts = job.thoughts.slice(-20);
          },
          onImageGenerated: (img) => {
            recordActivity(job, 'Image IA générée', { kind: 'image', status: 'ok', detail: img?.model || img?.status || 'prête' });
            job.activityPhase = 'image';
            job.thoughts.push(`Image IA générée (${img.status || 'ok'})`);
            job.thoughts = job.thoughts.slice(-20);
          },
          onCanvasProgress: (chars) => {
            job.receivedChars += chars;
            job.summary = `Génération Canvas en cours (${job.receivedChars} car.)…`;
          },
          onCanvasDocument: (doc) => {
            const kb = Math.max(0.1, (doc?.content?.length || 0) / 1024).toFixed(1).replace('.', ',');
            recordActivity(job, `Aperçu Canvas · ${doc.title || 'document'}`, { kind: 'canvas', status: 'ok', detail: `${doc.kind || 'html'} · ${kb} ko` });
            job.thoughts.push(`Canvas prêt : ${doc.title} (${doc.kind}, ${doc.content.length} car.)`);
            job.thoughts = job.thoughts.slice(-20);
          },
          signal: ac.signal,
          onChatId: (cid) => {
            if (job.chatId && cid && job.chatId !== cid) forgetPanelChat(job.chatId);
            job.chatId = cid;
            if (usePersistent && cid) rememberPanelChat(cid, job.model || route.model, job.projectId);
          },
          onText: (d) => {
            job.activityPhase = 'response';
            job.receivedChars += d.length;
            liveText += d;
            job.summary = liveText.slice(-300);
          },
          onReasoning: (d) => {
            job.activityPhase = 'reasoning';
            thoughtBuf += d;
            if (thoughtBuf.includes('\n') || thoughtBuf.length > 240) flushThought();
          },
          onRetry: ({ from, to, reason, attempt }) => {
            if (/Session\s+r[ée]initialis[ée]e/i.test(String(reason || '')) && job.chatId) {
              forgetPanelChat(job.chatId);
              job.chatId = undefined;
            }
            job.refusals = [...(job.refusals ?? []), { model: from, reason, retryModel: to }];
            job.model = to;
            const shortReason = summarizeRetryReason(reason);
            const tag = shortReason ? ` (${shortReason})` : '';
            job.routeReason = `${route.reason} · repli ${from} → ${to}${tag}`;
            recordActivity(job, `Repli auto · ${from} → ${to}`, { kind: 'fallback', status: 'info', detail: shortReason || `tentative ${attempt}` });
            job.thoughts.push(`Repli (${attempt}/${Math.max(1, route.fallbackChain?.length || ids.length)}) : ${from} → ${to}${tag}.`);
            job.thoughts = job.thoughts.slice(-20);
          },
        });
      } catch (err) {
        const status = Number(err?.status ?? 0);
        if (!clientTools.length && !explicitChat && !err?.noPlanB && !ac.signal.aborted && status !== 401 && status !== 403 && Boolean(chatId)) {
          job.thoughts.push('Plan B automatique : nouvel essai sur session neuve isolée…');
          result = await streamGenerationWithRefusalFallback({
            state,
            model: route.model,
            fallbackChain: route.fallbackChain,
            mistralFallbackChain: route.mistralFallbackChain,
            maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, ids.length),
            approvedModel: job.approveModel || null,
            availableModels: ids,
            quotaBypass: Boolean(route.quotaBypass),
            quotaRemainingPct: q?.remainingPct ?? null,
            agentMap,
            instructions: panelInstructions(job.executionMode, {
              reasoningEffort: job.reasoningEffort,
              enableCanvas: Boolean(route.enableCanvas),
              enableWebSearch: Boolean(route.enableWebSearch && (route.category === 'web_research' || job.webSearchMode === 'on')),
            }) + visionSuffix,
            fileIds: visionFileIds,
            prompt: route.prompt,
            chatId: undefined,
            projectId: job.projectId,
            clientTools: [],
            enableWebSearch: Boolean(route.enableWebSearch),
            enableCanvas: Boolean(route.enableCanvas),
            enableImageGen: route.enableImageGen ? true : undefined,
            imageGenerationModel: route.imageGenerationModel || undefined,
            reasoningEffort: route.reasoningEffort || job.reasoningEffort || undefined,
            syncReasoning: true,
            executeToolCall: null,
            signal: ac.signal,
            onChatId: (cid) => {
              if (job.chatId && cid && job.chatId !== cid) forgetPanelChat(job.chatId);
              job.chatId = cid;
              if (usePersistent && cid) rememberPanelChat(cid, job.model || route.model, job.projectId);
            },
            onText: (d) => {
              job.activityPhase = 'response';
              job.receivedChars += d.length;
              liveText += d;
              job.summary = liveText.slice(-300);
            },
            onReasoning: (d) => {
              job.activityPhase = 'reasoning';
              thoughtBuf += d;
              if (thoughtBuf.includes('\n') || thoughtBuf.length > 240) flushThought();
            },
          });
        } else {
          throw err;
        }
      }
    } finally {
      await releaseProject?.();
      lease.release();
    }
    flushThought();
    job.chatId = result.chatId ?? job.chatId;
    job.model = result.model ?? job.model;
    if (usePersistent && !result.toolLimitReached && result.chatId) {
      rememberPanelChat(result.chatId, job.model || route.model, job.projectId);
      if (state.autoSyncFsProject && wsRoot) {
        void syncWorkspaceToFsProject(fsJson, state, { workspaceRoot: wsRoot, chatId: result.chatId }).catch(() => null);
      }
    }
    job.refusals = result.refusals ?? job.refusals ?? [];
    job.attemptedModels = result.attemptedModels ?? job.attemptedModels;
    job.toolTurns = result.toolTurns ?? 0;
    if (result.nextHint) {
      Object.assign(job, { toolLimitReached: result.toolLimitReached, filesRead: result.filesRead, nextHint: result.nextHint });
      if (result.toolLimitReached) job.error = `Limite de ${job.toolTurns} tours atteinte. ${job.nextHint}`;
    }
    job.webSearchSources = result.webSearchSources ?? [];
    job.generatedImages = result.generatedImages ?? [];
    job.canvasDocuments = result.canvasDocuments ?? [];
    if (runner) {
      job.filesWritten = runner.getFilesWritten();
      job.commandsRun = runner.getCommandsRun();
    }
    job.tokenMeasurement = result.tokenMeasurement ?? {
      localPromptEstimateTokens: job.inputEstimateTokens,
      providerUsage: normalizeProviderTokenUsage(result.usage),
    };
    job.response = String(result.text ?? '').trim().slice(0, 160_000);
    if ((route.enableCanvas || job.canvasDocuments.length) && job.response) {
      const nativeVisual = job.canvasDocuments.find((d) => ['html', 'svg', 'mermaid'].includes(String(d.kind || '').toLowerCase()));
      const htmlMatch = !nativeVisual ? /```html\s*\n([\s\S]+?)```/i.exec(job.response) : null;
      const svgMatch = (!nativeVisual && !htmlMatch) ? /```svg\s*\n([\s\S]+?)```/i.exec(job.response) : null;
      const mmdMatch = (!nativeVisual && !htmlMatch && !svgMatch) ? /```mermaid\s*\n([\s\S]+?)```/i.exec(job.response) : null;
      const artContent = nativeVisual?.content || htmlMatch?.[1] || svgMatch?.[1] || mmdMatch?.[1] || null;
      const artType = nativeVisual ? String(nativeVisual.kind).toLowerCase() : (htmlMatch ? 'html' : (svgMatch ? 'svg' : (mmdMatch ? 'mermaid' : null)));
      if (artContent && artType) {
        try {
          const cv = await executeCanvasAction({
            action: 'create',
            id: `panel-${job.id}`,
            title: (nativeVisual?.title || job.title.replace(/^\[ATG\]\s*/, '')).slice(0, 60),
            type: artType,
            content: artContent.trim(),
          });
          if (cv?.previewUrl || cv?.url) {
            job.canvasPreview = { id: cv.id, type: artType, url: cv.previewUrl || cv.url, title: nativeVisual?.title || '' };
          }
        } catch { /* non-blocking */ }
      }
    }
    job.summary = job.response.slice(0, 400);
    job.usage = result.usage;
    quotaCache = null;
    void fetchQuota(true).catch(() => null);
    finishJob(job, job.toolLimitReached ? 'error' : 'done');
  } catch (e) {
    flushThought();
    if (ac.signal.aborted) finishJob(job, 'cancelled');
    else {
      job.refusals = e.refusals ?? job.refusals ?? [];
      job.attemptedModels = e.attemptedModels ?? job.attemptedModels;
      if (e?.blockedModel) {
        job.model = e.model || job.explicitModel || job.model;
        job.blockedModel = true;
      }
      job.error = e.message;
      finishJob(job, 'error');
    }
  }
}

function pump() {
  state = loadState();
  const hasTeamOrDuel = queue.some((j) => Boolean(j.teamId || /^\[ATG\]\s*\[Duel/.test(String(j.title || ''))));
  const baseLimit = state.mode === 'eco' ? 1 : (state.maxParallel ?? 3);
  const limit = state.mode === 'eco' ? 1 : Math.max(baseLimit, hasTeamOrDuel ? 4 : baseLimit);
  while (running.size < limit && queue.length) {
    const job = queue.shift();
    void runJob(job);
  }
}

const app = new SidecarApp();
const deferred = deferredStore();

function buildInlineUiPrefsScript(st) {
  const prefs = st?.uiPrefs && typeof st.uiPrefs === 'object' ? st.uiPrefs : {};
  const payload = JSON.stringify({
    theme: typeof prefs.theme === 'string' ? prefs.theme : '',
    motion: typeof prefs.motion === 'string' ? prefs.motion : '',
    glassIntensity: typeof prefs.glassIntensity === 'string' ? prefs.glassIntensity : '',
    glassMode: Boolean(prefs.glassMode),
    wallpaperId: typeof prefs.wallpaperId === 'string' ? prefs.wallpaperId : 'none',
    wallpaperDim: typeof prefs.wallpaperDim === 'number' ? prefs.wallpaperDim : 55,
    wallpaperBlur: typeof prefs.wallpaperBlur === 'number' ? prefs.wallpaperBlur : 8,
    soundDone: Boolean(prefs.soundDone),
    favorites: Array.isArray(prefs.favorites) ? prefs.favorites.slice(0, 30) : [],
    recentModels: Array.isArray(prefs.recentModels) ? prefs.recentModels.slice(0, 15) : [],
    modelsTab: typeof prefs.modelsTab === 'string' ? prefs.modelsTab : 'catalog',
    settingsTab: typeof prefs.settingsTab === 'string' ? prefs.settingsTab : 'essential',
  }).replace(/</g, '\\u003c');
  return `window.__FS_UI_PREFS__=${payload};document.addEventListener('DOMContentLoaded',function(){var p=window.__FS_UI_PREFS__||{};if(p.theme)document.body.dataset.theme=p.theme;if(p.motion)document.body.dataset.motion=p.motion;if(p.glassIntensity)document.body.dataset.glassIntensity=p.glassIntensity;if(p.glassMode)document.body.classList.add('ui-liquid-glass');});`;
}

app.page('/', () => {
  const st = loadState();
  const rawHtml = readFileSync(join(__dirname, 'index.html'), 'utf-8');
  const injected = `<script>${buildInlineUiPrefsScript(st)}</script></head>`;
  const html = rawHtml.includes('</head>') ? rawHtml.replace('</head>', injected) : rawHtml;
  return new Response(html, {
    contentType: 'text/html; charset=utf-8',
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
});
for (const fileName of ['interactions.js', 'interactions.css', 'panel.css', 'panel-api.js', 'panel-state.js', 'setup.js', 'setup.css', 'agents-panel.js', 'agents-panel.css']) {
  app.page(`/${fileName}`, () => {
    const raw = readFileSync(join(__dirname, fileName), 'utf-8');
    const st = statSync(join(__dirname, fileName));
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    return new Response(raw, {
      contentType: fileName.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
      headers: { 'Cache-Control': 'no-cache', ETag: etag },
    });
  });
}
app.page('/logo.png', () => new Response(readFileSync(join(__dirname, 'logo.png')), {
  contentType: 'image/png',
  headers: { 'Cache-Control': 'no-store' },
}));
app.page('/preload.js', () => new Response('', {
  contentType: 'text/javascript; charset=utf-8',
  headers: { 'Cache-Control': 'no-store' },
}));
app.page('/ui-prefs.js', () => new Response(buildInlineUiPrefsScript(loadState()), {
  contentType: 'text/javascript; charset=utf-8',
  headers: { 'Cache-Control': 'no-store' },
}));
app.page('/wallpaper-current', () => {
  const st = loadState();
  const file = readWallpaperFile(st?.uiPrefs?.wallpaperId);
  if (!file) return new Response('', { status: 404, contentType: 'text/plain; charset=utf-8' });
  return new Response(file.bytes, {
    status: 200,
    contentType: file.mimeType,
    headers: { 'Cache-Control': 'no-store' },
  });
});
app.api('/api/wallpaper/file', (data) => {
  const id = String(data?.id || '').trim();
  const file = readWallpaperFile(id);
  if (!file) return { ok: false, error: 'Not found' };
  return { ok: true, id, mimeType: file.mimeType, dataUrl: `data:${file.mimeType};base64,${file.bytes.toString('base64')}` };
}, 'GET');
app.page('/account-panel.js', () => new Response(readFileSync(join(__dirname, 'account-panel.js'), 'utf-8'), {
  contentType: 'text/javascript; charset=utf-8',
  headers: { 'Cache-Control': 'no-store' },
}));
app.api('/api/fs-account', (data) => executeAccountAction(loadState(), data));
app.api('/api/fs-project', async (data) => {
  const snapshot = loadState();
  const ws = workspaceView(snapshot);
  if (!ws.workspaceRootConfirmed) throw new ApiError(400, 'WORKSPACE_REQUIRED', 'Confirme le dossier dans Accueil.');
  const projectId = typeof data?.projectId === 'string' ? data.projectId.trim() : '';
  const project = projectId ? await fsJson(snapshot, 'GET', `/projects/${encodeURIComponent(projectId)}`) : null;
  if (projectId && !project?.id) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Projet France Student introuvable.');
  const st = loadState();
  if (st.credentialVersion !== snapshot.credentialVersion || st.lastWorkspaceRoot !== snapshot.lastWorkspaceRoot) {
    throw new ApiError(409, 'WORKSPACE_CHANGED', 'Le compte ou le dossier a changé. Réessaie.');
  }
  const projects = { ...st.fsWorkspaceProjects };
  if (project) projects[ws.workspaceRoot] = { id: project.id, name: project.name, credentialVersion: st.credentialVersion };
  else delete projects[ws.workspaceRoot];
  st.fsWorkspaceProjects = projects;
  saveState(st);
  return { ok: true, project };
});
app.api('/api/fs-account-actions', () => ({ actions: accountActions() }), 'GET');

app.page('/favicon.ico', () => new Response(readFileSync(join(__dirname, 'favicon.ico')), { contentType: 'image/x-icon' }));

app.api('/api/recover-state', (data) => {
  if (data?.confirmed !== true) throw new Error('Accord requis');
  return recoverState();
});

app.api('/api/live', () => ({
  active: [...[...jobs.values()].map(publicView), ...readLiveJobs().filter((m) => !jobs.has(m.jobId))],
  modelTest: modelTestState,
  thinkingSummary: getThinkingSnapshot(),
}), 'GET');

app.api('/api/state', async () => {
  state = loadState();
  const credential = await apiCredentialStatus(state);
  if (credential.configured && (!quotaCache || Date.now() - quotaCache.at >= QUOTA_CACHE_TTL_MS)) {
    if (quotaCache) {
      // Refresh in background so /api/state returns instantly without dropping or resetting the displayed quota
      void fetchQuota(false).catch(() => null);
    } else {
      await fetchQuota(false).catch(() => null);
    }
  }
  const [modelsBundle, rawCatalog, imageBundle, desktopApp, liveAlerts, powerUps] = await Promise.all([
    fetchModels().catch(() => ({ ids: [], metaMap: new Map(), available: false, source: 'unavailable' })),
    fetchRawCatalog().catch(() => ({ models: [] })),
    fetchImageModelsCached().catch(() => ({ models: DEFAULT_IMAGE_MODELS, source: 'local-fallback', activeModel: null, imageToolEnabled: null })),
    detectOfficialDesktopApp(state).catch(() => ({ installed: false, running: false, configuredSource: 'auto', effectiveSource: 'web', label: 'Site Web' })),
    fetchLiveAlertsAndNotes(OFFICIAL_API_BASE_URL, fsJson, credential.configured ? state : null).catch(() => ({ alerts: [], degradedProviders: [], latestPatchNotes: [] })),
    credential.configured ? fetchRateLimitCredits(fsJson, state).catch(() => ({ availableCount: 0, resets: [] })) : Promise.resolve({ availableCount: 0, resets: [] }),
  ]);
  state = loadState();
  const { ids, metaMap } = modelsBundle;
  const displayIds = modelsBundle.available ? ids : [];
  const modelCatalog = displayIds.length
    ? enrichModelsCatalog(displayIds, metaMap, state, rawCatalog.models).map((m) => ({
      ...m,
      cooldown: getModelCooldown(m.id),
    }))
    : [];
  const routingMatrix = getRoutingSummaryMatrix(displayIds.length ? displayIds : null, state, {
    metaMap,
    imageModels: imageBundle?.models || DEFAULT_IMAGE_MODELS,
  });
  const session = await panelSession('status').catch(() => ({ chatId: state.directChats?.panel ?? null, usagePercent: null }));
  const localActive = [...jobs.values()].map(publicView);
  const mcpActive = readLiveJobs().filter((m) => !jobs.has(m.jobId));
  const wsRoot = state.lastWorkspaceRoot || '';
  const permMode = PERMISSION_MODES.includes(state.permissionMode) ? state.permissionMode : 'acceptEdits';
  const useClientTools = state.useClientTools !== false;
  const wsView = workspaceView(state, { permissionMode: permMode, useClientTools });
  return {
    fsWorkspaceProject: state.fsWorkspaceProjects?.[wsRoot]?.credentialVersion === state.credentialVersion
      ? state.fsWorkspaceProjects?.[wsRoot] || null : null,
    actionMode: state.actionMode || null,
    panelRevision: release.panel,
    release,
    stateRecovery: Boolean(state.stateRecovery),
    serviceStale: serviceMtime() !== loadedServiceMtime,
    uiMtime: (() => { try { return Math.round(statSync(join(__dirname, 'index.html')).mtimeMs); } catch { return 0; } })(),
    hasKey: credential.configured === true,
    credential,
    desktopApp,
    pcScanSummary: (() => {
      if (state.autoPcMcpScan !== false && !pcScanCacheSummary && !pcScanInFlight) {
        void refreshPcScanSummaryBg(false);
      }
      return pcScanCacheSummary;
    })(),
    autoPcMcpScan: state.autoPcMcpScan !== false,
    scanMinutes: state.scanMinutes || 5,
    pcMcpPopupEnabled: state.pcMcpPopupEnabled !== false,
    connectionSource: normalizeConnectionSource(state.connectionSource, 'auto'),
    activeAccountId: state.activeAccountId || 'default',
    autoAccountFailover: state.autoAccountFailover !== false,
    accounts: listAccounts(state),
    authLogin: getBrowserLoginStatus(),
    quota: credential.configured && quotaCache
      ? { ...quotaCache, stale: Boolean(quotaCache.stale || Date.now() - quotaCache.at >= QUOTA_CACHE_TTL_MS) }
      : null,
    uiPrefs: state.uiPrefs && typeof state.uiPrefs === 'object' ? state.uiPrefs : { theme: '', motion: '', glassIntensity: '' },
    wallpapers: listWallpapers(),
    webDomainPreset: String(state.webDomainPreset || 'open'),
    webSearchPresets: Object.values(WEB_SEARCH_PRESETS).map(({ id, label, description }) => ({ id, label, description })),
    autoPromptCompression: state.autoPromptCompression !== false,
    autoSyncFsProject: Boolean(state.autoSyncFsProject),
    liveAlerts,
    powerUps,
    autoFleet: getAutoFleetOverview(displayIds, state, metaMap, { degradedProviders: liveAlerts?.degradedProviders || [] }),
    fleetStats: computeFleetHistoryStats(
      state.history || [],
      (id) => classifyTier(id, state, metaMap?.get?.(id) || null),
      (id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null),
    ),
    cooldown: getGlobalCooldown(state),
    cutoff: state.cutoffPercent,
    mode: state.mode,
    routingProfile: ROUTING_PROFILES.has(state.routingProfile) ? state.routingProfile : 'auto',
    permissionMode: permMode,
    useClientTools,
    computerUseEnabled: state.computerUseEnabled !== false,
    selectedScreenIndex: Number(state.selectedScreenIndex ?? 0),
    liveComputerMode: Boolean(state.liveComputerMode),
    canvasEnabled: state.canvasMode !== 'off',
    deepThinkingEnabled: state.deepThinkingEnabled !== false,
    mediaToolsEnabled: state.mediaToolsEnabled !== false,
    chromeExtensionEnabled: Boolean(state.chromeExtensionEnabled),
    thinkingSummary: getThinkingSnapshot(),
    webSearchMode: normalizeTriggerMode(state.webSearchMode ?? (state.enableWebSearch === false ? 'off' : 'auto'), 'auto'),
    canvasMode: normalizeTriggerMode(state.canvasMode ?? 'auto', 'auto'),
    imageGenMode: normalizeTriggerMode(state.imageGenMode ?? 'auto', 'auto'),
    imageModelPreference: String(state.imageModelPreference || 'auto'),
    preferredModel: String(state.preferredModel || ''),
    imageModels: Array.isArray(imageBundle?.models) ? imageBundle.models : [],
    imageModelsMeta: {
      source: imageBundle?.source || 'local-fallback',
      activeModel: imageBundle?.activeModel || null,
      imageToolEnabled: imageBundle?.imageToolEnabled ?? null,
    },
    routingMatrix,
    smartRouting: state.smartRouting !== false,
    quotaSaver: state.quotaSaver !== false,
    autoUpdate: state.autoUpdate !== false,
    mistralFirstForSimple: state.mistralFirstForSimple !== false,
    opusEconomyGuard: state.opusEconomyGuard !== false,
    specialtyRouting: state.specialtyRouting !== false,
    compactUi: Boolean(state.compactUi),
    liquidGlass: state.liquidGlass !== false,
    lastWorkspaceRoot: wsRoot || null,
    // Projet ciblé : chemin, validité (dossier existant), confirmation explicite, source et blocage d'écriture.
    ...wsView,
    workspace: {
      root: wsView.workspaceRoot,
      name: wsView.workspaceName,
      valid: wsView.workspaceRootValid,
      confirmed: wsView.workspaceRootConfirmed,
      source: wsView.workspaceRootSource,
      confirmedAt: wsView.workspaceRootConfirmedAt,
      writeBlocked: wsView.workspaceWriteBlocked,
    },
    undoEntries: wsRoot ? listUndoEntries(wsRoot, 15) : [],
    projectMemory: (() => {
      const mem = getProjectMemory(wsRoot);
      return { ...mem, conflicts: contradictions((mem.facts || []).map((f) => (f.excluded ? '' : f.text))) };
    })(),
    autoDelegate: state.autoDelegate !== false,
    quotaStrategy: normalizeQuotaStrategy(state.quotaStrategy, 'fs_priority'),
    quotaStrategiesMeta: QUOTA_STRATEGY_META,
    maxParallel: state.maxParallel,
    showReasoning: state.showReasoning !== false,
    reasoningEffort: normalizeReasoningEffort(state.reasoningEffort, 'auto'),
    reuseChat: state.reuseChat !== false,
    contextCompactPercent: state.contextCompactPercent ?? 45,
    contextMode: state.contextMode ?? 'minimal',
    session,
    slots: globalSlotStatus(state),
    modelPolicies: { ...loadModelPoliciesFile(), ...(state.modelPolicies || {}) },
    allowedModels: state.allowedModels,
    blockedModels: state.blockedModels,
    tiers: state.tiers,
    tierModels: groupModelsByTier(displayIds, state, metaMap),
    models: displayIds,
    modelCatalog,
    modelTest: modelTestState,
    telemetry: getModelTelemetry(),
    modelAvailability: { available: Boolean(modelsBundle.available), source: modelsBundle.source ?? 'unavailable' },
    mcp: {
      name: 'fs-atg',
      version: CONNECTOR_VERSION,
      transport: 'stdio',
      registration: 'declared',
      readOnlyWorkspace: permMode === 'plan' || !useClientTools,
      toolCount: MCP_TOOL_CATALOG.length,
      tools: MCP_TOOL_CATALOG,
    },
    footprint: measureAntigravityFootprint(),
    compatibility: detectAntigravityPlugins(),
    antigravityQuota: ANTIGRAVITY_QUOTA_VISIBILITY,
    antigravitySavings: state.antigravitySavings ?? { jobsOffloaded: 0, turnsSavedEst: 0, inputTokensSavedEst: 0, outputTokensSavedEst: 0, totalTokensSavedEst: 0 },
    recentErrors: countRecentErrors(),
    updateStatus: updateStatusCache,
    directChats: state.directChats || {},
    active: [...localActive, ...mcpActive],
    history: (state.history || [])
      .filter((h) => !/^fs_/i.test(String(h?.model || '')))
      .map((h) => (h.jobId ? h : publicView(h))),
  };
}, 'GET');

app.api('/api/clear-history', () => {
  state = loadState();
  state.history = [];
  saveState(state, { replaceHistory: true });
  return { ok: true };
});

app.api('/api/delete-history', (data) => {
  const id = String(data?.id || '').trim();
  if (!id) return { ok: false };
  state = loadState();
  state.history = (state.history || []).filter((h) => String(h.jobId || h.id || '') !== id);
  saveState(state, { replaceHistory: true });
  return { ok: true, remaining: state.history.length };
});

app.api('/api/refresh', async () => {
  clearGlobalCooldown();
  state = loadState();
  const credential = await apiCredentialStatus(state);
  if (!credential.configured) {
    return { quota: null, models: [], modelCatalog: [], credential, modelAvailability: { available: false, source: 'not-authenticated' } };
  }
  const quota = await fetchQuota(true);
  const [modelsBundle, rawCatalog, imageBundle] = await Promise.all([
    fetchModels(true).catch(() => ({ ids: [], metaMap: new Map(), available: false, source: 'unavailable' })),
    fetchRawCatalog(true).catch(() => ({ models: [] })),
    fetchImageModelsCached(true).catch(() => ({ models: DEFAULT_IMAGE_MODELS, source: 'local-fallback', activeModel: null, imageToolEnabled: null })),
  ]);
  state = loadState();
  const displayIds = modelsBundle.available ? modelsBundle.ids : [];
  const modelCatalog = displayIds.length ? enrichModelsCatalog(displayIds, modelsBundle.metaMap, state, rawCatalog.models) : [];
  const routingMatrix = getRoutingSummaryMatrix(displayIds.length ? displayIds : null, state, {
    metaMap: modelsBundle.metaMap,
    imageModels: imageBundle?.models || DEFAULT_IMAGE_MODELS,
  });
  return {
    quota,
    models: displayIds,
    modelCatalog,
    imageModels: Array.isArray(imageBundle?.models) ? imageBundle.models : [],
    imageModelsMeta: {
      source: imageBundle?.source || 'local-fallback',
      activeModel: imageBundle?.activeModel || null,
      imageToolEnabled: imageBundle?.imageToolEnabled ?? null,
    },
    routingMatrix,
    credential,
    modelAvailability: { available: Boolean(modelsBundle.available), source: modelsBundle.source ?? 'unavailable' },
  };
});

app.api('/api/key', async (data) => {
  state = loadState();
  if (data.action === 'reveal') {
    const credential = await apiCredentialStatus(state);
    if (credential.mode === 'web-session') {
      return {
        ok: true,
        hasKey: true,
        apiKey: '',
        credential,
        message: 'Session navigateur active (cookie protégé non affiché).',
      };
    }
    const apiKey = await resolveApiKey(state);
    return { ok: true, hasKey: Boolean(apiKey), apiKey, credential };
  }
  const apiKey = String(data.apiKey ?? '').trim();
  if (data.action === 'clear') await removeApiKey(state);
  else if (apiKey) await saveApiKey(state, apiKey);
  quotaCache = null;
  modelCache = null;
  catalogCache = null;
  const credential = await apiCredentialStatus(loadState());
  if (!credential.configured) return { ok: true, hasKey: false, credential };
  const quota = await fetchQuota(true);
  const [modelsBundle, rawCatalog] = await Promise.all([
    fetchModels(true).catch(() => ({ ids: [], metaMap: new Map(), available: false, source: 'unavailable' })),
    fetchRawCatalog(true).catch(() => ({ models: [] })),
  ]);
  const displayIds = modelsBundle.available ? modelsBundle.ids : [];
  const modelCatalog = displayIds.length ? enrichModelsCatalog(displayIds, modelsBundle.metaMap, loadState(), rawCatalog.models) : [];
  return {
    ok: true,
    hasKey: true,
    credential,
    quota,
    models: displayIds,
    modelCatalog,
    modelAvailability: { available: Boolean(modelsBundle.available), source: modelsBundle.source ?? 'unavailable' },
  };
});

app.api('/api/auth/login-start', async () => {
  const authLogin = await startBrowserLogin({
    onComplete: async () => {
      quotaCache = null;
      modelCache = null;
      catalogCache = null;
      await Promise.all([
        fetchQuota(true).catch(() => null),
        fetchModels(true).catch(() => null),
        fetchRawCatalog(true).catch(() => null),
      ]);
    },
  });
  return { ok: true, authLogin };
});

app.api('/api/auth/login-status', () => ({ ok: true, authLogin: getBrowserLoginStatus() }), 'GET');

app.api('/api/auth/login-cancel', () => ({ ok: true, authLogin: cancelBrowserLogin() }));

app.api('/api/desktop/launch', async (data) => {
  state = loadState();
  const chatId = String(data?.chatId || '').trim();
  const webUrl = chatId ? `https://ia.francestudent.org/c/${encodeURIComponent(chatId)}` : 'https://ia.francestudent.org';
  if (data?.openInWeb) {
    const ok = openExternalUrl(webUrl);
    return { ok, mode: 'web', url: webUrl, message: ok ? 'Ouvert sur ia.francestudent.org.' : 'Impossible d’ouvrir le navigateur.' };
  }
  const res = await launchOrFocusDesktopApp(state, { openWebFallbackUrl: webUrl });
  const desktopApp = await detectOfficialDesktopApp(state, { force: true }).catch(() => null);
  return { ...res, desktopApp };
});

app.api('/api/accounts', async (data) => {
  state = loadState();
  const action = String(data?.action || 'list').trim();

  if (action === 'set-source') {
    state.connectionSource = normalizeConnectionSource(data?.source, 'auto');
    if (typeof data?.desktopAppPath === 'string') state.desktopAppPath = data.desktopAppPath.trim();
    saveState(state);
    const desktopApp = await detectOfficialDesktopApp(state, { force: true });
    return { ok: true, connectionSource: state.connectionSource, desktopApp, message: `Source : ${desktopApp.label}` };
  }

  if (action === 'toggle-failover') {
    state.autoAccountFailover = Boolean(data?.enabled);
    saveState(state);
    return { ok: true, autoAccountFailover: state.autoAccountFailover };
  }

  if (action === 'switch') {
    const res = switchActiveAccount(state, String(data?.accountId || ''));
    quotaCache = null;
    modelCache = null;
    catalogCache = null;
    clearGlobalCooldown();
    const quota = await fetchQuota(true).catch(() => null);
    return { ...res, quota, message: `Compte actif : ${res.account.label}` };
  }

  if (action === 'add-token') {
    const label = String(data?.label || '').trim() || `Compte ${listAccounts(state).length + 1}`;
    const rawKey = String(data?.apiKey || '').trim();
    if (!rawKey) throw new Error('Clé API ou jeton de session requis.');
    const res = await upsertAccountProfile(state, {
      id: data?.accountId || '',
      label,
      email: String(data?.email || '').trim(),
      source: normalizeConnectionSource(data?.source || state.connectionSource, 'auto'),
      apiKey: rawKey,
      setActive: data?.setActive !== false,
    });
    quotaCache = null;
    modelCache = null;
    catalogCache = null;
    const quota = await fetchQuota(true).catch(() => null);
    return { ...res, quota, message: `Compte "${label}" enregistré.` };
  }

  if (action === 'add-web-start') {
    const label = String(data?.label || '').trim() || `Compte ${listAccounts(state).length + 1}`;
    const targetAccountId = `acc-${Date.now().toString(36).slice(-5)}`;
    const authLogin = await startBrowserLogin({
      forceTempProfile: true,
      targetAccountId,
      accountLabel: label,
      onComplete: async () => {
        quotaCache = null;
        modelCache = null;
        catalogCache = null;
        await Promise.all([
          fetchQuota(true).catch(() => null),
          fetchModels(true).catch(() => null),
          fetchRawCatalog(true).catch(() => null),
        ]);
      },
    });
    return { ok: true, targetAccountId, label, authLogin };
  }

  if (action === 'rename') {
    const id = String(data?.accountId || '').trim();
    const label = String(data?.label || '').trim();
    if (!id || !label) throw new Error('ID et nouveau nom requis.');
    const accs = listAccounts(state);
    state.accounts = accs.map(({ active, ...rest }) => (rest.id === id ? { ...rest, label } : rest));
    saveState(state);
    return { ok: true, accounts: listAccounts(state), message: `Compte renommé en "${label}".` };
  }

  if (action === 'remove') {
    const id = String(data?.accountId || '').trim();
    if (!id) throw new Error('ID de compte requis.');
    const res = await removeAccountProfile(state, id);
    quotaCache = null;
    modelCache = null;
    catalogCache = null;
    return { ...res, message: 'Compte retiré.' };
  }

  return {
    ok: true,
    accounts: listAccounts(state),
    activeAccountId: state.activeAccountId || 'default',
    autoAccountFailover: state.autoAccountFailover !== false,
    desktopApp: await detectOfficialDesktopApp(state).catch(() => null),
  };
});

app.api('/api/settings', (data) => {
  state = loadState();
  // Ciblage du projet : validé en premier pour ne rien modifier si le chemin est refusé (400).
  if (data && Object.prototype.hasOwnProperty.call(data, 'workspaceRoot')) {
    applyWorkspaceUpdate(state, data.workspaceRoot, 'panel');
  }
  if (data.mode === 'eco' || data.mode === 'fast') state.mode = data.mode;
  if (['review', 'auto', 'autonomous'].includes(data.actionMode)) state.actionMode = data.actionMode;
  if (typeof data.scanMinutes === 'number' && Number.isFinite(data.scanMinutes)) {
    state.scanMinutes = Math.max(1, Math.min(60, Math.round(data.scanMinutes)));
  }
  if (ROUTING_PROFILES.has(data.routingProfile)) state.routingProfile = data.routingProfile;
  if (typeof data.autoDelegate === 'boolean') {
    state.autoDelegate = data.autoDelegate;
  }
  if (typeof data.quotaStrategy === 'string' && QUOTA_STRATEGIES.includes(normalizeQuotaStrategy(data.quotaStrategy, ''))) {
    state.quotaStrategy = normalizeQuotaStrategy(data.quotaStrategy, 'fs_priority');
  }
  if (PERMISSION_MODES.includes(data.permissionMode)) {
    state.permissionMode = data.permissionMode;
  }
  if (typeof data.useClientTools === 'boolean') {
    state.useClientTools = data.useClientTools;
  }
  if (typeof data.computerUseEnabled === 'boolean') {
    state.computerUseEnabled = data.computerUseEnabled;
  }
  if (typeof data.deepThinkingEnabled === 'boolean') {
    state.deepThinkingEnabled = data.deepThinkingEnabled;
  }
  if (data.webSearchMode !== undefined) {
    state.webSearchMode = normalizeTriggerMode(data.webSearchMode, 'auto');
    state.enableWebSearch = state.webSearchMode !== 'off';
  }
  if (data.canvasMode !== undefined) {
    state.canvasMode = normalizeTriggerMode(data.canvasMode, 'auto');
  } else if (typeof data.canvasEnabled === 'boolean') {
    state.canvasMode = data.canvasEnabled ? (state.canvasMode && state.canvasMode !== 'off' ? state.canvasMode : 'on') : 'off';
  }
  if (data.selectedScreenIndex !== undefined && data.selectedScreenIndex !== null && data.selectedScreenIndex !== '') {
    const si = Number(data.selectedScreenIndex);
    if (Number.isInteger(si) && si >= 0 && si <= 16) state.selectedScreenIndex = si;
  }
  if (typeof data.liveComputerMode === 'boolean') {
    state.liveComputerMode = data.liveComputerMode;
  }
  if (data.uiPrefs && typeof data.uiPrefs === 'object') {
    const prev = state.uiPrefs && typeof state.uiPrefs === 'object' ? state.uiPrefs : {};
    const next = { ...prev };
    if (typeof data.uiPrefs.theme === 'string') next.theme = data.uiPrefs.theme.trim().slice(0, 40);
    if (typeof data.uiPrefs.motion === 'string') next.motion = data.uiPrefs.motion.trim().slice(0, 40);
    if (typeof data.uiPrefs.glassIntensity === 'string') next.glassIntensity = data.uiPrefs.glassIntensity.trim().slice(0, 40);
    if (typeof data.uiPrefs.glassMode === 'boolean') next.glassMode = data.uiPrefs.glassMode;
    if (typeof data.uiPrefs.wallpaperId === 'string') next.wallpaperId = data.uiPrefs.wallpaperId.trim().slice(0, 64) || 'none';
    if (typeof data.uiPrefs.wallpaperDim === 'number' && Number.isFinite(data.uiPrefs.wallpaperDim)) {
      next.wallpaperDim = Math.max(15, Math.min(90, Math.round(data.uiPrefs.wallpaperDim)));
    }
    if (typeof data.uiPrefs.wallpaperBlur === 'number' && Number.isFinite(data.uiPrefs.wallpaperBlur)) {
      next.wallpaperBlur = Math.max(0, Math.min(28, Math.round(data.uiPrefs.wallpaperBlur)));
    }
    if (typeof data.uiPrefs.soundDone === 'boolean') next.soundDone = data.uiPrefs.soundDone;
    if (Array.isArray(data.uiPrefs.favorites)) next.favorites = data.uiPrefs.favorites.filter((x) => typeof x === 'string').slice(0, 30);
    if (Array.isArray(data.uiPrefs.recentModels)) next.recentModels = data.uiPrefs.recentModels.filter((x) => typeof x === 'string').slice(0, 15);
    if (typeof data.uiPrefs.modelsTab === 'string') next.modelsTab = data.uiPrefs.modelsTab.trim().slice(0, 24);
    if (typeof data.uiPrefs.settingsTab === 'string') next.settingsTab = data.uiPrefs.settingsTab.trim().slice(0, 24);
    state.uiPrefs = next;
  }
  if (typeof data.autoPromptCompression === 'boolean') {
    state.autoPromptCompression = data.autoPromptCompression;
  }
  if (typeof data.autoSyncFsProject === 'boolean') {
    state.autoSyncFsProject = data.autoSyncFsProject;
  }
  if (typeof data.autoPcMcpScan === 'boolean') {
    state.autoPcMcpScan = data.autoPcMcpScan;
    if (data.autoPcMcpScan) void refreshPcScanSummaryBg(true);
  }
  if (typeof data.pcMcpPopupEnabled === 'boolean') {
    state.pcMcpPopupEnabled = data.pcMcpPopupEnabled;
  }
  if (typeof data.webDomainPreset === 'string' && WEB_SEARCH_PRESETS[data.webDomainPreset]) {
    state.webDomainPreset = data.webDomainPreset;
  }
  if (data.imageGenMode !== undefined) {
    state.imageGenMode = normalizeTriggerMode(data.imageGenMode, 'auto');
  }
  if (typeof data.imageModelPreference === 'string' && data.imageModelPreference.trim()) {
    state.imageModelPreference = data.imageModelPreference.trim();
  }
  if (typeof data.preferredModel === 'string') {
    const pm = data.preferredModel.trim();
    state.preferredModel = pm === 'auto' ? '' : pm;
  }
  if (typeof data.smartRouting === 'boolean') {
    state.smartRouting = data.smartRouting;
  }
  if (typeof data.quotaSaver === 'boolean') {
    state.quotaSaver = data.quotaSaver;
  }
  if (typeof data.autoUpdate === 'boolean') {
    state.autoUpdate = data.autoUpdate;
  }
  if (typeof data.mistralFirstForSimple === 'boolean') {
    state.mistralFirstForSimple = data.mistralFirstForSimple;
  }
  if (typeof data.mediaToolsEnabled === 'boolean') {
    state.mediaToolsEnabled = data.mediaToolsEnabled;
  }
  if (typeof data.chromeExtensionEnabled === 'boolean') {
    state.chromeExtensionEnabled = data.chromeExtensionEnabled;
    if (state.chromeExtensionEnabled) void ensureChromeBridgeServer();
    else stopChromeBridgeServer();
  }
  if (typeof data.opusEconomyGuard === 'boolean') {
    state.opusEconomyGuard = data.opusEconomyGuard;
  }
  if (typeof data.specialtyRouting === 'boolean') {
    state.specialtyRouting = data.specialtyRouting;
  }
  if (typeof data.compactUi === 'boolean') {
    state.compactUi = data.compactUi;
  }
  if (typeof data.liquidGlass === 'boolean') {
    state.liquidGlass = data.liquidGlass;
  }
  if (typeof data.autoDelegate === 'boolean' || PERMISSION_MODES.includes(data.permissionMode)) {
    syncAgentsRule(state.autoDelegate !== false, state.permissionMode);
    logEvent('info', 'panel', 'settings.policy', `Règles mises à jour : ${state.autoDelegate !== false ? 'Auto' : 'Manuel'} (${state.permissionMode || 'acceptEdits'}).`);
  }
  if (typeof data.cutoffPercent === 'number') state.cutoffPercent = Math.max(0, Math.min(90, data.cutoffPercent));
  if (typeof data.maxParallel === 'number') state.maxParallel = Math.max(1, Math.min(6, data.maxParallel));
  if (typeof data.showReasoning === 'boolean') state.showReasoning = data.showReasoning;
  if (data.reasoningEffort !== undefined) state.reasoningEffort = normalizeReasoningEffort(data.reasoningEffort, state.reasoningEffort || 'deep');
  if (typeof data.reuseChat === 'boolean') state.reuseChat = data.reuseChat;
  if (typeof data.contextCompactPercent === 'number') state.contextCompactPercent = Math.max(45, Math.min(95, data.contextCompactPercent));
  if (['minimal', 'targeted', 'smart'].includes(data.contextMode)) state.contextMode = data.contextMode;
  if (Array.isArray(data.allowedModels)) state.allowedModels = data.allowedModels.map((s) => String(s).trim()).filter(Boolean);
  if (Array.isArray(data.blockedModels)) state.blockedModels = data.blockedModels.map((s) => String(s).trim()).filter(Boolean);
  if (data.modelPolicies && typeof data.modelPolicies === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(data.modelPolicies)) {
      const id = String(k).trim();
      if (id && MODEL_POLICIES.includes(v)) clean[id] = v;
    }
    state.modelPolicies = { ...loadModelPoliciesFile(), ...(state.modelPolicies || {}), ...clean };
  }
  if (data.modelPolicy && typeof data.modelPolicy === 'object') {
    const id = String(data.modelPolicy.id || '').trim();
    const policy = String(data.modelPolicy.policy || '').trim();
    if (id && MODEL_POLICIES.includes(policy)) {
      state.modelPolicies = { ...loadModelPoliciesFile(), ...(state.modelPolicies || {}), [id]: policy };
      logEvent('info', 'panel', 'settings.model_policy', `Politique modèle ${id} → ${policy}.`, { id, policy });
    }
  }
  if (state.modelPolicies && Object.keys(state.modelPolicies).length > 0) {
    saveModelPoliciesFile(state.modelPolicies);
  }
  if (data.tiers && typeof data.tiers === 'object') {
    const cleanArr = (a) => (Array.isArray(a) ? a.map((s) => String(s).trim()).filter(Boolean) : []);
    state.tiers = {
      light: cleanArr(data.tiers.light),
      medium: cleanArr(data.tiers.medium),
      heavy: cleanArr(data.tiers.heavy),
    };
  }
  saveState(state);
  if (typeof data.quotaStrategy === 'string' || typeof data.autoDelegate === 'boolean' || typeof data.permissionMode === 'string') {
    try { syncAgentsRule(state.autoDelegate !== false, state.permissionMode, state.quotaStrategy); } catch { /* ignore */ }
  }
  pump();
  return {
    ok: true,
    autoDelegate: state.autoDelegate !== false,
    quotaStrategy: normalizeQuotaStrategy(state.quotaStrategy, 'fs_priority'),
    permissionMode: state.permissionMode || 'acceptEdits',
    modelPolicies: state.modelPolicies || {},
    blockedModels: state.blockedModels || [],
    ...workspaceView(state),
  };
});

// Définit, confirme ou efface explicitement le projet ciblé : { workspaceRoot: "C:\\chemin\\projet" } (vide/null = effacer).
app.api('/api/workspace', (data) => {
  state = loadState();
  if (!data || !Object.prototype.hasOwnProperty.call(data, 'workspaceRoot')) {
    throw new ApiError(400, 'WORKSPACE_MISSING_FIELD', 'Champ workspaceRoot manquant.');
  }
  const set = applyWorkspaceUpdate(state, data.workspaceRoot, 'panel');
  saveState(state);
  logEvent('info', 'panel', set ? 'workspace.set' : 'workspace.clear', set ? `Workspace ciblé : ${state.lastWorkspaceRoot}` : 'Workspace effacé.');
  return { ok: true, ...workspaceView(state) };
});

app.api('/api/bridge-diagnostics', async () => {
  const probes = [
    ['Chrome', 'Extension testée 1.3.0', () => getChromeBridgeStatus(), (v) => [v.connected ? 'Connecté' : 'Sans liaison', v.extVersion]],
    ['France Student Desktop', 'Client de référence desktop-0.31 · synchronisation locale', () => detectOfficialDesktopApp(loadState(), { force: true }), (v) => [v.running ? (v.readyForAutoSync ? 'Active, synchronisation disponible' : 'Active, synchronisation non confirmée') : v.installed ? 'Installée, fermée' : 'Non détectée', v.installed && v.version !== 'desktop-0.31' ? v.version : null]],
    ['Hub MCP Productivité', '4 ponts natifs (git, fetch, documents, sqlite)', () => executeMcpHubAction({ action: 'list', onlyEnabled: true }), (v) => [`${v?.enabledCount ?? 0} actif(s)`, 'v4.0.0']],
    ['Plugins Antigravity', 'Coexistence sans conflit', () => detectAntigravityPlugins(), (v) => [v.healthy ? `Sain (${v.totalPlugins} plugins)` : 'Conflit détecté', `${v.otherPluginsCount} autres`]],
  ];
  return {
    items: await Promise.all(probes.map(async ([name, expected, probe, describe]) => {
      try {
        const [status, version] = describe(await probe());
        return { name, expected, status, version: version || 'OK' };
      } catch {
        return { name, expected, status: 'Diagnostic indisponible', version: 'Inconnue' };
      }
    })),
  };
});

app.api('/api/desktop-access', async (data) => {
  if (data?.op === 'stop') return desktopAccess('stop');
  if (loadState().computerUseEnabled === false) throw new Error('Bureau désactivé');
  if (data?.op === 'list') {
    const res = await executeComputerAction({ action: 'windows' }, { localPreview: true });
    return { windows: (res.windows || []).filter((w) => w.hwnd), grant: desktopAccess() };
  }
  if (data?.op === 'allow') return desktopAccess('allow', data);
  return desktopAccess();
});

projectActions(app, { workspaceView, modelCache: () => modelCache, profiles: ROUTING_PROFILES });

app.api('/api/review', (data) => {
  const st = loadState();
  const ws = workspaceView(st);
  if (!ws.workspaceRootConfirmed || ws.workspaceRoot !== data?.root) {
    throw new ApiError(409, 'PROJECT_CHANGED', 'Confirmez le projet avant la revue.');
  }
  if (data.action === 'stage') {
    const blocks = parseFileBlocks(String(data.text || ''));
    if (!blocks.length) throw new Error('Aucun bloc de fichier détecté.');
    return stageReview(data.root, blocks);
  }
  if (data.action === 'compare' && loadReview(data.id).workspaceRoot === data.root) {
    return compareReview(data.id, data.path);
  }
  if (!['acceptEdits', 'full'].includes(st.permissionMode) || st.useClientTools === false) {
    throw new ApiError(403, 'WRITE_DISABLED', 'Écriture désactivée.');
  }
  if (loadReview(data.id).workspaceRoot !== data.root) throw new Error('Projet différent.');
  if (data.action === 'apply' && Array.isArray(data.paths)) {
    return applyReview(data.id, { paths: data.paths, selections: data.selections });
  }
  if (data.action === 'undo') return undoReview(data.id);
  throw new Error('Action non reconnue');
});

app.api('/api/computer', async (data) => {
  state = loadState();
  const params = { ...(data || {}) };
  if (params.action === 'screenshot' && params.screenIndex === undefined && !params.deviceName && !params.region && !params.windowTitle) {
    params.screenIndex = Number(state.selectedScreenIndex ?? 0) || 0;
  }
  const activeGrant = desktopAccess();
  return await executeComputerAction(params, {
    permissionMode: state.permissionMode || 'acceptEdits',
    computerUseEnabled: state.computerUseEnabled !== false,
    enforceGrant: Boolean(activeGrant?.until || data?.enforceGrant === true),
  });
});

app.api('/api/thinking', async (data) => {
  state = loadState();
  return await executeThinkingAction(data, {
    deepThinkingEnabled: state.deepThinkingEnabled !== false,
  });
});

app.api('/api/canvas', async (data) => {
  return await executeCanvasAction(data);
});

app.api('/api/agents', async (data) => {
  const op = String(data?.op || 'list').trim().toLowerCase();
  if (op === 'list') {
    const st = loadState();
    const cachedIds = Array.isArray(modelCache?.ids) ? modelCache.ids : [];
    const cred = await apiCredentialStatus(st);
    const hasLiveConn = Boolean(st.hasKey || cred?.configured || cred?.hasKey || cachedIds.length > 0);
    return {
      ok: true,
      agents: listAgents(),
      gallery: AGENT_ICON_GALLERY,
      pcProfile: getComputerControlProfile(),
      autoDelegate: st.autoDelegate !== false,
      connected: hasLiveConn,
      modelCount: cachedIds.length,
    };
  }
  if (op === 'save') {
    const saved = saveAgent(data?.agent || data);
    logEvent('info', 'agents', 'agents.save', `Agent enregistré : ${saved.name} (${saved.id})`);
    return { ok: true, agent: saved, agents: listAgents() };
  }
  if (op === 'toggle') {
    const updated = toggleAgent(data?.id, data?.enabled);
    logEvent('info', 'agents', 'agents.toggle', `Agent ${updated.name} -> ${updated.enabled ? 'actif' : 'inactif'}`);
    return { ok: true, agent: updated, agents: listAgents() };
  }
  if (op === 'delete') {
    const res = deleteAgent(data?.id);
    logEvent('info', 'agents', 'agents.delete', `Agent supprimé : ${res.id}`);
    return { ok: true, deleted: res.id, agents: listAgents() };
  }
  if (op === 'reset') {
    const restored = resetAgent(data?.id);
    logEvent('info', 'agents', 'agents.reset', `Agent réinitialisé : ${restored.name}`);
    return { ok: true, agent: restored, agents: listAgents() };
  }
  if (op === 'run') {
    const agent = getAgent(data?.id);
    if (!agent) throw new ApiError(404, 'AGENT_NOT_FOUND', 'Agent introuvable.');
    if (!agent.enabled) throw new ApiError(400, 'AGENT_DISABLED', `L’agent « ${agent.name} » est désactivé.`);
    const userTask = String(data?.task || '').trim();
    if (!userTask) throw new ApiError(400, 'EMPTY_TASK', 'Indique une tâche à confier à cet agent.');
    const brief = buildAgentExecutionBrief(agent, userTask);
    const st = profileState(loadState(), brief.routingProfile);
    const writeRequested = isWriteRequested(brief.permissionMode, brief.executionMode, st.useClientTools !== false);
    const target = resolveTargetWorkspace(String(data?.workspaceRoot || '').trim(), st, { requireForWrite: writeRequested });
    const job = {
      id: randomUUID().slice(0, 8),
      title: `${ATG} [${agent.name}] ${userTask.split('\n')[0].slice(0, 56)}`,
      task: brief.task,
      rawTask: userTask,
      agentId: agent.id,
      agentName: agent.name,
      workspaceRoot: target.root || undefined,
      explicitModel: brief.explicitModel,
      executionMode: brief.executionMode,
      permissionMode: brief.permissionMode,
      capabilities: brief.capabilities,
      reasoningEffort: st.reasoningEffort || 'deep',
      routingProfile: brief.routingProfile,
      webSearchMode: brief.webSearch,
      liveComputerMode: brief.pcAccess === 'autonomous',
      status: 'queued',
      createdAt: Date.now(),
      receivedChars: 0,
      thoughts: [],
      response: '',
      summary: '',
    };
    jobs.set(job.id, job);
    queue.push(job);
    pump();
    logEvent('info', 'agents', 'agents.run', `Mission lancée via ${agent.name} (${job.id})`);
    return { ok: true, jobId: job.id, agent: agent.name };
  }
  throw new ApiError(400, 'UNKNOWN_OP', `Opération /api/agents inconnue : ${op}`);
});

app.api('/api/fs-personalization', async (data) => {
  state = loadState();
  const action = String(data?.action || 'get').toLowerCase();
  if (action === 'update' || action === 'patch') {
    const allowed = {};
    if (typeof data.documentToolsEnabled === 'boolean') allowed.documentToolsEnabled = data.documentToolsEnabled;
    if (typeof data.imageGenerationToolEnabled === 'boolean') allowed.imageGenerationToolEnabled = data.imageGenerationToolEnabled;
    if (typeof data.memoryEnabled === 'boolean') allowed.memoryEnabled = data.memoryEnabled;
    if (['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(data.gptReasoning)) allowed.gptReasoning = data.gptReasoning;
    if (['open', 'filtered', 'disabled'].includes(data.webSearchMode)) allowed.webSearchMode = data.webSearchMode;
    if (['off', 'lite', 'standard', 'ultra'].includes(data.promptCompression)) allowed.promptCompression = data.promptCompression;
    if (typeof data.imageGenerationModel === 'string' && /^[a-z0-9][a-z0-9._-]{1,64}$/i.test(data.imageGenerationModel.trim())) {
      allowed.imageGenerationModel = data.imageGenerationModel.trim();
    }
    const updated = await updateUserPersonalization(state, allowed);
    if (allowed.imageGenerationModel || typeof allowed.imageGenerationToolEnabled === 'boolean') {
      imageModelsCache = null;
    }
    return { ok: true, personalization: updated };
  }
  const cur = await fetchUserPersonalization(state, { force: Boolean(data?.force) });
  return { ok: true, personalization: cur };
});

app.api('/api/chats', async (data) => {
  state = loadState();
  const action = String(data?.action || 'list').toLowerCase();
  if (action === 'search' && data?.query) {
    const res = await fsJson(state, 'GET', `/chats/search?query=${encodeURIComponent(String(data.query))}`);
    const list = Array.isArray(res) ? res : (res?.data || res?.items || res?.chats || []);
    return { ok: true, chats: list.slice(0, 20) };
  }
  if (action === 'resume' && data?.chatId) {
    const chat = await fsJson(state, 'GET', `/chats/${encodeURIComponent(String(data.chatId))}`);
    const { agentMap } = await fetchModels();
    const model = [...agentMap].find(([, id]) => id === chat.agent?.id)?.[0];
    if (!chat.id || !model) throw new ApiError(400, 'CHAT_AGENT_UNAVAILABLE', 'Le modèle de cette conversation est indisponible.');
    const st = loadState();
    const key = panelModelKey(model, chat.projectId);
    st.directChats = { ...(st.directChats || {}), [key]: chat.id, panel: chat.id };
    saveState(st);
    return { ok: true, chatId: chat.id, title: chat.title, model, projectId: chat.projectId || null, message: 'Conversation prête à reprendre.' };
  }
  const res = await fsJson(state, 'GET', '/chats?limit=20');
  const list = Array.isArray(res) ? res : (res?.data || res?.items || res?.chats || []);
  return { ok: true, chats: list.slice(0, 20), activePanelChatId: state.directChats?.panel || null };
});

app.api('/api/token-activity', async () => {
  state = loadState();
  const res = await fsJson(state, 'GET', '/user/tokenusage');
  return { ok: true, activity: res };
});

app.api('/api/undo/diff', (data) => {
  state = loadState();
  const ws = String(data?.workspaceRoot || state.lastWorkspaceRoot || '').trim();
  if (!ws) throw new Error('Aucun workspace actif.');
  return getUndoDiff(ws, String(data?.undoId || ''));
});

const CONFIG_EXPORT_VERSION = 1;

app.api('/api/config/export', () => {
  state = loadState();
  return {
    ok: true,
    config: {
      fsatgConfigVersion: CONFIG_EXPORT_VERSION,
      connectorVersion: CONNECTOR_VERSION,
      modelPolicies: { ...loadModelPoliciesFile(), ...(state.modelPolicies || {}) },
      routingProfile: state.routingProfile,
      mode: state.mode,
      permissionMode: state.permissionMode,
      reasoningEffort: state.reasoningEffort,
      cutoffPercent: state.cutoffPercent,
      maxParallel: state.maxParallel,
      liquidGlass: state.liquidGlass !== false,
      tiers: state.tiers,
      allowedModels: state.allowedModels || [],
      blockedModels: state.blockedModels || [],
    },
  };
});

app.api('/api/config/import', (data) => {
  const cfg = data?.config;
  if (!cfg || typeof cfg !== 'object' || Number(cfg.fsatgConfigVersion) !== CONFIG_EXPORT_VERSION) {
    throw new Error('Fichier de configuration invalide (fsatgConfigVersion attendu : 1).');
  }
  state = loadState();
  const applied = [];
  if (cfg.modelPolicies && typeof cfg.modelPolicies === 'object' && !Array.isArray(cfg.modelPolicies)) {
    const clean = {};
    for (const [k, v] of Object.entries(cfg.modelPolicies)) {
      const id = String(k).trim();
      if (id && MODEL_POLICIES.includes(v)) clean[id] = v;
    }
    state.modelPolicies = clean;
    saveModelPoliciesFile(clean);
    state.blockedModels = [];
    applied.push('modelPolicies');
  }
  if (ROUTING_PROFILES.has(cfg.routingProfile)) { state.routingProfile = cfg.routingProfile; applied.push('routingProfile'); }
  if (cfg.mode === 'eco' || cfg.mode === 'fast') { state.mode = cfg.mode; applied.push('mode'); }
  if (PERMISSION_MODES.includes(cfg.permissionMode)) { state.permissionMode = cfg.permissionMode; applied.push('permissionMode'); }
  if (cfg.reasoningEffort !== undefined) { state.reasoningEffort = normalizeReasoningEffort(cfg.reasoningEffort, state.reasoningEffort || 'deep'); applied.push('reasoningEffort'); }
  if (typeof cfg.cutoffPercent === 'number') { state.cutoffPercent = Math.max(0, Math.min(90, cfg.cutoffPercent)); applied.push('cutoffPercent'); }
  if (typeof cfg.maxParallel === 'number') { state.maxParallel = Math.max(1, Math.min(6, cfg.maxParallel)); applied.push('maxParallel'); }
  if (typeof cfg.liquidGlass === 'boolean') { state.liquidGlass = cfg.liquidGlass; applied.push('liquidGlass'); }
  const cleanList = (a) => (Array.isArray(a) ? a.map((s) => String(s).trim()).filter(Boolean) : null);
  if (cfg.tiers && typeof cfg.tiers === 'object') {
    state.tiers = {
      light: cleanList(cfg.tiers.light) || state.tiers.light,
      medium: cleanList(cfg.tiers.medium) || state.tiers.medium,
      heavy: cleanList(cfg.tiers.heavy) || state.tiers.heavy,
    };
    applied.push('tiers');
  }
  const allowed = cleanList(cfg.allowedModels);
  if (allowed) { state.allowedModels = allowed; applied.push('allowedModels'); }
  const blocked = cleanList(cfg.blockedModels);
  if (blocked) { state.blockedModels = blocked; applied.push('blockedModels'); }
  saveState(state);
  logEvent('info', 'panel', 'settings.import', `Configuration importée (${applied.join(', ') || 'rien'}).`);
  return { ok: true, applied };
});

// These read-only handlers ignore any action supplied in a query string.
app.api('/api/tasks', () => workQueue({}), 'GET');
app.api('/api/checkpoints', () => projectCheckpoints({ action: 'list' }), 'GET');
app.api('/api/work-queue', workQueue);
app.api('/api/project-checkpoints', projectCheckpoints);

app.api('/api/quota-preview', data => {
  const size = Math.max(1, Math.min(50000, Math.round(Number(data?.size) || 1000)));
  return { estimate: estimateFsQuotaAfter({
    model: String(data?.model || ''), remainingPct: data?.remainingPct,
    promptText: 'x'.repeat(size), hasTools: Boolean(data?.tools),
  }) };
});

async function workQueue(data) {
  const st = loadState();
  const items = (await deferred.list()).filter((item) => item.credentialVersion === st.credentialVersion);
  const item = items.find(record => record.id === data?.id);
  const visible = publicDeferredItems(items, [...readLiveJobs(), ...(st.history || [])]);
  if (data?.action === 'cancel') {
    return { ok: Boolean(['pending', 'paused'].includes(item?.status) && await deferred.cancel(item.id, item.status === 'paused')) };
  }
  if (['pause', 'resume'].includes(data?.action)) {
    if (item?.status === 'team') {
      const member = visible.find(team => team.id === item.id).members.find(agent => agent.jobId === data.jobId);
      if (!member || !['queued', 'waiting', 'running'].includes(member.status)) return { ok: false };
      await deferred.setAgentPause(item.id, member.jobId, data.action === 'pause');
      return { ok: true };
    }
    return { ok: Boolean(item && await deferred[data.action](item.id)) };
  }
  if (data?.action === 'retry') {
    if (item?.status !== 'failed' || !await deferred.retry(item.id)) return { ok: false };
    return { ok: true };
  }
  await Promise.all(visible.filter(row => row.status === 'team').flatMap(team =>
    team.members.map(async member => {
      member.pauseRequested = await deferred.agentPaused(team.id, member.jobId);
    })));
  return { ok: true, items: visible };
}

async function projectCheckpoints(data) {
  const st = loadState();
  const workspace = workspaceView(st);
  if (!workspace.workspaceRootConfirmed) {
    throw new ApiError(400, 'WORKSPACE_REQUIRED', 'Confirme le dossier de projet dans Accueil.');
  }
  const action = data?.action ?? 'list';
  if (action === 'list') return { ok: true, checkpoints: await listProjectCheckpoints(workspace.workspaceRoot) };
  if (action === 'preview') return { ok: true, ...await previewProjectRestore(workspace.workspaceRoot, String(data.id || '')) };
  if (action === 'restore' && data.confirmed === true) {
    if (st.permissionMode === 'plan' || st.useClientTools === false) {
      throw new ApiError(403, 'WRITE_DISABLED', 'Active les permissions d’édition avant la restauration.');
    }
    const result = await restoreProjectCheckpoint(workspace.workspaceRoot, String(data.id || ''), data.token);
    logEvent('info', 'panel', 'checkpoint.restored', `Projet restauré · ${result.restored} fichier(s)`, { id: data.id });
    return { ok: true, ...result };
  }
  throw new ApiError(400, 'CONFIRM_RESTORE', 'Vérifie l’aperçu puis confirme la restauration.');
}

app.api('/api/undo', (data) => {
  state = loadState();
  const ws = String(data?.workspaceRoot || state.lastWorkspaceRoot || '').trim();
  if (!ws) throw new Error('Aucun workspace actif pour /undo.');
  const res = undoLastChange(ws, data?.undoId || null);
  if (res.ok) {
    logEvent('info', 'panel', 'undo.applied', `Restauré ${res.undone.rel} (${res.undone.action}).`, res.undone);
  }
  return { ...res, undoEntries: listUndoEntries(ws, 15) };
});

app.api('/api/update', async (data) => {
  const action = String(data?.action || 'check').toLowerCase();
  if (action === 'apply') {
    const res = await applyGithubUpdate();
    updateStatusCache = res;
    return res;
  }
  const res = await checkForGithubUpdate({ force: Boolean(data?.force) });
  updateStatusCache = res;
  return res;
});

app.api('/api/beta-checks', async () => ({ checks: await checkBetaModules(loadState()) }));

app.api('/api/health', async () => {
  state = loadState();
  const mediaCaps = await executeMediaAction({ action: 'capabilities' }, { mediaToolsEnabled: true }).catch(() => ({ ok: false }));
  return {
    ok: true,
    pluginVersion: readLocalPluginVersion(),
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    media: mediaCaps,
    updateStatus: updateStatusCache,
    directChatsCount: Object.keys(state.directChats || {}).length,
  };
});

app.api('/api/session/reset-model', (data) => {
  const key = String(data?.key || '').trim();
  state = loadState();
  if (!key) return { ok: false, error: 'Clé de session manquante.' };
  if (state.directChats && key in state.directChats) {
    delete state.directChats[key];
    saveState(state);
    return { ok: true, removed: key, directChats: state.directChats };
  }
  return { ok: true, removed: null, directChats: state.directChats || {} };
});

app.api('/api/cli-status', () => ({ clients: clientStatus() }));

app.api('/api/cli-install', (data) => {
  const targets = data?.targets || 'auto';
  const results = installForTargets({ targets, preview: data?.preview === true });
  return { ok: true, results };
});

app.api('/api/memory', (data) => {
  state = loadState();
  const ws = String(data?.workspaceRoot || state.lastWorkspaceRoot || '').trim();
  const action = String(data?.action || 'get');
  if (action === 'preview') {
    if (ws && ws !== state.lastWorkspaceRoot) throw new Error('Projet différent.');
    const blocks = [];
    if (data.skipMemory) blocks.push('Mémoire exclue · nouvelle conversation.');
    else if (ws && state.workspaceRootConfirmed) {
      blocks.push('Projet et préférences · au premier tour, contexte court si outils actifs', previewMemory(ws, { task: String(data.task || ''), includeShortContext: state.useClientTools !== false }));
    }
    if (data.taskNote) blocks.push(`Cette tâche seulement · ${String(data.taskNote).slice(0, 1600)}`);
    return { ok: true, context: blocks.filter(Boolean).join('\n\n') };
  }
  if (['reviseFact', 'deleteFact', 'excludeFact'].includes(action)) reviseFact(data.scope === 'global' ? '' : ws, data);
  else if (action === 'add' || action === 'remember') addProjectNote(ws, data?.text || '');
  else if (action === 'remove' || action === 'forget') removeProjectNote(ws, data?.id || data?.text || '');
  else if (action === 'clear') clearProjectMemory(ws);
  else if (action === 'preprompt') setPreprompt(ws, data?.text ?? '');
  return { ok: true, workspaceRoot: ws || null, projectMemory: getProjectMemory(ws) };
});

app.api('/api/session', async (data) => {
  const action = ['status', 'compact', 'new'].includes(data.action) ? data.action : 'status';
  return await panelSession(action);
});

app.api('/api/diagnostics', async () => await diagnosticsSnapshot());

app.api('/api/feedback', (data) => {
  const st = loadState();
  if (!['utile', 'corriger'].includes(data?.rating) || !st.history?.some((j) => (j.jobId || j.id) === data?.id)) {
    throw new Error('Avis invalide');
  }
  logEvent('info', 'panel', 'feedback', data.rating, {
    jobId: data.id,
    reason: ['exactitude', 'delai', 'cout', 'fichiers', 'tests'].includes(data.reason) ? data.reason : null,
  });
  return { ok: true };
});

app.api('/api/logs', (data) => ({
  entries: readLogs({
    limit: Number(data?.limit) || 80,
    level: data?.level || 'all',
    jobId: data?.jobId || '',
  }),
  recentErrors: countRecentErrors(),
}));

app.api('/api/logs/clear', () => {
  clearLogs();
  return { ok: true, entries: [], recentErrors: 0 };
});

app.api('/api/delegate', async (data) => {
  const rawInput = String(data?.task ?? '').trim();
  const imageJob = typeof data.imageModel === 'string';
  // Workspace explicite envoyé par le panneau (`workspaceRoot`) ; invalide => 400. Sans lui, seul un workspace déjà confirmé sert de repli.
  const explicitWs = imageJob ? '' : String(data?.workspaceRoot ?? '').trim();
  const rememberWs = (target) => {
    if (!target.explicit) return;
    const cur = loadState();
    if (cur.lastWorkspaceRoot !== target.root || cur.workspaceRootConfirmed !== true) {
      persistWorkspace(cur, target.root, 'panel');
      saveState(cur);
      state = cur;
    }
  };
  // Instant local slash commands (FranceStudent_Desktop V.0.9 + project-frstcli parity)
  const remM = !imageJob && /^\/remember\s+([\s\S]+)$/i.exec(rawInput);
  if (remM) {
    const target = resolveTargetWorkspace(explicitWs, loadState());
    rememberWs(target);
    const r = addProjectNote(target.root, remM[1]);
    return { ok: true, localAction: 'remember', message: `Note mémorisée (${r.total} au total).` };
  }
  if (!imageJob && /^\/(?:compact|compacter)(?:\s|$)/i.test(rawInput)) {
    const res = await panelSession('compact');
    return { ok: true, localAction: 'compact', message: res.message || 'Session compactée avec succès.' };
  }
  if (!imageJob && /^\/(?:new|clear)$/i.test(rawInput)) {
    const res = await panelSession('new');
    return { ok: true, localAction: 'new', message: res.message || 'Nouvelle session prête.' };
  }
  if (!imageJob && /^\/undo$/i.test(rawInput)) {
    // /undo modifie le disque : workspace explicite ou déjà confirmé obligatoire.
    const target = resolveTargetWorkspace(explicitWs, loadState(), { requireForWrite: true });
    rememberWs(target);
    const res = undoLastChange(target.root, null);
    return { ok: Boolean(res.ok), localAction: 'undo', message: res.ok ? `Annulé : ${res.undone.rel}` : (res.message || 'Rien à annuler.') };
  }

  const requestedImageModel = imageJob && data.imageModel !== 'auto' ? data.imageModel.trim() : null;
  if (imageJob && data.imageModel !== 'auto' && !requestedImageModel) {
    throw new ApiError(400, 'INVALID_IMAGE_MODEL', 'Choisis un générateur d’image.');
  }
  if (!rawInput) throw new ApiError(400, 'EMPTY_TASK', 'Saisis une demande.');
  const delegation = normalizeDelegation(
    imageJob ? `Génère cette image : ${rawInput}` : data.task, imageJob ? 'generate' : data.executionMode, data.routingProfile,
    imageJob ? 'plan' : data.permissionMode, data.reasoningEffort,
  );
  if (!delegation.task) throw new Error('Tâche vide après les commandes locales.');
  const st = profileState(loadState(), delegation.routingProfile);
  st.reasoningEffort = normalizeReasoningEffort(delegation.reasoningEffort || st.reasoningEffort, 'deep');
  // Garde-fou : jamais d'écriture (acceptEdits/full, hors /plan, /patch, /dry-run) sans workspace valide et confirmé.
  const effectivePerm = delegation.permissionMode || st.permissionMode;
  const writeRequested = isWriteRequested(effectivePerm, delegation.executionMode, st.useClientTools !== false);
  const target = resolveTargetWorkspace(explicitWs, st, { requireForWrite: writeRequested });
  if (!imageJob) rememberWs(target);
  const { ids, metaMap } = await fetchModels().catch(() => ({ ids: [], metaMap: new Map() }));
  const imageModels = imageJob ? (await fetchImageModelsCached()).models : imageModelsCache?.models || DEFAULT_IMAGE_MODELS;
  if (requestedImageModel && !imageModels?.some((model) => model.id === requestedImageModel)) {
    throw new ApiError(400, 'INVALID_IMAGE_MODEL', 'Le générateur choisi est indisponible. Actualise les modèles d’image.');
  }
  const routingState = imageJob ? { ...st, imageModelPreference: requestedImageModel || 'auto' } : st;
  if (ids.length) {
    const wsRoot = imageJob ? '' : target.root;
    const preUseTools = Boolean(st.useClientTools !== false && wsRoot && delegation.executionMode !== 'patch');
    const route = pickModel(delegation.rawTask, ids, routingState, data.model || undefined, {
      approvedModel: data.approveModel || null,
      metaMap,
      imageModels,
      workspaceRoot: wsRoot,
      useClientTools: preUseTools,
      webSearchMode: imageJob ? 'off' : data.webSearch ?? null,
      canvasMode: imageJob ? 'off' : data.canvas ?? null,
      imageGenMode: imageJob ? 'on' : data.imageGen ?? null,
      quotaRemainingPct: typeof quotaCache?.remainingPct === 'number' ? quotaCache.remainingPct : null,
      cutoffPercent: st.cutoffPercent ?? 15,
    });
    if (route.needsApproval) {
      return {
        ok: false,
        needsApproval: true,
        model: route.model,
        reason: route.reason,
        ...buildApprovalFields(route, st),
        task: delegation.rawTask,
      };
    }
  }
  // Approbation en 1 clic depuis l'historique : retire l'entrée « À demander » d'origine.
  const approvalOf = String(data?.approvalOf || '').trim();
  if (approvalOf) {
    state = loadState();
    const before = (state.history || []).length;
    state.history = (state.history || []).filter((h) => !(String(h.jobId || h.id || '') === approvalOf && h.status === 'needs_approval'));
    if (state.history.length !== before) saveState(state, { replaceHistory: true });
  }
  const binding = st.fsWorkspaceProjects?.[target.root];
  const boundProjectId = binding?.credentialVersion === st.credentialVersion ? binding?.id : null;
  const projectId = imageJob ? null
    : typeof data.projectId === 'string' ? data.projectId.trim() || null : boundProjectId;
  if (projectId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId)) {
    throw new ApiError(400, 'INVALID_PROJECT', 'Identifiant de projet France Student invalide.');
  }
  const fsFileIds = !imageJob && Array.isArray(data.fsFileIds)
    ? [...new Set(data.fsFileIds.filter((id) => typeof id === 'string' && /^[a-z0-9._-]{1,120}$/i.test(id)))].slice(0, 6)
    : [];
  const firstLine = delegation.task.split('\n')[0];
  const job = {
    id: randomUUID().slice(0, 8),
    title: `${ATG} ${firstLine.slice(0, 70)}${firstLine.length > 70 ? '…' : ''}`,
    task: delegation.task,
    rawTask: delegation.rawTask,
    workspaceRoot: target.root || undefined,
    explicitModel: data.model || undefined,
    projectId,
    fsFileIds,
    resumeChatId: !imageJob && typeof data.resumeChatId === 'string' ? data.resumeChatId : undefined,
    approveModel: data.approveModel || undefined,
    executionMode: delegation.executionMode,
    permissionMode: delegation.permissionMode,
    reasoningEffort: delegation.reasoningEffort,
    routingProfile: delegation.routingProfile,
    webSearchMode: imageJob ? 'off' : data.webSearch ?? undefined,
    canvasMode: imageJob ? 'off' : data.canvas ?? undefined,
    imageGenMode: imageJob ? 'on' : data.imageGen ?? undefined,
    imageJob,
    imagePrompt: imageJob ? rawInput : null,
    requestedImageModel,
    attachScreenshot: !imageJob && Boolean(data.attachScreenshot),
    screenIndex: Number.isInteger(Number(data.screenIndex)) && Number(data.screenIndex) >= 0 && data.screenIndex !== null && data.screenIndex !== '' ? Number(data.screenIndex) : undefined,
    imagePaths: !imageJob && Array.isArray(data.imagePaths) ? data.imagePaths.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 6) : [],
    liveComputerMode: !imageJob && (typeof data.liveComputerMode === 'boolean' ? data.liveComputerMode : Boolean(loadState().liveComputerMode && data.attachScreenshot)),
    status: 'queued',
    createdAt: Date.now(),
    receivedChars: 0,
    thoughts: [],
    response: '',
    summary: '',
  };
  jobs.set(job.id, job);
  queue.push(job);
  pump();
  return { ok: true, jobId: job.id };
});

app.api('/api/image-result', async (data) => {
  const id = String(data?.jobId || '');
  const st = loadState();
  const job = jobs.get(id) || st.history?.find((item) => String(item.id || item.jobId) === id);
  const image = job?.generatedImages?.find((item) => item.id === data?.imageId && item.chatId && item.messageId);
  if (!image) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'Image indisponible pour cette demande.');
  const result = await downloadGeneratedImage(st, image.chatId, image.messageId, image.id, { signal: AbortSignal.timeout(20_000) });
  const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }[result.contentType];
  if (!extension || result.bytes > 15 * 1024 * 1024) {
    throw new ApiError(422, 'UNSUPPORTED_IMAGE', 'Aperçu indisponible pour ce format ou cette taille.');
  }
  return { dataUrl: result.dataUrl, filename: `image-fs-${id}.${extension}` };
});

app.api('/api/mcp-diagnostics', async (data) => {
  state = loadState();
  const permissionMode = state.permissionMode || 'acceptEdits';
  const { connectors } = await executeMcpHubAction({ action: 'list', onlyEnabled: true }, { permissionMode });
  if (!data?.connectorId) {
    return { connectors: connectors.map(({ id, name }) => ({ id, name })) };
  }
  if (!connectors.some(({ id }) => id === data.connectorId)) {
    throw new ApiError(404, 'MCP_NOT_ENABLED', 'Ce connecteur MCP est indisponible ou désactivé.');
  }
  return executeMcpHubAction({ action: 'ping', connectorId: data.connectorId }, { permissionMode });
});

app.api('/api/mcp-hub', async (data) => {
  state = loadState();
  const ws = String(data?.workspaceRoot || state.lastWorkspaceRoot || '').trim();
  return await executeMcpHubAction(
    { ...(data || {}), workspaceRoot: ws },
    { permissionMode: state.permissionMode || 'acceptEdits' },
  );
});

app.api('/api/mcp/consent', (data) => connectorConsent.manage(data));

app.api('/api/chrome/access', async (data) => {
  if (data?.op !== 'stop' && !loadState().chromeExtensionEnabled) throw new Error('Extension désactivée');
  return browserConsent.manage(data);
});

app.api('/api/chrome/status', async () => {
  state = loadState();
  const enabled = Boolean(state.chromeExtensionEnabled);
  if (!enabled) {
    return await executeChromeAction({ action: 'status' }, { chromeExtensionEnabled: false });
  }
  await ensureChromeBridgeServer();
  const st = await getChromeBridgeStatus();
  return { ...st, enabled: true };
}, 'GET');

app.api('/api/chrome/exec', async (data) => {
  state = loadState();
  const enabled = Boolean(state.chromeExtensionEnabled);
  if (enabled) await ensureChromeBridgeServer();
  return await executeChromeAction(data || {}, {
    permissionMode: state.permissionMode || 'acceptEdits',
    chromeExtensionEnabled: enabled,
  });
});

app.page('/api/chrome/download', () => {
  try {
    const zipBuf = readFileSync(CHROME_EXTENSION_ZIP_PATH);
    return new Response(zipBuf, {
      contentType: 'application/zip',
      headers: {
        'Content-Disposition': 'attachment; filename="fs-atg-chrome-extension.zip"',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response('Archive extension Chrome introuvable.', { status: 404, contentType: 'text/plain; charset=utf-8' });
  }
});

app.api('/api/routing-matrix', async () => {
  state = loadState();
  const [modelsBundle, imageBundle] = await Promise.all([
    fetchModels().catch(() => ({ ids: [], metaMap: new Map(), available: false })),
    fetchImageModelsCached().catch(() => ({ models: DEFAULT_IMAGE_MODELS, source: 'local-fallback', activeModel: null })),
  ]);
  const ids = modelsBundle.available ? modelsBundle.ids : null;
  return {
    ok: true,
    reasoningEffort: normalizeReasoningEffort(state.reasoningEffort, 'standard'),
    routingMatrix: getRoutingSummaryMatrix(ids, state, {
      metaMap: modelsBundle.metaMap,
      imageModels: imageBundle?.models || DEFAULT_IMAGE_MODELS,
    }),
    imageModels: imageBundle?.models || DEFAULT_IMAGE_MODELS,
    imageModelPreference: state.imageModelPreference || 'auto',
  };
}, 'GET');

app.api('/api/image-model', async (data) => {
  state = loadState();
  const model = String(data?.model || 'auto').trim();
  state.imageModelPreference = model || 'auto';
  saveState(state);
  let synced = false;
  if (model && model !== 'auto') {
    const credential = await apiCredentialStatus(state);
    if (credential.configured) {
      try {
        await updateUserPersonalization(state, {
          imageGenerationModel: model,
          ...(typeof data?.enableTool === 'boolean' ? { imageGenerationToolEnabled: data.enableTool } : {}),
        });
        synced = true;
        imageModelsCache = null;
      } catch { /* non-blocking if token lacks scope */ }
    }
  }
  const fresh = await fetchImageModelsCached(synced).catch(() => ({ models: DEFAULT_IMAGE_MODELS, activeModel: model !== 'auto' ? model : null }));
  return {
    ok: true,
    imageModelPreference: state.imageModelPreference,
    syncedToAccount: synced,
    imageModels: fresh.models,
    activeModel: fresh.activeModel,
  };
});

app.api('/api/models/test', () => ({ ok: true, modelTest: modelTestState }), 'GET');

app.api('/api/models/test', async (data) => {
  const action = String(data?.action || 'start').trim().toLowerCase();
  if (action === 'cancel') {
    if (modelTestController) {
      modelTestController.abort();
      modelTestController = null;
    }
    modelTestState = { ...modelTestState, running: false, currentModel: null, finishedAt: Date.now() };
    return { ok: true, cancelled: true, modelTest: modelTestState };
  }
  if (modelTestState.running) {
    return { ok: true, alreadyRunning: true, modelTest: modelTestState };
  }
  state = loadState();
  const credential = await apiCredentialStatus(state);
  if (!credential.configured) {
    throw new ApiError(400, 'AUTH_REQUIRED', 'Connecte-toi à France Student avant de tester les IA.');
  }
  const { ids, agentMap, metaMap } = await fetchModels(true);
  const explicitModel = String(data?.model || '').trim();
  const includeDenied = Boolean(data?.includeDenied);
  const testEffort = normalizeReasoningEffort(data?.reasoningEffort || state.reasoningEffort || 'auto', 'auto');
  const testCategory = String(data?.category || 'general').trim() || 'general';
  const rawTargets = explicitModel
    ? [explicitModel]
    : ids.filter((id) => includeDenied || getModelPolicy(id, state) !== 'deny');
  if (!rawTargets.length) {
    throw new ApiError(400, 'NO_MODELS', 'Aucun modèle autorisé à tester.');
  }
  const plan = orderModelsForAvailabilityTest(rawTargets, state, {
    reasoningEffort: testEffort,
    category: testCategory,
    respectEffortOrder: !explicitModel,
    includeDenied,
  });
  const orderedTargets = plan.ordered.length ? plan.ordered : rawTargets;
  const ac = new AbortController();
  modelTestController = ac;
  const resultsMap = {};
  modelTestState = {
    running: true,
    startedAt: Date.now(),
    finishedAt: null,
    currentModel: orderedTargets[0] || null,
    reasoningEffort: plan.reasoningEffort || testEffort,
    orderLabel: plan.orderLabel,
    orderedModels: orderedTargets,
    done: 0,
    total: orderedTargets.length,
    availableCount: 0,
    unavailableCount: 0,
    chatsCreated: 0,
    chatsCleaned: 0,
    results: resultsMap,
    error: null,
  };
  void (async () => {
    try {
      const testState = loadState();
      const summary = await testModelsAvailability({
        state: testState,
        metaMap,
        models: rawTargets,
        readRemainingBudget: async () => {
          const usage = await fsJson(testState, 'GET', '/user/usage', undefined, ac.signal).catch(() => null);
          return chatBudgetPercent(usage);
        },
        agentMap,
        prompt: 'yo',
        reasoningEffort: testEffort,
        category: testCategory,
        respectEffortOrder: !explicitModel,
        includeDenied,
        cleanupChats: true,
        timeoutMs: 18_000,
        signal: ac.signal,
        onProgress: (p) => {
          resultsMap[p.entry.id] = p.entry;
          const vals = Object.values(resultsMap);
          modelTestState = {
            ...modelTestState,
            running: true,
            currentModel: p.currentModel,
            done: p.done,
            total: p.total,
            availableCount: vals.filter((r) => r.ok).length,
            unavailableCount: vals.filter((r) => !r.ok).length,
            chatsCreated: p.chatsCreated,
            results: { ...resultsMap },
          };
        },
      });
      modelTestState = {
        running: false,
        startedAt: modelTestState.startedAt,
        finishedAt: summary.testedAt,
        currentModel: null,
        reasoningEffort: summary.reasoningEffort || testEffort,
        orderLabel: summary.orderLabel || plan.orderLabel,
        orderedModels: summary.orderedModels || orderedTargets,
        done: summary.done,
        total: summary.total,
        availableCount: summary.availableCount,
        unavailableCount: summary.unavailableCount,
        chatsCreated: summary.chatsCreated,
        chatsCleaned: summary.chatsCleaned,
        skippedForBudget: summary.skippedForBudget,
        results: { ...resultsMap },
        error: null,
      };
      logEvent('info', 'panel', 'models.test.done', `Test IA terminé : ${summary.availableCount}/${summary.total} dispo (${summary.chatsCreated} conv créée(s)).`, {
        available: summary.availableCount,
        total: summary.total,
        chatsCreated: summary.chatsCreated,
      });
    } catch (err) {
      modelTestState = {
        ...modelTestState,
        running: false,
        currentModel: null,
        finishedAt: Date.now(),
        error: String(err?.message || err).slice(0, 180),
      };
    } finally {
      if (modelTestController === ac) modelTestController = null;
    }
  })();
  return { ok: true, started: true, modelTest: modelTestState };
});

app.api('/api/cancel', (data) => {
  const id = String(data?.id || '').trim();
  if (!id) return { ok: false };
  const job = jobs.get(id);
  if (!job) {
    // Job belongs to MCP server (fs_delegate) -> write cross-process cancel signal AND cancel remote stream immediately!
    requestCancelJob(id);
    const liveHit = readLiveJobs().find((m) => (m?.jobId || m?.id) === id);
    if (liveHit?.chatId) {
      void cancelRemoteChatStream(fsJson, loadState(), liveHit.chatId);
    }
    return { ok: true, crossProcess: true, remoteCancelSent: Boolean(liveHit?.chatId) };
  }
  if (job.status === 'queued') {
    const idx = queue.indexOf(job);
    if (idx >= 0) queue.splice(idx, 1);
    finishJob(job, 'cancelled');
  } else {
    if (job.chatId) {
      state = loadState();
      void cancelRemoteChatStream(fsJson, state, job.chatId);
    }
    running.get(id)?.abort();
  }
  return { ok: true, remoteCancelSent: Boolean(job.chatId) };
});

app.api('/api/wallpapers', async (data) => {
  const action = String(data?.action || 'list').trim();
  if (action === 'upload') {
    const saved = saveCustomWallpaper({
      name: data?.name || 'Fond personnalisé',
      dataUrl: data?.dataUrl || '',
      mimeType: data?.mimeType || '',
      base64Data: data?.base64Data || '',
    });
    const st = loadState();
    st.uiPrefs = { ...(st.uiPrefs || {}), wallpaperId: saved.id };
    saveState(st);
    return { ok: true, wallpaper: saved, wallpapers: listWallpapers(), wallpaperId: saved.id };
  }
  if (action === 'delete') {
    const res = deleteCustomWallpaper(data?.id);
    const st = loadState();
    if (st.uiPrefs?.wallpaperId === data?.id) {
      st.uiPrefs = { ...(st.uiPrefs || {}), wallpaperId: 'none' };
      saveState(st);
    }
    return { ok: true, ...res, wallpapers: listWallpapers() };
  }
  return { ok: true, wallpapers: listWallpapers() };
});

app.api('/api/innovations/xray', async (data) => {
  const prompt = String(data?.prompt || '').trim();
  if (!prompt) return { ok: true, empty: true };
  const st = loadState();
  const [modelsBundle, imageBundle] = await Promise.all([
    fetchModels().catch(() => ({ ids: [], metaMap: new Map() })),
    fetchImageModelsCached().catch(() => ({ models: DEFAULT_IMAGE_MODELS })),
  ]);
  const pool = modelsBundle.ids?.length ? modelsBundle.ids : ['claude-opus-5-5', 'gpt-6.3-astra', 'claude-fable-5-2', 'claude-sonnet-5-5', 'gpt-6.2-sol', 'gpt-6.1-terra', 'claude-haiku-5-5', 'gpt-6-luna', 'ministral-14b-latest'];
  const qPct = typeof quotaCache?.remainingPct === 'number' ? quotaCache.remainingPct : 90;
  const alertsSnap = await fetchLiveAlertsAndNotes(OFFICIAL_API_BASE_URL, fsJson, st).catch(() => ({ degradedProviders: [] }));
  const route = pickModel(prompt, pool, st, undefined, {
    metaMap: modelsBundle.metaMap,
    imageModels: imageBundle?.models || DEFAULT_IMAGE_MODELS,
    quotaRemainingPct: qPct,
    cutoffPercent: st.cutoffPercent ?? 15,
    filesCount: Number(data?.filesCount || 0),
    degradedProviders: alertsSnap?.degradedProviders || [],
  });
  const duelPair = pickDuelPair(prompt, pool, st, {
    metaMap: modelsBundle.metaMap,
    quotaRemainingPct: qPct,
    cutoffPercent: st.cutoffPercent ?? 15,
  });
  const quotaEstimate = estimateFsQuotaAfter({
    model: route.model,
    remainingPct: qPct,
    promptText: prompt,
    hasTools: false,
    routingProfile: route.profile,
    reasoningEffort: route.reasoningEffort,
    enableWebSearch: Boolean(route.enableWebSearch),
  });
  return {
    ok: true,
    model: route.model,
    tier: route.tier,
    category: route.category,
    categoryLabel: route.categoryLabel,
    complexity: route.complexity,
    reason: route.reason,
    plainReason: route.plainReason || route.reason,
    promptCompression: route.promptCompression,
    quotaBypass: Boolean(route.quotaBypass),
    quotaEstimate,
    duelPair,
    fallbackChain: (route.fallbackChain || []).slice(0, 6),
    mistralFallbackChain: (route.mistralFallbackChain || []).slice(0, 3),
    triggers: {
      webSearch: Boolean(route.enableWebSearch),
      canvas: Boolean(route.enableCanvas),
      imageGen: Boolean(route.enableImageGen),
      imageModel: route.imageGenerationModel || null,
    },
  };
});

app.api('/api/innovations/boost-prompt', async (data) => {
  const draft = String(data?.prompt || '').trim();
  if (!draft) throw new ApiError(400, 'EMPTY_PROMPT', 'Écris d’abord une idée à améliorer.');
  const st = loadState();
  const { ids, agentMap, metaMap } = await fetchModels();
  const exemptPool = (ids || []).filter((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null) && getModelPolicy(id, st) !== 'deny');
  const boosterModel = exemptPool[0] || 'ministral-14b-latest';
  const req = buildPromptBoosterRequest(draft);
  const res = await streamGeneration({
    state: st,
    model: boosterModel,
    agentMap,
    instructions: req.instructions,
    prompt: req.prompt,
    chatId: undefined,
    enableWebSearch: false,
    enableCanvas: false,
    enableImageGen: false,
    reasoningEffort: 'standard',
    syncReasoning: false,
    timeoutMs: 35_000,
  });
  const rawBoosted = String(res?.text || '').trim();
  const boosted = rawBoosted
    .replace(/^(?:voici(?:\s+un)?\s+prompt[^:\n]*:\s*|here(?:'s|\s+is)\s+(?:the\s+)?(?:improved|optimized)\s+prompt[^:\n]*:\s*)/i, '')
    .replace(/^---+\s*\n?/, '')
    .replace(/\n?---+\s*$/, '')
    .replace(/^["«']|["»']$/g, '')
    .trim();
  if (!boosted) throw new ApiError(502, 'BOOST_EMPTY', 'Aucune reformulation reçue.');
  return { ok: true, boosted, model: boosterModel, quotaBypass: isQuotaExemptModel(boosterModel, metaMap?.get?.(boosterModel) || null) };
});

app.api('/api/innovations/duel', async (data) => {
  const rawTask = String(data?.task || '').trim();
  if (!rawTask) throw new ApiError(400, 'EMPTY_TASK', 'Saisis une demande pour lancer un Duel 2 IA.');
  const st = loadState();
  const [{ ids, metaMap }] = await Promise.all([fetchModels()]);
  const qPct = typeof quotaCache?.remainingPct === 'number' ? quotaCache.remainingPct : null;
  const pair = pickDuelPair(rawTask, ids, st, {
    metaMap,
    quotaRemainingPct: qPct,
    cutoffPercent: st.cutoffPercent ?? 15,
  });
  const models = [pair.primary, pair.challenger].filter(Boolean);
  if (models.length < 2) throw new ApiError(400, 'DUEL_UNAVAILABLE', 'Il faut au moins 2 modèles autorisés pour lancer un Duel.');
  const firstLine = rawTask.split('\n')[0].slice(0, 56);
  const jobIds = [];
  for (let i = 0; i < 2; i++) {
    const m = models[i];
    const job = {
      id: randomUUID().slice(0, 8),
      title: `${ATG} [Duel ${i + 1}/2] ${firstLine}`,
      task: rawTask,
      rawTask,
      workspaceRoot: undefined,
      explicitModel: m,
      executionMode: 'plan',
      permissionMode: 'plan',
      reasoningEffort: st.reasoningEffort || 'auto',
      routingProfile: 'auto',
      status: 'queued',
      createdAt: Date.now() + i,
      receivedChars: 0,
      thoughts: [`Duel 2 IA (${i + 1}/2) : ${m}`],
      response: '',
      summary: '',
    };
    jobs.set(job.id, job);
    queue.push(job);
    jobIds.push(job.id);
  }
  pump();
  return { ok: true, pair, models, jobIds };
});

app.api('/api/innovations/escalate', async (data) => {
  const st = loadState();
  const { ids, metaMap } = await fetchModels();
  const nextModel = getEscalationModel(data?.currentModel || '', data?.category || 'general', ids, st, metaMap);
  return { ok: true, nextModel };
});

app.api('/api/innovations/team', async (data) => {
  const st = loadState();
  if (!(await apiCredentialStatus(st)).configured) {
    throw new ApiError(401, 'NOT_CONFIGURED', 'Connecte-toi à France Student avant de lancer une équipe multi-agent.');
  }
  const topic = String(data?.task || '').trim();
  const preset = String(data?.preset || 'audit_complet').trim();
  const wsRoot = typeof data?.workspaceRoot === 'string' && data.workspaceRoot.trim() ? data.workspaceRoot.trim() : (st.lastWorkspaceRoot || undefined);
  const presetTemplates = {
    audit_complet: {
      title: topic ? `Équipe Audit · ${topic.slice(0, 42)}` : 'Équipe Audit Complet (3 IA)',
      members: [
        { role: 'Architecture & Code', task: topic ? `Analyse l’architecture et la qualité technique pour : ${topic}` : 'Audite la structure du projet et identifie les 3 améliorations prioritaires.' },
        { role: 'Sécurité & Cas limites', task: topic ? `Identifie les failles, bugs subtils et cas limites pour : ${topic}` : 'Repère les risques de sécurité, erreurs silencieuses et cas limites critiques.' },
        { role: 'Relecture 0 % & Synthèse', task: topic ? `Résume en 5 actions concrètes simples et mesurables pour : ${topic}` : 'Propose une feuille de route courte en 5 actions simples et vérifiables.' },
      ],
    },
    code_design_test: {
      title: topic ? `Équipe Build · ${topic.slice(0, 42)}` : 'Équipe Code + Design + Test (3 IA)',
      members: [
        { role: 'Backend & Logique', task: `Conçois le plan backend/données et contrats API propres pour : ${topic || 'la fonctionnalité demandée'}` },
        { role: 'UI & Ergonomie', task: `Propose l’interface, les états (vide/erreur/chargement) et micro-interactions pour : ${topic || 'la fonctionnalité demandée'}` },
        { role: 'QA & Tests (0 %)', task: `Liste les tests unitaires, cas limites et vérifications avant mise en ligne pour : ${topic || 'la fonctionnalité demandée'}` },
      ],
    },
    recherche_critique: {
      title: topic ? `Équipe Recherche · ${topic.slice(0, 42)}` : 'Équipe Recherche + Critique (2 IA)',
      members: [
        { role: 'Recherche Web & Sources', task: `Recherche web approfondie avec sources primaires fiables sur : ${topic || 'le sujet demandé'}` },
        { role: 'Critique 0 % & Vérification', task: `Identifie les pièges courants, biais et points à vérifier concrètement sur : ${topic || 'le sujet demandé'}` },
      ],
    },
  };
  const chosenPreset = presetTemplates[preset] || presetTemplates.audit_complet;
  const rawMembers = Array.isArray(data?.members) && data.members.length >= 2 ? data.members.slice(0, 6) : chosenPreset.members;
  const { ids, metaMap } = await fetchModels();
  const qPct = typeof quotaCache?.remainingPct === 'number' ? quotaCache.remainingPct : null;
  const assigned = assignTeamModels(rawMembers, ids, st, {
    metaMap,
    quotaRemainingPct: qPct,
    cutoffPercent: st.cutoffPercent ?? 15,
  });
  const teamMembers = assigned.map((m) => ({
    jobId: randomUUID().slice(0, 8),
    role: m.role,
    model: m.assignedModel || undefined,
    status: 'queued',
  }));
  const team = await deferred.createTeam({
    title: String(data?.title || chosenPreset.title).slice(0, 120),
    credentialVersion: st.credentialVersion,
    members: teamMembers,
  });
  for (let i = 0; i < assigned.length; i++) {
    const m = assigned[i];
    const tm = teamMembers[i];
    const job = {
      id: tm.jobId,
      teamId: team.id,
      title: `${ATG} [${m.role}] ${(topic || chosenPreset.title).slice(0, 52)}`,
      task: `Rôle : ${m.role}. ${m.task}`,
      rawTask: m.task,
      workspaceRoot: wsRoot,
      explicitModel: m.assignedModel || undefined,
      executionMode: 'plan',
      permissionMode: 'plan',
      reasoningEffort: st.reasoningEffort || 'auto',
      routingProfile: 'auto',
      status: 'queued',
      createdAt: Date.now() + i,
      receivedChars: 0,
      thoughts: [`Équipe multi-agent · ${m.role} → ${m.assignedModel || 'Auto'}`],
      activityLog: [{ at: Date.now(), kind: 'team', status: 'info', label: `Équipe · ${m.role}`, detail: m.assignedModel || 'Auto' }],
      response: '',
      summary: '',
    };
    jobs.set(job.id, job);
    queue.push(job);
  }
  pump();
  return {
    ok: true,
    teamId: team.id,
    title: team.title,
    members: assigned.map((m, i) => ({ jobId: teamMembers[i].jobId, role: m.role, model: m.assignedModel || 'auto' })),
  };
});

app.api('/api/desktop/open-chat', async (data) => {
  const st = loadState();
  return openChatInDesktopApp(data?.chatId || '', st);
});

app.api('/api/innovations/analytics', async (data) => {
  const st = loadState();
  const cred = await apiCredentialStatus(st);
  const days = Math.max(7, Math.min(366, Number(data?.days) || 30));
  const force = Boolean(data?.force);
  const [tokenUsage, powerUps, alerts, webDomains] = await Promise.all([
    cred.configured ? fetchTokenUsageAnalytics(fsJson, st, { days, force }).catch((e) => ({ error: e.message, last7Days: [] })) : Promise.resolve(null),
    cred.configured ? fetchRateLimitCredits(fsJson, st, { force }).catch(() => ({ availableCount: 0, resets: [] })) : Promise.resolve({ availableCount: 0, resets: [] }),
    fetchLiveAlertsAndNotes(OFFICIAL_API_BASE_URL, fsJson, cred.configured ? st : null, { force }).catch(() => ({ alerts: [], degradedProviders: [], latestPatchNotes: [] })),
    cred.configured ? fetchWebSearchDomains(fsJson, st).catch(() => null) : Promise.resolve(null),
  ]);
  return { ok: true, tokenUsage, powerUps, alerts, webDomains, webDomainPreset: st.webDomainPreset || 'open' };
});

app.api('/api/guided', (data) => {
  const st = loadState();
  if (data?.op === 'save') {
    Object.assign(st, guidePatch(st, data));
    saveState(st);
    state = st;
    if (data.skip !== true) {
      try { syncAgentsRule(st.autoDelegate !== false, st.permissionMode, st.quotaStrategy); } catch { /* ignore */ }
    }
    if (data.features === true) void ensureChromeBridgeServer().catch(() => {});
  }
  if (data?.op === 'answer') {
    guidedActions.answer(data.id, data.allow);
    return { ok: true };
  }
  return {
    ok: true,
    guided: true,
    finished: st.guidedVersion === 1,
    mode: st.actionMode ?? null,
    limited: st.permissionMode !== 'full' || st.useClientTools === false,
    frequency: !st.autoDelegate ? 'manual' : st.quotaStrategy === 'balanced' ? 'balanced' : st.quotaStrategy === 'fs_only' ? 'only' : 'priority',
  };
});

app.api('/api/guided/pending', () => ({ items: guidedActions.list() }), 'GET');

let setupItems = new Map();
app.api('/api/guided/catalog', async () => {
  const scan = await executeMcpHubAction({ action: 'scan_pc', force: true });
  if (!scan?.ok) throw new Error('Impossible de vérifier les composants locaux.');
  const items = (scan.items || []).map((row) => {
    const c = findUnifiedConnectorById(row.id, MCP_HUB_CATALOG);
    const reason = row.decision === 'deny' ? 'Refusé'
      : row.decision === 'on_demand' ? 'À la demande'
      : row.decision === 'allow' ? 'Déjà autorisé'
      : !c ? 'Non répertorié'
      : (row.setup?.state && row.setup.state !== 'ready' ? (row.setup.explain || 'Configuration nécessaire') : '');
    return {
      id: row.id,
      name: row.name,
      reason,
      origin: c?.url ? new URL(c.url).origin : ([c?.command, ...(c?.args || [])].filter(Boolean).join(' ') || 'Intégration locale'),
    };
  });
  setupItems = new Map(items.filter((x) => !x.reason).map((x) => [x.id, x]));
  return { items };
});

const setupInstalls = new Map();
app.api('/api/guided/install', async (data) => {
  const id = data?.id;
  if (!setupItems.has(id) || data?.confirmed !== true) {
    throw new Error('Recommencez la détection et confirmez la sélection.');
  }
  if (setupInstalls.has(id)) return setupInstalls.get(id);
  const pending = (async () => {
    state = loadState();
    const result = await executeMcpHubAction(
      { action: 'set_decision', connectorId: id, decision: 'allow' },
      { permissionMode: state.permissionMode || 'acceptEdits' },
    );
    setupItems.delete(id);
    return { ok: Boolean(result?.ok), message: result?.message || result?.error || result?.connectionStatus || 'Activé' };
  })();
  setupInstalls.set(id, pending);
  try { return await pending; } finally { setupInstalls.delete(id); }
});

app.api('/api/mcp/scan-pc', async (data) => {
  const res = await executeMcpHubAction({ action: 'scan_pc', force: Boolean(data?.force) });
  if (res?.ok) pcScanCacheSummary = buildPcScanSummary(res);
  return res;
});

app.api('/api/mcp/catalog-search', async (data) => {
  return await executeMcpHubAction({
    action: 'catalog_search',
    query: String(data?.query || ''),
    category: String(data?.category || ''),
    filter: String(data?.filter || 'all'),
    page: Number(data?.page) || 1,
    pageSize: Number(data?.pageSize) || 24,
  });
});

app.api('/api/mcp/refresh-registry', async () => {
  return await executeMcpHubAction({
    action: 'refresh_registry',
    workspaceRoot: loadState().lastWorkspaceRoot || '',
  });
});

app.api('/api/mcp/inspect', (data) => {
  const c = findUnifiedConnectorById(String(data?.connectorId || ''), MCP_HUB_CATALOG);
  if (!c) throw new Error('Connecteur non répertorié');
  return {
    name: c.name,
    command: [c.command, ...(c.args || [])].filter(Boolean).join(' '),
    origin: c.url ? new URL(c.url).origin : null,
    keys: c.envKeys || [],
    source: c.bridgeType === 'native' ? 'Hub natif FSATG' : 'Catalogue productivité FSATG',
    mode: c.bridgeType || (c.url ? 'http' : 'stdio'),
  };
});

app.api('/api/mcp/decision', async (data) => {
  state = loadState();
  const permissionMode = state.permissionMode || 'acceptEdits';
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  const decision = String(data?.decision || 'allow').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant du connecteur manquant.');
  const apiKeys = data?.apiKeys && typeof data.apiKeys === 'object' ? data.apiKeys : undefined;
  const res = await executeMcpHubAction({
    action: 'set_decision',
    connectorId,
    decision,
    apiKeys,
    verifyLive: Boolean(data?.verifyLive),
  }, { permissionMode });
  const scan = await executeMcpHubAction({ action: 'scan_pc', force: false }, { permissionMode });
  if (scan?.ok) pcScanCacheSummary = buildPcScanSummary(scan);
  return { ...res, scan };
});

app.api('/api/mcp/list', async (data) => {
  return await executeMcpHubAction({
    action: 'list',
    category: String(data?.category || ''),
    query: String(data?.query || ''),
    onlyEnabled: Boolean(data?.onlyEnabled),
  });
}, 'GET');

app.api('/api/mcp/toggle', async (data) => {
  state = loadState();
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant du connecteur manquant.');
  return await executeMcpHubAction(
    { action: data?.enabled ? 'enable' : 'disable', connectorId },
    { permissionMode: state.permissionMode || 'acceptEdits' },
  );
});

app.api('/api/mcp/configure', async (data) => {
  state = loadState();
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant du connecteur manquant.');
  return await executeMcpHubAction({
    action: 'configure',
    connectorId,
    apiKeys: data?.apiKeys,
    command: data?.command,
    args: data?.args,
    url: data?.url,
    transport: data?.transport,
    enable: data?.enable !== false,
  }, { permissionMode: state.permissionMode || 'acceptEdits' });
});

app.api('/api/mcp/add-custom', async (data) => {
  state = loadState();
  return await executeMcpHubAction({
    action: 'add_custom',
    name: data?.name,
    connectorId: data?.connectorId,
    category: data?.category,
    description: data?.description,
    command: data?.command,
    args: data?.args,
    url: data?.url,
    transport: data?.transport,
    envKeys: data?.envKeys,
  }, { permissionMode: state.permissionMode || 'acceptEdits' });
});

app.api('/api/mcp/remove-custom', async (data) => {
  state = loadState();
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant du connecteur manquant.');
  return await executeMcpHubAction(
    { action: 'remove_custom', connectorId },
    { permissionMode: state.permissionMode || 'acceptEdits' },
  );
});

app.api('/api/compatibility', async () => {
  return await executeMcpHubAction({ action: 'compatibility' });
}, 'GET');

app.api('/api/mcp/test-connector', async (data) => {
  state = loadState();
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant du connecteur manquant.');
  return await executeMcpHubAction({
    action: 'test',
    connectorId,
    workspaceRoot: state.lastWorkspaceRoot || '',
  }, { permissionMode: state.permissionMode || 'acceptEdits' });
});

app.api('/api/mcp/verify-all', async (data) => {
  state = loadState();
  const permissionMode = state.permissionMode || 'acceptEdits';
  const res = await executeMcpHubAction({
    action: 'verify_all',
    selected: Array.isArray(data?.selected) ? data.selected : undefined,
    workspaceRoot: state.lastWorkspaceRoot || '',
  }, { permissionMode });
  const scan = await executeMcpHubAction({ action: 'scan_pc', force: false }, { permissionMode });
  if (scan?.ok) pcScanCacheSummary = buildPcScanSummary(scan);
  return { ...res, scan };
});

app.api('/api/mcp/launch-app', async (data) => {
  state = loadState();
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant de l’application manquant.');
  return await executeMcpHubAction(
    { action: 'launch_app', connectorId },
    { permissionMode: state.permissionMode || 'acceptEdits' },
  );
});

app.api('/api/mcp/install-runtime', async (data) => {
  state = loadState();
  const permissionMode = state.permissionMode || 'acceptEdits';
  const runtime = String(data?.runtime || 'uvx').trim().toLowerCase();
  const res = await executeMcpHubAction({ action: 'install_runtime', runtime }, { permissionMode });
  const scan = await executeMcpHubAction({ action: 'scan_pc', force: true }, { permissionMode });
  if (scan?.ok) pcScanCacheSummary = buildPcScanSummary(scan);
  return { ...res, scan };
});

app.api('/api/mcp/ai-guide', async (data) => {
  const connectorId = String(data?.connectorId || '').trim().toLowerCase();
  if (!connectorId) throw new ApiError(400, 'MISSING_CONNECTOR', 'Identifiant du connecteur manquant.');
  const sig = findUnifiedConnectorById(connectorId, MCP_HUB_CATALOG);
  if (!sig) throw new ApiError(404, 'UNKNOWN_CONNECTOR', `Connecteur MCP inconnu : ${connectorId}.`);

  const scan = await executeMcpHubAction({ action: 'scan_pc', force: false }).catch(() => null);
  const det = (scan?.items || []).find((x) => x.id === connectorId) || null;
  const setup = det?.setup || humanizeMcpSetup(sig, {
    decision: det?.decision || 'allow',
    connectionStatus: det?.connectionStatus || '',
    lastError: det?.lastError || null,
    detectedPath: det?.detectedPath || null,
    runtimes: scan?.runtimes || {},
    hasEnvKeys: !sig.envKeys?.length,
  });
  const localGuide = buildLocalBeginnerGuide(sig, setup);

  // Enhance with France Student 0%-quota Mistral when connected (graceful offline fallback!)
  let aiText = null;
  let aiModel = null;
  try {
    const st = loadState();
    const cred = await resolveAuthToken(st).catch(() => ({ configured: false }));
    if (cred?.configured) {
      const { ids, agentMap, metaMap } = await fetchModels();
      const exemptPool = (ids || []).filter((id) => isQuotaExemptModel(id, metaMap?.get?.(id) || null) && getModelPolicy(id, st) !== 'deny');
      const guideModel = exemptPool[0] || 'ministral-14b-latest';
      const osName = process.platform === 'win32' ? 'Windows' : (process.platform === 'darwin' ? 'macOS' : 'Linux');
      const res = await streamGeneration({
        state: st,
        model: guideModel,
        agentMap,
        instructions: 'Tu es un assistant pédagogique ultra-simple. Réponds en français clair pour un débutant absolu, SANS jargon technique, en exactement 3 étapes numérotées courtes (1., 2., 3.), maximum 55 mots au total.',
        prompt: `L'utilisateur veut activer le connecteur MCP « ${sig.name} » (${sig.description || ''}) sur ${osName}. État actuel : ${setup.badge} — ${setup.explain}.${setup.keyGuide?.url ? ` Page officielle clé : ${setup.keyGuide.url}` : ''} Donne 3 étapes ultra simples pour terminer.`,
        chatId: undefined,
        enableWebSearch: false,
        enableCanvas: false,
        enableImageGen: false,
        reasoningEffort: 'standard',
        syncReasoning: false,
        timeoutMs: 22_000,
      });
      const cleaned = String(res?.text || '').trim();
      if (cleaned && cleaned.length >= 20) {
        aiText = cleaned;
        aiModel = guideModel;
      }
    }
  } catch { /* fallback seamlessly to localGuide */ }

  return {
    ok: true,
    connectorId,
    name: sig.name,
    setup,
    localGuide,
    aiText,
    aiModel,
    quotaFree: true,
    autoFixPrompt: `Configure, vérifie et fais fonctionner automatiquement le serveur MCP « ${sig.name} » (${sig.command ? `${sig.command} ${(sig.args || []).join(' ')}` : (sig.url || sig.nativeTool || sig.id)}) sur cet ordinateur (${process.platform === 'win32' ? 'Windows' : process.platform}), en expliquant simplement à l'utilisateur s'il doit juste ouvrir l'app ou coller une clé.`,
  };
});

app.api('/api/innovations/web-preset', async (data) => {
  const st = loadState();
  const presetId = String(data?.presetId || 'open').trim();
  if (!WEB_SEARCH_PRESETS[presetId]) throw new ApiError(400, 'INVALID_PRESET', 'Profil de recherche inconnu.');
  const res = await applyWebSearchPreset(fsJson, updateUserPersonalization, st, presetId, Array.isArray(data?.customDomains) ? data.customDomains : null);
  st.webDomainPreset = presetId;
  saveState(st);
  return { ...res, webDomainPreset: presetId };
});

app.api('/api/innovations/powerup-activate', async (data) => {
  if (data?.confirm !== true) throw new ApiError(400, 'CONFIRM_REQUIRED', 'Confirme l’activation du power-up.');
  const st = loadState();
  const res = await activateRateLimitCredit(fsJson, st);
  quotaCache = null;
  await fetchQuota(true).catch(() => null);
  return { ...res, quota: quotaCache };
});

app.api('/api/innovations/project-sync', async () => {
  const st = loadState();
  const ws = workspaceView(st);
  const root = ws.workspaceRoot || st.lastWorkspaceRoot || '';
  if (!root) throw new ApiError(400, 'WORKSPACE_REQUIRED', 'Sélectionne d’abord un dossier de projet dans le panneau.');
  const mem = getProjectMemory(root);
  const notesText = [
    mem?.preprompt ? `Pré-prompt : ${mem.preprompt}` : '',
    Array.isArray(mem?.notes) && mem.notes.length ? `Notes projet :\n- ${mem.notes.map((n) => n.text || n).join('\n- ')}` : '',
  ].filter(Boolean).join('\n\n');
  const activeChatId = st.directChats?.panel || '';
  const synced = await syncWorkspaceToFsProject(fsJson, st, {
    workspaceRoot: root,
    chatId: activeChatId,
    customInstructions: notesText,
  });
  if (synced.projectId) {
    st.fsWorkspaceProjects = { ...(st.fsWorkspaceProjects || {}), [root]: { id: synced.projectId, name: synced.name, credentialVersion: st.credentialVersion } };
    saveState(st);
  }
  return synced;
});

app.api('/api/innovations/cloud-search', async (data) => {
  const st = loadState();
  const action = String(data?.action || 'search').trim();
  if (action === 'saved') {
    return { ok: true, ...(await fetchSavedMessages(fsJson, st, Number(data?.limit) || 15)) };
  }
  if (action === 'toggle-save') {
    return await toggleSavedMessage(fsJson, st, {
      chatId: data?.chatId,
      messageId: data?.messageId,
      save: data?.save !== false,
    });
  }
  return { ok: true, ...(await searchCloudChats(fsJson, st, data?.query || '', Number(data?.limit) || 10)) };
});

app.api('/api/innovations/fork', async (data) => {
  const st = loadState();
  return await forkChatFromMessage(fsJson, st, {
    chatId: data?.chatId,
    messageId: data?.messageId,
    content: data?.content,
  });
});

app.api('/api/innovations/deskdock', async (data) => {
  const st = loadState();
  const action = String(data?.action || 'status').trim();
  if (['create', 'start', 'stop'].includes(action) && data?.confirm !== true) {
    throw new ApiError(400, 'CONFIRM_REQUIRED', `Confirme l’action DeskDock (${action}).`);
  }
  return { ok: true, deskdock: await manageDeskDockSandbox(fsJson, st, action) };
});

// Proactive web-session refresh: renew the short-lived access token ~2 min before
// expiry so the next prompt never pays the refresh latency.
setInterval(async () => {
  try {
    const st = loadState();
    if (!st.webSessionConfigured) return;
    if (webAccessExpiresInMs() > 120_000) return;
    await resolveAuthToken(st, { forceRefresh: true });
  } catch { /* surfaced on next real request */ }
}, 45_000).unref?.();

// Vérification lecture seule des releases taguées GitHub (jamais de npm install silencieux sur main.zip).
const runSilentUpdateCheck = async () => {
  try {
    const res = await checkAndAutoApplyGithubUpdate({ autoApply: false });
    if (res?.ok) updateStatusCache = res;
  } catch { /* non-blocking */ }
};
setTimeout(runSilentUpdateCheck, 2_000).unref?.();
setInterval(runSilentUpdateCheck, 30 * 60_000).unref?.();

if (loadState().chromeExtensionEnabled) void ensureChromeBridgeServer();
logEvent('info', 'panel', 'panel.started', `Panneau latéral France Student [ATG] v${CONNECTOR_VERSION} démarré.`);
app.run();
