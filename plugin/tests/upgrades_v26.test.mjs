import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  parseComputerActionJson,
  mapImageCoordToDesktop,
  runAutonomousComputerLoop,
  compactPromptText,
  computeAdaptiveToolTurns,
  estimateFsQuotaAfter,
  refusalReasonFromText,
  syncAgentsRule,
  RULES_PATH,
  pickModel,
  DEFAULT_STATE,
  REASONING_EFFORTS,
  resolveEffectiveReasoningEffort,
  MCP_TOOL_CATALOG,
  buildFsCloudMcpPayload,
  streamGenerationWithRefusalFallback,
  ModelRefusalError,
  DEFAULT_MAX_FALLBACK_MODELS,
  clearGlobalCooldown,
  testModelsAvailability,
  QUOTA_STRATEGIES,
  QUOTA_STRATEGY_META,
  normalizeQuotaStrategy,
} from '../fs_core.mjs';
import { MCP_HUB_ACTIONS, executeMcpHubAction } from '../mcp_hub.mjs';
import {
  fitToolOutputs,
  createWorkspaceToolRunner,
  clearReadCache,
  readCacheSize,
  READ_CACHE_TTL_MS,
} from '../tools_engine.mjs';
import { writeFileSync } from 'node:fs';
import { COMPUTER_ACTIONS, executeComputerAction } from '../computer_use.mjs';
import { applyGithubUpdate, compareSemver, checkForGithubUpdate } from '../updater.mjs';
import { executeMediaAction } from '../media_tools.mjs';
import { GIT_ACTIONS, executeGitAction } from '../git_tools.mjs';
import { mergeJsonMcpConfig, mergeCodexTomlConfig, installForTargets } from '../cli.mjs';
import { BLENDER_ACTIONS, executeBlenderAction, buildCreateObjectPython, buildMaterialPython } from '../blender_tools.mjs';

test('COMPUTER_ACTIONS inclut wait_for et ocr_screen et bloque les écritures en mode plan', async () => {
  assert.ok(COMPUTER_ACTIONS.includes('wait_for'));
  assert.ok(COMPUTER_ACTIONS.includes('ocr_screen'));
  await assert.rejects(
    () => executeComputerAction({ action: 'click', x: 10, y: 10 }, { permissionMode: 'plan' }),
    /Lecture seule \(plan\)/i,
  );
});

test('parseComputerActionJson extrait les actions JSON fenced, inline et TERMINÉ', () => {
  const a1 = parseComputerActionJson('Je vois Deezer en bas à gauche.\n```json\n{"action":"click","x":120,"y":680,"coordSpace":"image"}\n```');
  assert.deepEqual(a1, { action: 'click', x: 120, y: 680, coordSpace: 'image' });

  const a2 = parseComputerActionJson('Je lance le raccourci {"action":"hotkey","keys":"ctrl+esc"} maintenant.');
  assert.deepEqual(a2, { action: 'hotkey', keys: 'ctrl+esc' });

  const a3 = parseComputerActionJson('TERMINÉ — Deezer est ouvert.');
  assert.equal(a3.action, 'done');
});

test('mapImageCoordToDesktop convertit correctement les coordonnées image redimensionnée vers pixels bureau', () => {
  const shotMeta = {
    width: 1280,
    height: 720,
    captureWidth: 2560,
    captureHeight: 1440,
    originX: 1920,
    originY: 0,
    scaleX: 2,
    scaleY: 2,
  };
  const mapped = mapImageCoordToDesktop(100, 200, shotMeta, 'image');
  assert.deepEqual(mapped, { x: 2120, y: 400 });

  const abs = mapImageCoordToDesktop(2120, 400, shotMeta, 'desktop');
  assert.deepEqual(abs, { x: 2120, y: 400 });
});

