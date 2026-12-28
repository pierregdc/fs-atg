import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  realpathSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
const local = realpathSync.native(mkdtempSync(join(tmpdir(), 'fsone-tests-')));
process.env.FS_ATG_STATE_DIR = join(local, 'state');
after(() => rmSync(local, { recursive: true, force: true }));
const core = await import('../../plugin/fs_core.mjs');
const { Studio } = await import('../runtime.mjs');
const { readDoc, writeDoc, createDoc, listFiles } = await import('../workspace.mjs');
const { extractHTML } = await import('../ui/art.js');
const ids = ['claude-sonnet-5-5', 'gpt-6.2-sol', 'gpt-6-luna'];
const key = 'dummy-for-test-only';
async function setup(fn) {
  const dir = mkdtempSync(join(local, 'app-'));
  const root = join(dir, 'project');
  mkdirSync(root);
  const api = {
    ...core,
    fetchAgentsAndModels: async () => ({
      available: true,
      ids,
      metaMap: new Map(),
      agentMap: new Map(ids.map((id, i) => [id, i + 1])),
    }),
    fetchQuotaSnapshot: async () => ({ remainingPct: 83, at: Date.now() }),
    fetchImageGenerationModels: async () => ({ models: core.DEFAULT_IMAGE_MODELS }),
    streamGenerationWithRefusalFallback: fn,
  };
  const s = new Studio(dir, () => {}, api);
  await s.connect(key);
  async function send(input, paths) {
    const t = s.send({ mode: 'chat', text: 'Bonjour', ...input }, paths);
    for (let i = 0; s.jobs.size && i < 300; i++) await delay(10);
    const turn = t.turns.at(-1);
    assert.equal(turn.status, 'done', turn.error || 'Demande inachevée');
    return [t, turn];
  }
  return { s, send, dir, root };
}
test('discussion, pièces jointes, Web, historique et clé séparée', async () => {
  const requests = [];
  const { s, send, dir } = await setup(async (opt) => {
    requests.push(opt);
    opt.onText('Réponse');
    return { chatId: 'abc' };
  });
  s.fs.uploadFileToFs = async () => 'file-1';
  const [thread, turn] = await send({ model: ids[0], web: true, level: 5 }, ['demo.txt']);
  assert.equal(turn.response, 'Réponse');
  assert.equal(requests[0].enableWebSearch, true);
  assert.deepEqual(requests[0].fileIds, ['file-1']);
  assert.equal(requests[0].executeToolCall, null);
  await send({ thread: thread.id, model: ids[0] });
  assert.equal(requests[1].chatId, 'abc');
  assert.equal(new Studio(dir, () => {}).thread(thread.id).turns.length, 2);
  assert.ok(!readFileSync(s.file, 'utf8').includes(key));
  assert.ok(!JSON.stringify(s.snapshot()).includes(key));
  s.disconnect();
  assert.throws(() => s.send({ text: 'a' }), /Connectez/);
});
test('le chat lit sans autoriser une écriture', async () => {
  let result;
  const { s, root, send } = await setup(async (opt) => {
    result = await opt.executeToolCall({
      name: 'write_file',
      arguments: { path: 'essai.txt', content: 'test' },
    });
    return { text: 'Terminé' };
  });
  s.setWorkspace(root);
  await send({ model: ids[0] });
  assert.ok(!existsSync(join(root, 'essai.txt')), JSON.stringify(result));
});
test('écriture par l’assistant du chat, aperçu et restauration du projet', async () => {
  let result;
  const { s, root, send } = await setup(async (opt) => {
    const args = { path: 'demo.md', content: 'exemple' };
    opt.onToolCall({ name: 'write_file', args });
    result = await opt.executeToolCall({ name: 'write_file', arguments: args });
    return { text: 'OK' };
  });
  s.setWorkspace(root);
  const [, turn] = await send({ model: ids[0], edit: true });
  assert.equal(turn.files.length, 1, JSON.stringify(result));
  assert.equal(readFileSync(join(root, 'demo.md'), 'utf8'), 'exemple');
  const [point] = await s.checkpoints();
  const preview = await s.preview(point.id);
  assert.equal(preview.changes.length, 1);
  await s.restore(preview);
  assert.ok(!existsSync(join(root, 'demo.md')));
});
test('annulation et contrôle des tâches simultanées', async () => {
  const { s } = await setup(async (opt) => {
    await delay(50);
    opt.signal.throwIfAborted();
    return { text: 'a' };
  });
  const t = s.send({ mode: 'chat', text: 'abc' });
  assert.throws(() => s.send({ mode: 'chat', text: 'test' }), /Attendez/);
  s.jobs.get(t.id).abort();
  await delay(80);
  assert.equal(t.turns[0].status, 'cancelled');
});
test('sélection explicite du générateur et téléchargement', async () => {
  let req;
  const { s, send } = await setup(async (opt) => {
    req = opt;
    return { chatId: 'chat', generatedImages: [{ id: 'img', messageId: 'msg' }] };
  });
  const [, turn] = await send({ mode: 'image', model: core.DEFAULT_IMAGE_MODELS[1].id, text: 'un port' });
  assert.equal(req.imageGenerationModel, core.DEFAULT_IMAGE_MODELS[1].id);
  assert.equal(req.enableImageGen, true);
  assert.equal(turn.images[0].chatId, 'chat');
  s.fs.downloadGeneratedImage = async () => ({
    contentType: 'image/png',
    bytes: 12,
    dataUrl: 'data:image/png;base64,test',
  });
  assert.ok((await s.image('img')).dataUrl);
});
test('image et clip HTML via modèle texte, extraction du code', async () => {
  const calls = [];
  const { send } = await setup(async (opt) => {
    calls.push(opt);
    return { text: '```html\n<html>ok</html>\n```' };
  });
  for (const mode of ['html', 'clip']) {
    const [, turn] = await send({ mode, text: 'océan' });
    assert.equal(extractHTML(turn.response), '<html>ok</html>');
    assert.ok(!calls.at(-1).enableImageGen);
    assert.match(calls.at(-1).prompt, /1280/);
  }
  assert.match(calls[1].prompt, /6 secondes/);
});
test('IDE, création, encodage, conflit et chemins exclus', async () => {
  const { root } = await setup();
  await createDoc(root, { path: 'src', dir: true });
  const path = 'src/texte.txt';
  await createDoc(root, { path });
  const file = join(root, path);
  writeFileSync(file, '\ufeffBonjour\r\n');
  const doc = await readDoc(root, path);
  await writeDoc(root, { ...doc, text: 'Salut\n' });
  assert.equal(readFileSync(file, 'utf8'), '\ufeffSalut\r\n');
  await assert.rejects(writeDoc(root, doc), /changé/);
  assert.equal((await listFiles(root, 'src'))[0].path, path);
  for (const path of ['../fichier', '.env', '.git/config', 'NUL', 'C:/test', 'src/truc:stream'])
    await assert.rejects(createDoc(root, { path }));
});

