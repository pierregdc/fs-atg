import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClientIdentityHeaders,
  normalizeConnectionSource,
  resolveEffectiveConnectionSource,
} from '../desktop_bridge.mjs';
import {
  DEFAULT_AGENTS,
  DEFAULT_STATE,
  HEAVY_PRIORITY,
  listAccounts,
  removeAccountProfile,
  resolveAuthToken,
  scoreModelPower,
  switchActiveAccount,
  tryFailoverAccount,
  updateAccountQuotaSnapshot,
  upsertAccountProfile,
} from '../fs_core.mjs';

test('models: gpt-6.3-astra ranks ahead of gpt-6.2-astra and uiPrefs exists in DEFAULT_STATE', () => {
  assert.ok(HEAVY_PRIORITY.includes('gpt-6.3-astra'));
  assert.ok(HEAVY_PRIORITY.indexOf('gpt-6.3-astra') < HEAVY_PRIORITY.indexOf('gpt-6.2-astra'));
  assert.ok(DEFAULT_AGENTS.some((a) => a.model === 'gpt-6.3-astra'));
  assert.ok(scoreModelPower('gpt-6.3-astra') > scoreModelPower('gpt-6.2-astra'));
  assert.equal(typeof DEFAULT_STATE.uiPrefs, 'object');
  assert.ok('theme' in DEFAULT_STATE.uiPrefs && 'motion' in DEFAULT_STATE.uiPrefs && 'glassIntensity' in DEFAULT_STATE.uiPrefs);
});

test('desktop_bridge: hybrid source resolution (auto, app, web)', () => {
  assert.equal(normalizeConnectionSource('APP'), 'app');
  assert.equal(normalizeConnectionSource('invalid'), 'auto');
  assert.equal(resolveEffectiveConnectionSource({ connectionSource: 'auto' }, { installed: true, deviceId: '' }), 'app');
  assert.equal(resolveEffectiveConnectionSource({ connectionSource: 'auto' }, { installed: false, deviceId: 'abc-123' }), 'app');
  assert.equal(resolveEffectiveConnectionSource({ connectionSource: 'auto' }, { installed: false, deviceId: '' }), 'web');
  assert.equal(resolveEffectiveConnectionSource({ connectionSource: 'web' }, { installed: true, deviceId: 'abc-123' }), 'web');
  assert.equal(resolveEffectiveConnectionSource({ connectionSource: 'app' }, { installed: false, deviceId: '' }), 'app');

  const webHeaders = buildClientIdentityHeaders({ connectionSource: 'web' }, { forClientTools: false, fallbackDeviceId: 'dev-w' });
  assert.equal(webHeaders.source, 'web');
  assert.equal(webHeaders.headers['francestudent-client-platform'], 'web_fs_ai');

  const appHeaders = buildClientIdentityHeaders({ connectionSource: 'app' }, { forClientTools: true, fallbackDeviceId: 'dev-a' });
  assert.equal(appHeaders.source, 'app');
  assert.equal(appHeaders.headers['francestudent-client-platform'], 'cli');

  const appRestHeaders = buildClientIdentityHeaders({ connectionSource: 'app' }, { forClientTools: false, fallbackDeviceId: 'dev-a' });
  assert.equal(appRestHeaders.source, 'app');
  assert.equal(appRestHeaders.headers['francestudent-client-platform'], 'web_fs_ai');
});

test('multi-account: isolated credentials, switching, quota tracking & failover', async () => {
  const prevEnv = process.env.FS_ATG_API_KEY;
  delete process.env.FS_ATG_API_KEY;
  try {
    const state = {
      ...structuredClone(DEFAULT_STATE),
      _ephemeral: true,
      cutoffPercent: 15,
      autoAccountFailover: true,
    };

    // Account 1 (default)
    await upsertAccountProfile(state, {
      id: 'default',
      label: 'Perso',
      apiKey: 'sk-account-1-secret',
      setActive: true,
    });
    // Account 2
    await upsertAccountProfile(state, {
      id: 'travail',
      label: 'Travail',
      apiKey: 'sk-account-2-secret',
      setActive: false,
    });

    const accounts = listAccounts(state);
    assert.equal(accounts.length, 2);
    assert.equal(accounts.find((a) => a.id === 'default').active, true);
    assert.equal(await resolveAuthToken(state), 'sk-account-1-secret');

    // Switch to account 2
    switchActiveAccount(state, 'travail');
    assert.equal(state.activeAccountId, 'travail');
    assert.equal(await resolveAuthToken(state), 'sk-account-2-secret');

    // Record low quota on 'travail', healthy quota on 'default'
    updateAccountQuotaSnapshot(state, 5);
    switchActiveAccount(state, 'default');
    updateAccountQuotaSnapshot(state, 82);
    switchActiveAccount(state, 'travail');

    // Auto failover from 'travail' (5% <= 15%) should switch to 'default' (82%)
    const fo = tryFailoverAccount(state, { reason: 'quota' });
    assert.equal(fo.switched, true);
    assert.equal(fo.to, 'default');
    assert.equal(await resolveAuthToken(state), 'sk-account-1-secret');

    // Respect autoAccountFailover = false
    state.autoAccountFailover = false;
    const foDisabled = tryFailoverAccount(state, { reason: 'quota' });
    assert.equal(foDisabled.switched, false);

    // Remove account 2
    await removeAccountProfile(state, 'travail');
    assert.equal(listAccounts(state).length, 1);
  } finally {
    if (prevEnv !== undefined) process.env.FS_ATG_API_KEY = prevEnv;
  }
});
