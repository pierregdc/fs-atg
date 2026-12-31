import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_STATE_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-v4-'));
process.env.FS_ATG_STATE_DIR = TMP_STATE_DIR;
after(() => {
  try { rmSync(TMP_STATE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  CONNECTOR_VERSION,
  MCP_TOOL_CATALOG,
  measureAntigravityFootprint,
  estimateAntigravityJobSavings,
  syncAgentsRule,
} = await import('../fs_core.mjs');
const {
  MCP_HUB_CATALOG,
  DEFAULT_ENABLED_MCPS,
  executeMcpHubAction,
  loadHubConfig,
} = await import('../mcp_hub.mjs');
const {
  PC_MCP_SIGNATURES,
  detectAntigravityPlugins,
  purgeLegacyScanEntries,
  syncAntigravityMcpEntry,
} = await import('../pc_mcp_scanner.mjs');
const { installFiles } = await import('../install_files.mjs');

test('v4.0.0 Empreinte Antigravity minimale : 7 outils MCP, 6 skills, règles compactes et zéro fs-scan-*', () => {
  assert.equal(CONNECTOR_VERSION, '4.0.0');
  const pkg = JSON.parse(readFileSync(join(PLUGIN_DIR, 'package.json'), 'utf8'));
  const pluginJson = JSON.parse(readFileSync(join(PLUGIN_DIR, 'plugin.json'), 'utf8'));
  assert.equal(pkg.version, '4.0.0');
  assert.equal(pluginJson.version, '4.0.0');
  assert.ok(pluginJson.suggestedPrompts.length <= 3, 'Antigravity limite suggestedPrompts à 3');

  // Exactement 7 outils exposés dans MCP_TOOL_CATALOG et mcp_server.mjs
  assert.equal(MCP_TOOL_CATALOG.length, 7);
  const expectedTools = ['fs_delegate', 'fs_job_status', 'fs_team', 'fs_undo', 'fs_memory', 'fs_mcp_hub', 'fs_status'];
  assert.deepEqual(MCP_TOOL_CATALOG.map((t) => t.name), expectedTools);
  const srvSrc = readFileSync(join(PLUGIN_DIR, 'mcp_server.mjs'), 'utf8');
  const registered = [...srvSrc.matchAll(/server\.registerTool\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(registered.sort(), [...expectedTools].sort());

  // Exactement 6 skills lean
  const skills = readdirSync(join(PLUGIN_DIR, 'skills')).sort();
  assert.deepEqual(skills, ['fs', 'mcp', 'patch', 'plan', 'quota', 'undo']);

  // Footprint & overhead reduction >= 75% vs v3 baseline
  const fp = measureAntigravityFootprint(PLUGIN_DIR);
  assert.equal(fp.toolCount, 7);
  assert.equal(fp.skillsCount, 6);
  assert.ok(fp.rulesBytes <= 1000, `rules/AGENTS.md trop long (${fp.rulesBytes} B)`);
  assert.ok(fp.overheadReductionPct >= 75, `Réduction d'empreinte attendue >= 75%, obtenu ${fp.overheadReductionPct}%`);

  // syncAgentsRule reste compact et compatible
  const prevRule = readFileSync(join(PLUGIN_DIR, 'rules', 'AGENTS.md'), 'utf8');
  try {
    syncAgentsRule(true, 'full', 'fs_priority');
    const synced = readFileSync(join(PLUGIN_DIR, 'rules', 'AGENTS.md'), 'utf8');
    assert.ok(synced.length <= 1000);
    assert.match(synced, /fs_delegate/);
    assert.match(synced, /Stitch|Chrome DevTools/);
  } finally {
    writeFileSync(join(PLUGIN_DIR, 'rules', 'AGENTS.md'), prevRule, 'utf8');
  }
});

test('v4.0.0 Hub MCP 100 % Productivité : zéro Discord/Roblox/Minecraft/Spotify/OBS et migration propre', () => {
  const forbidden = ['discord', 'roblox', 'minecraft', 'spotify', 'obs-studio', 'unity', 'unreal', 'godot', 'aseprite', 'sketchfab', 'telegram', 'home-assistant', 'solidworks', 'blender'];
  const catalogIds = MCP_HUB_CATALOG.map((c) => c.id);
  const scannerIds = PC_MCP_SIGNATURES.map((c) => c.id);
  for (const bad of forbidden) {
    assert.ok(!catalogIds.includes(bad), `Connecteur non-productivité trouvé dans MCP_HUB_CATALOG : ${bad}`);
    assert.ok(!scannerIds.includes(bad), `Connecteur non-productivité trouvé dans PC_MCP_SIGNATURES : ${bad}`);
  }
  assert.ok(MCP_HUB_CATALOG.length >= 25 && MCP_HUB_CATALOG.length <= 32);
  assert.ok(DEFAULT_ENABLED_MCPS.includes('git'));
  assert.ok(DEFAULT_ENABLED_MCPS.includes('fetch'));
  assert.ok(DEFAULT_ENABLED_MCPS.includes('documents'));
  assert.ok(DEFAULT_ENABLED_MCPS.includes('sqlite'));

  // Migration d'une ancienne config contenant discord/roblox les nettoie silencieusement
  const hubCfgPath = join(TMP_STATE_DIR, 'legacy_hub.json');
  writeFileSync(hubCfgPath, JSON.stringify({
    enabled: ['discord', 'roblox', 'blender', 'git', 'context7'],
    scanDecisions: { discord: { decision: 'allow' }, git: { decision: 'allow' } },
  }));
  const migrated = loadHubConfig(hubCfgPath);
  assert.ok(!migrated.enabled.includes('discord'));
  assert.ok(!migrated.enabled.includes('roblox'));
  assert.ok(migrated.enabled.includes('git'));
  assert.ok(migrated.enabled.includes('context7'));
  assert.equal(migrated.scanDecisions.discord, undefined);
});

test('v4.0.0 Exécution réelle bout-en-bout des 4 ponts MCP natifs (git, documents, sqlite, fetch) + custom MCP', async () => {
  const cfgPath = join(TMP_STATE_DIR, 'e2e_hub.json');
  const workDir = mkdtempSync(join(tmpdir(), 'fs-atg-mcp-e2e-'));
  try {
    // 1. Documents natif : lire un fichier Markdown / CSV
    const sampleDoc = join(workDir, 'notes.md');
    writeFileSync(sampleDoc, '# Plan v4\nObjectif : productivité pure.\n', 'utf8');
    const docTools = await executeMcpHubAction({ action: 'tools', connectorId: 'documents', configFilePath: cfgPath });
    assert.equal(docTools.ok, true);
    assert.ok(docTools.tools.some((t) => t.name === 'read_document'));
    const docRes = await executeMcpHubAction({
      action: 'call',
      connectorId: 'documents',
      toolName: 'read_document',
      toolArgs: { path: 'notes.md', workspaceRoot: workDir },
      workspaceRoot: workDir,
      configFilePath: cfgPath,
    });
    assert.equal(docRes.ok, true);
    assert.match(docRes.result.content[0].text, /productivit/i);

    // 2. SQLite natif (node:sqlite) : créer une vraie base et exécuter sqlite_tables + sqlite_query
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = join(workDir, 'test.sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO tasks (title) VALUES (\'Refonte v4\');');
    db.close();

    const tablesRes = await executeMcpHubAction({
      action: 'call',
      connectorId: 'sqlite',
      toolName: 'sqlite_tables',
      toolArgs: { dbPath },
      configFilePath: cfgPath,
    });
    assert.equal(tablesRes.ok, true);
    assert.match(tablesRes.result.content[0].text, /tasks/);

    const queryRes = await executeMcpHubAction({
      action: 'call',
      connectorId: 'sqlite',
      toolName: 'sqlite_query',
      toolArgs: { dbPath, sql: 'SELECT title FROM tasks' },
      configFilePath: cfgPath,
    });
    assert.equal(queryRes.ok, true);
    assert.match(queryRes.result.content[0].text, /Refonte v4/);

    // Sécurité : écriture SQL refusée en lecture seule
    await assert.rejects(
      () => executeMcpHubAction({
        action: 'call',
        connectorId: 'sqlite',
        toolName: 'sqlite_query',
        toolArgs: { dbPath, sql: 'DROP TABLE tasks' },
        configFilePath: cfgPath,
      }),
      /lecture seule/i,
    );

    // 3. Git natif : ping + tools + call git_status sur le repo fs-atg
    const gitTest = await executeMcpHubAction({
      action: 'test',
      connectorId: 'git',
      workspaceRoot: join(PLUGIN_DIR, '..'),
      configFilePath: cfgPath,
    });
    assert.equal(gitTest.ok, true);
    assert.equal(gitTest.toolsCount, 6);

    // 4. Fetch natif : ping + tools
    const fetchTest = await executeMcpHubAction({ action: 'test', connectorId: 'fetch', configFilePath: cfgPath });
    assert.equal(fetchTest.ok, true);
    assert.equal(fetchTest.toolsCount, 1);

    // 5. Custom MCP add / disable / remove
    const added = await executeMcpHubAction({
      action: 'add_custom',
      name: 'Docs Interne',
      category: 'notes',
      url: 'https://mcp.example.com/mcp',
      configFilePath: cfgPath,
    });
    assert.equal(added.ok, true);
    assert.equal(added.connector.id, 'docs-interne');
    const dis = await executeMcpHubAction({ action: 'disable', connectorId: 'docs-interne', configFilePath: cfgPath });
    assert.equal(dis.enabled, false);
    const rem = await executeMcpHubAction({ action: 'remove_custom', connectorId: 'docs-interne', configFilePath: cfgPath });
    assert.equal(rem.removed, true);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('v4.0.0 Zéro injection fs-scan-* dans mcp_config.json + installation portable + détection plugins', () => {
  const tmpMcp = join(TMP_STATE_DIR, 'mcp_config.json');
  writeFileSync(tmpMcp, JSON.stringify({
    mcpServers: {
      'fs-atg': { command: 'node', args: ['${PLUGIN_ROOT}/mcp_server.mjs'] },
      'fs-scan-discord': { command: 'npx', args: ['-y', 'discord-mcp'] },
      'fs-scan-roblox': { command: 'npx', args: ['-y', 'robloxstudio-mcp'] },
    },
  }));
  const purged = purgeLegacyScanEntries(tmpMcp);
  assert.deepEqual(purged.removed.sort(), ['fs-scan-discord', 'fs-scan-roblox']);
  const afterPurge = JSON.parse(readFileSync(tmpMcp, 'utf8'));
  assert.deepEqual(Object.keys(afterPurge.mcpServers), ['fs-atg']);

  // syncAntigravityMcpEntry ne réinjecte JAMAIS de serveur fs-scan-*
  const syncRes = syncAntigravityMcpEntry('github', { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] }, { configPath: tmpMcp });
  assert.equal(syncRes.managedInHub, true);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(tmpMcp, 'utf8')).mcpServers), ['fs-atg']);

  // installFiles crée une config portable et nettoie les skills obsolètes
  const installDir = mkdtempSync(join(tmpdir(), 'fs-atg-inst-v4-'));
  try {
    installFiles(installDir);
    const cfg = JSON.parse(readFileSync(join(installDir, 'mcp_config.json'), 'utf8'));
    assert.deepEqual(Object.keys(cfg.mcpServers), ['fs-atg']);
    assert.equal(cfg.mcpServers['fs-atg'].args[0], '${PLUGIN_ROOT}/mcp_server.mjs');
    assert.ok(existsSync(join(installDir, 'hooks.json')));
    assert.ok(existsSync(join(installDir, 'hooks', 'auto_delegate_hook.mjs')));
    assert.ok(existsSync(join(installDir, 'sidecars', 'fs_atg_panel', 'panel.css')));
    assert.ok(existsSync(join(installDir, 'sidecars', 'fs_atg_panel', 'panel-api.js')));
    assert.ok(existsSync(join(installDir, 'sidecars', 'fs_atg_panel', 'setup.css')));
    assert.ok(existsSync(join(installDir, 'sidecars', 'fs_atg_panel', 'setup.js')));
    assert.ok(existsSync(join(installDir, 'sidecars', 'fs_atg_panel', 'interactions.js')));
  } finally {
    rmSync(installDir, { recursive: true, force: true });
  }

  const compat = detectAntigravityPlugins();
  assert.equal(compat.ok, true);
});

test('v4.0.0 Interface Sidecar : visuel v3 restauré + auth preload/X-Sidecar-Token + routes v3/v4 complètes', () => {
  const panelDir = join(PLUGIN_DIR, 'sidecars', 'fs_atg_panel');
  const html = readFileSync(join(panelDir, 'index.html'), 'utf8');
  const css = readFileSync(join(panelDir, 'panel.css'), 'utf8');
  const apiJs = readFileSync(join(panelDir, 'panel-api.js'), 'utf8');
  const mainJs = readFileSync(join(panelDir, 'main.mjs'), 'utf8');

  // Garde-fou anti-401 : preload.js chargé + window.sidecar.fetch + repli X-Sidecar-Token
  assert.match(html, /<script\s+src="\/preload\.js"><\/script>/);
  assert.match(apiJs, /window\.sidecar\?\.fetch/);
  assert.match(apiJs, /X-Sidecar-Token/);

  // 4 onglets du dock inférieur restaurés + version v4.0.0 + onglet Extensions/MCP productivité unifié
  assert.match(html, /id="tab-dash"/);
  assert.match(html, /id="tab-models"/);
  assert.match(html, /id="tab-mcp"/);
  assert.match(html, /id="tab-settings"/);
  assert.match(html, /id="heroVerBadge">v4\.0\.0</);
  assert.match(html, /id="sysHealthCard"/);
  assert.match(html, /id="mcpVerifyAllBtn"/);
  assert.match(html, /id="mcpAddForm"/);
  assert.match(html, /data-mcat-cfg/);
  assert.match(html, /<option value="code">Code &amp; Dev<\/option>/);
  assert.doesNotMatch(html, /<option value="3d">/);
  assert.doesNotMatch(html, /id="computerUseInput"/);

  // Thèmes v3 (Bleu FS, Full Black, Liquid Glass) et routes serveur complètes
  assert.match(css, /--fs-accent/);
  for (const route of ['/api/state', '/api/live', '/api/guided', '/api/review', '/api/mcp/inspect', '/api/mcp/catalog-search', '/api/compatibility']) {
    assert.ok(mainJs.includes(`'${route}'`), `Route manquante dans main.mjs : ${route}`);
  }
  for (const asset of ['panel.css', 'panel-api.js', 'setup.css', 'setup.js', 'interactions.js']) {
    assert.ok(mainJs.includes(`'${asset}'`), `Asset statique manquant dans main.mjs : ${asset}`);
  }

  // Calcul honnête des économies mesurées
  const sav = estimateAntigravityJobSavings({
    executionMode: 'apply',
    receivedChars: 1200,
    agRequestChars: 220,
    agResponseChars: 420,
    toolTurns: 4,
    filesWritten: [{ path: 'src/a.js', charsWritten: 6000 }],
    commandsRun: [{ command: 'npm test', output: 'ok 12 tests', exitCode: 0 }],
  }, { waitedInline: true });
  assert.equal(sav.source, 'estimated-heuristic');
  assert.ok(sav.totalTokensSavedEst > 3000);
  assert.ok(sav.agDirectCostTokens < 300);
});

test('v4.0.0 Hook Auto-Délégation Antigravity (SessionStart + PreInvocation) & instructions MCP', async () => {
  const hooksCfg = JSON.parse(readFileSync(join(PLUGIN_DIR, 'hooks.json'), 'utf8'));
  assert.equal(hooksCfg['fs-atg-auto-delegate']?.enabled, true);
  assert.ok(Array.isArray(hooksCfg['fs-atg-auto-delegate']?.SessionStart));
  assert.ok(Array.isArray(hooksCfg['fs-atg-auto-delegate']?.PreInvocation));

  const { classifyAutoDelegation, evaluateHook } = await import('../hooks/auto_delegate_hook.mjs');
  const activeState = {
    autoDelegate: true,
    quotaStrategy: 'fs_priority',
    permissionMode: 'full',
    webSessionConfigured: true,
  };
  const workDir = PLUGIN_DIR;
  const artDir = mkdtempSync(join(tmpdir(), 'fs-atg-hook-art-'));

  try {
    // 1. SessionStart injecte une directive systemMessage protojson valide
    const startRes = evaluateHook({
      hookEventName: 'SessionStart',
      conversationId: 'conv-1',
      workspacePaths: [workDir],
      artifactDirectoryPath: artDir,
    }, activeState);
    assert.ok(Array.isArray(startRes.injectSteps) && startRes.injectSteps.length === 1);
    assert.match(startRes.injectSteps[0].systemMessage.systemMessage, /fs-atg_fs-atg/);
    assert.match(startRes.injectSteps[0].systemMessage.systemMessage, /fs_delegate/);
    assert.ok(startRes.injectSteps[0].systemMessage.systemMessage.includes(JSON.stringify(workDir)));

    // 2. PreInvocation (invocationNum === 0) sur tâche technique -> délègue avec workspace exact
    const techRes = evaluateHook({
      hookEventName: 'PreInvocation',
      invocationNum: 0,
      initialNumSteps: 1,
      conversationId: 'conv-1',
      workspacePaths: [workDir],
      artifactDirectoryPath: artDir,
      lastUserInput: 'Corrige le bug dans auth.ts et ajoute des tests unitaires complets',
    }, activeState);
    assert.equal(techRes.injectSteps?.length, 1);
    assert.match(techRes.injectSteps[0].systemMessage.systemMessage, /executionMode:"apply"/);
    assert.ok(techRes.injectSteps[0].systemMessage.systemMessage.includes(JSON.stringify(workDir)));

    // 3. Déduplication même au réveil d'une tâche de fond (initialNumSteps différent) et silence sur invocationNum > 0
    const dupRes = evaluateHook({
      hookEventName: 'PreInvocation',
      invocationNum: 0,
      initialNumSteps: 42,
      conversationId: 'conv-1',
      workspacePaths: [workDir],
      artifactDirectoryPath: artDir,
      lastUserInput: 'Corrige le bug dans auth.ts et ajoute des tests unitaires complets',
    }, activeState);
    assert.deepEqual(dupRes, {});

    const followUpRes = evaluateHook({
      hookEventName: 'PreInvocation',
      invocationNum: 1,
      initialNumSteps: 3,
      conversationId: 'conv-1',
      workspacePaths: [workDir],
      artifactDirectoryPath: artDir,
      lastUserInput: 'Corrige le bug dans auth.ts',
    }, activeState);
    assert.deepEqual(followUpRes, {});

    // 4. Respect des garde-fous : mode Manuel, non connecté, cooldown, natif, plugins spécialisés, salutations
    assert.equal(classifyAutoDelegation('Corrige ce bug Python dans app.py', { ...activeState, autoDelegate: false }).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Corrige ce bug Python dans app.py', { ...activeState, webSessionConfigured: false }).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Corrige ce bug Python dans app.py', { ...activeState, globalCooldown: { until: Date.now() + 60_000 } }).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Corrige ce bug en natif sans fs stp', activeState).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Crée un post Instagram sur Canva pour la marque', activeState).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Lis mes derniers mails dans Gmail', activeState).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Déploie le projet sur Firebase Hosting', activeState).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Salut !', activeState).shouldDelegate, false);

    // 5. Stratégies balanced vs fs_only + mode plan lecture seule
    assert.equal(classifyAutoDelegation('Renomme une variable ici', { ...activeState, quotaStrategy: 'balanced' }).shouldDelegate, false);
    assert.equal(classifyAutoDelegation('Refonte complète de l’architecture API multi-fichiers', { ...activeState, quotaStrategy: 'balanced' }).shouldDelegate, true);
    assert.equal(classifyAutoDelegation('Rédige une note de synthèse sur le projet actuel', { ...activeState, quotaStrategy: 'fs_only' }).shouldDelegate, true);
    assert.equal(classifyAutoDelegation('Analyse sans modifier le module auth.mjs', activeState).executionMode, 'plan');

    // 6. Serveur MCP embarque ses instructions natives + animations CSS présentes
    const srvSrc = readFileSync(join(PLUGIN_DIR, 'mcp_server.mjs'), 'utf8');
    const cssSrc = readFileSync(join(PLUGIN_DIR, 'sidecars', 'fs_atg_panel', 'panel.css'), 'utf8');
    assert.match(srvSrc, /MCP_SERVER_INSTRUCTIONS/);
    assert.match(cssSrc, /interpolate-size:\s*allow-keywords/);
    assert.match(cssSrc, /panel-enter-lively/);
    assert.match(cssSrc, /is-theme-switching/);
  } finally {
    rmSync(artDir, { recursive: true, force: true });
  }
});
