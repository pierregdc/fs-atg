/**
 * France Student [ATG] v2.21.0 — Innovations & Durable UserData Vault
 *
 * 100 % compliant with official France Student OpenAPI (/v3/api-docs):
 * - External UserData Vault (~/.gemini/fs-atg-userdata) surviving Antigravity & plugin updates
 * - Built-in + Custom uploaded wallpapers with dim/blur & atomic backup
 * - True server-side stream cancel: POST /chats/{chatId}/stream/cancel
 * - Git-style conversation branching: PATCH /chats/{chatId}/messages/{messageId}
 * - Anti-Slop Web Search domain presets: GET/PUT /user/web-search-domains
 * - Adaptive server promptCompression: off | lite | standard | ultra
 * - Workspace <-> Official France Student Project sync: /projects
 * - 366-day / 7-day Token Usage Analytics: GET /user/tokenusage
 * - Rate-Limit Power-Up Shield: GET/POST /user/rate-limit-credits
 * - Live Public Alerts & Patch Notes: GET /public/alerts & /patch-notes
 * - Cloud Chat Search, Saved Messages & DeskDock Sandbox
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const BUILTIN_WALLPAPERS = Object.freeze([
  {
    id: 'none',
    label: 'Thème pur',
    builtin: true,
    previewBg: 'linear-gradient(145deg, #10244a 0%, #070d1a 100%)',
    css: '',
    bgSize: '',
    bgRepeat: 'no-repeat',
  },
  {
    id: 'aurora-cobalt',
    label: 'Ondes Cobalt',
    builtin: true,
    previewBg: 'linear-gradient(135deg, #38bdf8 0%, #1d4ed8 52%, #060b16 100%)',
    css: 'radial-gradient(ellipse 80% 48% at 92% 4%, rgba(37, 99, 235, 0.34) 0%, transparent 74%), radial-gradient(ellipse 62% 48% at 8% 92%, rgba(56, 189, 248, 0.24) 0%, transparent 78%), url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 800 600\' preserveAspectRatio=\'none\'%3E%3Cdefs%3E%3ClinearGradient id=\'g1\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%2338bdf8\' stop-opacity=\'0.26\'/%3E%3Cstop offset=\'62%25\' stop-color=\'%231d4ed8\' stop-opacity=\'0.18\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23050914\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3ClinearGradient id=\'g2\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%2360a5fa\' stop-opacity=\'0.20\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23050914\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3Cfilter id=\'b\'%3E%3CfeGaussianBlur stdDeviation=\'14\'/%3E%3C/filter%3E%3C/defs%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g1)\' d=\'M-40 420Q200 305 420 375T840 295V640H-40Z\'/%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g2)\' d=\'M-40 495Q250 385 510 450T840 380V640H-40Z\'/%3E%3C/svg%3E"), linear-gradient(165deg, #0c244e 0%, #071226 54%, #050914 100%)',
    bgSize: '100% 100%, 100% 100%, cover, 100% 100%',
    bgRepeat: 'no-repeat',
  },
  {
    id: 'nebula-amber',
    label: 'Dunes Ambre',
    builtin: true,
    previewBg: 'linear-gradient(135deg, #f59e0b 0%, #1e3a8a 58%, #070b14 100%)',
    css: 'radial-gradient(ellipse 80% 48% at 92% 4%, rgba(217, 119, 6, 0.30) 0%, transparent 74%), radial-gradient(ellipse 62% 48% at 8% 92%, rgba(245, 158, 11, 0.22) 0%, transparent 78%), url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 800 600\' preserveAspectRatio=\'none\'%3E%3Cdefs%3E%3ClinearGradient id=\'g1\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%23f59e0b\' stop-opacity=\'0.24\'/%3E%3Cstop offset=\'62%25\' stop-color=\'%23b45309\' stop-opacity=\'0.16\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%230a0702\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3ClinearGradient id=\'g2\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%231e40af\' stop-opacity=\'0.22\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23050811\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3Cfilter id=\'b\'%3E%3CfeGaussianBlur stdDeviation=\'14\'/%3E%3C/filter%3E%3C/defs%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g1)\' d=\'M-40 435Q220 325 450 390T840 315V640H-40Z\'/%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g2)\' d=\'M-40 505Q250 415 520 470T840 400V640H-40Z\'/%3E%3C/svg%3E"), linear-gradient(165deg, #271909 0%, #121210 56%, #080704 100%)',
    bgSize: '100% 100%, 100% 100%, cover, 100% 100%',
    bgRepeat: 'no-repeat',
  },
  {
    id: 'emerald-horizon',
    label: 'Fjord Émeraude',
    builtin: true,
    previewBg: 'linear-gradient(135deg, #10b981 0%, #0f4c5c 55%, #050c10 100%)',
    css: 'radial-gradient(ellipse 80% 48% at 92% 4%, rgba(16, 185, 129, 0.30) 0%, transparent 74%), radial-gradient(ellipse 62% 48% at 8% 92%, rgba(6, 182, 212, 0.22) 0%, transparent 78%), url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 800 600\' preserveAspectRatio=\'none\'%3E%3Cdefs%3E%3ClinearGradient id=\'g1\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%2310b981\' stop-opacity=\'0.24\'/%3E%3Cstop offset=\'62%25\' stop-color=\'%23047857\' stop-opacity=\'0.16\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23040b09\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3ClinearGradient id=\'g2\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%230ea5e9\' stop-opacity=\'0.18\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%2304090e\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3Cfilter id=\'b\'%3E%3CfeGaussianBlur stdDeviation=\'14\'/%3E%3C/filter%3E%3C/defs%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g1)\' d=\'M-40 420Q210 315 430 385T840 305V640H-40Z\'/%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g2)\' d=\'M-40 500Q255 395 515 460T840 385V640H-40Z\'/%3E%3C/svg%3E"), linear-gradient(168deg, #07261f 0%, #071820 55%, #04090c 100%)',
    bgSize: '100% 100%, 100% 100%, cover, 100% 100%',
    bgRepeat: 'no-repeat',
  },
  {
    id: 'crimson-dusk',
    label: 'Crête Rubis',
    builtin: true,
    previewBg: 'linear-gradient(135deg, #f43f5e 0%, #4c0519 58%, #08070d 100%)',
    css: 'radial-gradient(ellipse 80% 48% at 92% 4%, rgba(225, 29, 72, 0.30) 0%, transparent 74%), radial-gradient(ellipse 62% 48% at 8% 92%, rgba(190, 24, 93, 0.24) 0%, transparent 78%), url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 800 600\' preserveAspectRatio=\'none\'%3E%3Cdefs%3E%3ClinearGradient id=\'g1\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%23f43f5e\' stop-opacity=\'0.24\'/%3E%3Cstop offset=\'62%25\' stop-color=\'%239f1239\' stop-opacity=\'0.16\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23090407\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3ClinearGradient id=\'g2\' x1=\'0\' y1=\'0\' x2=\'0\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%234c1d95\' stop-opacity=\'0.18\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%2305070e\' stop-opacity=\'0\'/%3E%3C/linearGradient%3E%3Cfilter id=\'b\'%3E%3CfeGaussianBlur stdDeviation=\'14\'/%3E%3C/filter%3E%3C/defs%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g1)\' d=\'M-40 430Q215 315 445 385T840 310V640H-40Z\'/%3E%3Cpath filter=\'url(%23b)\' fill=\'url(%23g2)\' d=\'M-40 505Q265 410 530 470T840 395V640H-40Z\'/%3E%3C/svg%3E"), linear-gradient(165deg, #2b0b16 0%, #140914 56%, #070408 100%)',
    bgSize: '100% 100%, 100% 100%, cover, 100% 100%',
    bgRepeat: 'no-repeat',
  },
  {
    id: 'architect-grid',
    label: 'Grille Architecte',
    builtin: true,
    previewBg: 'linear-gradient(rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.22) 1px, #0b162c 1px)',
    css: 'linear-gradient(rgba(148, 184, 232, 0.09) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 184, 232, 0.09) 1px, transparent 1px), radial-gradient(ellipse 75% 45% at 88% 4%, rgba(59, 130, 246, 0.16) 0%, transparent 72%), linear-gradient(175deg, #101f3a 0%, #0b1322 55%, #070b14 100%)',
    bgSize: '28px 28px, 28px 28px, 100% 100%, 100% 100%',
    bgRepeat: 'repeat, repeat, no-repeat, no-repeat',
    bgPosition: '0 0',
  },
]);

export const WEB_SEARCH_PRESETS = Object.freeze({
  open: {
    id: 'open',
    label: 'Web libre',
    description: 'Tout le web sans restriction de domaines',
    webSearchMode: 'open',
    filterType: 'blocklist',
    allowedDomains: [],
    blockedDomains: [],
  },
  dev_docs: {
    id: 'dev_docs',
    label: 'Docs Dev',
    description: 'Docs officielles, GitHub, MDN, Rust, Node, StackOverflow',
    webSearchMode: 'filtered',
    filterType: 'allowlist',
    allowedDomains: [
      'github.com',
      'developer.mozilla.org',
      'nodejs.org',
      'docs.rs',
      'crates.io',
      'npmjs.com',
      'react.dev',
      'svelte.dev',
      'vuejs.org',
      'typescriptlang.org',
      'python.org',
      'stackoverflow.com',
      'web.dev',
      'cloudflare.com',
      'ietf.org',
    ],
    blockedDomains: [],
  },
  science: {
    id: 'science',
    label: 'Sciences & Études',
    description: 'arXiv, PubMed/NCBI, Nature, IEEE, ACM, HAL, Wikipedia',
    webSearchMode: 'filtered',
    filterType: 'allowlist',
    allowedDomains: [
      'arxiv.org',
      'ncbi.nlm.nih.gov',
      'nature.com',
      'science.org',
      'ieee.org',
      'acm.org',
      'hal.science',
      'wikipedia.org',
      'scholar.google.com',
    ],
    blockedDomains: [],
  },
  anti_seo: {
    id: 'anti_seo',
    label: 'Anti-Slop SEO',
    description: 'Web ouvert en bloquant les fermes de contenu & scrapers connus',
    webSearchMode: 'filtered',
    filterType: 'blocklist',
    allowedDomains: [],
    blockedDomains: [
      'w3schools.blog',
      'codegrepper.com',
      'tutorialspoint.com',
      'geeksforgeeks.org',
      'javatpoint.com',
      'programiz.com',
    ],
  },
});

const MIME_TO_EXT = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
});

const EXT_TO_MIME = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
});

const MAX_WALLPAPER_BYTES = 6 * 1024 * 1024;
const VAULT_BACKUP_KEYS = Object.freeze([
  'stateVersion',
  'connectionSource',
  'desktopAppPath',
  'activeAccountId',
  'autoAccountFailover',
  'cutoffPercent',
  'mode',
  'routingProfile',
  'permissionMode',
  'autoDelegate',
  'maxParallel',
  'showReasoning',
  'reasoningEffort',
  'useClientTools',
  'computerUseEnabled',
  'selectedScreenIndex',
  'liveComputerMode',
  'deepThinkingEnabled',
  'mediaToolsEnabled',
  'chromeExtensionEnabled',
  'quotaStrategy',
  'enableWebSearch',
  'webSearchMode',
  'canvasMode',
  'imageGenMode',
  'imageModelPreference',
  'preferredModel',
  'smartRouting',
  'quotaSaver',
  'mistralFirstForSimple',
  'opusEconomyGuard',
  'contextMode',
  'contextCompactPercent',
  'reuseChat',
  'autoUpdate',
  'uiPrefs',
  'modelPolicies',
  'tiers',
  'lastWorkspaceRoot',
  'workspaceRootConfirmed',
  'workspaceRootSource',
  'webDomainPreset',
  'autoPromptCompression',
  'autoSyncFsProject',
  'autoPcMcpScan',
  'pcMcpPopupEnabled',
  'workspaceProjects',
  'mcpScanDecisions',
]);

/**
 * Returns the external persistent UserData directory (`~/.gemini/fs-atg-userdata`)
 * located OUTSIDE the plugin folder so Antigravity updates or plugin reinstalls never wipe it.
 */