test('protocole France Student, flux SSE et continuité sans modifier les préférences du compte', async (t) => {
  const dir = mkdtempSync(join(local, 'sse-'));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const path = new URL(url).pathname;
    calls.push([path, options.method]);
    if (path === '/user/usage') return Response.json({ chatBudget: { remainingPercent: 78 } });
    if (path === '/chats/agents') return Response.json([{ model: ids[0], name: 'Claude', id: 12 }]);
    if (path === '/chats/stream' || path === '/chats/session-test') {
      const frames = [
        { type: 'stream.open', chat_id: 'session-test' },
        { type: 'response.output_text.delta', delta: 'Le flux est actif.' },
        { type: 'stream.completed', message: { id: 'message-1' } },
      ];
      return new Response(frames.map((ev) => 'data: ' + JSON.stringify(ev) + '\n\n').join(''), {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    return Response.json({});
  });
  const s = new Studio(dir, () => {});
  await s.connect(key);
  const thread = s.send({ mode: 'chat', text: 'Fais une phrase', model: ids[0] });
  for (let i = 0; i < 2; i++) {
    if (i) s.send({ mode: 'chat', text: 'Continue', thread: thread.id, model: ids[0] });
    for (let n = 0; n < 200 && s.jobs.size; n++) await delay(10);
    const turn = thread.turns[i];
    assert.equal(turn.status, 'done', turn.error || JSON.stringify(calls));
    assert.equal(turn.response, 'Le flux est actif.');
  }
  assert.ok(calls.some(([path]) => path === '/chats/session-test'));
  assert.ok(!calls.some(([path, method]) => path.startsWith('/user/') && method !== 'GET'));
});
