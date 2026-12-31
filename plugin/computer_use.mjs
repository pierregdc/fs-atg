import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logEvent } from './logger.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const COMPUTER_CAPTURE_DIR = join(__dirname, 'sidecars', 'fs_atg_panel', '.fsatg_captures');
export const COMPUTER_WORKER_SCRIPT = join(__dirname, 'scripts', 'computer_worker.ps1');
const MAX_CAPTURE_FILES = 40;
const MAX_CAPTURE_AGE_MS = 24 * 60 * 60 * 1000;

export const COMPUTER_ACTIONS = Object.freeze([
  'screen_info',
  'screenshot',
  'windows',
  'focus_window',
  'ui_tree',
  'ui_click',
  'ui_set_value',
  'wait_for',
  'ocr_screen',
  'mouse_move',
  'click',
  'double_click',
  'right_click',
  'drag',
  'scroll',
  'type',
  'key',
  'hotkey',
  'clipboard_get',
  'clipboard_set',
]);

const READ_ONLY_COMPUTER_ACTIONS = Object.freeze(new Set([
  'screen_info', 'screenshot', 'windows', 'ui_tree', 'clipboard_get', 'wait_for', 'ocr_screen',
]));

const FORBIDDEN_HOTKEYS = new Set([
  'ctrl+alt+del',
  'ctrl+shift+esc',
  'ctrl+esc',
  'win+r',
  'win+x',
  'win+l',
  'win+d',
  'win+e',
  'win+tab',
  'alt+f4',
  'alt+tab',
  'alt+shift+tab',
  'alt+esc',
  'ctrl+alt+tab',
  'win',
]);

const MOD_ORDER = new Map([['ctrl', 0], ['alt', 1], ['shift', 2], ['win', 3]]);
const KEY_ALIASES = Object.freeze({
  control: 'ctrl',
  command: 'win',
  cmd: 'win',
  meta: 'win',
  super: 'win',
  windows: 'win',
  delete: 'del',
  escape: 'esc',
  menu: 'alt',
  return: 'enter',
});

const ALLOWED_CAPTURE_EXTS = new Set(['.png', '.jpg', '.jpeg']);
const WINDOWS_RESERVED_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

let emergencyStopEpoch = 0;
let emergencyAbort = new AbortController();
let lastScreenshotView = null;

export function getEmergencyStopEpoch() {
  return emergencyStopEpoch;
}

export function normalizeHotkeyString(raw) {
  const parts = String(raw || '')
    .trim()
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => KEY_ALIASES[p] || p);
  if (!parts.length) return '';
  const unique = [...new Set(parts)];
  const mods = unique.filter((p) => MOD_ORDER.has(p)).sort((a, b) => MOD_ORDER.get(a) - MOD_ORDER.get(b));
  const keys = unique.filter((p) => !MOD_ORDER.has(p));
  return [...mods, ...keys].join('+');
}

export function validateCoordinates(x, y, label = 'x/y') {
  const isNumLike = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && !Number.isNaN(Number(v));
  if (!isNumLike(x) || !isNumLike(y)) {
    throw new Error(`Coordonnées ${label} numériques requises.`);
  }
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny) || Math.abs(nx) > 32768 || Math.abs(ny) > 32768) {
    throw new Error(`Coordonnées ${label} hors limites raisonnables.`);
  }
  return { x: Math.round(nx), y: Math.round(ny) };
}

export const PC_CONTROL_MODES = Object.freeze({
  observation: Object.freeze({
    id: 'observation',
    label: 'Observation',
    description: 'Captures et lecture seule (aucune action clavier, souris, focus ou presse-papiers).',
    defaultShots: true,
    defaultAllowInput: false,
    defaultAllowClipboard: false,
    confirmEachAction: false,
  }),
  confirm: Object.freeze({
    id: 'confirm',
    label: 'Demande avant chaque action',
    description: 'Observation libre sur la fenêtre autorisée ; chaque action qui agit exige une confirmation unitaire explicite.',
    defaultShots: true,
    defaultAllowInput: true,
    defaultAllowClipboard: false,
    confirmEachAction: true,
  }),
  session: Object.freeze({
    id: 'session',
    label: 'Session bornée',
    description: 'Contrôle explicite temporaire (1/5/15 min) confiné au processus, à la fenêtre et à la zone autorisés.',
    defaultShots: true,
    defaultAllowInput: true,
    defaultAllowClipboard: false,
    confirmEachAction: false,
  }),
});

export const PC_APPROVAL_TTL_MS = 90_000;
const MAX_AUDIT_ENTRIES = 500;
const MAX_AUDIT_BYTES = 512 * 1024;
const REDACTED_ACTIONS = Object.freeze(new Set(['type', 'ui_set_value', 'clipboard_set', 'clipboard_get']));

function getStateRoot() {
  return process.env.FS_ATG_STATE_DIR ? resolve(process.env.FS_ATG_STATE_DIR) : __dirname;
}
function getDesktopAccessFile() { return join(getStateRoot(), '.fsatg_desktop_access.json'); }
function getDesktopStopFile() { return join(getStateRoot(), '.fsatg_desktop_stop.json'); }
function getDesktopApprovalsFile() { return join(getStateRoot(), '.fsatg_desktop_approvals.json'); }
export function getDesktopAuditFile() { return join(getStateRoot(), '.fsatg_desktop_audit.jsonl'); }

export function validateZone(rawZone) {
  if (rawZone === undefined || rawZone === null || rawZone === '') return null;
  if (typeof rawZone !== 'object' || Array.isArray(rawZone)) {
    throw blockedError('Zone bornée invalide : objet { x, y, width, height } requis.');
  }
  const pt = validateCoordinates(rawZone.x, rawZone.y, 'zone x/y');
  const rw = Number(rawZone.width);
  const rh = Number(rawZone.height);
  if (!Number.isFinite(rw) || !Number.isFinite(rh) || rw < 20 || rh < 20 || rw > 32768 || rh > 32768) {
    throw blockedError('Dimensions de zone bornée invalides (20 à 32768 px requis).');
  }
  return { x: pt.x, y: pt.y, width: Math.round(rw), height: Math.round(rh) };
}

function pointInZone(x, y, zone) {
  if (!zone) return true;
  return x >= zone.x && x < (zone.x + zone.width) && y >= zone.y && y < (zone.y + zone.height);
}

function rectInZone(rect, zone) {
  if (!zone) return true;
  return rect.x >= zone.x && rect.y >= zone.y
    && (rect.x + rect.width) <= (zone.x + zone.width)
    && (rect.y + rect.height) <= (zone.y + zone.height);
}

function sanitizeAuditCoords(params = {}) {
  const out = {};
  if (params.x !== undefined && params.x !== null && params.x !== '') out.x = Math.round(Number(params.x));
  if (params.y !== undefined && params.y !== null && params.y !== '') out.y = Math.round(Number(params.y));
  if (params.toX !== undefined && params.toX !== null && params.toX !== '') out.toX = Math.round(Number(params.toX));
  if (params.toY !== undefined && params.toY !== null && params.toY !== '') out.toY = Math.round(Number(params.toY));
  if (params.region && typeof params.region === 'object') {
    out.region = {
      x: Math.round(Number(params.region.x)),
      y: Math.round(Number(params.region.y)),
      width: Math.round(Number(params.region.width)),
      height: Math.round(Number(params.region.height)),
    };
  }
  return Object.keys(out).length ? out : null;
}

