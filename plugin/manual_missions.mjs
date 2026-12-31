// Local manual mission tracker shared by the sidecar UI and MCP server.
// Strictly zero network calls, zero secrets, zero model automation, zero disk writes to target project.
// Explicit human workflow state machine (never emits a fake "agent running" state):
//   ready -> brief_copied -> awaiting_human -> imported_unvalidated -> in_review -> accepted | cancelled
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_ROLE_IDS } from './persistent_conversations.mjs';

const MAX_MISSIONS_STORAGE = 200;
const MAX_STORAGE_BYTES = 2 * 1024 * 1024;
export const MAX_RESPONSE_CHARS = 80_000;
export const MAX_RESPONSE_BYTES = 100_000;
const MAX_IMPORT_HISTORY = 5;
const STALE_LOCK_GRACE_MS = 1000;
const HTML_SCRIPT_RE = /<\s*(?:script|iframe|object|embed|svg|link|style)\b|javascript\s*:|on[a-z]+\s*=/i;

export const MANUAL_STEP_STATES = Object.freeze([
  'ready',
  'brief_copied',
  'awaiting_human',
  'imported_unvalidated',
  'in_review',
  'accepted',
  'cancelled',
]);

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e?.code === 'ESRCH') return false;
    return true; // EPERM or uncertain -> fail closed (treat as alive)
  }
}

const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sha256Text = (s) => createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function codedError(message, code, status = 400) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  return err;
}

