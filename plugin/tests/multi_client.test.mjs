import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { clientStatus, getClientTargets, installForTargets } from '../cli.mjs';
import { createWebMcp } from '../web_mcp.mjs';

test('configuration sélective des huit clients dans des profils temporaires', t => {
  const home = mkdtempSync(join(tmpdir(), 'fs-clients-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const clients = getClientTargets(home, home, 'win32');
  const install = targets => installForTargets({ home, appData: home, platform: 'win32', targets });
  install(['claude-desktop']);
  assert.deepEqual(clientStatus(clients).filter(c => c.configured).map(c => c.id), ['claude-desktop']);
  assert.equal(install('all').filter(r => r.ok).length, 8);
  assert.ok(clientStatus(clients).every(c => c.configured));
  writeFileSync(clients[0].configPath, '{');
  assert.ok(clientStatus(clients)[0].invalid);
  assert.equal(install([clients[0].id])[0].ok, false);
});

test('MCP HTTP protège les outils et conserve la réponse de chaque agent', async t => {
  const token = 'test'.repeat(10);
  const server = createWebMcp({ token, generate: async ({ task }) => {
    if (task === 'fail') throw new Error('private');
    return { response: task.repeat(8000), model: 'test' };
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = new URL('http://127.0.0.1:' + server.address().port + '/mcp');
  assert.equal((await fetch(url, { method: 'POST' })).status, 401);
  const client = new Client({ name: 'test', version: '1' });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { authorization: 'Bearer ' + token } },
  }));
  assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['fs_ask', 'fs_team']);
  const answer = await client.callTool({ name: 'fs_ask', arguments: { task: 'a' } });
  assert.equal(answer.content[0].text.length, 8000);
  const result = await client.callTool({ name: 'fs_team', arguments: {
    members: [{ role: 'A', task: 'fail' }, { role: 'B', task: 'b' }],
  } });
  assert.deepEqual(result.content.map(c => JSON.parse(c.text).status), ['error', 'done']);
  assert.equal(JSON.parse(result.content[1].text).response.length, 8000);
});

test('deux processus MCP conservent leurs activités indépendantes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fs-jobs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const moduleUrl = new URL('../fs_core.mjs', import.meta.url).href;
  const run = script => execFileSync(process.execPath, ['--input-type=module', '-e',
    "import { writeLiveJobs, readLiveJobs } from '" + moduleUrl + "'; " + script],
  { env: { ...process.env, FS_ATG_STATE_DIR: dir }, encoding: 'utf8', windowsHide: true });
  run("writeLiveJobs([{ jobId: 'claude' }]);");
  run("writeLiveJobs([{ jobId: 'codex' }]);");
  const jobs = JSON.parse(run('console.log(JSON.stringify(readLiveJobs()));'));
  assert.deepEqual(jobs.map(j => j.jobId).sort(), ['claude', 'codex']);
});