export function recordDesktopAudit(entry = {}) {
  try {
    const root = getStateRoot();
    mkdirSync(root, { recursive: true });
    const file = getDesktopAuditFile();
    const record = {
      ts: new Date().toISOString(),
      event: String(entry.event || 'action'),
      mode: entry.mode || null,
      grantId: entry.grantId || null,
      pid: Number.isSafeInteger(entry.pid) ? entry.pid : null,
      hwnd: Number.isSafeInteger(entry.hwnd) ? entry.hwnd : null,
      processName: entry.processName ? String(entry.processName).slice(0, 80) : null,
      zone: entry.zone || null,
      action: entry.action ? String(entry.action).slice(0, 40) : null,
      permission: entry.permission ? String(entry.permission).slice(0, 40) : null,
      approvalId: entry.approvalId ? String(entry.approvalId).slice(0, 40) : null,
      coords: entry.coords || null,
      textLength: Number.isFinite(entry.textLength) ? entry.textLength : null,
      redacted: Boolean(entry.redacted),
      status: String(entry.status || 'ok'),
      blocked: Boolean(entry.blocked),
      reason: entry.reason ? String(entry.reason).slice(0, 220) : null,
    };
    const line = `${JSON.stringify(record)}\n`;
    if (existsSync(file) && statSync(file).size > MAX_AUDIT_BYTES) {
      const kept = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-(MAX_AUDIT_ENTRIES - 1));
      const tmp = `${file}.${randomUUID()}`;
      writeFileSync(tmp, kept.length ? `${kept.join('\n')}\n` : '', { mode: 0o600 });
      renameSync(tmp, file);
    }
    appendFileSync(file, line, { encoding: 'utf8', mode: 0o600 });
    return record;
  } catch {
    return null;
  }
}