function canonicalProjectScope(projectScope, workspaceRoot) {
  const raw = String(projectScope || workspaceRoot || '').trim();
  if (!raw) return '';
  return raw.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function manualMissionsRegistryPath(defaultDir) {
  const dir = process.env.FS_ATG_STATE_DIR ? path.resolve(process.env.FS_ATG_STATE_DIR) : defaultDir;
  return path.join(dir, '.fsatg_manual_missions.json');
}

function emptyStore() {
  return { version: 2, missions: [] };
}

function migrateLegacyMission(m) {
  if (!m || typeof m !== 'object') return m;
  const legacyCancelled = m.status === 'cancelled';
  const steps = (m.steps || []).map((s) => {
    let status = s.status;
    if (status === 'pending') status = legacyCancelled ? 'cancelled' : 'ready';
    else if (status === 'imported_manual') status = legacyCancelled ? 'cancelled' : 'imported_unvalidated';
    else if (!MANUAL_STEP_STATES.includes(status)) status = legacyCancelled ? 'cancelled' : 'ready';
    return {
      ...s,
      status,
      attempt: Number(s.attempt) || 0,
      attemptId: s.attemptId || null,
      briefDigest: s.briefDigest || null,
      responseDigest: s.responseDigest || (s.responseText ? sha256Text(s.responseText) : null),
      untrusted: true,
      executed: false,
      appliedToDisk: false,
      qaValidated: false,
      provenance: 'user_manual_import',
      proofSource: 'local_unverified_import',
      containsHtmlOrScript: s.responseText ? HTML_SCRIPT_RE.test(s.responseText) : false,
      reviewedAt: s.reviewedAt || null,
      reviewNote: s.reviewNote || null,
      importHistory: Array.isArray(s.importHistory) ? s.importHistory : [],
    };
  });
  const acceptedCount = steps.filter((s) => s.status === 'accepted').length;
  const status = m.status === 'archived'
    ? 'archived'
    : (legacyCancelled
      ? 'cancelled'
      : (steps.length > 0 && acceptedCount === steps.length ? 'completed_manual' : 'active_manual'));
  return {
    ...m,
    status,
    steps,
    stats: m.stats || {
      importsCount: steps.filter((s) => Boolean(s.responseText)).length,
      acceptedCount,
      duplicatesSkipped: 0,
      charsImported: steps.reduce((acc, s) => acc + (s.responseText ? s.responseText.length : 0), 0),
    },
  };
}

async function loadStore(registryFile) {
  let raw;
  try {
    raw = await fs.readFile(registryFile, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return emptyStore();
    throw e;
  }
  const parsed = JSON.parse(raw);
  if (!parsed || ![1, 2].includes(parsed.version) || !Array.isArray(parsed.missions)) {
    throw codedError('Registre de missions manuelles invalide ; aucune réinitialisation automatique.', 'REGISTRY_CORRUPT', 500);
  }
  return {
    version: 2,
    missions: parsed.missions.map(migrateLegacyMission),
  };
}

async function saveStore(registryFile, data) {
  await fs.mkdir(path.dirname(registryFile), { recursive: true });
  const tmp = `${registryFile}.${randomUUID()}.tmp`;
  const handle = await fs.open(tmp, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify({ version: 2, missions: data.missions }, null, 2));
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.rename(tmp, registryFile);
  } catch (e) {
    await fs.unlink(tmp).catch(() => {});
    throw e;
  }
}

async function withLock(registryFile, fn, { maxRetries = 6, retryDelayMs = 25 } = {}) {
  const lock = `${registryFile}.lock`;
  await fs.mkdir(path.dirname(registryFile), { recursive: true });
  let handle = null;
  let lastOwnerPid = null;
  for (let i = 0; i <= maxRetries; i++) {
    try {
      handle = await fs.open(lock, 'wx', 0o600);
      break;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      // Only remove a stale lock when its owning PID is positively dead (ESRCH) past grace window.
      let raw = '';
      try { raw = await fs.readFile(lock, 'utf8'); } catch {}
      let info = null;
      try { info = raw ? JSON.parse(raw) : null; } catch {}
      const ownerPid = Number(info?.pid);
      const lockAt = Number(info?.at) || 0;
      if (isPidAlive(ownerPid) === false && lockAt > 0 && (Date.now() - lockAt) >= STALE_LOCK_GRACE_MS) {
        const recheck = await fs.readFile(lock, 'utf8').catch(() => null);
        if (recheck === raw) {
          await fs.unlink(lock).catch(() => {});
          continue;
        }
      }
      if (Number.isSafeInteger(ownerPid) && ownerPid > 0) lastOwnerPid = ownerPid;
      if (i === maxRetries) {
        const msg = lastOwnerPid
          ? `Registre des missions manuelles verrouillé par un processus actif (PID ${lastOwnerPid}). Réessaie quand il aura terminé.`
          : 'Registre des missions manuelles occupé, réessaie dans un instant.';
        throw codedError(msg, 'REGISTRY_BUSY', 409);
      }
      await sleep(retryDelayMs * (i + 1));
    }
  }
  try {
    await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
    await handle.sync().catch(() => {});
    return await fn();
  } finally {
    await handle.close().catch(() => {});
    await fs.unlink(lock).catch(() => {});
  }
}

function safeRoles(roleIds) {
  const list = Array.isArray(roleIds) && roleIds.length ? roleIds : DEFAULT_ROLE_IDS;
  const seen = new Set();
  const out = [];
  for (const r of list) {
    const id = String(r || '').trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 8) break;
  }
  return out.length ? out : [...DEFAULT_ROLE_IDS];
}

function upstreamAcceptedDigestList(steps, beforeIdx) {
  return steps.slice(0, beforeIdx)
    .filter((s) => s.status === 'accepted' && s.responseDigest)
    .map((s) => ({ stepId: s.id, agentId: s.agentId, digest: s.responseDigest }));
}

