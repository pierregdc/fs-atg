export const MODEL_POLICIES = Object.freeze(['allow', 'ask', 'deny']);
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
  if(typeof meta?.quotaExempt==='boolean')return meta.quotaExempt;
  if(typeof meta?.quota_exempt==='boolean')return meta.quota_exempt;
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