export function getUserDataDir() {
  const custom = String(process.env.FS_ATG_USERDATA_DIR || '').trim();
  if (custom) return custom;
  return join(homedir(), '.gemini', 'fs-atg-userdata');
}

/** Never touch the real user vault during isolated unit tests (`FS_ATG_STATE_DIR` without `FS_ATG_USERDATA_DIR`, or `_ephemeral`). */
export function shouldUseVault(state = null) {
  if (state?._ephemeral === true) return false;
  if (process.env.FS_ATG_USERDATA_DIR) return true;
  if (process.env.FS_ATG_STATE_DIR) return false;
  return true;
}

function writeAtomicJson(targetPath, obj) {
  const dir = join(targetPath, '..');
  mkdirSync(dir, { recursive: true });
  const tmp = `${targetPath}.${process.pid}.tmp`;
  const raw = JSON.stringify(obj, null, 2);
  writeFileSync(tmp, raw, 'utf-8');
  try {
    renameSync(tmp, targetPath);
  } catch {
    writeFileSync(targetPath, raw, 'utf-8');
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
  }
}

/** Mirrors non-secret user preferences & UI settings to the external vault. */
export function backupUserStateToVault(state) {
  if (!state || typeof state !== 'object' || !shouldUseVault(state)) return false;
  try {
    const dir = getUserDataDir();
    const snapshot = { backedUpAt: Date.now() };
    for (const key of VAULT_BACKUP_KEYS) {
      if (state[key] !== undefined) snapshot[key] = state[key];
    }
    if (Array.isArray(state.accounts)) {
      snapshot.accounts = state.accounts.map(({ id, label, email, username, authKind, createdAt, lastUsedAt }) => ({
        id, label, email, username, authKind, createdAt, lastUsedAt,
      }));
    }
    writeAtomicJson(join(dir, 'state_backup.json'), snapshot);
    return true;
  } catch {
    return false;
  }
}

