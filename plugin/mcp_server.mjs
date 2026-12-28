import { deferredStore, publicDeferredItems } from './deferred_work.mjs';
import { acquireProjectMutation, createProjectCheckpoint } from './project_checkpoints.mjs';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  ATG,
  ANTIGRAVITY_QUOTA_VISIBILITY,
  CONNECTOR_VERSION,
  FULL_CASCADE_MAX_FALLBACK_MODELS,
  MCP_TOOL_CATALOG,
  OFFICIAL_API_BASE_URL,
  REASONING_EFFORTS,
  acquireGlobalSlot,
  apiCredentialStatus,
  assignTeamModels,
  buildReasoningDirective,
  buildTeamSynthesis,
  clearCancelRequest,
  compactChatContext,
  compactCatalog,
  compactPromptText,
  computeAdaptiveToolTurns,
  detectOfficialDesktopApp,
  estimateFsQuotaAfter,
  enrichModelsCatalog,
  estimateAntigravityJobSavings,
  estimateTokens,
  fetchAgentsAndModels,
  fetchChatContext,
  fetchChatStreamMetrics,
  fetchImageGenerationModels,
  fetchLiveAlertsAndNotes,
  fetchModelCatalog,
  fetchQuotaSnapshot,
  fetchRemoteCatalog,
  formatWorkspaceSymbolIndex,
  fsJson,
  getGlobalCooldown,
  getRoutingSummaryMatrix,
  globalSlotStatus,
  isJobCancelRequested,
  isQuotaExemptModel,
  listAccounts,
  loadState,
  measureAntigravityFootprint,
  modelSupportsClientTools,
  normalizeProviderTokenUsage,
  normalizeReasoningEffort,
  parseTaskDirectives,
  pickModel,
  recordAntigravitySavings,
  resolveSafe,
  saveState,
  streamGenerationWithRefusalFallback,
  summarizeRetryReason,
  syncWorkspaceToFsProject,
  workspaceSketch,
  workspaceSymbolIndex,
  writeLiveJobs,
  HISTORY_LIMIT,
  buildApprovalFields,
  buildComplexityDirective,
  cancelRemoteChatStream,
  detectPromptLanguage,
  prepareVisionAttachments,
  runAutonomousComputerLoop,
  VISION_LIVE_INSTRUCTIONS,
} from './fs_core.mjs';
import { redactSecrets, LOG_PATH, countRecentErrors, logEvent, readLogs } from './logger.mjs';
import {
  addProjectNote,
  buildTurn1Annex,
  clearProjectMemory,
  forgetFact,
  getProjectMemory,
  learnFact,
  observePromptSignals,
  removeProjectNote,
  setPreprompt,
} from './memory_store.mjs';
import {
  PERMISSION_MODES,
  buildToolInstructions,
  recordActivity, recordToolActivity, recordToolResult,
  isWriteRequested,
  clipText,
  createWorkspaceToolRunner,
  listUndoEntries,
  toolsForPermissionMode,
  undoLastChange,
} from './tools_engine.mjs';
import { executeComputerAction } from './computer_use.mjs';
import { executeCanvasAction } from './canvas_tools.mjs';
import { MCP_HUB_ACTIONS, executeMcpHubAction } from './mcp_hub.mjs';
import { detectAntigravityPlugins } from './pc_mcp_scanner.mjs';

const NATURAL_INSTRUCTIONS = `Réponds de façon directe et concise en français (pas de blabla), avec le code complet exécutable si demandé.`;
const NATURAL_INSTRUCTIONS_EN = `Reply directly and concisely in English (no fluff), providing complete executable code when requested.`;

const CANVAS_INSTRUCTIONS = `Réponds clairement en français. Mets le code ou document complet dans un document Canvas (createDocument) ou en bloc Markdown prêt à copier.`;

const PLAN_INSTRUCTIONS = `Propose un plan court et vérifiable (étapes, fichiers précis impactés, risques et commande de vérification), sans écrire tout le code.`;

const WEB_RESEARCH_INSTRUCTIONS = `Réponds en français de façon claire, structurée et sourcée à partir de la recherche web (privilégie les sources officielles/primaires et cite les liens).`;

const PATCH_INSTRUCTIONS = `Donne uniquement les extraits à modifier au format TARGET: puis REPLACE: en blocs de code, avec 2 à 3 lignes de contexte exact autour de chaque bloc.`;

const PLAN_B_PART_INSTRUCTIONS = `Donne directement la réponse ou le bloc de code complet demandé pour cette partie.`;

const FINAL = new Set(['done', 'error', 'cancelled', 'needs_approval']);
const EXECUTION_MODES = new Set(['generate', 'apply', 'plan', 'patch', 'dry-run']);
const ROUTING_PROFILES = new Set(['auto', 'eco', 'fast', 'quality', 'security', 'refactor']);
const jobs = new Map();
const deferred = deferredStore();
const running = new Map();
const queue = [];
const listeners = new Set();
const diagnosticState = { lastApiError: null, lastApiAt: null, lastModelsError: null, lastModelsAt: null };

function notify() {
  const live = [...jobs.values()].map(publicView);
  writeLiveJobs(live);
  for (const fn of listeners) fn();
}

const liveHeartbeat = setInterval(() => {
  if (!jobs.size) return;
  for (const [id] of [...jobs.entries()]) {
    if (isJobCancelRequested(id)) {
      clearCancelRequest(id);
      cancelLocalJob(id);
    }
  }
  if (jobs.size) notify();
}, 1_200);
liveHeartbeat.unref?.();

function directSessionKey(job) {
  return job.workspaceRoot ? `workspace:${resolve(job.workspaceRoot).toLowerCase()}` : 'mcp:global';
}

function modelSessionKey(baseKey, modelId) {
  const m = String(modelId || '').trim().toLowerCase();
  return m ? `${baseKey}::${m}` : baseKey;
}

