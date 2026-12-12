import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { acquireProjectMutation, createProjectCheckpoint, previewProjectRestore, restoreProjectCheckpoint } from '../project_checkpoints.mjs';
import { deferredStore, publicDeferredItems } from '../deferred_work.mjs';
import { createBridgeServer } from '../fs_bridge.mjs';

async function temporary(t, label) {
  const root = await mkdtemp(join(tmpdir(), label));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

test('la restauration prévoit les suppressions, refuse un aperçu périmé et conserve un secours', async (t) => {
  const dir = await temporary(t, 'fs-checkpoint-');
  const workspace = join(dir, 'workspace');
  const store = join(dir, 'checkpoints');
  await mkdir(workspace);
  await writeFile(join(workspace, 'a.js'), 'original');
  await writeFile(join(workspace, 'removed.txt'), 'à recréer');
  await writeFile(join(workspace, '.env'), 'exclu');
  const point = await createProjectCheckpoint(workspace, { jobId: 'fixture' }, { store });
  assert.equal(point.fileCount, 2);
  await writeFile(join(workspace, 'a.js'), 'modifié');
  await unlink(join(workspace, 'removed.txt'));
  await writeFile(join(workspace, 'new.txt'), 'créé après');
  await writeFile(join(workspace, '.env'), 'personnel');
  const preview = await previewProjectRestore(workspace, point.id, { store });
  assert.deepEqual(preview.changes, [
    { path: 'a.js', action: 'restore' }, { path: 'removed.txt', action: 'create' }, { path: 'new.txt', action: 'remove' },
  ]);
  await writeFile(join(workspace, 'a.js'), 'éditeur ouvert');
  await assert.rejects(restoreProjectCheckpoint(workspace, point.id, preview.token, { store }), /changé/);
  const updated = await previewProjectRestore(workspace, point.id, { store });
  const held = await acquireProjectMutation(workspace, { store });
  try {
    await assert.rejects(restoreProjectCheckpoint(workspace, point.id, updated.token, { store }), /en train/);
  } finally { await held(); }
  const result = await restoreProjectCheckpoint(workspace, point.id, updated.token, { store });
  assert.equal(result.restored, 3);
  assert.ok(result.safetyCheckpoint);
  assert.equal(await readFile(join(workspace, 'a.js'), 'utf8'), 'original');
  assert.equal(await readFile(join(workspace, 'removed.txt'), 'utf8'), 'à recréer');
  assert.equal(await readFile(join(workspace, '.env'), 'utf8'), 'personnel');
  await assert.rejects(readFile(join(workspace, 'new.txt')), { code: 'ENOENT' });
});

test('la prise d’une tâche différée est atomique entre deux travailleurs', async (t) => {
  const path = await temporary(t, 'fs-deferred-');
  const store = deferredStore(path);
  const task = await store.createSchedule({ title: 'Vérifier', task: 'Consigne', runAt: Date.now() });
  const claims = await Promise.all([store.claim(task.id), deferredStore(path).claim(task.id)]);
  assert.deepEqual([...claims].sort(), [false, true]);
  assert.equal(await store.cancel(task.id), false);
  await store.finish(task, 'submitted', { jobId: 'submitted-job' });
  assert.deepEqual(publicDeferredItems(await store.list()).map(({ status, jobId }) => [status, jobId]), [
    ['submitted', 'submitted-job'],
  ]);
});

test('les résultats parallèles de deux membres restent associés à leur rôle', async (t) => {
  const path = await temporary(t, 'fs-team-');
  const store = deferredStore(path);
  const team = await store.createTeam({ title: 'Équipe', members: [
    { jobId: 'a', role: 'Analyse', status: 'queued' }, { jobId: 'b', role: 'Relecture', status: 'queued' },
  ] });
  await Promise.all([
    store.recordMember(team.id, { jobId: 'a', status: 'done' }),
    store.recordMember(team.id, { jobId: 'b', status: 'error' }),
  ]);
  assert.deepEqual((await store.list())[0].members.map(({ role, status }) => [role, status]), [
    ['Analyse', 'done'], ['Relecture', 'error'],
  ]);
});

test('le bridge image renvoie du base64 ou une URL locale et refuse une origine Web', async (t) => {
  const server = createBridgeServer({ imageGenerator: async ({ prompt, count }) => {
    assert.equal(prompt, 'Un logo');
    return Array.from({ length: count }, () => ({ buffer: Buffer.from('pixel'), contentType: 'image/png' }));
  } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/v1/images/generations`;
  const send = (body, headers = {}) => fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  assert.equal((await send({ prompt: 'Un logo' }, { origin: 'https://example.com' })).status, 403);
  assert.equal((await send({ prompt: 'Un logo', n: 5 })).status, 400);
  const base64 = await (await send({ prompt: 'Un logo', n: 2 })).json();
  assert.equal(base64.data.length, 2);
  assert.equal(Buffer.from(base64.data[0].b64_json, 'base64').toString(), 'pixel');
  const byUrl = await (await send({ prompt: 'Un logo', response_format: 'url' })).json();
  assert.equal(await (await fetch(byUrl.data[0].url)).text(), 'pixel');
});
