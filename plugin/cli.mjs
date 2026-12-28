#!/usr/bin/env node
/**
 * CLI universel & configurateur multi-IDE/CLI pour France Student [ATG] (`fs-atg`).
 * Compatible : Antigravity, Claude Code, Claude Desktop, OpenAI Codex CLI,
 * Cursor, Windsurf, Gemini CLI, VS Code, OpenCode et usage terminal direct.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
  loadState,
  apiCredentialStatus,
  fetchQuotaSnapshot,
  fetchAgentsAndModels,
  pickModel,
  streamGenerationWithRefusalFallback,
} from './fs_core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MCP_SERVER_PATH = resolve(__dirname, 'mcp_server.mjs').replaceAll('\\', '/');

function defaultAppData() {
  return process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
}

/**
 * Définition des cibles CLI/IDE supportées pour l'enregistrement MCP (et provider Codex).
 */
export function getClientTargets(home = homedir(), appData = defaultAppData(), platform = process.platform) {
  const claudeDesktopPath = platform === 'win32'
    ? join(appData, 'Claude', 'claude_desktop_config.json')
    : (platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
      : join(home, '.config', 'Claude', 'claude_desktop_config.json'));

  const vscodeMcpPath = platform === 'win32'
    ? join(appData, 'Code', 'User', 'mcp.json')
    : (platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Code', 'User', 'mcp.json')
      : join(home, '.config', 'Code', 'User', 'mcp.json'));

  return [
    {
      id: 'antigravity',
      label: 'Antigravity',
      format: 'json',
      rootKey: 'mcpServers',
      configPath: join(home, '.gemini', 'config', 'plugins', 'fs-atg', 'mcp_config.json'),
      detectPaths: [join(home, '.gemini')],
    },
    {
      id: 'claude',
      label: 'Claude Code CLI',
      format: 'json',
      rootKey: 'mcpServers',
      configPath: join(home, '.claude.json'),
      detectPaths: [join(home, '.claude'), join(home, '.claude.json')],
    },
    {
      id: 'claude-desktop',
      label: 'Claude Desktop',
      format: 'json',
      rootKey: 'mcpServers',
      configPath: claudeDesktopPath,
      detectPaths: [dirname(claudeDesktopPath)],
    },
    {
      id: 'codex',
      label: 'OpenAI Codex CLI',
      format: 'toml',
      configPath: join(home, '.codex', 'config.toml'),
      detectPaths: [join(home, '.codex')],
    },
    {
      id: 'cursor',
      label: 'Cursor',
      format: 'json',
      rootKey: 'mcpServers',
      configPath: join(home, '.cursor', 'mcp.json'),
      detectPaths: [join(home, '.cursor')],
    },
    {
      id: 'windsurf',
      label: 'Windsurf',
      format: 'json',
      rootKey: 'mcpServers',
      configPath: join(home, '.codeium', 'windsurf', 'mcp_config.json'),
      detectPaths: [join(home, '.codeium', 'windsurf'), join(home, '.codeium')],
    },
    {
      id: 'gemini',
      label: 'Gemini CLI',
      format: 'json',
      rootKey: 'mcpServers',
      configPath: join(home, '.gemini', 'settings.json'),
      detectPaths: [join(home, '.gemini', 'settings.json'), join(home, '.gemini')],
    },
    {
      id: 'vscode',
      label: 'VS Code (Copilot MCP)',
      format: 'json',
      rootKey: 'servers',
      configPath: vscodeMcpPath,
      detectPaths: [dirname(vscodeMcpPath)],
    },
  ];
}

export function mergeJsonMcpConfig(rawText, { rootKey = 'mcpServers', serverPath = MCP_SERVER_PATH, clientId = 'cli' } = {}) {
  let obj = {};
  if (rawText && rawText.trim()) {
    obj = JSON.parse(rawText);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};
  }
  const container = (obj[rootKey] && typeof obj[rootKey] === 'object' && !Array.isArray(obj[rootKey]))
    ? obj[rootKey]
    : {};
  const entry = rootKey === 'servers'
    ? {
        type: 'stdio',
        command: 'node',
        args: [serverPath],
        env: { FS_ATG_IDE: clientId },
      }
    : {
        command: 'node',
        args: [serverPath],
        env: { FS_ATG_IDE: clientId },
      };
  obj[rootKey] = { ...container, 'fs-atg': entry };
  return JSON.stringify(obj, null, 2) + '\n';
}