async function prepareDirectChat(st, baseKey, modelId) {
  if (st.reuseChat === false) return undefined;
  const fullKey = modelSessionKey(baseKey, modelId);
  const chatId = st.directChats?.[fullKey];
  if (!chatId) return undefined;
  try {
    const context = await fetchChatContext(st, chatId);
    const threshold = Number(st.contextCompactPercent ?? 45);
    if (typeof context?.usagePercent === 'number' && context.usagePercent >= threshold) {
      await compactChatContext(st, chatId);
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

function rememberDirectChat(baseKey, chatId, modelId) {
  if (!chatId) return;
  const st = loadState();
  if (st.reuseChat === false) return;
  const fullKey = modelSessionKey(baseKey, modelId);
  st.directChats = { ...(st.directChats || {}), [fullKey]: chatId };
  st.directChatTimestamps = { ...(st.directChatTimestamps || {}), [fullKey]: Date.now() };
  saveState(st);
}

function forgetDirectChat(chatId) {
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

function contextModeOf(job, st) {
  return ['minimal', 'targeted', 'smart'].includes(job.contextMode) ? job.contextMode
    : (['minimal', 'targeted', 'smart'].includes(st.contextMode) ? st.contextMode : 'minimal');
}

function connectorSnapshot(st) {
  const perm = PERMISSION_MODES.includes(st.permissionMode) ? st.permissionMode : 'acceptEdits';
  return {
    name: 'fs-atg',
    version: CONNECTOR_VERSION,
    transport: 'stdio',
    registration: 'declared',
    readOnlyWorkspace: perm === 'plan' || st.useClientTools === false,
    permissionMode: perm,
    useClientTools: st.useClientTools !== false,
    autoDelegate: st.autoDelegate !== false,
    toolCount: MCP_TOOL_CATALOG.length,
    tools: MCP_TOOL_CATALOG,
    slots: globalSlotStatus(st),
    cooldown: getGlobalCooldown(st),
  };
}

function normalizedDelegation(task, requestedMode, requestedProfile, requestedPerm, requestedEffort) {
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

// Ciblage explicite du projet : même contrat que le panneau (`lastWorkspaceRoot` + `workspaceRootConfirmed`).
// Un `workspaceRoot` passé à fs_delegate est validé (absolu, dossier existant) puis mémorisé comme confirmé ;
// sans lui, seul un workspace déjà confirmé sert de repli et toute écriture sans cible confirmée est refusée.
function checkWorkspaceDir(raw) {
  const input = String(raw ?? '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!input) return { valid: false, root: '', reason: 'vide' };
  if (!isAbsolute(input)) return { valid: false, root: '', reason: 'le chemin doit être absolu' };
  const root = resolve(input);
  try {
    if (!existsSync(root) || !statSync(root).isDirectory()) return { valid: false, root: '', reason: 'dossier introuvable' };
  } catch {
    return { valid: false, root: '', reason: 'dossier inaccessible' };
  }
  return { valid: true, root, reason: null };
}

function resolveMcpWorkspace(explicitRaw, st, { requireForWrite = false } = {}) {
  if (String(explicitRaw ?? '').trim()) {
    const chk = checkWorkspaceDir(explicitRaw);
    if (!chk.valid) throw new Error(`workspaceRoot invalide (${chk.reason}) : ${String(explicitRaw).trim()}`);
    return { root: chk.root, explicit: true };
  }
  const stored = checkWorkspaceDir(st.lastWorkspaceRoot);
  if (stored.valid && st.workspaceRootConfirmed === true) return { root: stored.root, explicit: false };
  if (requireForWrite && stored.valid) {
    // Un workspace mémorisé mais jamais confirmé ne doit pas recevoir d'écriture silencieuse.
    throw new Error(
      `workspaceRoot requis : « ${stored.root} » n’a jamais été confirmé comme cible. Passe workspaceRoot `
      + '(chemin absolu du projet) pour autoriser l’écriture, ou utilise permissionMode="plan" / executionMode="plan" pour rester en lecture seule.',
    );
  }
  return { root: '', explicit: false };
}

function profileState(st, profile) {
  const routingProfile = ROUTING_PROFILES.has(profile) ? profile : (ROUTING_PROFILES.has(st.routingProfile) ? st.routingProfile : 'auto');
  return { ...st, routingProfile };
}

function extToFenceLang(relPath = '') {
  const ext = String(relPath).split('.').pop()?.toLowerCase() || '';
  const map = { js: 'js', mjs: 'js', cjs: 'js', ts: 'ts', tsx: 'tsx', jsx: 'jsx', py: 'python', rs: 'rust', html: 'html', css: 'css', scss: 'scss', json: 'json', md: 'md', yml: 'yaml', yaml: 'yaml', toml: 'toml', sql: 'sql', sh: 'bash', ps1: 'powershell' };
  return map[ext] || '';
}

function buildNaturalPrompt(basePrompt, job, st, hasPersistentChat, { useTools = false } = {}) {
  const mode = contextModeOf(job, st);
  let next = basePrompt;
  if (job.parentId) {
    const parent = st.history?.find((h) => (h.id || h.jobId) === job.parentId);
    if (parent && (!parent.workspaceRoot || parent.workspaceRoot === job.workspaceRoot)) {
      if (parent.nextHint) next += `\nReprise : ${parent.nextHint}\nFichiers lus : ${(parent.filesRead || []).join(', ')}`;
      if (parent.nextHint && parent.task) next += `\nObjectif précédent : ${clipText(parent.task, 1200)}`;
      const snippet = hasPersistentChat ? '' : clipText(parent.response || parent.summary || '', 1200);
      if (snippet) next = `Contexte précédent :\n${snippet}\n\nNouvelle demande : ${next}`;
    }
  }
  if (!job.planB && !useTools && job.workspaceRoot && job.files?.length) {
    let remaining = 24_000;
    const chunks = [];
    for (const rel of job.files.slice(0, 6)) {
      try {
        const safe = resolveSafe(job.workspaceRoot, rel);
        const raw = readFileSync(safe.abs, 'utf-8');
        const slice = clipText(raw, Math.max(512, remaining));
        remaining -= slice.length;
        const fence = extToFenceLang(safe.rel);
        chunks.push(`Fichier \`${safe.rel}\` :\n\`\`\`${fence}\n${slice}\n\`\`\``);
        if (remaining <= 0) break;
      } catch (e) {
        logEvent('warn', 'mcp', 'context.file_skipped', `Impossible de lire ${rel} : ${e?.message ?? e}`, { jobId: job.id, rel });
      }
    }
    if (chunks.length) next += `\n\n${chunks.join('\n\n')}`;
  }
  const skipAnnexForTrivial = job.complexity?.level === 'trivial' && !useTools;
  if (!job.planB && !skipAnnexForTrivial && job.workspaceRoot && !hasPersistentChat) {
    try { observePromptSignals(job.workspaceRoot, basePrompt); } catch { /* ignore */ }
    const annex = buildTurn1Annex(job.workspaceRoot, { includeShortContext: Boolean(useTools || mode === 'smart'), task: job.task });
    if (annex) next += `\n\n${annex}`;
  } else if (!job.planB && job.workspaceRoot && mode === 'smart') {
    const index = formatWorkspaceSymbolIndex(workspaceSymbolIndex(job.workspaceRoot, 30), 2_000);
    if (index) next += `\n\nAperçu de structure :\n${index}`;
    else {
      const sketch = workspaceSketch(job.workspaceRoot, 30);
      if (sketch.length) next += `\n\nArborescence :\n${sketch.join('\n')}`;
    }
  }
  return { prompt: st?.quotaSaver !== false ? compactPromptText(next) : next, mode };
}

async function sessionAction(action, workspaceRoot) {
  const st = loadState();
  const baseKey = workspaceRoot ? `workspace:${resolve(workspaceRoot).toLowerCase()}` : 'mcp:global';
  const matchingKeys = Object.keys(st.directChats || {}).filter((k) => k === baseKey || k.startsWith(`${baseKey}::`));
  const chatId = matchingKeys.length ? st.directChats[matchingKeys[matchingKeys.length - 1]] : undefined;
  if (action === 'new') {
    if (matchingKeys.length) {
      for (const k of matchingKeys) delete st.directChats[k];
      saveState(st);
    }
    logEvent('info', 'mcp', 'session.new', 'Session réinitialisée pour la prochaine requête.', { key: baseKey, cleared: matchingKeys.length });
    return { ok: true, action, chatId: null, message: 'La prochaine demande ouvrira une nouvelle session.' };
  }
  if (!chatId) return { ok: true, action, chatId: null, usagePercent: null, message: 'Aucune session active.' };
  if (action === 'compact') {
    await compactChatContext(st, chatId);
    logEvent('info', 'mcp', 'session.compact', `Contexte compacté pour la session ${chatId}.`, { chatId });
  }
  const context = await fetchChatContext(st, chatId).catch(() => ({}));
  return { ok: true, action, chatId, activeChats: matchingKeys.length, usagePercent: context?.usagePercent ?? null };
}

async function diagnosticsSnapshot() {
  const st = loadState();
  const credential = await apiCredentialStatus(st);
  const keyConfigured = credential.configured === true;
  let quota = null;
  let apiVerified = false;
  let models = { available: false, source: 'not-authenticated', count: 0 };
  if (keyConfigured) {
    try {
      quota = await fetchQuotaSnapshot(st);
      apiVerified = true;
      diagnosticState.lastApiAt = Date.now();
      diagnosticState.lastApiError = null;
    } catch (error) {
      diagnosticState.lastApiAt = Date.now();
      diagnosticState.lastApiError = String(error?.message ?? error).slice(0, 220);
      logEvent('error', 'mcp', 'diagnostics.api_error', diagnosticState.lastApiError);
    }
    try {
      const bundle = await fetchAgentsAndModels(st);
      models = { available: Boolean(bundle.available), source: bundle.source ?? 'unknown', count: bundle.ids?.length ?? 0 };
      diagnosticState.lastModelsAt = Date.now();
      diagnosticState.lastModelsError = null;
    } catch (error) {
      diagnosticState.lastModelsAt = Date.now();
      diagnosticState.lastModelsError = String(error?.message ?? error).slice(0, 220);
      logEvent('error', 'mcp', 'diagnostics.models_error', diagnosticState.lastModelsError);
    }
  }
  const session = await sessionAction('status').catch(() => ({ chatId: null, usagePercent: null }));
  return {
    credential,
    api: { verified: apiVerified, lastCheckedAt: diagnosticState.lastApiAt, error: diagnosticState.lastApiError },
    models: { ...models, lastCheckedAt: diagnosticState.lastModelsAt, error: diagnosticState.lastModelsError },
    quota: quota ? { remainingPct: quota.remainingPct ?? null, resetAt: quota.resetAt ?? null } : null,
    mcp: { ...connectorSnapshot(st), activeJobs: jobs.size, queuedJobs: queue.length },
    footprint: measureAntigravityFootprint(),
    compatibility: detectAntigravityPlugins(),
    antigravityQuota: ANTIGRAVITY_QUOTA_VISIBILITY,
    session: { savedChatReference: Boolean(session.chatId), usagePercent: session.usagePercent ?? null },
    autoDelegate: st.autoDelegate !== false,
    recentErrors24h: countRecentErrors(),
    logPath: LOG_PATH,
  };
}

function publicView(j) {
  const end = j.endedAt ?? Date.now();
  const usage = j.usage ?? null;
  const tokenMeasurement = j.tokenMeasurement ?? {
    localPromptEstimateTokens: j.inputEstimateTokens ?? null,
    providerUsage: normalizeProviderTokenUsage(usage),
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
    planB: Boolean(j.planB),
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
    teamId: j.teamId ?? null,
    workspaceRoot: j.workspaceRoot ?? null,
    activityPhase: j.activityPhase ?? null,
    toolTurns: j.toolTurns ?? 0,
    permissionMode: j.permissionMode ?? null,
    reasoningEffort: j.reasoningEffort ?? null,
    complexity: j.complexity ?? null,
    lastThoughts: (j.thoughts || []).slice(-8),
    thoughts: (j.thoughts || []).slice(-12),
    error: j.error,
    planBRecommended: Boolean(j.planBRecommended),
    planBHint: j.planBHint ?? null,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    usage,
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
    canvasDocuments: j.canvasDocuments ?? [],
    canvasPreview: j.canvasPreview ?? null,
    computerSteps: j.computerSteps ?? null,
    antigravitySavings: j.antigravitySavings ?? null,
    quotaEstimate: j.quotaEstimate ?? null,
  };
}

function mcpCompactView(j, verbose = false) {
  if (j.status === 'needs_approval') {
    return {
      jobId: j.id ?? j.jobId,
      status: 'needs_approval',
      model: j.approvalModel || j.model,
      policy: 'ask',
      reason: j.approvalReason || j.routeReason,
      alternatives: j.alternatives ?? [],
      message: j.approvalMessage,
      nextStep: `Après accord explicite de l’utilisateur : fs_delegate({ task, approveModel: "${j.approvalModel || j.model}" })`
        + ((j.alternatives || []).length ? `, ou fs_delegate({ task, model: "${j.alternatives[0]}" }).` : '.'),
    };
  }
  if (verbose) return publicView(j);
  const rawResponse = String(j.response ?? '').trim() || String(j.summary ?? '').trim();
  const filesWritten = Array.isArray(j.filesWritten) && j.filesWritten.length
    ? j.filesWritten.map(({ path, action, added, removed, undoId }) => ({ path, action, added, removed, ...(undoId ? { undoId } : {}) }))
    : undefined;
  const commandsRun = Array.isArray(j.commandsRun) ? j.commandsRun.map(({ command, exitCode, durationMs }) => ({ command, exitCode, durationMs })) : [];
  const execution = {
    filesChanged: filesWritten?.length ?? 0,
    commandsExecuted: commandsRun.length,
    commandsFailed: commandsRun.filter(({ exitCode }) => Number.isInteger(exitCode) && exitCode !== 0).length,
  };
  const isDiskWriteDigest = !verbose && filesWritten?.length > 0 && rawResponse.length > 3500;
  const responseText = isDiskWriteDigest
    ? `${rawResponse.slice(0, 2600)}\n… [résumé compact ATG — code déjà écrit sur disque (${filesWritten.length} fichier(s)); passe verbose:true pour le texte intégral]`
    : rawResponse;
  return {
    delegatedBy: 'fs-atg',
    jobId: j.id ?? j.jobId,
    ...(j.chatId ? { chatId: j.chatId } : {}),
    status: j.status,
    model: j.model,
    ...(j.permissionMode ? { permissionMode: j.permissionMode } : {}),
    ...(j.toolTurns ? { toolTurns: j.toolTurns } : {}),
    ...(j.activityLog?.length ? { actionsCount: j.activityLog.length } : {}),
    ...(j.nextHint ? {
      toolLimitReached: Boolean(j.toolLimitReached),
      filesRead: j.filesRead ?? [],
      nextHint: j.nextHint,
      nextAction: `Appelle fs_delegate({ task: "Continue et termine la tâche", parentJobId: "${j.id ?? j.jobId}"${j.workspaceRoot ? `, workspaceRoot: ${JSON.stringify(j.workspaceRoot)}` : ''}, executionMode: "${j.executionMode || 'apply'}" })`,
    } : {}),
    ...(j.computerSteps?.length ? { computerSteps: j.computerSteps.length } : {}),
    ...(j.triggeredCapabilities ? { triggeredCapabilities: j.triggeredCapabilities } : {}),
    ...(j.webSearchSources?.length ? { webSearchSources: j.webSearchSources.slice(0, 8) } : {}),
    ...(j.generatedImages?.length ? { generatedImages: j.generatedImages } : {}),
    ...(j.canvasPreview ? { canvasPreview: j.canvasPreview } : {}),
    ...(filesWritten ? { filesWritten } : {}),
    execution,
    ...(j.checkpoint ? { checkpoint: j.checkpoint } : {}),
    ...(j.checkpointError ? { checkpointError: j.checkpointError } : {}),
    ...(j.explicitModel ? { requestedModel: j.explicitModel } : {}),
    ...(j.routeReason ? { route: j.routeReason } : {}),
    ...(j.checklist?.length ? { checklist: j.checklist } : {}),
    ...(commandsRun.length ? { commandsRun } : {}),
    ...(j.planB ? { planB: true } : {}),
    ...(j.partsResponses?.length ? { partsResponses: j.partsResponses } : (responseText ? { response: responseText } : {})),

    ...(j.error ? { error: j.error } : {}),
    ...(j.planBRecommended ? { planBRecommended: true, planBHint: j.planBHint } : {}),
    ...(j.refusals?.length ? { refusals: j.refusals } : {}),
    ...(j.antigravitySavings?.totalTokensSavedEst ? { savedAgTokensEst: j.antigravitySavings.totalTokensSavedEst } : {}),
    ...(j.quotaEstimate ? { quotaEstimate: j.quotaEstimate } : {}),
  };
}

function finishJob(job, status, { pumpAfter = true } = {}) {
  job.status = status;
  job.endedAt = Date.now();
  running.delete(job.id);
  jobs.delete(job.id);
  const st = loadState();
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
    job.antigravitySavings = estimateAntigravityJobSavings(job, {
      waitedInline: Boolean(job.waitedInline),
      partsCount: Array.isArray(job.partsResponses) && job.partsResponses.length ? job.partsResponses.length : 1,
    });
    recordAntigravitySavings(st, job.antigravitySavings, { isZeroQuota: isQuotaExemptModel(job.model) });
    logEvent('info', 'mcp', 'job.done', `Job ${job.id} terminé (${job.model}, ${job.response?.length ?? 0} car.).`, {
      jobId: job.id,
      model: job.model,
      chars: job.response?.length ?? 0,
      durationSec: job.startedAt ? Math.round((job.endedAt - job.startedAt) / 1000) : 0,
      planB: Boolean(job.planB),
    });
  } else if (status === 'error') {
    recordActivity(job, 'Échec de la tâche', { kind: 'error', status: 'error', detail: job.error || 'Erreur inconnue' });
    logEvent('error', 'mcp', 'job.error', `Job ${job.id} en échec : ${job.error || 'inconnu'}`, {
      jobId: job.id,
      model: job.model,
      attemptedModels: job.attemptedModels ?? [],
      refusals: job.refusals ?? [],
      planB: Boolean(job.planB),
    });
  } else if (status === 'cancelled') {
    logEvent('warn', 'mcp', 'job.cancelled', `Job ${job.id} annulé.`, { jobId: job.id, model: job.model });
  } else if (status === 'needs_approval') {
    logEvent('info', 'mcp', 'job.needs_approval', `Job ${job.id} en attente de confirmation utilisateur (${job.model}).`, { jobId: job.id, model: job.model });
  }
  if (job.toolLimitReached && job.chatId) {
    for (const [key, id] of Object.entries(st.directChats || {})) {
      if (id === job.chatId) delete st.directChats[key];
    }
  }
  const stored = {
    ...job,
    response: String(job.response ?? ''),
    summary: String(job.summary ?? '').slice(0, 400),
    thoughts: (job.thoughts || []).slice(-12),
  };
  if (job.workspaceRoot) st.lastWorkspaceRoot = resolve(job.workspaceRoot);
  if (job.teamId) {
    void deferred.setAgentPause(job.teamId, job.id, false).catch(() => {});
    void deferred.recordMember(job.teamId, publicDeferredItems([{
      id: job.teamId, status: 'team', members: [{ jobId: job.id }],
    }], [stored])[0].members[0]).catch((error) => {
      logEvent('warn', 'mcp', 'team.record_failed', error.message);
    });
  }
  st.history = [stored, ...(st.history || []).filter((h) => String(h?.jobId || h?.id || '') !== String(job.id))].slice(0, HISTORY_LIMIT);
  saveState(st);
  notify();
  if (pumpAfter) pump();
}

async function waitForAgent(job, signal) {
  if (!job.teamId) return;
  while (await deferred.agentPaused(job.teamId, job.id)) {
    signal.throwIfAborted();
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  signal.throwIfAborted();
}

async function runJob(job) {
  const ac = new AbortController();
  running.set(job.id, ac);
  job.status = 'waiting';
  notify();

  let thoughtBuf = '';
  const flushThought = () => {
    const t = thoughtBuf.trim();
    if (t) { job.thoughts.push(t); job.thoughts = job.thoughts.slice(-20); }
    thoughtBuf = '';
  };

  try {
    await waitForAgent(job, ac.signal);
    const st = profileState(loadState(), job.routingProfile);
    const [q, { ids, agentMap, metaMap }, imgBundle, liveAlerts] = await Promise.all([
      fetchQuotaSnapshot(st),
      fetchAgentsAndModels(st),
      fetchImageGenerationModels(st).catch(() => ({ models: [] })),
      fetchLiveAlertsAndNotes(OFFICIAL_API_BASE_URL, fsJson, st).catch(() => ({ degradedProviders: [] })),
    ]);
    if (job.requestedImageModel && !imgBundle?.models?.some((model) => model.id === job.requestedImageModel)) {
      throw new Error(`Modèle d’image FS indisponible : ${job.requestedImageModel}. Consulte fs_catalog.`);
    }
    const effectiveEffort = normalizeReasoningEffort(job.reasoningEffort || st.reasoningEffort, 'auto');
    st.reasoningEffort = effectiveEffort;
    const preUseTools = Boolean(st.useClientTools !== false && job.workspaceRoot && !job.planB && job.executionMode !== 'patch');
    const hasImages = Boolean(job.attachScreenshot || job.imagePaths?.length || job.liveComputerMode);
    const routingState = job.requestedImageModel ? { ...st, imageModelPreference: job.requestedImageModel } : st;
    const route = pickModel(job.rawTask ?? job.task, ids, routingState, job.explicitModel, {
      approvedModel: job.approveModel || null,
      metaMap,
      imageModels: imgBundle?.models || null,
      workspaceRoot: job.workspaceRoot || '',
      useClientTools: preUseTools,
      hasImages,
      executionMode: job.executionMode ?? null,
      filesCount: job.files?.length || 0,
      webSearchMode: job.webSearchMode ?? null,
      canvasMode: job.canvasMode ?? null,
      imageGenMode: job.imageGenMode ?? null,
      quotaRemainingPct: q?.remainingPct ?? null,
      cutoffPercent: st.cutoffPercent ?? 15,
      degradedProviders: liveAlerts?.degradedProviders || [],
    });
    if (route.quotaBypass) {
      job.thoughts.push(`Budget chat (${q?.remainingPct?.toFixed?.(0) ?? 0} %) : bascule hors-quota sur ${route.model}.`);
      notify();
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
    job.permissionMode = job.permissionMode ?? route.permissionMode ?? undefined;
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
    job.contextMode = contextModeOf(job, st);
    recordActivity(job, `Routage · ${route.model}`, {
      kind: 'route',
      status: 'ok',
      detail: route.plainReason || route.categoryLabel || route.reason,
    });

    if (route.needsApproval) {
      Object.assign(job, buildApprovalFields(route, st));
      job.approvalPrompt = job.rawTask ?? job.task;
      job.summary = job.approvalMessage;
      finishJob(job, 'needs_approval');
      return;
    }
    notify();

    logEvent('info', 'mcp', 'job.start', `Démarrage job ${job.id} (${route.model}, ${route.reason}).`, {
      jobId: job.id,
      model: route.model,
      profile: job.routingProfile || 'auto',
      planB: Boolean(job.planB),
      parts: job.parts?.length || 0,
    });

    job.thoughts.push('En attente d’un créneau France Student partagé.');
    notify();
    const lease = await acquireGlobalSlot(st, `mcp-${job.id}`, ac.signal);
    job.slot = lease.index + 1;
    job.status = 'running';
    job.activityPhase = 'working';
    job.startedAt = Date.now();
    notify();

    const makeStreamCallbacks = (labelPrefix = '') => {
      let lastPush = 0;
      let liveText = '';
      return {
        onChatId: (cid) => {
          if (job.chatId && cid && job.chatId !== cid) forgetDirectChat(job.chatId);
          job.chatId = cid;
        },
        onText: (d) => {
          job.activityPhase = 'response';
          job.receivedChars += d.length;
          liveText += d;
          job.summary = `${labelPrefix}${liveText.slice(-300)}`;
          if (Date.now() - lastPush > 600) { lastPush = Date.now(); notify(); }
        },
        onReasoning: (d) => {
          const phaseChanged = job.activityPhase !== 'reasoning';
          job.activityPhase = 'reasoning';
          thoughtBuf += d;
          if (thoughtBuf.includes('\n') || thoughtBuf.length > 240) { flushThought(); notify(); }
          else if (phaseChanged) notify();
        },
        onRetry: ({ from, to, reason, attempt }) => {
          if (/Session\s+r[ée]initialis[ée]e/i.test(String(reason || '')) && job.chatId) {
            forgetDirectChat(job.chatId);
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
          notify();
        },
      };
    };

    let releaseProject;
    try {
      // Plan B par morceaux : chaque petit bloc est généré indépendamment sur un chat neuf.
      if (Array.isArray(job.parts) && job.parts.length) {
        job.planB = true;
        const partsResponses = [];
        const allAttempted = new Set();
        const combinedUsage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
        let hasUsage = false;
        let lastError = null;
        let partChatId = undefined;
        let partModel = route.model;

        for (let i = 0; i < job.parts.length; i++) {
          if (ac.signal.aborted) break;
          const partText = String(job.parts[i] ?? '').trim();
          if (!partText) continue;
          const { prompt: partPrompt } = buildNaturalPrompt(partText, job, st, Boolean(partChatId));
          job.inputEstimateTokens = (job.inputEstimateTokens ?? 0) + estimateTokens(partPrompt);
          job.thoughts.push(`Plan B · bloc ${i + 1}/${job.parts.length}…`);
          notify();
          try {
            const cbs = makeStreamCallbacks(`[Bloc ${i + 1}/${job.parts.length}] `);
            const partRes = await streamGenerationWithRefusalFallback({
              state: st,
              model: partModel,
              fallbackChain: route.fallbackChain,
              mistralFallbackChain: route.mistralFallbackChain,
              maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, ids.length),
              approvedModel: job.approveModel || null,
              availableModels: ids,
              quotaBypass: Boolean(route.quotaBypass),
              quotaRemainingPct: q?.remainingPct ?? null,
              agentMap,
              instructions: PLAN_B_PART_INSTRUCTIONS,
              prompt: partPrompt,
              chatId: partChatId,
              reasoningEffort: route.reasoningEffort || job.reasoningEffort || undefined,
              syncReasoning: true,
              signal: ac.signal,
              ...cbs,
            });
            for (const m of partRes.attemptedModels || []) allAttempted.add(m);
            job.model = partRes.model ?? job.model;
            partModel = partRes.model ?? partModel;
            if (partRes.chatId) {
              partChatId = partRes.chatId;
              job.chatId = partRes.chatId;
            }
            const cleanText = String(partRes.text ?? '').trim();
            partsResponses.push({ index: i + 1, task: partText, model: partRes.model, response: cleanText });
            if (partRes.usage) {
              hasUsage = true;
              const u = normalizeProviderTokenUsage(partRes.usage);
              if (u?.inputTokens) combinedUsage.input_tokens += u.inputTokens;
              if (u?.outputTokens) combinedUsage.output_tokens += u.outputTokens;
              if (u?.totalTokens) combinedUsage.total_tokens += u.totalTokens;
            }
            logEvent('info', 'mcp', 'planB.part.done', `Bloc ${i + 1}/${job.parts.length} généré (${partRes.model}).`, { jobId: job.id, part: i + 1, model: partRes.model });
          } catch (partErr) {
            lastError = partErr;
            partsResponses.push({ index: i + 1, task: partText, model: job.model, error: partErr?.message || 'Échec du bloc' });
            logEvent('warn', 'mcp', 'planB.part.error', `Bloc ${i + 1}/${job.parts.length} échoué : ${partErr?.message}`, { jobId: job.id, part: i + 1 });
          }
        }
        flushThought();

        const succeeded = partsResponses.filter((p) => p.response);
        if (!succeeded.length) {
          const err = new Error(`Plan B en échec sur tous les blocs : ${lastError?.message || 'aucune réponse'}`);
          err.attemptedModels = [...allAttempted];
          throw err;
        }
        job.partsResponses = partsResponses;
        job.attemptedModels = [...allAttempted];
        job.response = partsResponses
          .map((p) => (p.response ? `### Partie ${p.index} — ${p.task}\n${p.response}` : `### Partie ${p.index} (échec : ${p.error})`))
          .join('\n\n')
          .slice(0, 160_000);
        job.summary = `${succeeded.length}/${partsResponses.length} bloc(s) généré(s) en Plan B.`;
        job.usage = hasUsage ? combinedUsage : null;
        job.tokenMeasurement = { localPromptEstimateTokens: job.inputEstimateTokens, providerUsage: hasUsage ? normalizeProviderTokenUsage(combinedUsage) : null };
        finishJob(job, 'done');
        return;
      }

      // Plan A (session persistante) ou Plan B isolé (chat neuf sans historique)
      const effectivePerm = PERMISSION_MODES.includes(job.permissionMode)
        ? job.permissionMode
        : (PERMISSION_MODES.includes(st.permissionMode) ? st.permissionMode : 'acceptEdits');
      job.permissionMode = effectivePerm;
      const useTools = Boolean(
        modelSupportsClientTools(route.model) &&
        st.useClientTools !== false &&
        job.workspaceRoot &&
        !job.planB &&
        job.executionMode !== 'patch' &&
        !route.enableCanvas
      );
      const clientTools = useTools ? toolsForPermissionMode(effectivePerm, job.executionMode) : [];
      const runner = clientTools.length
        ? createWorkspaceToolRunner({
          workspaceRoot: job.workspaceRoot,
          permissionMode: effectivePerm,
          jobId: job.id,
          onMutation: (list) => { recordActivity(job, 'Fichier modifié'); job.filesWritten = list; job.activityPhase = 'file_done'; notify(); },
          onCommand: (list) => { recordActivity(job, 'Fin de commande · code ' + (list.at(-1)?.exitCode ?? 'inconnu')); job.commandsRun = list; job.activityPhase = 'command_done'; notify(); },
          onChecklist: (list) => { job.checklist = list; job.activityPhase = 'plan'; notify(); },
        })
        : null;

      const key = directSessionKey(job);
      // Reuse the persistent France Student discussion whenever the same model is used for this scope (including standalone/plan/Ministral chats), while keeping distinct models in separate discussions.
      if (clientTools.length && isWriteRequested(effectivePerm, job.executionMode, st.useClientTools)) {
        releaseProject = await acquireProjectMutation(job.workspaceRoot, { wait: true, signal: ac.signal });
        try {
          job.checkpoint = await createProjectCheckpoint(job.workspaceRoot, { jobId: job.id, title: job.title });
        } catch (error) {
          job.checkpointError = error.message;
          logEvent('warn', 'mcp', 'checkpoint.skipped', error.message, { jobId: job.id });
        }
        notify();
      }
      const usePersistentChat = !job.teamId && !job.planB && job.executionMode !== 'dry-run' && st.reuseChat !== false;
      const chatId = usePersistentChat ? await prepareDirectChat(st, key, route.model) : undefined;
      if (chatId) job.chatId = chatId;

      // Boucle autonome & économe Computer Use pilotée par France Student (1 seule discussion, JPEG 1280px + viseur rouge clic)
      if (job.liveComputerMode && effectivePerm !== 'plan' && !job.planB) {
        const screenIdx = Number.isInteger(job.screenIndex) ? job.screenIndex : (Number(st.selectedScreenIndex ?? 0) || 0);
        const loopRes = await runAutonomousComputerLoop({
          state: st,
          goal: route.prompt,
          model: route.model,
          chatId,
          screenIndex: screenIdx,
          maxSteps: job.maxComputerSteps || 6,
          permissionMode: effectivePerm,
          reasoningEffort: job.reasoningEffort || 'standard',
          signal: ac.signal,
          executeComputerAction,
          streamTurn: (req) => streamGenerationWithRefusalFallback({
            state: st,
            model: req.model,
            fallbackChain: route.fallbackChain,
            mistralFallbackChain: route.mistralFallbackChain,
            maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, ids.length),
            approvedModel: job.approveModel || null,
            availableModels: ids,
            quotaBypass: Boolean(route.quotaBypass),
            quotaRemainingPct: q?.remainingPct ?? null,
            agentMap,
            instructions: req.instructions,
            prompt: req.prompt,
            fileIds: req.fileIds,
            chatId: req.chatId,
            reasoningEffort: req.reasoningEffort || route.reasoningEffort || job.reasoningEffort || undefined,
            syncReasoning: true,
            enableWebSearch: false,
            signal: req.signal,
            ...makeStreamCallbacks('[Computer Use] '),
          }),
          onThought: (t) => { job.thoughts.push(t); job.thoughts = job.thoughts.slice(-20); notify(); },
          onStep: (s) => {
            job.computerSteps = [...(job.computerSteps || []), s];
            job.toolTurns = job.computerSteps.length;
            notify();
          },
        });
        flushThought();
        job.chatId = loopRes.chatId ?? job.chatId;
        job.model = loopRes.model ?? job.model;
        if (usePersistentChat && loopRes.chatId) rememberDirectChat(key, loopRes.chatId, job.model || route.model);
        job.computerSteps = loopRes.steps;
        job.toolTurns = loopRes.stepsCount;
        job.response = String(loopRes.text || '').slice(0, 160_000);
        job.summary = job.response.slice(0, 400);
        finishJob(job, 'done');
        return;
      }

      const local = buildNaturalPrompt(route.prompt, job, st, Boolean(chatId), { useTools: clientTools.length > 0 });
      job.contextMode = local.mode;
      job.inputEstimateTokens = estimateTokens(local.prompt);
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
        notify();
      }
      const isWebResearchOnly = Boolean(route.enableWebSearch && !clientTools.length && !route.enableCanvas && (route.category === 'web_research' || job.webSearchMode === 'on'));
      const naturalLangInstr = detectPromptLanguage(route.prompt) === 'en' ? NATURAL_INSTRUCTIONS_EN : NATURAL_INSTRUCTIONS;
      const fallbackBaseInstructions = route.enableCanvas
        ? CANVAS_INSTRUCTIONS
        : (isWebResearchOnly
          ? WEB_RESEARCH_INSTRUCTIONS
          : (job.executionMode === 'plan'
            ? PLAN_INSTRUCTIONS
            : (job.executionMode === 'patch'
              ? PATCH_INSTRUCTIONS
              : (job.planB ? PLAN_B_PART_INSTRUCTIONS : naturalLangInstr))));
      const maxToolTurns = computeAdaptiveToolTurns(job);
      const baseInstructions = clientTools.length
        ? buildToolInstructions({ clientTools, workspaceRoot: job.workspaceRoot, files: job.files, maxToolTurns })
        : fallbackBaseInstructions;
      let visionFileIds = [];
      if (job.attachScreenshot || job.imagePaths?.length) {
        const vision = await prepareVisionAttachments({
          job,
          state: st,
          permissionMode: effectivePerm,
          executeComputerAction,
          onThought: (t) => { job.thoughts.push(t); job.thoughts = job.thoughts.slice(-20); notify(); },
        });
        visionFileIds = vision.fileIds;
        job.attachedFiles = vision.fileIds.length;
      }
      const visionLive = Boolean(job.liveComputerMode || visionFileIds.length);
      const complexitySuffix = buildComplexityDirective({
        complexityLevel: route.complexity?.level || 'medium',
        category: route.category || 'general',
        executionMode: job.executionMode,
        hasTools: clientTools.length > 0,
      });
      const instrSuffix = (visionLive ? VISION_LIVE_INSTRUCTIONS : '')
        + buildReasoningDirective(job.reasoningEffort, job.executionMode)
        + complexitySuffix;
      const instructions = baseInstructions + instrSuffix;
      const fallbackInstructions = fallbackBaseInstructions + instrSuffix;

      let result;
      try {
        await waitForAgent(job, ac.signal);
        result = await streamGenerationWithRefusalFallback({
          state: st,
          model: route.model,
          fallbackChain: route.fallbackChain,
          mistralFallbackChain: route.mistralFallbackChain,
          maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, ids.length),
          approvedModel: job.approveModel || null,
          availableModels: ids,
          quotaBypass: Boolean(route.quotaBypass),
          quotaRemainingPct: q?.remainingPct ?? null,
          agentMap,
          instructions,
          fallbackInstructions,
          prompt: local.prompt,
          fileIds: visionFileIds,
          chatId,
          clientTools,
          enableWebSearch: Boolean(route.enableWebSearch),
          enableCanvas: Boolean(route.enableCanvas),
          enableImageGen: route.enableImageGen ? true : undefined,
          imageGenerationModel: route.imageGenerationModel || undefined,
          reasoningEffort: route.reasoningEffort || job.reasoningEffort || undefined,
          promptCompression: route.promptCompression || null,
          syncReasoning: true,
          executeToolCall: runner ? async call => {
            await waitForAgent(job, ac.signal);
            const t0 = Date.now();
            const res = await runner.execute(call);
            recordToolResult(job, call.name, call.arguments, res, Date.now() - t0);
            notify();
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
            notify();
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
            notify();
          },
          onImageGenerated: (img) => {
            recordActivity(job, 'Image IA générée', { kind: 'image', status: 'ok', detail: img?.model || img?.status || 'prête' });
            job.activityPhase = 'image';
            job.thoughts.push(`Image IA générée (${img.status || 'ok'})`);
            job.thoughts = job.thoughts.slice(-20);
            notify();
          },
          onCanvasProgress: (chars) => {
            job.receivedChars += chars;
            job.summary = (clientTools.length && !route.enableCanvas)
              ? `Préparation d’appel outil (${job.receivedChars} car.)…`
              : `Génération Canvas en cours (${job.receivedChars} car.)…`;
          },
          onCanvasDocument: (doc) => {
            const kb = Math.max(0.1, (doc?.content?.length || 0) / 1024).toFixed(1).replace('.', ',');
            recordActivity(job, `Aperçu Canvas · ${doc.title || 'document'}`, { kind: 'canvas', status: 'ok', detail: `${doc.kind || 'html'} · ${kb} ko` });
            job.thoughts.push(`Canvas prêt : ${doc.title} (${doc.kind}, ${doc.content.length} car.)`);
            job.thoughts = job.thoughts.slice(-20);
            notify();
          },
          signal: ac.signal,
          ...makeStreamCallbacks(),
        });
      } catch (err) {
        const status = Number(err?.status ?? 0);
        const canIsolatePlanB = !clientTools.length && !err?.noPlanB && !ac.signal.aborted && status !== 401 && status !== 403 && Boolean(chatId) && !job.planB;
        if (!canIsolatePlanB) throw err;
        // Repli Plan B automatique immédiat sur chat neuf isolé (sans outils client si ceux-ci ont bloqué)
        job.planB = true;
        job.thoughts.push('Plan B automatique : nouvel essai sur session neuve isolée…');
        notify();
        logEvent('warn', 'mcp', 'planB.auto_isolated', `Plan A échoué avec chat persistant ; bascule Plan B sur chat neuf (${err?.message}).`, { jobId: job.id });
        const freshPrompt = buildNaturalPrompt(route.prompt, job, st, false, { useTools: false }).prompt;
        result = await streamGenerationWithRefusalFallback({
          state: st,
          model: route.model,
          fallbackChain: route.fallbackChain,
          mistralFallbackChain: route.mistralFallbackChain,
          maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, ids.length),
          approvedModel: job.approveModel || null,
          availableModels: ids,
          quotaBypass: Boolean(route.quotaBypass),
          quotaRemainingPct: q?.remainingPct ?? null,
          agentMap,
          instructions: route.enableCanvas ? CANVAS_INSTRUCTIONS : PLAN_B_PART_INSTRUCTIONS,
          prompt: freshPrompt,
   fileIds: visionFileIds,
          chatId: undefined,
          clientTools: [],
          enableWebSearch: Boolean(route.enableWebSearch),
          enableCanvas: Boolean(route.enableCanvas),
          enableImageGen: route.enableImageGen ? true : undefined,
          imageGenerationModel: route.imageGenerationModel || undefined,
          reasoningEffort: route.reasoningEffort || job.reasoningEffort || undefined,
          promptCompression: route.promptCompression || null,
          syncReasoning: true,
          executeToolCall: null,
          signal: ac.signal,
          ...makeStreamCallbacks('[Plan B] '),
        });
      }

      flushThought();
      job.chatId = result.chatId ?? job.chatId;
      job.model = result.model ?? job.model;
      if (usePersistentChat && !result.toolLimitReached && result.chatId) {
        rememberDirectChat(key, result.chatId, job.model || route.model);
        if (st.autoSyncFsProject && job.workspaceRoot) {
          void syncWorkspaceToFsProject(fsJson, st, { workspaceRoot: job.workspaceRoot, chatId: result.chatId }).catch(() => null);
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
      // Auto-publish Canvas HTML/SVG/Mermaid documents (native createDocument or fenced code) to Live Canvas!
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
              id: `artifact-${job.id}`,
              title: (nativeVisual?.title || job.title.replace(/^\[ATG\]\s*/, '')).slice(0, 60),
              type: artType,
              content: artContent.trim(),
            });
            if (cv?.previewUrl || cv?.url) {
              job.canvasPreview = { id: cv.id, type: artType, url: cv.previewUrl || cv.url, title: nativeVisual?.title || '' };
            }
          } catch { /* non-blocking live preview */ }
        }
      }
      job.summary = job.response.slice(0, 400);
      job.usage = result.usage;
      finishJob(job, job.toolLimitReached ? 'error' : 'done');
    } finally {
      await releaseProject?.();
      lease.release();
    }
  } catch (e) {
    flushThought();
    if (ac.signal.aborted) {
      finishJob(job, 'cancelled');
    } else {
      const status = Number(e?.status ?? 0);
      const errMsg = String(e?.message || '');
      const deterministicFailure = Boolean(e?.noPlanB || e?.blockedModel)
        || status === 401
        || status === 403
        || /aucune cl[ée] api|session france student|aucun mod[èe]le hors-quota|r[ée]gl[ée] sur « non »/i.test(errMsg);
      if (!deterministicFailure && !job.workspaceRoot && job.executionMode !== 'apply') {
        job.planBRecommended = true;
        job.planBHint = 'Pour du texte sans accès au disque, utilise planB et parts.';
      }
      job.refusals = e.refusals ?? job.refusals ?? [];
      job.attemptedModels = e.attemptedModels ?? job.attemptedModels;
      if (e?.blockedModel) {
        job.model = e.model || job.explicitModel || job.model;
        job.blockedModel = true;
        job.planBRecommended = false;
 delete job.planBHint;
      }
      job.error = e.message;
      finishJob(job, 'error');
    }
  }
}