function publicMission(m) {
  const importedCount = m.steps.filter((s) => Boolean(s.responseText)).length;
  const acceptedCount = m.steps.filter((s) => s.status === 'accepted').length;
  const unvalidatedCount = m.steps.filter((s) => s.status === 'imported_unvalidated' || s.status === 'in_review').length;
  return {
    id: m.id,
    mode: 'manual-import',
    automaticDelegation: false,
    title: m.title,
    task: m.task,
    workspaceRoot: m.workspaceRoot || '',
    projectLabel: m.workspaceRoot ? path.basename(m.workspaceRoot) || m.workspaceRoot : 'Sans projet ciblé',
    status: m.status,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    cancelledAt: m.cancelledAt || null,
    archivedAt: m.archivedAt || null,
    importedCount,
    acceptedCount,
    unvalidatedCount,
    totalSteps: m.steps.length,
    observed: {
      importsCount: Number(m.stats?.importsCount ?? importedCount),
      acceptedCount,
      unvalidatedCount,
      duplicatesSkipped: Number(m.stats?.duplicatesSkipped ?? 0),
      charsImported: Number(m.stats?.charsImported ?? 0),
    },
    quotaMeta: {
      officialQuotaKnown: false,
      estimatedTokensSaved: null,
      note: 'Quota officiel inconnu — suivi local uniquement (zéro création automatique).',
    },
    steps: m.steps.map((s) => ({
      id: s.id,
      agentId: s.agentId,
      agentName: s.agentName || s.agentId,
      status: s.status,
      attempt: Number(s.attempt) || 0,
      attemptId: s.attemptId || null,
      briefDigest: s.briefDigest || null,
      modelReported: s.modelReported || null,
      importedAt: s.importedAt || null,
      reviewedAt: s.reviewedAt || null,
      reviewNote: s.reviewNote || null,
      responseDigest: s.responseDigest || null,
      responseChars: s.responseText ? s.responseText.length : 0,
      responsePreview: s.responseText ? s.responseText.slice(0, 200) : '',
      hasResponse: Boolean(s.responseText),
      untrusted: true,
      executed: false,
      appliedToDisk: false,
      qaValidated: false,
      proofSource: 'local_unverified_import',
      containsHtmlOrScript: Boolean(s.containsHtmlOrScript),
    })),
  };
}

export function summarizeManualMissionCompact(m) {
  return {
    id: m.id,
    mode: 'manual-import',
    automaticDelegation: false,
    status: m.status,
    title: m.title,
    projectLabel: m.projectLabel,
    importedCount: m.importedCount,
    acceptedCount: m.acceptedCount,
    unvalidatedCount: m.unvalidatedCount,
    totalSteps: m.totalSteps,
    observed: m.observed,
    quotaMeta: m.quotaMeta,
    steps: m.steps.map((s) => ({
      id: s.id,
      agentId: s.agentId,
      status: s.status,
      attemptId: s.attemptId,
      briefDigest: s.briefDigest ? s.briefDigest.slice(0, 16) : null,
      responseDigest: s.responseDigest ? s.responseDigest.slice(0, 16) : null,
      responseChars: s.responseChars,
      containsHtmlOrScript: s.containsHtmlOrScript,
      proofSource: s.proofSource,
    })),
  };
}

export async function listManualMissions({
  registryFile,
  accountScope = 'account:default',
  projectScope = '',
  workspaceRoot = '',
  includeArchived = false,
  offset = 0,
  limit = 0,
} = {}) {
  const store = await loadStore(registryFile);
  const accHash = hash(accountScope);
  const canonProj = canonicalProjectScope(projectScope, workspaceRoot);
  const projHash = canonProj ? hash(canonProj) : null;
  const filtered = store.missions
    .filter((m) => m.accountHash === accHash
      && (!projHash || !m.projectHash || m.projectHash === projHash)
      && (includeArchived || m.status !== 'archived'))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map(publicMission);
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const safeLimit = Math.floor(Number(limit) || 0);
  return safeLimit > 0 ? filtered.slice(safeOffset, safeOffset + safeLimit) : filtered.slice(safeOffset);
}

export async function archiveManualMission({
  registryFile,
  accountScope = 'account:default',
  missionId,
  archived = true,
  now = Date.now(),
} = {}) {
  const accHash = hash(accountScope);
  let updated;
  await withLock(registryFile, async () => {
    const store = await loadStore(registryFile);
    const m = store.missions.find((x) => x.id === missionId && x.accountHash === accHash);
    if (!m) throw codedError('Mission manuelle introuvable.', 'NOT_FOUND', 404);
    if (archived) {
      if (m.status === 'active_manual' && !m.steps.every((s) => s.status === 'accepted')) {
        throw codedError('Annule ou valide la mission avant de l’archiver (aucune mission active supprimée ni masquée par erreur).', 'MISSION_ACTIVE', 409);
      }
      m.previousStatus = m.status;
      m.status = 'archived';
      m.archivedAt = now;
    } else if (m.status === 'archived') {
      m.status = m.previousStatus === 'cancelled'
        ? 'cancelled'
        : (m.steps.every((s) => s.status === 'accepted') ? 'completed_manual' : 'active_manual');
      m.archivedAt = null;
    }
    m.updatedAt = now;
    await saveStore(registryFile, store);
    updated = m;
  });
  return publicMission(updated);
}

