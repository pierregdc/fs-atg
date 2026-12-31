import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULTS_FILENAME = '.fsatg_defaults.json';
export const DEFAULTS_PATH = process.env.FS_ATG_DEFAULTS_PATH?.trim() || join(PLUGIN_DIR, DEFAULTS_FILENAME);

const SENSITIVE_NAME_RE = /(?:^|[\\/])(?:\.env(?:\.|$)|\.pypirc$|\.npmrc$|\.netrc$|id_rsa|id_ed25519|.*credential.*|.*secret.*|.*password.*|.*api[_-]?keys?.*|.*private[_-]?key.*)/i;

export function defaultSharedRoot(home = homedir()) {
  return join(home, 'Documents', 'FS-ATG-Shared');
}

function safeReadJson(filePath) {
  try {
    if (!existsSync(filePath)) return null;
    if (lstatSync(filePath).isSymbolicLink()) return null;
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, filePath);
}

function detectWinGetFfmpeg(name) {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return null;
  const base = join(
    process.env.LOCALAPPDATA,
    'Microsoft',
    'WinGet',
    'Packages',
    'Gyan.FFmpeg.Essentials_Microsoft.Winget.Source_8wekyb3d8bbwe',
  );
  try {
    const folders = readdirSync(base)
      .filter((x) => /^ffmpeg-[0-9.]+-essentials_build$/.test(x))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const folder of folders) {
      const exe = join(base, folder, 'bin', `${name}.exe`);
      if (existsSync(exe)) return exe;
    }
  } catch {}
  return null;
}

function detectBlenderExe() {
  if (process.platform !== 'win32') return null;
  const roots = [process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || ''].filter(Boolean);
  for (const r of roots) {
    const base = join(r, 'Blender Foundation');
    try {
      const dirs = readdirSync(base)
        .filter((x) => /^Blender\b/i.test(x))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
      for (const d of dirs) {
        const exe = join(base, d, 'blender.exe');
        if (existsSync(exe)) return exe;
      }
    } catch {}
  }
  return null;
}

function detectBoundSqlitePath(pluginDir) {
  const binding = safeReadJson(join(pluginDir, '.fsatg-sqlite', 'binding.json'));
  const boundRoot = typeof binding?.root === 'string' ? binding.root.trim() : '';
  if (!boundRoot) return null;
  const candidate = join(boundRoot, '.fsatg-local', 'fsatg.sqlite3');
  return candidate;
}