function pump() {
  const st = loadState();
  const hasTeamQueued = queue.some((j) => Boolean(j.teamId));
  const baseLimit = st.mode === 'eco' ? 1 : (st.maxParallel ?? 3);
  const limit = hasTeamQueued ? Math.max(2, Math.min(4, st.maxParallel ?? 3)) : baseLimit;
  while (running.size < limit && queue.length) {
    const job = queue.shift();
    void runJob(job);
  }
}

function waitFor(id, ms) {
  const find = () => jobs.get(id) ?? loadState().history?.find((h) => h.id === id);
  const cur = find();
  if (!cur || FINAL.has(cur.status) || ms <= 0) return Promise.resolve(cur);
  return new Promise((resolve) => {
    const done = () => {
      const j = find();
      if (j && FINAL.has(j.status)) {
        clearTimeout(t);
        listeners.delete(done);
        resolve(j);
      }
    };
    listeners.add(done);
    const t = setTimeout(() => { listeners.delete(done); resolve(find()); }, ms);
  });
}

const asCompactText = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o) }] });
const MCP_SERVER_INSTRUCTIONS = [
  'France Student [ATG] v4 — Serveur MCP de délégation autonome pour Antigravity.',
  'En mode Auto (fs_priority / fs_only), appelle fs_delegate dès le 1er tour AVANT de lire ou modifier les fichiers en natif : passe task, workspaceRoot (chemin absolu) et executionMode="apply" (ou "plan" en lecture seule).',
  'fs_delegate attend jusqu’à 110 s par défaut et renvoie un bilan compact (filesWritten, commandsRun, savedAgTokensEst). Si le job continue, attends avec fs_job_status(waitSeconds=110).',
  'Utilise fs_team pour les audits multi-angles en parallèle, fs_mcp_hub pour les connecteurs productivité, fs_undo pour annuler une écriture, fs_memory pour la mémoire projet et fs_status pour quota/état.',
].join('\n');
const server = new McpServer(
  { name: 'fs-atg', version: CONNECTOR_VERSION },
  { instructions: MCP_SERVER_INSTRUCTIONS },
);