export async function createManualMission({
  registryFile,
  accountScope = 'account:default',
  projectScope = '',
  workspaceRoot = '',
  title = '',
  task = '',
  roleIds = DEFAULT_ROLE_IDS,
  agents = [],
  now = Date.now(),
} = {}) {
  const cleanTask = String(task || '').trim();
  if (!cleanTask) throw codedError('Tâche requise pour créer une mission manuelle.', 'TASK_REQUIRED', 400);
  if (Buffer.byteLength(cleanTask, 'utf8') > 24_000) {
    throw codedError('Objectif trop volumineux (max 24 Ko).', 'PAYLOAD_TOO_LARGE', 413);
  }
  const cleanTitle = String(title || cleanTask.split(/\r?\n/)[0]).trim().slice(0, 120) || 'Mission manuelle';
  const chosenRoles = safeRoles(roleIds);
  const agentMap = new Map((agents || []).map((a) => [a.id, a]));
  const canonProj = canonicalProjectScope(projectScope, workspaceRoot);
  const mission = {
    id: `mm-${randomUUID().slice(0, 8)}`,
    mode: 'manual-import',
    accountHash: hash(accountScope),
    projectHash: canonProj ? hash(canonProj) : null,
    workspaceRoot: String(workspaceRoot || '').trim(),
    title: cleanTitle,
    task: cleanTask.slice(0, 12_000),
    status: 'active_manual',
    createdAt: now,
    updatedAt: now,
    cancelledAt: null,
    stats: { importsCount: 0, acceptedCount: 0, duplicatesSkipped: 0, charsImported: 0 },
    steps: chosenRoles.map((agentId, idx) => ({
      id: `s${idx + 1}`,
      agentId,
      agentName: agentMap.get(agentId)?.name || agentId,
      status: 'ready',
      attempt: 0,
      attemptId: null,
      briefDigest: null,
      modelReported: null,
      importedAt: null,
      reviewedAt: null,
      reviewNote: null,
      responseDigest: null,
      responseText: '',
      untrusted: true,
      executed: false,
      appliedToDisk: false,
      qaValidated: false,
      provenance: 'user_manual_import',
      proofSource: 'local_unverified_import',
      containsHtmlOrScript: false,
      importHistory: [],
    })),
  };
  await withLock(registryFile, async () => {
    const store = await loadStore(registryFile);
    // Never silently drop or overwrite older missions; refuse creation safely on hard storage limit.
    if (store.missions.length >= MAX_MISSIONS_STORAGE) {
      throw codedError(
        `Limite de stockage atteinte (${MAX_MISSIONS_STORAGE} missions conservées). Aucune mission existante n’a été supprimée ; archive d’anciennes missions terminées/annulées avant d’en créer une nouvelle.`,
        'STORAGE_LIMIT_REACHED',
        409,
      );
    }
    const nextSize = Buffer.byteLength(JSON.stringify({ version: 2, missions: [mission, ...store.missions] }), 'utf8');
    if (nextSize > MAX_STORAGE_BYTES) {
      throw codedError(
        `Limite de taille du registre atteinte (${Math.round(MAX_STORAGE_BYTES / 1024)} Ko). Aucune mission n’a été supprimée.`,
        'STORAGE_LIMIT_REACHED',
        409,
      );
    }
    store.missions.unshift(mission);
    await saveStore(registryFile, store);
  });
  return publicMission(mission);
}

