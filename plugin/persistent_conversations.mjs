// FS-ATG: persistent conversation registry per (account, project, agent).
// Pure local state coordinator with zero network calls and zero prompt/secret storage.
// Live provider execution requires an explicitly authorized France Student adapter
// implementing { authorize, remainingCreations, createConversation, send }.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { detectProviderRefusal } from './agent_orchestrator.mjs';

export const DAILY_CREATION_LIMIT = 50;
export const CONVERSATION_WINDOW_MS = 86_400_000;
export const DEFAULT_ROLE_IDS = Object.freeze(['orchestre', 'code', 'design', 'verificateur', 'crash-test']);

const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const valid = (v) => typeof v === 'string' && v.trim().length > 0;
const stop = (code, message, status = 'blocked') => ({ status, errorCode: code, error: message });

function isRefusal(r) {
  if (!r) return false;
  if (r.status === 'refused' || r.errorCode === 'provider_refusal' || r.code === 'provider_refusal') return true;
  const text = typeof r === 'string' ? r : `${r.response || ''}\n${r.error || ''}\n${r.message || ''}`;
  return detectProviderRefusal(text);
}

function emptyRegistry() {
  return { version: 1, accounts: {} };
}

function validateRegistryShape(v) {
  if (!v || v.version !== 1 || !v.accounts || Array.isArray(v.accounts) || typeof v.accounts !== 'object') {
    throw new Error('Invalid registry; no automatic reset.');
  }
  return v;
}

function validateAccountShape(a) {
  if (!a || !Array.isArray(a.attempts) || !a.attempts.every(Number.isFinite) || !a.slots || Array.isArray(a.slots) || typeof a.slots !== 'object') {
    throw new Error('Invalid account registry.');
  }
  return a;
}

async function loadRegistry(registryFile) {
  let raw;
  try {
    raw = await fs.readFile(registryFile, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, data: emptyRegistry() };
    throw e;
  }
  return { exists: true, data: validateRegistryShape(JSON.parse(raw)) };
}

async function saveRegistry(registryFile, data) {
  const tmp = `${registryFile}.${randomUUID()}.tmp`;
  const handle = await fs.open(tmp, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(data, null, 2));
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

export function conversationSlotKey(projectScope, agentId) {
  return hash([String(projectScope || ''), String(agentId || '')]);
}

export function getDailyCreationStats(attempts = [], { now = Date.now(), limit = DAILY_CREATION_LIMIT, windowMs = CONVERSATION_WINDOW_MS } = {}) {
  const list = Array.isArray(attempts) ? attempts.filter((t) => Number.isFinite(t) && t > now - windowMs) : [];
  const used = list.length;
  const oldestActiveAt = list.length ? Math.min(...list) : null;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    windowMs,
    nextSlotAt: oldestActiveAt !== null ? oldestActiveAt + windowMs : null,
  };
}

export async function inspectConversationRegistry({
  registryFile,
  accountScope,
  projectScope = '',
  roleIds = DEFAULT_ROLE_IDS,
  now = Date.now(),
} = {}) {
  if (!path.isAbsolute(registryFile || '') || !valid(accountScope)) {
    throw new Error('Explicit local registry and account scope required.');
  }
  const lockPath = `${registryFile}.lock`;
  let locked = false;
  let lockInfo = null;
  try {
    const rawLock = await fs.readFile(lockPath, 'utf8');
    locked = true;
    try { lockInfo = JSON.parse(rawLock); } catch { lockInfo = { raw: true }; }
  } catch (e) {
    if (e.code === 'ENOENT') locked = false;
    else { locked = true; lockInfo = { error: e.message }; }
  }
  const accountKey = hash(accountScope);
  try {
    const { exists, data } = await loadRegistry(registryFile);
    const acc = data.accounts[accountKey] ? validateAccountShape(data.accounts[accountKey]) : null;
    const daily = getDailyCreationStats(acc?.attempts || [], { now });
    const slotsByRole = roleIds.map((agentId) => {
      const slot = acc && valid(projectScope) ? acc.slots[conversationSlotKey(projectScope, agentId)] : null;
      return {
        agentId,
        agentName: slot?.agentName || null,
        state: slot?.state || 'none',
        model: slot?.model || null,
        conversationId: slot?.conversationId ? String(slot.conversationId) : null,
        conversationIdShort: slot?.conversationId ? String(slot.conversationId).slice(0, 8) : null,
        messageCount: Number.isInteger(slot?.messageCount) ? slot.messageCount : 0,
        createdAt: Number.isFinite(slot?.createdAt) ? slot.createdAt : null,
        lastUsedAt: Number.isFinite(slot?.lastUsedAt) ? slot.lastUsedAt : null,
        lastStatus: slot?.lastStatus || null,
      };
    });
    let totalAccountSlots = 0;
    let projectSlotsCount = 0;
    if (acc) {
      totalAccountSlots = Object.keys(acc.slots).length;
      if (valid(projectScope)) {
        const projHash = hash(projectScope);
        projectSlotsCount = Object.values(acc.slots).filter((s) => s?.projectHash === projHash).length;
      }
    }
    return {
      ok: true,
      exists,
      corrupt: false,
      locked,
      lockInfo,
      refused: Boolean(acc?.refused),
      refusalReason: acc?.refusalReason || null,
      refusalAt: Number.isFinite(acc?.refusalAt) ? acc.refusalAt : null,
      daily,
      totalAccountSlots,
      projectSlotsCount,
      slots: slotsByRole,
      projectScoped: valid(projectScope),
    };
  } catch (e) {
    return {
      ok: false,
      exists: true,
      corrupt: true,
      locked,
      lockInfo,
      refused: false,
      refusalReason: null,
      refusalAt: null,
      daily: { used: 0, limit: DAILY_CREATION_LIMIT, remaining: 0, windowMs: CONVERSATION_WINDOW_MS, nextSlotAt: null },
      totalAccountSlots: 0,
      projectSlotsCount: 0,
      slots: roleIds.map((agentId) => ({ agentId, agentName: null, state: 'unknown', model: null, conversationId: null, conversationIdShort: null, messageCount: 0, createdAt: null, lastUsedAt: null, lastStatus: null })),
      projectScoped: valid(projectScope),
      error: e.message || 'Registre corrompu : aucune réinitialisation automatique.',
    };
  }
}

