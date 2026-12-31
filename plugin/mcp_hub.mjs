/**
 * mcp_hub.mjs — Hub MCP Productivité v4.0.0 (France Student [ATG]).
 *
 * - 100 % axé productivité & développement (18 connecteurs curatés en 4 catégories : Code, Web, Données, Notes).
 * - Zéro connecteur jeu/loisir/social parasite (Discord, Roblox, Minecraft, Spotify, OBS… retirés).
 * - 4 ponts natifs instantanés zéro dépendance (`git`, `fetch`, `documents`, `sqlite`) + protocole MCP complet
 *   pour tous les serveurs externes `stdio`, `http` (Streamable HTTP) et `sse` :
 *   `ping`, `tools`, `call`, `resources`, `read_resource`, `prompts`, `verify_all`, `add_custom`, `remove_custom`.
 * - Zéro pollution de `plugin/mcp_config.json` : Antigravity ne charge qu'un seul outil `fs_mcp_hub`.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CREDENTIAL_TARGET, readCredential, writeCredential } from './credential_store.mjs';
import {
  addCloudMcpServer,
  buildFsCloudMcpPayload,
  CONNECTOR_VERSION,
  deleteCloudMcpServer,
  fetchCloudMcpServers,
  loadState,
  measureAntigravityFootprint,
  saveState,
  updateCloudMcpServer,
} from './fs_core.mjs';
import { executeGitAction } from './git_tools.mjs';
import { executeWebFetch } from './web_fetch.mjs';
import { executeDocRead } from './doc_tools.mjs';
import { assertSafeProcessArgs, resolveCmdExecution } from './process_runner.mjs';
import {
  STUDIO_IDS,
  STUDIO_NATIVE_TOOLS,
  STUDIO_REGISTRY,
  executeStudioTool,
  getStudioToolStatus,
} from './studio_tools.mjs';
import {
  clearPcScanCache,
  detectAntigravityPlugins,
  detectRuntimes,
  humanizeMcpSetup,
  normalizeScanDecision,
  provisionAndConnectMcp,
  purgeLegacyScanEntries,
  scanPcForMcpApps,
  searchUnifiedMcpCatalog,
  syncAntigravityMcpEntry,
} from './pc_mcp_scanner.mjs';
import { logEvent } from './logger.mjs';
import { safeChildEnv } from './tools_engine.mjs';
import { validatePublicHttpUrl } from './web_fetch.mjs';

const ALLOWED_STDIO_LAUNCHERS = new Set(['npx', 'uvx']);
const BLOCKED_STDIO_TARGETS = new Set([
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'fish',
  'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe',
  'node', 'node.exe', 'python', 'python3', 'python.exe', 'py',
  'perl', 'ruby', 'php', 'bun', 'deno', 'curl', 'wget', 'nc', 'netcat', 'ncat',
]);
const FORBIDDEN_STDIO_FLAGS = new Set([
  '-e', '-p', '-c', '--eval', '--print', '--call', '--command', '--shell', '--node-options',
]);
const FORBIDDEN_STDIO_FLAG_PREFIXES = [
  '-e=', '-p=', '-c=', '--eval=', '--print=', '--call=', '--command=', '--shell=', '--node-options=',
];
const SAFE_PACKAGE_NAME_RE = /^(@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._@-]*$/i;
const LAUNCHER_PRE_PACKAGE_FLAGS = new Set(['-y', '--yes', '-q', '--quiet', '--no-install', '--no']);

const PLAN_BLOCKED_HUB_ACTIONS = new Set([
  'configure', 'import_local', 'enable', 'disable',
  'add_custom', 'remove_custom', 'set_decision', 'install_connector',
  'ping', 'test', 'verify_all', 'tools', 'call', 'resources', 'read_resource', 'prompts',
  'cloud_add', 'cloud_update', 'cloud_delete', 'sync_to_fs',
]);

function resolveAllowedLocalHttpHosts(explicitHosts = []) {
  const fromEnv = String(process.env.FS_ATG_MCP_ALLOW_LOCAL_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const fromOpt = (Array.isArray(explicitHosts) ? explicitHosts : [])
    .map((h) => String(h || '').trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...fromEnv, ...fromOpt])];
}

export function validateStdioCommand(command, args = []) {
  if (typeof command !== 'string' || !command.trim()) {
    throw new Error('Commande MCP stdio invalide ou manquante.');
  }
  const cmd = command.trim();
  if (/[/\\\s\0;&|`$<>()]/.test(cmd)) {
    throw new Error(`Commande MCP stdio refusée (chemin arbitraire ou caractères interdits) : "${cmd}".`);
  }
  const base = cmd.toLowerCase();
  if (!ALLOWED_STDIO_LAUNCHERS.has(base)) {
    throw new Error(`Commande MCP stdio non autorisée : "${cmd}". Seuls les lanceurs approuvés (${[...ALLOWED_STDIO_LAUNCHERS].join(', ')}) sont autorisés.`);
  }
  if (!Array.isArray(args)) {
    throw new Error('Arguments MCP stdio invalides : un tableau de chaînes est requis.');
  }
  const cleanArgs = [];
  let targetPackage = null;
  for (const raw of args) {
    if (typeof raw !== 'string' || raw.includes('\0')) {
      throw new Error('Argument MCP stdio invalide.');
    }
    const arg = raw.trim();
    const lower = arg.toLowerCase();
    if (FORBIDDEN_STDIO_FLAGS.has(lower) || FORBIDDEN_STDIO_FLAG_PREFIXES.some((p) => lower.startsWith(p))) {
      throw new Error(`Flag MCP stdio interdit : "${arg}".`);
    }
    if (!targetPackage) {
      if (LAUNCHER_PRE_PACKAGE_FLAGS.has(lower)) {
        cleanArgs.push(arg);
        continue;
      }
      if (arg.startsWith('-')) {
        throw new Error(`Option de lanceur MCP stdio non autorisée avant le paquet : "${arg}".`);
      }
      if (/^(\/|\.\\|\.\.?\/|\\|file:|[a-z]:)/i.test(arg) || BLOCKED_STDIO_TARGETS.has(lower)) {
        throw new Error(`Cible MCP stdio interdite (shell, interpréteur ou chemin local) : "${arg}".`);
      }
      if (!SAFE_PACKAGE_NAME_RE.test(arg)) {
        throw new Error(`Nom de paquet MCP stdio invalide : "${arg}".`);
      }
      targetPackage = arg;
    }
    cleanArgs.push(arg);
  }
  if (!targetPackage) {
    throw new Error(`Paquet MCP requis pour le lanceur "${base}".`);
  }
  return { command: base, args: cleanArgs };
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const HUB_STATE_DIR = String(process.env.FS_ATG_STATE_DIR || '').trim() || join(__dirname, 'sidecars', 'fs_atg_panel');
export const MCP_HUB_CONFIG_PATH = join(HUB_STATE_DIR, '.fsatg_mcp_hub.json');
export const MCP_HUB_CACHE_PATH = join(HUB_STATE_DIR, '.fsatg_mcp_cache.json');
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export const MCP_HUB_ACTIONS = Object.freeze([
  'list', 'status', 'probe', 'compatibility', 'scan_pc', 'catalog_search',
  'enable', 'disable', 'configure', 'set_decision', 'install_connector',
  'add_custom', 'remove_custom', 'detect_local', 'import_local', 'export_config',
  'ping', 'test', 'verify_all', 'tools', 'call', 'resources', 'read_resource', 'prompts',
  'cloud_list', 'cloud_add', 'cloud_update', 'cloud_delete', 'sync_to_fs',
]);

export const MCP_HUB_CATEGORIES = Object.freeze({
  code: 'Code & Dev',
  web: 'Web & Recherche',
  data: 'Données & Bases',
  notes: 'Notes & Organisation',
  studio: 'Studio & Création',
});

export const DEFAULT_ENABLED_MCPS = Object.freeze([
  'git',
  'fetch',
  'documents',
  'sqlite',
  'context7',
  'sequential-thinking',
  ...STUDIO_IDS,
]);

/**
 * Curated productivity-only MCP connectors (18 verified tools across Code, Web, Data, Notes).
 * Zero gaming, social chat, entertainment, or duplicate Antigravity bloat.
 */