export async function buildManualStepBrief({
  registryFile,
  accountScope = 'account:default',
  missionId,
  stepId,
  agents = [],
  markCopied = true,
  newAttempt = false,
  now = Date.now(),
} = {}) {
  const accHash = hash(accountScope);
  let out = null;
  await withLock(registryFile, async () => {
    const store = await loadStore(registryFile);
    const m = store.missions.find((x) => x.id === missionId && x.accountHash === accHash);
    if (!m) throw codedError('Mission manuelle introuvable.', 'NOT_FOUND', 404);
    if (m.status === 'cancelled') {
      throw codedError('Mission annulée : aucune nouvelle planification ni brief autorisés.', 'MISSION_CANCELLED', 409);
    }
    const idx = m.steps.findIndex((s) => s.id === stepId);
    if (idx < 0) throw codedError('Étape introuvable.', 'NOT_FOUND', 404);
    const step = m.steps[idx];
    const agent = (agents || []).find((a) => a.id === step.agentId) || null;
    // Only explicitly ACCEPTED upstream responses feed downstream handoff!
    const acceptedUpstream = m.steps.slice(0, idx).filter((s) => s.status === 'accepted' && s.responseText);
    const unvalidatedUpstreamSkipped = m.steps.slice(0, idx)
      .filter((s) => (s.status === 'imported_unvalidated' || s.status === 'in_review') && s.responseText).length;
    const upstreamDigests = upstreamAcceptedDigestList(m.steps, idx);

    if (markCopied || newAttempt || !step.attemptId) {
      const shouldRotate = newAttempt || !step.attemptId || step.status === 'ready' || step.status === 'awaiting_human';
      if (shouldRotate) {
        step.attempt = (Number(step.attempt) || 0) + 1;
        step.attemptId = `att-${step.attempt}-${randomUUID().slice(0, 6)}`;
      }
      step.briefDigest = hash({
        missionId: m.id,
        stepId: step.id,
        agentId: step.agentId,
        attemptId: step.attemptId,
        task: m.task,
        upstreamDigests,
      });
      if (markCopied && (step.status === 'ready' || step.status === 'awaiting_human' || newAttempt)) {
        step.status = 'brief_copied';
      }
      m.updatedAt = now;
      await saveStore(registryFile, store);
    }

    const handoff = acceptedUpstream.length
      ? acceptedUpstream.map((s) => {
          const clipped = s.responseText.length > 2400
            ? `${s.responseText.slice(0, 1800)}\n… [${s.responseText.length - 2200} car. omis] …\n${s.responseText.slice(-400)}`
            : s.responseText;
          return `[${s.agentName} · accepté manuellement${s.modelReported ? ` · ${s.modelReported}` : ''}]\n${clipped}`;
        }).join('\n\n')
      : '';

    const parts = [
      `[MODE MANUEL — brief préparé localement par FS-ATG, sans délégation automatique]`,
      `Tentative : ${step.attemptId} · Empreinte : ${step.briefDigest.slice(0, 16)}`,
      `Rôle : ${agent?.name || step.agentName} (${step.agentId})`,
      m.workspaceRoot ? `Projet : ${m.workspaceRoot}` : 'Projet : (non précisé)',
      `Mission : ${m.title}`,
      agent?.outputContract ? `Livrable attendu : ${agent.outputContract}` : '',
      '',
      agent?.prompt ? `[CONSIGNES DU RÔLE]\n${agent.prompt}` : '',
      '',
      `[OBJECTIF]\n${m.task}`,
    ];
    if (handoff) {
      parts.push('', `[PASSAGE DE TÉMOIN — étapes validées manuellement]\n${handoff}`);
    }
    const briefText = parts.filter((x) => x !== undefined).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    out = {
      ok: true,
      mode: 'manual-import',
      automaticDelegation: false,
      missionId: m.id,
      stepId: step.id,
      agentId: step.agentId,
      agentName: agent?.name || step.agentName,
      attempt: step.attempt,
      attemptId: step.attemptId,
      briefDigest: step.briefDigest,
      stepStatus: step.status,
      handoffCount: acceptedUpstream.length,
      unvalidatedUpstreamSkipped,
      briefText,
    };
  });
  return out;
}