/** Restores user preferences from the external vault after an Antigravity or plugin reinstall. */
export function restoreUserStateFromVault() {
  if (!shouldUseVault()) return null;
  try {
    const file = join(getUserDataDir(), 'state_backup.json');
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out = {};
    for (const key of VAULT_BACKUP_KEYS) {
      if (parsed[key] !== undefined) out[key] = parsed[key];
    }
    if (Array.isArray(parsed.accounts)) out.accounts = parsed.accounts;
    return out;
  } catch {
    return null;
  }
}

function getWallpapersDir() {
  if (process.env.FS_ATG_USERDATA_DIR) return join(process.env.FS_ATG_USERDATA_DIR, 'wallpapers');
  if (process.env.FS_ATG_STATE_DIR) return join(process.env.FS_ATG_STATE_DIR, 'wallpapers');
  return join(getUserDataDir(), 'wallpapers');
}

function readCustomWallpapersIndex() {
  try {
    const idxFile = join(getWallpapersDir(), 'index.json');
    if (!existsSync(idxFile)) return [];
    const parsed = JSON.parse(readFileSync(idxFile, 'utf-8'));
    return Array.isArray(parsed) ? parsed.filter((w) => w && typeof w.id === 'string' && typeof w.fileName === 'string') : [];
  } catch {
    return [];
  }
}

export function listWallpapers() {
  const dir = getWallpapersDir();
  const custom = readCustomWallpapersIndex()
    .filter((w) => existsSync(join(dir, w.fileName)))
    .map((w) => ({
      id: w.id,
      label: w.label || 'Image perso',
      builtin: false,
      mimeType: w.mimeType || 'image/jpeg',
      createdAt: w.createdAt || 0,
      url: `/api/wallpaper/file?id=${encodeURIComponent(w.id)}`,
    }));
  return [...BUILTIN_WALLPAPERS, ...custom];
}

