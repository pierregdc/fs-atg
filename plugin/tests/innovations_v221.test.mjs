import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP_STATE_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-v221-state-'));
const TMP_VAULT_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-v221-vault-'));
process.env.FS_ATG_STATE_DIR = TMP_STATE_DIR;
process.env.FS_ATG_USERDATA_DIR = TMP_VAULT_DIR;

after(() => {
  try { rmSync(TMP_STATE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
  try { rmSync(TMP_VAULT_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});

const {
  CONNECTOR_VERSION,
  DEFAULT_AGENTS,
  DEFAULT_STATE,
  STATE_PATH,
  WEB_SEARCH_PRESETS,
  activateRateLimitCredit,
  applyWebSearchPreset,
  buildComplexityDirective,
  cancelRemoteChatStream,
  manageDeskDockSandbox,
  deleteCustomWallpaper,
  detectPromptLanguage,
  fetchRateLimitCredits,
  fetchTokenUsageAnalytics,
  forkChatFromMessage,
  listWallpapers,
  loadState,
  pickModel,
  pruneStaleDirectChats,
  readWallpaperFile,
  resolveOptimalPromptCompression,
  saveCustomWallpaper,
  saveState,
  scoreTaskComplexity,
  searchCloudChats,
  syncWorkspaceToFsProject,
  toggleSavedMessage,
} = await import('../fs_core.mjs');

const ALL_POOL = DEFAULT_AGENTS.map((a) => a.model);
// Valid 1x1 transparent PNG base64 (>32 bytes)
const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('v2.21.0 Durable Vault: custom wallpapers, themes, glassMode and favorites survive full plugin state wipe', () => {
  assert.equal(CONNECTOR_VERSION, '4.0.0');

  const savedWp = saveCustomWallpaper({
    name: 'nebula-perso.png',
    dataUrl: TINY_PNG_DATA_URL,
  });
  assert.match(savedWp.id, /^custom-/);
  assert.equal(savedWp.label, 'nebula-perso');
  assert.ok(listWallpapers().some((w) => w.id === savedWp.id));

  const st = loadState();
  st.uiPrefs = {
    ...st.uiPrefs,
    theme: 'night',
    motion: 'lively',
    glassIntensity: 'intense',
    glassMode: true,
    wallpaperId: savedWp.id,
    wallpaperDim: 68,
    wallpaperBlur: 12,
    favorites: ['claude-opus-5-5', 'gpt-6.3-astra'],
  };
  st.webDomainPreset = 'dev_docs';
  saveState(st);
  assert.equal(existsSync(STATE_PATH), true);

  // Simulate Antigravity / plugin update wiping the plugin's internal .fsatg_state.json
  unlinkSync(STATE_PATH);
  assert.equal(existsSync(STATE_PATH), false);

  const restored = loadState();
  assert.equal(restored.uiPrefs.theme, 'night');
  assert.equal(restored.uiPrefs.glassMode, true);
  assert.equal(restored.uiPrefs.wallpaperId, savedWp.id);
  assert.equal(restored.uiPrefs.wallpaperDim, 68);
  assert.equal(restored.uiPrefs.wallpaperBlur, 12);
  assert.deepEqual(restored.uiPrefs.favorites, ['claude-opus-5-5', 'gpt-6.3-astra']);
  assert.equal(restored.webDomainPreset, 'dev_docs');

  const file = readWallpaperFile(savedWp.id);
  assert.ok(file && file.bytes.length > 32);
  assert.equal(file.mimeType, 'image/png');

  const del = deleteCustomWallpaper(savedWp.id);
  assert.equal(del.removed, true);
  assert.equal(readWallpaperFile(savedWp.id), null);
});

test('v2.21.0 Smart prompts: pasted-block complexity guard, major writing -> Fable 5.2, promptCompression & language detection', () => {
  const autoState = { ...structuredClone(DEFAULT_STATE), _ephemeral: true, reasoningEffort: 'auto', routingProfile: 'auto' };

  // Pasted 1000-char text to summarize must NOT burn Opus/Astra
  const pastedPrompt = `Résume ce texte en 3 points :\n${'Voici un paragraphe informatif très simple sur l histoire du train en Europe. '.repeat(14)}`;
  const cPasted = scoreTaskComplexity(pastedPrompt, { category: 'text_writing', intent: 'doc_edit' });
  assert.ok(['light', 'medium'].includes(cPasted.level), `expected light/medium, got ${cPasted.level}`);
  const rPasted = pickModel(pastedPrompt, ALL_POOL, autoState, undefined, { quotaRemainingPct: 90 });
  assert.ok(!/opus|astra|fable/i.test(rPasted.model), `should not burn heavy model on pasted summary, got ${rPasted.model}`);

  // Major writing escalates to heavy -> claude-fable-5-2 in Auto mode
  const rEssay = pickModel('Rédige une dissertation complète et un article de fond approfondi sur la philosophie des sciences', ALL_POOL, autoState, undefined, { quotaRemainingPct: 90 });
  assert.equal(rEssay.category, 'text_writing');
  assert.equal(rEssay.complexity.level, 'heavy');
  assert.equal(rEssay.model, 'claude-fable-5-2');

  // Adaptive server promptCompression
  assert.equal(resolveOptimalPromptCompression({ category: 'code_arch', complexityLevel: 'heavy', executionMode: 'apply', quotaRemainingPct: 80 }), 'lite');
  assert.equal(resolveOptimalPromptCompression({ category: 'code_backend', complexityLevel: 'medium', executionMode: 'patch', quotaRemainingPct: 80 }), 'lite');
  assert.equal(resolveOptimalPromptCompression({ category: 'general', complexityLevel: 'medium', executionMode: 'apply', quotaRemainingPct: 22 }), 'ultra');
  assert.equal(resolveOptimalPromptCompression({ category: 'web_research', complexityLevel: 'light', executionMode: 'plan', quotaRemainingPct: 80 }), 'standard');

  // Language & directive helpers
  assert.equal(detectPromptLanguage('Please explain how this function works and fix the return value'), 'en');
  assert.equal(detectPromptLanguage('Explique comment fonctionne cette fonction'), 'fr');
  assert.match(buildComplexityDirective({ complexityLevel: 'trivial', category: 'general', executionMode: 'apply' }), /1 à 3 phrases/);
  assert.match(buildComplexityDirective({ complexityLevel: 'heavy', category: 'creative_3d', executionMode: 'apply' }), /PBR/);

  // Stale >7d directChats pruning
  const now = Date.now();
  const dummy = {
    directChats: { fresh: 'chat-1', old: 'chat-2' },
    directChatTimestamps: { fresh: now - 1000, old: now - 9 * 24 * 3600 * 1000 },
  };
  const removed = pruneStaleDirectChats(dummy, { now });
  assert.equal(removed, 1);
  assert.deepEqual(dummy.directChats, { fresh: 'chat-1' });
});

test('v2.21.0 Official OpenAPI wrappers: stream cancel, fork, web presets, analytics, power-ups, project sync, cloud search & deskdock', async () => {
  const calls = [];
  const mockFsJson = async (_st, method, path, body) => {
    calls.push({ method, path, body });
    if (path.endsWith('/stream/cancel')) return { ok: true };
    if (method === 'PATCH' && path.includes('/messages/')) return { chatId: 'forked-chat-77' };
    if (method === 'PUT' && path === '/user/web-search-domains') return { ok: true };
    if (path.startsWith('/user/tokenusage')) {
      return {
        promptTokenCount: 12000,
        candidatesTokenCount: 8000,
        reasoningTokenCount: 2500,
        totalTokenCount: 22500,
        last7DaysTokenUsage: [{ date: '2026-12-18', inputTokens: 2000, outputTokens: 1500, totalTokens: 3500 }],
      };
    }
    if (path === '/user/rate-limit-credits') return { availableCount: 2, resets: [{ id: 'r1' }] };
    if (path === '/user/rate-limit-credits/activate') return { activated: true };
    if (method === 'GET' && path === '/projects') return [];
    if (method === 'POST' && path === '/projects') return { id: 'proj-42', name: body.name };
    if (method === 'PUT' && path.includes('/projects/proj-42/chats/')) return { ok: true };
    if (path.startsWith('/chats/search')) return [{ id: 'c-10', title: 'Chat 3D', snippet: 'Three.js' }];
    if (path.includes('/saved-messages/')) return { ok: true };
    if (method === 'GET' && path === '/deskdock') return { id: 'dd-1', state: 'running', mcp_server_id: 'mcp-dd' };
    if (method === 'PATCH' && path === '/user/@me') return { pets: body.pets };
    return {};
  };
  const persUpdates = [];
  const mockPers = async (_st, patch) => { persUpdates.push(patch); return patch; };
  const st = { _ephemeral: true };

  const cRes = await cancelRemoteChatStream(mockFsJson, st, 'chat-abc');
  assert.equal(cRes.cancelled, true);
  assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/chats/chat-abc/stream/cancel'));

  const fRes = await forkChatFromMessage(mockFsJson, st, { chatId: 'chat-abc', messageId: 'msg-9', content: 'Nouvelle piste' });
  assert.equal(fRes.forkChatId, 'forked-chat-77');

  const wRes = await applyWebSearchPreset(mockFsJson, mockPers, st, 'dev_docs');
  assert.equal(wRes.presetId, 'dev_docs');
  const putDomains = calls.find((c) => c.method === 'PUT' && c.path === '/user/web-search-domains');
  assert.equal(putDomains.body.filterType, 'allowlist');
  assert.ok(putDomains.body.allowedDomains.includes('github.com'));
  assert.equal(persUpdates[0].webSearchMode, 'filtered');
  assert.ok(WEB_SEARCH_PRESETS.science.allowedDomains.includes('arxiv.org'));

  const aRes = await fetchTokenUsageAnalytics(mockFsJson, st, { days: 30, force: true });
  assert.equal(aRes.totalTokens, 22500);
  assert.equal(aRes.last7Days.length, 1);

  const pCredits = await fetchRateLimitCredits(mockFsJson, st, { force: true });
  assert.equal(pCredits.availableCount, 2);
  const pAct = await activateRateLimitCredit(mockFsJson, st);
  assert.equal(pAct.ok, true);

  const projRes = await syncWorkspaceToFsProject(mockFsJson, st, {
    workspaceRoot: 'C:/Users/peter/Documents/FS IDE NEW',
    chatId: 'chat-abc',
    customInstructions: 'Toujours tester',
  });
  assert.equal(projRes.created, true);
  assert.equal(projRes.projectId, 'proj-42');
  assert.equal(projRes.name, '[ATG] FS IDE NEW');
  assert.equal(projRes.attachedChatId, 'chat-abc');

  const sRes = await searchCloudChats(mockFsJson, st, 'Three.js', 5);
  assert.equal(sRes.items[0].id, 'c-10');

  const bRes = await toggleSavedMessage(mockFsJson, st, { chatId: 'chat-abc', messageId: 'msg-9', save: true });
  assert.equal(bRes.saved, true);

  const ddRes = await manageDeskDockSandbox(mockFsJson, st, 'status');
  assert.equal(ddRes.state, 'running');
});
