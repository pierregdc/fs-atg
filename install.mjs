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
installFiles(dest);

// Version 0.6.3 keeps only concise native slash commands and preserves state.
// native slash commands. cpSync does not remove files that disappeared from
// the source, so remove only the known obsolete skill directories. Runtime
// state lives elsewhere and is deliberately untouched.
const obsoleteSlashSkills = [
  'francestudent', 'fs-send', 'fs-plan', 'fs-dry-run',
  'fs-eco', 'fs-fast', 'fs-quality', 'fs-security', 'fs-refactor',
  'fs-medium', 'fs-fable', 'fs-gpt', 'fs-new', 'fs-compact',
  'fs-diagnostics', 'fs-apply', 'fs-undo',
];
const installedSkillRoot = path.resolve(dest, 'skills');
for (const name of obsoleteSlashSkills) {
  const candidate = path.resolve(installedSkillRoot, name);
  if (!candidate.startsWith(`${installedSkillRoot}${path.sep}`)) {
    throw new Error(`Skill obsolète hors plugin refusé : ${name}`);
  }
  fs.rmSync(candidate, { recursive: true, force: true });
}

execSync('npm install --omit=dev', { cwd: dest, stdio: 'inherit' });
try {
  execSync('node cli.mjs install --targets auto', { cwd: dest, stdio: 'inherit' });
} catch { /* non-blocking multi-CLI registration */ }
console.log(`\nPlugin fs-atg installé dans : ${dest}`);
console.log('Rechargez Antigravity / Claude / Codex / Cursor / Windsurf / Gemini CLI puis connectez votre compte France Student.');