const delegationFields = {
  task: z.string().min(3).describe('Consigne claire (ex. /plan /patch /eco /max).'),
  workspaceRoot: z.string().optional().describe('Chemin absolu du projet.'),
  files: z.array(z.string()).optional().describe('Chemins relatifs ciblés.'),
  executionMode: z.enum(['generate', 'apply', 'plan', 'patch', 'dry-run']).optional().describe('apply pour éditer, plan/patch en lecture seule.'),
  parentJobId: z.string().optional().describe('Reprendre un job précédent.'),
  model: z.string().optional(),
  approveModel: z.string().optional().describe('Modèle approuvé après needs_approval.'),
  waitSeconds: z.number().min(0).max(120).optional().describe('Attente max en secondes (défaut 110).'),
};
const advancedFields = {
  priority: z.number().int().min(0).max(9).optional(),
  contextMode: z.enum(['minimal', 'targeted', 'smart']).optional(),
  permissionMode: z.enum(['plan', 'acceptEdits', 'full']).optional(),
  reasoningEffort: z.enum(['auto', 'standard', 'deep', 'max']).optional(),
  routingProfile: z.enum(['auto', 'eco', 'fast', 'quality', 'security', 'refactor']).optional(),
  webSearch: z.enum(['auto', 'on', 'off']).optional(),
  canvas: z.enum(['auto', 'on', 'off']).optional(),
  imageGen: z.enum(['auto', 'on', 'off']).optional(),
  imageModel: z.string().trim().min(1).max(100).optional(),
  planB: z.boolean().optional(),
  parts: z.array(z.string().min(3)).max(6).optional(),
  verbose: z.boolean().optional(),
  imagePaths: z.array(z.string()).max(6).optional(),
};
const flatDelegation = z.object({ ...delegationFields, ...advancedFields });