export const MCP_HUB_CATALOG = Object.freeze([
  // --- Code & Dev (5) ---
  {
    id: 'git',
    name: 'Git local',
    category: 'code',
    description: 'Inspecte status, diff, log, branches, show et stash en lecture seule (natif, instantané).',
    command: '',
    args: [],
    bridgeType: 'native',
    envKeys: [],
  },
  {
    id: 'context7',
    name: 'Context7 Docs',
    category: 'code',
    description: 'Documentation technique officielle et à jour des bibliothèques (React, Next, Node, Python…).',
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp'],
    bridgeType: 'stdio',
    repo: 'https://github.com/upstash/context7',
    envKeys: [],
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'code',
    description: 'Dépôts, issues, pull requests et recherche de code GitHub.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    bridgeType: 'stdio',
    repo: 'https://github.com/modelcontextprotocol/servers',
    envKeys: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
  },
  {
    id: 'filesystem',
    name: 'Filesystem MCP',
    category: 'code',
    description: 'Accès fichiers contrôlé sur des dossiers autorisés en dehors du workspace courant.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
    bridgeType: 'stdio',
    repo: 'https://github.com/modelcontextprotocol/servers',
    envKeys: [],
  },
  {
    id: 'docker',
    name: 'Docker',
    category: 'code',
    description: 'Gestion des conteneurs, images, logs et services Docker locaux.',
    command: 'uvx',
    args: ['mcp-server-docker'],
    bridgeType: 'stdio',
    repo: 'https://github.com/ckreiling/mcp-server-docker',
    envKeys: [],
  },

  // --- Web & Recherche (4) ---
  {
    id: 'fetch',
    name: 'Fetch Web',
    category: 'web',
    description: 'Lit n’importe quelle page web publique en Markdown propre avec protection SSRF (natif, instantané).',
    command: '',
    args: [],
    bridgeType: 'native',
    envKeys: [],
  },
  {
    id: 'playwright',
    name: 'Playwright',
    category: 'web',
    description: 'Automatisation navigateur, captures et vérifications E2E d’applications web.',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    bridgeType: 'stdio',
    repo: 'https://github.com/microsoft/playwright-mcp',
    envKeys: [],
  },
  {
    id: 'brave-search',
    name: 'Brave Search',
    category: 'web',
    description: 'Recherche web rapide et sans tracking via l’API Brave Search.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    bridgeType: 'stdio',
    repo: 'https://github.com/modelcontextprotocol/servers',
    envKeys: ['BRAVE_API_KEY'],
  },
  {
    id: 'tavily',
    name: 'Tavily Search',
    category: 'web',
    description: 'Recherche web IA sourcée avec extraction structurée pour la veille et l’analyse.',
    command: 'npx',
    args: ['-y', 'tavily-mcp'],
    bridgeType: 'stdio',
    repo: 'https://github.com/tavily-ai/tavily-mcp',
    envKeys: ['TAVILY_API_KEY'],
  },

  // --- Données & Bases (3) ---
  {
    id: 'sqlite',
    name: 'SQLite local',
    category: 'data',
    description: 'Inspecte tables, schémas et exécute des requêtes SELECT sur fichiers .db/.sqlite (natif, instantané).',
    command: '',
    args: [],
    bridgeType: 'native',
    envKeys: [],
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    category: 'data',
    description: 'Inspection de schémas et requêtes lecture seule sur bases PostgreSQL.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    bridgeType: 'stdio',
    repo: 'https://github.com/modelcontextprotocol/servers',
    envKeys: ['POSTGRES_URL'],
  },
  {
    id: 'supabase',
    name: 'Supabase',
    category: 'data',
    description: 'Tables, migrations, auth et Edge Functions de vos projets Supabase.',
    command: 'npx',
    args: ['-y', '@supabase/mcp-server-supabase'],
    bridgeType: 'stdio',
    repo: 'https://github.com/supabase-community/supabase-mcp',
    envKeys: ['SUPABASE_ACCESS_TOKEN'],
  },

  // --- Notes & Organisation (6) ---
  {
    id: 'documents',
    name: 'Documents (PDF / Office)',
    category: 'notes',
    description: 'Extrait le contenu de fichiers PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) et CSV (natif).',
    command: '',
    args: [],
    bridgeType: 'native',
    envKeys: [],
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking',
    category: 'notes',
    description: 'Raisonnement structuré étape par étape avec vérification d’hypothèses.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    bridgeType: 'stdio',
    repo: 'https://github.com/modelcontextprotocol/servers',
    envKeys: [],
  },
  {
    id: 'memory',
    name: 'Knowledge Memory',
    category: 'notes',
    description: 'Graphe de connaissances local persistant (entités, relations, observations).',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    bridgeType: 'stdio',
    repo: 'https://github.com/modelcontextprotocol/servers',
    envKeys: [],
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'notes',
    description: 'Recherche, lecture et édition de pages, wikis et bases de données Notion.',
    command: 'npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    bridgeType: 'stdio',
    repo: 'https://github.com/makenotion/notion-mcp-server',
    envKeys: ['NOTION_TOKEN'],
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    category: 'notes',
    description: 'Recherche et gestion des notes Markdown dans un coffre Obsidian local.',
    command: 'npx',
    args: ['-y', 'mcp-obsidian'],
    bridgeType: 'stdio',
    repo: 'https://github.com/MarkusPfundstein/mcp-obsidian',
    envKeys: ['OBSIDIAN_VAULT_PATH'],
  },
  {
    id: 'linear',
    name: 'Linear',
    category: 'notes',
    description: 'Gestion des issues, cycles et feuilles de route Linear.',
    command: 'npx',
    args: ['-y', 'mcp-remote', 'https://mcp.linear.app/sse'],
    bridgeType: 'stdio',
    repo: 'https://linear.app/docs/mcp',
    envKeys: ['LINEAR_API_KEY'],
  },

  // --- Studio & Création (11 connecteurs natifs zero-bloat) ---
  ...STUDIO_IDS.map((id) => {
    const s = STUDIO_REGISTRY[id];
    return {
      id: s.id,
      name: s.name,
      category: 'studio',
      description: `${s.role} (natif FS-ATG).`,
      command: '',
      args: [],
      bridgeType: 'native',
      repo: s.repo,
      envKeys: [],
    };
  }),
]);

const CATALOG_IDS = new Set(MCP_HUB_CATALOG.map((c) => c.id));

// --- Native Built-in Zero-Dependency MCP Adapters (git, fetch, documents, sqlite) ---

