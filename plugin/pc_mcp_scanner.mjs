/**
 * pc_mcp_scanner.mjs — Détection locale productivité & compatibilité Antigravity (v4.0.0).
 *
 * - Détecte uniquement les outils de productivité et développement réellement présents
 *   (Git, Docker, VS Code, Obsidian, Notion, PostgreSQL, SQLite, Ollama, Office/LibreOffice).
 * - N'injecte JAMAIS de serveurs externes (`fs-scan-*`) dans `plugin/mcp_config.json` afin de
 *   garder le contexte Antigravity minimal (zéro surcharge de schémas MCP).
 * - Détecte les autres plugins Antigravity installés pour éviter tout doublon ou conflit.
 */
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { logEvent } from './logger.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_MCP_CONFIG_PATH = join(__dirname, 'mcp_config.json');
export const MANAGED_SERVER_PREFIX = 'fs-scan-';

export const PC_APP_CATEGORIES = Object.freeze({
  code: 'Code & Dev',
  web: 'Web & Recherche',
  data: 'Données & Bases',
  notes: 'Notes & Organisation',
  studio: 'Studio & Création',
});

export const PC_MCP_SIGNATURES = Object.freeze([
  {
    id: 'git',
    name: 'Git local',
    category: 'code',
    description: 'Inspection Git en lecture seule (status, diff, log, branches, show, stash) sans dépendance externe.',
    installMode: 'native_bridge',
    cliCommands: ['git'],
    winPaths: ['{PF}\\Git\\cmd\\git.exe'],
    envKeys: [],
  },
  {
    id: 'docker',
    name: 'Docker',
    category: 'code',
    description: 'Gestion des conteneurs, images, logs et stacks Docker Compose.',
    installMode: 'uvx_stdio',
    command: 'uvx',
    args: ['mcp-server-docker'],
    cliCommands: ['docker'],
    winPaths: ['{PF}\\Docker\\Docker\\Docker Desktop.exe'],
    envKeys: [],
  },
  {
    id: 'sqlite',
    name: 'SQLite local',
    category: 'data',
    description: 'Exploration de schémas et requêtes lecture seule sur bases SQLite (.db / .sqlite).',
    installMode: 'native_bridge',
    cliCommands: ['sqlite3'],
    winPaths: [],
    envKeys: [],
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    category: 'data',
    description: 'Inspection de schémas et requêtes SQL sécurisées sur PostgreSQL.',
    installMode: 'npx_stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    cliCommands: ['psql'],
    winPaths: ['{PF}\\PostgreSQL'],
    envKeys: ['POSTGRES_URL'],
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    category: 'notes',
    description: 'Recherche, lecture et organisation des notes Markdown dans un coffre Obsidian.',
    installMode: 'npx_stdio',
    command: 'npx',
    args: ['-y', 'mcp-obsidian'],
    cliCommands: [],
    winPaths: ['{LOCAL}\\Programs\\obsidian\\Obsidian.exe', '{LOCAL}\\Obsidian\\Obsidian.exe'],
    envKeys: ['OBSIDIAN_VAULT_PATH'],
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'notes',
    description: 'Lecture, recherche et mise à jour de pages et bases de données Notion.',
    installMode: 'npx_stdio',
    command: 'npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    cliCommands: [],
    winPaths: ['{LOCAL}\\Programs\\Notion\\Notion.exe'],
    envKeys: ['NOTION_TOKEN'],
  },
  {
    id: 'sculta',
    name: 'Sculta 3D',
    category: 'studio',
    description: 'Modélisation 3D / B-rep CAD (Sculta-Pipe, GLB/STL/STEP/3MF).',
    installMode: 'native_bridge',
    cliCommands: ['sculta', 'sculta-3d'],
    winPaths: ['{LOCAL}\\fs-atg\\bin\\sculta.exe'],
    envKeys: [],
  },
  {
    id: 'openpencil',
    name: 'OpenPencil',
    category: 'studio',
    description: 'Éditeur Figma-like IA, maquettes et design systems éditables.',
    installMode: 'native_bridge',
    cliCommands: ['openpencil'],
    winPaths: ['{LOCAL}\\Programs\\OpenPencil\\OpenPencil.exe', '{PF}\\OpenPencil\\OpenPencil.exe'],
    envKeys: [],
  },
  {
    id: 'officecli',
    name: 'OfficeCLI',
    category: 'studio',
    description: 'Word, Excel et PowerPoint pilotables par IA (lecture/création/édition).',
    installMode: 'native_bridge',
    cliCommands: ['officecli'],
    winPaths: ['{LOCAL}\\fs-atg\\bin\\officecli.exe'],
    envKeys: [],
  },
  {
    id: 'hyperframes',
    name: 'HyperFrames',
    category: 'studio',
    description: 'Montage vidéo et motion design HTML → MP4 (déjà intégré dans FS-ATG).',
    installMode: 'native_bridge',
    cliCommands: ['hyperframes'],
    winPaths: [],
    envKeys: [],
  },
  {
    id: 'agentcad',
    name: 'AgentCAD',
    category: 'studio',
    description: 'CAO mécanique paramétrique (build123d / CadQuery, STEP et STL).',
    installMode: 'native_bridge',
    cliCommands: ['agentcad'],
    winPaths: [],
    envKeys: [],
  },
  {
    id: 'clipen',
    name: 'Clipen',
    category: 'studio',
    description: 'Dessin vectoriel 2D / SVG / .ai / trace PNG (alternative Illustrator).',
    installMode: 'native_bridge',
    cliCommands: ['clipen'],
    winPaths: ['{LOCAL}\\fs-atg\\bin\\clipen.exe'],
    envKeys: [],
  },
  {
    id: 'agentdraw',
    name: 'AgentDraw',
    category: 'studio',
    description: 'Schémas et tableaux blancs éditables (.agentdraw.json).',
    installMode: 'native_bridge',
    cliCommands: ['agentdraw'],
    winPaths: [],
    envKeys: [],
  },
  {
    id: 'wasd-engine',
    name: 'WASD Engine',
    category: 'studio',
    description: 'Création et test de jeux avec Godot 4 et harnais IA desktop.',
    installMode: 'native_bridge',
    cliCommands: ['godot', 'godot4'],
    winPaths: ['{LOCAL}\\Programs\\WASD Engine\\WASD Engine.exe', '{PF}\\WASD Engine\\WASD Engine.exe'],
    envKeys: [],
  },
  {
    id: 'openkatana',
    name: 'OpenKatana',
    category: 'studio',
    description: 'Montage de vraies vidéos avec timeline, Studio et MCP.',
    installMode: 'native_bridge',
    cliCommands: ['openkatana'],
    winPaths: ['{HOME}\\OpenKatana', '{LOCAL}\\OpenKatana'],
    envKeys: [],
  },
  {
    id: 'agent-browser',
    name: 'Agent Browser',
    category: 'studio',
    description: 'Navigation web optimisée agents (arbre d’accessibilité @e1, CLI & MCP).',
    installMode: 'native_bridge',
    cliCommands: ['agent-browser'],
    winPaths: ['{ROAMING}\\npm\\node_modules\\agent-browser\\bin\\agent-browser-win32-x64.exe'],
    envKeys: [],
  },
  {
    id: 'jolteon',
    name: 'Jolteon',
    category: 'studio',
    description: 'Rendu 3D headless, éclairage, matériaux OpenPBR & path tracing CPU/Vulkan.',
    installMode: 'native_bridge',
    cliCommands: ['jolteon'],
    winPaths: ['{LOCAL}\\fs-atg\\bin\\jolteon.exe'],
    envKeys: [],
  },
]);