server.registerTool('fs_delegate', {
  title: 'Déléguer à France Student (Auto 1-tour)',
  description: 'Outil principal en mode Auto : délègue code, debug, refactor, tests, scripts, plan ou patch à France Student dès le 1er tour sans pré-lecture native. Passe task + workspaceRoot absolu ; executionMode="apply" écrit et vérifie directement sur disque (attente par défaut 110s).',
  inputSchema: {
    ...delegationFields,
    options: z.preprocess((val) => {
      if (val === null || val === undefined || val === '') return undefined;
      if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return undefined; }
      }
      return val;
    }, z.strictObject(advancedFields).optional()).describe('Réglages avancés optionnels (JSON).'),
  },
}, ({ options, ...args }) => delegateTask(flatDelegation.parse({ ...(options || {}), ...args })));

async function delegateTask(a, { teamId, jobId } = {}) {
  if (a.imageModel && a.imageGen === 'off') throw new Error('Choisis un modèle d’image ou désactive la génération, selon la demande.');
  const delegation = normalizedDelegation(a.task, a.executionMode, a.routingProfile, a.permissionMode, a.reasoningEffort);
  if (!delegation.task && !a.parts?.length) throw new Error('Consigne vide après les commandes locales.');
  const stNow = loadState();
  const effPerm = delegation.permissionMode || (PERMISSION_MODES.includes(stNow.permissionMode) ? stNow.permissionMode : 'acceptEdits');
  const textOnly = Boolean(a.planB || a.parts?.length);
  if (textOnly && (a.executionMode === 'apply' || /^\/apply\b/i.test(delegation.rawTask))) throw new Error('Pour modifier les fichiers, retire planB et parts.');
  if (textOnly && delegation.executionMode === 'apply') delegation.executionMode = 'generate';
  const writeRequested = !textOnly && isWriteRequested(effPerm, delegation.executionMode, stNow.useClientTools);
  let explicitWs = String(a.workspaceRoot ?? '').trim();
  const hasExplicitFiles = Array.isArray(a.files) && a.files.length > 0;
  if (!explicitWs && hasExplicitFiles && isAbsolute(String(a.files[0] || ''))) {
    try {
      const p0 = resolve(String(a.files[0]));
      if (existsSync(p0)) explicitWs = statSync(p0).isDirectory() ? p0 : dirname(p0);
    } catch { /* fallback to normal workspace resolution */ }
  }
  if (!explicitWs && process.env.ANTIGRAVITY_WORKSPACE && existsSync(process.env.ANTIGRAVITY_WORKSPACE)) {
    explicitWs = process.env.ANTIGRAVITY_WORKSPACE;
  }
  const isOutOfProjectTask = !explicitWs && !hasExplicitFiles && (
    textOnly
    || a.webSearch === 'on'
    || (
      !writeRequested
      && /^(?:bonjour|salut|hello|hi|quelle?\s+est|c['’]est\s+quoi|qu['’]est[- ]ce\s+que|explique|tradui|r[ée]sume|cherche\s+sur\s+(?:le\s+)?web|recherche\s+web|fais\s+une\s+recherche\s+web)/i.test(delegation.task)
    )
  );
  const target = isOutOfProjectTask
    ? { root: '', explicit: false }
    : resolveMcpWorkspace(explicitWs || a.workspaceRoot, stNow, { requireForWrite: writeRequested });
  if (target.explicit) {
    // Stockage explicite : le chemin devient le workspace confirmé (partagé avec le panneau via /api/state).
    if (stNow.lastWorkspaceRoot !== target.root || stNow.workspaceRootConfirmed !== true) {
      stNow.lastWorkspaceRoot = target.root;
      stNow.workspaceRootConfirmed = true;
      stNow.workspaceRootSource = 'mcp';
      stNow.workspaceRootConfirmedAt = Date.now();
      saveState(stNow);
    }
  }
  const waitSec = typeof a.waitSeconds === 'number' ? Math.max(0, Math.min(120, a.waitSeconds)) : 110;
  const firstLine = (delegation.task || a.parts?.[0] || '').split('\n')[0];
  const job = {
    client: process.env.FS_ATG_IDE || "antigravity",
    id: jobId || randomUUID().slice(0, 8),
    teamId,
    title: `${ATG} ${firstLine.slice(0, 70)}${firstLine.length > 70 ? '…' : ''}`,
    task: delegation.task || a.parts?.join(' ; '),
    rawTask: delegation.rawTask,
    workspaceRoot: target.root || undefined,
    files: a.files ?? [],
    explicitModel: a.model,
    approveModel: a.approveModel || undefined,
    parentId: a.parentJobId,
    priority: a.priority ?? 5,
    contextMode: a.contextMode,
    executionMode: delegation.executionMode,
    permissionMode: delegation.permissionMode,
    reasoningEffort: delegation.reasoningEffort,
    routingProfile: delegation.routingProfile,
    webSearchMode: a.webSearch ?? undefined,
    canvasMode: a.canvas ?? undefined,
    imageGenMode: a.imageModel ? 'on' : a.imageGen ?? undefined,
    requestedImageModel: a.imageModel,
    planB: Boolean(a.planB || a.parts?.length),
    parts: Array.isArray(a.parts) && a.parts.length ? a.parts.slice(0, 6) : undefined,
    attachScreenshot: Boolean(a.attachScreenshot),
    screenIndex: Number.isInteger(a.screenIndex) ? a.screenIndex : undefined,
    imagePaths: Array.isArray(a.imagePaths) ? a.imagePaths.filter(Boolean).slice(0, 6) : [],
    liveComputerMode: typeof a.liveComputerMode === 'boolean' ? a.liveComputerMode : Boolean(loadState().liveComputerMode && a.attachScreenshot),
    maxComputerSteps: Number.isInteger(a.maxComputerSteps) ? a.maxComputerSteps : undefined,
    waitedInline: waitSec > 0,
    agRequestChars: JSON.stringify(a).length,
    status: 'queued',
    createdAt: Date.now(),
    receivedChars: 0,
    thoughts: [],
    response: '',
    summary: '',
    written: [],
  };
  jobs.set(job.id, job);
  queue.push(job);
  queue.sort((x, y) => y.priority - x.priority || x.createdAt - y.createdAt);
  logEvent('info', 'mcp', 'job.queued', `Job ${job.id} mis en file (${job.planB ? 'Plan B' : 'Plan A'}).`, { jobId: job.id });
  notify();
  pump();
  if (waitSec > 0) {
    const doneJob = await waitFor(job.id, waitSec * 1000);
    if (doneJob && FINAL.has(doneJob.status)) {
      const compact = mcpCompactView(doneJob, Boolean(a.verbose));
      doneJob.agResponseChars = JSON.stringify(compact).length;
      return asCompactText(compact);
    }
    return asCompactText({
      jobId: job.id,
      status: doneJob?.status ?? job.status,
      next: `Job encore en cours après ${waitSec}s : appelle fs_job_status(waitSeconds=120).`,
    });
  }
  return asCompactText({ jobId: job.id, status: job.status, next: 'Appelle fs_job_status avec waitSeconds=120.' });
}