export function readDesktopAudit({ limit = 50 } = {}) {
  try {
    const file = getDesktopAuditFile();
    if (!existsSync(file)) return [];
    const max = Math.max(1, Math.min(200, Math.round(Number(limit) || 50)));
    return readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-max)
      .reverse()
      .map((line) => { try { return JSON.parse(line); } catch { return null; } })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function summarizeActionForApproval(action, params = {}) {
  const bits = [action];
  if (params.x !== undefined && params.y !== undefined && params.x !== '' && params.y !== '') {
    bits.push(`(${Math.round(Number(params.x))}, ${Math.round(Number(params.y))})`);
  }
  if (action === 'drag' && params.toX !== undefined && params.toY !== undefined) {
    bits.push(`-> (${Math.round(Number(params.toX))}, ${Math.round(Number(params.toY))})`);
  }
  if (action === 'type' || action === 'clipboard_set') {
    bits.push(`[texte masqué : ${String(params.text ?? '').length} car.]`);
  } else if (action === 'ui_set_value') {
    bits.push(`${params.name || params.automationId || 'champ'} [texte masqué : ${String(params.value ?? params.text ?? '').length} car.]`);
  } else if (action === 'ui_click') {
    bits.push(String(params.name || params.automationId || '').slice(0, 60));
  } else if (action === 'key' || action === 'hotkey') {
    bits.push(normalizeHotkeyString(params.keys || params.key || ''));
  } else if (action === 'scroll') {
    bits.push(`deltaY=${Math.round(Number(params.deltaY ?? -360))}`);
  } else if (action === 'focus_window') {
    bits.push(String(params.title || params.processName || `PID ${params.pid || ''}`).slice(0, 60));
  }
  return bits.filter(Boolean).join(' ');
}

export function computeActionDigest(action, params = {}) {
  const hasText = REDACTED_ACTIONS.has(action);
  const payload = {
    action: String(action || ''),
    x: params.x !== undefined && params.x !== null && params.x !== '' ? Math.round(Number(params.x)) : null,
    y: params.y !== undefined && params.y !== null && params.y !== '' ? Math.round(Number(params.y)) : null,
    toX: params.toX !== undefined && params.toX !== null && params.toX !== '' ? Math.round(Number(params.toX)) : null,
    toY: params.toY !== undefined && params.toY !== null && params.toY !== '' ? Math.round(Number(params.toY)) : null,
    deltaY: action === 'scroll' ? Math.round(Number(params.deltaY ?? -360)) : null,
    name: params.name ? foldUiLabel(params.name) : null,
    automationId: params.automationId ? String(params.automationId).trim() : null,
    controlType: params.controlType ? String(params.controlType).trim().toLowerCase() : null,
    title: params.title ? String(params.title).trim().toLowerCase() : null,
    processName: params.processName ? String(params.processName).trim().toLowerCase().replace(/\.exe$/i, '') : null,
    useInvoke: action === 'ui_click' ? (params.useInvoke !== false) : null,
    key: (action === 'key' || action === 'hotkey') ? normalizeHotkeyString(params.keys || params.key || '') : null,
    textHash: hasText ? createHash('sha256').update(String(params.value ?? params.text ?? '')).digest('hex') : null,
    useScreenshotCoords: Boolean(params.useScreenshotCoords),
    pid: params.pid ? Number(params.pid) : null,
    hwnd: params.hwnd ? Number(params.hwnd) : null,
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function readApprovalsRaw() {
  try {
    const raw = JSON.parse(readFileSync(getDesktopApprovalsFile(), 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeApprovalsRaw(list) {
  mkdirSync(getStateRoot(), { recursive: true });
  const file = getDesktopApprovalsFile();
  const tmp = `${file}.${randomUUID()}`;
  writeFileSync(tmp, JSON.stringify(list, null, 0), { mode: 0o600 });
  renameSync(tmp, file);
}

function clearApprovalsFile() {
  try { unlinkSync(getDesktopApprovalsFile()); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
}

export function listDesktopActionApprovals() {
  const now = Date.now();
  const all = readApprovalsRaw();
  const kept = all.filter((a) => a && a.expiresAt > now && a.status !== 'consumed' && a.status !== 'denied');
  if (kept.length !== all.length) {
    try { writeApprovalsRaw(kept); } catch {}
  }
  return kept.map(({ paramsDigest, ...pub }) => pub);
}

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e?.code === 'ESRCH') return false;
    return true; // EPERM / uncertain -> fail closed
  }
}

function withApprovalsLock(fn) {
  mkdirSync(getStateRoot(), { recursive: true });
  const lock = `${getDesktopApprovalsFile()}.lock`;
  let fd = -1;
  let lastOwnerPid = null;
  for (let i = 0; i < 8; i++) {
    try {
      fd = openSync(lock, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      break;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      // Only remove stale lock if its recorded PID is positively dead (ESRCH) and past grace window.
      let raw = '';
      try { raw = readFileSync(lock, 'utf8'); } catch {}
      let info = null;
      try { info = raw ? JSON.parse(raw) : null; } catch {}
      const ownerPid = Number(info?.pid);
      const lockAt = Number(info?.at) || 0;
      if (isPidAlive(ownerPid) === false && lockAt > 0 && (Date.now() - lockAt) >= 1000) {
        try {
          if (readFileSync(lock, 'utf8') === raw) {
            unlinkSync(lock);
            continue;
          }
        } catch {}
      }
      if (Number.isSafeInteger(ownerPid) && ownerPid > 0) lastOwnerPid = ownerPid;
      const start = Date.now();
      while (Date.now() - start < 15) { /* bounded spin */ }
    }
  }
  if (fd === -1) {
    const msg = lastOwnerPid
      ? `Registre des approbations PC verrouillé par un processus actif (PID ${lastOwnerPid}).`
      : 'Registre des approbations PC occupé, réessaie dans un instant.';
    throw blockedError(msg, 'APPROVALS_BUSY');
  }
  try {
    return fn();
  } finally {
    try { closeSync(fd); } catch {}
    try { unlinkSync(lock); } catch {}
  }
}

export function requestDesktopActionApproval({ action, params = {} } = {}) {
  const validatedAction = validateComputerAction({ ...params, action }, { permissionMode: 'acceptEdits', computerUseEnabled: true });
  const grant = assertDesktopGrant(validatedAction, params, { enforceGrant: true });
  if (!grant?.until || grant.until <= Date.now()) {
    throw blockedError('Autorisation de fenêtre expirée ou absente. Autorisez d’abord la fenêtre cible.');
  }
  if (grant.mode === 'observation') {
    throw blockedError('Aucune approbation possible en mode Observation (lecture et captures seules).');
  }
  return withApprovalsLock(() => {
    const now = Date.now();
    const id = `appr-${randomUUID().slice(0, 10)}`;
    const redacted = REDACTED_ACTIONS.has(validatedAction);
    const textLen = redacted ? String(params.value ?? params.text ?? '').length : null;
    const entry = {
      id,
      grantId: grant.grantId || null,
      action: validatedAction,
      paramsDigest: computeActionDigest(validatedAction, params),
      pid: grant.pid,
      hwnd: grant.hwnd,
      processName: grant.processName || null,
      zone: grant.zone || null,
      coords: sanitizeAuditCoords(params),
      textLength: textLen,
      redacted,
      summary: summarizeActionForApproval(validatedAction, params),
      status: 'pending',
      createdAt: now,
      expiresAt: Math.min(now + PC_APPROVAL_TTL_MS, grant.until),
    };
    const current = readApprovalsRaw().filter((a) => a && a.expiresAt > now && a.status !== 'consumed' && a.status !== 'denied').slice(-24);
    current.push(entry);
    writeApprovalsRaw(current);
    recordDesktopAudit({
      event: 'approval_requested',
      mode: grant.mode || null,
      grantId: grant.grantId || null,
      pid: grant.pid,
      hwnd: grant.hwnd,
      processName: grant.processName || null,
      zone: grant.zone || null,
      action: validatedAction,
      permission: 'confirm_required',
      approvalId: id,
      coords: entry.coords,
      textLength: textLen,
      redacted,
      status: 'pending',
      blocked: true,
      reason: 'Confirmation explicite unitaire requise.',
    });
    const { paramsDigest, ...pub } = entry;
    return pub;
  });
}

export function resolveDesktopActionApproval(id, { approve = false } = {}) {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('Identifiant d’approbation requis.');
  return withApprovalsLock(() => {
    const now = Date.now();
    const list = readApprovalsRaw();
    const idx = list.findIndex((a) => a?.id === cleanId);
    if (idx === -1) throw blockedError('Demande d’approbation introuvable ou expirée.');
    const item = list[idx];
    const grant = desktopAccess('status');
    if (item.expiresAt <= now || !grant?.until || grant.until <= now || item.grantId !== (grant.grantId || null)) {
      list.splice(idx, 1);
      writeApprovalsRaw(list);
      throw blockedError('Demande d’approbation expirée ou liée à une autre session.');
    }
    item.status = approve ? 'approved' : 'denied';
    item.resolvedAt = now;
    const remaining = approve ? list : list.filter((a) => a?.id !== cleanId);
    writeApprovalsRaw(remaining);
    recordDesktopAudit({
      event: approve ? 'approval_approved' : 'approval_denied',
      mode: grant.mode || null,
      grantId: grant.grantId || null,
      pid: item.pid,
      hwnd: item.hwnd,
      processName: item.processName || null,
      zone: item.zone || null,
      action: item.action,
      permission: approve ? 'approved_once' : 'denied',
      approvalId: item.id,
      coords: item.coords,
      textLength: item.textLength,
      redacted: item.redacted,
      status: item.status,
      blocked: !approve,
      reason: approve ? 'Approuvée pour 1 exécution.' : 'Refusée par l’utilisateur.',
    });
    const { paramsDigest, ...pub } = item;
    return pub;
  });
}

function consumeDesktopActionApproval(approvalId, action, params, grant) {
  const cleanId = String(approvalId || '').trim();
  if (!cleanId) return { ok: false, reason: 'missing_approval' };
  return withApprovalsLock(() => {
    const now = Date.now();
    const list = readApprovalsRaw();
    const idx = list.findIndex((a) => a?.id === cleanId);
    if (idx === -1) return { ok: false, reason: 'approval_not_found' };
    const item = list[idx];
    const digest = computeActionDigest(action, params);
    if (
      item.status !== 'approved'
      || item.expiresAt <= now
      || item.grantId !== (grant.grantId || null)
      || item.action !== action
      || item.paramsDigest !== digest
      || item.pid !== grant.pid
      || item.hwnd !== grant.hwnd
    ) {
      return { ok: false, reason: 'approval_mismatch_or_expired' };
    }
    list.splice(idx, 1);
    writeApprovalsRaw(list);
    return { ok: true, approvalId: cleanId };
  });
}

function blockedError(message, code = undefined) {
  const err = new Error(message);
  err.blocked = true;
  if (code) err.code = code;
  return err;
}

export function isForbiddenHotkey(norm, { confined = false } = {}) {
  if (!norm) return false;
  if (FORBIDDEN_HOTKEYS.has(norm)) return true;
  const tokens = new Set(norm.split('+').filter(Boolean));
  if (tokens.has('win')) return true;
  if (tokens.has('alt') && (tokens.has('f4') || tokens.has('tab') || tokens.has('esc'))) return true;
  if (tokens.has('ctrl') && tokens.has('esc')) return true;
  if (tokens.has('ctrl') && tokens.has('alt') && tokens.has('del')) return true;
  if (confined && tokens.has('alt') && tokens.has('space')) return true;
  return false;
}

let emergencyStopSeq = 0;

function readSharedStopStamp() {
  try {
    const raw = JSON.parse(readFileSync(getDesktopStopFile(), 'utf8'));
    return { at: Number(raw?.at) || 0, seq: Number(raw?.seq) || 0 };
  } catch { return { at: 0, seq: 0 }; }
}

function isStopStampNewer(current, baseline) {
  if (!current || !baseline) return false;
  return current.at > baseline.at || (current.at === baseline.at && current.seq > baseline.seq);
}

function writeSharedStopStamp() {
  try {
    mkdirSync(getStateRoot(), { recursive: true });
    const stopFile = getDesktopStopFile();
    const prev = readSharedStopStamp();
    const effectiveAt = Math.max(Date.now(), prev.at);
    const nextSeq = effectiveAt === prev.at ? Math.max(prev.seq, emergencyStopSeq) + 1 : ++emergencyStopSeq;
    emergencyStopSeq = nextSeq;
    const tmp = `${stopFile}.${randomUUID()}`;
    writeFileSync(tmp, JSON.stringify({ at: effectiveAt, seq: nextSeq }), { mode: 0o600 });
    renameSync(tmp, stopFile);
  } catch {}
}

function resolveRealAncestor(targetPath) {
  let cur = resolve(targetPath);
  while (true) {
    try {
      lstatSync(cur);
      return realpathSync(cur);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw blockedError(`Chemin inaccessible : ${cur}`);
    }
    const parent = dirname(cur);
    if (parent === cur) return cur;
    cur = parent;
  }
}

export function resolveSafeCapturePath(rawPath, { captureDir = COMPUTER_CAPTURE_DIR, workspaceRoot = '' } = {}) {
  if (!rawPath) return null;
  const raw = String(rawPath).trim();
  if (!raw || raw.includes('\0')) throw blockedError('Chemin outputPath invalide.');
  // Reject UNC/device paths immediately before touching the filesystem (prevents SMB probing / hangs).
  if (/^[\\/]{2}/.test(raw)) {
    throw blockedError('Chemin outputPath UNC ou périphérique refusé.');
  }
  const resolved = resolve(raw);
  if (/^[\\/]{2}/.test(resolved)) {
    throw blockedError('Chemin outputPath UNC ou périphérique refusé.');
  }
  const ext = extname(resolved).toLowerCase();
  if (!ALLOWED_CAPTURE_EXTS.has(ext)) {
    throw blockedError(`Extension outputPath refusée (${ext || 'aucune'}) : seuls .png, .jpg et .jpeg sont autorisés.`);
  }
  const baseName = resolved.split(/[\\/]/).pop() || '';
  if (WINDOWS_RESERVED_NAME_RE.test(baseName)) {
    throw blockedError('Nom de fichier réservé Windows refusé pour outputPath.');
  }
  const allowedRoots = [resolve(captureDir)];
  if (workspaceRoot) allowedRoots.push(resolve(String(workspaceRoot)));
  // Check lexical containment BEFORE resolving symlinks/ancestors so cross-drive paths fail immediately.
  const lexicalMatches = allowedRoots.filter((root) => {
    const rel = relative(root, resolved);
    return rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) && resolve(root, rel) === resolved;
  });
  if (!lexicalMatches.length) {
    throw blockedError('Chemin outputPath refusé : doit rester dans le dossier de captures ou le workspace.');
  }
  const realResolvedAncestor = resolveRealAncestor(resolved);
  for (const root of lexicalMatches) {
    const realRoot = resolveRealAncestor(root);
    const realRel = relative(realRoot, realResolvedAncestor);
    if (realRel === '..' || realRel.startsWith(`..${sep}`) || isAbsolute(realRel)) continue;
    return resolved;
  }
  throw blockedError('Chemin outputPath refusé : doit rester dans le dossier de captures ou le workspace.');
}

export function pruneCapturesDir(dir = COMPUTER_CAPTURE_DIR, { maxFiles = MAX_CAPTURE_FILES, maxAgeMs = MAX_CAPTURE_AGE_MS } = {}) {
  try {
    if (!existsSync(dir)) return 0;
    const now = Date.now();
    const entries = readdirSync(dir)
      .filter((name) => /^capture_.*\.(?:png|jpe?g)$/i.test(name))
      .map((name) => {
        const fullPath = join(dir, name);
        try { return { fullPath, mtimeMs: statSync(fullPath).mtimeMs }; } catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    let removed = 0;
    for (let i = 0; i < entries.length; i++) {
      if (i >= maxFiles || (now - entries[i].mtimeMs) > maxAgeMs) {
        try { unlinkSync(entries[i].fullPath); removed++; } catch {}
      }
    }
    return removed;
  } catch { return 0; }
}

export function validateComputerAction(params = {}, { permissionMode = 'acceptEdits', computerUseEnabled = true } = {}) {
  const action = String(params?.action || '').trim();
  if (!COMPUTER_ACTIONS.includes(action)) {
    throw new Error(`Action Computer Use inconnue : "${action}". Actions valides : ${COMPUTER_ACTIONS.join(', ')}`);
  }
  if (computerUseEnabled === false) {
    throw blockedError('Computer Use est désactivé dans les réglages du panneau.');
  }
  if (!READ_ONLY_COMPUTER_ACTIONS.has(action) && permissionMode === 'plan') {
    throw blockedError(`Action "${action}" bloquée en mode Lecture seule (plan). Passe en mode Édition ou Complet.`);
  }
  if ((action === 'ui_click' || action === 'ui_set_value') && !String(params.name || '').trim() && !String(params.automationId || '').trim()) {
    throw new Error(`Paramètre "name" ou "automationId" requis pour ${action}.`);
  }
  if (action === 'ui_set_value' && params.value === undefined && params.text === undefined) {
    throw new Error('Paramètre "value" ou "text" requis pour ui_set_value.');
  }
  if (action === 'hotkey' || action === 'key') {
    const norm = normalizeHotkeyString(params.keys || params.key || '');
    if (!norm) throw new Error('Paramètre "key" ou "keys" requis.');
    if (isForbiddenHotkey(norm)) {
      throw blockedError(`Raccourci système protégé refusé : ${norm}`);
    }
  }
  if (action === 'screenshot') {
    if (params.screenIndex !== undefined && params.screenIndex !== null && params.screenIndex !== '') {
      const si = Number(params.screenIndex);
      if (!Number.isInteger(si) || si < 0) throw new Error('Paramètre "screenIndex" invalide : entier >= 0 attendu.');
    }
    if (params.region !== undefined && params.region !== null) {
      if (typeof params.region !== 'object') throw new Error('Paramètre "region" invalide.');
      validateCoordinates(params.region.x, params.region.y, 'region x/y');
      const rw = Number(params.region.width);
      const rh = Number(params.region.height);
      if (!Number.isFinite(rw) || !Number.isFinite(rh) || rw <= 0 || rh <= 0 || rw > 32768 || rh > 32768) {
        throw new Error('Dimensions region width/height invalides.');
      }
    }
  }
  if (['mouse_move', 'drag'].includes(action)) {
    validateCoordinates(params.x, params.y, 'x/y');
  }
  if (action === 'drag') {
    validateCoordinates(params.toX, params.toY, 'toX/toY');
  }
  if (['click', 'double_click', 'right_click', 'scroll'].includes(action)) {
    const hasX = params.x !== undefined && params.x !== null && params.x !== '';
    const hasY = params.y !== undefined && params.y !== null && params.y !== '';
    if (hasX !== hasY) throw new Error(`Coordonnées x et y doivent être fournies ensemble pour "${action}".`);
    if (hasX && hasY) validateCoordinates(params.x, params.y, 'x/y');
  }
  return action;
}

const VK_MAP = {
  backspace: 0x08, bs: 0x08, tab: 0x09, enter: 0x0D, return: 0x0D,
  shift: 0x10, ctrl: 0x11, control: 0x11, alt: 0x12, menu: 0x12,
  pause: 0x13, capslock: 0x14, escape: 0x1B, esc: 0x1B, space: 0x20, ' ': 0x20,
  pageup: 0x21, pgup: 0x21, pagedown: 0x22, pgdn: 0x22, end: 0x23, home: 0x24,
  left: 0x25, arrowleft: 0x25, up: 0x26, arrowup: 0x26,
  right: 0x27, arrowright: 0x27, down: 0x28, arrowdown: 0x28,
  insert: 0x2D, ins: 0x2D, delete: 0x2E, del: 0x2E,
  win: 0x5B, windows: 0x5B, super: 0x5B, meta: 0x5B, cmd: 0x5B,
  f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73, f5: 0x74, f6: 0x75,
  f7: 0x76, f8: 0x77, f9: 0x78, f10: 0x79, f11: 0x7A, f12: 0x7B,
};

function toVirtualKeySpec(rawKey, isHotkey = false) {
  const s = String(rawKey || '').trim();
  const tokens = (isHotkey || s.includes('+'))
    ? s.split('+').map((p) => p.trim()).filter(Boolean)
    : [s];
  const vks = [];
  const fallbackChars = [];
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (VK_MAP[low] !== undefined) vks.push(VK_MAP[low]);
    else if (/^[a-z0-9]$/i.test(tok)) vks.push(tok.toUpperCase().charCodeAt(0));
    else if (tok.length === 1) fallbackChars.push(tok);
    else throw new Error(`Touche inconnue : "${tok}".`);
  }
  return { vks, fallbackChars };
}

// DESKTOP_ACCESS_FILE defined above using FS_ATG_STATE_DIR when set.

const PS_WORKER_IDLE_MS = 60_000;
const PS_RES_PREFIX = '__FSATG_RES__:';
let psWorkerProc = null;
let psWorkerIdleTimer = null;
let psWorkerQueue = Promise.resolve();
let psWorkerCurrent = null;
let psWorkerStdoutBuf = '';

export function shutdownComputerWorker() {
  if (psWorkerIdleTimer) { clearTimeout(psWorkerIdleTimer); psWorkerIdleTimer = null; }
  if (psWorkerProc) {
    try { psWorkerProc.kill(); } catch {}
    psWorkerProc = null;
  }
  psWorkerStdoutBuf = '';
  if (psWorkerCurrent) {
    const cur = psWorkerCurrent;
    psWorkerCurrent = null;
    clearTimeout(cur.timer);
    cur.reject(new Error('Worker Computer Use arrêté.'));
  }
}

function touchPsWorkerIdle() {
  if (psWorkerIdleTimer) clearTimeout(psWorkerIdleTimer);
  psWorkerIdleTimer = setTimeout(() => {
    if (!psWorkerCurrent) shutdownComputerWorker();
  }, PS_WORKER_IDLE_MS);
  psWorkerIdleTimer.unref?.();
}

function ensurePsWorker() {
  if (psWorkerProc && !psWorkerProc.killed && psWorkerProc.exitCode === null) return psWorkerProc;
  if (!existsSync(COMPUTER_WORKER_SCRIPT)) {
    throw new Error(`Worker PowerShell introuvable : ${COMPUTER_WORKER_SCRIPT}`);
  }
  // Lancement direct via -File sur script statique auditable (sans encodage Base64 ni contournement de politique).
  const child = spawn('powershell.exe', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-File', COMPUTER_WORKER_SCRIPT,
  ], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.unref?.();
  psWorkerProc = child;
  psWorkerStdoutBuf = '';
  let stderrBuf = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderrBuf = (stderrBuf + chunk).slice(-1200); });
  child.stdout.on('data', (chunk) => {
    psWorkerStdoutBuf += chunk;
    let idx;
    while ((idx = psWorkerStdoutBuf.indexOf('\n')) !== -1) {
      const line = psWorkerStdoutBuf.slice(0, idx).replace(/\r$/, '');
      psWorkerStdoutBuf = psWorkerStdoutBuf.slice(idx + 1);
      if (!line.startsWith(PS_RES_PREFIX) || !psWorkerCurrent) continue;
      const rest = line.slice(PS_RES_PREFIX.length);
      const sepIdx = rest.indexOf(':');
      if (sepIdx === -1) continue;
      const id = rest.slice(0, sepIdx);
      if (id !== psWorkerCurrent.id) continue;
      const rawJson = rest.slice(sepIdx + 1);
      const cur = psWorkerCurrent;
      psWorkerCurrent = null;
      clearTimeout(cur.timer);
      touchPsWorkerIdle();
      try {
        const parsed = JSON.parse(rawJson);
        if (parsed && parsed.ok === false && parsed.blocked !== true) {
          cur.reject(new Error(parsed.error || 'Erreur Computer Use.'));
        } else {
          cur.resolve(parsed);
        }
      } catch (e) {
        cur.reject(new Error(`Réponse JSON Computer Use invalide : ${e.message}`));
      }
    }
  });
  child.on('exit', (code) => {
    if (psWorkerProc === child) psWorkerProc = null;
    if (psWorkerCurrent) {
      const cur = psWorkerCurrent;
      psWorkerCurrent = null;
      clearTimeout(cur.timer);
      const detail = stderrBuf.replace(/#< CLIXML[\s\S]*?<\/Objs>/g, '').trim().slice(0, 320);
      cur.reject(new Error(`Worker PowerShell Computer Use interrompu (code ${code}${detail ? ' : ' + detail : ''}).`));
    }
  });
  child.on('error', (err) => {
    if (psWorkerProc === child) psWorkerProc = null;
    if (psWorkerCurrent) {
      const cur = psWorkerCurrent;
      psWorkerCurrent = null;
      clearTimeout(cur.timer);
      cur.reject(err);
    }
  });
  touchPsWorkerIdle();
  return child;
}

function invokeWorker(op, payloadObj = {}, timeoutMs = 15_000, { epoch = undefined, stopStamp = undefined, signal = undefined } = {}) {
  const checkStopped = () => {
    if (signal?.aborted) throw blockedError('Action Computer Use annulée.');
    if (epoch !== undefined && epoch !== emergencyStopEpoch) {
      throw blockedError('Arrêt d’urgence activé : action Computer Use interrompue.');
    }
    if (stopStamp !== undefined && isStopStampNewer(readSharedStopStamp(), stopStamp)) {
      shutdownComputerWorker();
      throw blockedError('Arrêt d’urgence global détecté : action Computer Use interrompue.');
    }
  };
  const run = () => new Promise((resolve, reject) => {
    try { checkStopped(); } catch (err) { reject(err); return; }
    let child;
    try { child = ensurePsWorker(); } catch (err) { reject(err); return; }
    const id = randomUUID().slice(0, 12);
    const onAbort = () => {
      if (psWorkerCurrent?.id === id) {
        psWorkerCurrent = null;
        clearTimeout(timer);
        shutdownComputerWorker();
        reject(new Error('Action Computer Use annulée (signal).'));
      }
    };
    const timer = setTimeout(() => {
      if (psWorkerCurrent?.id === id) {
        psWorkerCurrent = null;
        signal?.removeEventListener?.('abort', onAbort);
        shutdownComputerWorker();
        reject(new Error(`Timeout Computer Use (${Math.round(timeoutMs / 1000)}s).`));
      }
    }, timeoutMs);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    psWorkerCurrent = {
      id,
      resolve: (v) => { signal?.removeEventListener?.('abort', onAbort); resolve(v); },
      reject: (e) => { signal?.removeEventListener?.('abort', onAbort); reject(e); },
      timer,
    };
    try {
      checkStopped();
      child.stdin.write(JSON.stringify({ id, op, p: payloadObj }) + '\n');
    } catch (err) {
      if (psWorkerCurrent?.id === id) {
        psWorkerCurrent = null;
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onAbort);
      }
      shutdownComputerWorker();
      reject(err);
    }
  });
  const next = psWorkerQueue.then(run, run);
  psWorkerQueue = next.catch(() => {});
  return next;
}

export function desktopAccess(op = 'status', data = {}) {
  if (op === 'stop') {
    let prev = null;
    try { prev = JSON.parse(readFileSync(getDesktopAccessFile(), 'utf8')); } catch {}
    emergencyStopEpoch += 1;
    try { emergencyAbort.abort(); } catch {}
    emergencyAbort = new AbortController();
    lastScreenshotView = null;
    writeSharedStopStamp();
    try { unlinkSync(getDesktopAccessFile()); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    clearApprovalsFile();
    shutdownComputerWorker();
    recordDesktopAudit({
      event: 'emergency_stop',
      mode: prev?.mode || null,
      grantId: prev?.grantId || null,
      pid: Number.isSafeInteger(prev?.pid) ? prev.pid : null,
      hwnd: Number.isSafeInteger(prev?.hwnd) ? prev.hwnd : null,
      processName: prev?.processName || null,
      zone: prev?.zone || null,
      permission: 'revoked',
      status: 'stopped',
      blocked: false,
      reason: 'Arrêt d’urgence : session révoquée, approbations supprimées et worker arrêté.',
    });
    return { ok: true, stopped: true, epoch: emergencyStopEpoch };
  }
  if (op === 'allow') {
    const { pid, hwnd, minutes } = data || {};
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(hwnd) || hwnd <= 0 || ![1, 5, 15].includes(minutes)) {
      throw new Error('Sélectionnez une fenêtre et une durée (1, 5 ou 15 minutes).');
    }
    const processName = String(data.processName || '').trim().slice(0, 80);
    const windowTitle = String(data.windowTitle || '').trim().slice(0, 140);
    if (processName && isProtectedWindowTarget({ processName })) {
      throw blockedError(`Fenêtre protégée (${processName}) : autorisation refusée par sécurité (garde-fou FS-ATG).`);
    }
    const rawMode = String(data.mode || '').trim().toLowerCase();
    const mode = Object.hasOwn(PC_CONTROL_MODES, rawMode)
      ? rawMode
      : (data.allowInput === true ? 'session' : 'observation');
    const zone = validateZone(data.zone);
    const shots = mode === 'observation' ? (data.shots !== false) : (data.shots === true);
    const allowInput = mode === 'observation' ? false : (mode === 'confirm' ? true : (data.allowInput === true));
    const allowClipboard = mode === 'observation' ? false : (data.allowClipboard === true);
    const confirmEachAction = mode === 'confirm';
    const grant = {
      grantId: `gr-${randomUUID().slice(0, 10)}`,
      mode,
      pid,
      hwnd,
      processName: processName || null,
      windowTitle: windowTitle || null,
      zone,
      until: Date.now() + 60000 * minutes,
      allowInput,
      allowClipboard,
      confirmEachAction,
      shots,
    };
    mkdirSync(getStateRoot(), { recursive: true });
    clearApprovalsFile();
    const accessFile = getDesktopAccessFile();
    const tmp = `${accessFile}.${randomUUID()}`;
    writeFileSync(tmp, JSON.stringify(grant), { mode: 0o600 });
    renameSync(tmp, accessFile);
    recordDesktopAudit({
      event: 'grant_allowed',
      mode: grant.mode,
      grantId: grant.grantId,
      pid: grant.pid,
      hwnd: grant.hwnd,
      processName: grant.processName,
      zone: grant.zone,
      permission: mode === 'observation' ? 'read_only' : (mode === 'confirm' ? 'confirm_each' : 'scoped_session'),
      status: 'allowed',
      blocked: false,
      reason: `Autorisée pour ${minutes} min (${PC_CONTROL_MODES[mode].label}).`,
    });
    return grant;
  }
  try {
    const g = JSON.parse(readFileSync(getDesktopAccessFile(), 'utf8'));
    if (g.until > Date.now()) {
      const mode = Object.hasOwn(PC_CONTROL_MODES, g.mode) ? g.mode : (g.allowInput === true ? 'session' : 'observation');
      return {
        ...g,
        mode,
        allowClipboard: Boolean(g.allowClipboard),
        confirmEachAction: Boolean(g.confirmEachAction || mode === 'confirm'),
        zone: g.zone || null,
      };
    }
  } catch { /* ignore */ }
  return { until: 0 };
}

export function assertDesktopGrant(action, params = {}, { enforceGrant = false } = {}) {
  const grant = desktopAccess('status');
  const active = Boolean(grant?.until && grant.until > Date.now());
  if (!active) {
    if (enforceGrant && !['windows', 'screen_info'].includes(action)) {
      throw blockedError('Autorisation de fenêtre expirée ou absente. Autorisez d’abord la fenêtre cible.');
    }
    return null;
  }
  if ((action === 'screenshot' || action === 'ocr_screen') && grant.shots !== true) {
    throw blockedError('Captures non autorisées pour la session de fenêtre active.');
  }
  if (action === 'clipboard_get' || action === 'clipboard_set') {
    if (grant.mode === 'observation') {
      throw blockedError('Accès au presse-papiers bloqué en mode Observation (lecture et captures seules).');
    }
    if (grant.allowClipboard !== true) {
      throw blockedError('Accès au presse-papiers refusé : coche explicitement Presse-papiers dans la session active.');
    }
  }
  if (!READ_ONLY_COMPUTER_ACTIONS.has(action) && (grant.mode === 'observation' || grant.allowInput !== true)) {
    throw blockedError('Contrôle souris/clavier non autorisé pour la session de fenêtre active.');
  }
  if ((action === 'hotkey' || action === 'key') && (params.keys !== undefined || params.key !== undefined)) {
    const norm = normalizeHotkeyString(params.keys || params.key || '');
    if (isForbiddenHotkey(norm, { confined: true })) {
      throw blockedError(`Raccourci global refusé dans une session confinée : ${norm}`);
    }
  }
  if (params.pid !== undefined && params.pid !== null && params.pid !== '' && Number(params.pid) !== grant.pid) {
    throw blockedError(`Action refusée : PID ${params.pid} différent de la fenêtre autorisée (PID ${grant.pid}).`);
  }
  if (params.hwnd !== undefined && params.hwnd !== null && params.hwnd !== '' && Number(params.hwnd) !== grant.hwnd) {
    throw blockedError('Action refusée : fenêtre différente de la fenêtre autorisée.');
  }
  if (params.processName !== undefined && params.processName !== null && params.processName !== '' && grant.processName) {
    const reqProc = String(params.processName).toLowerCase().replace(/\.exe$/i, '');
    const grantProc = String(grant.processName).toLowerCase().replace(/\.exe$/i, '');
    if (reqProc !== grantProc && !['screenshot', 'ui_tree', 'wait_for', 'ocr_screen'].includes(action)) {
      throw blockedError(`Action refusée : processus "${params.processName}" différent du processus autorisé ("${grant.processName}").`);
    }
  }
  if (grant.zone) {
    const hasPt = params.x !== undefined && params.x !== null && params.x !== '' && params.y !== undefined && params.y !== null && params.y !== '';
    if (hasPt && !params.useScreenshotCoords) {
      const pt = validateCoordinates(params.x, params.y, 'x/y');
      if (!pointInZone(pt.x, pt.y, grant.zone)) {
        throw blockedError(`Coordonnées (${pt.x},${pt.y}) hors de la zone bornée autorisée (${grant.zone.x},${grant.zone.y} ${grant.zone.width}x${grant.zone.height}).`);
      }
    }
    if (action === 'drag') {
      const pt2 = validateCoordinates(params.toX, params.toY, 'toX/toY');
      if (!pointInZone(pt2.x, pt2.y, grant.zone)) {
        throw blockedError(`Destination (${pt2.x},${pt2.y}) hors de la zone bornée autorisée.`);
      }
    }
    if (action === 'screenshot' && params.region && typeof params.region === 'object') {
      const reg = {
        x: Math.round(Number(params.region.x)),
        y: Math.round(Number(params.region.y)),
        width: Math.round(Number(params.region.width)),
        height: Math.round(Number(params.region.height)),
      };
      if (!rectInZone(reg, grant.zone)) {
        throw blockedError('Capture refusée : région demandée hors de la zone bornée autorisée.');
      }
    }
  }
  return grant;
}

export async function executeComputerAction(params = {}, options = {}) {
  const rawAction = String(params?.action || '').trim();
  const redacted = REDACTED_ACTIONS.has(rawAction);
  const textLen = redacted ? String(params?.value ?? params?.text ?? '').length : null;
  const coords = sanitizeAuditCoords(params);
  let activeGrant = null;
  let approvalUsed = null;
  const auditFinish = (status, { blocked = false, reason = null, permission = null } = {}) => {
    if (rawAction === 'screen_info' || rawAction === 'windows') return;
    recordDesktopAudit({
      event: 'action',
      mode: activeGrant?.mode || null,
      grantId: activeGrant?.grantId || null,
      pid: activeGrant?.pid ?? null,
      hwnd: activeGrant?.hwnd ?? null,
      processName: activeGrant?.processName || null,
      zone: activeGrant?.zone || null,
      action: rawAction || 'unknown',
      permission: permission || (activeGrant ? activeGrant.mode : 'preview_or_unscoped'),
      approvalId: approvalUsed,
      coords,
      textLength: textLen,
      redacted,
      status,
      blocked,
      reason,
    });
  };
  let action;
  try {
    action = validateComputerAction(params, options);
    activeGrant = assertDesktopGrant(action, params, options);
    if (activeGrant?.mode === 'confirm' && (!READ_ONLY_COMPUTER_ACTIONS.has(action) || action === 'clipboard_get')) {
      const consumed = consumeDesktopActionApproval(params.approvalId || options.approvalId, action, params, activeGrant);
      if (!consumed.ok) {
        const err = blockedError('Confirmation explicite unitaire requise avant cette action (mode Demande avant chaque action).', 'APPROVAL_REQUIRED');
        err.approvalRequired = true;
        err.approvalReason = consumed.reason;
        throw err;
      }
      approvalUsed = consumed.approvalId;
    }
  } catch (err) {
    auditFinish(err?.code === 'APPROVAL_REQUIRED' ? 'pending_approval' : 'blocked', {
      blocked: Boolean(err?.blocked),
      reason: err?.message || String(err),
      permission: err?.code === 'APPROVAL_REQUIRED' ? 'confirm_required' : 'denied',
    });
    throw err;
  }
  const runEpoch = emergencyStopEpoch;
  const runStopStamp = readSharedStopStamp();
  const combinedSignal = options.signal
    ? AbortSignal.any([options.signal, emergencyAbort.signal])
    : emergencyAbort.signal;
  const runOpts = { epoch: runEpoch, stopStamp: runStopStamp, signal: combinedSignal };
  if (options.signal?.aborted) {
    auditFinish('cancelled', { blocked: true, reason: 'Action Computer Use annulée.' });
    throw blockedError('Action Computer Use annulée.');
  }
  if (combinedSignal.aborted) {
    auditFinish('stopped', { blocked: true, reason: 'Arrêt d’urgence activé : action annulée.' });
    throw blockedError('Arrêt d’urgence activé : action Computer Use annulée.');
  }
  const ensureStillActive = () => {
    if (options.signal?.aborted) throw blockedError('Action Computer Use annulée.');
    if (runEpoch !== emergencyStopEpoch || isStopStampNewer(readSharedStopStamp(), runStopStamp)) {
      throw blockedError('Arrêt d’urgence activé : action Computer Use interrompue.');
    }
  };
  const grantPayload = activeGrant
    ? {
        grantPid: activeGrant.pid,
        grantHwnd: activeGrant.hwnd,
        grantProcessName: activeGrant.processName || null,
        grantZone: activeGrant.zone || null,
      }
    : { grantPid: null, grantHwnd: null, grantProcessName: null, grantZone: null };

  if (process.platform !== 'win32') {
    auditFinish('error', { reason: `Plateforme non supportée (${process.platform}).` });
    throw new Error(`Computer Use natif requiert Windows (plateforme actuelle : ${process.platform}).`);
  }
  try { mkdirSync(COMPUTER_CAPTURE_DIR, { recursive: true }); } catch {}

  const finalize = (res) => {
    if (res?.blocked) {
      auditFinish('blocked', { blocked: true, reason: res.error || 'Action bloquée par garde-fou.' });
    } else if (res?.ok === false) {
      auditFinish('error', { blocked: false, reason: res.error || 'Action échouée.' });
    } else {
      auditFinish('ok', { blocked: false });
    }
    return res;
  };
  const innerRes = await (async () => { try {
  switch (action) {
    case 'screen_info':
      return await invokeWorker('screen_info', {}, 15_000, runOpts);

    case 'windows':
      return await invokeWorker('windows', { ...grantPayload }, 15_000, runOpts);

    case 'screenshot': {
      const outPathRaw = params.outputPath
        ? resolveSafeCapturePath(params.outputPath, { captureDir: COMPUTER_CAPTURE_DIR, workspaceRoot: options.workspaceRoot || '' })
        : null;
      const outExt = outPathRaw ? extname(outPathRaw).toLowerCase() : '';
      const fmt = params.format
        ? ((String(params.format).toLowerCase() === 'jpeg' || String(params.format).toLowerCase() === 'jpg') ? 'jpeg' : 'png')
        : (outExt === '.jpg' || outExt === '.jpeg' ? 'jpeg' : (params.maxWidth ? 'jpeg' : 'png'));
      const ext = fmt === 'jpeg' ? 'jpg' : 'png';
      const fileName = `capture_${Date.now()}_${randomUUID().slice(0, 6)}.${ext}`;
      const outPath = outPathRaw || join(COMPUTER_CAPTURE_DIR, fileName);
      if (outPathRaw && ((fmt === 'jpeg' && outExt === '.png') || (fmt === 'png' && (outExt === '.jpg' || outExt === '.jpeg')))) {
        throw new Error(`Extension outputPath (${outExt}) incompatible avec le format demandé (${fmt}).`);
      }
      const region = params.region && typeof params.region === 'object' ? params.region : null;
      const marker = params.marker && typeof params.marker === 'object' && Number.isFinite(Number(params.marker.x)) && Number.isFinite(Number(params.marker.y))
        ? { x: Math.round(Number(params.marker.x)), y: Math.round(Number(params.marker.y)), label: String(params.marker.label || '').slice(0, 24) }
        : null;
      const maxWidth = Number(params.maxWidth) > 0 ? Math.max(320, Math.min(3840, Math.round(Number(params.maxWidth)))) : 0;
      const quality = Math.max(35, Math.min(95, Math.round(Number(params.quality || 76))));
      const winQuery = String(params.windowTitle || params.processName || '').trim();
      const res = await invokeWorker('screenshot', {
        outPath, fmt, maxWidth, quality, marker, winQuery,
        rx: region?.x ?? null, ry: region?.y ?? null, rw: region?.width ?? null, rh: region?.height ?? null,
        si: Number.isInteger(Number(params.screenIndex)) && params.screenIndex !== null && params.screenIndex !== '' ? Number(params.screenIndex) : null,
        dn: params.deviceName ? String(params.deviceName) : null,
        requireUnoccluded: params.requireUnoccluded === true,
        ...grantPayload,
      }, 15_000, runOpts);
      ensureStillActive();
      if (res?.blocked || res?.ok === false) return res;
      if (res?.width > 0 && res?.captureWidth > 0) {
        lastScreenshotView = {
          originX: Number(res.originX || 0), originY: Number(res.originY || 0),
          scale: res.width / res.captureWidth,
          scaleX: Number(res.scaleX || (res.captureWidth / res.width)),
          scaleY: Number(res.scaleY || (res.captureHeight / res.height)),
          width: res.width, height: res.height, captureWidth: res.captureWidth, captureHeight: res.captureHeight,
        };
      }
      pruneCapturesDir(COMPUTER_CAPTURE_DIR);
      const bytes = existsSync(outPath) ? statSync(outPath).size : 0;
      const mime = fmt === 'jpeg' ? 'image/jpeg' : 'image/png';
      let dataUrl = null;
      if (bytes > 0 && bytes <= 1_800_000) {
        try { dataUrl = `data:${mime};base64,${readFileSync(outPath).toString('base64')}`; } catch {}
      }
      logEvent('info', 'computer', 'computer.screenshot', `Capture écran enregistrée (${res.width}x${res.height} ${fmt}, ${bytes} octets).`, { path: outPath });
      return { ...res, bytes, mimeType: mime, dataUrl };
    }

    case 'focus_window': {
      const query = String(params.title || params.processName || '').trim();
      const pid = Number(params.pid) || null;
      if (!query && !pid) throw new Error('Paramètre "title", "processName" ou "pid" requis pour focus_window.');
      if (isProtectedWindowTarget({ processName: query })) {
        return { ok: false, blocked: true, error: `Fenêtre protégée (${query}) : focus refusé par sécurité (garde-fou FS-ATG).` };
      }
      const res = await invokeWorker('focus_window', { query, pid, ...grantPayload }, 15_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.focus_window', `Fenêtre activée : ${res.title || query}`);
      return res;
    }

    case 'ui_tree': {
      const query = String(params.title || params.processName || '').trim();
      const pid = Number(params.pid) || null;
      const maxElements = Math.max(5, Math.min(120, Math.round(Number(params.maxElements ?? 50) || 50)));
      const res = await invokeWorker('ui_tree', { query, pid, maxElements, ...grantPayload }, 18_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.ui_tree', `Arbre UIA lu (${res.count ?? 0} contrôles).`);
      return res;
    }

    case 'ui_click': {
      const targetName = String(params.name || '').trim();
      const targetId = String(params.automationId || '').trim();
      const targetType = String(params.controlType || '').trim();
      const query = String(params.title || params.processName || '').trim();
      const pid = Number(params.pid) || null;
      const useInvoke = params.useInvoke !== false;
      const res = await invokeWorker('ui_click', {
        targetName: foldUiLabel(targetName), targetId, targetType, query, pid, useInvoke, ...grantPayload,
      }, 18_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.ui_click', `Clic UIA "${res.matched?.name || targetName || targetId}" (${res.method}).`);
      return res;
    }

    case 'ui_set_value': {
      const targetName = String(params.name || '').trim();
      const targetId = String(params.automationId || '').trim();
      const targetType = String(params.controlType || '').trim();
      const value = String(params.value ?? params.text ?? '');
      const query = String(params.title || params.processName || '').trim();
      const pid = Number(params.pid) || null;
      const res = await invokeWorker('ui_set_value', {
        targetName: foldUiLabel(targetName), targetId, targetType, value, query, pid, ...grantPayload,
      }, 18_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.ui_set_value', `Valeur UIA définie (${res.method}).`);
      return res;
    }

    case 'mouse_move':
    case 'click':
    case 'double_click':
    case 'right_click': {
      const hasCoords = params.x !== undefined && params.x !== null && params.x !== '' && params.y !== undefined && params.y !== null && params.y !== '';
      const mapped = hasCoords && params.useScreenshotCoords
        ? (() => {
            const m = mapViewPointToScreen(params.x, params.y, lastScreenshotView);
            return validateCoordinates(m.x, m.y, 'x/y');
          })()
        : (hasCoords ? validateCoordinates(params.x, params.y, 'x/y') : null);
      const res = await invokeWorker('mouse', { act: action, x: mapped?.x ?? null, y: mapped?.y ?? null, ...grantPayload }, 15_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', `computer.${action}`, `Souris ${action} (${res.cursor?.x}, ${res.cursor?.y}).`);
      return res;
    }

    case 'drag': {
      const p1 = validateCoordinates(params.x, params.y, 'x/y');
      const p2 = validateCoordinates(params.toX, params.toY, 'toX/toY');
      const res = await invokeWorker('drag', { x: p1.x, y: p1.y, toX: p2.x, toY: p2.y, ...grantPayload }, 15_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.drag', `Glisser-déposer (${p1.x},${p1.y}) -> (${p2.x},${p2.y}).`);
      return res;
    }

    case 'scroll': {
      const rawDelta = params.deltaY ?? -360;
      const numDelta = Number(rawDelta);
      if (!Number.isFinite(numDelta)) throw new Error('Paramètre deltaY invalide.');
      const deltaY = Math.max(-5000, Math.min(5000, Math.round(numDelta)));
      const hasCoords = params.x !== undefined && params.x !== null && params.x !== '' && params.y !== undefined && params.y !== null && params.y !== '';
      const pt = hasCoords ? validateCoordinates(params.x, params.y, 'x/y') : null;
      return await invokeWorker('scroll', { deltaY, x: pt?.x ?? null, y: pt?.y ?? null, ...grantPayload }, 15_000, runOpts);
    }

    case 'type': {
      const text = String(params.text ?? '');
      if (!text) throw new Error('Paramètre "text" requis pour type.');
      const res = await invokeWorker('type', { text, ...grantPayload }, 15_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.type', `Saisie clavier (${text.length} caractères).`);
      return res;
    }

    case 'key':
    case 'hotkey': {
      const raw = String(params.keys || params.key || '').trim();
      const spec = toVirtualKeySpec(raw, action === 'hotkey' || raw.includes('+'));
      const res = await invokeWorker('keys', { act: action, raw, vks: spec.vks, fallbackChars: spec.fallbackChars, ...grantPayload }, 15_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', `computer.${action}`, `Touche envoyée : ${raw}`);
      return res;
    }

    case 'clipboard_get':
      return await invokeWorker('clipboard_get', { ...grantPayload }, 10_000, runOpts);

    case 'clipboard_set': {
      const text = String(params.text ?? '');
      return await invokeWorker('clipboard_set', { text, ...grantPayload }, 10_000, runOpts);
    }

    case 'wait_for': {
      const titleQuery = String(params.windowTitle || params.title || params.processName || '').trim().toLowerCase();
      const controlName = String(params.name || '').trim().toLowerCase();
      const timeoutMs = Math.max(500, Math.min(30_000, Math.round(Number(params.timeoutMs ?? 8000) || 8000)));
      const pollMs = Math.max(200, Math.min(2000, Math.round(Number(params.pollMs ?? 400) || 400)));
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        if (options.signal?.aborted || runEpoch !== emergencyStopEpoch || isStopStampNewer(readSharedStopStamp(), runStopStamp)) {
          throw blockedError('Arrêt d’urgence activé : attente Computer Use interrompue.');
        }
        if (titleQuery && !controlName) {
          const wins = await executeComputerAction({ action: 'windows' }, options);
          const match = (wins?.windows || []).find((w) =>
            String(w.title || '').toLowerCase().includes(titleQuery)
            || String(w.processName || '').toLowerCase().includes(titleQuery)
          );
          if (match) return { ok: true, action: 'wait_for', matched: 'window', window: match, waitedMs: Date.now() - startedAt };
        } else if (controlName) {
          const tree = await executeComputerAction({
            action: 'ui_tree',
            title: params.windowTitle || params.title || undefined,
            processName: params.processName || undefined,
            maxElements: 60,
          }, options);
          const ctrl = (tree?.controls || []).find((c) =>
            foldUiLabel(c.name || '').includes(foldUiLabel(controlName))
            || String(c.automationId || '').toLowerCase().includes(controlName)
          );
          if (ctrl) return { ok: true, action: 'wait_for', matched: 'control', control: ctrl, windowTitle: tree.windowTitle, waitedMs: Date.now() - startedAt };
        } else {
          await new Promise((r) => {
            const t = setTimeout(r, Math.min(timeoutMs, 1000));
            combinedSignal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
          });
          ensureStillActive();
          return { ok: true, action: 'wait_for', matched: 'delay', waitedMs: Date.now() - startedAt };
        }
        await new Promise((r) => {
          const t = setTimeout(r, pollMs);
          combinedSignal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
        });
        ensureStillActive();
      }
      return {
        ok: false, action: 'wait_for', timedOut: true, waitedMs: Date.now() - startedAt,
        error: `Délai dépassé (${timeoutMs} ms) en attendant "${params.name || params.windowTitle || params.title || params.processName || ''}".`,
      };
    }

    case 'ocr_screen': {
      const shot = await executeComputerAction({
        action: 'screenshot', screenIndex: params.screenIndex, deviceName: params.deviceName,
        windowTitle: params.windowTitle || params.title, processName: params.processName, format: 'png', maxWidth: 0,
      }, options);
      if (!shot?.ok || !shot?.path) {
        return { ok: false, blocked: Boolean(shot?.blocked), action: 'ocr_screen', error: shot?.error || 'Capture préalable échouée.' };
      }
      const res = await invokeWorker('ocr_screen', { path: shot.path, originX: shot.originX ?? 0, originY: shot.originY ?? 0 }, 22_000, runOpts);
      if (res?.ok) logEvent('info', 'computer', 'computer.ocr_screen', `OCR Windows (${res.lineCount ?? 0} lignes).`);
      return res;
    }

    default:
      throw new Error(`Action non supportée : ${action}`);
  }
  } catch (err) {
    auditFinish(err?.blocked ? 'blocked' : 'error', { blocked: Boolean(err?.blocked), reason: err?.message || String(err) });
    throw err;
  } })();
  return finalize(innerRes);
}

export const PROTECTED_WINDOW_PROCS = Object.freeze([
  'windowsterminal', 'openconsole', 'conhost', 'cmd', 'powershell',
  'powershell_ise', 'pwsh', 'wt', 'wezterm', 'wezterm-gui', 'alacritty',
  'mintty', 'wsl', 'tabby', 'hyper', 'conemu', 'regedit',
  'git-bash', 'bash', 'mmc', 'taskmgr', 'cmdkey', 'runas',
]);

export function foldUiLabel(text) {
  return String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function isProtectedWindowTarget({ processName = '', className = '' } = {}) {
  const proc = String(processName || '').toLowerCase().replace(/\.exe$/i, '');
  const cls = String(className || '');
  if (PROTECTED_WINDOW_PROCS.includes(proc)) return true;
  if (cls === 'ConsoleWindowClass' || cls === 'CASCADIA_HOSTING_WINDOW_CLASS') return true;
  return false;
}

export function mapViewPointToScreen(x, y, view = null) {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    throw new Error('Coordonnées x/y invalides.');
  }
  if (!view || (!Number.isFinite(view.scaleX) && (!Number.isFinite(view.scale) || view.scale <= 0))) {
    return { x: Math.round(nx), y: Math.round(ny) };
  }
  const ox = Number(view.originX || 0);
  const oy = Number(view.originY || 0);
  const sx = Number.isFinite(view.scaleX) && view.scaleX > 0 ? view.scaleX : (1 / view.scale);
  const sy = Number.isFinite(view.scaleY) && view.scaleY > 0 ? view.scaleY : (1 / view.scale);
  return {
    x: Math.round(ox + (nx + 0.5) * sx),
    y: Math.round(oy + (ny + 0.5) * sy),
  };
}

export function getComputerControlProfile() {
  return {
    nativeLocalOnly: true,
    fsPlusDependency: false,
    fsConnectorRequired: false,
    note: 'Contrôle PC local natif FS-ATG (indépendant de la délégation automatique France Student).',
    modes: Object.values(PC_CONTROL_MODES),
    actionsCount: COMPUTER_ACTIONS.length,
    actions: [...COMPUTER_ACTIONS],
    protectedWindows: [...PROTECTED_WINDOW_PROCS],
    forbiddenHotkeys: [...FORBIDDEN_HOTKEYS],
    auditLogFile: '.fsatg_desktop_audit.jsonl',
    guardrails: [
      'Trois modes explicites : Observation, Demande avant chaque action, Session bornée',
      'Vérification live processus + PID + HWND + zone bornée optionnelle',
      'Terminaux, Regedit et fenêtre Exécuter bloqués',
      'Worker PowerShell statique lisible (lancement direct -File, zéro Base64)',
      'Approbations unitaires à usage unique (TTL 90 s) liées à l’empreinte exacte de l’action',
      'Arrêt d’urgence monotone (révoque session + approbations + tue le worker)',
      'Journal d’audit local expurgé (aucun texte saisi ni secret enregistré)',
    ],
  };
}