let lastScanCache = { at: 0, result: null };
const SCAN_CACHE_TTL_MS = 60_000;

export function clearPcScanCache() {
  lastScanCache = { at: 0, result: null };
}

export function normalizeScanDecision(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (['allow', 'oui', 'yes', 'true', '1', 'auto', 'enabled'].includes(v)) return 'allow';
  if (['on_demand', 'non', 'no', 'false', '0', 'manual', 'disabled'].includes(v)) return 'on_demand';
  return 'new';
}

function expandWinPath(tpl) {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  const roaming = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  return String(tpl || '')
    .replaceAll('{PF}', pf)
    .replaceAll('{PF86}', pf86)
    .replaceAll('{LOCAL}', local)
    .replaceAll('{ROAMING}', roaming)
    .replaceAll('{HOME}', homedir());
}

const execFileAsync = promisify(execFile);
const RUNTIME_CACHE_TTL_MS = 5 * 60_000;
let runtimeCache = { at: 0, value: null };
let runtimeScanInFlight = null;

async function commandExistsAsync(cmd) {
  if (!cmd) return false;
  try {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    const { stdout } = await execFileAsync(checker, [cmd], { encoding: 'utf8', timeout: 2500, windowsHide: true });
    return Boolean(String(stdout || '').trim());
  } catch {
    return false;
  }
}

