import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { logEvent } from './logger.mjs';

const execFileAsync = promisify(execFile);

export const CONNECTION_SOURCES = Object.freeze(['auto', 'app', 'web']);
export const OFFICIAL_DESKTOP_VERSION = 'desktop-0.31';

let runningCache = { at: 0, value: false, pid: null };
const RUNNING_CACHE_TTL_MS = 12_000;

export function readOfficialDesktopVersion() {
  try {
    const { localDir } = getOfficialDesktopDataDirs();
    const lastVerPath = join(localDir, 'Last Version');
    if (existsSync(lastVerPath)) {
      const raw = readFileSync(lastVerPath, 'utf8').trim();
      if (raw && raw.length <= 48) return raw;
    }
  } catch { /* fallback */ }
  return OFFICIAL_DESKTOP_VERSION;
}

export function normalizeConnectionSource(value, fallback = 'auto') {
  const v = String(value ?? '').trim().toLowerCase();
  if (CONNECTION_SOURCES.includes(v)) return v;
  return CONNECTION_SOURCES.includes(fallback) ? fallback : 'auto';
}

function desktopExeCandidates(customPath = '') {
  const out = [];
  const custom = String(customPath || process.env.FS_DESKTOP_APP_PATH || '').trim();
  if (custom) out.push(custom);

  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    out.push(
      join(local, 'FranceStudent IA', 'francestudent-gpt.exe'),
      join(local, 'FranceStudent GPT', 'francestudent-gpt.exe'),
      join(local, 'Programs', 'FranceStudent IA', 'francestudent-gpt.exe'),
      join(local, 'Programs', 'FranceStudent GPT', 'francestudent-gpt.exe'),
      join(pf, 'FranceStudent IA', 'francestudent-gpt.exe'),
    );
  } else if (process.platform === 'darwin') {
    out.push(
      '/Applications/FranceStudent IA.app',
      '/Applications/FranceStudent GPT.app',
      join(homedir(), 'Applications', 'FranceStudent IA.app'),
    );
  } else {
    out.push(
      '/usr/bin/francestudent-gpt',
      join(homedir(), '.local', 'bin', 'francestudent-gpt'),
    );
  }
  return [...new Set(out)];
}

export function getOfficialDesktopDataDirs() {
  if (process.platform === 'win32') {
    const roaming = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
    const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    return {
      roamingDir: join(roaming, 'org.francestudent.gpt'),
      localDir: join(local, 'org.francestudent.gpt'),
      deviceIdPath: join(roaming, 'org.francestudent.gpt', 'device-id'),
    };
  }
  if (process.platform === 'darwin') {
    const base = join(homedir(), 'Library', 'Application Support', 'org.francestudent.gpt');
    return { roamingDir: base, localDir: base, deviceIdPath: join(base, 'device-id') };
  }
  const base = join(homedir(), '.config', 'org.francestudent.gpt');
  return { roamingDir: base, localDir: base, deviceIdPath: join(base, 'device-id') };
}

export function readOfficialDesktopDeviceId() {
  try {
    const { deviceIdPath } = getOfficialDesktopDataDirs();
    if (!existsSync(deviceIdPath)) return '';
    const raw = readFileSync(deviceIdPath, 'utf8').trim();
    if (!raw || raw.length > 128) return '';
    return raw;
  } catch {
    return '';
  }
}

export function findOfficialDesktopExecutable(state = null) {
  const candidates = desktopExeCandidates(state?.desktopAppPath || '');
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return '';
}

export async function isOfficialDesktopRunning({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - runningCache.at < RUNNING_CACHE_TTL_MS) {
    return { running: runningCache.value, pid: runningCache.pid };
  }
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'tasklist.exe',
        ['/FI', 'IMAGENAME eq francestudent-gpt.exe', '/FO', 'CSV', '/NH'],
        { timeout: 3000, windowsHide: true },
      );
      const line = String(stdout || '').trim().split(/\r?\n/).find((l) => /francestudent-gpt\.exe/i.test(l));
      if (line) {
        const cols = line.split('","').map((c) => c.replace(/^"|"$/g, ''));
        const pid = Number(cols[1]) || null;
        runningCache = { at: now, value: true, pid };
        return { running: true, pid };
      }
      runningCache = { at: now, value: false, pid: null };
      return { running: false, pid: null };
    }
    const { stdout } = await execFileAsync('pgrep', ['-f', 'francestudent-gpt'], { timeout: 2500 });
    const pid = Number(String(stdout || '').trim().split(/\r?\n/)[0]) || null;
    runningCache = { at: now, value: Boolean(pid), pid };
    return { running: Boolean(pid), pid };
  } catch {
    runningCache = { at: now, value: false, pid: null };
    return { running: false, pid: null };
  }
}

export function resolveEffectiveConnectionSource(state = null, { installed = false, deviceId = '' } = {}) {
  const configured = normalizeConnectionSource(state?.connectionSource, 'auto');
  if (configured === 'web') return 'web';
  if (configured === 'app') return 'app';
  // auto: prefer official desktop identity whenever the official app or its device-id is present
  return (installed || Boolean(deviceId)) ? 'app' : 'web';
}

