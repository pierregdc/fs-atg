import test from 'node:test';
import assert from 'node:assert/strict';
import { accountActions, executeAccountAction } from '../sidecars/fs_atg_panel/account.mjs';

test('le compte expose uniquement des opérations explicites et encode les paramètres', async () => {
  const calls = [];
  const json = async (_state, ...args) => { calls.push(args.slice(0, 3)); return { chats: [] }; };
  await assert.rejects(executeAccountAction({}, { action: 'GET /user/@me/api-key' }, { json }), /inconnue/);
  await assert.rejects(executeAccountAction({}, { action: 'GET /chats/{chatId}', values: { chatId: '..' } }, { json }), /chatId/);
  await executeAccountAction({}, { action: 'GET /chats/search', values: { query: 'oui & limit=2' } }, { json });
  assert.deepEqual(calls, [['GET', '/chats/search?query=oui+%26+limit%3D2', undefined]]);
  assert.ok(accountActions().some(({ id }) => id === 'GET /chats/{chatId}/stream'));
});

test('la confirmation et les champs autorisés sont contrôlés côté serveur', async () => {
  const calls = [];
  const json = async (_state, ...args) => { calls.push(args.slice(0, 3)); };
  const action = 'POST /chats/{chatId}/shares';
  const values = { chatId: 'fixture', userEmail: 'fixture@example.com', permission: 'View', authorization: 'inattendu' };
  await assert.rejects(executeAccountAction({}, { action, values }, { json }), /Confirme/);
  await executeAccountAction({}, { action, values, confirmed: true }, { json });
  assert.deepEqual(calls, [['POST', '/chats/fixture/shares', { userEmail: 'fixture@example.com', permission: 'View' }]]);
});

test('le retour OAuth doit correspondre à un lancement du même compte', async () => {
  const state = { credentialVersion: 3 };
  const json = async (_state, method, path, body) => path.endsWith('/start')
    ? { authorization_url: 'https://example.com/authorize', state: 'fixture-flow' }
    : { method, body };
  const started = await executeAccountAction(state, {
    action: 'POST /mcp/servers/{serverId}/oauth/start', values: { serverId: 'fixture' },
  }, { json });
  assert.equal(started.authorizationUrl, 'https://example.com/authorize');
  const finish = {
    action: 'POST /mcp/servers/oauth/complete',
    values: { callbackUrl: 'https://example.com/callback?code=example&state=fixture-flow' },
  };
  await assert.rejects(executeAccountAction({ credentialVersion: 4 }, finish, { json }), /invalide/);
  assert.deepEqual(await executeAccountAction(state, finish, { json }), { result: { connected: true } });
  await assert.rejects(executeAccountAction(state, finish, { json }), /invalide/);
});


test('le suivi d’une génération réutilise le curseur SSE sans envoyer de message', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(String(url), 'https://api.francestudent.ai/chats/fixture/stream');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers['Last-Event-ID'], '4');
    return new Response([
      'id: 5',
      'data: {"type":"response.output_text.delta","delta":"Bonjour"}',
      '',
      'id: 6',
      'data: {"type":"completed"}',
      '',
      '',
    ].join('\n'), { headers: { 'content-type': 'text/event-stream' } });
  });
  const result = await executeAccountAction({ _ephemeral: true, apiKey: 'fixture' }, {
    action: 'GET /chats/{chatId}/stream', values: { chatId: 'fixture' }, cursor: '4',
  });
  assert.equal(result.stream.lastEventId, '6');
  assert.equal(result.stream.text, 'Bonjour');
  assert.equal(result.stream.status, 'completed');
});

test('les conversations sont paginées par 20, avec et sans curseur', async () => {
  const paths = [];
  const json = async (_state, _method, path) => { paths.push(path); return { chats: [] }; };
  await executeAccountAction({}, { action: 'GET /chats' }, { json });
  await executeAccountAction({}, {
    action: 'GET /chats', values: { cursor_chat_id: 'a+b', provider: 'OpenAI' },
  }, { json });
  assert.deepEqual(paths, ['/chats?limit=20', '/chats?limit=20&cursor_chat_id=a%2Bb&provider=OpenAI']);
});
