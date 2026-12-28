import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const stateDir = mkdtempSync(join(tmpdir(), 'fs-atg-delegation-'));
process.env.FS_ATG_STATE_DIR = stateDir;
test.after(() => rmSync(stateDir, { recursive: true, force: true }));
const { buildToolInstructions, createWorkspaceToolRunner, EDIT_TOOLS, FULL_TOOLS, READ_TOOLS } = await import('../tools_engine.mjs');
const { pickModel, streamGeneration, DEFAULT_STATE } = await import('../fs_core.mjs');
import { installFiles } from '../install_files.mjs';
const { checkForGithubUpdate } = await import('../updater.mjs');

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'fs-tests-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

test('le contexte suit le système, le budget et les permissions', () => {
  const build = clientTools => buildToolInstructions({ clientTools, platform: 'win32', workspaceRoot: 'C:/Projet', files: ['app.js'], maxToolTurns: 8 });
  assert.match(build(EDIT_TOOLS), /Windows.*C:\/Projet.*app\.js.*8 tours/);
  assert.match(build(EDIT_TOOLS), /edit_file ou write_file/);
  assert.doesNotMatch(build(EDIT_TOOLS), /run_command|todo/);
  assert.doesNotMatch(build(READ_TOOLS), /write_file|edit_file/);
  assert.match(build(FULL_TOOLS), /sans shell.*facultatif/);
  const route = mode => pickModel('Crée un canvas interactif', ['claude-sonnet-5-5'], DEFAULT_STATE, undefined,
    { useClientTools: true, workspaceRoot: 'C:/Projet', canvasMode: mode });
  assert.equal(route('auto').enableCanvas, false);
  assert.equal(route('on').enableCanvas, true);
});

test('la recherche déduplique le contexte et respecte literal, regex et les plages camelCase', async t => {
  const root = workspace(t);
  writeFileSync(join(root, 'a.js'), 'première\nab.c\nabxc\nsuite\nfin');
  const runner = createWorkspaceToolRunner({ workspaceRoot: root, permissionMode: 'plan' });
  const call = (name, args) => runner.execute({ name, arguments: args });
  const regex = await call('search_files', { query: '^ab.c', regex: true, context: 1 });
  assert.equal(regex.output, 'a.js:1: première\na.js:2: ab.c\na.js:3: abxc\na.js:4: suite');
  assert.equal((await call('search_files', { query: 'ab.c', regex: false })).output, 'a.js:2: ab.c');
  assert.equal((await call('search_files', { query: '[', regex: true })).isError, true);
  assert.equal((await call('search_files', { query: 'files:ab' })).output, 'a.js');
  const read = await call('read_file', { path: 'a.js', startLine: 3, endLine: 3 });
  assert.match(read.output, /^3\tabxc\n/);
});

test('limite sur une conversation existante : seules les lectures réussies sont reprises', async t => {
  const requests = [];
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (_, options) => {
    requests.push(JSON.parse(options.body));
    const call = (path, name = 'read_file') => ({ name, callId: path, arguments: { path } });
    const toolCalls = requests.length === 1 ? [call('absent'), call('a.js')] : [call('a.js', 'edit_file')];
    return Response.json({ message: { toolCalls } });
  };
  const result = await streamGeneration({
    state: { apiKey: 'test-key' }, model: 'claude-sonnet', agentMap: new Map([['claude-sonnet', 17]]),
    chatId: 'existant', instructions: 'Limite de 1 tour', prompt: 'Corrige a.js', clientTools: EDIT_TOOLS, maxToolTurns: 1,
    executeToolCall: async call => call.arguments.path === 'absent' ? { isError: true } : { output: '12\tcontenu privé' },
  });
  assert.match(requests[0].content, /Limite de 1 tour/);
  assert.equal(requests.length, 2);
  assert.equal(result.toolLimitReached, true);
  assert.deepEqual(result.filesRead, ['a.js']);
  assert.match(result.nextHint, /a\.js:12.*edit_file/);
  assert.doesNotMatch(result.nextHint, /privé/);
});

test('installation portable : copie complète, ${PLUGIN_ROOT}, purge fs-scan-* et conservation des données locales', t => {
  const root = workspace(t);
  const config = join(root, 'mcp_config.json');
  const state = join(root, 'sidecars', 'fs_atg_panel', '.fsatg_state.json');
  mkdirSync(join(root, 'sidecars', 'fs_atg_panel'), { recursive: true });
  writeFileSync(state, 'données locales');
  writeFileSync(config, JSON.stringify({
    mcpServers: {
      'fs-atg': { args: ['<HOME>/mcp_server.mjs'] },
      'fs-scan-discord': { command: 'npx', args: ['-y', 'discord-mcp'] },
      'fs-scan-roblox': { command: 'npx', args: ['-y', 'robloxstudio-mcp'] },
      other: { command: 'other' },
    },
  }));
  assert.ok(installFiles(root) > 20);
  assert.equal(readFileSync(state, 'utf8'), 'données locales');
  const servers = JSON.parse(readFileSync(config)).mcpServers;
  assert.equal(servers['fs-atg'].args[0], '${PLUGIN_ROOT}/mcp_server.mjs');
  assert.equal(servers['fs-scan-discord'], undefined);
  assert.equal(servers['fs-scan-roblox'], undefined);
  assert.equal(servers.other.command, 'other');
  assert.equal(existsSync(join(root, 'node_modules')), false);
  writeFileSync(join(root, 'tools_engine.mjs'), 'ancien');
  installFiles(root);
  assert.deepEqual(readFileSync(join(root, 'tools_engine.mjs')), readFileSync(new URL('../tools_engine.mjs', import.meta.url)));
  assert.equal(existsSync(join(root, 'tests')), false);
});

test('une release taguée ne propose jamais une version antérieure ou identique', async t => {
  const root = workspace(t);
  const metaFile = join(root, 'meta.json');
  writeFileSync(join(root, 'package.json'), '{"version":"2.20.1"}');
  writeFileSync(metaFile, '{"installedSha":"v2.20.1"}');
  for (const [version, expected] of [['2.20.0', false], ['2.20.1', false], ['2.20.2', true]]) {
    const result = await checkForGithubUpdate({
      pluginDir: root,
      metaFile,
      force: true,
      fetchImpl: async () => Response.json({ tag_name: `v${version}`, name: `Release ${version}`, assets: [] }),
    });
    assert.equal(result.updateAvailable, expected);
  }
});

test('un fichier de la taille du panneau reste consultable et modifiable avec annulation', async t => {
  const root = workspace(t);
  writeFileSync(join(root, 'index.html'), 'x'.repeat(550_000) + '\nancien');
  const runner = createWorkspaceToolRunner({ workspaceRoot: root, permissionMode: 'acceptEdits' });
  const result = await runner.execute({ name: 'read_file', arguments: { path: 'index.html', startLine: 2 } });
  assert.equal(result.output, '2\tancien');
  const edit = await runner.execute({ name: 'edit_file', arguments: { path: 'index.html', old_string: 'ancien', new_string: 'révisé' } });
  assert.match(edit.output, /undo:/);
  assert.ok(readFileSync(join(root, 'index.html'), 'utf8').endsWith('révisé'));
});