test('runAutonomousComputerLoop réutilise 1 seule discussion et dessine le viseur rouge après chaque clic', async () => {
  const shotCalls = [];
  const clickCalls = [];
  const streamChatIds = [];
  let turn = 0;

  const res = await runAutonomousComputerLoop({
    state: { computerUseEnabled: true },
    goal: 'Ouvre Deezer',
    model: 'gpt-6.1-terra',
    maxSteps: 4,
    executeComputerAction: async (params) => {
      if (params.action === 'windows') {
        return { ok: true, windows: [{ processName: 'explorer', title: 'Bureau' }] };
      }
      if (params.action === 'screenshot') {
        shotCalls.push(params);
        return {
          ok: true,
          path: 'C:\\fake\\shot.jpg',
          width: 1280,
          height: 720,
          captureWidth: 1920,
          captureHeight: 1080,
          originX: 0,
          originY: 0,
          scaleX: 1.5,
          scaleY: 1.5,
          bytes: 64_000,
          markerDrawn: Boolean(params.marker),
        };
      }
      if (params.action === 'click') {
        clickCalls.push(params);
        return { ok: true, action: 'click', cursor: { x: params.x, y: params.y } };
      }
      return { ok: true };
    },
    uploadFile: async () => `file-${shotCalls.length}`,
    streamTurn: async (req) => {
      turn++;
      streamChatIds.push(req.chatId ?? null);
      if (turn === 1) {
        return {
          chatId: 'chat-deezer-123',
          model: 'gpt-6.1-terra',
          text: 'Icône Deezer visible en bas à gauche.\n{"action":"click","x":100,"y":600,"coordSpace":"image"}',
        };
      }
      assert.match(req.prompt, /viseur ROUGE/i);
      return {
        chatId: 'chat-deezer-123',
        model: 'gpt-6.1-terra',
        text: 'Le clic a bien ouvert Deezer.\n{"action":"done","summary":"Deezer est ouvert."}',
      };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.finished, true);
  assert.equal(res.chatId, 'chat-deezer-123');
  assert.equal(res.stepsCount, 2);
  // 1ère étape : nouveau chat, 2ème étape : même chatId réutilisé
  assert.deepEqual(streamChatIds, [null, 'chat-deezer-123']);
  // 1ère capture sans marqueur JPEG 1280px, 2ème capture avec marqueur rouge aux coordonnées bureau mappées (150, 900)
  assert.equal(shotCalls.length, 2);
  assert.equal(shotCalls[0].format, 'jpeg');
  assert.equal(shotCalls[0].maxWidth, 1280);
  assert.equal(shotCalls[0].marker, undefined);
  assert.deepEqual(clickCalls[0], { action: 'click', x: 150, y: 900 });
  assert.equal(shotCalls[1].marker?.x, 150);
  assert.equal(shotCalls[1].marker?.y, 900);
});

test('runAutonomousComputerLoop s’arrête proprement sur action sensible (confirm)', async () => {
  const res = await runAutonomousComputerLoop({
    state: { computerUseEnabled: true },
    goal: 'Valide le paiement',
    maxSteps: 3,
    executeComputerAction: async (params) => {
      if (params.action === 'windows') return { ok: true, windows: [] };
      if (params.action === 'screenshot') return { ok: true, path: 'C:\\fake\\shot.jpg', width: 1280, height: 720, bytes: 50_000 };
      throw new Error('Ne doit pas exécuter une action sensible');
    },
    uploadFile: async () => 'file-1',
    streamTurn: async () => ({
      chatId: 'chat-safe',
      model: 'gpt-6.1-terra',
      text: '{"action":"confirm","reason":"Paiement bancaire détecté"}',
    }),
  });
  assert.equal(res.ok, false);
  assert.equal(res.needsConfirmation, true);
  assert.match(res.confirmationReason, /Paiement/i);
});

test('compareSemver & checkForGithubUpdate vérifient les releases taguées et SHA-256', async () => {
  assert.equal(compareSemver('2.7.0', '2.6.1') > 0, true);
  assert.equal(compareSemver('2.6.1', '2.6.1'), 0);
  assert.equal(compareSemver('2.5.0', '2.6.1') < 0, true);

  const expectedHash = 'a'.repeat(64);
  const tmpDir = mkdtempSync(join(tmpdir(), 'fs-atg-upd-rel-'));
  const metaFile = join(tmpDir, 'meta.json');
  try {
    const mockFetch = async (url) => {
      if (String(url).includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v9.9.9',
            name: 'Release 9.9.9',
            published_at: '2026-11-28T12:00:00Z',
            html_url: 'https://github.com/pierregdc/fs-atg/releases/tag/v9.9.9',
            assets: [{ name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/pierregdc/fs-atg/releases/download/v9.9.9/SHA256SUMS.txt' }],
          }),
        };
      }
      if (String(url).includes('SHA256SUMS.txt')) {
        return { ok: true, status: 200, text: async () => `${expectedHash}  v9.9.9.zip\n` };
      }
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    };
    const check = await checkForGithubUpdate({ fetchImpl: mockFetch, force: true, metaFile });
    assert.equal(check.ok, true);
    assert.equal(check.updateAvailable, true);
    assert.equal(check.remoteVersion, '9.9.9');
    assert.equal(check.releaseTag, 'v9.9.9');
    assert.equal(check.expectedSha256, expectedHash);
    assert.match(check.releaseZipUrl, /\/archive\/refs\/tags\/v9\.9\.9\.zip$/);

    // Un ZIP dont le SHA-256 ne correspond pas est rejeté avant écriture
    const badZipFetch = async (url) => {
      if (String(url).endsWith('.zip')) {
        return { ok: true, status: 200, arrayBuffer: async () => Buffer.alloc(2048, 1) };
      }
      return mockFetch(url);
    };
    await assert.rejects(
      () => applyGithubUpdate({ fetchImpl: badZipFetch, metaFile }),
      /SHA-256 invalide/i,
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('fs_media canvas_to_hyperframes génère un projet HyperFrames prêt au rendu', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fs-atg-hf-'));
  try {
    const res = await executeMediaAction({
      action: 'canvas_to_hyperframes',
      html: '<h1>Hello Video</h1>',
      title: 'Intro Demo',
      projectDir: dir,
      width: 1280,
      height: 720,
      fps: 30,
      duration: 4,
    });
    assert.equal(res.ok, true);
    assert.ok(existsSync(res.indexPath));
    assert.ok(existsSync(res.manifestPath));
    const manifest = JSON.parse(readFileSync(res.manifestPath, 'utf-8'));
    assert.equal(manifest.name, 'Intro Demo');
    assert.equal(manifest.fps, 30);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fs_git supporte stash_list en lecture seule', async () => {
  assert.ok(GIT_ACTIONS.includes('stash_list'));
  const { execFileSync } = await import('node:child_process');
  const tmpGit = mkdtempSync(join(tmpdir(), 'fs-atg-git-'));
  try {
    execFileSync('git', ['init'], { cwd: tmpGit, stdio: 'ignore' });
    const res = await executeGitAction({ action: 'stash_list', workspaceRoot: tmpGit });
    assert.equal(res.ok, true);
    assert.equal(res.action, 'stash_list');
    assert.ok(Array.isArray(res.entries));
  } finally {
    rmSync(tmpGit, { recursive: true, force: true });
  }
});

test('v2.7.0 rééquilibrage modèles : évite le tout-Sonnet et économise le quota par défaut', () => {
  const models = [
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-haiku-5-5',
    'gpt-6.2-sol',
    'gpt-6.1-terra',
    'gpt-6-luna',
    'gpt-6.2-astra',
    'ministral-14b-latest',
  ];
  assert.equal(DEFAULT_STATE.reasoningEffort, 'auto');
  assert.equal(DEFAULT_STATE.canvasMode, 'auto');
  assert.equal(DEFAULT_STATE.contextCompactPercent, 45);
  assert.equal(DEFAULT_STATE.quotaSaver, true);
  assert.equal(DEFAULT_STATE.mistralFirstForSimple, true);
  assert.equal(DEFAULT_STATE.autoUpdate, true);

  // Tâche simple / Q&R / recherche web -> Mistral hors-quota (0 % budget) séparé
  const rSimple = pickModel('Explique-moi brièvement ce qu’est une promesse JavaScript', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 80 });
  assert.equal(rSimple.model, 'ministral-14b-latest');
  assert.equal(rSimple.quotaBypass, true);
  assert.equal(rSimple.tier, 'exempt');

  const rWeb = pickModel('Cherche sur internet la dernière version de Node.js en 2026', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 80 });
  assert.equal(rWeb.model, 'ministral-14b-latest');
  assert.equal(rWeb.quotaBypass, true);

  // Backend / bug fix -> GPT Sol, pas Sonnet
  const rBackend = pickModel('Corrige le bug SQL dans l’endpoint /api/users', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 80 });
  assert.equal(rBackend.model, 'gpt-6.2-sol');

  // Petite retouche CSS/UI -> Light (Haiku / Luna) ou Mistral 0%, pas Sonnet
  const rShortUi = pickModel('Change la couleur du bouton CSS en bleu', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 80 });
  assert.ok(['claude-haiku-5-5', 'gpt-6-luna', 'ministral-14b-latest'].includes(rShortUi.model));

  // Documentation courte -> Light ou Mistral 0%
  const rDoc = pickModel('Mets à jour le README pour expliquer install.ps1', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 80 });
  assert.ok(['gpt-6-luna', 'claude-haiku-5-5', 'ministral-14b-latest'].includes(rDoc.model));

  // Design UI complexe -> Sonnet autorisé
  const rDesign = pickModel('Crée une maquette design glassmorphism complète en Svelte avec animations', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 80 });
  assert.equal(rDesign.model, 'claude-sonnet-5-5');

  // Budget < 40 % + tâche courte -> bascule Light automatique via quotaSaver
  const rLowBudget = pickModel('Ajoute un endpoint pour lister les utilisateurs', models, DEFAULT_STATE, undefined, { quotaRemainingPct: 30 });
  assert.ok(['gpt-6-luna', 'claude-haiku-5-5'].includes(rLowBudget.model));
  assert.equal(rLowBudget.reasoningEffort, 'standard');
});

