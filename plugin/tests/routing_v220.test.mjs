import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP_STATE_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-v220-'));
process.env.FS_ATG_STATE_DIR = TMP_STATE_DIR;
after(() => {
  try { rmSync(TMP_STATE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});

const {
  CONNECTOR_VERSION,
  DEFAULT_STATE,
  DEFAULT_AGENTS,
  DEFAULT_IMAGE_MODELS,
  pickModel,
  fetchQuotaSnapshot,
  fetchAgentsAndModels,
  enrichModelsCatalog,
  getRoutingSummaryMatrix,
  testModelsAvailability,
  pickImageGenerationModel,
  buildCategoryFallbackChain,
  scoreCategoryAffinity,
  isQuotaExemptModel,
} = await import('../fs_core.mjs');

const ALL_POOL = DEFAULT_AGENTS.map((a) => a.model);

test('v2.20.0 Ultra répartit Fable (rédaction), Opus (code/UI), Astra (maths/API/web) et Sunburst (images 4K)', () => {
  assert.equal(CONNECTOR_VERSION, '2.20.1');
  const ultraState = { ...DEFAULT_STATE, reasoningEffort: 'max', routingProfile: 'quality' };

  // 1. Rédaction & synthèse -> Claude Fable 5.2
  const rWrite = pickModel('Rédige un article de blog structuré sur les bonnes pratiques TypeScript', ALL_POOL, ultraState, undefined, { quotaRemainingPct: 85 });
  assert.equal(rWrite.category, 'text_writing');
  assert.equal(rWrite.model, 'claude-fable-5-2');

  // 2. Code / Architecture & UI -> Claude Opus 5.5
  const rCode = pickModel('Refonte complète d architecture multi-fichiers du routeur', ALL_POOL, ultraState, undefined, { quotaRemainingPct: 85 });
  assert.equal(rCode.model, 'claude-opus-5-5');
  const rUi = pickModel('Crée une interface React Tailwind responsive avec animations', ALL_POOL, ultraState, undefined, { quotaRemainingPct: 85 });
  assert.equal(rUi.model, 'claude-opus-5-5');

  // 3. Backend / Maths / Recherche Web -> GPT-6.2 Astra
  const rMath = pickModel('Calcule l intégrale et prouve la convergence de cette série', ALL_POOL, ultraState, undefined, { quotaRemainingPct: 85 });
  assert.equal(rMath.model, 'gpt-6.2-astra');
  const rApi = pickModel('Corrige le bug SQL dans l endpoint /api/users', ALL_POOL, ultraState, undefined, { quotaRemainingPct: 85 });
  assert.equal(rApi.model, 'gpt-6.2-astra');

  // 4. Images IA -> GPT Image 2.6 Sunburst
  const rImg = pickModel('Génère une affiche minimaliste 4K de Paris', ALL_POOL, ultraState, undefined, { quotaRemainingPct: 85 });
  assert.equal(rImg.imageGenerationModel, 'gpt-image-2.6-sunburst');
});

test('v2.20.0 routage futur-proof : promeut automatiquement les futurs modèles (Claude 6, GPT-7, Gemini 4, Codestral 0%, Flux 2)', () => {
  const futurePool = [
    ...ALL_POOL,
    'claude-opus-6-0',
    'claude-fable-6-0',
    'gpt-7.0-astra',
    'gemini-4.0-pro',
    'deepseek-r2',
    'codestral-26-latest',
  ];
  const ultraState = { ...DEFAULT_STATE, reasoningEffort: 'max' };

  // Chaque futur leader prend automatiquement la tête de sa spécialité
  assert.equal(buildCategoryFallbackChain('code_arch', futurePool, ultraState, { effort: 'max' }).quotaChain[0], 'claude-opus-6-0');
  assert.equal(buildCategoryFallbackChain('text_writing', futurePool, ultraState, { effort: 'max' }).quotaChain[0], 'claude-fable-6-0');
  assert.equal(buildCategoryFallbackChain('data_math', futurePool, ultraState, { effort: 'max' }).quotaChain[0], 'gpt-7.0-astra');
  assert.ok(scoreCategoryAffinity('gemini-4.0-pro', 'vision_computer') >= 280);
  assert.ok(scoreCategoryAffinity('deepseek-r2', 'data_math') >= 280);

  // Codestral reste strictement isolé dans la voie 0 % hors-quota mais devient #1 0 % sur le code !
  const archChains = buildCategoryFallbackChain('code_arch', futurePool, ultraState, { effort: 'max' });
  assert.ok(archChains.quotaChain.every((id) => !isQuotaExemptModel(id)));
  assert.equal(archChains.mistralChain[0], 'codestral-26-latest');
  const zeroCode = pickModel('Refonte complète d architecture multi-fichiers', futurePool, ultraState, undefined, { quotaRemainingPct: 0 });
  assert.equal(zeroCode.model, 'codestral-26-latest');
  assert.equal(zeroCode.quotaBypass, true);

  // Futurs modèles d'images tiers (Flux 2 Pro / Gen 3) reconnus
  const imgPick = pickImageGenerationModel('affiche 4K', ['flux-2-pro', ...DEFAULT_IMAGE_MODELS.map((m) => m.id)], { reasoningEffort: 'max' });
  assert.ok(['gpt-image-2.6-sunburst', 'flux-2-pro'].includes(imgPick.model));
  const imgPick3 = pickImageGenerationModel('affiche 4K', ['flux-3.0-pro', ...DEFAULT_IMAGE_MODELS.map((m) => m.id)], { reasoningEffort: 'max' });
  assert.equal(imgPick3.model, 'flux-3.0-pro');
});

test('v2.20.0 mode Personnalisé (preferredModel) force le modèle choisi et bascule proprement sur Mistral à 0 %', () => {
  const customState = { ...DEFAULT_STATE, reasoningEffort: 'deep', preferredModel: 'gpt-6.1-terra' };
  const rPinned = pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, customState, undefined, { quotaRemainingPct: 80 });
  assert.equal(rPinned.model, 'gpt-6.1-terra');

  // À 0 % de quota, un preferredModel passif ne bloque pas la bascule de secours Mistral 0 %
  const rDepleted = pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, customState, undefined, { quotaRemainingPct: 0 });
  assert.equal(rDepleted.model, 'ministral-14b-latest');
  assert.equal(rDepleted.quotaBypass, true);

  // Vérification structure UI v2.20 (emblème FS, géométrie sub-pixel --p-ratio, tiroir Personnalisé)
  const html = readFileSync(new URL('../sidecars/fs_atg_panel/index.html', import.meta.url), 'utf-8');
  assert.match(html, /id="powerFsIco"/);
  assert.match(html, /id="powerTeamRow"/);
  assert.match(html, /id="powerCustomWrap"/);
  assert.match(html, /id="pcustTextList"/);
  assert.match(html, /id="pcustImgList"/);
  assert.match(html, /power-knob-rail/);
  assert.match(html, /power-fill-grad/);
  assert.match(html, /power-card\.is-auto/);
  assert.match(html, /translate3d\(calc\(var\(--p-ratio/);

  // Auto choisit seul entre Léger (0%), Standard (doc/texte), Élevé (backend/UI) et Ultra (architecture/complexe)
  const autoFreeState = { ...DEFAULT_STATE, reasoningEffort: 'auto', routingProfile: 'auto' };
  assert.equal(pickModel('Bonjour, comment ça va ?', ALL_POOL, autoFreeState, undefined, { quotaRemainingPct: 80 }).model, 'ministral-14b-latest');
  assert.equal(pickModel('Corrige une typo dans README.md', ALL_POOL, { ...autoFreeState, mistralFirstForSimple: false }, undefined, { quotaRemainingPct: 80 }).tier, 'light');
  assert.equal(pickModel('Corrige le bug SQL dans endpoint API', ALL_POOL, autoFreeState, undefined, { quotaRemainingPct: 80 }).tier, 'medium');
  assert.equal(pickModel('Refonte complète d architecture multi-fichiers et sécurité', ALL_POOL, autoFreeState, undefined, { quotaRemainingPct: 80 }).tier, 'heavy');
  assert.match(html, /v2\.20\.1/);
  assert.doesNotMatch(html, /radial-gradient/i);
});

test('la réserve protège aussi le seuil exact en Ultra et avec un modèle préféré', () => {
  const state = { ...DEFAULT_STATE, reasoningEffort: 'max', preferredModel: 'claude-opus-5-5', cutoffPercent: 15 };
  const task = 'Refonte complète de l’architecture du projet';
  for (const remaining of [15, 14.9, 0]) {
    const route = pickModel(task, ALL_POOL, state, undefined, { quotaRemainingPct: remaining });
    assert.ok(isQuotaExemptModel(route.model));
    assert.equal(route.quotaBypass, true);
    assert.ok(route.fallbackChain.every((id) => isQuotaExemptModel(id)));
  }
  assert.equal(pickModel(task, ALL_POOL, state, undefined, { quotaRemainingPct: 15.1 }).model, state.preferredModel);
});

test('le budget chat FS reste distinct des autres limites du compte', async (t) => {
  let chatBudget;
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(
    String(url).endsWith('/user/usage')
      ? { chatBudget, rateLimits: [{ remainingPercent: 2 }] }
      : { totalTokenCount: 1234 }
  ));
  const state = { _ephemeral: true, apiKey: 'fixture' };
  const unknown = await fetchQuotaSnapshot(state);
  assert.equal(unknown.remainingPct, null);
  assert.equal(unknown.totalTokens, 1234);
  chatBudget = { usedPercent: 37 };
  assert.equal((await fetchQuotaSnapshot(state)).remainingPct, 63);
  chatBudget = { remainingPercent: 0 };
  assert.equal((await fetchQuotaSnapshot(state)).remainingPct, 0);
});

test('Test IA évite les appels à quota à la réserve et compte le nettoyage effectif', async () => {
  const calls = [];
  let budgetReads = 0;
  const summary = await testModelsAvailability({
    state: { ...DEFAULT_STATE, cutoffPercent: 15 },
    models: ['gpt-6.2-sol', 'claude-opus-5-5', 'ministral-14b-latest'],
    readRemainingBudget: async () => {
      budgetReads++;
      return 15;
    },
    streamImpl: async ({ model, onChatId }) => {
      calls.push(model);
      onChatId('fixture');
      return { text: 'ok', chatId: 'fixture' };
    },
    deleteChatImpl: async () => false,
  });
  assert.deepEqual(calls, ['ministral-14b-latest']);
  assert.equal(summary.done, 1);
  assert.equal(summary.skippedForBudget, 2);
  assert.equal(budgetReads, 1);
  assert.equal(summary.chatsCleaned, 0);
});


test('les futurs modèles publiés alimentent automatiquement le catalogue et les paliers', async (t) => {
  const agentId = 'nouveau-modele-documentaire';
  const compact = 'nouvelle-famille-mini';
  const image = 'nouvelle-image-1';
  const models = [
    { id: agentId, name: 'Documentation', contextWindow: 700_000, owned_by: 'Nouveau fournisseur' },
    { id: compact, modalities: { output: ['text'] } },
    { id: image, modalities: { output: ['image'] } },
    { id: 'ancien-inactif', isActive: false },
  ];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const path = new URL(url).pathname;
    if (path === '/chats/agents') return Response.json([{ id: 42, model: agentId, isActive: true }]);
    if (path === '/models') return Response.json(models);
    return Response.json({ data: [] });
  });
  const state = { ...DEFAULT_STATE, _ephemeral: true, apiKey: 'fixture' };
  const bundle = await fetchAgentsAndModels(state);
  assert.deepEqual(bundle.ids, [agentId, compact]);
  const catalog = enrichModelsCatalog(bundle.ids, bundle.metaMap, state, models, { persist: false });
  assert.equal(catalog.find((model) => model.id === agentId).tier, 'heavy');
  assert.equal(catalog.find((model) => model.id === compact).tier, 'light');
  const matrix = getRoutingSummaryMatrix(bundle.ids, state, { metaMap: bundle.metaMap, imageModels: [{ id: image }] });
  const general = matrix.categories.find((category) => category.id === 'general');
  assert.equal(general.primary.standard, compact);
  assert.equal(general.primary.max, agentId);
  assert.equal(matrix.categories.find((category) => category.id === 'image_generation').imageModels.max, image);
});