export function saveCustomWallpaper({ name = 'Mon fond', dataUrl = '', mimeType = '', base64Data = '' } = {}) {
  let mime = String(mimeType || '').trim().toLowerCase();
  let b64 = String(base64Data || '').trim();
  const rawUrl = String(dataUrl || '').trim();
  if (rawUrl.startsWith('data:')) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(rawUrl);
    if (!match) throw new Error('Format data URL invalide (attendu PNG, JPG, WebP ou GIF).');
    mime = match[1].toLowerCase();
    b64 = match[2].trim();
  }
  const ext = MIME_TO_EXT[mime];
  if (!ext) throw new Error('Format d’image non supporté (utilise PNG, JPG, WebP, GIF ou AVIF).');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length < 32) throw new Error('Image vide ou corrompue.');
  if (buf.length > MAX_WALLPAPER_BYTES) throw new Error('L’image dépasse la limite de 6 Mo.');

  const dir = getWallpapersDir();
  mkdirSync(dir, { recursive: true });
  const id = `custom-${randomUUID().slice(0, 8)}`;
  const fileName = `${id}.${ext}`;
  writeFileSync(join(dir, fileName), buf);

  const cleanLabel = String(name || 'Fond personnalisé')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .trim()
    .slice(0, 36) || 'Fond personnalisé';

  const existing = readCustomWallpapersIndex().filter((w) => existsSync(join(dir, w.fileName)));
  // Keep up to 12 custom wallpapers so disk stays lean without losing user choices.
  while (existing.length >= 12) {
    const oldest = existing.shift();
    if (oldest?.fileName) {
      try { rmSync(join(dir, oldest.fileName), { force: true }); } catch { /* ignore */ }
    }
  }
  const entry = { id, label: cleanLabel, fileName, mimeType: EXT_TO_MIME[ext] || mime, sizeBytes: buf.length, createdAt: Date.now() };
  existing.push(entry);
  writeAtomicJson(join(dir, 'index.json'), existing);
  return {
    id,
    label: cleanLabel,
    builtin: false,
    mimeType: entry.mimeType,
    sizeBytes: buf.length,
    url: `/api/wallpaper/file?id=${encodeURIComponent(id)}`,
  };
}

export function deleteCustomWallpaper(wallpaperId) {
  const id = String(wallpaperId || '').trim();
  if (!id || !id.startsWith('custom-')) return { removed: false };
  const dir = getWallpapersDir();
  const list = readCustomWallpapersIndex();
  const hit = list.find((w) => w.id === id);
  if (!hit) return { removed: false };
  try { rmSync(join(dir, hit.fileName), { force: true }); } catch { /* ignore */ }
  const next = list.filter((w) => w.id !== id);
  writeAtomicJson(join(dir, 'index.json'), next);
  return { removed: true, id };
}

export function readWallpaperFile(wallpaperId) {
  const id = String(wallpaperId || '').trim();
  if (!/^custom-[a-z0-9-]+$/i.test(id)) return null;
  const dir = getWallpapersDir();
  const hit = readCustomWallpapersIndex().find((w) => w.id === id);
  if (!hit) return null;
  const abs = join(dir, hit.fileName);
  if (!existsSync(abs)) return null;
  const ext = hit.fileName.split('.').pop()?.toLowerCase() || 'jpg';
  return {
    bytes: readFileSync(abs),
    mimeType: hit.mimeType || EXT_TO_MIME[ext] || 'image/jpeg',
  };
}

/**Prunes stale directChats older than `maxAgeMs` (default 7 days) when timestamps are tracked. */
export function pruneStaleDirectChats(state, { maxAgeMs = 7 * 24 * 60 * 60 * 1000, now = Date.now() } = {}) {
  if (!state || typeof state.directChats !== 'object' || !state.directChats) return 0;
  const stamps = state.directChatTimestamps && typeof state.directChatTimestamps === 'object'
    ? state.directChatTimestamps
    : {};
  let removed = 0;
  for (const key of Object.keys(state.directChats)) {
    const ts = Number(stamps[key] || 0);
    if (ts > 0 && now - ts > maxAgeMs) {
      delete state.directChats[key];
      delete stamps[key];
      removed++;
    }
  }
  state.directChatTimestamps = stamps;
  return removed;
}

/** Chooses optimal server-side `promptCompression` ('off' | 'lite' | 'standard' | 'ultra') for a task. */
export function resolveOptimalPromptCompression({
  category = 'general',
  complexityLevel = 'medium',
  executionMode = 'apply',
  quotaRemainingPct = null,
  contextUsagePct = null,
  autoEnabled = true,
} = {}) {
  if (!autoEnabled) return null;
  if (typeof quotaRemainingPct === 'number' && quotaRemainingPct < 30) return 'ultra';
  if (typeof contextUsagePct === 'number' && contextUsagePct >= 55) return 'ultra';
  const isPrecisionCode = executionMode === 'patch'
    || (['code_arch', 'code_backend', 'code_frontend', 'data_math'].includes(category) && complexityLevel === 'heavy');
  if (isPrecisionCode) return 'lite';
  if (complexityLevel === 'trivial' || complexityLevel === 'light') return 'standard';
  return 'standard';
}

/** Detects whether the user wrote predominantly in English (without French markers) for natural language matching. */
export function detectPromptLanguage(promptText = '') {
  const s = String(promptText || '').trim().slice(0, 500);
  if (!s) return 'fr';
  const frHits = (s.match(/\b(je|tu|il|nous|vous|les|des|une|dans|pour|avec|sur|est|sont|fait|fais|crée|corrige|explique|résume|comment|quelle)\b|[éèêàùçœ]/gi) || []).length;
  const enHits = (s.match(/\b(the|and|for|with|please|explain|create|write|fix|update|how|what|why|should|from|into|this|that)\b/gi) || []).length;
  return (enHits >= 3 && frHits === 0) ? 'en' : 'fr';
}