export async function clearStaleConversationLock(registryFile, { maxAgeMs = 120_000, now = Date.now() } = {}) {
  if (!path.isAbsolute(registryFile || '')) throw new Error('Chemin absolu de registre requis.');
  const lockPath = `${registryFile}.lock`;
  let stat;
  try {
    stat = await fs.stat(lockPath);
  } catch (e) {
    if (e.code === 'ENOENT') return { ok: true, removed: false, reason: 'absent' };
    throw e;
  }
  let lockAt = stat.mtimeMs;
  let lockPid = null;
  try {
    const parsed = JSON.parse(await fs.readFile(lockPath, 'utf8'));
    if (Number.isFinite(parsed?.at)) lockAt = parsed.at;
    if (Number.isInteger(parsed?.pid) && parsed.pid > 0) lockPid = parsed.pid;
  } catch { /* fallback to mtime */ }
  if (lockPid !== null) {
    let alive = false;
    try { process.kill(lockPid, 0); alive = true; } catch (e) { alive = e?.code === 'EPERM'; }
    if (alive) {
      return { ok: false, removed: false, reason: 'lock_owner_alive', pid: lockPid };
    }
  }
  const ageMs = Math.max(0, now - lockAt);
  if (ageMs < maxAgeMs) {
    return { ok: false, removed: false, reason: 'lock_still_fresh', ageMs };
  }
  await fs.unlink(lockPath);
  return { ok: true, removed: true, ageMs };
}