export function mergeCodexTomlConfig(rawText, { serverPath = MCP_SERVER_PATH } = {}) {
  const src = String(rawText || '');
  const sectionHeader = '[mcp_servers.fs-atg]';
  const escapedPath = serverPath.replace(/\\/g, '/');
  const block = [
    sectionHeader,
    'command = "node"',
    `args = ["${escapedPath}"]`,
    '',
    '[mcp_servers.fs-atg.env]',
    'FS_ATG_IDE = "codex"',
  ].join('\n');

  if (src.includes(sectionHeader)) {
    const cleaned = src
      .replace(/\[mcp_servers\.fs-atg\][\s\S]*?(?=\n\[(?!mcp_servers\.fs-atg\.)|$)/m, '')
      .trimEnd();
    return (cleaned ? `${cleaned}\n\n` : '') + block + '\n';
  }
  return (src.trimEnd() ? `${src.trimEnd()}\n\n` : '') + block + '\n';
}

export function clientStatus(targets = getClientTargets()) {
  return targets.map(({ id, label, configPath, detectPaths, format, rootKey }) => {
    const detected = detectPaths.some(path => existsSync(path));
    let configured = false;
    let invalid = false;
    try {
      if (existsSync(configPath)) {
        const raw = readFileSync(configPath, 'utf8');
        configured = format === 'toml'
          ? /^\s*\[mcp_servers\.fs-atg\]\s*$/m.test(raw)
          : Boolean(JSON.parse(raw || '{}')?.[rootKey || 'mcpServers']?.['fs-atg']);
      }
    } catch { invalid = true; }
    return { id, label, detected, configured, invalid };
  });
}

export function installForTargets({
  targets = 'auto',
  serverPath = MCP_SERVER_PATH,
  home = homedir(),
  appData = defaultAppData(),
  platform = process.platform,
  preview = false,
} = {}) {
  const all = getClientTargets(home, appData, platform);
  const wantedIds = Array.isArray(targets)
    ? targets
    : (targets === 'all'
      ? all.map((t) => t.id)
      : (targets === 'auto'
        ? all.filter((t) => t.id === 'antigravity' || t.detectPaths.some((p) => existsSync(p))).map((t) => t.id)
        : String(targets).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)));

  const results = [];
  for (const target of all) {
    if (!wantedIds.includes(target.id)) continue;
    try {
      const hadFile = existsSync(target.configPath);
      const prev = hadFile ? readFileSync(target.configPath, 'utf-8').replace(/^\uFEFF/, '') : '';
      if (target.format === 'json' && prev.trim()) {
        const parsed = JSON.parse(prev);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Configuration JSON incompatible.');
      }
      if (targets === 'auto' && target.id === 'antigravity' && prev.trim()) {
        const existing = JSON.parse(prev).mcpServers?.['fs-atg'];
        if (existing && !JSON.stringify(existing).includes('<HOME>')) {
          results.push({ id: target.id, label: target.label, configPath: target.configPath, ok: true, change: 'Déjà configuré' });
          continue;
        }
      }
      const next = target.format === 'toml'
        ? mergeCodexTomlConfig(prev, { serverPath })
        : mergeJsonMcpConfig(prev, { rootKey: target.rootKey, serverPath, clientId: target.id });
      const changed = next !== prev;
      if (preview) {
        results.push({
          id: target.id,
          label: target.label,
          configPath: target.configPath,
          ok: true,
          change: changed ? (hadFile ? 'Mise à jour de la configuration MCP' : 'Création du fichier MCP') : 'Déjà configuré',
          revision: String(prev.length),
        });
        continue;
      }
      mkdirSync(dirname(target.configPath), { recursive: true });
      if (hadFile && prev.trim()) {
        copyFileSync(target.configPath, `${target.configPath}.bak`);
      }
      writeFileSync(target.configPath, next, 'utf-8');
      results.push({ id: target.id, label: target.label, configPath: target.configPath, ok: true, change: changed ? 'Enregistré' : 'Inchangé' });
    } catch (e) {
      results.push({ id: target.id, label: target.label, configPath: target.configPath, ok: false, error: e?.message || String(e) });
    }
  }
  return results;
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const cmd = (args[0] && !args[0].startsWith('-')) ? args[0].toLowerCase() : 'help';
  const flags = {};
  const positional = [];
  for (let i = cmd === 'help' && (!args[0] || args[0].startsWith('-')) ? 0 : 1; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) flags[k] = v;
      else if (args[i + 1] && !args[i + 1].startsWith('-')) flags[k] = args[++i];
      else flags[k] = true;
    } else {
      positional.push(a);
    }
  }
  return { cmd, flags, positional };
}