/** Builds a concise, high-signal instruction suffix tailored to task complexity & domain specialty. */
export function buildComplexityDirective({
  complexityLevel = 'medium',
  category = 'general',
  executionMode = 'apply',
  hasTools = false,
} = {}) {
  if (executionMode === 'plan') {
    return ' Indique les fichiers précis impactés, les risques éventuels et la vérification finale.';
  }
  if (executionMode === 'patch') {
    return ' Inclus 2 à 3 lignes de contexte exact autour de chaque bloc TARGET: pour garantir un remplacement unique.';
  }
  const parts = [];
  if (complexityLevel === 'trivial' && !hasTools) {
    parts.push('Réponds en 1 à 3 phrases maximum, droit au but, sans préambule.');
  } else if (complexityLevel === 'light') {
    parts.push('Fais uniquement la retouche demandée sans modifier ni reformater le reste.');
  } else if (complexityLevel === 'heavy') {
    parts.push('Vérifie les cas limites, la cohérence globale et la syntaxe ; fournis un code complet sans placeholders (`// ...`).');
  }
  if (category === 'creative_3d') {
    parts.push('Pour la 3D : soigne les proportions, matériaux PBR, éclairage 3 points, caméra cadrée/contrôles fluides et zéro erreur console.');
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function friendlyModelName(modelId = '') {
  const m = String(modelId || '').trim();
  const low = m.toLowerCase();
  if (!m) return 'Auto';
  const verMatch = /(\d+(?:[.-]\d+)?)/.exec(m);
  const ver = verMatch ? verMatch[1].replace('-', '.') : '';
  if (low.includes('ministral')) return ver ? `Ministral ${ver}B` : 'Ministral';
  if (low.includes('codestral')) return 'Codestral';
  if (low.includes('devstral')) return 'Devstral';
  if (low.includes('pixtral')) return 'Pixtral';
  if (low.includes('fable')) return ver ? `Fable ${ver}` : 'Fable';
  if (low.includes('opus')) return ver ? `Opus ${ver}` : 'Opus';
  if (low.includes('sonnet')) return ver ? `Sonnet ${ver}` : 'Sonnet';
  if (low.includes('haiku')) return ver ? `Haiku ${ver}` : 'Haiku';
  if (low.includes('astra')) return ver ? `Astra ${ver}` : 'Astra';
  if (low.includes('sol')) return ver ? `Sol ${ver}` : 'Sol';
  if (low.includes('terra')) return ver ? `Terra ${ver}` : 'Terra';
  if (low.includes('luna')) return ver ? `Luna ${ver}` : 'Luna';
  if (low.includes('gemini')) return m.replace(/^gemini[- ]?/i, 'Gemini ');
  return m;
}

/** Produces a single-sentence, beginner-friendly French explanation of why Auto chose this model. */
export function explainRouteInPlainFrench({
  model = '',
  tier = 'medium',
  category = 'general',
  categoryLabel = '',
  complexity = null,
  quotaBypass = false,
  degradedAvoided = false,
} = {}) {
  const m = String(model || '').trim();
  const nice = friendlyModelName(m);
  const low = m.toLowerCase();
  const lvl = complexity?.level || 'medium';
  const catLbl = categoryLabel || category || 'tâche générale';
  const suffix = degradedAvoided ? ' (fournisseur perturbé évité)' : '';

  if (quotaBypass || tier === 'exempt') {
    if (lvl === 'trivial' || lvl === 'light') {
      return `Demande simple → ${nice} (0 % du budget) pour économiser ton quota${suffix}.`;
    }
    return `Mode hors-quota → ${nice} (0 % du budget)${suffix}.`;
  }
  if (low.includes('fable') || low.includes('mythos')) {
    return `Rédaction soignée / créative → ${nice} (meilleure plume)${suffix}.`;
  }
  if (low.includes('opus')) {
    return `${lvl === 'heavy' ? 'Tâche avancée' : 'Code / UI'} (${catLbl}) → ${nice} (précision maximale)${suffix}.`;
  }
  if (low.includes('astra')) {
    return `Raisonnement avancé (${catLbl}) → ${nice} (leader logique, maths & API)${suffix}.`;
  }
  if (low.includes('terra')) {
    return `${category === 'vision_computer' ? 'Vision / Capture' : 'Exploration rapide'} → ${nice} (rapide et précis)${suffix}.`;
  }
  if (low.includes('sonnet')) {
    return `${catLbl} (niveau moyen) → ${nice} (équilibré UI & code)${suffix}.`;
  }
  if (low.includes('sol')) {
    return `${catLbl} (niveau moyen) → ${nice} (équilibré backend, API & web)${suffix}.`;
  }
  if (low.includes('haiku')) {
    return `Petite retouche (${catLbl}) → ${nice} (léger et très rapide)${suffix}.`;
  }
  if (low.includes('luna')) {
    return `Tâche légère (${catLbl}) → ${nice} (rapide et très économe)${suffix}.`;
  }
  return `${catLbl} (${complexity?.label || tier}) → ${nice}${suffix}.`;
}

/** Builds a zero-chatter prompt to upgrade a rough draft using Mistral 0% quota. */
export function buildPromptBoosterRequest(draft = '') {
  const clean = String(draft || '').trim();
  if (!clean) throw new Error('Écris d’abord une idée ou un brouillon à améliorer.');
  return {
    instructions: 'Tu es un expert en prompt engineering. Réécris et améliore la demande utilisateur pour qu’elle soit claire, précise, structurée et exploitable du premier coup par une IA (contexte, objectif, contraintes, format attendu). Réponds UNIQUEMENT par le prompt amélioré prêt à envoyer, dans la même langue, sans introduction ni commentaire ni guillemets autour.',
    prompt: clean,
  };
}

/** Computes real local fleet utilization stats (0% vs light vs medium vs heavy + distinct models used). */
export function computeFleetHistoryStats(history = [], classifyTierFn = null, isExemptFn = null) {
  const counts = { exempt: 0, light: 0, medium: 0, heavy: 0 };
  const byModel = new Map();
  let total = 0;
  for (const item of Array.isArray(history) ? history : []) {
    const model = String(item?.model || '').trim();
    if (!model || /^fs_/i.test(model)) continue;
    total++;
    byModel.set(model, (byModel.get(model) || 0) + 1);
    const exempt = typeof isExemptFn === 'function'
      ? isExemptFn(model)
      : /mistral|ministral|codestral|devstral|pixtral|magistral/i.test(model);
    if (exempt) {
      counts.exempt++;
    } else {
      const t = typeof classifyTierFn === 'function'
        ? classifyTierFn(model)
        : (/opus|astra|fable|mythos|\bo[345]\b|pro/i.test(model) ? 'heavy' : (/haiku|luna|mini|nano|flash|lite/i.test(model) ? 'light' : 'medium'));
      if (t === 'heavy') counts.heavy++;
      else if (t === 'light') counts.light++;
      else counts.medium++;
    }
  }
  const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const topModels = [...byModel.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id, count]) => ({ id, count, pct: pct(count) }));
  return {
    total,
    distinctModels: byModel.size,
    counts,
    percents: {
      exempt: pct(counts.exempt),
      light: pct(counts.light),
      medium: pct(counts.medium),
      heavy: pct(counts.heavy),
    },
    topModels,
  };
}

