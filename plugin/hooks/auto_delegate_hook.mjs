#!/usr/bin/env node
/**
 * France Student [ATG] v4.0.0 — Antigravity Lifecycle Hook (SessionStart & PreInvocation)
 *
 * Ultra-fast (<25ms, zero network, strict protojson, fail-open):
 * Automatically guides Antigravity to delegate technical work to `fs_delegate`
 * on turn 1 when Auto mode is active, France Student is connected, and the task
 * does not belong to a native-only or dedicated Antigravity plugin domain.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = process.env.PLUGIN_ROOT?.trim() || resolve(__dirname, '..');

function getStatePath() {
  const custom = String(process.env.FS_ATG_STATE_DIR || '').trim();
  const dir = custom || join(PLUGIN_ROOT, 'sidecars', 'fs_atg_panel');
  return join(dir, '.fsatg_state.json');
}

function readJsonSafe(path) {
  try {
    if (!path || !existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

export function isFsAuthenticated(st) {
  if (String(process.env.FS_ATG_API_KEY || '').trim()) return true;
  if (!st || typeof st !== 'object') return false;
  return Boolean(
    st.webSessionConfigured
    || st.webSessionStorage
    || st.webSession?.sessionToken
    || st.apiKey
    || st.credentialStorage
    || (Array.isArray(st.accounts) && st.accounts.some((a) => a && (a.hasCredential || a.webSessionConfigured || a.apiKey))),
  );
}

export function isInCooldown(st, now = Date.now()) {
  const until = Number(st?.globalCooldown?.until ?? 0);
  return Number.isFinite(until) && until > now;
}

const NATIVE_OVERRIDE_RE = /\b(?:sans\s+(?:fs|france\s+student|d[ée]l[ée]guer)|en\s+natif|n['’]utilise\s+pas\s+fs|ne\s+d[ée]l[èe]gue\s+pas|fais[- ]le\s+toi[- ]m[êe]me)\b/i;
const OTHER_SLASH_RE = /^\/(?:colab|compact|theme|plugin|gsd|browser|plan|goal|schedule|grill-me|teamwork|learn|boost|caveman|sonar|canva|automation)\b/i;
const SPECIALIZED_DOMAIN_RE = /\b(?:canva|gmail|google\s+(?:drive|sheets?|slides?|docs?|calendar)|gdrive|gsheets|gslides|firebase|firestore|stitch|sonarqube|android\s+(?:studio|emulator|avd)|adb|artemis|colab(?:_delegate|_control)?|chrome\s+devtools|ouvre\s+(?:le\s+site|la\s+page|dans\s+le\s+navigateur)|va\s+sur\s+https?:|localhost:\d+)\b/i;
const TRIVIAL_CHAT_RE = /^(?:bonjour|bonsoir|salut|coucou|hello|hi|hey|yo|merci(?:\s+beaucoup)?|ok(?:ay)?|d['’]accord|parfait|super|cool|top|oui|non|[çc]a\s+va|comment\s+tu\s+vas)\s*[!?.…]*$/i;

const TECHNICAL_TASK_RE = /\b(?:code|coder|codage|d[ée]veloppe|impl[ée]mente|ajoute|cr[ée]e|cr[ée]er|modifie|corrige|fix|bug|debug|d[ée]bogue|erreur|crash|exception|refactor|refonte|optimise|am[ée]liore|anime|animation|transition|test(?:s|er)?|unit|script|fonction|composant|component|endpoint|api|route|sql|base\s+de\s+donn[ée]es|schema|migration|css|html|svg|js|ts|tsx|jsx|jsx|python|rust|go|java|php|docker|ci\/cd|build|compile|lint|audit|analyse|architecture|revue|review|diff|patch|regex|algorithme|serveur|client|hook|plugin|panneau|panel|interface|ui|ux|fichier|dossier|repo|d[ée]p[ôo]t|git|npm|node)\b/i;
const HEAVY_BALANCED_RE = /\b(?:refonte|refactor|architecture|multi[- ]?fichiers?|audit|analyse\s+(?:compl[èe]te|du\s+code|technique)|impl[ée]mente|cr[ée]e\s+(?:un|une|le|la|des)|d[ée]veloppe|suite\s+de\s+tests?|debug|corrige\s+(?:tous|les|le\s+bug)|optimise|migration|nouvelle\s+fonctionnalit[ée]|feature|syst[èe]me|composant|pipeline|animations?|transitions?|boost)\b/i;
const READ_ONLY_INTENT_RE = /^\s*(?:\/plan\b|analyse\b|audite\b|explique\b|revue\b|v[ée]rifie\s+sans\s+modifier|ne\s+modifie\s+rien)/i;
const PURE_DISCUSSION_RE = /^(?:quelle?\s+est\s+l['’]utilit|donc\s+.*(?:\?|$)|est[- ]ce\s+que\b|pourquoi\b|c['’]est\s+utile|liste[- ]moi\s+des\s+(?:am[ée]liorations?|id[ée]es?|points?|options?|diff[ée]rences?)|ok\s+liste[- ]moi|r[ée]sume\s+(?:ta|la|ce\s+que)\b|tu\s+en\s+penses\s+quoi)/i;
const ACTION_CODE_VERB_RE = /\b(?:impl[ée]mente|modifie|corrige|fix|cr[ée]e|cr[ée]er|ajoute|supprime|refactor|d[ée]bogue|debug|lance|ex[ée]cute|compile|build|patch|diff|write|edit)\b/i;
const FS_EXPLICIT_RE = /(?:^\/(?:fs|plan|patch)\b|\b(?:avec\s+fs|via\s+fs|france\s+student|fs_delegate|fs_team)\b)/i;

export function classifyAutoDelegation(input, st, now = Date.now()) {
  const autoDelegate = st?.autoDelegate !== false;
  if (!autoDelegate) return { shouldDelegate: false, reason: 'manual_mode' };
  if (!isFsAuthenticated(st)) return { shouldDelegate: false, reason: 'not_authenticated' };
  if (isInCooldown(st, now)) return { shouldDelegate: false, reason: 'cooldown' };

  const text = String(input || '').trim();
  if (!text) return { shouldDelegate: false, reason: 'empty' };
  if (NATIVE_OVERRIDE_RE.test(text)) return { shouldDelegate: false, reason: 'native_override' };
  if (OTHER_SLASH_RE.test(text)) return { shouldDelegate: false, reason: 'other_slash' };
  if (FS_EXPLICIT_RE.test(text)) {
    return {
      shouldDelegate: true,
      reason: 'explicit_fs',
      executionMode: READ_ONLY_INTENT_RE.test(text) ? 'plan' : (st?.permissionMode === 'plan' ? 'plan' : 'apply'),
    };
  }
  if (SPECIALIZED_DOMAIN_RE.test(text)) return { shouldDelegate: false, reason: 'specialized_plugin' };
  if (text.length < 18 || TRIVIAL_CHAT_RE.test(text)) return { shouldDelegate: false, reason: 'trivial' };
  if (PURE_DISCUSSION_RE.test(text) && !ACTION_CODE_VERB_RE.test(text)) {
    return { shouldDelegate: false, reason: 'meta_discussion' };
  }

  const strategy = ['fs_priority', 'balanced', 'fs_only'].includes(st?.quotaStrategy)
    ? st.quotaStrategy
    : 'fs_priority';
  const perm = ['plan', 'acceptEdits', 'full'].includes(st?.permissionMode)
    ? st.permissionMode
    : 'acceptEdits';
  const execMode = (perm === 'plan' || READ_ONLY_INTENT_RE.test(text)) ? 'plan' : 'apply';

  if (strategy === 'fs_only') {
    return { shouldDelegate: true, reason: 'fs_only', strategy, permissionMode: perm, executionMode: execMode };
  }
  if (strategy === 'balanced') {
    if (HEAVY_BALANCED_RE.test(text) || text.length >= 160) {
      return { shouldDelegate: true, reason: 'balanced_heavy', strategy, permissionMode: perm, executionMode: execMode };
    }
    return { shouldDelegate: false, reason: 'balanced_light_native' };
  }
  // fs_priority (default)
  if (TECHNICAL_TASK_RE.test(text) || text.length >= 120) {
    return { shouldDelegate: true, reason: 'fs_priority_technical', strategy, permissionMode: perm, executionMode: execMode };
  }
  return { shouldDelegate: false, reason: 'conversational' };
}

function pickWorkspaceRoot(payload, st) {
  const candidates = [
    ...(Array.isArray(payload?.workspacePaths) ? payload.workspacePaths : []),
    payload?.cwd,
    st?.workspaceRootConfirmed ? st?.lastWorkspaceRoot : '',
  ].map((p) => String(p || '').trim()).filter(Boolean);
  for (const c of candidates) {
    if (/[\\/]\.gemini[\\/]antigravity[\\/]brain[\\/]/i.test(c)) continue;
    if (existsSync(c)) return c;
  }
  return '';
}

function readHookDedup(artifactDir, conversationId) {
  if (!artifactDir || !conversationId) return null;
  const p = join(artifactDir, 'scratch', '.fsatg_hook_state.json');
  const data = readJsonSafe(p);
  return data && data.conversationId === conversationId ? data : null;
}

function writeHookDedup(artifactDir, conversationId, patch) {
  if (!artifactDir || !conversationId) return;
  try {
    const dir = join(artifactDir, 'scratch');
    mkdirSync(dir, { recursive: true });
    const p = join(dir, '.fsatg_hook_state.json');
    const prev = readHookDedup(artifactDir, conversationId) || { conversationId };
    writeFileSync(p, JSON.stringify({ ...prev, ...patch, updatedAt: Date.now() }), 'utf8');
  } catch { /* ignore */ }
}

