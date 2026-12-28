import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const nativeCommands = ['fs', 'mcp', 'patch', 'plan', 'quota', 'undo'];

test('les commandes France Student sont des skills Antigravity natifs', () => {
  const packaged = readdirSync(join(root, 'plugin', 'skills'), { withFileTypes: true });
  assert.deepEqual(packaged.filter((entry) => entry.isDirectory() && existsSync(join(root, 'plugin', 'skills', entry.name, 'SKILL.md'))).map((entry) => entry.name).sort(), nativeCommands);
  for (const command of nativeCommands) {
    const skill = readFileSync(join(root, 'plugin', 'skills', command, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
    assert.match(skill, new RegExp(`^---\\nname: ${command}\\n`, 'u'));
    assert.match(skill, /^description: .+/mu);
    assert.doesNotMatch(skill, /disable-slash-command:\s*true/u);
  }
});

test('le panneau Antigravity ne possède plus sa propre autocomplétion slash', () => {
  const panel = readFileSync(join(root, 'plugin', 'sidecars', 'fs_atg_panel', 'index.html'), 'utf8');
  assert.doesNotMatch(panel, /const SLASH_COMMANDS/u);
  assert.doesNotMatch(panel, /function updateCmdBar/u);
  assert.doesNotMatch(panel, /id="cmdBar"/u);
  assert.doesNotMatch(panel, /<textarea[^>]+id="task"/u);
});

test('les raccourcis v4 restent concis et délèguent via fs_delegate', () => {
  const directives = ['fs', 'plan', 'patch'];
  for (const command of directives) {
    const skill = readFileSync(join(root, 'plugin', 'skills', command, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
    assert.match(skill, /fs_delegate/u);
  }
});