// --- Cached Official France Student API Innovations ---

let tokenAnalyticsCache = { at: 0, days: 0, data: null };
let rateCreditsCache = { at: 0, data: null };
let liveAlertsCache = { at: 0, data: null };

/** True server-side cancellation: `POST /chats/{chatId}/stream/cancel` (idempotent, stops token burn immediately). */
export async function cancelRemoteChatStream(fsJsonFn, state, chatId) {
  const cid = String(chatId || '').trim();
  if (!cid || typeof fsJsonFn !== 'function') return { cancelled: false, reason: 'no_chat_id' };
  try {
    await fsJsonFn(state, 'POST', `/chats/${encodeURIComponent(cid)}/stream/cancel`);
    return { cancelled: true, chatId: cid };
  } catch (e) {
    return { cancelled: false, chatId: cid, error: String(e?.message || e).slice(0, 140) };
  }
}

/** Forks an existing conversation from a message (`PATCH /chats/{chatId}/messages/{messageId}`). */
export async function forkChatFromMessage(fsJsonFn, state, { chatId, messageId, content }) {
  const cid = String(chatId || '').trim();
  const mid = String(messageId || '').trim();
  const text = String(content || '').trim();
  if (!cid || !mid || !text) throw new Error('chatId, messageId et content sont requis pour créer une branche.');
  const res = await fsJsonFn(state, 'PATCH', `/chats/${encodeURIComponent(cid)}/messages/${encodeURIComponent(mid)}`, {
    content: text,
  });
  return {
    ok: true,
    sourceChatId: cid,
    sourceMessageId: mid,
    forkChatId: res?.chatId || res?.chat_id || res?.id || null,
    raw: res,
  };
}

/** Reads current web search domain filters (`GET /user/web-search-domains`). */
export async function fetchWebSearchDomains(fsJsonFn, state) {
  const res = await fsJsonFn(state, 'GET', '/user/web-search-domains');
  return {
    filterType: res?.filterType || 'blocklist',
    allowedDomains: Array.isArray(res?.allowedDomains) ? res.allowedDomains : [],
    blockedDomains: Array.isArray(res?.blockedDomains) ? res.blockedDomains : [],
  };
}

/** Applies one of `WEB_SEARCH_PRESETS` (or custom domain list) via official `/user/web-search-domains` & `/user/instructions`. */
export async function applyWebSearchPreset(fsJsonFn, updatePersonalizationFn, state, presetId = 'open', customDomains = null) {
  const preset = WEB_SEARCH_PRESETS[presetId] || WEB_SEARCH_PRESETS.open;
  if (preset.webSearchMode === 'filtered' || Array.isArray(customDomains)) {
    const allowedDomains = preset.filterType === 'allowlist'
      ? (Array.isArray(customDomains) && customDomains.length ? customDomains : preset.allowedDomains)
      : [];
    const blockedDomains = preset.filterType === 'blocklist'
      ? (Array.isArray(customDomains) && customDomains.length ? customDomains : preset.blockedDomains)
      : [];
    await fsJsonFn(state, 'PUT', '/user/web-search-domains', {
      filterType: preset.filterType,
      allowedDomains,
      blockedDomains,
    });
  }
  if (typeof updatePersonalizationFn === 'function') {
    await updatePersonalizationFn(state, { webSearchMode: preset.webSearchMode }).catch(() => null);
  }
  return {
    ok: true,
    presetId: preset.id,
    label: preset.label,
    webSearchMode: preset.webSearchMode,
    filterType: preset.filterType,
  };
}

