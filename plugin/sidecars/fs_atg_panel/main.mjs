import { acquireProjectMutation, createProjectCheckpoint, listProjectCheckpoints, previewProjectRestore, restoreProjectCheckpoint } from '../../project_checkpoints.mjs';
import { release, contradictions } from '../../task_runtime.mjs';
import { stageReview, loadReview, applyReview, undoReview, compareReview } from '../../review_store.mjs';
import { guidePatch, guidedActions } from '../../guided_modes.mjs';
import { browserConsent, connectorConsent } from '../../browser_consent.mjs';
import { projectActions } from './project_actions.mjs';
import { deferredStore, publicDeferredItems } from '../../deferred_work.mjs';
import { accountActions, executeAccountAction } from './account.mjs';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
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
import { detectStudioCapabilities } from '../../studio_tools.mjs';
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
import {
  desktopAccess,
  executeComputerAction,
  getComputerControlProfile,
  listDesktopActionApprovals,
  readDesktopAudit,
  requestDesktopActionApproval,
  resolveDesktopActionApproval,
} from '../../computer_use.mjs';
import { inspectFsAtgEnvironment, updateFsAtgDefaults } from '../../fsatg_defaults.mjs';
import {
  AGENT_ICON_GALLERY,
  AGENT_QUICK_PROMPTS,
  AGENT_ROLE_TEMPLATES,
  MAX_PROMPT_LEN,
  buildAgentExecutionBrief,
  deleteAgent,
  duplicateAgent,
  getAgent,
  getAgentsStoreMeta,
  listAgents,
  resetAgent,
  saveAgent,
  toggleAgent,
} from '../../agents_store.mjs';
import { runOrchestratedMission } from '../../agent_orchestrator.mjs';
import {
  DEFAULT_ROLE_IDS,
  clearStaleConversationLock,
  inspectConversationRegistry,
} from '../../persistent_conversations.mjs';
import {
  getAuthorizationStatus,
  inspectAccountChatQuotaReadOnly,
  resolveCanonicalProjectScope,
  resolveStableAccountScope,
} from '../../france_student_adapter.mjs';
import {
  MAX_RESPONSE_BYTES,
  archiveManualMission,
  buildManualStepBrief,
  cancelManualMission,
  createManualMission,
  getManualStepDetail,
  importManualStepResponse,
  listManualMissions,
  manualMissionsRegistryPath,
  reviewManualStep,
} from '../../manual_missions.mjs';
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
function normalizeWsKeyPanel(p) {
  const s = resolve(String(p || '').trim());
  return process.platform === 'win32' ? s.toLowerCase() : s;
}

function mergeRecentWorkspacesPanel(list, ws, max = 12) {
  if (!ws || !String(ws).trim()) return Array.isArray(list) ? list.slice(0, max) : [];
  const clean = resolve(String(ws).trim());
  const seen = new Set([normalizeWsKeyPanel(clean)]);
  const out = [clean];
  for (const item of (Array.isArray(list) ? list : [])) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    const norm = normalizeWsKeyPanel(raw);
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(resolve(raw));
    if (out.length >= max) break;
  }
  return out;
}

