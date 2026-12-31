// Honest France Student authorization boundary & read-only quota observer.
// Never uses browser/session cookies to bypass authorization or fake consent.
import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONVERSATION_WINDOW_MS, DAILY_CREATION_LIMIT } from './persistent_conversations.mjs';

export const UNAUTHORIZED_FS_REASON =
  'Aucune intégration automatisée officiellement autorisée par France Student n’est configurée (/user/@me/api-key → HTTP 403, SDK tiers non officiel, CGU derrière authentification, refus fournisseur sur gpt-6.3-astra / gpt-6.2-sol).';

export function resolveStableAccountScope(state = {}) {
  const rawId = String(state?.activeAccountId || 'default').trim() || 'default';
  return `account:${rawId}`;
}

export function resolveCanonicalProjectScope(workspaceRoot = '') {
  const raw = String(workspaceRoot || '').trim();
  if (!raw) return '';
  let canonical = resolve(raw);
  try {
    if (existsSync(canonical)) canonical = realpathSync(canonical);
  } catch { /* fallback to resolved path */ }
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

export function getAuthorizationStatus({ authorizedAdapter = null } = {}) {
  const hasExplicit = Boolean(
    authorizedAdapter
    && typeof authorizedAdapter.authorize === 'function'
    && typeof authorizedAdapter.remainingCreations === 'function'
    && typeof authorizedAdapter.createConversation === 'function'
    && typeof authorizedAdapter.send === 'function',
  );
  if (hasExplicit) {
    return {
      authorized: true,
      mode: 'explicit-authorized-adapter',
      reason: null,
      officialApiKeyAvailable: null,
    };
  }
  return {
    authorized: false,
    mode: 'none',
    reason: UNAUTHORIZED_FS_REASON,
    officialApiKeyAvailable: false,
    sdkOfficial: false,
    termsPubliclyReadable: false,
  };
}

/**
 * Creates the adapter passed to persistentConversations().
 * Without an explicitly supplied authorized adapter, fails closed with authorize() => false
 * so no unauthorized conversation is created and zero quota is spent.
 */
export function createAuthorizedFranceStudentAdapter({ authorizedAdapter = null } = {}) {
  const status = getAuthorizationStatus({ authorizedAdapter });
  if (status.authorized) {
    return {
      authorize: (args) => authorizedAdapter.authorize(args),
      remainingCreations: (args) => authorizedAdapter.remainingCreations(args),
      createConversation: (args) => authorizedAdapter.createConversation(args),
      send: (args) => authorizedAdapter.send(args),
      getAuthorizationReason: () => null,
    };
  }
  return {
    authorize: async () => false,
    remainingCreations: async () => 0,
    createConversation: async () => {
      throw new Error(UNAUTHORIZED_FS_REASON);
    },
    send: async () => {
      throw new Error(UNAUTHORIZED_FS_REASON);
    },
    getAuthorizationReason: () => UNAUTHORIZED_FS_REASON,
  };
}

/**
 * Read-only observation of the user's own France Student chat count over the last 24h
 * and chatBudget percentage. Clearly flagged as informational only — NOT a substitute
 * for an officially authorized quota endpoint.
 */
export async function inspectAccountChatQuotaReadOnly(state, fsJson, { now = Date.now(), limit = DAILY_CREATION_LIMIT } = {}) {
  if (typeof fsJson !== 'function') {
    return { available: false, error: 'Client lecture seule indisponible.' };
  }
  const [chatsRes, usageRes] = await Promise.allSettled([
    fsJson(state, 'GET', '/chats?limit=50'),
    fsJson(state, 'GET', '/user/usage'),
  ]);
  let createdLast24h = null;
  let inspectedCount = 0;
  let hasMore = false;
  let chatsError = null;
  if (chatsRes.status === 'fulfilled') {
    const val = chatsRes.value;
    const list = Array.isArray(val) ? val : (Array.isArray(val?.chats) ? val.chats : []);
    inspectedCount = list.length;
    hasMore = Boolean(val?.hasMore);
    createdLast24h = list.filter((c) => {
      const ts = c?.createdAt ? Date.parse(c.createdAt) : NaN;
      return Number.isFinite(ts) && ts > now - CONVERSATION_WINDOW_MS;
    }).length;
  } else {
    chatsError = String(chatsRes.reason?.message || chatsRes.reason || 'Erreur /chats').slice(0, 140);
  }
  let remainingPct = null;
  let resetAt = null;
  let accountingUncertain = null;
  let usageError = null;
  if (usageRes.status === 'fulfilled') {
    const cb = usageRes.value?.chatBudget;
    if (typeof cb?.remainingPercent === 'number') remainingPct = cb.remainingPercent;
    else if (typeof cb?.usedPercent === 'number') remainingPct = Math.max(0, Math.min(100, 100 - cb.usedPercent));
    resetAt = cb?.resetAt ?? null;
    accountingUncertain = typeof cb?.accountingUncertain === 'boolean' ? cb.accountingUncertain : null;
  } else {
    usageError = String(usageRes.reason?.message || usageRes.reason || 'Erreur /user/usage').slice(0, 140);
  }
  return {
    available: chatsRes.status === 'fulfilled' || usageRes.status === 'fulfilled',
    informationalOnly: true,
    createdLast24h,
    inspectedCount,
    hasMore,
    atLeast: Boolean(hasMore && createdLast24h !== null && createdLast24h >= inspectedCount),
    dailyLimitRef: limit,
    remainingPct,
    resetAt,
    accountingUncertain,
    chatsError,
    usageError,
    checkedAt: now,
  };
}