/** Fetches 7-day & cumulative token usage (`GET /user/tokenusage`, cached 5 min). */
export async function fetchTokenUsageAnalytics(fsJsonFn, state, { days = 30, force = false } = {}) {
  const safeDays = Math.max(1, Math.min(366, Number(days) || 30));
  if (!force && tokenAnalyticsCache.data && tokenAnalyticsCache.days === safeDays && Date.now() - tokenAnalyticsCache.at < 5 * 60_000) {
    return tokenAnalyticsCache.data;
  }
  const raw = await fsJsonFn(state, 'GET', `/user/tokenusage?tokenUsageDays=${safeDays}`);
  const daily = Array.isArray(raw?.last7DaysTokenUsage)
    ? raw.last7DaysTokenUsage.map((d) => ({
      date: String(d?.date || ''),
      inputTokens: Number(d?.inputTokens || 0),
      outputTokens: Number(d?.outputTokens || 0),
      reasoningTokens: Number(d?.reasoningTokens || 0),
      totalTokens: Number(d?.totalTokens || 0),
    }))
    : [];
  const data = {
    days: safeDays,
    promptTokens: Number(raw?.promptTokenCount || 0),
    outputTokens: Number(raw?.candidatesTokenCount || 0),
    reasoningTokens: Number(raw?.reasoningTokenCount || 0),
    totalTokens: Number(raw?.totalTokenCount || 0),
    last7Days: daily,
    fetchedAt: Date.now(),
  };
  tokenAnalyticsCache = { at: Date.now(), days: safeDays, data };
  return data;
}

/** Fetches available Rate-Limit reset Power-Ups (`GET /user/rate-limit-credits`, cached 2 min). */
export async function fetchRateLimitCredits(fsJsonFn, state, { force = false } = {}) {
  if (!force && rateCreditsCache.data && Date.now() - rateCreditsCache.at < 2 * 60_000) {
    return rateCreditsCache.data;
  }
  const raw = await fsJsonFn(state, 'GET', '/user/rate-limit-credits');
  const data = {
    availableCount: Number(raw?.availableCount || 0),
    resets: Array.isArray(raw?.resets) ? raw.resets : [],
    fetchedAt: Date.now(),
  };
  rateCreditsCache = { at: Date.now(), data };
  return data;
}

/** Explicitly activates 1 Rate-Limit reset Power-Up (`POST /user/rate-limit-credits/activate` — human-confirmed only). */
export async function activateRateLimitCredit(fsJsonFn, state) {
  const res = await fsJsonFn(state, 'POST', '/user/rate-limit-credits/activate');
  rateCreditsCache = { at: 0, data: null };
  return { ok: true, result: res };
}

/** Fetches public France Student service alerts & latest patch notes (cached 10 min, zero spam). */
export async function fetchLiveAlertsAndNotes(apiBaseUrl, fsJsonFn, state = null, { force = false, fetchImpl = fetch } = {}) {
  if (!force && liveAlertsCache.data && Date.now() - liveAlertsCache.at < 10 * 60_000) {
    return liveAlertsCache.data;
  }
  let alerts = [];
  try {
    const res = await fetchImpl(`${String(apiBaseUrl).replace(/\/+$/, '')}/public/alerts`, {
      method: 'GET',
      signal: AbortSignal.timeout(6_000),
    });
    if (res?.ok) {
      const body = await res.json();
      if (Array.isArray(body?.alerts)) alerts = body.alerts;
    }
  } catch { /* offline / non-blocking */ }

  let latestPatchNotes = [];
  if (state && typeof fsJsonFn === 'function') {
    try {
      const notes = await fsJsonFn(state, 'GET', '/patch-notes');
      const list = Array.isArray(notes) ? notes : (Array.isArray(notes?.items) ? notes.items : []);
      latestPatchNotes = list.slice(0, 5).map((item) => (typeof item === 'string' ? item : (item?.id || item?.name || ''))).filter(Boolean);
    } catch { /* optional */ }
  }

  const degradedProviders = [];
  const joined = alerts.map((a) => `${a?.title || ''} ${a?.message || ''}`).join(' ');
  if (/\b(claude|anthropic|sonnet|opus|haiku)\b/i.test(joined)) degradedProviders.push('anthropic');
  if (/\b(openai|gpt|astra|sol|terra|luna)\b/i.test(joined)) degradedProviders.push('openai');
  if (/\b(mistral|ministral|codestral)\b/i.test(joined)) degradedProviders.push('mistral');

  const data = {
    alerts: alerts.slice(0, 4).map((a) => ({
      id: String(a?.id || ''),
      severity: String(a?.severity || 'info'),
      title: String(a?.title || 'Information France Student'),
      message: String(a?.message || ''),
      updatedAt: a?.updatedAt || null,
    })),
    degradedProviders,
    latestPatchNotes,
    fetchedAt: Date.now(),
  };
  liveAlertsCache = { at: Date.now(), data };
  return data;
}