async function main() {
  const { cmd, flags, positional } = parseCliArgs(process.argv);

  if (cmd === 'install') {
    const targets = flags.targets || flags.target || 'auto';
    const res = installForTargets({ targets });
    console.log('\n=== France Student [ATG] — Configuration multi-CLI / IDE ===');
    for (const r of res) {
      console.log(r.ok
        ? `  [OK] ${r.label} -> ${r.configPath}`
        : `  [ERREUR] ${r.label} (${r.configPath}) : ${r.error}`);
    }
    console.log('\nAstuce Codex CLI (OpenAI API via bridge local) :');
    console.log('  Lance `node plugin/cli.mjs bridge` puis utilise http://127.0.0.1:52000/v1\n');
    return;
  }

  if (cmd === 'status') {
    const st = loadState();
    const cred = await apiCredentialStatus(st);
    const all = clientStatus();
    console.log('\n=== Statut France Student [ATG] ===');
    console.log(`Auth : ${cred.configured ? `OK (${cred.mode})` : 'Non connecté'}`);
    console.log(`Serveur MCP : ${MCP_SERVER_PATH}`);
    console.log('Clients détectés / configurés :');
    for (const t of all) {
      const { detected, configured } = t;
      console.log(`  - ${t.label.padEnd(22)} détecté: ${detected ? 'oui' : 'non'} | fs-atg: ${configured ? 'configuré' : 'non'}`);
    }
    return;
  }

  if (cmd === 'quota') {
    const st = loadState();
    const q = await fetchQuotaSnapshot(st);
    console.log(JSON.stringify(q, null, 2));
    return;
  }

  if (cmd === 'bridge') {
    const child = spawn(process.execPath, [resolve(__dirname, 'fs_bridge.mjs')], {
      stdio: 'inherit',
      env: process.env,
    });
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
  }

  if (cmd === 'ask') {
    const promptText = positional.join(' ').trim();
    if (!promptText) {
      console.error('Usage : fs-atg ask "<ta question ou tâche>" [--model <id>]');
      process.exit(1);
    }
    const st = loadState();
    const [q, bundle] = await Promise.all([
      fetchQuotaSnapshot(st).catch(() => null),
      fetchAgentsAndModels(st),
    ]);
    const route = pickModel(promptText, bundle.ids, st, flags.model || undefined, {
      metaMap: bundle.metaMap,
      quotaRemainingPct: q?.remainingPct ?? null,
      cutoffPercent: st.cutoffPercent ?? 15,
    });
    console.error(`[fs-atg] Modèle : ${route.model} (${route.reason})`);
    const res = await streamGenerationWithRefusalFallback({
      state: st,
      model: route.model,
      availableModels: bundle.ids,
      quotaBypass: Boolean(route.quotaBypass),
      quotaRemainingPct: q?.remainingPct ?? null,
      agentMap: bundle.agentMap,
      instructions: 'Réponds clairement et de façon concise.',
      prompt: route.prompt,
      enableWebSearch: Boolean(route.enableWebSearch),
      onText: (d) => process.stdout.write(d),
    });
    if (!res.text?.endsWith('\n')) process.stdout.write('\n');
    return;
  }

  console.log(`France Student [ATG] CLI universel
Usage :
  node cli.mjs install [--targets auto|all|antigravity|claude|claude-desktop|codex|cursor|windsurf|gemini|vscode]
  node cli.mjs status
  node cli.mjs quota
  node cli.mjs bridge
  node cli.mjs ask "<prompt>" [--model <id>]
`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Erreur fs-atg CLI :', err?.message || err);
    process.exit(1);
  });
}