function deferredView(records) {
  const st = loadState();
  return publicDeferredItems(
    records.filter((item) => item.credentialVersion === st.credentialVersion),
    [...jobs.values(), ...(st.history || [])],
  );
}

let checkingDeferred = false;
async function dispatchDeferred() {
  if (checkingDeferred) return;
  checkingDeferred = true;
  try {
    const st = loadState();
    const due = (await deferred.list()).filter((item) => item.status === 'pending'
      && item.credentialVersion === st.credentialVersion && item.runAt <= Date.now());
    if (!due.length) return;
    const quota = await fetchQuotaSnapshot(st).catch(() => null);
    if (!Number.isFinite(quota?.remainingPct)) return;
    for (const item of due.slice().reverse()) {
      if (quota.remainingPct <= (st.cutoffPercent ?? 15) || quota.remainingPct < (item.minBudget ?? 0)) continue;
      if (!await deferred.claim(item.id)) continue;
      try {
        const current = loadState();
        if (current.credentialVersion !== item.credentialVersion) throw new Error('Le compte France Student a changé.');
        if (item.permissionMode === 'acceptEdits' && (current.permissionMode === 'plan' || current.useClientTools === false)) {
          throw new Error('L’édition n’est plus autorisée.');
        }
        const result = await delegateTask({
          task: item.task, permissionMode: item.permissionMode, workspaceRoot: item.workspaceRoot,
          executionMode: item.permissionMode === 'plan' ? 'plan' : 'apply', waitSeconds: 0,
        }, { jobId: item.id.slice(0, 16) });
        const { jobId } = JSON.parse(result.content[0].text);
        await deferred.finish(item, 'submitted', { jobId });
      } catch (error) {
        await deferred.finish(item, 'failed', { error: redactSecrets(String(error.message)).slice(0, 240) });
      }
      break;
    }
  } catch (error) {
    logEvent('warn', 'mcp', 'schedule.tick_failed', error.message);
  } finally { checkingDeferred = false; }
}