export async function importManualStepResponse({
  registryFile,
  accountScope = 'account:default',
  missionId,
  stepId,
  responseText,
  modelReported = '',
  attemptId = '',
  briefDigest = '',
  now = Date.now(),
} = {}) {
  const raw = typeof responseText === 'string' ? responseText : String(responseText ?? '');
  if (Buffer.byteLength(raw, 'utf8') > MAX_RESPONSE_BYTES) {
    throw codedError(`Réponse trop volumineuse (max ${MAX_RESPONSE_BYTES} octets).`, 'PAYLOAD_TOO_LARGE', 413);
  }
  const cleanResp = raw.trim();
  if (!cleanResp) throw codedError('Colle une réponse réelle avant de l’importer.', 'EMPTY_RESPONSE', 400);
  if (cleanResp.length > MAX_RESPONSE_CHARS) {
    throw codedError(`Réponse trop longue (max ${MAX_RESPONSE_CHARS} caractères).`, 'PAYLOAD_TOO_LARGE', 413);
  }
  const accHash = hash(accountScope);
  const respDigest = sha256Text(cleanResp);
  const containsHtmlOrScript = HTML_SCRIPT_RE.test(cleanResp);
  let updated;
  let duplicate = false;
  await withLock(registryFile, async () => {
    const store = await loadStore(registryFile);
    const m = store.missions.find((x) => x.id === missionId && x.accountHash === accHash);
    if (!m) throw codedError('Mission manuelle introuvable.', 'NOT_FOUND', 404);
    if (m.status === 'cancelled') {
      throw codedError('Mission annulée : aucun nouvel import autorisé (arrêt durable).', 'MISSION_CANCELLED', 409);
    }
    const step = m.steps.find((s) => s.id === stepId);
    if (!step) throw codedError('Étape introuvable.', 'NOT_FOUND', 404);

    // Reject stale attemptId / briefDigest so outdated responses cannot overwrite a newer brief.
    const cleanAtt = String(attemptId || '').trim();
    const cleanDigest = String(briefDigest || '').trim();
    if (cleanAtt && step.attemptId && cleanAtt !== step.attemptId) {
      throw codedError(`Réponse obsolète : tentative ${cleanAtt} différente de la tentative active (${step.attemptId}).`, 'STALE_ATTEMPT', 409);
    }
    if (cleanDigest && step.briefDigest && cleanDigest !== step.briefDigest) {
      throw codedError('Réponse obsolète : empreinte de brief différente de la version active.', 'STALE_ATTEMPT', 409);
    }

    // Idempotent double import: identical payload digest leaves timestamps/state/counters untouched.
    if (step.responseDigest === respDigest && step.responseText === cleanResp && (!cleanAtt || cleanAtt === step.attemptId)) {
      duplicate = true;
      m.stats = m.stats || { importsCount: 0, acceptedCount: 0, duplicatesSkipped: 0, charsImported: 0 };
      m.stats.duplicatesSkipped = (Number(m.stats.duplicatesSkipped) || 0) + 1;
      await saveStore(registryFile, store);
      updated = m;
      return;
    }

    if (step.responseText) {
      step.importHistory = [...(step.importHistory || []), {
        attemptId: step.attemptId || null,
        responseDigest: step.responseDigest || sha256Text(step.responseText),
        chars: step.responseText.length,
        importedAt: step.importedAt || now,
        previousStatus: step.status,
      }].slice(-MAX_IMPORT_HISTORY);
    }

    // Never trust user/model-supplied proof/verified/source fields; strictly assign local provenance.
    step.status = 'imported_unvalidated';
    step.responseText = cleanResp;
    step.responseDigest = respDigest;
    step.modelReported = String(modelReported || '').trim().slice(0, 80) || 'Non précisé';
    step.importedAt = now;
    step.reviewedAt = null;
    step.reviewNote = null;
    step.untrusted = true;
    step.executed = false;
    step.appliedToDisk = false;
    step.qaValidated = false;
    step.provenance = 'user_manual_import';
    step.proofSource = 'local_unverified_import';
    step.containsHtmlOrScript = containsHtmlOrScript;

    m.stats = m.stats || { importsCount: 0, acceptedCount: 0, duplicatesSkipped: 0, charsImported: 0 };
    m.stats.importsCount = (Number(m.stats.importsCount) || 0) + 1;
    m.stats.charsImported = (Number(m.stats.charsImported) || 0) + cleanResp.length;
    m.stats.acceptedCount = m.steps.filter((s) => s.status === 'accepted').length;
    m.updatedAt = now;
    m.status = m.steps.every((s) => s.status === 'accepted') ? 'completed_manual' : 'active_manual';
    await saveStore(registryFile, store);
    updated = m;
  });
  return { ...publicMission(updated), duplicate, idempotent: duplicate };
}