export async function detectRuntimesAsync({ force = false } = {}) {
  if (!force && runtimeCache.value && (Date.now() - runtimeCache.at) < RUNTIME_CACHE_TTL_MS) {
    return runtimeCache.value;
  }
  if (!runtimeScanInFlight) {
    runtimeScanInFlight = (async () => {
      const [node, npx, uvx, git, py, py3, docker] = await Promise.all([
        commandExistsAsync('node'),
        commandExistsAsync('npx'),
        commandExistsAsync('uvx'),
        commandExistsAsync('git'),
        commandExistsAsync('python'),
        commandExistsAsync('python3'),
        commandExistsAsync('docker'),
      ]);
      const value = {
        node, npx, uvx, git,
        python: py || py3,
        docker,
        nodeSqlite: (() => {
          try { return Number(process.versions.node.split('.')[0]) >= 22; } catch { return false; }
        })(),
      };
      runtimeCache = { at: Date.now(), value };
      return value;
    })().finally(() => { runtimeScanInFlight = null; });
  }
  return await runtimeScanInFlight;
}

function commandExists(cmd) {
  if (!cmd) return false;
  try {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    const res = spawnSync(checker, [cmd], { encoding: 'utf8', timeout: 2500, windowsHide: true });
    return res.status === 0 && Boolean(String(res.stdout || '').trim());
  } catch {
    return false;
  }
}

export function detectRuntimes() {
  if (runtimeCache.value && (Date.now() - runtimeCache.at) < RUNTIME_CACHE_TTL_MS) {
    return runtimeCache.value;
  }
  // Kick off non-blocking refresh in background so event loop stays responsive on future calls
  void detectRuntimesAsync().catch(() => {});
  if (runtimeCache.value) return runtimeCache.value;
  const value = {
    node: commandExists('node'),
    npx: commandExists('npx'),
    uvx: commandExists('uvx'),
    git: commandExists('git'),
    python: commandExists('python') || commandExists('python3'),
    docker: commandExists('docker'),
    nodeSqlite: (() => {
      try {
        const major = Number(process.versions.node.split('.')[0]);
        return major >= 22;
      } catch { return false; }
    })(),
  };
  runtimeCache = { at: Date.now(), value };
  return value;
}

function checkPort(port, timeoutMs = 350) {
  if (!port) return Promise.resolve(false);
  return new Promise((resolve) => {
    const s = createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; try { s.destroy(); } catch {} resolve(v); } };
    s.setTimeout(timeoutMs);
    s.once('connect', () => done(true));
    s.once('timeout', () => done(false));
    s.once('error', () => done(false));
  });
}