server.registerTool('fs_team', {
  title: 'Équipe multi-agent France Student (auto-spécialisation + synthèse)',
  description: 'Lance 2 à 6 spécialistes en parallèle (lecture seule) avec affectation automatique de modèles complémentaires selon chaque rôle, suivi des vraies actions et synthèse consolidée optionnelle.',
  inputSchema: {
    action: z.enum(['create', 'list', 'status', 'synthesize', 'cancel']),
    id: z.string().optional(),
    title: z.string().trim().min(1).max(120).optional(),
    workspaceRoot: z.string().optional(),
    waitSeconds: z.number().min(0).max(120).optional().describe('Attente groupée (0 par défaut; jusqu’à 120s pour recevoir la synthèse en 1 seul appel).'),
    members: z.array(z.object({
      role: z.string().trim().min(1).max(44),
      task: z.string().trim().min(3).max(12_000),
      model: z.string().max(120).optional(),
    })).min(2).max(6).optional(),
  },
}, async (args) => {
  const st = loadState();
  const buildLiveJobsMap = () => {
    const map = new Map();
    for (const h of st.history || []) map.set(h.id || h.jobId, h);
    for (const [k, v] of jobs.entries()) map.set(k, v);
    return map;
  };
  if (args.action !== 'create') {
    const teams = deferredView(await deferred.list()).filter((item) => item.status === 'team');
    if (args.action === 'list') return asCompactText(teams);
    const team = teams.find((item) => item.id === args.id);
    if (!team) throw new Error('Équipe introuvable.');
    if (args.action === 'cancel') {
      for (const member of team.members) cancelLocalJob(member.jobId, false);
      pump();
      return asCompactText({ cancelled: true, id: team.id });
    }
    if (args.action === 'synthesize') {
      const waitMs = Math.max(0, Math.min(120, Number(args.waitSeconds) || 0)) * 1000;
      if (waitMs > 0) {
        await Promise.allSettled((team.members || []).map((m) => waitFor(m.jobId, waitMs)));
      }
      return asCompactText(buildTeamSynthesis(team, buildLiveJobsMap()));
    }
    return asCompactText(team);
  }
  if (!args.members?.length) throw new Error('Décris au moins deux rôles et leurs tâches.');
  if (!(await apiCredentialStatus(st)).configured) throw new Error('Connecte France Student avant de lancer une équipe.');
  const target = resolveMcpWorkspace(args.workspaceRoot, st, { requireForWrite: false });
  const [{ ids, metaMap }, qSnap] = await Promise.all([
    fetchModels().catch(() => ({ ids: [], metaMap: new Map() })),
    fetchQuotaSnapshot(st).catch(() => null),
  ]);
  const assigned = assignTeamModels(args.members, ids, st, {
    metaMap,
    quotaRemainingPct: qSnap?.remainingPct ?? null,
    cutoffPercent: st.cutoffPercent ?? 15,
  });
  const members = assigned.map((member) => ({
    jobId: randomUUID().slice(0, 8),
    role: member.role,
    model: member.assignedModel || undefined,
    status: 'queued',
  }));
  const team = await deferred.createTeam({
    title: args.title || 'Équipe France Student', credentialVersion: st.credentialVersion, members,
  });
  await Promise.allSettled(assigned.map(async (member, index) => {
    try {
      await delegateTask({
        task: `Rôle : ${member.role}. Demande : ${member.task}`,
        workspaceRoot: target.root || undefined, executionMode: 'plan', permissionMode: 'plan',
        model: member.assignedModel || member.model, contextMode: 'minimal', waitSeconds: 0,
        attachScreenshot: false, liveComputerMode: false,
      }, { teamId: team.id, jobId: members[index].jobId });
    } catch (error) {
      await deferred.recordMember(team.id, { jobId: members[index].jobId, status: 'error', error: redactSecrets(String(error.message)).slice(0, 240) });
    }
  }));
  const waitMs = Math.max(0, Math.min(120, Number(args.waitSeconds) || 0)) * 1000;
  if (waitMs > 0) {
    await Promise.allSettled(members.map((m) => waitFor(m.jobId, waitMs)));
    const refreshed = deferredView(await deferred.list()).find((item) => item.id === team.id) || team;
    return asCompactText(buildTeamSynthesis(refreshed, buildLiveJobsMap()));
  }
  return asCompactText(deferredView(await deferred.list()).find((item) => item.id === team.id));
});

