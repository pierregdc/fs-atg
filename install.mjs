import fs from 'node:fs';
import { installFiles } from './plugin/install_files.mjs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'plugin');
if (!fs.existsSync(src)) {
  throw new Error(`Plugin introuvable : ${src}`);
}
const dest = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'fs-atg');
const copied = installFiles(dest);

const poolDest = path.join(os.homedir(), '.gemini', 'plugin-pool', 'fs-atg');
if (fs.existsSync(poolDest)) {
  installFiles(poolDest);
}

execSync('npm install --omit=dev', { cwd: dest, stdio: 'inherit' });
try {
  execSync('node cli.mjs install --targets auto', { cwd: dest, stdio: 'inherit' });
} catch { /* non-blocking multi-CLI registration */ }
console.log(`\nPlugin fs-atg v4.0.0 installé (${copied} fichiers) dans : ${dest}`);
console.log('Rechargez Antigravity puis vérifiez la connexion depuis le panneau France Student [ATG].');
