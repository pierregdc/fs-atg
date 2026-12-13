// Shared by the Node, Windows and Unix installers, before npm install.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const protectedEntry = /^(?:node_modules$|\.git$|tests$|\.fsatg|\.env|mcp_config\.json(?:\.|$))/i;

function assertPlain(path) {
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error(`Lien refusé : ${path}`);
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
  const current = config.mcpServers['fs-atg'];
  const script = join(target, 'mcp_server.mjs').replaceAll('\\', '/');
  if (current) {
    if (!Array.isArray(current.args) || !current.args.some(arg => String(arg).includes('<HOME>'))) return;
    current.args = current.args.map(arg => String(arg).includes('<HOME>') ? script : arg);
  } else {
    config.mcpServers['fs-atg'] = { command: 'node', args: [script], env: { FS_ATG_IDE: 'antigravity' } };
  }
  return () => writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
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
  for (const name of ['plugin.json', 'package.json', 'mcp_server.mjs', 'tools_engine.mjs', 'fs_core.mjs', 'deferred_work.mjs',
    'sidecars/fs_atg_panel/main.mjs', 'sidecars/fs_atg_panel/account-panel.js', 'sidecars/fs_atg_panel/index.html']) {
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
  }
  saveConfig?.();
  return files.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Dossier cible manquant.');
  console.log(`${installFiles(process.argv[2])} fichiers vérifiés.`);
}