/** Links or creates an official France Student Project (`[ATG] <WorkspaceName>`) and optionally attaches a chat. */
export async function syncWorkspaceToFsProject(fsJsonFn, state, {
  workspaceRoot = '',
  chatId = '',
  customInstructions = '',
} = {}) {
  const ws = String(workspaceRoot || '').trim();
  if (!ws) throw new Error('Choisis d’abord un dossier de travail à lier.');
  const folderName = basename(ws) || 'Workspace';
  const targetName = `[ATG] ${folderName}`.slice(0, 120);

  const rawList = await fsJsonFn(state, 'GET', '/projects');
  const projects = Array.isArray(rawList) ? rawList : (Array.isArray(rawList?.projects) ? rawList.projects : (Array.isArray(rawList?.items) ? rawList.items : []));
  let project = projects.find((p) => String(p?.name || '').trim().toLowerCase() === targetName.toLowerCase())
    || projects.find((p) => String(p?.name || '').trim().toLowerCase() === folderName.toLowerCase());

  const cleanInstr = String(customInstructions || '').trim().slice(0, 9_500);
  let created = false;
  if (!project) {
    project = await fsJsonFn(state, 'POST', '/projects', {
      name: targetName,
      customInstructions: cleanInstr,
    });
    created = true;
  } else if (cleanInstr && project.id && project.customInstructions !== cleanInstr) {
    await fsJsonFn(state, 'PATCH', `/projects/${encodeURIComponent(project.id)}`, {
      name: project.name || targetName,
      customInstructions: cleanInstr,
    }).catch(() => null);
  }

  let attachedChatId = null;
  const cid = String(chatId || '').trim();
  if (project?.id && cid) {
    await fsJsonFn(state, 'PUT', `/projects/${encodeURIComponent(project.id)}/chats/${encodeURIComponent(cid)}`).catch(() => null);
    attachedChatId = cid;
  }

  return {
    ok: true,
    created,
    projectId: project?.id || null,
    name: project?.name || targetName,
    attachedChatId,
  };
}

/** Searches across all France Student cloud conversations (`GET /chats/search`). */
export async function searchCloudChats(fsJsonFn, state, query = '', limit = 10) {
  const q = String(query || '').trim();
  if (!q) return { items: [] };
  const safeLimit = Math.max(1, Math.min(25, Number(limit) || 10));
  const raw = await fsJsonFn(state, 'GET', `/chats/search?query=${encodeURIComponent(q)}&limit=${safeLimit}`);
  const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.chats) ? raw.chats : (Array.isArray(raw?.items) ? raw.items : (Array.isArray(raw?.results) ? raw.results : [])));
  return {
    query: q,
    items: list.slice(0, safeLimit).map((c) => ({
      id: String(c?.id || c?.chatId || ''),
      title: String(c?.title || c?.name || 'Conversation sans titre'),
      snippet: String(c?.snippet || c?.preview || c?.lastMessage || '').slice(0, 180),
      updatedAt: c?.updatedAt || c?.createdAt || null,
    })).filter((c) => c.id),
  };
}

/** Lists or toggles Saved Messages (`GET/PUT/DELETE /user/@me/saved-messages`). */
export async function fetchSavedMessages(fsJsonFn, state, limit = 15) {
  const safeLimit = Math.max(1, Math.min(40, Number(limit) || 15));
  const raw = await fsJsonFn(state, 'GET', `/user/@me/saved-messages?limit=${safeLimit}`);
  const list = Array.isArray(raw?.savedMessages) ? raw.savedMessages : (Array.isArray(raw) ? raw : []);
  return {
    items: list.map((m) => ({
      id: String(m?.id || ''),
      chatId: String(m?.chatId || ''),
      messageId: String(m?.messageId || ''),
      savedAt: m?.savedAt || null,
      content: String(m?.message?.content || m?.content || '').slice(0, 320),
    })),
    hasMore: Boolean(raw?.hasMore),
  };
}

export async function toggleSavedMessage(fsJsonFn, state, { chatId, messageId, save = true }) {
  const cid = String(chatId || '').trim();
  const mid = String(messageId || '').trim();
  if (!cid || !mid) throw new Error('chatId et messageId requis.');
  const method = save ? 'PUT' : 'DELETE';
  await fsJsonFn(state, method, `/user/@me/saved-messages/${encodeURIComponent(cid)}/${encodeURIComponent(mid)}`);
  return { ok: true, chatId: cid, messageId: mid, saved: Boolean(save) };
}

/** DeskDock Cloud Virtual PC status & start/stop (`GET/POST /deskdock`). */
export async function fetchDeskDockStatus(fsJsonFn, state) {
  try {
    const raw = await fsJsonFn(state, 'GET', '/deskdock');
    return {
      exists: Boolean(raw?.id || raw?.state),
      id: raw?.id || null,
      state: raw?.state || 'stopped',
      mcpServerId: raw?.mcp_server_id || null,
      vncUrl: raw?.vnc_url || null,
      lastActivityAt: raw?.last_activity_at || null,
    };
  } catch (e) {
    if (/404/.test(String(e?.message || e))) {
      return { exists: false, id: null, state: 'not_created', mcpServerId: null, vncUrl: null };
    }
    throw e;
  }
}

export async function controlDeskDock(fsJsonFn, state, action = 'status') {
  if (action === 'status') return fetchDeskDockStatus(fsJsonFn, state);
  if (action === 'create') {
    const raw = await fsJsonFn(state, 'POST', '/deskdock');
    return { ok: true, action, state: raw?.state || 'creating', id: raw?.id || null };
  }
  if (action === 'start') {
    const raw = await fsJsonFn(state, 'POST', '/deskdock/start');
    return { ok: true, action, state: raw?.state || 'starting' };
  }
  if (action === 'stop') {
    const raw = await fsJsonFn(state, 'POST', '/deskdock/stop');
    return { ok: true, action, state: raw?.state || 'stopped' };
  }
  throw new Error(`Action DeskDock non supportée : ${action}`);
}
