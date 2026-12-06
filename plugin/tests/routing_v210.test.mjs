import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP_STATE_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-v210-'));
process.env.FS_ATG_STATE_DIR = TMP_STATE_DIR;
after(() => {
  try { rmSync(TMP_STATE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});

const {
  CONNECTOR_VERSION,
  DEFAULT_STATE,
  DEFAULT_AGENTS,
  DEFAULT_IMAGE_MODELS,
  FULL_CASCADE_MAX_FALLBACK_MODELS,
  TASK_CATEGORIES,
  CATEGORY_ROUTING_MATRIX,
  pickModel,
  analyzeTaskIntent,
  buildCategoryFallbackChain,
  getRoutingSummaryMatrix,
  fetchImageGenerationModels,
  pickImageGenerationModel,
  orderModelsForAvailabilityTest,
  scoreModelPower,
  streamGeneration,
  streamGenerationWithRefusalFallback,
  testModelsAvailability,
  isQuotaExemptModel,
  clearGlobalCooldown,
} = await import('../fs_core.mjs');

const ALL_POOL = DEFAULT_AGENTS.map((a) => a.model);

test('v2.10.0 le mode de raisonnement (max / deep / standard / auto) a un impact réel sur les 12 catégories', () => {
  assert.equal(TASK_CATEGORIES.length, 12);

  // 1. Code & Architecture : Opus en Max, Sonnet en Approfondi, Haiku en Standard (eco)
  const codeArchPrompt = 'Fais une refonte complète d architecture multi-fichiers du moteur de routage';
  const rCodeMax = pickModel(codeArchPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 });
  const rCodeDeep = pickModel(codeArchPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 });
  const rCodeEcoStd = pickModel(codeArchPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'standard', routingProfile: 'eco' }, undefined, { quotaRemainingPct: 85 });
  assert.equal(rCodeMax.category, 'code_arch');
  assert.equal(rCodeMax.model, 'claude-opus-5-5');
  assert.equal(rCodeDeep.model, 'claude-sonnet-5-5');
  assert.equal(rCodeEcoStd.model, 'claude-haiku-5-5');
  assert.ok(rCodeMax.fallbackChain.length >= 12, 'cascade complète disponible en mode Maximum');

  // 2. Recherche Web : GPT-6.2 Astra bat Opus en Max ; GPT-6.2 Sol en Approfondi ; Mistral 0% en Standard
  const webPrompt = 'Fais une recherche web approfondie et un comparatif des frameworks JS 2026';
  const rWebMax = pickModel(webPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 });
  const rWebDeep = pickModel(webPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 });
  const rWebStd = pickModel(webPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'standard' }, undefined, { quotaRemainingPct: 85 });
  const rWebStdNoMistral = pickModel(webPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'standard', mistralFirstForSimple: false }, undefined, { quotaRemainingPct: 85 });
  assert.equal(rWebMax.category, 'web_research');
  assert.equal(rWebMax.model, 'gpt-6.2-astra');
  assert.equal(rWebDeep.model, 'gpt-6.2-sol');
  assert.equal(rWebStd.model, 'ministral-14b-latest');
  assert.equal(rWebStd.quotaBypass, true);
  assert.equal(rWebStdNoMistral.model, 'gpt-6-luna');

  // 3. Backend / Debug : GPT-6.2 Astra en Max, GPT-6.2 Sol en Approfondi, Luna en Standard Eco
  const backendPrompt = 'Corrige le bug SQL dans l endpoint /api/users';
  assert.equal(pickModel(backendPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-astra');
  assert.equal(pickModel(backendPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-sol');

  // 4. Frontend UI : Claude Opus en Max, Sonnet en Approfondi et Auto (jamais déclassé en Mistral sur une vraie UI)
  const uiPrompt = 'Crée une interface React Tailwind responsive avec animations';
  const rUiMax = pickModel(uiPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 });
  const rUiDeep = pickModel(uiPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 });
  const rUiAuto = pickModel(uiPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'auto' }, undefined, { quotaRemainingPct: 85 });
  assert.equal(rUiMax.category, 'code_frontend');
  assert.equal(rUiMax.model, 'claude-opus-5-5');
  assert.equal(rUiDeep.model, 'claude-sonnet-5-5');
  assert.equal(rUiAuto.model, 'claude-sonnet-5-5');

  // 5. Intégration / DevOps, Vision / Computer Use, Maths / Sécurité, 3D Blender, Exploration code
  const devopsPrompt = 'Configure le pipeline CI/CD GitHub Actions avec Docker et webhook Stripe';
  assert.equal(pickModel(devopsPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).category, 'integration_devops');
  assert.equal(pickModel(devopsPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-astra');
  assert.equal(pickModel(devopsPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-sol');

  const visionPrompt = 'Analyse cette capture d écran et clique sur le bouton Paramètres';
  assert.equal(pickModel(visionPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).category, 'vision_computer');
  assert.equal(pickModel(visionPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-astra');
  assert.equal(pickModel(visionPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.1-terra');

  const mathPrompt = 'Fais une preuve mathématique et une analyse statistique des percentiles P95';
  assert.equal(pickModel(mathPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).category, 'data_math');
  assert.equal(pickModel(mathPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-astra');
  assert.equal(pickModel(mathPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.2-sol');
  assert.equal(pickModel(mathPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'standard' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6-luna');

  const blenderPrompt = 'Écris un script Blender Python bpy pour modéliser une lampe 3D';
  assert.equal(pickModel(blenderPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).category, 'creative_3d');
  assert.equal(pickModel(blenderPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).model, 'claude-opus-5-5');
  assert.equal(pickModel(blenderPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 }).model, 'claude-sonnet-5-5');

  const searchPrompt = 'Trouve où est défini pickModel dans le projet';
  assert.equal(pickModel(searchPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 }).category, 'code_search');
  assert.equal(pickModel(searchPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6.1-terra');
  assert.equal(pickModel(searchPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'standard' }, undefined, { quotaRemainingPct: 85 }).model, 'ministral-14b-latest');

  // 6. Génération d'images IA : détectée et couplée au modèle d'image officiel selon l'effort
  const imgPrompt = 'Génère une illustration futuriste de Paris sous la pluie';
  const rImgMax = pickModel(imgPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 85 });
  const rImgDeep = pickModel(imgPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'deep' }, undefined, { quotaRemainingPct: 85 });
  const rImgStd = pickModel(imgPrompt, ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'standard' }, undefined, { quotaRemainingPct: 85 });
  assert.equal(rImgMax.category, 'image_generation');
  assert.equal(rImgMax.enableImageGen, true);
  assert.equal(rImgMax.imageGenerationModel, 'gpt-image-2.6-sunburst');
  assert.equal(rImgDeep.imageGenerationModel, 'gpt-image-2.6-flare');
  assert.equal(rImgStd.imageGenerationModel, 'gpt-image-2.5-flare');
});

test('v2.10.0 séparation stricte de Mistral et respect absolu des modèles désactivés (Non)', () => {
  for (const catId of TASK_CATEGORIES) {
    for (const effort of ['max', 'deep', 'standard']) {
      const { quotaChain, mistralChain } = buildCategoryFallbackChain(catId, ALL_POOL, DEFAULT_STATE, { effort });
      assert.ok(quotaChain.length >= 8, `quotaChain non vide pour ${catId}/${effort}`);
      assert.ok(quotaChain.every((id) => !isQuotaExemptModel(id)), `Mistral ne doit jamais être mélangé dans quotaChain (${catId}/${effort})`);
      assert.deepEqual(mistralChain, ['ministral-14b-latest']);
    }
  }

  // Si #1 (claude-opus-5-5) est désactivé (Non), Maximum démarre directement sur #2 sans jamais choisir Opus
  const deniedState = { ...DEFAULT_STATE, reasoningEffort: 'max', modelPolicies: { 'claude-opus-5-5': 'deny' } };
  const r = pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, deniedState, undefined, { quotaRemainingPct: 90 });
  assert.notEqual(r.model, 'claude-opus-5-5');
  assert.ok(!r.fallbackChain.includes('claude-opus-5-5'));

  // Si #1 (claude-opus-5-5) est réglé sur « À demander » (ask), pickModel propose l'approbation + alternatives allow
  const askState = { ...DEFAULT_STATE, reasoningEffort: 'max', modelPolicies: { 'claude-opus-5-5': 'ask' } };
  const rAsk = pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, askState, undefined, { quotaRemainingPct: 90 });
  assert.equal(rAsk.model, 'claude-opus-5-5');
  assert.equal(rAsk.needsApproval, true);
  assert.ok(rAsk.alternatives.length >= 2 && !rAsk.alternatives.includes('claude-opus-5-5'));
  const rApproved = pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, askState, undefined, { quotaRemainingPct: 90, approvedModel: 'claude-opus-5-5' });
  assert.equal(rApproved.model, 'claude-opus-5-5');
  assert.equal(rApproved.needsApproval, false);

  // À 0 % de quota : uniquement Mistral, jamais un modèle à quota
  const rZero = pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, { ...DEFAULT_STATE, reasoningEffort: 'max' }, undefined, { quotaRemainingPct: 0 });
  assert.equal(rZero.model, 'ministral-14b-latest');
  assert.equal(rZero.quotaBypass, true);
  assert.ok(rZero.fallbackChain.every((id) => isQuotaExemptModel(id)));

  // À 0 % si Mistral est désactivé -> erreur explicite sans toucher aux modèles à quota
  assert.throws(
    () => pickModel('Hello', ALL_POOL, { ...DEFAULT_STATE, modelPolicies: { 'ministral-14b-latest': 'deny' } }, undefined, { quotaRemainingPct: 0 }),
    /Aucun modèle Mistral hors-quota autorisé/i,
  );
});

test('v2.10.0 cascade complète jusqu’à 15 modèles dans l’ordre de catégorie + bascule Mistral sur CHAT_BUDGET_EXHAUSTED', async () => {
  clearGlobalCooldown();
  assert.ok(FULL_CASCADE_MAX_FALLBACK_MODELS >= 15);
  const { quotaChain, mistralChain } = buildCategoryFallbackChain('code_arch', ALL_POOL, DEFAULT_STATE, { effort: 'max' });
  const tried = [];
  const deleted = [];

  // Simule 10 échecs consécutifs -> doit descendre #1 -> #2 -> ... -> #11 exactement dans l'ordre, supprimer chaque chat orphelin et réussir au 11e
  try {
    const res = await streamGenerationWithRefusalFallback({
      state: { ...DEFAULT_STATE, modelPolicies: {}, blockedModels: [] },
      model: quotaChain[0],
      prompt: 'Refonte complète',
      fallbackChain: quotaChain,
      mistralFallbackChain: mistralChain,
      availableModels: ALL_POOL,
      maxFallbackAttempts: FULL_CASCADE_MAX_FALLBACK_MODELS,
      streamImpl: async ({ model, onChatId }) => {
        tried.push(model);
        const idx = tried.length;
        const cid = `orphan-${idx}`;
        onChatId?.(cid);
        if (idx <= 10) {
          const err = new Error(`HTTP 503 modèle saturé (${model})`);
          err.status = 503;
          err.chatId = cid;
          throw err;
        }
        return { text: `OK sur ${model}`, chatId: `ok-${idx}` };
      },
      deleteChatImpl: async (_st, cid) => { deleted.push(cid); return true; },
    });

    assert.equal(tried.length, 11);
    assert.deepEqual(tried, quotaChain.slice(0, 11));
    assert.equal(deleted.length, 10);
    assert.equal(res.model, quotaChain[10]);
    assert.ok(tried.every((m) => !isQuotaExemptModel(m)), 'Mistral reste séparé tant que le quota n’est pas épuisé');

    // Si 429 CHAT_BUDGET_EXHAUSTED survient au 1er essai -> saut immédiat vers la voie Mistral 0 %
    clearGlobalCooldown();
    const triedQuota = [];
    const resBudget = await streamGenerationWithRefusalFallback({
      state: { ...DEFAULT_STATE, modelPolicies: {}, blockedModels: [] },
      model: quotaChain[0],
      prompt: 'Refonte complète',
      fallbackChain: quotaChain,
      mistralFallbackChain: mistralChain,
      availableModels: ALL_POOL,
      maxFallbackAttempts: FULL_CASCADE_MAX_FALLBACK_MODELS,
      streamImpl: async ({ model, onChatId }) => {
        triedQuota.push(model);
        if (triedQuota.length === 1) {
          onChatId?.('orphan-budget');
          const err = new Error('HTTP 429 CHAT_BUDGET_EXHAUSTED');
          err.status = 429;
          err.chatId = 'orphan-budget';
          throw err;
        }
        return { text: 'Réponse hors-quota', chatId: 'ok-mistral' };
      },
      deleteChatImpl: async () => true,
    });
    assert.deepEqual(triedQuota, [quotaChain[0], 'ministral-14b-latest']);
    assert.equal(resBudget.model, 'ministral-14b-latest');
  } finally {
    clearGlobalCooldown();
  }
});

test('v2.10.0 analyse de disponibilité (Test IA) suit l’ordre du mode de raisonnement avec Mistral séparé', async () => {
  const samplePool = [
    'ministral-14b-latest',
    'gpt-6-luna',
    'claude-haiku-5-5',
    'gpt-6.1-terra',
    'gpt-6.2-sol',
    'claude-sonnet-5-5',
    'gpt-6.2-astra',
    'claude-opus-5-5',
  ];
  const runOrderFor = async (effort, category = 'code_arch') => {
    clearGlobalCooldown();
    const order = [];
    const deleted = [];
    try {
      const summary = await testModelsAvailability({
        state: { ...DEFAULT_STATE, modelPolicies: {}, blockedModels: [] },
        models: samplePool,
        reasoningEffort: effort,
        category,
        respectEffortOrder: true,
        cleanupChats: true,
        streamImpl: async ({ model, chatId, onChatId }) => {
          order.push(model);
          const cid = chatId || 'chat-order-test';
          onChatId?.(cid);
          return { text: 'yo', chatId: cid };
        },
        deleteChatImpl: async (_st, cid) => {
          deleted.push(cid);
          return true;
        },
      });
      return { order, summary, deleted };
    } finally {
      clearGlobalCooldown();
    }
  };

  // Maximum (code_arch) -> démarre par claude-opus-5-5 (meilleur), finit par Mistral séparé
  const maxRun = await runOrderFor('max', 'code_arch');
  assert.equal(maxRun.order[0], 'claude-opus-5-5');
  assert.equal(maxRun.order[maxRun.order.length - 1], 'ministral-14b-latest');
  assert.match(maxRun.summary.orderLabel, /Meilleur/i);

  // Maximum (web_research) -> démarre par gpt-6.2-astra (meilleur web)
  const webMaxRun = await runOrderFor('max', 'web_research');
  assert.equal(webMaxRun.order[0], 'gpt-6.2-astra');
  assert.equal(webMaxRun.order[webMaxRun.order.length - 1], 'ministral-14b-latest');

  // Approfondi (code_arch) -> démarre par claude-sonnet-5-5 (meilleur Approfondi), PAS Opus !
  const deepRun = await runOrderFor('deep', 'code_arch');
  assert.equal(deepRun.order[0], 'claude-sonnet-5-5');
  assert.equal(deepRun.order[deepRun.order.length - 1], 'ministral-14b-latest');
  assert.match(deepRun.summary.orderLabel, /Approfondi/i);

  // Standard (code_backend) -> démarre par gpt-6-luna (meilleur Standard), Mistral séparé en fin
  const stdRun = await runOrderFor('standard', 'code_backend');
  assert.equal(stdRun.order[0], 'gpt-6-luna');
  assert.equal(stdRun.order[stdRun.order.length - 1], 'ministral-14b-latest');
  assert.match(stdRun.summary.orderLabel, /Standard/i);
});

test('v2.10.0 découverte des modèles de génération d’images IA (Swagger OpenAPI + fallback + futur modèle)', async () => {
  // 1. Mock Swagger OpenAPI incluant un futur modèle gpt-image-3.0-sunburst
  const swaggerDoc = {
    components: {
      schemas: {
        UserPersonalizationDto: {
          properties: {
            imageGenerationModel: {
              enum: [
                'gpt-image-2',
                'gpt-image-2.5-flare',
                'gpt-image-2.5-sunburst',
                'gpt-image-2.6-flare',
                'gpt-image-2.6-sunburst',
                'gpt-image-3.0-sunburst',
              ],
            },
          },
        },
      },
    },
  };
  const mockFetch = async (url) => {
    if (String(url).includes('/v3/api-docs')) {
      return { ok: true, json: async () => swaggerDoc };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const live = await fetchImageGenerationModels(DEFAULT_STATE, { fetchImpl: mockFetch, force: true });
  assert.equal(live.source, 'swagger-openapi');
  assert.equal(live.models.length, 6);
  assert.equal(live.models[0].id, 'gpt-image-3.0-sunburst', 'futur modèle Gen 3.0 automatiquement classé #1');
  assert.equal(live.models[1].id, 'gpt-image-2.6-sunburst');
  assert.equal(live.models[2].id, 'gpt-image-2.6-flare');
  assert.equal(live.models[3].id, 'gpt-image-2.5-sunburst');

  // 2. Fallback hors ligne -> retourne les 5 modèles officiels triés du meilleur au plus léger
  const offline = await fetchImageGenerationModels(DEFAULT_STATE, {
    fetchImpl: async () => { throw new Error('offline'); },
    force: true,
  });
  assert.equal(offline.source, 'local-fallback');
  assert.deepEqual(
    offline.models.map((m) => m.id),
    ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2'],
  );

  // 3. Sélection par effort et préférence utilisateur
  assert.equal(pickImageGenerationModel('un chat', DEFAULT_IMAGE_MODELS, { reasoningEffort: 'max' }).model, 'gpt-image-2.6-sunburst');
  assert.equal(pickImageGenerationModel('un chat', DEFAULT_IMAGE_MODELS, { reasoningEffort: 'deep' }).model, 'gpt-image-2.6-flare');
  assert.equal(pickImageGenerationModel('logo vectoriel 4K', DEFAULT_IMAGE_MODELS, { reasoningEffort: 'deep' }).model, 'gpt-image-2.6-sunburst');
  assert.equal(pickImageGenerationModel('un chat', DEFAULT_IMAGE_MODELS, { reasoningEffort: 'standard' }).model, 'gpt-image-2.5-flare');
  assert.equal(pickImageGenerationModel('esquisse rapide', DEFAULT_IMAGE_MODELS, { reasoningEffort: 'auto' }).model, 'gpt-image-2.5-flare');
  assert.equal(pickImageGenerationModel('un chat', DEFAULT_IMAGE_MODELS, { reasoningEffort: 'standard', preferredImageModel: 'gpt-image-2.5-sunburst' }).model, 'gpt-image-2.5-sunburst');
});

test('v2.10.0 matrice récapitulative, versions synchronisées et refonte UI sans dégradés IA néon', () => {
  const matrix = getRoutingSummaryMatrix(ALL_POOL, DEFAULT_STATE, { imageModels: DEFAULT_IMAGE_MODELS });
  assert.equal(matrix.categories.length, 12);
  assert.deepEqual(matrix.mistralSeparated, ['ministral-14b-latest']);
  assert.equal(matrix.imageModels.length, 5);
  for (const row of matrix.categories) {
    assert.ok(CATEGORY_ROUTING_MATRIX[row.id]);
    assert.ok(row.primary.max && row.primary.deep && row.primary.standard && row.primary.auto);
    assert.ok(row.chains.max.length >= 10);
    assert.ok(row.chains.max.every((id) => !isQuotaExemptModel(id)));
  }

  // Versions synchronisées entre fs_core.mjs, package.json et plugin.json
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
  const pluginJson = JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url), 'utf-8'));
  assert.equal(CONNECTOR_VERSION, pkg.version);
  assert.equal(pluginJson.version, pkg.version);
  assert.match(pkg.version, /^2\.(1[0-9]|[2-9]\d)\.\d+$/);

  // Refonte UI : nouveaux contrôles présents, ARIA cohérente et absence de dégradés néon « IA »
  const html = readFileSync(new URL('../sidecars/fs_atg_panel/index.html', import.meta.url), 'utf-8');
  for (const id of [
    'routingPreviewStrip',
    'routingPreviewGrid',
    'openMatrixQuickBtn',
    'imageGenSeg',
    'modelsSubSeg',
    'subtab-models-catalog',
    'subtab-models-matrix',
    'models-sub-catalog',
    'models-sub-matrix',
    'matrixEffortSeg',
    'routingMatrixBody',
    'imageModelsSection',
    'fsImageModelSeg',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `élément #${id} présent dans le panneau`);
  }
  assert.doesNotMatch(html, /radial-gradient/i, 'aucun halo radial-gradient néon « IA »');
  assert.doesNotMatch(html, /#AF52DE|#5E5CE6|rgba\(\s*94\s*,\s*92\s*,\s*230/i, 'aucune teinte violette néon IA dans le thème');
});

test('v2.10.0 régression : classification des 12 catégories, mode Standard réel, Gen 3.0 images, customChain vide et orderModelsForAvailabilityTest', async () => {
  // 1. Classification précise (TypeScript ne déclenche plus code_backend sur rédaction/réécriture ; intégrale -> data_math ; compare en ligne -> web_research)
  const intentCases = [
    ['Rédige un article de blog structuré sur les bonnes pratiques TypeScript', 'text_writing'],
    ['Fais un résumé détaillé de ce texte juridique', 'text_writing'],
    ['Réécris ce fichier utils.ts proprement en TypeScript strict', 'code_arch'],
    ['Compare les performances de Bun vs Deno vs Node.js en ligne', 'web_research'],
    ['Calcule l intégrale et prouve la convergence de cette série', 'data_math'],
    ['Configure le pipeline CI/CD GitHub Actions avec Docker', 'integration_devops'],
    ['Crée un logo minimaliste SVG pour une startup fintech', 'image_generation'],
  ];
  for (const [prompt, expectedCat] of intentCases) {
    assert.equal(analyzeTaskIntent(prompt).category, expectedCat, `Mauvaise catégorie pour "${prompt}"`);
  }

  // 2. Mode Standard (profil Auto par défaut) abaisse réellement code_arch, integration_devops, vision_computer, creative_3d vers Léger
  const stdState = { ...DEFAULT_STATE, reasoningEffort: 'standard', routingProfile: 'auto' };
  assert.equal(pickModel('Refonte complète d architecture multi-fichiers', ALL_POOL, stdState, undefined, { quotaRemainingPct: 85 }).model, 'claude-haiku-5-5');
  assert.equal(pickModel('Configure un webhook Stripe avec Docker et CI/CD', ALL_POOL, stdState, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6-luna');
  assert.equal(pickModel('Analyse cette capture d écran et clique sur Paramètres', ALL_POOL, stdState, undefined, { quotaRemainingPct: 85 }).model, 'gpt-6-luna');
  assert.equal(pickModel('Écris un script Blender Python bpy pour une lampe 3D', ALL_POOL, stdState, undefined, { quotaRemainingPct: 85 }).model, 'claude-haiku-5-5');

  // 3. Futurs modèles d'images Gen 3.0 automatiquement choisis devant 2.6 + imageChains alignées dans la matrice
  const futureImgCatalog = ['gpt-image-3.0-sunburst', 'gpt-image-3.0-flare', ...DEFAULT_IMAGE_MODELS.map((m) => m.id)];
  assert.equal(pickImageGenerationModel('affiche 4k', futureImgCatalog, { reasoningEffort: 'max' }).model, 'gpt-image-3.0-sunburst');
  assert.equal(pickImageGenerationModel('illustration', futureImgCatalog, { reasoningEffort: 'deep' }).model, 'gpt-image-3.0-flare');
  const mx = getRoutingSummaryMatrix(ALL_POOL, DEFAULT_STATE, { imageModels: DEFAULT_IMAGE_MODELS });
  const imgRow = mx.categories.find((c) => c.id === 'image_generation');
  assert.equal(imgRow.imageChains.max[0], 'gpt-image-2.6-sunburst');
  assert.equal(imgRow.imageChains.deep[0], 'gpt-image-2.6-flare');
  assert.equal(imgRow.imageChains.standard[0], 'gpt-image-2.5-flare');

  // 4. scoreModelPower classe claude-sonnet-5-5 devant gpt-6.1-sol et gpt-6.1-terra
  assert.ok(scoreModelPower('claude-sonnet-5-5') > scoreModelPower('gpt-6.1-sol'));
  assert.ok(scoreModelPower('claude-sonnet-5-5') > scoreModelPower('gpt-6.1-terra'));

  // 5. orderModelsForAvailabilityTest partagé respecte includeDenied et correspond exactement à testModelsAvailability
  const deniedState = { ...DEFAULT_STATE, modelPolicies: { 'claude-sonnet-5-5': 'deny' } };
  const planNoDeny = orderModelsForAvailabilityTest(ALL_POOL, deniedState, { reasoningEffort: 'deep', category: 'code_arch', respectEffortOrder: true, includeDenied: false });
  const planWithDeny = orderModelsForAvailabilityTest(ALL_POOL, deniedState, { reasoningEffort: 'deep', category: 'code_arch', respectEffortOrder: true, includeDenied: true });
  assert.ok(!planNoDeny.ordered.includes('claude-sonnet-5-5'));
  assert.equal(planWithDeny.ordered[0], 'claude-sonnet-5-5');

  // 6. customChain filtrée à vide (seul modèle 'ask' non approuvé) ne bloque pas le repli vers les modèles autorisés
  clearGlobalCooldown();
  try {
    const res = await streamGenerationWithRefusalFallback({
      state: { ...DEFAULT_STATE, modelPolicies: { 'claude-opus-5-5': 'ask' }, blockedModels: [] },
      model: 'claude-opus-5-5',
      fallbackChain: ['claude-opus-5-5'],
      availableModels: ['claude-opus-5-5', 'gpt-6.2-sol', 'ministral-14b-latest'],
      prompt: 'Test fallback',
      streamImpl: async ({ model }) => ({ text: `OK ${model}`, chatId: 'c1' }),
      deleteChatImpl: async () => true,
    });
    assert.equal(res.model, 'gpt-6.2-sol');
  } finally {
    clearGlobalCooldown();
  }

  // 7. streamGeneration honore le paramètre reasoningEffort explicite (ne laisse pas state.reasoningEffort='max' fuiter sur un ping standard)
  const sentBodies = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_url, opts) => {
    sentBodies.push(JSON.parse(opts.body));
    const sse = 'data: {"type":"response.output_text.delta","delta":"yo"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":1,"output_tokens":1}}}\n\n';
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  try {
    await streamGeneration({
      state: { ...DEFAULT_STATE, _ephemeral: true, apiKey: 'sk-test', reasoningEffort: 'max', showReasoning: true },
      model: 'gpt-6.2-sol',
      agentMap: new Map(),
      prompt: 'yo',
      reasoningEffort: 'standard',
    });
    assert.equal(sentBodies.length, 1);
    assert.equal(sentBodies[0].reasoning, undefined, 'en effort standard (quotaSaver actif), reasoning ne doit pas être envoyé en high');
  } finally {
    globalThis.fetch = origFetch;
  }
});