server.registerTool('fs_job_status', {
  title: 'Suivi ou annulation de job',
  description: 'Attend la fin d’un job (waitSeconds max 120s) et renvoie le résultat compact, ou annule le job avec cancel=true.',
  inputSchema: {
    jobId: z.string(),
    waitSeconds: z.number().min(0).max(120).optional(),
    cancel: z.boolean().optional(),
    verbose: z.boolean().optional(),
  },
}, async ({ jobId, waitSeconds, cancel, verbose }) => {
  if (cancel) {
    cancelLocalJob(jobId);
    return asCompactText({ ok: true, cancelled: true, jobId });
  }
  const job = await waitFor(jobId, Math.max(0, Math.min(120, waitSeconds ?? 110)) * 1000);
  if (!job) return asCompactText({ error: 'jobId inconnu' });
  const compact = mcpCompactView(job, Boolean(verbose));
  job.agResponseChars = JSON.stringify(compact).length;
  return asCompactText(compact);
});

server.registerTool('fs_status', {
  title: 'État, Quota, Diagnostic & Économies [ATG]',
  description: 'Inspecte sans surcharge le connecteur, le quota France Student, les économies de tokens Antigravity, le diagnostic, les logs, le catalogue ou la session.',
  inputSchema: {
    action: z.enum(['status', 'quota', 'diagnostics', 'savings', 'logs', 'catalog', 'session_status', 'session_compact', 'session_new']).default('status'),
    resource: z.enum(['all', 'models', 'images', 'streams', 'capacity', 'skills', 'projects', 'mcpServers', 'files']).optional(),
    workspaceRoot: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    level: z.enum(['all', 'warn', 'error']).optional(),
    jobId: z.string().optional(),
  },
}, async ({ action, resource, workspaceRoot, limit, level, jobId }) => {
  const st = loadState();
  if (action === 'quota') {
    const credential = await apiCredentialStatus(st);
    if (!credential.configured) {
      return asCompactText({ remainingPct: null, cutoff: st.cutoffPercent, resetAt: null, credential, error: 'Aucun identifiant France Student configuré.' });
    }
    try {
      const q = await fetchQuotaSnapshot(st);
      return asCompactText({ remainingPct: q.remainingPct, cutoff: st.cutoffPercent, resetAt: q.resetAt, credential, savings: st.antigravitySavings || null });
    } catch (error) {
      logEvent('error', 'mcp', 'quota.error', error?.message || 'Erreur quota');
      return asCompactText({ remainingPct: null, cutoff: st.cutoffPercent, resetAt: null, credential, error: String(error?.message ?? error).slice(0, 220) });
    }
  }
  if (action === 'diagnostics') return asCompactText(await diagnosticsSnapshot());
  if (action === 'savings') {
    return asCompactText({
      footprint: measureAntigravityFootprint(),
      compatibility: detectAntigravityPlugins(),
      antigravitySavings: st.antigravitySavings || { jobsOffloaded: 0, turnsSavedEst: 0, totalTokensSavedEst: 0 },
      antigravityQuota: ANTIGRAVITY_QUOTA_VISIBILITY,
    });
  }
  if (action === 'logs') {
    const entries = readLogs({ limit: limit ?? 30, level: level ?? 'all', jobId: jobId ?? '' });
    return asCompactText({ logPath: LOG_PATH, count: entries.length, recentErrors24h: countRecentErrors(), entries });
  }
  if (action === 'session_status' || action === 'session_compact' || action === 'session_new') {
    const sub = action.replace('session_', '');
    return asCompactText(await sessionAction(sub, workspaceRoot));
  }
  if (action === 'catalog') {
    const resName = resource || 'models';
    if (resName === 'images') {
      const { models, activeModel, source } = await fetchImageGenerationModels(st);
      return asCompactText({ models: models.map(({ id, name, tier }) => ({ id, name, tier })), activeModel, source });
    }
    if (resName === 'models') {
      const [models, agents, imageModels] = await Promise.all([
        fetchModelCatalog(st),
        fetchAgentsAndModels(st).catch(() => null),
        fetchImageGenerationModels(st).catch(() => null),
      ]);
      const enriched = agents?.ids?.length ? enrichModelsCatalog(agents.ids, agents.metaMap, st, models?.models) : [];
      const routingMatrix = getRoutingSummaryMatrix(agents?.ids || null, st, { metaMap: agents?.metaMap, imageModels: imageModels?.models });
      return asCompactText(compactCatalog({ ...models, enriched, imageModels, routingMatrix }));
    }
    if (resName === 'streams' || resName === 'capacity') return asCompactText(compactCatalog(await fetchChatStreamMetrics(st)));
    return asCompactText(compactCatalog(await fetchRemoteCatalog(st, resName)));
  }
  const desktopApp = await detectOfficialDesktopApp(st).catch(() => null);
  return asCompactText({
    mcp: { ...connectorSnapshot(st), activeJobs: jobs.size, queuedJobs: queue.length },
    footprint: measureAntigravityFootprint(),
    compatibility: detectAntigravityPlugins(),
    desktopApp,
    accounts: listAccounts(st),
    activeAccountId: st.activeAccountId || 'default',
    antigravitySavings: st.antigravitySavings || null,
    recentErrors24h: countRecentErrors(),
    antigravityQuota: ANTIGRAVITY_QUOTA_VISIBILITY,
  });
});

function cancelLocalJob(jobId, pumpAfter = true) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (job.status === 'queued') {
    const idx = queue.indexOf(job);
    if (idx >= 0) queue.splice(idx, 1);
    finishJob(job, 'cancelled', { pumpAfter });
  } else {
    if (job.chatId) void cancelRemoteChatStream(fsJson, loadState(), job.chatId);
    running.get(jobId)?.abort();
  }
}

server.registerTool('fs_undo', {
  title: 'Annuler une écriture (/undo)',
  description: 'Liste les sauvegardes ou restaure atomiquement la dernière modification écrite par France Student.',
  inputSchema: {
    workspaceRoot: z.string().optional(),
    action: z.enum(['undo', 'list']).default('undo'),
    undoId: z.string().optional(),
  },
}, async ({ workspaceRoot, action, undoId }) => {
  const ws = workspaceRoot || loadState().lastWorkspaceRoot;
  if (!ws) return asCompactText({ ok: false, error: 'workspaceRoot requis pour /undo.' });
  if (action === 'list') {
    const entries = listUndoEntries(ws, 15);
    return asCompactText({ ok: true, workspaceRoot: ws, count: entries.length, entries });
  }
  const res = await undoLastChange(ws, undoId || null);
  if (res.ok) logEvent('info', 'mcp', 'undo.applied', `Restauré ${res.undone.rel} (${res.undone.action}).`, res.undone);
  return asCompactText(res);
});

server.registerTool('fs_memory', {
  title: 'Mémoire projet [ATG]',
  description: 'Gère les notes, faits appris et pré-prompt persistants d’un projet.',
  inputSchema: {
    workspaceRoot: z.string().optional(),
    action: z.enum(['get', 'remember', 'forget', 'clear', 'preprompt', 'learn']).default('get'),
    text: z.string().optional(),
    id: z.string().optional(),
  },
}, async ({ workspaceRoot, action, text, id }) => {
  const ws = workspaceRoot || loadState().lastWorkspaceRoot || '';
  switch (action) {
    case 'remember': return asCompactText({ ok: true, ...addProjectNote(ws, text || '') });
    case 'learn': return asCompactText({ ok: true, fact: learnFact(ws, text || '') });
    case 'forget': {
      const target = id || text || '';
      const r = removeProjectNote(ws, target);
      if (r.removed) return asCompactText({ ok: true, kind: 'note', ...r });
      return asCompactText({ ok: true, kind: 'fact', ...forgetFact(ws, target) });
    }
    case 'clear': return asCompactText({ ok: true, ...clearProjectMemory(ws) });
    case 'preprompt': return asCompactText({ ok: true, ...setPreprompt(ws, text ?? '') });
    default: return asCompactText({ ok: true, workspaceRoot: ws || null, ...getProjectMemory(ws) });
  }
});

server.registerTool('fs_mcp_hub', {
  title: 'Hub MCP Productivité [ATG]',
  description: 'Liste, active, teste et exécute les connecteurs MCP productivité (Git, Fetch, Documents, SQLite, Context7, GitHub, Playwright, Notion, Obsidian…) sans alourdir Antigravity.',
  inputSchema: {
    action: z.enum(MCP_HUB_ACTIONS).default('list'),
    connectorId: z.string().optional(),
    toolName: z.string().optional(),
    toolArgs: z.record(z.string(), z.any()).optional(),
    uri: z.string().optional(),
    category: z.string().optional(),
    query: z.string().optional(),
    onlyEnabled: z.boolean().optional(),
    name: z.string().optional(),
    url: z.string().optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    transport: z.enum(['stdio', 'http', 'sse']).optional(),
    apiKeys: z.record(z.string(), z.string()).optional(),
    explicitUserRequest: z.boolean().optional(),
    workspaceRoot: z.string().optional(),
  },
}, async (params) => {
  const st = loadState();
  const ws = params.workspaceRoot || st.lastWorkspaceRoot || '';
  const res = await executeMcpHubAction(
    { ...params, workspaceRoot: ws },
    { permissionMode: st.permissionMode || 'acceptEdits' },
  );
  return asCompactText(res);
});

const transport = new StdioServerTransport();
await server.connect(transport);

setInterval(() => { void dispatchDeferred(); }, 20_000).unref();