const NATIVE_TOOLS = Object.freeze({
  git: [
    {
      name: 'git_status',
      description: 'Retourne l’état Git courant (fichiers modifiés, branche) du workspace.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'git_diff',
      description: 'Retourne le diff Git courant (staged ou working tree).',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' }, staged: { type: 'boolean' }, path: { type: 'string' } } },
    },
    {
      name: 'git_log',
      description: 'Retourne l’historique récent des commits Git.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' }, limit: { type: 'number' } } },
    },
    {
      name: 'git_branch',
      description: 'Liste les branches Git locales et la branche active.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'git_show',
      description: 'Affiche le détail d’un commit ou d’une révision Git.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' }, ref: { type: 'string' } } },
    },
    {
      name: 'git_stash_list',
      description: 'Liste les entrées git stash disponibles.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
  ],
  fetch: [
    {
      name: 'fetch_url',
      description: 'Récupère une URL http(s) publique (protection SSRF) et la convertit en Markdown propre.',
      inputSchema: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string' },
          maxChars: { type: 'number' },
          extractLinks: { type: 'boolean' },
          raw: { type: 'boolean' },
        },
      },
    },
  ],
  documents: [
    {
      name: 'read_document',
      description: 'Lit un fichier local (.pdf, .docx, .xlsx, .pptx, .csv, .md, .txt) en Markdown propre.',
      inputSchema: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string' },
          workspaceRoot: { type: 'string' },
          maxChars: { type: 'number' },
        },
      },
    },
  ],
  sqlite: [
    {
      name: 'sqlite_tables',
      description: 'Liste toutes les tables et vues d’une base SQLite locale.',
      inputSchema: { type: 'object', required: ['dbPath'], properties: { dbPath: { type: 'string' }, workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'sqlite_schema',
      description: 'Retourne le schéma SQL (CREATE TABLE) d’une base ou table SQLite.',
      inputSchema: { type: 'object', required: ['dbPath'], properties: { dbPath: { type: 'string' }, table: { type: 'string' }, workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'sqlite_query',
      description: 'Exécute une requête SELECT / PRAGMA / EXPLAIN en lecture seule (max 200 lignes).',
      inputSchema: { type: 'object', required: ['dbPath', 'sql'], properties: { dbPath: { type: 'string' }, sql: { type: 'string' }, workspaceRoot: { type: 'string' } } },
    },
  ],
  ...STUDIO_NATIVE_TOOLS,
});

function resolveDbPath(dbPath, workspaceRoot = '') {
  const raw = String(dbPath || '').trim();
  if (!raw) throw new Error('Paramètre "dbPath" requis.');
  const full = isAbsolute(raw) ? resolve(raw) : resolve(workspaceRoot || process.cwd(), raw);
  if (!existsSync(full)) throw new Error(`Base SQLite introuvable : ${full}`);
  return full;
}

async function runNativeSqliteTool(toolName, args = {}, workspaceRoot = '') {
  const { DatabaseSync } = await import('node:sqlite');
  const fullPath = resolveDbPath(args.dbPath || args.path, workspaceRoot);
  const db = new DatabaseSync(fullPath, { open: true, readOnly: true });
  try {
    if (toolName === 'sqlite_tables') {
      const rows = db.prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      return { ok: true, dbPath: fullPath, count: rows.length, tables: rows };
    }
    if (toolName === 'sqlite_schema') {
      const table = String(args.table || '').trim();
      const rows = table
        ? db.prepare("SELECT name, type, sql FROM sqlite_master WHERE name = ?").all(table)
        : db.prepare("SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      return { ok: true, dbPath: fullPath, schema: rows };
    }
    if (toolName === 'sqlite_query') {
      const sql = String(args.sql || args.query || '').trim();
      if (!/^(?:SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(sql) || /;\s*\S/.test(sql)) {
        throw new Error('Seule une requête lecture seule unique (SELECT / WITH / PRAGMA / EXPLAIN) est autorisée.');
      }
      const rows = db.prepare(sql).all();
      const capped = rows.slice(0, 200);
      return { ok: true, dbPath: fullPath, rowCount: rows.length, truncated: rows.length > 200, rows: capped };
    }
    throw new Error(`Outil SQLite inconnu : ${toolName}`);
  } finally {
    try { db.close(); } catch { /* ignore */ }
  }
}

async function queryNativeConnector(connector, { method = 'tools/list', params = {}, workspaceRoot = '', permissionMode = 'acceptEdits', mediaToolsEnabled = true } = {}) {
  const id = connector.id;
  if (method === 'ping') {
    if (id === 'sqlite') {
      await import('node:sqlite');
    } else if (STUDIO_IDS.includes(id)) {
      const st = await getStudioToolStatus(id, workspaceRoot);
      return { ok: true, native: true, installed: st.installed, usableNow: st.usableNow, binPath: st.binPath || null };
    }
    return { ok: true, native: true };
  }
  if (method === 'tools/list') {
    return { tools: NATIVE_TOOLS[id] || [] };
  }
  if (method === 'resources/list') return { resources: [] };
  if (method === 'prompts/list') return { prompts: [] };
  if (method === 'tools/call') {
    const toolName = String(params?.name || '').trim();
    const args = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};
    const ws = args.workspaceRoot || workspaceRoot || loadState().lastWorkspaceRoot || '';
    let data;
    if (id === 'git') {
      const map = {
        git_status: 'status',
        git_diff: 'diff',
        git_log: 'log',
        git_branch: 'branch',
        git_show: 'show',
        git_stash_list: 'stash_list',
      };
      const action = map[toolName] || toolName.replace(/^git_/, '');
      data = await executeGitAction({ ...args, action, workspaceRoot: ws });
    } else if (id === 'fetch') {
      data = await executeWebFetch(args);
    } else if (id === 'documents') {
      data = await executeDocRead({ ...args, workspaceRoot: ws });
    } else if (id === 'sqlite') {
      data = await runNativeSqliteTool(toolName, args, ws);
    } else if (STUDIO_IDS.includes(id)) {
      data = await executeStudioTool(id, toolName, args, { workspaceRoot: ws, permissionMode, mediaToolsEnabled });
    } else {
      throw new Error(`Connecteur natif non géré : ${id}`);
    }
    return { content: [{ type: 'text', text: JSON.stringify(data) }] };
  }
  throw new Error(`Méthode MCP non supportée sur le connecteur natif ${id} : ${method}`);
}

// --- Configuration Persistence (auto-migrates & strips legacy non-productivity IDs) ---

export function loadHubConfig(filePath = MCP_HUB_CONFIG_PATH) {
  let vaultDecisions = {};
  if (filePath === MCP_HUB_CONFIG_PATH) {
    try {
      const st = loadState();
      if (st?.mcpScanDecisions && typeof st.mcpScanDecisions === 'object') {
        vaultDecisions = st.mcpScanDecisions;
      }
    } catch { /* ignore */ }
  }
  let parsed = null;
  try {
    if (existsSync(filePath)) {
      const raw = JSON.parse(readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, ''));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw;
    }
  } catch { /* ignore */ }

  const customConnectors = Array.isArray(parsed?.customConnectors) ? parsed.customConnectors : [];
  const allowedIds = new Set([...CATALOG_IDS, ...customConnectors.map((c) => String(c.id || '').toLowerCase())]);
  const rawEnabled = Array.isArray(parsed?.enabled) ? parsed.enabled.map((s) => String(s).toLowerCase()) : null;
  const filteredEnabled = rawEnabled
    ? [...new Set(rawEnabled.filter((id) => allowedIds.has(id)))]
    : [...DEFAULT_ENABLED_MCPS];

  // If upgrading from a legacy v3 config or pre-Studio config, seed native core + Studio tools gently.
  const seedBase = (parsed && parsed.v4Migrated) ? filteredEnabled : [...filteredEnabled, 'git', 'fetch', 'documents', 'sqlite'];
  const effectiveEnabled = (parsed && parsed.studioSuiteMigrated)
    ? [...new Set(seedBase)]
    : [...new Set([...seedBase, ...STUDIO_IDS])];

  const mergedDecisions = { ...vaultDecisions, ...((parsed?.scanDecisions && typeof parsed.scanDecisions === 'object') ? parsed.scanDecisions : {}) };
  const cleanDecisions = {};
  for (const [k, v] of Object.entries(mergedDecisions)) {
    if (allowedIds.has(k.toLowerCase())) cleanDecisions[k.toLowerCase()] = v;
  }

  const cleanOverrides = {};
  for (const [k, v] of Object.entries((parsed?.overrides && typeof parsed.overrides === 'object') ? parsed.overrides : {})) {
    if (allowedIds.has(k.toLowerCase())) cleanOverrides[k.toLowerCase()] = v;
  }

  return {
    v4Migrated: true,
    studioSuiteMigrated: true,
    enabled: effectiveEnabled,
    overrides: cleanOverrides,
    customConnectors,
    scanDecisions: cleanDecisions,
  };
}

export function saveHubConfig(config, filePath = MCP_HUB_CONFIG_PATH) {
  const customConnectors = Array.isArray(config?.customConnectors) ? config.customConnectors : [];
  const allowedIds = new Set([...CATALOG_IDS, ...customConnectors.map((c) => String(c.id || '').toLowerCase())]);
  const cleanOverrides = {};
  for (const [k, v] of Object.entries((config?.overrides && typeof config.overrides === 'object') ? config.overrides : {})) {
    if (allowedIds.has(k.toLowerCase())) cleanOverrides[k.toLowerCase()] = v;
  }
  const clean = {
    v4Migrated: true,
    studioSuiteMigrated: true,
    enabled: [...new Set((config?.enabled || []).map((s) => String(s).trim().toLowerCase()).filter((id) => id && allowedIds.has(id)))],
    overrides: cleanOverrides,
    customConnectors,
    scanDecisions: (() => {
      const out = {};
      for (const [k, v] of Object.entries(config?.scanDecisions || {})) {
        if (allowedIds.has(k.toLowerCase())) out[k.toLowerCase()] = v;
      }
      return out;
    })(),
  };
  if (filePath === MCP_HUB_CONFIG_PATH) {
    try {
      const st = loadState();
      if (!st._ephemeral) {
        st.mcpScanDecisions = clean.scanDecisions;
        saveState(st);
      }
    } catch { /* best effort */ }
  }
  const payload = JSON.stringify(clean, null, 2);
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(tmp, payload, 'utf-8');
    try { renameSync(tmp, filePath); } catch {
      try { unlinkSync(tmp); } catch { /* ignore */ }
      writeFileSync(filePath, payload, 'utf-8');
    }
    return true;
  } catch {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    return false;
  }
}

function loadSchemaCache() {
  try {
    if (existsSync(MCP_HUB_CACHE_PATH)) {
      const parsed = JSON.parse(readFileSync(MCP_HUB_CACHE_PATH, 'utf-8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch { /* ignore */ }
  return {};
}

function saveSchemaCache(cache) {
  try {
    mkdirSync(dirname(MCP_HUB_CACHE_PATH), { recursive: true });
    writeFileSync(MCP_HUB_CACHE_PATH, JSON.stringify(cache, null, 2), 'utf-8');
  } catch { /* ignore */ }
}

export function allHubConnectors(filePath = MCP_HUB_CONFIG_PATH) {
  const cfg = loadHubConfig(filePath);
  const enabledSet = new Set(cfg.enabled);
  const runtimes = detectRuntimes();
  const list = [...MCP_HUB_CATALOG, ...(cfg.customConnectors || [])];
  return list.map((item) => {
    const ov = cfg.overrides?.[item.id] || {};
    const rec = cfg.scanDecisions?.[item.id] || {};
    const url = ov.url || item.url || null;
    const transport = ov.transport || (url ? (ov.type === 'sse' || item.type === 'sse' ? 'sse' : 'http') : (item.bridgeType || 'stdio'));
    const envKeys = Array.isArray(item.envKeys) ? item.envKeys : [];
    const configuredEnvKeys = Object.keys(ov.env || {});
    const hasEnvKeys = !envKeys.length || envKeys.every((k) => Boolean(ov.env?.[k] || process.env[k]));
    const enabled = enabledSet.has(item.id);
    const setup = humanizeMcpSetup(
      { ...item, command: ov.command || item.command || '', envKeys, installMode: transport === 'native' ? 'native_bridge' : transport },
      {
        decision: enabled ? 'allow' : 'on_demand',
        connectionStatus: rec.connectionStatus,
        lastError: rec.lastError,
        runtimes,
        hasEnvKeys,
        toolsCount: rec.toolsCount,
        latencyMs: rec.latencyMs,
      },
    );
    return {
      ...item,
      categoryLabel: MCP_HUB_CATEGORIES[item.category] || 'Code & Dev',
      command: ov.command || item.command || '',
      args: Array.isArray(ov.args) ? ov.args : (item.args || []),
      url,
      headers: ov.headers || item.headers || null,
      transport,
      nativeBridge: transport === 'native',
      custom: !CATALOG_IDS.has(item.id),
      enabled,
      envKeys,
      configuredEnvKeys,
      hasEnvKeys,
      toolsCount: rec.toolsCount ?? (NATIVE_TOOLS[item.id]?.length ?? null),
      latencyMs: rec.latencyMs ?? null,
      verifiedAt: rec.verifiedAt ?? null,
      lastError: rec.lastError ?? null,
      statusBadge: setup.badge,
      statusState: setup.state,
      setup,
    };
  });
}

// --- Local MCP Auto-Discovery (other editors/CLIs) ---

export function detectLocalMcpServers(workspaceRoot = '') {
  const home = os.homedir();
  const appData = process.env.APPDATA || join(home, '.config');
  const macSupport = join(home, 'Library', 'Application Support');
  const claudeDir = process.platform === 'win32'
    ? join(appData, 'Claude')
    : (process.platform === 'darwin' ? join(macSupport, 'Claude') : join(home, '.config', 'Claude'));
  const codeDir = process.platform === 'win32'
    ? join(appData, 'Code', 'User')
    : (process.platform === 'darwin' ? join(macSupport, 'Code', 'User') : join(home, '.config', 'Code', 'User'));

  const sources = [
    ['Claude Desktop', join(claudeDir, 'claude_desktop_config.json')],
    ['Claude Code', join(home, '.claude.json')],
    ['Cursor', join(home, '.cursor', 'mcp.json')],
    ['Windsurf', join(home, '.codeium', 'windsurf', 'mcp_config.json')],
    ['Gemini CLI', join(home, '.gemini', 'settings.json')],
    ['Antigravity', join(home, '.gemini', 'antigravity', 'mcp_config.json')],
    ['VS Code', join(codeDir, 'mcp.json')],
  ];
  if (workspaceRoot) {
    sources.push(
      ['Projet (.mcp.json)', join(workspaceRoot, '.mcp.json')],
      ['VS Code (projet)', join(workspaceRoot, '.vscode', 'mcp.json')],
    );
  }

  const servers = {};
  const found = [];
  for (const [source, file] of sources) {
    if (!existsSync(file)) continue;
    let json;
    try { json = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, '')); } catch { continue; }
    const block = json?.mcpServers || json?.servers || {};
    const names = [];
    for (const [rawName, entry] of Object.entries(block)) {
      if (!entry || typeof entry !== 'object' || entry.disabled === true || entry.enabled === false) continue;
      if (/^(?:fs-atg|fs-scan-)/i.test(rawName)) continue;
      const url = entry.url || entry.serverUrl || entry.httpUrl || null;
      const normalized = url
        ? {
          id: rawName.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
          name: rawName,
          source,
          transport: (entry.type === 'sse' || (entry.serverUrl && !entry.httpUrl && /\/sse\/?$/.test(url))) ? 'sse' : 'http',
          url,
          headers: entry.headers || null,
        }
        : (entry.command
          ? {
            id: rawName.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
            name: rawName,
            source,
            transport: 'stdio',
            command: entry.command,
            args: Array.isArray(entry.args) ? entry.args.map(String) : [],
            envKeys: Object.keys(entry.env || {}),
          }
          : null);
      if (!normalized) continue;
      names.push(rawName);
      if (!servers[normalized.id]) servers[normalized.id] = normalized;
    }
    if (names.length) found.push({ source, file, count: names.length, names });
  }
  return {
    totalDiscovered: Object.keys(servers).length,
    sourcesScanned: sources.length,
    found,
    servers: Object.values(servers),
  };
}

// --- Full MCP Client Transports (Streamable HTTP/SSE + Stdio with Content-Length & NDJSON support) ---

async function resolveConnectorSecrets(connector) {
  const secretEnv = {};
  for (const key of connector.envKeys || []) {
    try {
      const stored = await readCredential(`${CREDENTIAL_TARGET}.MCP.${connector.id}.${key}`);
      if (stored?.value) secretEnv[key] = stored.value;
    } catch { /* ignore */ }
  }
  return secretEnv;
}

/**
 * Calls a Streamable HTTP MCP server via JSON-RPC 2.0 (POST).
 */
export async function queryHttpMcpServer(connector, { method = 'tools/list', params = {}, timeoutMs = 15_000, allowLocalHttpHosts = [] } = {}) {
  const url = String(connector.url || '').trim();
  if (!url) throw new Error(`URL MCP manquante pour ${connector.id}.`);
  const allowLocalHosts = resolveAllowedLocalHttpHosts(allowLocalHttpHosts);
  await validatePublicHttpUrl(url, { allowLocalHosts });
  const secretEnv = await resolveConnectorSecrets(connector);
  const authHeader = {};
  if (secretEnv.API_KEY || secretEnv.TOKEN || secretEnv.LINEAR_API_KEY) {
    authHeader.Authorization = `Bearer ${secretEnv.API_KEY || secretEnv.TOKEN || secretEnv.LINEAR_API_KEY}`;
  }
  const baseHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...authHeader,
    ...(connector.headers || {}),
  };

  const rpcPost = async (payload, sessionId = null) => {
    await validatePublicHttpUrl(url, { allowLocalHosts });
    const headers = sessionId ? { ...baseHeaders, 'Mcp-Session-Id': sessionId } : baseHeaders;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const nextSession = res.headers.get('mcp-session-id') || sessionId;
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} (${connector.id}) : ${text.slice(0, 180)}`);
    let data = null;
    if (text.trim().startsWith('{')) {
      data = JSON.parse(text);
    } else {
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith('data:')) {
          try {
            const parsed = JSON.parse(line.slice(5).trim());
            if (parsed?.result !== undefined || parsed?.error) data = parsed;
          } catch { /* ignore */ }
        }
      }
    }
    return { data, sessionId: nextSession };
  };

  const init = await rpcPost({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'fs-atg-hub', version: CONNECTOR_VERSION },
    },
  });
  await rpcPost({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }, init.sessionId).catch(() => {});
  const call = await rpcPost({ jsonrpc: '2.0', id: 2, method, params }, init.sessionId);
  if (call.data?.error) throw new Error(call.data.error.message || 'Erreur JSON-RPC HTTP MCP');
  return call.data?.result ?? {};
}

/**
 * Calls any stdio MCP server via JSON-RPC 2.0 (`ping`, `tools/list`, `tools/call`,
 * `resources/list`, `resources/read`, `prompts/list`).
 */
export async function queryStdioMcpServer(connector, { method = 'tools/list', params = {}, timeoutMs = 15_000, workspaceRoot = '' } = {}) {
  const validated = validateStdioCommand(connector.command, connector.args || []);
  const validWs = workspaceRoot && existsSync(workspaceRoot) ? workspaceRoot : '';
  const rawArgs = validated.args.map((a) => (
    connector.id === 'filesystem' && a === '.' && validWs ? validWs : a
  ));
  const execution = resolveCmdExecution(validated.command, assertSafeProcessArgs(rawArgs));
  const cmd = execution.command;
  const spawnArgs = execution.args;

  const secretEnv = await resolveConnectorSecrets(connector);
  const missing = (connector.envKeys || []).filter((k) => !secretEnv[k] && !process.env[k]);
  if (missing.length) {
    throw new Error(`Variable requise manquante : ${missing.join(', ')}`);
  }

  return await new Promise((resolvePromise, reject) => {
    let child;
    try {
      child = spawn(cmd, spawnArgs, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...safeChildEnv(), ...secretEnv },
        ...(validWs ? { cwd: validWs } : {}),
        windowsHide: true,
        windowsVerbatimArguments: Boolean(execution.verbatimArgs),
      });
    } catch (err) {
      reject(err);
      return;
    }

    let buffer = '';
    let stderrBuf = '';
    let settled = false;
    const timer = setTimeout(() => {
      finish(new Error(`Timeout MCP stdio (${connector.id}, ${Math.round(timeoutMs / 1000)}s)${stderrBuf ? ` — ${stderrBuf.trim().slice(-160)}` : ''}`));
    }, timeoutMs);

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (!child.killed) child.kill(); } catch { /* ignore */ }
      if (err) reject(err);
      else resolvePromise(val);
    };

    const handleMsg = (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.id === 1) {
        if (msg.error) {
          finish(new Error(msg.error.message || 'Erreur initialize MCP'));
          return;
        }
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method, params }) + '\n');
      } else if (msg.id === 2) {
        if (msg.error) finish(new Error(msg.error.message || 'Erreur JSON-RPC MCP'));
        else finish(null, msg.result ?? {});
      }
    };

    child.on('error', (err) => finish(err));
    child.stderr.on('data', (chunk) => {
      stderrBuf = (stderrBuf + chunk.toString('utf8')).slice(-800);
    });
    child.on('close', (code) => {
      if (!settled) {
        finish(new Error(`Serveur MCP "${connector.id}" fermé (code ${code ?? '?'})${stderrBuf ? ` : ${stderrBuf.trim().slice(-180)}` : ''}`));
      }
    });
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      // Support both LSP Content-Length framing and newline-delimited JSON-RPC
      for (;;) {
        const clMatch = /^Content-Length:\s*(\d+)\r?\n\r?\n/i.exec(buffer);
        if (clMatch) {
          const len = Number(clMatch[1]);
          const headLen = clMatch[0].length;
          if (buffer.length < headLen + len) return;
          const body = buffer.slice(headLen, headLen + len);
          buffer = buffer.slice(headLen + len);
          try { handleMsg(JSON.parse(body)); } catch { /* ignore */ }
          continue;
        }
        const nl = buffer.indexOf('\n');
        if (nl < 0) return;
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line || !line.startsWith('{')) continue;
        try { handleMsg(JSON.parse(line)); } catch { /* ignore */ }
      }
    });

    child.stdin.write(JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'fs-atg-hub', version: CONNECTOR_VERSION },
      },
    }) + '\n');
  });
}

export async function queryMcpServer(connector, opts = {}) {
  if (connector.transport === 'native' || connector.bridgeType === 'native') {
    return await queryNativeConnector(connector, opts);
  }
  if (connector.url && (connector.transport === 'http' || connector.transport === 'sse')) {
    return await queryHttpMcpServer(connector, opts);
  }
  return await queryStdioMcpServer(connector, opts);
}

async function testConnectorLive(conn, workspaceRoot = '', { allowLocalHttpHosts = [] } = {}) {
  const t0 = Date.now();
  if (conn.envKeys?.length && !conn.hasEnvKeys) {
    return {
      ok: false,
      connectorId: conn.id,
      name: conn.name,
      state: 'needs_key',
      badge: `Clé requise (${conn.envKeys[0]})`,
      toolsCount: null,
      latencyMs: Date.now() - t0,
      error: `Variable requise manquante : ${conn.envKeys.join(', ')}`,
    };
  }
  try {
    const res = await queryMcpServer(conn, { method: 'tools/list', params: {}, timeoutMs: 25_000, workspaceRoot, allowLocalHttpHosts });
    const tools = Array.isArray(res?.tools) ? res.tools : [];
    const latencyMs = Date.now() - t0;
    return {
      ok: true,
      connectorId: conn.id,
      name: conn.name,
      state: 'ready',
      badge: `Actif · ${tools.length} outil${tools.length > 1 ? 's' : ''} · ${latencyMs} ms`,
      toolsCount: tools.length,
      tools: tools.map((t) => ({ name: t.name, description: String(t.description || '').slice(0, 120) })),
      latencyMs,
      elapsedMs: latencyMs,
      error: null,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const rawMsg = String(err?.message || err);
    const message = (conn.id === 'docker' && /DockerException|dockerDesktopLinuxEngine|CreateFile|npipe/i.test(rawMsg))
      ? 'Docker Desktop n’est pas démarré (lancez Docker Desktop pour utiliser ce connecteur).'
      : rawMsg.slice(0, 180);
    return {
      ok: false,
      connectorId: conn.id,
      name: conn.name,
      state: 'error',
      badge: conn.id === 'docker' && /Docker Desktop/i.test(message) ? 'Docker fermé' : 'À vérifier',
      toolsCount: null,
      latencyMs,
      elapsedMs: latencyMs,
      error: message,
    };
  }
}

// --- Main Hub Dispatcher ---

export async function executeMcpHubAction(
  params = {},
  {
    filePath = MCP_HUB_CONFIG_PATH,
    permissionMode = 'acceptEdits',
    approved = false,
    allowLocalHttpHosts = [],
  } = {},
) {
  const effectivePath = filePath;
  const action = String(params?.action || 'list').trim();
  const effectivePermissionMode = String(permissionMode || 'acceptEdits').trim();
  const isApprovedOrFull = effectivePermissionMode === 'full' || approved === true;

  if (effectivePermissionMode === 'plan' && PLAN_BLOCKED_HUB_ACTIONS.has(action)) {
    throw new Error(`Action MCP Hub "${action}" bloquée en mode Lecture seule (plan). Passe en mode Édition ou Complet.`);
  }

  const connectors = allHubConnectors(effectivePath);

  if (action === 'launch_app' || action === 'install_runtime') {
    return {
      ok: false,
      deprecated: true,
      action,
      message: 'Cette action héritée v3 n’est plus requise en v4 : active ou teste directement le connecteur dans le Hub MCP.',
    };
  }

  if (action === 'status') {
    const schemaCache = loadSchemaCache();
    const enabledList = connectors.filter((c) => c.enabled);
    const enabledCount = enabledList.length;
    const nativeCount = enabledList.filter((c) => c.nativeBridge).length;
    const remoteEnabledCount = enabledList.filter((c) => c.url && /^https?:\/\//i.test(c.url)).length;
    const readyToolsCount = enabledList.reduce((acc, c) => {
      const tools = Array.isArray(schemaCache?.[c.id]?.tools)
        ? schemaCache[c.id].tools
        : (Array.isArray(NATIVE_TOOLS[c.id]) ? NATIVE_TOOLS[c.id] : []);
      return acc + tools.length;
    }, 0);
    return { ok: true, action: 'status', totalCatalog: connectors.length, enabledCount, nativeCount, remoteEnabledCount, readyToolsCount };
  }

  if (action === 'compatibility') {
    if (effectivePath === MCP_HUB_CONFIG_PATH) purgeLegacyScanEntries();
    return {
      ok: true,
      action: 'compatibility',
      antigravity: detectAntigravityPlugins(),
      footprint: measureAntigravityFootprint(),
    };
  }

  if (action === 'list' || action === 'search') {
    const category = String(params.category || '').trim().toLowerCase();
    const q = String(params.query || '').trim().toLowerCase();
    const onlyEnabled = Boolean(params.onlyEnabled);
    const filtered = connectors.filter((c) => {
      if (onlyEnabled && !c.enabled) return false;
      if (category && c.category !== category) return false;
      if (q && !`${c.id} ${c.name} ${c.description} ${c.category} ${c.categoryLabel}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return {
      ok: true,
      action,
      totalCatalog: connectors.length,
      enabledCount: connectors.filter((c) => c.enabled).length,
      count: filtered.length,
      categories: MCP_HUB_CATEGORIES,
      connectors: filtered,
    };
  }

  if (action === 'probe') {
    const runtimes = detectRuntimes();
    const localMcp = detectLocalMcpServers(params.workspaceRoot || '');
    const compat = detectAntigravityPlugins();
    return {
      ok: true,
      action: 'probe',
      totalCatalog: connectors.length,
      enabledCount: connectors.filter((c) => c.enabled).length,
      runtimes,
      localMcpDiscovered: localMcp.totalDiscovered,
      localMcpSources: localMcp.found,
      antigravityCompatibility: compat,
    };
  }

  if (action === 'scan_pc') {
    const cfg = loadHubConfig(effectivePath);
    const res = await scanPcForMcpApps({
      force: Boolean(params.force),
      decisions: cfg.scanDecisions || {},
      enabledIds: cfg.enabled || [],
      existingEnvCheck: (cid, keys) => keys.every((k) => Boolean(cfg.overrides?.[cid]?.env?.[k] || process.env[k])),
    });
    return { ...res, action: 'scan_pc' };
  }

  if (action === 'catalog_search') {
    const cfg = loadHubConfig(effectivePath);
    const schemaCache = loadSchemaCache();
    const enrichedCatalog = connectors.map((c) => ({
      ...c,
      cachedTools: Array.isArray(schemaCache?.[c.id]?.tools)
        ? schemaCache[c.id].tools
        : (Array.isArray(NATIVE_TOOLS[c.id]) ? NATIVE_TOOLS[c.id] : []),
    }));
    const res = await searchUnifiedMcpCatalog({
      query: params.query || '',
      category: params.category || '',
      filter: params.filter || 'all',
      page: params.page || 1,
      pageSize: params.pageSize || 30,
      decisions: cfg.scanDecisions || {},
      enabledIds: cfg.enabled || [],
      hubCatalog: enrichedCatalog,
      existingEnvCheck: (cid, keys) => keys.every((k) => Boolean(cfg.overrides?.[cid]?.env?.[k] || process.env[k])),
    });
    return { ...res, action: 'catalog_search' };
  }

  if (action === 'refresh_registry') {
    clearPcScanCache();
    const local = detectLocalMcpServers(params.workspaceRoot || '');
    const runtimes = detectRuntimes();
    return {
      ok: true,
      action: 'refresh_registry',
      count: connectors.length,
      enabledCount: connectors.filter((c) => c.enabled).length,
      localDetected: local.totalDiscovered,
      runtimes,
      syncedAt: new Date().toISOString(),
    };
  }

  if (action === 'detect_local') {
    return { ok: true, action: 'detect_local', ...detectLocalMcpServers(params.workspaceRoot || '') };
  }

  if (action === 'import_local') {
    const discovered = detectLocalMcpServers(params.workspaceRoot || '');
    const targetId = String(params.connectorId || params.id || 'all').trim().toLowerCase();
    const toImport = targetId === 'all'
      ? discovered.servers
      : discovered.servers.filter((s) => s.id === targetId || s.name.toLowerCase() === targetId);
    if (!toImport.length) {
      return { ok: false, action: 'import_local', imported: [], message: 'Aucun serveur MCP local correspondant trouvé.' };
    }
    const cfg = loadHubConfig(effectivePath);
    const existingIds = new Set([...CATALOG_IDS, ...cfg.customConnectors.map((c) => c.id)]);
    const imported = [];
    for (const srv of toImport) {
      if (!existingIds.has(srv.id)) {
        cfg.customConnectors.push({
          id: srv.id,
          name: `${srv.name} (${srv.source})`,
          category: 'code',
          description: `Importé depuis ${srv.source} (${srv.transport}).`,
          command: srv.command || '',
          args: srv.args || [],
          url: srv.url || null,
          headers: srv.headers || null,
          bridgeType: srv.transport || 'stdio',
          envKeys: srv.envKeys || [],
        });
        existingIds.add(srv.id);
      }
      if (!cfg.enabled.includes(srv.id)) cfg.enabled.push(srv.id);
      imported.push({ id: srv.id, name: srv.name, source: srv.source, transport: srv.transport });
    }
    saveHubConfig(cfg, effectivePath);
    return { ok: true, action: 'import_local', importedCount: imported.length, imported };
  }

  if (action === 'add_custom') {
    const rawName = String(params.name || '').trim();
    const id = String(params.connectorId || params.id || rawName)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    if (!id) throw new Error('Nom ou identifiant du connecteur requis.');
    const url = String(params.url || '').trim() || null;
    if (url) {
      let parsedUrl;
      try { parsedUrl = new URL(url); } catch { throw new Error('URL MCP invalide.'); }
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        throw new Error('Seuls les protocoles http:// et https:// sont autorisés.');
      }
      const host = parsedUrl.hostname.toLowerCase();
      const isPrivateOrMeta = /^(169\.254\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0$|metadata\.google\.internal$)/.test(host);
      if (isPrivateOrMeta && params.allowPrivateNetwork !== true) {
        throw new Error(`Adresse privée/métadonnées refusée par sécurité (${host}).`);
      }
    }
    const command = String(params.command || '').trim();
    if (!url && !command) throw new Error('Indique soit une URL (HTTP/SSE), soit une commande (stdio).');
    if (command) {
      if (/[;&|`$<>]/.test(command)) throw new Error('Caractères shell interdits dans la commande stdio.');
      const baseCmd = command.split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
      if (['cmd', 'powershell', 'pwsh', 'sh', 'bash', 'zsh', 'wscript', 'cscript', 'mshta', 'rundll32'].includes(baseCmd) && params.confirmShellCommand !== true) {
        throw new Error(`Exécutable shell refusé sans confirmation explicite : ${baseCmd}`);
      }
    }
    const args = Array.isArray(params.args)
      ? params.args.map(String)
      : (typeof params.args === 'string' && params.args.trim() ? params.args.trim().split(/\s+/) : []);
    const category = MCP_HUB_CATEGORIES[params.category] ? params.category : 'code';
    const transport = url ? (params.transport === 'sse' ? 'sse' : 'http') : 'stdio';
    const allowLocalHosts = resolveAllowedLocalHttpHosts(allowLocalHttpHosts);
    if (url) {
      await validatePublicHttpUrl(url, { allowUnresolvedDns: true, allowLocalHosts });
    }
    let validatedStdio = null;
    if (transport === 'stdio' || command) {
      validatedStdio = validateStdioCommand(command, args);
    }
    const cfg = loadHubConfig(effectivePath);
    const entry = {
      id,
      name: rawName || id,
      category,
      description: String(params.description || `Connecteur MCP personnalisé (${transport}).`).trim().slice(0, 180),
      command: validatedStdio ? validatedStdio.command : '',
      args: validatedStdio ? validatedStdio.args : [],
      url,
      headers: (params.headers && typeof params.headers === 'object' && !Array.isArray(params.headers)) ? params.headers : null,
      bridgeType: transport,
      allowPrivateNetwork: Boolean(params.allowPrivateNetwork),
      envKeys: Array.isArray(params.envKeys) ? params.envKeys.map((k) => String(k).trim()).filter(Boolean) : [],
    };
    cfg.customConnectors = cfg.customConnectors.filter((c) => c.id !== id);
    cfg.customConnectors.push(entry);
    const secrets = params.apiKeys || params.env || null;
    if (secrets && typeof secrets === 'object' && !Array.isArray(secrets)) {
      const ov = { ...(cfg.overrides?.[id] || {}) };
      ov.env = { ...(ov.env || {}) };
      for (const [k, v] of Object.entries(secrets)) {
        const cleanKey = String(k || '').trim();
        const cleanVal = String(v ?? '').trim();
        if (!cleanKey || !cleanVal) continue;
        await writeCredential(cleanVal, `${CREDENTIAL_TARGET}.MCP.${id}.${cleanKey}`).catch(() => {});
        ov.env[cleanKey] = 'stored-in-keychain';
        if (!entry.envKeys.includes(cleanKey)) entry.envKeys.push(cleanKey);
      }
      cfg.overrides[id] = ov;
    }
    if (!cfg.enabled.includes(id)) cfg.enabled.push(id);
    saveHubConfig(cfg, effectivePath);
    clearPcScanCache();
    return { ok: true, action: 'add_custom', connector: entry };
  }

  if (action === 'remove_custom') {
    const id = String(params.connectorId || params.id || '').trim().toLowerCase();
    if (!id) throw new Error('Paramètre "connectorId" requis.');
    const cfg = loadHubConfig(effectivePath);
    const before = cfg.customConnectors.length;
    cfg.customConnectors = cfg.customConnectors.filter((c) => c.id !== id);
    cfg.enabled = cfg.enabled.filter((x) => x !== id);
    delete cfg.overrides[id];
    delete cfg.scanDecisions[id];
    saveHubConfig(cfg, effectivePath);
    return { ok: true, action: 'remove_custom', removed: cfg.customConnectors.length < before, connectorId: id };
  }

  if (action === 'enable' || action === 'disable') {
    const id = String(params.connectorId || params.id || '').trim().toLowerCase();
    if (!id) throw new Error('Paramètre "connectorId" requis.');
    const conn = connectors.find((c) => c.id === id);
    if (!conn) throw new Error(`Connecteur MCP inconnu : "${id}".`);
    const cfg = loadHubConfig(effectivePath);
    const set = new Set(cfg.enabled);
    if (action === 'enable') set.add(id);
    else set.delete(id);
    cfg.enabled = [...set];
    cfg.scanDecisions[id] = {
      ...(cfg.scanDecisions[id] || {}),
      decision: action === 'enable' ? 'allow' : 'on_demand',
      decidedAt: Date.now(),
    };
    if (effectivePath === MCP_HUB_CONFIG_PATH) syncAntigravityMcpEntry(id, null);
    saveHubConfig(cfg, effectivePath);
    clearPcScanCache();
    return { ok: true, action, connectorId: id, enabled: action === 'enable' };
  }

  if (action === 'configure') {
    const id = String(params.connectorId || params.id || '').trim().toLowerCase();
    if (!id) throw new Error('Paramètre "connectorId" requis.');
    const cfg = loadHubConfig(effectivePath);
    const existingConnector = connectors.find((c) => c.id === id);
    const customIdx = cfg.customConnectors.findIndex((c) => c.id === id);
    const transport = ['stdio', 'http', 'sse'].includes(params.transport) ? params.transport : (params.url ? 'http' : 'stdio');
    const allowLocalHosts = resolveAllowedLocalHttpHosts(allowLocalHttpHosts);

    if (params.url !== undefined && params.url !== null && String(params.url).trim() !== '') {
      await validatePublicHttpUrl(String(params.url), { allowUnresolvedDns: true, allowLocalHosts });
    } else if (!existingConnector && (transport === 'http' || transport === 'sse')) {
      throw new Error(`Connecteur "${id}" inconnu : fournis "url" valide pour un transport ${transport}.`);
    }

    const parsedArgs = Array.isArray(params.args)
      ? params.args.map(String)
      : (typeof params.args === 'string' && params.args.trim() ? params.args.trim().split(/\s+/) : null);

    let validatedStdio = null;
    const touchesStdio = transport === 'stdio' && (
      !existingConnector
      || params.command !== undefined
      || params.args !== undefined
    );
    if (touchesStdio) {
      const candidateCommand = params.command !== undefined ? params.command : existingConnector?.command;
      const candidateArgs = parsedArgs !== null ? parsedArgs : (existingConnector?.args || []);
      validatedStdio = validateStdioCommand(candidateCommand, candidateArgs);
    } else if (params.command !== undefined && String(params.command).trim() !== '') {
      validatedStdio = validateStdioCommand(
        params.command,
        parsedArgs !== null ? parsedArgs : (existingConnector?.args || []),
      );
    }

    if (!existingConnector) {
      if (!params.command && !params.url) throw new Error(`Connecteur "${id}" inconnu : fournis "command" ou "url" pour ajouter un connecteur personnalisé.`);
      cfg.customConnectors.push({
        id,
        name: String(params.name || id),
        category: MCP_HUB_CATEGORIES[params.category] ? params.category : 'code',
        description: String(params.description || 'Connecteur MCP personnalisé.'),
        command: validatedStdio ? validatedStdio.command : '',
        args: validatedStdio ? validatedStdio.args : [],
        url: params.url ? String(params.url).trim() : null,
        headers: (params.headers && typeof params.headers === 'object' && !Array.isArray(params.headers)) ? params.headers : null,
        bridgeType: transport,
        envKeys: Array.isArray(params.envKeys) ? params.envKeys.map((k) => String(k).trim()).filter(Boolean) : [],
      });
    } else if (customIdx >= 0) {
      const cur = { ...cfg.customConnectors[customIdx] };
      if (typeof params.name === 'string' && params.name.trim()) cur.name = params.name.trim().slice(0, 80);
      if (params.category && MCP_HUB_CATEGORIES[params.category]) cur.category = params.category;
      if (typeof params.description === 'string') cur.description = params.description.trim().slice(0, 180);
      if (validatedStdio && params.command !== undefined) cur.command = validatedStdio.command;
      if (validatedStdio && params.args !== undefined) cur.args = validatedStdio.args;
      if (params.url !== undefined) cur.url = String(params.url || '').trim() || null;
      if (params.headers && typeof params.headers === 'object' && !Array.isArray(params.headers)) cur.headers = params.headers;
      if (Array.isArray(params.envKeys)) cur.envKeys = params.envKeys.map((k) => String(k).trim()).filter(Boolean);
      if (cur.url) cur.bridgeType = params.transport === 'sse' ? 'sse' : 'http';
      else if (cur.command) cur.bridgeType = 'stdio';
      cfg.customConnectors[customIdx] = cur;
    }
    const ov = { ...(cfg.overrides?.[id] || {}) };
    if (validatedStdio && params.command !== undefined) ov.command = validatedStdio.command;
    if (validatedStdio && parsedArgs !== null) ov.args = validatedStdio.args;
    if (params.url !== undefined) ov.url = String(params.url).trim() || null;
    if (params.transport !== undefined) ov.transport = transport;
    if (params.headers && typeof params.headers === 'object' && !Array.isArray(params.headers)) ov.headers = params.headers;
    const secrets = params.apiKeys || params.env || null;
    if (secrets && typeof secrets === 'object') {
      ov.env = { ...(ov.env || {}) };
      for (const [k, v] of Object.entries(secrets)) {
        const cleanVal = String(v ?? '').trim();
        if (!cleanVal) continue;
        await writeCredential(cleanVal, `${CREDENTIAL_TARGET}.MCP.${id}.${k}`).catch(() => {});
        ov.env[k] = 'stored-in-keychain';
      }
    }
    cfg.overrides[id] = ov;
    if (params.enable !== false && !cfg.enabled.includes(id)) cfg.enabled.push(id);
    saveHubConfig(cfg, effectivePath);
    clearPcScanCache();
    return { ok: true, action: 'configure', connectorId: id, configuredEnvKeys: Object.keys(ov.env || {}) };
  }

  if (action === 'set_decision' || action === 'install_connector') {
    const id = String(params.connectorId || params.id || '').trim().toLowerCase();
    if (!id) throw new Error('Paramètre "connectorId" requis.');
    const cfg = loadHubConfig(effectivePath);
    const rawDec = action === 'install_connector' ? 'allow' : String(params.decision || 'allow').trim().toLowerCase();
    const decision = normalizeScanDecision(rawDec);
    const apiKeyValues = {};
    if (params.apiKeys && typeof params.apiKeys === 'object') {
      for (const [k, v] of Object.entries(params.apiKeys)) {
        const cleanVal = String(v ?? '').trim();
        if (!cleanVal) continue;
        apiKeyValues[k] = cleanVal;
        await writeCredential(cleanVal, `${CREDENTIAL_TARGET}.MCP.${id}.${k}`).catch(() => {});
        cfg.overrides[id] = { ...(cfg.overrides[id] || {}), env: { ...(cfg.overrides[id]?.env || {}), [k]: 'stored-in-keychain' } };
      }
    }
    const prov = await provisionAndConnectMcp(id, {
      decision,
      apiKeyValues,
      hubCatalog: [...MCP_HUB_CATALOG, ...(cfg.customConnectors || [])],
      ...(params.mcpConfigPath ? { configPath: params.mcpConfigPath } : {}),
    });
    const enabledSet = new Set(cfg.enabled || []);
    if (decision === 'allow') enabledSet.add(id);
    else enabledSet.delete(id);
    cfg.enabled = [...enabledSet];
    cfg.scanDecisions[id] = {
      ...(cfg.scanDecisions[id] || {}),
      decision,
      decidedAt: Date.now(),
      connectionStatus: prov.connectionStatus,
      lastError: prov.lastError || null,
    };
    saveHubConfig(cfg, effectivePath);
    clearPcScanCache();
    return { ...prov, action, decision };
  }

  if (action === 'test') {
    const id = String(params.connectorId || params.id || '').trim().toLowerCase();
    const conn = connectors.find((c) => c.id === id);
    if (!conn) throw new Error(`Connecteur MCP inconnu : "${id}".`);
    const isNativeConnector = conn.transport === 'native' || conn.bridgeType === 'native';
    const isHttpConnector = Boolean(conn.url && (conn.transport === 'http' || conn.transport === 'sse'));
    if (!isHttpConnector && !isNativeConnector && !isApprovedOrFull) {
      throw new Error(`Exécution MCP stdio ("${id}") nécessite le mode Complet (full) ou une approbation utilisateur explicite.`);
    }
    const result = await testConnectorLive(conn, params.workspaceRoot || '', { allowLocalHttpHosts });
    const cfg = loadHubConfig(effectivePath);
    cfg.scanDecisions[id] = {
      ...(cfg.scanDecisions[id] || {}),
      decision: conn.enabled ? 'allow' : 'on_demand',
      connectionStatus: result.badge,
      toolsCount: result.toolsCount,
      latencyMs: result.latencyMs,
      lastError: result.error,
      verifiedAt: Date.now(),
    };
    saveHubConfig(cfg, effectivePath);
    if (result.ok && Array.isArray(result.tools)) {
      const cache = loadSchemaCache();
      cache[id] = { at: Date.now(), tools: result.tools };
      saveSchemaCache(cache);
    }
    return {
      ...result,
      connectionStatus: result.badge,
      elapsedMs: result.latencyMs,
      message: result.ok
        ? `${result.name} · ${result.badge}`
        : `${result.name} · ${result.error || result.badge}`,
      action: 'test',
    };
  }

  if (action === 'verify_all') {
    const selectedSet = Array.isArray(params.selected) && params.selected.length
      ? new Set(params.selected.map((s) => String(s).trim().toLowerCase()))
      : null;
    const targets = selectedSet
      ? connectors.filter((c) => selectedSet.has(c.id))
      : connectors.filter((c) => c.enabled);
    const results = await Promise.all(targets.map((c) => {
      const isNativeConn = c.transport === 'native' || c.bridgeType === 'native';
      const isHttpConn = Boolean(c.url && (c.transport === 'http' || c.transport === 'sse'));
      if (!isHttpConn && !isNativeConn && !isApprovedOrFull) {
        return Promise.resolve({
          ok: false,
          connectorId: c.id,
          name: c.name,
          state: 'error',
          badge: 'Mode Complet requis',
          toolsCount: null,
          latencyMs: 0,
          elapsedMs: 0,
          error: `Exécution MCP stdio ("${c.id}") nécessite le mode Complet (full) ou une approbation utilisateur explicite.`,
        });
      }
      return testConnectorLive(c, params.workspaceRoot || '', { allowLocalHttpHosts });
    }));
    const cfg = loadHubConfig(effectivePath);
    const cache = loadSchemaCache();
    for (const r of results) {
      const targetConn = targets.find((c) => c.id === r.connectorId);
      cfg.scanDecisions[r.connectorId] = {
        ...(cfg.scanDecisions[r.connectorId] || {}),
        decision: targetConn?.enabled ? 'allow' : 'on_demand',
        connectionStatus: r.badge,
        toolsCount: r.toolsCount,
        latencyMs: r.latencyMs,
        lastError: r.error,
        verifiedAt: Date.now(),
      };
      if (r.ok && Array.isArray(r.tools)) {
        cache[r.connectorId] = { at: Date.now(), tools: r.tools };
      }
    }
    saveHubConfig(cfg, effectivePath);
    saveSchemaCache(cache);
    const readyCount = results.filter((r) => r.ok).length;
    return {
      ok: true,
      action: 'verify_all',
      testedCount: results.length,
      readyCount,
      failedCount: results.length - readyCount,
      message: results.length
        ? `${readyCount}/${results.length} connecteur(s) MCP productivité vérifiés et prêts.`
        : 'Aucun connecteur MCP activé.',
      results,
      checks: results,
    };
  }

  if (action === 'export_config') {
    const enabled = connectors.filter((c) => c.enabled && !c.nativeBridge);
    const mcpServers = {};
    for (const c of enabled) {
      mcpServers[c.id] = c.url
        ? { url: c.url, ...(c.headers ? { headers: c.headers } : {}) }
        : { command: c.command, args: c.args };
    }
    return { ok: true, action: 'export_config', count: enabled.length, config: { mcpServers } };
  }

  if (action === 'cloud_list') {
    const st = loadState();
    const servers = await fetchCloudMcpServers(st);
    return { ok: true, action: 'cloud_list', count: servers.length, servers };
  }

  if (action === 'cloud_add') {
    const st = loadState();
    const payload = buildFsCloudMcpPayload({
      label: params.name || params.serverLabel || params.label || params.connectorId,
      url: params.url || params.serverUrl,
      description: params.description,
      headers: params.headers,
      enabled: params.enabled !== false,
    });
    const created = await addCloudMcpServer(st, payload);
    return { ok: true, action: 'cloud_add', server: created };
  }

  if (action === 'cloud_update') {
    const st = loadState();
    const serverId = String(params.serverId || params.id || '').trim();
    if (!serverId) throw new Error('Paramètre "serverId" requis pour cloud_update.');
    const patch = {};
    const nextLabel = params.name || params.serverLabel || params.label;
    const nextUrl = params.url || params.serverUrl;
    if (nextLabel) patch.server_label = String(nextLabel).trim().slice(0, 64);
    if (nextUrl) patch.server_url = String(nextUrl).trim();
    if (params.description !== undefined) patch.server_description = String(params.description).trim().slice(0, 500);
    if (typeof params.enabled === 'boolean') patch.enabled = params.enabled;
    if (params.headers && typeof params.headers === 'object') patch.headers = params.headers;
    const updated = await updateCloudMcpServer(st, serverId, patch);
    return { ok: true, action: 'cloud_update', server: updated };
  }

  if (action === 'cloud_delete') {
    const st = loadState();
    const serverId = String(params.serverId || params.connectorId || '').trim();
    if (!serverId) throw new Error('Paramètre "serverId" requis pour cloud_delete.');
    const deleted = await deleteCloudMcpServer(st, serverId);
    return { ok: true, action: 'cloud_delete', deleted };
  }

  if (action === 'sync_to_fs') {
    const st = loadState();
    const existing = await fetchCloudMcpServers(st);
    const existingUrls = new Set(existing.map((s) => String(s?.server_url || s?.url || '').trim().toLowerCase()).filter(Boolean));
    const remoteEnabled = connectors.filter((c) => c.enabled && c.url && /^https?:\/\//i.test(c.url));
    const synced = [];
    const skipped = [];
    for (const c of remoteEnabled) {
      const urlNorm = c.url.trim().toLowerCase();
      if (existingUrls.has(urlNorm)) {
        skipped.push({ id: c.id, url: c.url, reason: 'déjà présent sur France Student' });
        continue;
      }
      const payload = buildFsCloudMcpPayload({
        label: c.id,
        url: c.url,
        description: c.description || c.name,
        headers: c.headers || null,
        enabled: true,
      });
      const created = await addCloudMcpServer(st, payload);
      existingUrls.add(urlNorm);
      synced.push({ id: c.id, url: c.url, server: created });
    }
    return {
      ok: true,
      action: 'sync_to_fs',
      syncedCount: synced.length,
      skippedCount: skipped.length,
      synced,
      skipped,
    };
  }

  if (['ping', 'tools', 'call', 'resources', 'read_resource', 'prompts'].includes(action)) {
    const id = String(params.connectorId || params.id || '').trim().toLowerCase();
    const conn = connectors.find((c) => c.id === id);
    if (!conn) throw new Error(`Connecteur MCP inconnu : "${id}".`);
    if (!conn.enabled && params.explicitUserRequest !== true) {
      return {
        ok: false,
        status: 'disabled',
        connectorId: id,
        name: conn.name,
        message: `${conn.name} est désactivé dans le Hub MCP. Active-le dans le panneau ou passe explicitUserRequest: true.`,
      };
    }

    const isNativeConnector = conn.transport === 'native' || conn.bridgeType === 'native';
    const isHttpConnector = Boolean(conn.url && (conn.transport === 'http' || conn.transport === 'sse'));
    if (!isHttpConnector && !isNativeConnector && !isApprovedOrFull) {
      throw new Error(`Exécution MCP stdio ("${id}") nécessite le mode Complet (full) ou une approbation utilisateur explicite.`);
    }
    const queryOpts = { allowLocalHttpHosts, workspaceRoot: params.workspaceRoot || '' };

    if (action === 'ping') {
      const t0 = Date.now();
      await queryMcpServer(conn, { ...queryOpts, method: 'ping', params: {}, timeoutMs: 10_000 });
      return { ok: true, action: 'ping', connectorId: id, transport: conn.transport, latencyMs: Date.now() - t0 };
    }

    if (action === 'tools') {
      const enrichTools = (list) => (Array.isArray(list) ? list : []).map((t) => {
        const req = Array.isArray(t?.inputSchema?.required) ? t.inputSchema.required : [];
        const props = t?.inputSchema?.properties && typeof t.inputSchema.properties === 'object'
          ? Object.keys(t.inputSchema.properties)
          : [];
        return {
          ...t,
          requiredParams: req,
          paramNames: props,
        };
      });
      const cache = loadSchemaCache();
      const cached = cache[id];
      if (!conn.nativeBridge && !params.forceRefresh && cached && (Date.now() - Number(cached.at || 0) < CACHE_TTL_MS)) {
        const enriched = enrichTools(cached.tools || []);
        return { ok: true, connectorId: id, name: conn.name, transport: conn.transport, cached: true, count: enriched.length, tools: enriched };
      }
      const t0 = Date.now();
      const res = await queryMcpServer(conn, { ...queryOpts, method: 'tools/list', params: {} });
      const rawTools = res?.tools || [];
      cache[id] = { at: Date.now(), tools: rawTools };
      saveSchemaCache(cache);
      const enriched = enrichTools(rawTools);
      return { ok: true, connectorId: id, name: conn.name, transport: conn.transport, cached: false, latencyMs: Date.now() - t0, count: enriched.length, tools: enriched };
    }

    if (action === 'resources') {
      const res = await queryMcpServer(conn, { ...queryOpts, method: 'resources/list', params: {} });
      return { ok: true, connectorId: id, resources: res?.resources || [] };
    }

    if (action === 'read_resource') {
      const uri = String(params.uri || '').trim();
      if (!uri) throw new Error('Paramètre "uri" requis pour read_resource.');
      const res = await queryMcpServer(conn, { ...queryOpts, method: 'resources/read', params: { uri } });
      return { ok: true, connectorId: id, uri, contents: res?.contents || [] };
    }

    if (action === 'prompts') {
      const res = await queryMcpServer(conn, { ...queryOpts, method: 'prompts/list', params: {} });
      return { ok: true, connectorId: id, prompts: res?.prompts || [] };
    }

    const toolName = String(params.toolName || '').trim();
    if (!toolName) throw new Error('Paramètre "toolName" requis pour call.');
    const isExternalConnector = conn.transport !== 'native' && conn.bridgeType !== 'native';
    const READ_ONLY_EXTERNAL_TOOL_RE = /^(?:get|list|read|search|query|find|fetch|show|status|ping|inspect|snapshot|view|describe|check|docs|resolve|diff|log|branch|stash|tables|schema|info|capabilities|help|outline|validate)/i;
    if (effectivePermissionMode === 'plan' && isExternalConnector && !READ_ONLY_EXTERNAL_TOOL_RE.test(toolName)) {
      throw new Error(`Appel externe "${id}.${toolName}" bloqué en mode "plan" (lecture seule).`);
    }
    const res = await queryMcpServer(conn, {
      ...queryOpts,
      method: 'tools/call',
      params: { name: toolName, arguments: params.toolArgs || {} },
      workspaceRoot: params.workspaceRoot || '',
      permissionMode: effectivePermissionMode,
      mediaToolsEnabled: params.mediaToolsEnabled !== false,
    });
    let parsedPayload = null;
    const firstText = res?.content?.[0]?.text;
    if (typeof firstText === 'string' && firstText.trim().startsWith('{')) {
      try { parsedPayload = JSON.parse(firstText); } catch { /* non-JSON text */ }
    }
    const failed = Boolean(res?.isError) || (parsedPayload && parsedPayload.ok === false);
    return { ok: !failed, connectorId: id, toolName, result: res };
  }

  throw new Error(`Action fs_mcp_hub inconnue : "${action}".`);
}