function normalizeWsKey(p) {
  const s = resolve(String(p || '').trim());
  return process.platform === 'win32' ? s.toLowerCase() : s;
}

export function mergeRecentWorkspaces(list, ws, max = 12) {
  const clean = resolve(String(ws || '').trim());
  const seen = new Set([normalizeWsKey(clean)]);
  const out = [clean];
  for (const item of (Array.isArray(list) ? list : [])) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    const norm = normalizeWsKey(raw);
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(resolve(raw));
    if (out.length >= max) break;
  }
  return out;
}

function pickLiveHookWorkspace(payload) {
  const candidates = [
    ...(Array.isArray(payload?.workspacePaths) ? payload.workspacePaths : []),
    payload?.cwd,
  ].map((p) => String(p || '').trim()).filter(Boolean);
  for (const c of candidates) {
    if (/[\\/]\.gemini[\\/]antigravity[\\/]brain[\\/]/i.test(c)) continue;
    if (existsSync(c)) return resolve(c);
  }
  return '';
}

export function syncWorkspaceFromHook(payload, statePath = getStatePath()) {
  const detected = pickLiveHookWorkspace(payload);
  if (!detected) return null;
  const st = readJsonSafe(statePath);
  if (!st || typeof st !== 'object') return null;
  const same = st.lastWorkspaceRoot
    && normalizeWsKey(st.lastWorkspaceRoot) === normalizeWsKey(detected)
    && st.workspaceRootConfirmed === true;
  if (same) return detected;
  try {
    const next = {
      ...st,
      lastWorkspaceRoot: detected,
      workspaceRootConfirmed: true,
      workspaceRootSource: 'antigravity-hook',
      workspaceRootConfirmedAt: Date.now(),
      recentWorkspaces: mergeRecentWorkspaces(st.recentWorkspaces, detected),
    };
    mkdirSync(dirname(statePath), { recursive: true });
    const tmp = `${statePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    renameSync(tmp, statePath);
    return detected;
  } catch {
    return detected;
  }
}

export function evaluateHook(payload, stateOverride = null) {
  const event = String(payload?.hookEventName || '');
  // Auto-sync active Antigravity workspace into fs-atg state on live hook events.
  if (stateOverride === null && (event === 'SessionStart' || event === 'PreInvocation')) {
    syncWorkspaceFromHook(payload);
  }
  const st = stateOverride ?? readJsonSafe(getStatePath());
  if (!st || st.autoDelegate === false || !isFsAuthenticated(st) || isInCooldown(st)) {
    return {};
  }

  const strategy = ['fs_priority', 'balanced', 'fs_only'].includes(st.quotaStrategy) ? st.quotaStrategy : 'fs_priority';
  const perm = ['plan', 'acceptEdits', 'full'].includes(st.permissionMode) ? st.permissionMode : 'acceptEdits';
  const ws = pickWorkspaceRoot(payload, st);
  const wsHint = ws ? `workspaceRoot:${JSON.stringify(ws)}` : 'workspaceRoot:"<chemin absolu du projet>"';
  const defaultExec = perm === 'plan' ? 'plan' : 'apply';

  if (event === 'SessionStart') {
    const msg = `[FS-ATG Auto · ${strategy} · ${perm}] France Student est connecté et actif. `
      + `Délègue automatiquement les tâches techniques (code, debug, refactor, tests, analyses) dès le 1er tour via `
      + `call_mcp_tool(ServerName="fs-atg_fs-atg", ToolName="fs_delegate", Arguments={task, ${wsHint}, executionMode:"${defaultExec}"}) `
      + `sans pré-lire le dépôt en natif.`;
    return { injectSteps: [{ systemMessage: { systemMessage: msg } }] };
  }

  if (event === 'PreInvocation') {
    // Strict turn-start gate: only inject on invocationNum === 0 so tool-result follow-ups stay noise-free.
    if (Number(payload?.invocationNum ?? 0) !== 0) return {};
    const userInput = String(payload?.lastUserInput || '').trim();
    const verdict = classifyAutoDelegation(userInput, st);
    if (!verdict.shouldDelegate) return {};

    // Deduplicate identical user prompt injections across background-task/subagent wakeups.
    const sig = userInput.slice(0, 240);
    const prev = readHookDedup(payload?.artifactDirectoryPath, payload?.conversationId);
    if (prev?.lastSig === sig) return {};
    writeHookDedup(payload?.artifactDirectoryPath, payload?.conversationId, { lastSig: sig });

    const execMode = verdict.executionMode || defaultExec;
    const msg = `[FS-ATG Auto · ${strategy} · ${perm}] Tâche technique détectée : délègue immédiatement à France Student AVANT tout read_file/edit_file/write_file natif via `
      + `call_mcp_tool(ServerName="fs-atg_fs-atg", ToolName="fs_delegate", Arguments={task:"<consigne précise>", ${wsHint}, executionMode:"${execMode}"}). `
      + `Attends via fs_job_status(waitSeconds=110) si le job continue, puis vérifie filesWritten/commandsRun (et contrôle visuel en natif si UI).`;
    return { injectSteps: [{ systemMessage: { systemMessage: msg } }] };
  }

  return {};
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const payload = raw.trim() ? JSON.parse(raw) : {};
  const result = evaluateHook(payload);
  process.stdout.write(JSON.stringify(result));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    process.stdout.write('{}');
  });
}