export async function detectOfficialDesktopApp(state = null, { force = false } = {}) {
  const exePath = findOfficialDesktopExecutable(state);
  const dirs = getOfficialDesktopDataDirs();
  const deviceId = readOfficialDesktopDeviceId();
  const proc = await isOfficialDesktopRunning({ force });
  const installed = Boolean(exePath);
  const dataPresent = existsSync(dirs.roamingDir) || existsSync(dirs.localDir);
  const hasWindowState = existsSync(join(dirs.roamingDir, '.window-state.json'));
  const detectedVersion = readOfficialDesktopVersion();
  const configuredSource = normalizeConnectionSource(state?.connectionSource, 'auto');
  const effectiveSource = resolveEffectiveConnectionSource(state, { installed, deviceId });

  return {
    installed,
    running: proc.running,
    pid: proc.pid,
    exePath: exePath || null,
    dataPresent,
    hasWindowState,
    deviceIdSynced: Boolean(deviceId),
    deviceIdPreview: deviceId ? `${deviceId.slice(0, 8)}…` : null,
    readyForAutoSync: Boolean(installed && deviceId),
    version: detectedVersion,
    configuredSource,
    effectiveSource,
    label: effectiveSource === 'app'
      ? (proc.running ? 'App officielle (active)' : 'App officielle (installée)')
      : 'Site Web (ia.francestudent.org)',
  };
}

export function buildClientIdentityHeaders(state = null, { forClientTools = false, fallbackDeviceId = '' } = {}) {
  const officialDeviceId = readOfficialDesktopDeviceId();
  const exePath = findOfficialDesktopExecutable(state);
  const effectiveSource = resolveEffectiveConnectionSource(state, {
    installed: Boolean(exePath),
    deviceId: officialDeviceId,
  });

  const deviceId = (effectiveSource === 'app' && officialDeviceId)
    ? officialDeviceId
    : (String(fallbackDeviceId || '').trim() || officialDeviceId || '');

  // Always send backend-accepted platform headers ('web_fs_ai' for auth/REST, 'cli' for clientTools)
  // while synchronizing the official Desktop App persistent device-id in App mode.
  return {
    source: effectiveSource,
    deviceId,
    headers: {
      'francestudent-client-platform': forClientTools ? 'cli' : 'web_fs_ai',
      'francestudent-client-version': forClientTools ? '3.0.0' : '74ea860',
      ...(deviceId ? { 'francestudent-device-id': deviceId } : {}),
    },
  };
}

export async function launchOrFocusDesktopApp(state = null, { openWebFallbackUrl = '' } = {}) {
  const exePath = findOfficialDesktopExecutable(state);
  if (!exePath) {
    if (openWebFallbackUrl) {
      openExternalUrl(openWebFallbackUrl);
      return { ok: true, mode: 'web-fallback', message: 'App officielle introuvable — ouvert sur ia.francestudent.org.' };
    }
    return { ok: false, error: 'Application officielle France Student introuvable sur ce PC.' };
  }

  const proc = await isOfficialDesktopRunning({ force: true });
  try {
    if (process.platform === 'win32') {
      if (proc.running) {
        // Focus existing window cleanly without spawning a duplicate instance
        const ps = `$p = Get-Process -Name 'francestudent-gpt' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);'; [W.U]::ShowWindow($p.MainWindowHandle, 9) | Out-Null; [W.U]::SetForegroundWindow($p.MainWindowHandle) | Out-Null; Write-Output 'FOCUSED' } else { Write-Output 'NO_WINDOW' }`;
        const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 4000, windowsHide: true });
        if (String(stdout || '').includes('FOCUSED')) {
          logEvent('info', 'desktop', 'app.focused', 'App France Student mise au premier plan.');
          return { ok: true, mode: 'focused', exePath, message: 'App France Student mise au premier plan.' };
        }
      }
      const child = spawn(exePath, [], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      runningCache = { at: Date.now(), value: true, pid: child.pid || null };
      logEvent('info', 'desktop', 'app.launched', 'App France Student lancée.', { exePath });
      return { ok: true, mode: 'launched', exePath, pid: child.pid, message: 'App France Student lancée.' };
    }

    if (process.platform === 'darwin') {
      const child = spawn('open', ['-a', exePath], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true, mode: 'launched', exePath, message: 'App France Student ouverte.' };
    }

    const child = spawn(exePath, [], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, mode: 'launched', exePath, message: 'App France Student lancée.' };
  } catch (err) {
    logEvent('error', 'desktop', 'app.launch_error', err.message);
    return { ok: false, error: err.message };
  }
}

export async function openChatInDesktopApp(chatId = '', state = null) {
  const safeId = String(chatId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const webUrl = safeId ? `https://ia.francestudent.org/chat/${safeId}` : 'https://ia.francestudent.org';
  const configured = normalizeConnectionSource(state?.connectionSource, 'auto');
  if (configured === 'web') {
    openExternalUrl(webUrl);
    return { ok: true, mode: 'web', url: webUrl, message: 'Ouvert sur ia.francestudent.org.' };
  }
  const exePath = findOfficialDesktopExecutable(state);
  if (exePath && !safeId) {
    return launchOrFocusDesktopApp(state, { openWebFallbackUrl: webUrl });
  }
  // When opening a specific chatId, focus the Desktop App if running OR open exact chat URL in browser
  if (safeId) {
    openExternalUrl(webUrl);
    return { ok: true, mode: 'web-chat', url: webUrl, message: 'Discussion ouverte sur France Student.' };
  }
  return launchOrFocusDesktopApp(state, { openWebFallbackUrl: webUrl });
}

export function openExternalUrl(url) {
  const raw = String(url || '').trim();
  let safeUrl;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    safeUrl = parsed.href;
  } catch {
    return false;
  }
  try {
    if (process.platform === 'win32') {
      // Launch directly via explorer.exe without cmd.exe shell parsing (prevents &, |, ^, % injection).
      const child = spawn('explorer.exe', [safeUrl], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [safeUrl], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [safeUrl], { detached: true, stdio: 'ignore' });
      child.unref();
    }
    return true;
  } catch {
    return false;
  }
}