export async function reviewManualStep({
  registryFile,
  accountScope = 'account:default',
  missionId,
  stepId,
  verdict = 'accept',
  note = '',
  now = Date.now(),
} = {}) {
  const cleanVerdict = String(verdict || '').trim().toLowerCase();
  if (!['review', 'accept', 'reject'].includes(cleanVerdict)) {
    throw codedError('Verdict de revue invalide (review, accept ou reject attendu).', 'INVALID_VERDICT', 400);
  }
  const accHash = hash(accountScope);
  let updated;
  await withLock(registryFile, async () => {
    const store = await loadStore(registryFile);
    const m = store.missions.find((x) => x.id === missionId && x.accountHash === accHash);
    if (!m) throw codedError('Mission manuelle introuvable.', 'NOT_FOUND', 404);
    if (m.status === 'cancelled') {
      throw codedError('Mission annulée : aucune validation autorisée après arrêt durable.', 'MISSION_CANCELLED', 409);
    }
    const step = m.steps.find((s) => s.id === stepId);
    if (!step) throw codedError('Étape introuvable.', 'NOT_FOUND', 404);
    if (!step.responseText) {
      throw codedError('Aucun import à examiner pour cette étape.', 'NO_IMPORT', 400);
    }
    if (cleanVerdict === 'review') step.status = 'in_review';
    else if (cleanVerdict === 'accept') step.status = 'accepted';
    else step.status = 'awaiting_human';
    step.reviewedAt = now;
    step.reviewNote = String(note || '').trim().slice(0, 400) || null;
    m.stats = m.stats || { importsCount: 0, acceptedCount: 0, duplicatesSkipped: 0, charsImported: 0 };
    m.stats.acceptedCount = m.steps.filter((s) => s.status === 'accepted').length;
    m.updatedAt = now;
    m.status = m.steps.every((s) => s.status === 'accepted') ? 'completed_manual' : 'active_manual';
    await saveStore(registryFile, store);
    updated = m;
  });
  return publicMission(updated);
}

export async function cancelManualMission({
  registryFile,
  accountScope = 'account:default',
  missionId,
  now = Date.now(),
} = {}) {
  const accHash = hash(accountScope);
  let updated;
  await withLock(registryFile, async () => {
    const store = await loadStore(registryFile);
    const m = store.missions.find((x) => x.id === missionId && x.accountHash === accHash);
    if (!m) throw codedError('Mission manuelle introuvable.', 'NOT_FOUND', 404);
    m.status = 'cancelled';
    m.cancelledAt = m.cancelledAt || now;
    m.updatedAt = now;
    // Durable stop marks pending/unvalidated steps cancelled while keeping all imported text in history.
    for (const s of m.steps) {
      if (s.status !== 'accepted') s.status = 'cancelled';
    }
    await saveStore(registryFile, store);
    updated = m;
  });
  return publicMission(updated);
}

export async function getManualStepDetail({
  registryFile,
  accountScope = 'account:default',
  missionId,
  stepId,
} = {}) {
  const store = await loadStore(registryFile);
  const accHash = hash(accountScope);
  const m = store.missions.find((x) => x.id === missionId && x.accountHash === accHash);
  if (!m) throw codedError('Mission manuelle introuvable.', 'NOT_FOUND', 404);
  const step = m.steps.find((s) => s.id === stepId);
  if (!step) throw codedError('Étape introuvable.', 'NOT_FOUND', 404);
  return {
    missionId: m.id,
    stepId: step.id,
    agentId: step.agentId,
    agentName: step.agentName,
    status: step.status,
    attempt: Number(step.attempt) || 0,
    attemptId: step.attemptId || null,
    briefDigest: step.briefDigest || null,
    responseDigest: step.responseDigest || null,
    modelReported: step.modelReported,
    importedAt: step.importedAt,
    reviewedAt: step.reviewedAt || null,
    reviewNote: step.reviewNote || null,
    untrusted: true,
    executed: false,
    appliedToDisk: false,
    qaValidated: false,
    proofSource: 'local_unverified_import',
    containsHtmlOrScript: Boolean(step.containsHtmlOrScript),
    responseText: step.responseText || '',
    mode: 'manual-import',
  };
}