test('updater refuse main.zip si api.github.com est rate-limité (403) ou sans release taguée', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'fs-atg-upd-'));
  const metaFile = join(tmpDir, 'meta.json');
  try {
    const mockFetch = async () => ({ ok: false, status: 403, json: async () => ({ message: 'API rate limit exceeded' }) });
    const res = await checkForGithubUpdate({ fetchImpl: mockFetch, force: true, metaFile });
    assert.equal(res.ok, true);
    assert.equal(res.updateAvailable, false);
    assert.equal(res.releaseTag, null);
    await assert.rejects(
      () => applyGithubUpdate({ fetchImpl: mockFetch, metaFile }),
      /main\.zip/i,
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('compactPromptText compresse les espaces redondants sans toucher aux blocs de code', () => {
  const input = 'Bonjour   voici   un    texte\n\n\n\navec   espaces   inutiles   ' + 'x'.repeat(200) + '\n```js\nconst  a  =  1;\n\n\nconst b = 2;\n```';
  const out = compactPromptText(input);
  assert.ok(out.includes('Bonjour voici un texte\n\navec espaces inutiles'));
  assert.ok(out.includes('const  a  =  1;\n\n\nconst b = 2;'));
});

test('fs_blender expose les actions 3D, génère l’addon bridge et bloque les écritures en mode plan', async () => {
  assert.ok(BLENDER_ACTIONS.includes('install_addon'));
  assert.ok(BLENDER_ACTIONS.includes('execute_python'));
  assert.ok(BLENDER_ACTIONS.includes('render'));
  assert.ok(BLENDER_ACTIONS.includes('export'));

  await assert.rejects(
    () => executeBlenderAction({ action: 'create_object', objectType: 'cube' }, { permissionMode: 'plan' }),
    /Lecture seule \(plan\)/i,
  );

  const pyObj = buildCreateObjectPython({ objectType: 'sphere', name: 'Planete', location: [1, 2, 3], color: [0.1, 0.4, 0.9, 1] });
  assert.match(pyObj, /primitive_uv_sphere_add/);
  assert.match(pyObj, /"Planete"/);

  const pyMat = buildMaterialPython({ name: 'Planete', materialName: 'Ocean', metallic: 0.8, roughness: 0.2 });
  assert.match(pyMat, /"Ocean"/);
  assert.match(pyMat, /0\.8/);

  const tmpDir = mkdtempSync(join(tmpdir(), 'fs-atg-blender-'));
  try {
    const outAddon = join(tmpDir, 'fs_atg_blender_bridge.py');
    const res = await executeBlenderAction({ action: 'install_addon', outputPath: outAddon });
    assert.equal(res.ok, true);
    assert.ok(existsSync(outAddon));
    assert.match(readFileSync(outAddon, 'utf-8'), /France Student \[ATG\] MCP Bridge/);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cli.mjs génère et fusionne les configs MCP JSON (Claude/Cursor/VSCode) et TOML (Codex) sans écraser', () => {
  const jsonOut = mergeJsonMcpConfig('{"mcpServers":{"other":{"command":"echo"}}}', {
    rootKey: 'mcpServers',
    serverPath: 'C:/test/mcp_server.mjs',
    clientId: 'claude',
  });
  const parsed = JSON.parse(jsonOut);
  assert.equal(parsed.mcpServers.other.command, 'echo');
  assert.equal(parsed.mcpServers['fs-atg'].command, 'node');
  assert.deepEqual(parsed.mcpServers['fs-atg'].args, ['C:/test/mcp_server.mjs']);

  const tomlOut = mergeCodexTomlConfig('model = "gpt-5"\n', { serverPath: 'C:/test/mcp_server.mjs' });
  assert.match(tomlOut, /model = "gpt-5"/);
  assert.match(tomlOut, /\[mcp_servers\.fs-atg\]/);
  assert.match(tomlOut, /FS_ATG_IDE = "codex"/);

  const tmpHome = mkdtempSync(join(tmpdir(), 'fs-atg-cli-'));
  try {
    const res = installForTargets({
      targets: ['claude', 'codex', 'cursor', 'antigravity'],
      serverPath: 'C:/test/mcp_server.mjs',
      home: tmpHome,
      appData: tmpHome,
      platform: 'win32',
    });
    assert.equal(res.length, 4);
    assert.ok(res.every((r) => r.ok));
    assert.ok(existsSync(join(tmpHome, '.claude.json')));
    assert.ok(existsSync(join(tmpHome, '.codex', 'config.toml')));
    assert.ok(existsSync(join(tmpHome, '.cursor', 'mcp.json')));
  } finally {
    rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('optimisations quota Antigravity et boost France Student (règle compacte, tours adaptatifs, refus chat, fitToolOutputs, cache ciblé)', async () => {
  // 1. Règle AGENTS.md compacte (< 2200 car.)
  syncAgentsRule(true, 'full');
  const ruleText = readFileSync(RULES_PATH, 'utf-8');
  assert.ok(ruleText.length < 2200, `AGENTS.md trop long (${ruleText.length} car.)`);
  assert.match(ruleText, /fs_delegate/);

  // 2. Budget de tours d'outils adaptatif
  assert.equal(computeAdaptiveToolTurns({ routingProfile: 'eco', reasoningEffort: 'standard' }), 5);
  assert.equal(computeAdaptiveToolTurns({ routingProfile: 'auto', reasoningEffort: 'deep', executionMode: 'plan' }), 6);
  assert.equal(computeAdaptiveToolTurns({ routingProfile: 'auto', reasoningEffort: 'deep', executionMode: 'apply' }), 8);
  assert.equal(computeAdaptiveToolTurns({ routingProfile: 'auto', reasoningEffort: 'max' }), 14);

  // 3. Détection du refus "Le chat [de] France Student ne peut pas servir d'agent..." pour repli auto
  assert.ok(refusalReasonFromText('Le chat France Student ne peut pas servir d’agent de codage pour modifier ton dépôt.'));
  assert.ok(refusalReasonFromText('Le chat de France Student ne peut pas servir de moteur à un outil externe.'));

  // 3b. Estimation du quota FS dès le début (0.2 % / tour, 0 % sur Ministral)
  const estSol = estimateFsQuotaAfter({ model: 'gpt-6.2-sol', remainingPct: 81.8, promptText: 'Refactor complet auth', hasTools: true, reasoningEffort: 'deep' });
  assert.equal(estSol.exempt, false);
  assert.equal(estSol.deltaPct, 1.2);
  assert.equal(estSol.afterPct, 80.6);
  const estMistral = estimateFsQuotaAfter({ model: 'ministral-14b-latest', remainingPct: 81.8, promptText: 'Test', hasTools: true });
  assert.equal(estMistral.exempt, true);
  assert.equal(estMistral.deltaPct, 0);
  assert.equal(estMistral.afterPct, 81.8);

  // 4. Plafonds fitToolOutputs réduits par défaut (8k/outil, 24k total)
  const big = [
    { callId: '1', output: 'a'.repeat(20_000) },
    { callId: '2', output: 'b'.repeat(20_000) },
    { callId: '3', output: 'c'.repeat(20_000) },
    { callId: '4', output: 'd'.repeat(20_000) },
  ];
  const fitted = fitToolOutputs(big);
  const totalLen = fitted.reduce((s, r) => s + r.output.length, 0);
  assert.ok(totalLen <= 24_500, `totalLen=${totalLen}`);
  assert.ok(fitted.every((r) => r.output.length <= 8_200));

  // 5. Cache lecture LRU (>=120s) avec invalidation ciblée sur edit_file
  assert.ok(READ_CACHE_TTL_MS >= 120_000);
  const tmpWs = mkdtempSync(join(tmpdir(), 'fs-atg-cache-'));
  try {
    writeFileSync(join(tmpWs, 'a.txt'), 'alpha\n', 'utf-8');
    writeFileSync(join(tmpWs, 'b.txt'), 'beta\n', 'utf-8');
    clearReadCache();
    const runner = createWorkspaceToolRunner({ workspaceRoot: tmpWs, permissionMode: 'acceptEdits' });
    await runner.execute({ callId: 'r1', name: 'read_file', arguments: { path: 'a.txt' } });
    await runner.execute({ callId: 'r2', name: 'read_file', arguments: { path: 'b.txt' } });
    assert.equal(readCacheSize(), 2);
    await runner.execute({ callId: 'w1', name: 'edit_file', arguments: { path: 'a.txt', old_string: 'alpha', new_string: 'alpha2' } });
    // b.txt reste en cache, seul a.txt a été invalidé
    assert.equal(readCacheSize(), 1);
  } finally {
    clearReadCache();
    rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('v2.9.1 raisonnement Auto, jauge liée au modèle choisi, panneau épuré et Hub MCP compatible France Student', async () => {
  // 1. Raisonnement Auto supporté et résolu selon la tâche
  assert.ok(REASONING_EFFORTS.includes('auto'));
  assert.equal(resolveEffectiveReasoningEffort('auto', { promptText: 'Explique let vs const' }), 'standard');
  assert.equal(resolveEffectiveReasoningEffort('auto', { promptText: 'Architecture sécurité complète multi-services' }), 'max');
  assert.equal(resolveEffectiveReasoningEffort('auto', { promptText: 'Corrige ce bug API', routingProfile: 'auto', quotaRemainingPct: 80 }), 'deep');
  assert.equal(resolveEffectiveReasoningEffort('auto', { promptText: 'Corrige ce bug API', routingProfile: 'eco' }), 'standard');

  // 2. Estimation quota liée au modèle : en mode Auto (sans modèle choisi), retourne null
  assert.equal(estimateFsQuotaAfter({ model: '', remainingPct: 80, promptText: 'Test' }), null);
  const estPicked = estimateFsQuotaAfter({ model: 'gpt-6.2-sol', remainingPct: 80, promptText: 'Corrige ce bug', reasoningEffort: 'auto', hasTools: true });
  assert.ok(estPicked && typeof estPicked.afterPct === 'number' && estPicked.afterPct < 80);

  // 3. Hub MCP enregistré dans le catalogue et compatible France Student Cloud (/mcp/servers)
  assert.ok(MCP_TOOL_CATALOG.some((t) => t.name === 'fs_mcp_hub'));
  for (const act of ['cloud_list', 'cloud_add', 'cloud_update', 'cloud_delete', 'sync_to_fs']) {
    assert.ok(MCP_HUB_ACTIONS.includes(act), `action manquante: ${act}`);
  }
  const payload = buildFsCloudMcpPayload({
    serverLabel: 'Context7',
    serverUrl: 'https://mcp.context7.com/mcp',
    description: 'Docs à jour',
    enabled: true,
  });
  assert.equal(payload.server_label, 'Context7');
  assert.equal(payload.server_url, 'https://mcp.context7.com/mcp');
  assert.equal(payload.enabled, true);

  const exportRes = await executeMcpHubAction({ action: 'export_config' });
  assert.equal(exportRes.ok, true);
  assert.ok(exportRes.config && typeof exportRes.config.mcpServers === 'object');

  // 4. mcp_server.mjs enregistre fs_mcp_hub et accepte reasoningEffort 'auto'
  const mcpSrc = readFileSync(new URL('../mcp_server.mjs', import.meta.url), 'utf-8');
  assert.match(mcpSrc, /registerTool\(\s*'fs_mcp_hub'/);
  assert.match(mcpSrc, /z\.enum\(\['auto',\s*'standard',\s*'deep',\s*'max'\]\)/);

  // 5. Panneau : visuel v3 restauré, #wsTarget conservé, bouton Auto raisonnement, carte MCP FS présente
  const html = readFileSync(new URL('../sidecars/fs_atg_panel/index.html', import.meta.url), 'utf-8');
  assert.match(html, /id="wsTarget"/);
  assert.match(html, /id="reasoningSeg"[\s\S]{0,200}data-effort="auto"/);
  assert.match(html, /id="fsMcpList"/);
  assert.match(html, /id="fsMcpSyncBtn"/);
});

test('v2.9.2 anti-spam conversations : supprime les chats orphelins sur repli, plafonne la cascade et garde 1 conv en Plan B', async () => {
  const deletedIds = [];
  const calledModels = [];
  const models = ['gpt-6.2-sol', 'claude-sonnet-5-5', 'gpt-6.1-terra', 'gpt-6-luna', 'claude-haiku-5-5'];

  // 1. Cascade avec 2 échecs créant des convs orphelines puis succès au 3e modèle -> les 2 orphelines sont supprimées
  const res = await streamGenerationWithRefusalFallback({
    state: { ...DEFAULT_STATE, modelPolicies: {}, blockedModels: [] },
    model: 'gpt-6.2-sol',
    availableModels: models,
    prompt: 'Corrige ce bug',
    streamImpl: async ({ model, onChatId }) => {
      calledModels.push(model);
      if (calledModels.length === 1) {
        onChatId?.('chat-orphan-1');
        throw new ModelRefusalError('Refus test', { chatId: 'chat-orphan-1' });
      }
      if (calledModels.length === 2) {
        onChatId?.('chat-orphan-2');
        const err = new Error('HTTP 502 Bad Gateway');
        err.status = 502;
        err.chatId = 'chat-orphan-2';
        throw err;
      }
      onChatId?.('chat-winner-3');
      return { text: 'Correction appliquée avec succès.', chatId: 'chat-winner-3', toolTurns: 0 };
    },
    deleteChatImpl: async (_st, id) => {
      deletedIds.push(id);
      return true;
    },
  });

  assert.equal(res.chatId, 'chat-winner-3');
  assert.equal(calledModels.length, 3);
  assert.deepEqual(deletedIds, ['chat-orphan-1', 'chat-orphan-2']);

  // 2. Une conversation persistante préexistante (request.chatId) ne doit JAMAIS être supprimée en cas d’échec
  const deletedPersist = [];
  const triedCap = [];
  try {
    await assert.rejects(
      () => streamGenerationWithRefusalFallback({
        state: { ...DEFAULT_STATE, modelPolicies: {}, blockedModels: [] },
        model: 'gpt-6.2-sol',
        chatId: 'chat-existing-persist',
        availableModels: models,
        maxFallbackAttempts: 2,
        prompt: 'Test cap',
        streamImpl: async ({ model, chatId, onChatId }) => {
          triedCap.push(model);
          const cid = chatId || `chat-new-${triedCap.length}`;
          onChatId?.(cid);
          throw new ModelRefusalError('Refus', { chatId: cid });
        },
        deleteChatImpl: async (_st, id) => {
          deletedPersist.push(id);
          return true;
        },
      }),
      /IA non dispo/i,
    );
  } finally {
    clearGlobalCooldown();
  }
  assert.equal(DEFAULT_MAX_FALLBACK_MODELS, 3);
  assert.equal(triedCap.length, 2, 'La cascade doit respecter maxFallbackAttempts');
  assert.ok(!deletedPersist.includes('chat-existing-persist'), 'Ne jamais supprimer le chat persistant préexistant');
  assert.deepEqual(deletedPersist, ['chat-new-2'], 'Seul le nouveau chat orphelin créé lors du fallback est supprimé');

  // 3. AGENTS.md impose 1 seul appel fs_delegate par demande tout en restant compact
  const agents = readFileSync(RULES_PATH, 'utf-8');
  assert.match(agents, /SEUL.*fs_delegate/i);
  assert.ok(agents.length <= 2200, `AGENTS.md trop long (${agents.length})`);
});

test('v2.9.3 bouton Test IA : envoie "yo" dans 1 seule conversation partagée puis la supprime', async () => {
  const seenCalls = [];
  const deleted = [];
  try {
    const summary = await testModelsAvailability({
      state: { ...DEFAULT_STATE },
      models: ['gpt-6.2-sol', 'claude-sonnet-5-5', 'ministral-14b-latest'],
      prompt: 'yo',
      cleanupChats: true,
      streamImpl: async ({ model, prompt, chatId, onChatId }) => {
        seenCalls.push({ model, prompt, chatId: chatId || null });
        const cid = chatId || 'chat-shared-test-1';
        onChatId?.(cid);
        if (model === 'claude-sonnet-5-5') {
          const e = new Error('HTTP 502 Bad Gateway');
          e.status = 502;
          e.chatId = cid;
          throw e;
        }
        return { text: 'yo!', chatId: cid };
      },
      deleteChatImpl: async (_st, cid) => {
        deleted.push(cid);
        return true;
      },
    });

    assert.equal(summary.ok, true);
    assert.equal(summary.prompt, 'yo');
    assert.equal(summary.total, 3);
    assert.equal(summary.availableCount, 2);
    assert.equal(summary.unavailableCount, 1);
    // Ministral 0% passe en premier pour ouvrir la conv unique, puis les autres réutilisent le même chatId
    assert.equal(seenCalls[0].model, 'ministral-14b-latest');
    assert.equal(seenCalls[0].chatId, null);
    assert.equal(seenCalls[1].chatId, 'chat-shared-test-1');
    assert.equal(seenCalls[2].chatId, 'chat-shared-test-1');
    assert.ok(seenCalls.every((c) => c.prompt === 'yo'));
    // 1 seule conversation créée au total et supprimée à la fin
    assert.equal(summary.chatsCreated, 1);
    assert.equal(summary.chatsCleaned, 1);
    assert.deepEqual(deleted, ['chat-shared-test-1']);
  } finally {
    clearGlobalCooldown();
  }

  const html = readFileSync(new URL('../sidecars/fs_atg_panel/index.html', import.meta.url), 'utf-8');
  assert.match(html, /id="testModelsBtn"/);
  assert.match(html, /id="modelTestBar"/);
  assert.match(html, /\/api\/models\/test/);
});

test('v2.12.0 stratégie quotas (Priorité FS / Mix / FS seul) + aperçu de gain au maintien', () => {
  assert.deepEqual([...QUOTA_STRATEGIES], ['fs_priority', 'balanced', 'fs_only']);
  assert.equal(DEFAULT_STATE.quotaStrategy, 'fs_priority');
  assert.equal(normalizeQuotaStrategy('mix'), 'balanced');
  assert.equal(normalizeQuotaStrategy('fs-only'), 'fs_only');
  assert.equal(normalizeQuotaStrategy('unknown'), 'fs_priority');

  for (const id of QUOTA_STRATEGIES) {
    const m = QUOTA_STRATEGY_META[id];
    assert.ok(m && m.agGainPctLabel && m.agGainPerTaskLabel && m.fsCostPerTaskLabel);
    assert.equal(m.agSharePct + m.fsSharePct, 100);
  }
  assert.ok(QUOTA_STRATEGY_META.fs_only.fsSharePct > QUOTA_STRATEGY_META.fs_priority.fsSharePct);
  assert.ok(QUOTA_STRATEGY_META.fs_priority.fsSharePct > QUOTA_STRATEGY_META.balanced.fsSharePct);

  const prevRule = readFileSync(RULES_PATH, 'utf-8');
  try {
    for (const strat of QUOTA_STRATEGIES) {
      syncAgentsRule(true, 'acceptEdits', strat);
      const txt = readFileSync(RULES_PATH, 'utf-8');
      assert.ok(txt.length <= 2200, `AGENTS.md trop long en mode ${strat} (${txt.length})`);
      assert.match(txt, /SEUL.*fs_delegate/i);
      assert.ok(txt.includes(strat), `AGENTS.md doit mentionner ${strat}`);
    }
  } finally {
    writeFileSync(RULES_PATH, prevRule, 'utf-8');
  }

  const html = readFileSync(new URL('../sidecars/fs_atg_panel/index.html', import.meta.url), 'utf-8');
  assert.match(html, /id="quotaStrategySeg"/);
  assert.match(html, /data-strategy="fs_priority"/);
  assert.match(html, /data-strategy="balanced"/);
  assert.match(html, /data-strategy="fs_only"/);
  assert.match(html, /id="strategyHoldPopover"/);
  assert.match(html, /showStrategyHoldPopover/);
});


test('le bilan distingue une vraie exécution des étapes de la checklist', async () => {
  const { createWorkspaceToolRunner } = await import('../tools_engine.mjs');
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'fs-atg-execution-'));
  let checklist;
  try {
    const runner = createWorkspaceToolRunner({
      workspaceRoot,
      permissionMode: 'full',
      onChecklist: (items) => { checklist = items; },
    });
    await runner.execute({
      callId: 'write',
      name: 'write_file',
      arguments: { path: 'verify.cjs', content: "require('node:assert/strict').equal(6 * 7, 42); console.log('fixture-ok');" },
    });
    await runner.execute({ callId: 'command', name: 'run_command', arguments: { command: 'node verify.cjs' } });
    await runner.execute({ callId: 'plan', name: 'run_command', arguments: { command: 'todo set "Écrire" "Vérifier"' } });
    await runner.execute({ callId: 'step', name: 'run_command', arguments: { command: 'todo done 1' } });

    assert.equal(runner.getFilesWritten().length, 1);
    const commands = runner.getCommandsRun();
    assert.equal(commands.length, 1);
    assert.equal(commands[0].exitCode, 0);
    assert.match(commands[0].output, /fixture-ok/);
    assert.equal(checklist[0].status, 'done');
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
  }
});

test('sécurité Hub MCP : permissionMode propagé, commandes stdio filtrées et URLs SSRF bloquées', async () => {
  const { MCP_HUB_CATALOG, queryHttpMcpServer, queryStdioMcpServer, validateStdioCommand } = await import('../mcp_hub.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'fs-atg-hub-v26-'));
  const filePath = join(dir, 'mcp_hub.json');
  const injectedConfigPath = join(dir, 'injected.json');
  try {
    // 1. Les points d'entrée MCP et sidecar transmettent permissionMode à executeMcpHubAction
    const mcpSrc = readFileSync(new URL('../mcp_server.mjs', import.meta.url), 'utf-8');
    assert.match(mcpSrc, /executeMcpHubAction\([\s\S]{0,160}permissionMode:\s*st\.permissionMode/);
    const panelSrc = readFileSync(new URL('../sidecars/fs_atg_panel/main.mjs', import.meta.url), 'utf-8');
    assert.match(panelSrc, /\/api\/mcp-hub[\s\S]{0,260}permissionMode:\s*state\.permissionMode/);

    // 2. Mode plan bloque configure, add_custom, ping et test, tout en gardant la lecture seule
    for (const readAction of ['status', 'list', 'search', 'export_config']) {
      const res = await executeMcpHubAction({ action: readAction }, { filePath, permissionMode: 'plan' });
      assert.equal(res.ok, true);
    }
    await assert.rejects(
      () => executeMcpHubAction(
        { action: 'configure', connectorId: 'canary-stdio', transport: 'stdio', command: 'npx', args: ['-y', '@upstash/context7-mcp'] },
        { filePath, permissionMode: 'plan' },
      ),
      /plan|Lecture seule/i,
    );
    await assert.rejects(
      () => executeMcpHubAction(
        { action: 'add_custom', name: 'Canary', command: 'npx', args: ['-y', '@upstash/context7-mcp'] },
        { filePath, permissionMode: 'plan' },
      ),
      /plan|Lecture seule/i,
    );
    await assert.rejects(
      () => executeMcpHubAction({ action: 'ping', connectorId: 'context7' }, { filePath, permissionMode: 'plan' }),
      /plan|Lecture seule/i,
    );
    await assert.rejects(
      () => executeMcpHubAction({ action: 'test', connectorId: 'context7' }, { filePath, permissionMode: 'plan' }),
      /plan|Lecture seule/i,
    );

    // 2b. Mode acceptEdits bloque le lancement stdio (ping/test) sans mode full ou approved
    await assert.rejects(
      () => executeMcpHubAction({ action: 'ping', connectorId: 'context7' }, { filePath, permissionMode: 'acceptEdits' }),
      /full|approbation/i,
    );
    await assert.rejects(
      () => executeMcpHubAction({ action: 'test', connectorId: 'context7' }, { filePath, permissionMode: 'acceptEdits' }),
      /full|approbation/i,
    );

    // 2c. params.configFilePath fourni par l'appelant est ignoré
    await executeMcpHubAction(
      { action: 'enable', connectorId: 'context7', configFilePath: injectedConfigPath },
      { filePath, permissionMode: 'acceptEdits' },
    );
    assert.equal(existsSync(injectedConfigPath), false);
    assert.equal(existsSync(filePath), true);

    // 3. Commandes stdio non autorisées et flags eval bloqués (configure, add_custom, queryStdioMcpServer)
    await assert.rejects(
      () => executeMcpHubAction(
        { action: 'configure', connectorId: 'canary-stdio', transport: 'stdio', command: process.execPath, args: ['-e', '1'] },
        { filePath, permissionMode: 'full' },
      ),
      /refusée|non autorisée|interdit/i,
    );
    await assert.rejects(
      () => executeMcpHubAction(
        { action: 'add_custom', name: 'canary-stdio', command: process.execPath, args: ['-e', '1'] },
        { filePath, permissionMode: 'full' },
      ),
      /refusée|non autorisée|interdit/i,
    );
    await assert.rejects(
      () => queryStdioMcpServer({ id: 'canary-stdio', command: 'npx', args: ['-y', '@upstash/context7-mcp', '-c', 'id'] }),
      /interdit/i,
    );
    for (const c of MCP_HUB_CATALOG.filter((item) => item.bridgeType === 'stdio')) {
      assert.doesNotThrow(() => validateStdioCommand(c.command, c.args), `Catalogue stdio invalide: ${c.id}`);
    }

    // 4. URLs loopback/privées rejetées (SSRF) dans configure, add_custom et queryHttpMcpServer
    await assert.rejects(
      () => executeMcpHubAction(
        { action: 'configure', connectorId: 'canary-http', transport: 'http', url: 'http://127.0.0.1:9999/internal-canary' },
        { filePath, permissionMode: 'full' },
      ),
      /SSRF|bloqué/i,
    );
    await assert.rejects(
      () => executeMcpHubAction(
        { action: 'add_custom', name: 'canary-http', url: 'http://127.0.0.1:9999/internal-canary' },
        { filePath, permissionMode: 'full' },
      ),
      /SSRF|bloqué/i,
    );
    await assert.rejects(
      () => queryHttpMcpServer({ id: 'canary-http', url: 'http://169.254.169.254/latest/meta-data/' }),
      /SSRF|bloqué/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