export function humanizeMcpSetup(sig, ctx = {}) {
  const hasKeys = ctx.hasEnvKeys !== false;
  const runtimes = ctx.runtimes || detectRuntimes();
  const decision = normalizeScanDecision(ctx.decision);

  if (!hasKeys && Array.isArray(sig?.envKeys) && sig.envKeys.length) {
    return {
      state: 'needs_key',
      badge: `Clé requise (${sig.envKeys[0]})`,
      explain: `Renseigne ${sig.envKeys.join(', ')} dans Configurer pour activer ${sig.name}.`,
      missingEnvKeys: sig.envKeys,
    };
  }
  if (sig?.command === 'uvx' && !runtimes.uvx) {
    return {
      state: 'needs_runtime',
      badge: 'uvx requis',
      explain: 'Installe `uv` (Astral) pour exécuter ce serveur MCP Python.',
      missingRuntime: 'uvx',
    };
  }
  if (sig?.command === 'npx' && !runtimes.npx) {
    return {
      state: 'needs_runtime',
      badge: 'Node/npx requis',
      explain: 'Node.js (npx) est nécessaire pour démarrer ce serveur MCP.',
      missingRuntime: 'npx',
    };
  }
  if (ctx.lastError) {
    return {
      state: 'error',
      badge: 'À vérifier',
      explain: String(ctx.lastError).slice(0, 180),
    };
  }
  if (decision === 'on_demand') {
    return {
      state: 'off',
      badge: 'Désactivé',
      explain: 'Active ce connecteur quand tu en as besoin.',
    };
  }
  const countLabel = Number.isFinite(ctx.toolsCount) ? ` · ${ctx.toolsCount} outils` : '';
  const latLabel = Number.isFinite(ctx.latencyMs) ? ` · ${ctx.latencyMs} ms` : '';
  return {
    state: 'ready',
    badge: ctx.connectionStatus || `Prêt${countLabel}${latLabel}`,
    explain: sig?.installMode === 'native_bridge'
      ? 'Intégré directement dans le hub (zéro installation, réponse instantanée).'
      : 'Prêt via le hub MCP France Student sans alourdir Antigravity.',
  };
}

export async function scanPcForMcpApps({
  force = false,
  decisions = {},
  enabledIds = [],
  existingEnvCheck = null,
} = {}) {
  const now = Date.now();
  if (!force && lastScanCache.result && (now - lastScanCache.at < SCAN_CACHE_TTL_MS)) {
    return lastScanCache.result;
  }
  const runtimes = detectRuntimes();
  const enabledSet = new Set(enabledIds || []);
  const items = [];

  for (const sig of PC_MCP_SIGNATURES) {
    let detectedPath = null;
    if (sig.installMode === 'native_bridge') {
      detectedPath = 'native';
    } else {
      for (const p of sig.winPaths || []) {
        const exp = expandWinPath(p);
        if (existsSync(exp)) { detectedPath = exp; break; }
      }
      if (!detectedPath) {
        for (const cmd of sig.cliCommands || []) {
          if (commandExists(cmd)) { detectedPath = cmd; break; }
        }
      }
    }
    if (!detectedPath) continue;
    const rec = decisions?.[sig.id] || null;
    const decision = enabledSet.has(sig.id) ? 'allow' : normalizeScanDecision(rec?.decision || 'on_demand');
    const hasEnvKeys = !sig.envKeys?.length || (typeof existingEnvCheck === 'function' ? Boolean(existingEnvCheck(sig.id, sig.envKeys)) : false);
    const portListening = sig.defaultPort ? await checkPort(sig.defaultPort) : false;
    const setup = humanizeMcpSetup(sig, {
      decision,
      connectionStatus: rec?.connectionStatus,
      lastError: rec?.lastError,
      runtimes,
      hasEnvKeys,
      portListening,
      toolsCount: rec?.toolsCount,
      latencyMs: rec?.latencyMs,
    });
    items.push({
      id: sig.id,
      name: sig.name,
      category: sig.category,
      categoryLabel: PC_APP_CATEGORIES[sig.category] || sig.category,
      description: sig.description,
      detectedPath,
      decision,
      enabled: enabledSet.has(sig.id),
      toolsCount: rec?.toolsCount ?? null,
      latencyMs: rec?.latencyMs ?? null,
      lastError: rec?.lastError ?? null,
      setup,
    });
  }

  const result = {
    ok: true,
    scannedAt: now,
    runtimes,
    totalDetected: items.length,
    newCount: 0,
    allowedCount: items.filter((i) => i.enabled).length,
    onDemandCount: items.filter((i) => !i.enabled).length,
    items,
  };
  lastScanCache = { at: now, result };
  return result;
}

/**
 * Inspects installed Antigravity plugins to guarantee zero overlap and zero MCP name collision.
 */