function uniqueNormalizedPaths(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const s = String(item || '').trim();
    if (!s || !isAbsolute(s)) continue;
    const norm = resolve(s);
    const key = process.platform === 'win32' ? norm.toLowerCase() : norm;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

// A bound database belongs to the project that created it.
export function scopeSqliteDefaults(env, workspaceRoot, pluginDir = PLUGIN_DIR) {
  const database = detectBoundSqlitePath(pluginDir);
  if (!database || !env.SQLITE_DB_PATH) return false;
  const canonical = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  if (canonical(database) !== canonical(env.SQLITE_DB_PATH)) return false;

  const folder = dirname(database);
  const matches = workspaceRoot && canonical(workspaceRoot) === canonical(dirname(folder));
  if (matches && existsSync(folder) && !lstatSync(folder).isSymbolicLink() && existsSync(database)) {
    const stat = lstatSync(database);
    if (stat.isFile() && stat.nlink === 1) return true;
  }
  delete env.SQLITE_DB_PATH;
  return false;
}

export function resolveLocalSqliteLauncher(pluginDir = PLUGIN_DIR) {
  const cliJs = join(pluginDir, '.fsatg-sqlite', 'node_modules', 'mcp-server-sqlite', 'dist', 'cli.js');
  if (existsSync(cliJs)) {
    return { command: process.execPath, args: [cliJs] };
  }
  return null;
}

/**
 * Loads existing `.fsatg_defaults.json` without creating or writing anything.
 */
export function loadFsAtgDefaults({ pluginDir = PLUGIN_DIR, defaultsPath } = {}) {
  const target = defaultsPath || (pluginDir === PLUGIN_DIR ? DEFAULTS_PATH : join(pluginDir, DEFAULTS_FILENAME));
  return safeReadJson(target);
}

/**
 * Idempotently creates the shared MCP workspace folder, default constants
 * (SQLITE_DB_PATH, OBSIDIAN_VAULT_PATH, outputs, canvas, detected binaries),
 * and `allowedRoots` for all current and future MCP servers.
 * Never overwrites user-edited values in `.fsatg_defaults.json`.
 */
export function ensureFsAtgDefaults({
  pluginDir = PLUGIN_DIR,
  defaultsPath,
  home = homedir(),
  sharedRoot: customSharedRoot,
  createDirs = true,
  persist = true,
} = {}) {
  const target = defaultsPath || (pluginDir === PLUGIN_DIR ? DEFAULTS_PATH : join(pluginDir, DEFAULTS_FILENAME));
  const existing = safeReadJson(target) || {};
  let changed = !existsSync(target);

  const sharedRoot = resolve(
    String(existing.sharedRoot || customSharedRoot || defaultSharedRoot(home)).trim(),
  );
  if (existing.sharedRoot !== sharedRoot) changed = true;

  const subdirs = {
    data: join(sharedRoot, 'data'),
    outputs: join(sharedRoot, 'outputs'),
    vault: join(sharedRoot, 'vault'),
    canvas: join(sharedRoot, 'canvas'),
  };

  if (createDirs) {
    for (const dir of [sharedRoot, ...Object.values(subdirs)]) {
      mkdirSync(dir, { recursive: true });
    }
  }

  const prevConstants = existing.constants && typeof existing.constants === 'object' && !Array.isArray(existing.constants)
    ? { ...existing.constants }
    : {};

  const detectedFfmpeg = detectWinGetFfmpeg('ffmpeg');
  const detectedFfprobe = detectWinGetFfmpeg('ffprobe');
  const detectedBlender = detectBlenderExe();
  const boundSqlite = detectBoundSqlitePath(pluginDir);

  const suggestedConstants = {
    FS_ATG_SHARED_ROOT: sharedRoot,
    FS_ATG_OUTPUT_DIR: subdirs.outputs,
    FS_ATG_CANVAS_DIR: subdirs.canvas,
    SQLITE_DB_PATH: boundSqlite || join(subdirs.data, 'fsatg.sqlite3'),
    OBSIDIAN_VAULT_PATH: subdirs.vault,
    ...(detectedFfmpeg ? { FFMPEG_PATH: detectedFfmpeg } : {}),
    ...(detectedFfprobe ? { FFPROBE_PATH: detectedFfprobe } : {}),
    ...(detectedBlender ? { BLENDER_PATH: detectedBlender } : {}),
  };

  const constants = { ...prevConstants };
  for (const [k, v] of Object.entries(suggestedConstants)) {
    if (!String(constants[k] ?? '').trim()) {
      constants[k] = v;
      changed = true;
    }
  }

  // Ensure parent dir of SQLITE_DB_PATH exists (and touch file if absent so MCP servers see it immediately).
  const dbPath = String(constants.SQLITE_DB_PATH || '').trim();
  if (createDirs && dbPath && dbPath !== boundSqlite && isAbsolute(dbPath)) {
    mkdirSync(dirname(dbPath), { recursive: true });
    if (!existsSync(dbPath)) {
      writeFileSync(dbPath, Buffer.alloc(0));
    }
  }

  const prevAllowed = Array.isArray(existing.allowedRoots) ? existing.allowedRoots : [];
  const allowedRoots = uniqueNormalizedPaths([sharedRoot, ...prevAllowed]);
  if (JSON.stringify(prevAllowed) !== JSON.stringify(allowedRoots)) changed = true;

  const optionalSecrets = Array.isArray(existing.optionalSecrets)
    ? existing.optionalSecrets
    : ['DISCORD_TOKEN', 'FIRECRAWL_API_KEY', 'GITHUB_PERSONAL_ACCESS_TOKEN', 'FIGMA_API_KEY', 'BRAVE_API_KEY', 'TAVILY_API_KEY', 'EXA_API_KEY'];

  const config = {
    version: 1,
    _comment: 'Configuration modifiable librement. Ne sera jamais écrasée lors des mises à jour. Les variables d’environnement et le trousseau Windows restent prioritaires.',
    sharedRoot,
    allowedRoots,
    constants,
    optionalSecrets,
    updatedAt: changed ? new Date().toISOString() : (existing.updatedAt || new Date().toISOString()),
  };

  if (persist && changed) {
    writeJsonAtomic(target, config);
  }

  return config;
}

/**
 * Returns default env vars from `.fsatg_defaults.json`, without overwriting
 * keys already set in `baseEnv`.
 */
export function getDefaultEnv({ pluginDir = PLUGIN_DIR, defaultsPath, baseEnv = {} } = {}) {
  const cfg = loadFsAtgDefaults({ pluginDir, defaultsPath }) || ensureFsAtgDefaults({ pluginDir, defaultsPath, createDirs: false, persist: false });
  const out = {};
  for (const [k, v] of Object.entries(cfg.constants || {})) {
    const val = String(v ?? '').trim();
    if (!val) continue;
    if (!String(baseEnv[k] ?? '').trim()) {
      out[k] = val;
    }
  }
  return out;
}

/**
 * Returns normalized list of shared roots accessible to MCP tools.
 */
export function getAllowedRoots({ pluginDir = PLUGIN_DIR, defaultsPath } = {}) {
  const cfg = loadFsAtgDefaults({ pluginDir, defaultsPath });
  if (!cfg) return [];
  return uniqueNormalizedPaths([cfg.sharedRoot, ...(Array.isArray(cfg.allowedRoots) ? cfg.allowedRoots : [])]);
}

function isInsideRoot(targetReal, rootReal) {
  const rel = relative(rootReal, targetReal);
  return rel === '' || (!rel.startsWith('..') && rel !== '..' && !isAbsolute(rel) && !rel.startsWith(`..${sep}`));
}

/**
 * Checks whether `candidatePath` resolves inside one of the configured `allowedRoots`
 * (and is not a sensitive secret file). Returns the matched root or null.
 */
export function matchAllowedRoot(candidatePath, { pluginDir = PLUGIN_DIR, defaultsPath } = {}) {
  const raw = String(candidatePath || '').trim();
  if (!raw || !isAbsolute(raw)) return null;
  if (SENSITIVE_NAME_RE.test(raw)) return null;
  const roots = getAllowedRoots({ pluginDir, defaultsPath });
  if (!roots.length) return null;

  const abs = resolve(raw);
  let targetReal = abs;
  try {
    targetReal = existsSync(abs) ? realpathSync(abs) : join(realpathSync(dirname(abs)), abs.slice(dirname(abs).length));
  } catch {
    // Walk up until an existing parent is found to still guard against symlink escapes.
    let probe = abs;
    const suffix = [];
    for (let i = 0; i < 32; i++) {
      if (existsSync(probe)) {
        try {
          targetReal = join(realpathSync(probe), ...suffix.reverse());
        } catch {
          return null;
        }
        break;
      }
      const parent = dirname(probe);
      if (parent === probe) break;
      suffix.push(probe.slice(parent.length).replace(/^[\\/]+/, ''));
      probe = parent;
    }
  }
  if (SENSITIVE_NAME_RE.test(targetReal)) return null;

  for (const root of roots) {
    let rootReal = root;
    try {
      if (existsSync(root)) rootReal = realpathSync(root);
    } catch {
      continue;
    }
    if (isInsideRoot(targetReal, rootReal)) return root;
  }
  return null;
}

export function inspectFsAtgEnvironment({ pluginDir = PLUGIN_DIR, defaultsPath } = {}) {
  const cfg = loadFsAtgDefaults({ pluginDir, defaultsPath }) || ensureFsAtgDefaults({ pluginDir, defaultsPath, createDirs: false, persist: false });
  const constants = cfg.constants || {};
  const checkPath = (p) => {
    const raw = String(p || '').trim();
    if (!raw) return { path: '', exists: false };
    return { path: raw, exists: existsSync(raw) };
  };
  return {
    ok: true,
    sharedRoot: cfg.sharedRoot,
    allowedRoots: uniqueNormalizedPaths([cfg.sharedRoot, ...(Array.isArray(cfg.allowedRoots) ? cfg.allowedRoots : [])]),
    constants,
    detected: {
      sqliteDb: checkPath(constants.SQLITE_DB_PATH),
      obsidianVault: checkPath(constants.OBSIDIAN_VAULT_PATH),
      outputDir: checkPath(constants.FS_ATG_OUTPUT_DIR),
      canvasDir: checkPath(constants.FS_ATG_CANVAS_DIR),
      ffmpeg: checkPath(constants.FFMPEG_PATH || detectWinGetFfmpeg('ffmpeg')),
      blender: checkPath(constants.BLENDER_PATH || detectBlenderExe()),
    },
    updatedAt: cfg.updatedAt || null,
  };
}

export function updateFsAtgDefaults(patch = {}, { pluginDir = PLUGIN_DIR, defaultsPath } = {}) {
  const target = defaultsPath || (pluginDir === PLUGIN_DIR ? DEFAULTS_PATH : join(pluginDir, DEFAULTS_FILENAME));
  const current = ensureFsAtgDefaults({ pluginDir, defaultsPath: target, createDirs: true, persist: true });
  let roots = [...(current.allowedRoots || [])];

  if (typeof patch.addRoot === 'string' && patch.addRoot.trim()) {
    const candidate = patch.addRoot.trim();
    if (!isAbsolute(candidate)) throw new Error('Indique un chemin de dossier absolu (ex. C:\\Projets\\Data).');
    if (SENSITIVE_NAME_RE.test(candidate)) throw new Error('Ce chemin contient un motif sensible interdit.');
    roots.push(resolve(candidate));
  }
  if (typeof patch.removeRoot === 'string' && patch.removeRoot.trim()) {
    const rem = resolve(patch.removeRoot.trim());
    const remKey = process.platform === 'win32' ? rem.toLowerCase() : rem;
    const sharedKey = process.platform === 'win32' ? resolve(current.sharedRoot).toLowerCase() : resolve(current.sharedRoot);
    if (remKey === sharedKey) {
      throw new Error('Le dossier partagé principal FS-ATG-Shared ne peut pas être retiré.');
    }
    roots = roots.filter((r) => (process.platform === 'win32' ? resolve(r).toLowerCase() : resolve(r)) !== remKey);
  }
  if (Array.isArray(patch.allowedRoots)) {
    for (const r of patch.allowedRoots) {
      if (typeof r === 'string' && r.trim() && (!isAbsolute(r.trim()) || SENSITIVE_NAME_RE.test(r.trim()))) {
        throw new Error(`Chemin non autorisé : ${r}`);
      }
    }
    roots = [current.sharedRoot, ...patch.allowedRoots];
  }

  const nextConstants = { ...(current.constants || {}) };
  if (patch.constants && typeof patch.constants === 'object' && !Array.isArray(patch.constants)) {
    const editableKeys = new Set(['SQLITE_DB_PATH', 'OBSIDIAN_VAULT_PATH', 'FFMPEG_PATH', 'FFPROBE_PATH', 'BLENDER_PATH']);
    for (const [k, v] of Object.entries(patch.constants)) {
      if (!editableKeys.has(k)) continue;
      const s = String(v ?? '').trim();
      if (!s) delete nextConstants[k];
      else {
        if (!isAbsolute(s) || SENSITIVE_NAME_RE.test(s)) throw new Error(`Chemin invalide pour ${k}.`);
        nextConstants[k] = resolve(s);
      }
    }
  }

  const next = {
    ...current,
    allowedRoots: uniqueNormalizedPaths([current.sharedRoot, ...roots]),
    constants: nextConstants,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(target, next);
  return inspectFsAtgEnvironment({ pluginDir, defaultsPath: target });
}
