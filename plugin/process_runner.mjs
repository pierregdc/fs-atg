/**
 * process_runner.mjs — Résolution sûre des commandes externes (zéro dépendance externe).
 *
 * Node 22+ refuse de lancer un `.cmd`/`.bat` sans shell sous Windows (EINVAL) :
 * - `npm` / `npx` sont lancés via `node.exe <npm-cli.js|npx-cli.js>`, sans `cmd.exe` ;
 * - les autres `.cmd`/`.bat` passent par `cmd.exe /d /s /c`, avec quoting strict et refus des métacaractères ;
 * - tout le reste est lancé directement.
 *
 * Quand `verbatimArgs` vaut true, l'appelant doit passer `windowsVerbatimArguments: true` à spawn/execFile.
 */
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const NODE_CLI_PATTERN = /^(npm|npx)(?:\.cmd)?$/i;
const BARE_SHIM_PATTERN = /^(?:npm|npx|pnpm|pnpx|yarn)$/i;
const CONTROL_CHARS = /[\0\r\n]/;
const CMD_METACHARACTERS = /[&|<>^%!]/;

/** Refuse les octets nuls et sauts de ligne, puis retourne les arguments convertis en chaînes. */
export function assertSafeProcessArgs(args = []) {
  if (!Array.isArray(args)) throw new Error('Arguments de processus invalides : tableau attendu.');
  return args.map((arg) => {
    const value = String(arg);
    if (CONTROL_CHARS.test(value)) {
      throw new Error('Argument refusé (sécurité) : octet nul ou saut de ligne interdit.');
    }
    return value;
  });
}

/** Sous Windows, retourne le script JS de npm/npx livré avec node.exe, sinon null. */
export function resolveNodeCliScript(toolName) {
  if (process.platform !== 'win32') return null;
  const match = NODE_CLI_PATTERN.exec(basename(String(toolName || '').trim()));
  if (!match) return null;
  const script = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', `${match[1].toLowerCase()}-cli.js`);
  return existsSync(script) ? script : null;
}

/** Quoting compatible avec l'analyse d'arguments Windows (guillemets et antislashs finaux compris). */
function quoteWindowsArg(value) {
  const escaped = value
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

export function resolveCmdExecution(binPath, args = []) {
  const bin = String(binPath || '').trim();
  if (!bin) throw new Error('Commande à exécuter manquante.');

  if (process.platform === 'win32') {
    const cliScript = resolveNodeCliScript(bin);
    if (cliScript) {
      return { command: process.execPath, args: [cliScript, ...args.map(String)], via: 'node-cli', usesShell: false };
    }

    const shim = BARE_SHIM_PATTERN.test(bin) ? `${bin}.cmd` : bin;
    if (/\.(?:cmd|bat)$/i.test(shim)) {
      if (CONTROL_CHARS.test(shim) || /["%]/.test(shim)) {
        throw new Error('Chemin de script .cmd/.bat refusé (sécurité) : caractère interdit.');
      }
      const safeArgs = assertSafeProcessArgs(args);
      for (const value of safeArgs) {
        const found = CMD_METACHARACTERS.exec(value);
        if (found) {
          throw new Error(`Argument refusé (sécurité) : métacaractère shell "${found[0]}" interdit pour ${basename(shim)}.`);
        }
      }
      const commandLine = [`"${shim}"`, ...safeArgs.map(quoteWindowsArg)].join(' ');
      return {
        command: process.env.ComSpec || 'cmd.exe',
 args: ['/d', '/s', '/c', `"${commandLine}"`],
 via: 'cmd-shim',
        usesShell: true,
        verbatimArgs: true,
      };
    }
  }

  return { command: bin, args: args.map(String), via: 'direct', usesShell: false };
}