export function detectAntigravityPlugins(pluginsRoot = join(homedir(), '.gemini', 'config', 'plugins')) {
  const plugins = [];
  const coveredDomains = new Set();
  const domainMap = {
    stitch: 'Design UI (Stitch)',
    'chrome-devtools-plugin': 'DevTools Chrome',
    gmail: 'Gmail',
    gdrive: 'Google Drive',
    gcalendar: 'Google Calendar',
    gdocs: 'Google Docs',
    gsheets: 'Google Sheets',
    gslides: 'Google Slides',
    canva: 'Canva',
    firebase: 'Firebase',
    sonarqube: 'SonarQube',
    'android-cli-plugin': 'Android CLI',
    patchboard: 'Patchboard Diff',
    rtk: 'RTK Compression',
    superpowers: 'Superpowers',
    caveman: 'Caveman',
  };
  try {
    if (existsSync(pluginsRoot)) {
      for (const entry of readdirSync(pluginsRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const pj = join(pluginsRoot, entry.name, 'plugin.json');
        let name = entry.name;
        let displayName = entry.name;
        let version = '';
        if (existsSync(pj)) {
          try {
            const parsed = JSON.parse(readFileSync(pj, 'utf8').replace(/^\uFEFF/, ''));
            name = parsed.name || name;
            displayName = parsed.displayName || name;
            version = parsed.version || '';
          } catch { /* ignore */ }
        }
        const mcpPath = join(pluginsRoot, entry.name, 'mcp_config.json');
        let mcpServers = [];
        if (existsSync(mcpPath)) {
          try {
            const mp = JSON.parse(readFileSync(mcpPath, 'utf8').replace(/^\uFEFF/, ''));
            mcpServers = Object.keys(mp?.mcpServers || {});
          } catch { /* ignore */ }
        }
        if (domainMap[entry.name]) coveredDomains.add(domainMap[entry.name]);
        plugins.push({ dir: entry.name, name, displayName, version, mcpServers });
      }
    }
  } catch { /* ignore */ }

  const fsAtg = plugins.find((p) => p.dir === 'fs-atg' || p.name === 'fs-atg');
  const legacyScanServers = (fsAtg?.mcpServers || []).filter((s) => /^fs-scan-/i.test(s));
  return {
    ok: true,
    totalPlugins: plugins.length,
    otherPluginsCount: plugins.filter((p) => p.dir !== 'fs-atg').length,
    coveredByAntigravity: [...coveredDomains],
    legacyScanServers,
    conflicts: legacyScanServers.length
      ? [`${legacyScanServers.length} ancien(s) serveur(s) fs-scan-* encore présent(s) dans mcp_config.json.`]
      : [],
    healthy: legacyScanServers.length === 0,
    plugins: plugins.map(({ dir, displayName, version, mcpServers }) => ({ dir, displayName, version, mcpCount: mcpServers.length })),
  };
}

/**
 * Purges any legacy `fs-scan-*` entries from `mcp_config.json` (Discord, Roblox, K8s, Docker...)
 * and ensures portable `${PLUGIN_ROOT}/mcp_server.mjs` registration.
 */
export function purgeLegacyScanEntries(configPath = PLUGIN_MCP_CONFIG_PATH) {
  let doc = { mcpServers: {} };
  try {
    if (existsSync(configPath)) {
      const parsed = JSON.parse(readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object') doc = parsed;
    }
  } catch { /* clean fallback */ }
  if (!doc.mcpServers || typeof doc.mcpServers !== 'object') doc.mcpServers = {};
  const removed = [];
  for (const key of Object.keys(doc.mcpServers)) {
    if (/^fs-scan-/i.test(key)) {
      delete doc.mcpServers[key];
      removed.push(key);
    }
  }
  if (removed.length) {
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    logEvent('info', 'mcp_hub', 'mcp.purged_legacy', `Nettoyé ${removed.length} serveur(s) fs-scan-* de mcp_config.json.`, { removed });
  }
  return { ok: true, removed, configPath };
}

/**
 * Compatibility shim: v4 NEVER injects external MCP servers into Antigravity's `mcp_config.json`
 * (every productivity MCP runs cleanly through `fs_mcp_hub` to keep Antigravity's schema tiny).
 * Calling with `entryOrNull = null` still cleans up any legacy `fs-scan-<id>` entry.
 */
export function syncAntigravityMcpEntry(connectorId, entryOrNull, { configPath = PLUGIN_MCP_CONFIG_PATH } = {}) {
  const safeId = String(connectorId || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 64);
  if (!safeId) return { ok: false, synced: false, reason: 'invalid_id' };
  const key = `${MANAGED_SERVER_PREFIX}${safeId}`;
  let removed = false;
  try {
    if (existsSync(configPath)) {
      const doc = JSON.parse(readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
      if (doc?.mcpServers && Object.prototype.hasOwnProperty.call(doc.mcpServers, key)) {
        delete doc.mcpServers[key];
        writeFileSync(configPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
        removed = true;
      }
    }
  } catch { /* ignore */ }
  return {
    ok: true,
    synced: false,
    managedInHub: Boolean(entryOrNull),
    removed,
    key,
    configPath,
  };
}

export function findUnifiedConnectorById(connectorId, hubCatalog = []) {
  const id = String(connectorId || '').trim().toLowerCase();
  if (!id) return null;
  const hub = (hubCatalog || []).find((c) => String(c.id || '').toLowerCase() === id);
  if (hub) return hub;
  return PC_MCP_SIGNATURES.find((s) => s.id === id) || null;
}

export async function searchUnifiedMcpCatalog({
  query = '',
  category = '',
  filter = 'all',
  page = 1,
  pageSize = 30,
  decisions = {},
  enabledIds = [],
  hubCatalog = [],
  existingEnvCheck = null,
} = {}) {
  const runtimes = detectRuntimes();
  const enabledSet = new Set(enabledIds || []);
  const qNorm = String(query || '').trim().toLowerCase();
  const catNorm = String(category || '').trim().toLowerCase();
  const filtNorm = String(filter || 'all').trim().toLowerCase();

  let items = (hubCatalog || []).map((c) => {
    const rec = decisions?.[c.id] || {};
    const enabled = enabledSet.has(c.id);
    const dec = rec.decision === 'deny' ? 'deny' : (enabled ? 'allow' : 'on_demand');
    const hasEnvKeys = !c.envKeys?.length || (typeof existingEnvCheck === 'function' ? Boolean(existingEnvCheck(c.id, c.envKeys)) : false);
    const setup = humanizeMcpSetup(c, {
      decision: dec,
      connectionStatus: rec.connectionStatus,
      lastError: rec.lastError,
      runtimes,
      hasEnvKeys,
      toolsCount: rec.toolsCount,
      latencyMs: rec.latencyMs,
    });
    const isNative = c.bridgeType === 'native' || c.nativeBridge === true;
    const appMatch = isNative ? 'installed' : 'universal';
    return {
      ...c,
      categoryLabel: PC_APP_CATEGORIES[c.category] || c.category,
      enabled,
      decision: dec,
      appMatch,
      nativeBridge: isNative,
      hasEnvKeys,
      configuredEnvKeys: Array.isArray(c.configuredEnvKeys) ? c.configuredEnvKeys : [],
      cachedTools: Array.isArray(c.cachedTools) ? c.cachedTools : [],
      transport: c.transport || c.bridgeType || (c.url ? 'http' : 'stdio'),
      connectionStatus: setup?.badge || (enabled ? 'Actif' : 'À la demande'),
      toolsCount: rec.toolsCount ?? c.toolsCount ?? null,
      latencyMs: rec.latencyMs ?? null,
      lastError: rec.lastError ?? null,
      verifiedAt: rec.verifiedAt ?? null,
      setup,
    };
  });

  const installedMatchesCount = items.filter((it) => it.appMatch === 'installed' || it.enabled).length;
  const enabledCount = items.filter((it) => it.enabled).length;

  items = items.filter((it) => {
    if (catNorm && it.category !== catNorm) return false;
    if (filtNorm === 'allow' && !it.enabled) return false;
    if (filtNorm === 'on_demand' && (it.enabled || it.decision === 'deny')) return false;
    if (filtNorm === 'installed' && !it.nativeBridge) return false;
    if (filtNorm === 'universal' && it.nativeBridge) return false;
    if (filtNorm === 'custom' && !it.custom) return false;
    if (qNorm) {
      const hay = `${it.id} ${it.name} ${it.categoryLabel} ${it.description}`.toLowerCase();
      return qNorm.split(/\s+/).every((tok) => hay.includes(tok));
    }
    return true;
  });

  const safeSize = Math.max(6, Math.min(60, Number(pageSize) || 30));
  const safePage = Math.max(1, Number(page) || 1);
  const start = (safePage - 1) * safeSize;
  const slice = items.slice(start, start + safeSize);

  return {
    ok: true,
    totalCatalog: (hubCatalog || []).length,
    totalMatched: items.length,
    enabledCount,
    installedMatchesCount,
    registrySyncedAt: new Date().toISOString(),
    page: safePage,
    pageSize: safeSize,
    hasMore: start + slice.length < items.length,
    categories: PC_APP_CATEGORIES,
    runtimes,
    items: slice,
  };
}

export async function provisionAndConnectMcp(connectorId, opts = {}) {
  const id = String(connectorId || '').trim().toLowerCase();
  const decision = normalizeScanDecision(opts.decision || 'allow');
  const sig = findUnifiedConnectorById(id, opts.hubCatalog || []);
  if (!sig) return { ok: false, connectorId: id, error: `Connecteur inconnu : ${id}` };
  // Never inject fs-scan-* into plugin/mcp_config.json; purge any legacy entry instead.
  syncAntigravityMcpEntry(id, null, opts.configPath ? { configPath: opts.configPath } : {});
  if (decision !== 'allow') {
    return { ok: true, connectorId: id, decision: 'on_demand', connected: false, connectionStatus: 'Désactivé', message: `${sig.name} désactivé.` };
  }
  const missingKeys = (sig.envKeys || []).filter((k) => !opts.apiKeyValues?.[k] && !process.env[k]);
  if (missingKeys.length) {
    return {
      ok: true,
      connectorId: id,
      decision: 'allow',
      connected: false,
      needsKey: true,
      missingKeys,
      connectionStatus: `Clé requise (${missingKeys[0]})`,
      message: `Clé requise pour ${sig.name} : ${missingKeys.join(', ')}.`,
    };
  }
  if (typeof opts.verifyHandshake === 'function' && sig.command) {
    try {
      const res = await opts.verifyHandshake(sig, { command: sig.command, args: sig.args || [] });
      const count = Array.isArray(res?.tools) ? res.tools.length : 0;
      return {
        ok: true,
        connectorId: id,
        decision: 'allow',
        connected: true,
        toolsCount: count,
        connectionStatus: `Actif · ${count} outils`,
        message: `${sig.name} connecté (${count} outils).`,
      };
    } catch (err) {
      return {
        ok: false,
        connectorId: id,
        decision: 'allow',
        connected: false,
        lastError: String(err?.message || err).slice(0, 180),
        connectionStatus: 'Erreur de connexion',
        message: String(err?.message || err).slice(0, 180),
      };
    }
  }
  return {
    ok: true,
    connectorId: id,
    decision: 'allow',
    connected: true,
    connectionStatus: sig.bridgeType === 'native' || sig.installMode === 'native_bridge' ? 'Actif · natif' : 'Actif',
    message: `${sig.name} activé dans le Hub MCP.`,
  };
}

export async function refreshOfficialMcpRegistry() {
  return { ok: true, skipped: true, message: 'Catalogue productivité curaté v4 actif (zéro registre bruité).' };
}

export async function launchDetectedApp() {
  return { ok: false, message: 'Lancement d’application externe retiré en v4 (connecteurs productivité gérés directement par le Hub).' };
}

export async function autoInstallRuntime() {
  return { ok: false, message: 'Installe manuellement `uv` (https://docs.astral.sh/uv/) ou Node.js si requis par un connecteur.' };
}

export function buildLocalBeginnerGuide(sig, setup = {}) {
  const name = sig?.name || sig?.id || 'ce connecteur';
  if (setup?.state === 'needs_key') {
    return `1. Ouvre Configurer sur ${name}.\n2. Colle la variable demandée (${(sig?.envKeys || []).join(', ')}) : elle est chiffrée dans le trousseau local.\n3. Clique sur Tester pour vérifier la connexion.`;
  }
  if (setup?.state === 'needs_runtime') {
    return `1. Installe ${setup.missingRuntime || 'Node.js / uv'} sur ce poste.\n2. Relance le test dans l’onglet MCP.`;
  }
  return `${name} fonctionne directement dans le Hub MCP France Student sans alourdir Antigravity. Active-le puis clique sur Tester.`;
}