export function persistentConversations({
  registryFile,
  accountScope,
  projectScope,
  adapter,
  clock = Date.now,
} = {}) {
  if (!path.isAbsolute(registryFile || '') || !valid(accountScope) || !valid(projectScope)) {
    throw new Error('Explicit local registry, account and project scopes required.');
  }
  const account = hash(accountScope);
  const projectHash = hash(projectScope);
  const lock = `${registryFile}.lock`;

  async function executeStep(input) {
    if (input?.signal?.aborted) return stop('cancelled', 'Mission annulée.', 'cancelled');
    if (
      !adapter
      || typeof adapter.authorize !== 'function'
      || typeof adapter.remainingCreations !== 'function'
      || typeof adapter.createConversation !== 'function'
      || typeof adapter.send !== 'function'
    ) {
      return stop('authorized_adapter_missing', 'Aucun connecteur France Student autorisé configuré.');
    }
    const agent = input?.agent;
    if (!valid(agent?.id) || agent.enabled === false || !valid(agent.model)) {
      return stop('profile_invalid', 'Agent actif et modèle explicite requis.');
    }
    const key = conversationSlotKey(projectScope, agent.id);
    await fs.mkdir(path.dirname(registryFile), { recursive: true });
    let handle;
    try {
      handle = await fs.open(lock, 'wx', 0o600);
      const nowLock = clock();
      if (Number.isFinite(nowLock)) {
        await handle.writeFile(JSON.stringify({ pid: process.pid, at: nowLock, agentId: agent.id }));
      }
    } catch (e) {
      if (e.code === 'EEXIST') {
        return stop('registry_busy', 'Une étape est déjà active ou le registre doit être vérifié.');
      }
      throw e;
    }
    try {
      const { data } = await loadRegistry(registryFile);
      const a = data.accounts[account]
        ? validateAccountShape(data.accounts[account])
        : (data.accounts[account] = { attempts: [], slots: {}, refused: false });
      if (a.refused) {
        return stop('provider_refusal', a.refusalReason || 'Refus France Student enregistré ; aucune relance automatique.', 'refused');
      }
      const authorized = await adapter.authorize({
        accountScope,
        projectScope,
        agentId: agent.id,
        model: agent.model,
        signal: input.signal,
      });
      if (authorized !== true) {
        const msg = typeof adapter.getAuthorizationReason === 'function'
          ? String(adapter.getAuthorizationReason() || 'Accès conversationnel non autorisé.')
          : 'Accès conversationnel non autorisé.';
        return stop('provider_not_authorized', msg);
      }
      if (input.signal?.aborted) return stop('cancelled', 'Mission annulée.', 'cancelled');
      const now = clock();
      if (!Number.isFinite(now)) throw new Error('Invalid clock.');
      a.attempts = a.attempts.filter((t) => t > now - CONVERSATION_WINDOW_MS);
      let slot = a.slots[key];
      if (slot && slot.model !== agent.model) {
        return stop('model_changed', 'Modèle modifié : validation explicite nécessaire avant une nouvelle conversation.');
      }
      if (slot && slot.state !== 'ready') {
        return stop('creation_uncertain', 'Création antérieure non confirmée. Ne pas recréer automatiquement.');
      }
      if (!slot) {
        if (a.attempts.length >= DAILY_CREATION_LIMIT) {
          return stop('local_creation_limit', `Limite locale de ${DAILY_CREATION_LIMIT} créations sur 24 heures atteinte.`);
        }
        const remaining = await adapter.remainingCreations({ accountScope, signal: input.signal });
        if (!Number.isInteger(remaining) || remaining <= 0 || remaining > DAILY_CREATION_LIMIT) {
          return stop('provider_creation_limit', 'Quota France Student non confirmé ou épuisé.');
        }
        if (input.signal?.aborted) return stop('cancelled', 'Mission annulée.', 'cancelled');
        // Reserve before an irreversible provider request; a failed/ambiguous request still counts locally.
        a.attempts.push(now);
        slot = {
          state: 'pending',
          model: agent.model,
          agentId: agent.id,
          agentName: valid(agent.name) ? agent.name.slice(0, 64) : agent.id,
          projectHash,
          createdAt: now,
          lastUsedAt: null,
          messageCount: 0,
          lastStatus: 'pending',
        };
        a.slots[key] = slot;
        await saveRegistry(registryFile, data);
        let created;
        try {
          created = await adapter.createConversation({
            accountScope,
            projectScope,
            agentId: agent.id,
            model: agent.model,
            signal: input.signal,
          });
        } catch (e) {
          if (isRefusal(e)) {
            a.refused = true;
            a.refusalAt = clock();
            a.refusalReason = 'Création refusée par France Student.';
            slot.lastStatus = 'refused';
            await saveRegistry(registryFile, data);
            return stop('provider_refusal', a.refusalReason, 'refused');
          }
          throw e;
        }
        if (isRefusal(created)) {
          a.refused = true;
          a.refusalAt = clock();
          a.refusalReason = 'Création refusée par France Student.';
          slot.lastStatus = 'refused';
          await saveRegistry(registryFile, data);
          return stop('provider_refusal', a.refusalReason, 'refused');
        }
        if (!valid(created?.conversationId) || created.model !== agent.model) {
          return stop('creation_uncertain', 'Création non confirmée ou modèle incohérent.');
        }
        if (Object.values(a.slots).some((s) => s !== slot && s.conversationId === created.conversationId)) {
          return stop('conversation_collision', 'Conversation déjà attribuée à un autre agent ou projet.');
        }
        slot.state = 'ready';
        slot.conversationId = created.conversationId;
        slot.lastStatus = 'ready';
        await saveRegistry(registryFile, data);
      }
      if (input.signal?.aborted) return stop('cancelled', 'Mission annulée.', 'cancelled');
      let output;
      try {
        output = await adapter.send({
          accountScope,
          projectScope,
          conversationId: slot.conversationId,
          model: agent.model,
          step: input,
        });
      } catch (e) {
        if (isRefusal(e)) {
          a.refused = true;
          a.refusalAt = clock();
          a.refusalReason = 'Délégation externe refusée par France Student.';
          slot.lastStatus = 'refused';
          await saveRegistry(registryFile, data);
          return stop('provider_refusal', a.refusalReason, 'refused');
        }
        throw e;
      }
      if (isRefusal(output)) {
        a.refused = true;
        a.refusalAt = clock();
        a.refusalReason = 'Délégation externe refusée par France Student.';
        slot.lastStatus = 'refused';
        await saveRegistry(registryFile, data);
        return stop('provider_refusal', a.refusalReason, 'refused');
      }
      if (output?.status === 'done' && (output.conversationId !== slot.conversationId || output.model !== agent.model)) {
        return stop('conversation_mismatch', 'Résultat non attribuable à la conversation et au modèle attendus.', 'error');
      }
      slot.lastUsedAt = clock();
      slot.lastStatus = output?.status || 'done';
      if (output?.status === 'done') {
        slot.messageCount = (Number.isInteger(slot.messageCount) ? slot.messageCount : 0) + 1;
      }
      await saveRegistry(registryFile, data);
      return output;
    } finally {
      await handle.close();
      await fs.unlink(lock).catch(() => {});
    }
  }

  return { executeStep };
}