function cleanupDeadLiveFilesPanel() {
  try {
    for (const name of readdirSync(__dirname)) {
      const m = /^\.fsatg_live_(\d+)\.json$/.exec(name);
      if (!m) continue;
      const pid = Number(m[1]);
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
      let alive = true;
      try { process.kill(pid, 0); } catch (e) { alive = e?.code !== 'ESRCH'; }
      if (!alive) {
        try { unlinkSync(join(__dirname, name)); } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
}

function isMcpReloadNeeded() {
  try {
    const coreFiles = ['mcp_server.mjs', 'agent_orchestrator.mjs', 'agents_store.mjs', 'fs_core.mjs'];
    const pluginRoot = resolve(__dirname, '..', '..');
    const latestCodeMs = Math.max(0, ...coreFiles.map((f) => {
      try { return statSync(join(pluginRoot, f)).mtimeMs; } catch { return 0; }
    }));
    const liveFiles = readdirSync(__dirname).filter((n) => /^\.fsatg_live_(\d+)\.json$/.test(n));
    let oldestLiveMs = Infinity;
    for (const n of liveFiles) {
      const m = /^\.fsatg_live_(\d+)\.json$/.exec(n);
      const pid = Number(m?.[1] || 0);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      try { process.kill(pid, 0); } catch (e) { if (e?.code === 'ESRCH') continue; }
      try { oldestLiveMs = Math.min(oldestLiveMs, statSync(join(__dirname, n)).birthtimeMs || statSync(join(__dirname, n)).mtimeMs); } catch { /* ignore */ }
    }
    return Number.isFinite(oldestLiveMs) && latestCodeMs > oldestLiveMs + 1000;
  } catch {
    return false;
  }
}

cleanupDeadLiveFilesPanel();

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
  const recentWorkspaces = (Array.isArray(st?.recentWorkspaces) ? st.recentWorkspaces : [])
    .map((p) => String(p || '').trim())
    .filter((p) => p && existsSync(p))
    .slice(0, 12);
  return {
    workspaceRoot: stored || null,
    workspaceName: stored ? (basename(stored.replace(/[\\/]+$/, '')) || stored) : null,
    workspaceRootValid: valid,
    workspaceRootConfirmed: confirmed,
    workspaceRootSource: confirmed ? (st?.workspaceRootSource || 'panel') : null,
    workspaceRootConfirmedAt: confirmed ? (st?.workspaceRootConfirmedAt ?? null) : null,
    workspaceWriteBlocked: writeMode && !confirmed,
    recentWorkspaces,
  };
}

function persistWorkspace(st, root, source = 'panel') {
  st.lastWorkspaceRoot = root;
  st.workspaceRootConfirmed = true;
  st.workspaceRootSource = source;
  st.workspaceRootConfirmedAt = Date.now();
  st.recentWorkspaces = mergeRecentWorkspacesPanel(st.recentWorkspaces, root);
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

function panelModelKey(modelId, projectId, agentId = null) {
  const m = String(modelId || '').trim().toLowerCase();
  const ag = String(agentId || '').trim().toLowerCase();
  const parts = ['panel'];
  if (ag) parts.push('agent', ag);
  if (projectId) parts.push('project', projectId);
  if (m) parts.push(m);
  return parts.join('::');
}

async function preparePanelChat(st, modelId, projectId, onCompacted, agentId = null) {
  if (st.reuseChat === false) return undefined;
  const fullKey = panelModelKey(modelId, projectId, agentId);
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

function rememberPanelChat(chatId, modelId, projectId, agentId = null) {
  if (!chatId) return;
  const st = loadState();
  if (st.reuseChat === false) return;
  const fullKey = panelModelKey(modelId, projectId, agentId);
  const nextChats = { ...(st.directChats || {}), [fullKey]: chatId };
  const nextTimes = { ...(st.directChatTimestamps || {}), [fullKey]: Date.now() };
  if (!agentId) {
    nextChats.panel = chatId;
    nextTimes.panel = Date.now();
  }
  st.directChats = nextChats;
  st.directChatTimestamps = nextTimes;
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
    routedModel: j.routedModel ?? null,
    reportedModel: j.reportedModel ?? null,
    modelEvidence: j.reportedModel ? 'stream-result-model-field' : 'unconfirmed',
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
    stopReason: j.stopReason ?? null,
    needsConfirmation: Boolean(j.needsConfirmation),
    agentId: j.agentId ?? null,
    agentName: j.agentName ?? null,
    agentPromptVersion: j.agentPromptVersion ?? null,
    orchestraPlan: j.orchestraPlan ?? null,
    orchestraVerdict: j.orchestraVerdict ?? null,
    orchestraStatus: j.orchestraStatus ?? null,
    orchestraErrorCode: j.orchestraErrorCode ?? null,
    orchestraSteps: j.orchestraSteps ?? null,
    antigravitySavings: j.antigravitySavings ?? null,
  };
}

const jobDoneWaiters = new Map();
const orchestraControllers = new Map();
const recentAgentRequests = new Map();

function waitForJobDone(jobId, signal) {
  return new Promise((resolveDone) => {
    const current = jobs.get(jobId);
    if (!current) {
      const hist = loadState().history?.find((h) => String(h?.jobId || h?.id || '') === String(jobId));
      resolveDone(hist || { id: jobId, jobId, status: 'error', error: 'Job introuvable.' });
      return;
    }
    const onDone = (finishedJob) => {
      signal?.removeEventListener('abort', onAbort);
      resolveDone(finishedJob);
    };
    const onAbort = () => {
      const list = jobDoneWaiters.get(jobId) || [];
      jobDoneWaiters.set(jobId, list.filter((fn) => fn !== onDone));
      const j = jobs.get(jobId);
      if (j) {
        if (j.status === 'queued') {
          const qi = queue.indexOf(j);
          if (qi >= 0) queue.splice(qi, 1);
          finishJob(j, 'cancelled');
        } else {
          if (j.chatId && (!j.agentGuard || agentPolicyFingerprint(loadState()) === j.agentGuard.policy)) void cancelRemoteChatStream(fsJson, loadState(), j.chatId);
          running.get(jobId)?.abort();
        }
      }
      resolveDone({ id: jobId, jobId, status: 'cancelled', response: '', error: 'Annulé.' });
    };
    const waiters = jobDoneWaiters.get(jobId) || [];
    waiters.push(onDone);
    jobDoneWaiters.set(jobId, waiters);
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function getDesktopGrantView() {
  const g = desktopAccess('status');
  const now = Date.now();
  const active = Boolean(g?.until && g.until > now);
  const mode = active ? (g.mode || (g.allowInput ? 'session' : 'observation')) : null;
  return {
    active,
    grantId: active ? (g.grantId || null) : null,
    mode,
    pid: active ? g.pid : null,
    hwnd: active ? g.hwnd : null,
    processName: active ? (g.processName || null) : null,
    windowTitle: active ? (g.windowTitle || null) : null,
    zone: active ? (g.zone || null) : null,
    allowInput: active ? Boolean(g.allowInput) : false,
    allowClipboard: active ? Boolean(g.allowClipboard) : false,
    confirmEachAction: active ? Boolean(g.confirmEachAction || mode === 'confirm') : false,
    shots: active ? Boolean(g.shots) : false,
    until: active ? g.until : 0,
    remainingSec: active ? Math.max(0, Math.ceil((g.until - now) / 1000)) : 0,
    fsConnectorAuthorized: getAuthorizationStatus().authorized,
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
    void deferred.recordMember(job.teamId, {
      jobId: job.id,
      status,
      agentId: job.agentId ?? null,
      agentName: job.agentName ?? null,
      model: job.model || null,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      summary: String(job.summary || job.response || '').slice(0, 220),
      error: job.error ? String(job.error).slice(0, 200) : undefined,
    }).catch(() => {});
  }
  const stored = {
    ...job,
    response: String(job.response ?? ''),
    summary: String(job.summary ?? '').slice(0, 400),
    thoughts: (job.thoughts || []).slice(-12),
  };
  state.history = [stored, ...(state.history || []).filter((h) => String(h?.jobId || h?.id || '') !== String(job.id))].slice(0, HISTORY_LIMIT);
  saveState(state);
  const waiters = jobDoneWaiters.get(job.id);
  if (waiters?.length) {
    jobDoneWaiters.delete(job.id);
    for (const fn of waiters) {
      try { fn(stored); } catch { /* ignore */ }
    }
  }
  pump();
}

function agentDispatchFingerprint(agent) {
  return JSON.stringify([agent?.id, agent?.enabled === true, agent?.name, agent?.model,
    agent?.routingProfile, agent?.prompt, agent?.description, agent?.outputContract,
    agent?.promptVersion, agent?.permissions?.readFiles, agent?.permissions?.writeFiles,
    agent?.permissions?.runCommands, agent?.permissions?.webSearch, agent?.permissions?.pcAccess]);
}
function agentPolicyFingerprint(st) {
  return JSON.stringify([st?.credentialVersion, st?.permissionMode, st?.computerUseEnabled !== false,
    st?.useClientTools !== false]);
}
function agentDispatchProblem(guard, currentAgent, currentState, workspaceInfo, workspaceConfirmed) {
  if (!guard) return null;
  if (!currentAgent || currentAgent.enabled !== true || agentDispatchFingerprint(currentAgent) !== guard.agent)
    return 'Profil agent supprimé, désactivé ou modifié depuis la demande.';
  if (agentPolicyFingerprint(currentState) !== guard.policy)
    return 'Compte ou politique globale modifié depuis la demande.';
  if (guard.workspaceRoot && (!workspaceInfo?.valid || workspaceInfo.root !== guard.workspaceRoot))
    return 'Le dossier cible de la mission est devenu indisponible.';
  if (guard.workspaceRoot && !guard.explicitWorkspace &&
      (!workspaceConfirmed || currentState.lastWorkspaceRoot !== guard.workspaceRoot))
    return 'La confirmation du dossier cible a changé.';
  if (guard.mutates && !guard.workspaceRoot) return 'Une action de modification exige un dossier cible confirmé.';
  return null;
}
function makeAgentDispatchGuard(agent, st, target, mutates) {
  return { agent: agentDispatchFingerprint(agent), policy: agentPolicyFingerprint(st),
    workspaceRoot: target.root || '', explicitWorkspace: target.explicit === true, mutates: Boolean(mutates) };
}
function assertAgentDispatch(job) {
  if (!job.agentGuard) return;
  const st = loadState(), g = job.agentGuard;
  if (job.orchestraGuard && agentDispatchFingerprint(getAgent(job.orchestraGuard.id)) !== job.orchestraGuard.fingerprint)
    throw new Error('Profil Orchestre modifié depuis la mise en file.');
  if (job.liveComputerMode && (!getDesktopGrantView().active || !getDesktopGrantView().allowInput))
    throw new Error('Autorisation de contrôle PC expirée.');
  const reason = agentDispatchProblem(g, getAgent(job.agentId), st,
    g.workspaceRoot ? inspectWorkspacePath(g.workspaceRoot) : null, workspaceView(st).workspaceRootConfirmed);
  if (reason) throw new Error(reason);
}
function panelParallelLimit(st) {
  if (st.mode === 'eco') return 1;
  return Math.max(1, Math.min(20, Number.isInteger(st.maxParallel) ? st.maxParallel : 3));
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
    assertAgentDispatch(job); state = profileState(loadState(), job.routingProfile);
    const q = await fetchQuota();
    const [{ ids, agentMap, metaMap }, imgBundle] = await Promise.all([
      fetchModels(),
      fetchImageModelsCached().catch(() => ({ models: DEFAULT_IMAGE_MODELS })),
    ]);
    assertAgentDispatch(job); state = profileState(loadState(), job.routingProfile);
    const effectiveEffort = normalizeReasoningEffort(job.reasoningEffort || state.reasoningEffort, 'auto');
    state.reasoningEffort = effectiveEffort;
    const wsRoot = job.imageJob ? '' : (job.agentGuard ? job.agentGuard.workspaceRoot : (job.workspaceRoot || (workspaceView(state).workspaceRootConfirmed ? state.lastWorkspaceRoot : '') || ''));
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
      job.routedModel = route.model; job.model = route.model;
      job.routeReason = route.reason;
      Object.assign(job, buildApprovalFields(route, state));
      job.approvalPrompt = job.rawTask ?? job.task;
      job.summary = job.approvalMessage;
      finishJob(job, 'needs_approval');
      return;
    }
    job.routedModel = route.model; job.model = route.model;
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
        executionMode: job.executionMode,
        capabilities: job.capabilities || null,
        jobId: job.id,
        signal: ac.signal,
        onMutation: (list) => { recordActivity(job, 'Fichier modifié'); job.filesWritten = list; job.activityPhase = 'file_done'; },
        onCommand: (list) => { recordActivity(job, 'Fin de commande · code ' + (list.at(-1)?.exitCode ?? 'inconnu')); job.commandsRun = list; job.activityPhase = 'command_done'; },
        onChecklist: (list) => { job.checklist = list; job.activityPhase = 'plan'; },
      })
      : null;

    logEvent('info', 'panel', 'panel.job.start', `Démarrage job panneau ${job.id} (${route.model}).`, { jobId: job.id, agentId: job.agentId || null, model: route.model, tools: clientTools.length, reasoningEffort: job.reasoningEffort, triggers: job.triggeredCapabilities });

    const baseAgentInstr = String(job.agentInstructions || '').trim();
    const explicitChat = job.resumeChatId && state.directChats?.[panelModelKey(route.model, job.projectId, job.agentId)] === job.resumeChatId
      ? job.resumeChatId : undefined;
    if (job.resumeChatId && !explicitChat) {
      throw new Error('La conversation ne correspond plus au modèle retenu. Reprends-la ou démarre une nouvelle session.');
    }
    const usePersistent = !job.imageJob && !job.parentOrchestraId && job.executionMode !== 'dry-run' && state.reuseChat !== false;
    const chatId = explicitChat || (usePersistent
      ? await preparePanelChat(state, route.model, job.projectId, () => job.thoughts.push('Contexte de session compacté.'), job.agentId)
      : undefined);
    if (chatId) job.chatId = chatId;

    let finalPrompt = route.prompt;
    if (wsRoot && (!chatId || baseAgentInstr)) {
      try { observePromptSignals(wsRoot, route.prompt); } catch { /* ignore */ }
      const annex = buildTurn1Annex(wsRoot, { includeShortContext: Boolean(clientTools.length), task: route.prompt });
      if (annex && !chatId) finalPrompt += `\n\n${annex}`;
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

      if (job.liveComputerMode && (job.permissionMode !== 'plan' || job.pcAccess === 'autonomous')) {
        const activeGrant = getDesktopGrantView();
        if (!activeGrant.active || !activeGrant.allowInput) {
          throw new Error('Contrôle PC autonome refusé : autorise d’abord une fenêtre cible (clavier/souris) avant de lancer une session PC.');
        }
        const screenIdx = Number.isInteger(job.screenIndex) ? job.screenIndex : (Number(state.selectedScreenIndex ?? 0) || 0);
        const loopRes = await runAutonomousComputerLoop({
          state,
          goal: route.prompt,
          agentInstructions: baseAgentInstr || undefined,
          model: route.model,
          chatId,
          screenIndex: screenIdx,
          maxSteps: job.maxComputerSteps || 6,
          permissionMode: job.permissionMode || state.permissionMode || 'acceptEdits',
          reasoningEffort: job.reasoningEffort || 'standard',
          enforceGrant: true,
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
            alwaysSendInstructions: Boolean(req.alwaysSendInstructions),
            prompt: req.prompt,
            fileIds: req.fileIds,
            chatId: req.chatId,
            enableWebSearch: false,
            signal: req.signal,
            onChatId: (cid) => {
              if (job.chatId && cid && job.chatId !== cid) forgetPanelChat(job.chatId);
              job.chatId = cid;
              if (usePersistent && cid) rememberPanelChat(cid, job.model || route.model, job.projectId, job.agentId);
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
        if (usePersistent && loopRes.chatId) rememberPanelChat(loopRes.chatId, job.model || route.model, job.projectId, job.agentId);
        job.computerSteps = loopRes.steps;
        job.toolTurns = loopRes.stepsCount;
        job.stopReason = loopRes.stopReason || (loopRes.finished ? 'done' : 'incomplete');
        job.needsConfirmation = Boolean(loopRes.needsConfirmation);
        job.response = String(loopRes.text || '').slice(0, 160_000);
        job.summary = job.response.slice(0, 400);
        quotaCache = null;
        void fetchQuota(true).catch(() => null);
        if (loopRes.needsConfirmation) {
          job.approvalMessage = loopRes.confirmationReason || 'Confirmation requise pour une action PC sensible.';
          finishJob(job, 'needs_approval');
        } else if (!loopRes.finished) {
          job.error = `Boucle PC incomplète (${job.stopReason}) après ${loopRes.stepsCount} étape(s).`;
          finishJob(job, 'error');
        } else {
          finishJob(job, 'done');
        }
        return;
      }
      const fallbackRoleInstr = [
        baseAgentInstr,
        panelInstructions(job.executionMode, {
          reasoningEffort: job.reasoningEffort,
          enableCanvas: Boolean(route.enableCanvas),
          enableWebSearch: Boolean(route.enableWebSearch && (route.category === 'web_research' || job.webSearchMode === 'on')),
          complexityLevel: route.complexity?.level || 'medium',
          category: route.category || 'general',
          promptText: route.prompt,
        }) + visionSuffix,
      ].filter(Boolean).join('\n\n');
      const primaryRoleInstr = clientTools.length
        ? [
          baseAgentInstr,
          buildToolInstructions({ clientTools, workspaceRoot: wsRoot, files: job.files, maxToolTurns })
            + buildComplexityDirective({ complexityLevel: route.complexity?.level || 'medium', category: route.category, executionMode: job.executionMode, hasTools: true })
            + visionSuffix,
        ].filter(Boolean).join('\n\n')
        : fallbackRoleInstr;
      try {
        assertAgentDispatch(job); result = await streamGenerationWithRefusalFallback({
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
          instructions: primaryRoleInstr,
          fallbackInstructions: fallbackRoleInstr,
          alwaysSendInstructions: Boolean(baseAgentInstr),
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
            if (usePersistent && cid) rememberPanelChat(cid, job.model || route.model, job.projectId, job.agentId);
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
          assertAgentDispatch(job); result = await streamGenerationWithRefusalFallback({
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
            instructions: fallbackRoleInstr,
            alwaysSendInstructions: Boolean(baseAgentInstr),
            fileIds: visionFileIds,
            prompt: finalPrompt,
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
              if (usePersistent && cid) rememberPanelChat(cid, job.model || route.model, job.projectId, job.agentId);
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
    job.reportedModel = result.model ?? null; job.model = result.model ?? job.model;
    if (usePersistent && !result.toolLimitReached && result.chatId) {
      rememberPanelChat(result.chatId, job.model || route.model, job.projectId, job.agentId);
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
  const limit = panelParallelLimit(state);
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
for (const fileName of ['interactions.js', 'interactions.css', 'panel.css', 'panel-api.js', 'panel-state.js', 'setup.js', 'setup.css', 'agents-panel.js', 'agents-panel.css', 'mcp-layout-v4.js', 'mcp-layout-v4.css', 'settings-layout-v4.js', 'settings-layout-v4.css']) {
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
    mcpReloadNeeded: isMcpReloadNeeded(),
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

app.api('/api/workspace/suggestions', () => {
  state = loadState();
  const recent = (Array.isArray(state.recentWorkspaces) ? state.recentWorkspaces : [])
    .map((p) => String(p || '').trim())
    .filter((p) => { try { return p && inspectWorkspacePath(p).valid; } catch { return false; } })
    .slice(0, 12);
  const seen = new Set(recent.map((p) => normalizeWsKeyPanel(p)));
  const current = String(state.lastWorkspaceRoot || '').trim();
  if (current && inspectWorkspacePath(current).valid && !seen.has(normalizeWsKeyPanel(current))) {
    recent.unshift(resolve(current));
    seen.add(normalizeWsKeyPanel(current));
  }
  const discovered = [];
  const parents = new Set(recent.slice(0, 4).map((p) => dirname(resolve(p))));
  for (const parent of parents) {
    try {
      if (!parent || !existsSync(parent)) continue;
      for (const entry of readdirSync(parent, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = resolve(parent, entry.name);
        const key = normalizeWsKeyPanel(full);
        if (seen.has(key)) continue;
        seen.add(key);
        discovered.push(full);
        if (discovered.length >= 10) break;
      }
    } catch { /* ignore unreadable parent */ }
    if (discovered.length >= 10) break;
  }
  return {
    ok: true,
    recent: recent.map((path) => ({ path, name: basename(path.replace(/[\\/]+$/, '')) || path })),
    discovered: discovered.map((path) => ({ path, name: basename(path.replace(/[\\/]+$/, '')) || path })),
  };
});

app.api('/api/workspace/pick', async () => {
  if (process.platform !== 'win32') {
    throw new ApiError(501, 'PICKER_UNSUPPORTED', 'Sélecteur natif disponible sous Windows uniquement ; colle le chemin manuellement.');
  }
  state = loadState();
  const initial = String(state.lastWorkspaceRoot || '').trim();
  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
    '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$dlg.Description = "Choisis le dossier de travail pour France Student [ATG]"',
    '$dlg.ShowNewFolderButton = $false',
    initial && existsSync(initial) ? `$dlg.SelectedPath = ${JSON.stringify(resolve(initial))}` : '',
    '$top = New-Object System.Windows.Forms.Form; $top.TopMost = $true',
    '$res = $dlg.ShowDialog($top)',
    'if ($res -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.SelectedPath) { [Console]::Out.Write($dlg.SelectedPath) }',
  ].filter(Boolean).join('; ');
  const selected = await new Promise((resolvePromise, rejectPromise) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', psScript], { timeout: 120_000, windowsHide: false }, (err, stdout) => {
      if (err) return rejectPromise(new ApiError(500, 'PICKER_FAILED', 'Impossible d’ouvrir le sélecteur de dossier.'));
      resolvePromise(String(stdout || '').trim());
    });
  });
  if (!selected) return { ok: true, cancelled: true, ...workspaceView(state) };
  applyWorkspaceUpdate(state, selected, 'picker');
  saveState(state);
  logEvent('info', 'panel', 'workspace.set', `Workspace sélectionné : ${state.lastWorkspaceRoot}`);
  return { ok: true, cancelled: false, ...workspaceView(state) };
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

function stopAllComputerJobs() {
  let stopped = 0;
  const queuedPc = [];
  for (let i = queue.length - 1; i >= 0; i--) {
    const j = queue[i];
    if (j?.liveComputerMode || (j?.pcAccess && j.pcAccess !== 'none')) {
      queue.splice(i, 1);
      queuedPc.push(j);
    }
  }
  for (const j of queuedPc) {
    j.error = 'Arrêt d’urgence du contrôle PC.';
    finishJob(j, 'cancelled');
    stopped++;
  }
  for (const [id, j] of jobs.entries()) {
    if (j?.liveComputerMode || (j?.pcAccess && j.pcAccess !== 'none')) {
      const ac = running.get(id);
      if (ac) {
        ac.abort();
        stopped++;
      }
    }
  }
  // Cross-process cancel for active MCP server computer-use jobs
  try {
    for (const lj of readLiveJobs()) {
      const lid = lj?.jobId || lj?.id;
      if (lid && (lj.liveComputerMode || (Array.isArray(lj.computerSteps) && lj.computerSteps.length > 0))) {
        requestCancelJob(lid);
        if (lj.chatId) void cancelRemoteChatStream(fsJson, loadState(), lj.chatId);
        stopped++;
      }
    }
  } catch {}
  return stopped;
}

app.api('/api/desktop-access', async (data) => {
  if (data?.op === 'stop') {
    const stopRes = desktopAccess('stop');
    const abortedJobs = stopAllComputerJobs();
    logEvent('warn', 'computer', 'computer.emergency_stop', `Arrêt d’urgence PC (${abortedJobs} job(s) interrompu(s)).`);
    return { ...stopRes, abortedJobs, pendingApprovals: [], grant: getDesktopGrantView() };
  }
  if (data?.op === 'audit') {
    return { ok: true, entries: readDesktopAudit({ limit: data?.limit ?? 40 }), grant: getDesktopGrantView() };
  }
  if (data?.op === 'approvals') {
    return { ok: true, approvals: listDesktopActionApprovals(), grant: getDesktopGrantView() };
  }
  if (data?.op === 'approve' || data?.op === 'deny') {
    const resolved = resolveDesktopActionApproval(data?.id, { approve: data.op === 'approve' });
    return { ok: true, approval: resolved, approvals: listDesktopActionApprovals(), grant: getDesktopGrantView() };
  }
  if (data?.op === 'request_approval') {
    if (loadState().computerUseEnabled === false) throw new Error('Bureau désactivé');
    const approval = requestDesktopActionApproval({ action: data?.action, params: data?.params || {} });
    return { ok: true, approval, approvals: listDesktopActionApprovals(), grant: getDesktopGrantView() };
  }
  if (loadState().computerUseEnabled === false) throw new Error('Bureau désactivé');
  if (data?.op === 'list') {
    const res = await executeComputerAction({ action: 'windows' }, { localPreview: true });
    return {
      windows: (res.windows || []).filter((w) => w.hwnd),
      grant: getDesktopGrantView(),
      approvals: listDesktopActionApprovals(),
      recentAudit: readDesktopAudit({ limit: 15 }),
      pcProfile: getComputerControlProfile(),
    };
  }
  if (data?.op === 'allow') {
    const rawGrant = desktopAccess('allow', data);
    return { ok: true, ...rawGrant, grant: getDesktopGrantView() };
  }
  return getDesktopGrantView();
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
  const previewReadOnly = new Set(['windows', 'screen_info', 'screenshot']);
  const needsGrant = !previewReadOnly.has(String(params.action || '')) || Boolean(activeGrant?.until || data?.enforceGrant === true);
  const wsInfo = workspaceView(state);
  try {
    return await executeComputerAction(params, {
      permissionMode: state.permissionMode || 'acceptEdits',
      computerUseEnabled: state.computerUseEnabled !== false,
      enforceGrant: needsGrant,
      workspaceRoot: wsInfo.workspaceRootConfirmed ? wsInfo.workspaceRoot : '',
      approvalId: params.approvalId,
    });
  } catch (err) {
    if (err?.code === 'APPROVAL_REQUIRED') {
      if (err.approvalReason === 'missing_approval') {
        const approval = requestDesktopActionApproval({ action: params.action, params });
        return { ok: false, blocked: true, code: 'APPROVAL_REQUIRED', approval, error: err.message };
      }
      return { ok: false, blocked: true, code: 'APPROVAL_REQUIRED', approvalReason: err.approvalReason, error: err.message };
    }
    throw err;
  }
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

app.api('/api/agents', async (data, req) => {
  if (req?.method && String(req.method).toUpperCase() !== 'POST') {
    throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Méthode HTTP non autorisée : POST requis.');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'INVALID_JSON', 'Corps JSON objet attendu.');
  }
  const op = String(data?.op || 'list').trim().toLowerCase();
  if (op === 'list') {
    const st = loadState();
    const cachedIds = Array.isArray(modelCache?.ids) ? modelCache.ids : [];
    const cred = await apiCredentialStatus(st);
    const configured = Boolean(st.hasKey || cred?.configured || cred?.hasKey);
    const connectionState = cachedIds.length > 0 ? 'ready' : (configured ? 'configured' : 'disconnected');
    const activeJobs = [...jobs.values()].filter((j) => j.agentId && !j.parentOrchestraId);
    const activeAgents = [...new Set([...jobs.values()].map((j) => j.agentId).filter(Boolean))];
    const activeMissions = activeJobs.map((j) => ({
      id: j.id,
      agentId: j.agentId,
      agentName: j.agentName || j.agentId,
      phase: j.phase || 'EXÉCUTION',
      model: j.model || null,
      task: String(j.task || '').slice(0, 220),
      startedAt: j.startedAt || Date.now(),
      orchestrated: Boolean(j.orchestraPlan || j.agentId === 'orchestre'),
      orchestraPlan: j.orchestraPlan || null,
      orchestraSteps: Array.isArray(j.orchestraSteps) ? j.orchestraSteps : [],
    }));
    const agentStats = {};
    const recentRuns = {};
    for (const h of Array.isArray(st.history) ? st.history : []) {
      const aid = h?.agentId;
      if (!aid || h.parentOrchestraId) continue;
      if (!agentStats[aid]) {
        agentStats[aid] = { runs: 0, okCount: 0, failCount: 0, lastAt: null, lastStatus: null, lastModel: null };
        recentRuns[aid] = [];
      }
      const bucket = agentStats[aid];
      bucket.runs += 1;
      if (h.status === 'done') bucket.okCount += 1;
      else if (h.status === 'error' || h.status === 'cancelled') bucket.failCount += 1;
      if (!bucket.lastAt) {
        bucket.lastAt = h.finishedAt || h.createdAt || null;
        bucket.lastStatus = h.status || 'done';
        bucket.lastModel = h.model || null;
      }
      if (recentRuns[aid].length < 3) {
        recentRuns[aid].push({
          id: h.jobId || h.id || '',
          status: h.status || 'done',
          model: h.model || 'Auto',
          at: h.finishedAt || h.createdAt || null,
          durationMs: Number(h.durationMs) || 0,
          task: String(h.userTask || h.task || '').slice(0, 200),
          verdict: h.orchestraVerdict || null,
          filesCount: Array.isArray(h.filesWritten) ? h.filesWritten.length : 0,
          filesWritten: Array.isArray(h.filesWritten) ? h.filesWritten.slice(0, 12) : [],
          commandsCount: Array.isArray(h.commandsRun) ? h.commandsRun.length : 0,
          summary: String(h.response || h.error || '').slice(0, 900),
        });
      }
    }
    return {
      ok: true,
      agents: listAgents(),
      gallery: AGENT_ICON_GALLERY,
      quickPrompts: AGENT_QUICK_PROMPTS,
      templates: AGENT_ROLE_TEMPLATES,
      pcProfile: getComputerControlProfile(),
      desktopGrant: getDesktopGrantView(),
      storeMeta: getAgentsStoreMeta(),
      maxPromptLen: MAX_PROMPT_LEN,
      globalPermissionMode: PERMISSION_MODES.includes(st.permissionMode) ? st.permissionMode : 'acceptEdits',
      useClientTools: st.useClientTools !== false,
      computerUseEnabled: st.computerUseEnabled !== false,
      autoDelegate: st.autoDelegate !== false,
      connectionState,
      connected: connectionState === 'ready',
      configured,
      modelCount: cachedIds.length,
      activeAgents,
      activeMissions,
      agentStats,
      recentRuns,
    };
  }
  if (op === 'pc_status') {
    return {
      ok: true,
      desktopGrant: getDesktopGrantView(),
      pcProfile: getComputerControlProfile(),
      pendingApprovals: listDesktopActionApprovals(),
      recentAudit: readDesktopAudit({ limit: 25 }),
      fsConnectorAuthorized: getAuthorizationStatus().authorized,
    };
  }
  if (op === 'pc_stop') {
    desktopAccess('stop');
    const abortedJobs = stopAllComputerJobs();
    logEvent('warn', 'agents', 'agents.pc_stop', `Arrêt immédiat du contrôle PC demandé depuis le panneau Agents (${abortedJobs} job(s) interrompu(s)).`);
    return { ok: true, abortedJobs, desktopGrant: getDesktopGrantView() };
  }
  if (op === 'conversations') {
    const st = loadState();
    const regFile = join(process.env.FS_ATG_STATE_DIR ? resolve(process.env.FS_ATG_STATE_DIR) : __dirname, '.fsatg_conversations.json');
    const wsRoot = String(data?.workspaceRoot || st.lastWorkspaceRoot || '').trim();
    const accountScope = resolveStableAccountScope(st);
    const projectScope = resolveCanonicalProjectScope(wsRoot);
    const registry = await inspectConversationRegistry({ registryFile: regFile, accountScope, projectScope, roleIds: DEFAULT_ROLE_IDS });
    const authorization = getAuthorizationStatus();
    const remote = data?.includeRemote === true
      ? await inspectAccountChatQuotaReadOnly(st, fsJson).catch((err) => ({ available: false, informationalOnly: true, error: String(err?.message || err).slice(0, 140) }))
      : null;
    return { ok: true, authorization, registry, remote, workspaceRoot: wsRoot || null };
  }
  if (op === 'conversations_unlock') {
    const regFile = join(process.env.FS_ATG_STATE_DIR ? resolve(process.env.FS_ATG_STATE_DIR) : __dirname, '.fsatg_conversations.json');
    return await clearStaleConversationLock(regFile);
  }
  if (op === 'manual_missions_list') {
    const st = loadState();
    const ws = String(data?.workspaceRoot || st.lastWorkspaceRoot || '').trim();
    const registryFile = manualMissionsRegistryPath(__dirname);
    const all = await listManualMissions({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      projectScope: resolveCanonicalProjectScope(ws),
      workspaceRoot: ws,
      includeArchived: data?.includeArchived === true,
    });
    const missions = await listManualMissions({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      projectScope: resolveCanonicalProjectScope(ws),
      workspaceRoot: ws,
      includeArchived: data?.includeArchived === true,
      offset: data?.offset || 0,
      limit: data?.limit || 0,
    });
    return { ok: true, mode: 'manual-import', automaticDelegation: false, totalCount: all.length, missions, workspaceRoot: ws || null };
  }
  if (op === 'manual_mission_archive') {
    const st = loadState();
    const registryFile = manualMissionsRegistryPath(__dirname);
    const mission = await archiveManualMission({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      missionId: data?.missionId,
      archived: data?.archived !== false,
    });
    return { ok: true, mode: 'manual-import', automaticDelegation: false, mission };
  }
  if (op === 'manual_mission_create') {
    const st = loadState();
    const ws = String(data?.workspaceRoot || st.lastWorkspaceRoot || '').trim();
    const registryFile = manualMissionsRegistryPath(__dirname);
    const mission = await createManualMission({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      projectScope: resolveCanonicalProjectScope(ws),
      workspaceRoot: ws,
      title: data?.title,
      task: data?.task,
      roleIds: data?.roleIds,
      agents: listAgents(),
    });
    return { ok: true, mode: 'manual-import', automaticDelegation: false, mission };
  }
  if (op === 'manual_mission_brief') {
    const st = loadState();
    const registryFile = manualMissionsRegistryPath(__dirname);
    return await buildManualStepBrief({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      missionId: data?.missionId,
      stepId: data?.stepId,
      agents: listAgents(),
      markCopied: data?.markCopied !== false,
      newAttempt: data?.newAttempt === true,
    });
  }
  if (op === 'manual_mission_import') {
    const rawResp = data?.responseText;
    if (typeof rawResp !== 'string') {
      throw new ApiError(400, 'INVALID_PAYLOAD', 'Le champ responseText doit être une chaîne de caractères.');
    }
    if (Buffer.byteLength(rawResp, 'utf8') > MAX_RESPONSE_BYTES) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', `Réponse trop volumineuse (max ${MAX_RESPONSE_BYTES} octets).`);
    }
    const st = loadState();
    const registryFile = manualMissionsRegistryPath(__dirname);
    const mission = await importManualStepResponse({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      missionId: data?.missionId,
      stepId: data?.stepId,
      responseText: rawResp,
      modelReported: data?.modelReported,
      attemptId: data?.attemptId,
      briefDigest: data?.briefDigest,
    });
    return { ok: true, mode: 'manual-import', automaticDelegation: false, duplicate: Boolean(mission.duplicate), idempotent: Boolean(mission.idempotent), mission };
  }
  if (op === 'manual_mission_review') {
    const st = loadState();
    const registryFile = manualMissionsRegistryPath(__dirname);
    const mission = await reviewManualStep({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      missionId: data?.missionId,
      stepId: data?.stepId,
      verdict: data?.verdict,
      note: data?.note,
    });
    return { ok: true, mode: 'manual-import', automaticDelegation: false, mission };
  }
  if (op === 'manual_mission_step') {
    const st = loadState();
    const registryFile = manualMissionsRegistryPath(__dirname);
    return { ok: true, step: await getManualStepDetail({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      missionId: data?.missionId,
      stepId: data?.stepId,
    }) };
  }
  if (op === 'manual_mission_cancel') {
    const st = loadState();
    const registryFile = manualMissionsRegistryPath(__dirname);
    const mission = await cancelManualMission({
      registryFile,
      accountScope: resolveStableAccountScope(st),
      missionId: data?.missionId,
    });
    return { ok: true, mode: 'manual-import', automaticDelegation: false, mission };
  }
  if (op === 'clone') {
    const cloned = duplicateAgent(data?.id, { name: data?.name });
    logEvent('info', 'agents', 'agents.clone', `Agent dupliqué : ${cloned.name} (${cloned.id})`);
    return { ok: true, agent: cloned, agents: listAgents() };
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
    const reqId = typeof data?.requestId === 'string' ? data.requestId.trim() : '';
    if (reqId) {
      const now = Date.now();
      for (const [k, v] of recentAgentRequests.entries()) {
        if (now - v.at > 60_000) recentAgentRequests.delete(k);
      }
      const dup = recentAgentRequests.get(reqId);
      if (dup) return dup.result;
    }
    const agent = getAgent(data?.id);
    if (!agent) throw new ApiError(404, 'AGENT_NOT_FOUND', 'Agent introuvable.');
    if (!agent.enabled) throw new ApiError(400, 'AGENT_DISABLED', `L’agent « ${agent.name} » est désactivé.`);
    const userTask = String(data?.task || '').trim();
    if (!userTask) throw new ApiError(400, 'EMPTY_TASK', 'Indique une tâche à confier à cet agent.');
    const rawSt = loadState();
    const globalPermMode = PERMISSION_MODES.includes(rawSt.permissionMode) ? rawSt.permissionMode : 'acceptEdits';
    const baseSt = profileState(rawSt, agent.routingProfile || 'auto');
    const preBrief = buildAgentExecutionBrief(agent, userTask, {
      globalPermissionMode: globalPermMode,
      computerUseEnabled: rawSt.computerUseEnabled !== false,
      useClientTools: rawSt.useClientTools !== false,
    });
    if (preBrief.pcAccess === 'autonomous') {
      const grant = getDesktopGrantView();
      if (!grant.active || !grant.allowInput) {
        throw new ApiError(403, 'PC_GRANT_REQUIRED', 'Contrôle PC autonome bloqué : autorise d’abord une fenêtre cible (souris/clavier) depuis la fenêtre de lancement ou Réglages > Ponts locaux.');
      }
    }
    const useOrchestra = agent.id === 'orchestre' && data?.orchestrate !== false;
    if (useOrchestra) {
      const authStatus = getAuthorizationStatus();
      if (!authStatus.authorized) {
        throw new ApiError(403, 'PROVIDER_NOT_AUTHORIZED', 'Délégation automatique multi-agent indisponible : aucune connexion France Student officiellement autorisée. Utilise le mode manuel (Copier brief / Importer réponse FS).');
      }
    }
    const approvalOf = String(data?.approvalOf || '').trim();
    if (approvalOf) {
      const hs = loadState();
      const before = (hs.history || []).length;
      hs.history = (hs.history || []).filter((h) => !(String(h.jobId || h.id || '') === approvalOf && h.status === 'needs_approval'));
      if (hs.history.length !== before) saveState(hs, { replaceHistory: true });
    }
    const writeRequested = isWriteRequested(preBrief.permissionMode, preBrief.executionMode, baseSt.useClientTools !== false);
    const target = resolveTargetWorkspace(String(data?.workspaceRoot || '').trim(), baseSt, { requireForWrite: writeRequested });
    const binding = rawSt.fsWorkspaceProjects?.[target.root];
    const projectId = binding?.credentialVersion === rawSt.credentialVersion ? binding?.id || null : null;

    if (useOrchestra) {
      const specialists = listAgents().filter((a) => a.enabled && a.id !== 'orchestre');
      const orchJobId = randomUUID().slice(0, 8);
      const orchAc = new AbortController();
      orchestraControllers.set(orchJobId, orchAc);
      const team = await deferred.createTeam({
        title: `Orchestre · ${userTask.split('\n')[0].slice(0, 64)}`,
        credentialVersion: rawSt.credentialVersion,
        members: [],
      }).catch(() => null);
      const orchJob = {
        id: orchJobId,
        teamId: team?.id || null,
        title: `${ATG} [Orchestre] ${userTask.split('\n')[0].slice(0, 56)}`,
        task: userTask,
        rawTask: userTask,
        agentId: agent.id,
        agentName: agent.name,
        agentPromptVersion: preBrief.agentPromptVersion,
        workspaceRoot: target.root || undefined,
        projectId,
        executionMode: 'plan',
        permissionMode: preBrief.permissionMode,
        routingProfile: agent.routingProfile || 'auto',
        orchestraSteps: [],
        orchestraPlan: null,
        orchestraVerdict: null,
        status: 'running',
        activityPhase: 'plan',
        createdAt: Date.now(),
        startedAt: Date.now(),
        receivedChars: 0,
        thoughts: [`Orchestre multi-agent démarré · ${specialists.length} spécialiste(s) actif(s)`],
        activityLog: [{ at: Date.now(), kind: 'team', status: 'running', label: 'Orchestre · Planification', detail: `${specialists.length} spécialiste(s) actif(s)` }],
        checklist: [],
        filesWritten: [],
        commandsRun: [],
        response: '',
        summary: 'Orchestre planifie la mission…',
      };
      jobs.set(orchJobId, orchJob);
      logEvent('info', 'agents', 'agents.orchestra.start', `Mission multi-agent Orchestre lancée (${orchJobId})`, { specialists: specialists.map((s) => s.id) });

      void (async () => {
        try {
          const outcome = await runOrchestratedMission({
            userTask,
            orchestraAgent: agent,
            specialists,
            workspaceRoot: target.root || '',
            signal: orchAc.signal,
            maxParallel: Math.min(2, panelParallelLimit(rawSt)),
            allowFallback: false,
            maxRepairPasses: rawSt.permissionMode === 'full' ? 1 : 0,
            onEvent: (ev) => {
              if (ev.type === 'plan.started') {
                orchJob.summary = ev.label;
                orchJob.thoughts.push(ev.label);
              } else if (ev.type === 'plan.fallback') {
                recordActivity(orchJob, 'Plan de repli déterministe', { kind: 'fallback', status: 'info', detail: ev.label });
                orchJob.thoughts.push(ev.label);
              } else if (ev.type === 'plan.created') {
                orchJob.orchestraPlan = { goal: ev.plan.goal, summary: ev.plan.summary, fallback: Boolean(ev.fallbackUsed), steps: ev.plan.steps.map((s) => ({ id: s.id, agentId: s.agentId, agentName: s.agentName, title: s.title, dependsOn: s.dependsOn })) };
                orchJob.checklist = ev.plan.steps.map((s) => ({ id: s.id, text: `${s.agentName} · ${s.title}`, status: 'pending' }));
                orchJob.summary = ev.label;
                recordActivity(orchJob, 'Plan multi-agent validé', { kind: 'plan', status: 'ok', detail: `${ev.plan.steps.length} étape(s)` });
              } else if (ev.type === 'step.started') {
                const ci = orchJob.checklist.find((c) => c.id === ev.step.id);
                if (ci) ci.status = 'in_progress';
                orchJob.summary = `Étape en cours : ${ev.step.agentName || ev.agent.name} — ${ev.step.title}`;
                recordActivity(orchJob, `${ev.agent.name} · ${ev.step.title}`, { kind: 'team', status: 'running' });
              } else if (ev.type === 'step.completed' || ev.type === 'step.skipped') {
                const ci = orchJob.checklist.find((c) => c.id === ev.step.id);
                if (ci) ci.status = ev.step.status;
                orchJob.orchestraSteps = [...(orchJob.orchestraSteps || []), { id: ev.step.id, agentId: ev.step.agentId, agentName: ev.step.agentName, title: ev.step.title, status: ev.step.status, model: ev.step.model, requestedModel: ev.step.requestedModel ?? null, routedModel: ev.step.routedModel ?? null, reportedModel: ev.step.reportedModel ?? null, error: ev.step.error ?? null, filesCount: ev.step.filesWritten?.length || 0, commandsCount: ev.step.commandsRun?.length || 0 }];
                orchJob.filesWritten = [...(orchJob.filesWritten || []), ...(ev.step.filesWritten || [])];
                orchJob.commandsRun = [...(orchJob.commandsRun || []), ...(ev.step.commandsRun || [])];
                recordActivity(orchJob, `${ev.step.agentName} · ${ev.step.title}`, { kind: 'team', status: ev.step.status === 'done' ? 'ok' : 'error', detail: ev.step.model || ev.step.status });
              } else if (ev.type === 'repair.started') {
                orchJob.summary = ev.label;
                orchJob.thoughts.push(ev.label);
                recordActivity(orchJob, ev.label, { kind: 'fallback', status: 'running' });
              } else if (ev.type === 'synthesis.started') {
                orchJob.activityPhase = 'response';
                orchJob.summary = ev.label;
                orchJob.thoughts.push(ev.label);
              }
              orchJob.thoughts = orchJob.thoughts.slice(-20);
            },
            executeStep: async ({ id, phase, agent: stepAgent, title, instruction, handoffContext, activeRoster, readOnly }) => {
              if (orchAc.signal.aborted) return { status: 'cancelled', error: 'Mission annulée.' };
              const latestSt = loadState();
              if (agentPolicyFingerprint(latestSt) !== agentPolicyFingerprint(rawSt))
                return { status: 'blocked', error: 'Compte ou politique globale modifié depuis la mission.' };
              if (agentDispatchFingerprint(getAgent(agent.id)) !== agentDispatchFingerprint(agent))
                return { status: 'blocked', error: 'Profil Orchestre modifié depuis la mission.' };
              const currentStepAgent = getAgent(stepAgent.id);
              if (!currentStepAgent?.enabled || agentDispatchFingerprint(currentStepAgent) !== agentDispatchFingerprint(stepAgent))
                return { status: 'blocked', error: 'Profil spécialiste supprimé, désactivé ou modifié.' };
              const latestGlobal = PERMISSION_MODES.includes(latestSt.permissionMode) ? latestSt.permissionMode : 'acceptEdits';
              const stepSt = profileState(latestSt, stepAgent.routingProfile || 'auto');
              const stepBrief = buildAgentExecutionBrief(currentStepAgent, instruction, {
                globalPermissionMode: readOnly ? 'plan' : latestGlobal,
                computerUseEnabled: !readOnly && latestSt.computerUseEnabled !== false,
                useClientTools: latestSt.useClientTools !== false,
                workspaceRoot: target.root || '',
                handoffContext,
                phase,
                activeRoster: activeRoster || null,
              });
              const mutates = stepBrief.capabilities.writeFiles || stepBrief.capabilities.runCommands;
              const childGuard = makeAgentDispatchGuard(currentStepAgent, rawSt, target, mutates);
              const issue = agentDispatchProblem(childGuard, currentStepAgent, latestSt,
                target.root ? inspectWorkspacePath(target.root) : null, workspaceView(latestSt).workspaceRootConfirmed);
              if (issue) return { status: 'blocked', error: issue };
              const childId = randomUUID().slice(0, 8);
              const childJob = {
                id: childId,
                teamId: team?.id || null,
                parentOrchestraId: orchJobId,
                agentGuard: childGuard,
                orchestraGuard: { id: agent.id, fingerprint: agentDispatchFingerprint(agent) },
                stepId: id,
                title: `${ATG} [${stepAgent.name}] ${title.slice(0, 48)}`,
                task: stepBrief.task,
                rawTask: stepBrief.rawTask,
                agentId: stepAgent.id,
                agentName: stepAgent.name,
                agentPromptVersion: stepBrief.agentPromptVersion,
                agentInstructions: stepBrief.agentInstructions,
                workspaceRoot: target.root || undefined,
                projectId,
                explicitModel: stepBrief.explicitModel,
                executionMode: stepBrief.executionMode,
                permissionMode: stepBrief.permissionMode,
                capabilities: stepBrief.capabilities,
                reasoningEffort: stepSt.reasoningEffort || 'deep',
                routingProfile: stepBrief.routingProfile,
                webSearchMode: stepBrief.webSearch,
                pcAccess: stepBrief.pcAccess,
                liveComputerMode: false,
                status: 'queued',
                createdAt: Date.now(),
                receivedChars: 0,
                thoughts: [`Orchestre · ${phase} → ${stepAgent.name}`],
                activityLog: [],
                response: '',
                summary: '',
              };
              jobs.set(childId, childJob);
              queue.push(childJob);
              pump();
              const doneChild = await waitForJobDone(childId, orchAc.signal);
              return {
                id,
                status: doneChild.status,
                model: doneChild.reportedModel || null,
                 requestedModel: doneChild.explicitModel || doneChild.requestedModel || null,
                 routedModel: doneChild.routedModel || null,
                 reportedModel: doneChild.reportedModel || null,
                 modelEvidence: doneChild.reportedModel ? 'stream-result-model-field' : 'unconfirmed',
                response: doneChild.response || '',
                error: doneChild.error || null,
                filesWritten: doneChild.filesWritten || [],
                commandsRun: doneChild.commandsRun || [],
              };
            },
          });
          orchJob.orchestraVerdict = outcome.verdict;
          orchJob.orchestraStatus = outcome.status || (outcome.cancelled ? 'cancelled' : outcome.ok ? 'done' : 'error');
          orchJob.orchestraErrorCode = outcome.errorCode || null;
          orchJob.response = String(outcome.synthesis || '').slice(0, 160_000);
          orchJob.summary = orchJob.response.slice(0, 400);
          orchJob.receivedChars = orchJob.response.length;
          if (outcome.cancelled || orchAc.signal.aborted) {
            finishJob(orchJob, 'cancelled');
          } else if (orchJob.orchestraStatus === 'refused') {
            orchJob.error = `Refus fournisseur (${orchJob.orchestraErrorCode || 'provider_refusal'}) : ${orchJob.summary}`;
            finishJob(orchJob, 'error');
          } else if (!outcome.ok && outcome.verdict === 'A_CORRIGER') {
            orchJob.error = 'Mission terminée avec des défauts signalés (À CORRIGER).';
            finishJob(orchJob, 'error');
          } else {
            if (!outcome.ok) orchJob.error = `Mission interrompue (${orchJob.orchestraStatus}) : ${orchJob.summary}`;
            finishJob(orchJob, outcome.ok ? 'done' : 'error');
          }
        } catch (err) {
          if (orchAc.signal.aborted) {
            finishJob(orchJob, 'cancelled');
          } else {
            orchJob.error = err?.message || 'Erreur orchestration.';
            finishJob(orchJob, 'error');
          }
        } finally {
          orchestraControllers.delete(orchJobId);
        }
      })();

      const out = { ok: true, jobId: orchJobId, agent: agent.name, orchestrated: true, teamId: team?.id || null };
      if (reqId) recentAgentRequests.set(reqId, { at: Date.now(), result: out });
      return out;
    }

    const brief = buildAgentExecutionBrief(agent, userTask, {
      globalPermissionMode: globalPermMode,
      computerUseEnabled: rawSt.computerUseEnabled !== false,
      useClientTools: rawSt.useClientTools !== false,
      workspaceRoot: target.root || '',
    });
    const job = {
      id: randomUUID().slice(0, 8),
      title: `${ATG} [${agent.name}] ${userTask.split('\n')[0].slice(0, 56)}`,
      task: brief.task,
      rawTask: brief.rawTask,
      agentId: agent.id,
      agentName: agent.name,
      agentPromptVersion: brief.agentPromptVersion,
      agentGuard: makeAgentDispatchGuard(agent, rawSt, target, Boolean(brief.capabilities.writeFiles || brief.capabilities.runCommands)),
      agentInstructions: brief.agentInstructions,
      workspaceRoot: target.root || undefined,
      projectId,
      explicitModel: brief.explicitModel,
      approveModel: data?.approveModel || undefined,
      executionMode: brief.executionMode,
      permissionMode: brief.permissionMode,
      capabilities: brief.capabilities,
      reasoningEffort: baseSt.reasoningEffort || 'deep',
      routingProfile: brief.routingProfile,
      webSearchMode: brief.webSearch,
      pcAccess: brief.pcAccess,
      liveComputerMode: brief.pcAccess === 'autonomous',
      status: 'queued',
      createdAt: Date.now(),
      receivedChars: 0,
      thoughts: [brief.cappedByGlobal ? `Permissions plafonnées par le réglage global (${globalPermMode}).` : `Agent actif · ${agent.name} (prompt v${brief.agentPromptVersion})`],
      response: '',
      summary: '',
    };
    jobs.set(job.id, job);
    queue.push(job);
    pump();
    logEvent('info', 'agents', 'agents.run', `Mission lancée via ${agent.name} (${job.id}) · mode=${brief.permissionMode}/${brief.executionMode} · capped=${brief.cappedByGlobal}`);
    const out = { ok: true, jobId: job.id, agent: agent.name, orchestrated: false, permissionMode: brief.permissionMode, cappedByGlobal: brief.cappedByGlobal };
    if (reqId) recentAgentRequests.set(reqId, { at: Date.now(), result: out });
    return out;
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

app.api('/api/defaults-config', (data) => {
  const op = String(data?.op || 'get').trim().toLowerCase();
  if (op === 'get') return inspectFsAtgEnvironment();
  const updated = updateFsAtgDefaults(data || {});
  logEvent('info', 'panel', 'defaults.update', 'Dossiers partagés / constantes MCP mis à jour.');
  return updated;
});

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
      autoDelegate: state.autoDelegate !== false,
      quotaStrategy: state.quotaStrategy || 'fs_priority',
      actionMode: state.actionMode || null,
      useClientTools: state.useClientTools !== false,
      smartRouting: state.smartRouting !== false,
      specialtyRouting: state.specialtyRouting !== false,
      quotaSaver: state.quotaSaver !== false,
      mistralFirstForSimple: state.mistralFirstForSimple !== false,
      opusEconomyGuard: state.opusEconomyGuard !== false,
      showReasoning: state.showReasoning !== false,
      reuseChat: state.reuseChat !== false,
      contextMode: state.contextMode || 'minimal',
      contextCompactPercent: state.contextCompactPercent ?? 45,
      autoPromptCompression: state.autoPromptCompression !== false,
      autoSyncFsProject: Boolean(state.autoSyncFsProject),
      compactUi: Boolean(state.compactUi),
      webDomainPreset: state.webDomainPreset || 'open',
      webSearchMode: state.webSearchMode || 'auto',
      canvasMode: state.canvasMode || 'auto',
      imageGenMode: state.imageGenMode || 'auto',
      computerUseEnabled: state.computerUseEnabled !== false,
      chromeExtensionEnabled: Boolean(state.chromeExtensionEnabled),
      uiPrefs: state.uiPrefs || {},
    },
  };
});

app.api('/api/config/import', (data) => {
  const cfg = data?.config;
  if (!cfg || typeof cfg !== 'object' || ![1, 2].includes(Number(cfg.fsatgConfigVersion))) {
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
  const boolKeys = [
    'autoDelegate', 'useClientTools', 'smartRouting', 'specialtyRouting',
    'quotaSaver', 'mistralFirstForSimple', 'opusEconomyGuard', 'showReasoning',
    'reuseChat', 'autoPromptCompression', 'autoSyncFsProject', 'compactUi',
    'computerUseEnabled', 'chromeExtensionEnabled',
  ];
  for (const k of boolKeys) {
    if (typeof cfg[k] === 'boolean') { state[k] = cfg[k]; applied.push(k); }
  }
  if (typeof cfg.quotaStrategy === 'string' && QUOTA_STRATEGIES.includes(normalizeQuotaStrategy(cfg.quotaStrategy, ''))) {
    state.quotaStrategy = normalizeQuotaStrategy(cfg.quotaStrategy, 'fs_priority');
    applied.push('quotaStrategy');
  }
  if (['review', 'auto', 'autonomous'].includes(cfg.actionMode)) { state.actionMode = cfg.actionMode; applied.push('actionMode'); }
  if (['minimal', 'targeted', 'smart'].includes(cfg.contextMode)) { state.contextMode = cfg.contextMode; applied.push('contextMode'); }
  if (typeof cfg.contextCompactPercent === 'number') {
    state.contextCompactPercent = Math.max(45, Math.min(95, Math.round(cfg.contextCompactPercent)));
    applied.push('contextCompactPercent');
  }
  if (typeof cfg.webDomainPreset === 'string' && WEB_SEARCH_PRESETS[cfg.webDomainPreset]) {
    state.webDomainPreset = cfg.webDomainPreset;
    applied.push('webDomainPreset');
  }
  if (cfg.webSearchMode !== undefined) { state.webSearchMode = normalizeTriggerMode(cfg.webSearchMode, 'auto'); state.enableWebSearch = state.webSearchMode !== 'off'; applied.push('webSearchMode'); }
  if (cfg.canvasMode !== undefined) { state.canvasMode = normalizeTriggerMode(cfg.canvasMode, 'auto'); applied.push('canvasMode'); }
  if (cfg.imageGenMode !== undefined) { state.imageGenMode = normalizeTriggerMode(cfg.imageGenMode, 'auto'); applied.push('imageGenMode'); }
  if (cfg.uiPrefs && typeof cfg.uiPrefs === 'object' && !Array.isArray(cfg.uiPrefs)) {
    state.uiPrefs = { ...(state.uiPrefs || {}), ...cfg.uiPrefs };
    applied.push('uiPrefs');
  }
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
  try { syncAgentsRule(state.autoDelegate !== false, state.permissionMode, state.quotaStrategy); } catch { /* ignore */ }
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
  const [mediaCaps, studioCaps] = await Promise.all([
    executeMediaAction({ action: 'capabilities' }, { mediaToolsEnabled: true }).catch(() => ({ ok: false })),
    detectStudioCapabilities(state.lastWorkspaceRoot || '').catch(() => ({ ok: false, count: 0, installedCount: 0, usableCount: 0, list: [] })),
  ]);
  return {
    ok: true,
    pluginVersion: readLocalPluginVersion(),
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    media: mediaCaps,
    studio: {
      ok: Boolean(studioCaps.ok),
      count: studioCaps.count || 0,
      installedCount: studioCaps.installedCount || 0,
      usableCount: studioCaps.usableCount || 0,
      tools: (studioCaps.list || []).map((t) => ({ id: t.id, name: t.name, installed: Boolean(t.installed), usableNow: Boolean(t.usableNow) })),
    },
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
  const id = String(data?.id || data?.jobId || '').trim();
  if (!id) return { ok: false };
  const orchCtrl = orchestraControllers.get(id);
  if (orchCtrl) {
    orchCtrl.abort();
    return { ok: true, orchestraCancelled: true };
  }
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
      agentInstructions: `Tu es le spécialiste « ${m.role} » dans une équipe multi-agent en lecture seule. Analyse rigoureusement ta partie, cite des preuves concrètes et ne prétends jamais avoir modifié ou exécuté ce qui n’a pas été fait.`,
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
    name: data?.name,
    category: data?.category,
    description: data?.description,
    apiKeys: data?.apiKeys,
    envKeys: data?.envKeys,
    command: data?.command,
    args: data?.args,
    url: data?.url,
    headers: data?.headers,
    transport: data?.transport,
    allowPrivateNetwork: data?.allowPrivateNetwork,
    confirmShellCommand: data?.confirmShellCommand,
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
    headers: data?.headers,
    transport: data?.transport,
    envKeys: data?.envKeys,
    apiKeys: data?.apiKeys,
    allowPrivateNetwork: data?.allowPrivateNetwork,
    confirmShellCommand: data?.confirmShellCommand,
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
