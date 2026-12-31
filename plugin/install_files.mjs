// Shared by the Node, Windows and Unix installers, before npm install.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const protectedEntry = /^(?:node_modules$|\.git$|tests$|mockups$|ui-offline-fixture$|\.fsatg|\.env|mcp_config\.json(?:\.|$)|mcp_registry_snapshot\.json$|patch-.*\.cjs$|.*\.before-.*$|GEMINI_GUIDE\.md$)/i;

// Skills removed in v4.0.0 to eliminate prompt bloat & overlap with Antigravity built-ins/plugins.
export const OBSOLETE_SKILLS = Object.freeze([
  'francestudent', 'fs-send', 'fs-plan', 'fs-dry-run',
  'fs-eco', 'fs-fast', 'fs-quality', 'fs-security', 'fs-refactor',
  'fs-medium', 'fs-fable', 'fs-gpt', 'fs-new', 'fs-compact',
  'fs-diagnostics', 'fs-apply', 'fs-undo',
  'arena', 'blender', 'browse', 'canvas', 'chrome', 'computer',
  'data', 'doc', 'eco', 'max', 'remember', 'research', 'think',
  'vision', 'voice', 'watch', 'web',
]);

function assertPlain(path) {
  try {
    if (lstatSync(path).isSymbolicLink()) throw new Error(`Lien refusé : ${path}`);
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
}

function configuration(target) {
  const path = join(target, 'mcp_config.json');
  assertPlain(path);
  const raw = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const config = raw ? JSON.parse(raw.replace(/^\uFEFF/, '')) : {};
  config.mcpServers ??= {};
  if (typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers) || Array.isArray(config)) {
    throw new Error('Configuration MCP invalide. Fichier conservé.');
  }

  // Purge legacy fs-scan-* entries (Discord, Roblox, Docker, K8s...) that bloated Antigravity's tool schemas.
  for (const key of Object.keys(config.mcpServers)) {
    if (/^fs-scan-/i.test(key)) {
      delete config.mcpServers[key];
    }
  }

  // Portable Antigravity plugin config using ${PLUGIN_ROOT} (works for every user on Windows/macOS/Linux).
  const prevEnv = (config.mcpServers['fs-atg'] && typeof config.mcpServers['fs-atg'].env === 'object')
    ? config.mcpServers['fs-atg'].env
    : {};
  config.mcpServers['fs-atg'] = {
    command: 'node',
    args: ['${PLUGIN_ROOT}/mcp_server.mjs'],
    env: {
      ...prevEnv,
      FS_ATG_IDE: 'antigravity',
    },
  };

  return () => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(config, null, 2) + '\n', 'utf8');
  };
}

export function installFiles(destination, from = source) {
  const target = resolve(destination);
  const rel = relative(from, target);
  if (rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) {
    throw new Error('La destination doit être hors du dossier source.');
  }
  assertPlain(target);
  const saveConfig = configuration(target);
  const files = [];
  function list(dir = '') {
    for (const entry of readdirSync(join(from, dir), { withFileTypes: true })) {
      if (protectedEntry.test(entry.name)) continue;
      const name = join(dir, entry.name);
      assertPlain(join(target, name));
      if (entry.isDirectory()) list(name);
      else if (entry.isFile()) files.push(name);
    }
  }
  list();
  for (const name of [
    'plugin.json', 'package.json', 'hooks.json', 'hooks/auto_delegate_hook.mjs',
    'mcp_server.mjs', 'tools_engine.mjs',
    'fs_core.mjs', 'computer_use.mjs', 'mcp_hub.mjs', 'studio_tools.mjs', 'process_runner.mjs', 'deferred_work.mjs', 'agents_store.mjs', 'agent_orchestrator.mjs', 'persistent_conversations.mjs', 'france_student_adapter.mjs', 'manual_missions.mjs', 'scripts/computer_worker.ps1',
    'sidecars/fs_atg_panel/main.mjs', 'sidecars/fs_atg_panel/index.html',
    'sidecars/fs_atg_panel/panel.css', 'sidecars/fs_atg_panel/panel-api.js',
    'sidecars/fs_atg_panel/setup.css', 'sidecars/fs_atg_panel/setup.js',
    'sidecars/fs_atg_panel/agents-panel.js', 'sidecars/fs_atg_panel/agents-panel.css',
    'sidecars/fs_atg_panel/interactions.js', 'sidecars/fs_atg_panel/project_actions.mjs',
  ]) {
    if (!files.includes(join(name))) throw new Error(`Source incomplète : ${name}`);
  }
  if (rel) {
    for (const name of files) {
      const src = join(from, name);
      const dst = join(target, name);
      mkdirSync(dirname(dst), { recursive: true });
      const expected = readFileSync(src);
      if (existsSync(dst) && expected.equals(readFileSync(dst))) continue;
      copyFileSync(src, dst);
      if (!expected.equals(readFileSync(dst))) throw new Error(`Copie incomplète : ${name}`);
    }
    // Remove obsolete bloated skills and legacy 296KB registry snapshot on upgrade.
    const installedSkillRoot = resolve(target, 'skills');
    for (const name of OBSOLETE_SKILLS) {
      const candidate = resolve(installedSkillRoot, name);
      if (candidate.startsWith(`${installedSkillRoot}${sep}`) && existsSync(candidate)) {
        assertPlain(candidate);
        rmSync(candidate, { recursive: true, force: true });
      }
    }
    const legacySnapshot = resolve(target, 'mcp_registry_snapshot.json');
    if (existsSync(legacySnapshot)) {
      rmSync(legacySnapshot, { force: true });
    }
    for (const stalePanelFile of ['app.css', 'app.js']) {
      const stalePath = resolve(target, 'sidecars', 'fs_atg_panel', stalePanelFile);
      if (existsSync(stalePath)) {
        rmSync(stalePath, { force: true });
      }
    }
  }
  saveConfig?.();
  return files.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Dossier cible manquant.');
  console.log(`${installFiles(process.argv[2])} fichiers vérifiés.`);
}
