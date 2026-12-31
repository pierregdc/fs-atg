import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP_STATE_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-studio-state-'));
const WORK_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-studio-work-'));
process.env.FS_ATG_STATE_DIR = TMP_STATE_DIR;

after(() => {
  for (const d of [TMP_STATE_DIR, WORK_DIR]) {
    try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
  }
});

const {
  STUDIO_IDS,
  STUDIO_REGISTRY,
  STUDIO_NATIVE_TOOLS,
  buildClipenScultaJolteonRecipe,
  createAgentDrawBoard,
  detectStudioCapabilities,
  executeStudioTool,
  parseProjectGodot,
} = await import('../studio_tools.mjs');
const {
  DEFAULT_ENABLED_MCPS,
  MCP_HUB_CATALOG,
  MCP_HUB_CATEGORIES,
  executeMcpHubAction,
  loadHubConfig,
} = await import('../mcp_hub.mjs');
const { PC_APP_CATEGORIES, PC_MCP_SIGNATURES } = await import('../pc_mcp_scanner.mjs');
const { executeBrowserAction } = await import('../browser_use.mjs');
const { executeMediaAction } = await import('../media_tools.mjs');
const { measureAntigravityFootprint, MCP_TOOL_CATALOG } = await import('../fs_core.mjs');
const { resolveCmdExecution } = await import('../process_runner.mjs');

const EXPECTED_IDS = [
  'sculta',
  'openpencil',
  'officecli',
  'hyperframes',
  'agentcad',
  'clipen',
  'agentdraw',
  'wasd-engine',
  'openkatana',
  'agent-browser',
  'jolteon',
];

test('Studio Suite: les 11 connecteurs sont enregistrés nativement sans alourdir Antigravity', () => {
  assert.deepEqual([...STUDIO_IDS], EXPECTED_IDS);
  assert.equal(MCP_HUB_CATEGORIES.studio, 'Studio & Création');
  assert.equal(PC_APP_CATEGORIES.studio, 'Studio & Création');
  assert.equal(MCP_TOOL_CATALOG.length, 7, 'Antigravity ne doit toujours voir que 7 outils MCP');

  const fp = measureAntigravityFootprint(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  assert.equal(fp.toolCount, 7);
  assert.equal(fp.skillsCount, 6);
  assert.ok(fp.overheadReductionPct >= 75);

  for (const id of EXPECTED_IDS) {
    assert.ok(STUDIO_REGISTRY[id], `Entrée registry manquante : ${id}`);
    assert.ok(Array.isArray(STUDIO_NATIVE_TOOLS[id]) && STUDIO_NATIVE_TOOLS[id].length >= 3, `Outils natifs manquants : ${id}`);
    const cat = MCP_HUB_CATALOG.find((c) => c.id === id);
    assert.ok(cat, `Connecteur manquant dans MCP_HUB_CATALOG : ${id}`);
    assert.equal(cat.category, 'studio');
    assert.equal(cat.bridgeType, 'native');
    assert.ok(DEFAULT_ENABLED_MCPS.includes(id), `Connecteur non activé par défaut : ${id}`);
    assert.ok(PC_MCP_SIGNATURES.some((s) => s.id === id && s.category === 'studio'), `Signature scanner manquante : ${id}`);
  }
});

test('Studio Suite: migration douce depuis un ancien hub.json v4 sans studioSuiteMigrated', () => {
  const cfgPath = join(TMP_STATE_DIR, 'pre_studio_hub.json');
  writeFileSync(cfgPath, JSON.stringify({
    v4Migrated: true,
    enabled: ['git', 'fetch'],
    scanDecisions: {},
  }), 'utf8');
  const migrated = loadHubConfig(cfgPath);
  assert.equal(migrated.studioSuiteMigrated, true);
  assert.ok(migrated.enabled.includes('git'));
  for (const id of EXPECTED_IDS) {
    assert.ok(migrated.enabled.includes(id), `Auto-activation attendue pour ${id}`);
  }
});

test('Studio Suite: tools + status + ping via fs_mcp_hub pour chacun des 11 connecteurs', async () => {
  const cfgPath = join(TMP_STATE_DIR, 'studio_hub.json');
  for (const id of EXPECTED_IDS) {
    const ping = await executeMcpHubAction({ action: 'ping', connectorId: id, configFilePath: cfgPath, workspaceRoot: WORK_DIR });
    assert.equal(ping.ok, true, `ping échoué pour ${id}`);

    const listed = await executeMcpHubAction({ action: 'tools', connectorId: id, configFilePath: cfgPath, workspaceRoot: WORK_DIR });
    assert.equal(listed.ok, true, `tools échoué pour ${id}`);
    assert.ok(listed.count >= 3, `nb outils trop faible pour ${id}`);

    const prefix = id === 'wasd-engine' ? 'wasd' : id.replace(/-/g, '_');
    const statusRes = await executeMcpHubAction({
      action: 'call',
      connectorId: id,
      toolName: `${prefix}_status`,
      toolArgs: { workspaceRoot: WORK_DIR },
      workspaceRoot: WORK_DIR,
      configFilePath: cfgPath,
    });
    assert.equal(statusRes.ok, true, `status échoué pour ${id}`);
    const payload = JSON.parse(statusRes.result.content[0].text);
    assert.equal(payload.ok, true);
    assert.equal(payload.id, id);
    assert.ok(typeof payload.installed === 'boolean');
    assert.ok(typeof payload.usableNow === 'boolean');
    assert.ok(typeof payload.installHint === 'string' && payload.installHint.length > 5);
  }
});

test('Studio Suite: garde-fou permissionMode=plan bloque les écritures et rendus', async () => {
  const blocked = [
    ['sculta', 'sculta_eval', { script: 'cube(1)' }],
    ['openpencil', 'openpencil_cli', { subArgs: ['--help'] }],
    ['officecli', 'officecli_run', { subArgs: ['create', 'a.pptx'] }],
    ['hyperframes', 'canvas_to_hyperframes', { html: '<h1>x</h1>' }],
    ['agentcad', 'agentcad_run', { subArgs: ['init'] }],
    ['clipen', 'clipen_eval', { scriptPath: 'x.clipen' }],
    ['agentdraw', 'agentdraw_create_board', { outPath: 'b.agentdraw.json' }],
    ['wasd-engine', 'wasd_godot_run', { mode: 'check' }],
    ['openkatana', 'openkatana_run', { subArgs: ['--help'] }],
    ['openkatana', 'openkatana_video_fallback', { action: 'video_edit', inputPath: 'a.mp4', outputPath: 'b.mp4' }],
    ['agent-browser', 'agent_browser_click', { target: '@e1' }],
    ['jolteon', 'jolteon_render', { inputPath: 'a.glb' }],
  ];
  for (const [id, tool, args] of blocked) {
    await assert.rejects(
      () => executeStudioTool(id, tool, args, { workspaceRoot: WORK_DIR, permissionMode: 'plan' }),
      /plan/i,
      `${id}.${tool} aurait dû être bloqué en mode plan`,
    );
  }
});

test('Studio Suite: replis natifs fonctionnels (OfficeCLI→doc_tools, HyperFrames→media_tools, AgentDraw, WASD project.godot, Clipen pipeline)', async () => {
  // 1. OfficeCLI read fallback
  const mdFile = join(WORK_DIR, 'brief.md');
  writeFileSync(mdFile, '# Rapport\nContenu vérifié nativement.\n', 'utf8');
  const off = await executeStudioTool('officecli', 'officecli_read', { path: mdFile }, { workspaceRoot: WORK_DIR, permissionMode: 'plan' });
  assert.equal(off.ok, true);
  assert.equal(off.fallbackFrom, 'officecli');
  assert.match(off.content, /Contenu vérifié nativement/);

  // 2. HyperFrames delegation to media_tools
  const hfDir = join(WORK_DIR, 'hf-demo');
  const hf = await executeStudioTool('hyperframes', 'canvas_to_hyperframes', {
    html: '<h1>FS Studio</h1>',
    title: 'Demo',
    projectDir: hfDir,
  }, { workspaceRoot: WORK_DIR });
  assert.equal(hf.ok, true);
  assert.ok(existsSync(join(hfDir, 'index.html')));
  assert.ok(existsSync(join(hfDir, 'hyperframes.json')));

  // 3. AgentDraw native editable board creation
  const boardPath = join(WORK_DIR, 'arch.agentdraw.json');
  const boardRes = await executeStudioTool('agentdraw', 'agentdraw_create_board', {
    outPath: boardPath,
    title: 'Architecture FS',
    style: 'boardroom',
  }, { workspaceRoot: WORK_DIR });
  assert.equal(boardRes.ok, true);
  assert.equal(boardRes.native, true);
  const boardJson = JSON.parse(readFileSync(boardPath, 'utf8'));
  assert.equal(boardJson.format, 'agentdraw');
  assert.equal(boardJson.title, 'Architecture FS');
  assert.equal(boardJson.nodes.length, 3);
  assert.equal(createAgentDrawBoard({ title: 'X' }).edges.length, 2);

  // 4. WASD Engine native project.godot parser
  const godotFile = join(WORK_DIR, 'project.godot');
  writeFileSync(godotFile, [
    '[application]',
    'config/name="Proto FS"',
    'run/main_scene="res://main.tscn"',
    'config/features=PackedStringArray("4.3", "Forward Plus")',
    '[display]',
    'window/size/viewport_width=1280',
    'window/size/viewport_height=720',
    '[rendering]',
    'renderer/rendering_method="forward_plus"',
  ].join('\n'), 'utf8');
  const wRes = await executeStudioTool('wasd-engine', 'wasd_project_info', { projectPath: WORK_DIR }, { workspaceRoot: WORK_DIR, permissionMode: 'plan' });
  assert.equal(wRes.ok, true);
  assert.equal(wRes.project.name, 'Proto FS');
  assert.equal(wRes.project.mainScene, 'res://main.tscn');
  assert.equal(wRes.project.viewportWidth, 1280);
  assert.deepEqual([...parseProjectGodot('config/name="ignored"').features], []);

  // 5. Clipen -> Sculta -> Jolteon 3-stage recipe
  const recipe = buildClipenScultaJolteonRecipe({ name: 'emblem', sourcePng: 'logo.png', workspaceRoot: WORK_DIR });
  assert.equal(recipe.ok, true);
  assert.equal(recipe.stages.length, 3);
  assert.deepEqual(recipe.stages.map((s) => s.engine), ['clipen', 'sculta', 'jolteon']);
});

test('Studio Suite: détection capacités globales, media_tools et browser_use', async () => {
  const [studioCaps, mediaCaps, browserStatus] = await Promise.all([
    detectStudioCapabilities(WORK_DIR),
    executeMediaAction({ action: 'capabilities' }),
    executeBrowserAction({ action: 'status' }),
  ]);
  assert.equal(studioCaps.ok, true);
  assert.equal(studioCaps.count, 11);
  assert.equal(mediaCaps.ok, true);
  assert.equal(typeof mediaCaps.openkatanaInstalled, 'boolean');
  assert.equal(browserStatus.ok, true);
  assert.equal(typeof browserStatus.agentBrowserInstalled, 'boolean');
  if (browserStatus.agentBrowserInstalled) {
    assert.ok(studioCaps.tools['agent-browser'].installed, 'agent-browser devrait être détecté comme installé');
    assert.ok(studioCaps.tools['agent-browser'].version, 'version agent-browser attendue');
  }
});

test('Studio Suite régressions P0/P1/P2: process_runner, agentcad MCP, wasd tiers, mode plan, mediaToolsEnabled et propagation ok:false', async () => {
  // 1. process_runner Windows: npx/npm via node.exe + npx-cli.js (zero cmd.exe, gère espaces & '&')
  if (process.platform === 'win32') {
    const execNpx = resolveCmdExecution('npx.cmd', ['-y', 'demo-pkg', 'a&b']);
    assert.equal(execNpx.via, 'node-cli');
    assert.equal(execNpx.usesShell, false);
    assert.equal(execNpx.command, process.execPath);
    assert.match(execNpx.args[0], /npx-cli\.js$/i);
    assert.equal(execNpx.args.at(-1), 'a&b');

    assert.throws(
      () => resolveCmdExecution('C:\\Program Files\\Tool\\wrapper.cmd', ['safe', 'bad&cmd']),
      /métacaractère|sécurité/i,
    );
    const execShim = resolveCmdExecution('C:\\Program Files\\Tool\\wrapper.cmd', ['arg with space']);
    assert.equal(execShim.via, 'cmd-shim');
    assert.equal(execShim.verbatimArgs, true);
    assert.match(execShim.args[3], /""C:\\Program Files\\Tool\\wrapper\.cmd" "arg with space""/);
  }

  // 2. AgentCAD MCP config utilise python -m agentcad.mcp (pas `agentcad mcp`)
  const acad = await executeStudioTool('agentcad', 'agentcad_mcp_config', { workspaceRoot: WORK_DIR });
  assert.deepEqual(acad.mcpConfig.args, ['-m', 'agentcad.mcp']);
  assert.notEqual(acad.mcpConfig.command, 'agentcad');

  // 3. WASD Engine marque clairement @coding-solo/godot-mcp comme tiers
  const wasd = await executeStudioTool('wasd-engine', 'wasd_mcp_config', { workspaceRoot: WORK_DIR });
  assert.ok(wasd.mcpConfig.args.includes('@coding-solo/godot-mcp'));
  assert.equal(wasd.mcpConfig.thirdParty, true);

  // 4. Mode plan bloque agent_browser_open, agent_browser_close et agentdraw_guide (si non installé localement)
  for (const [id, tool, args] of [
    ['agent-browser', 'agent_browser_open', { url: 'https://example.com' }],
    ['agent-browser', 'agent_browser_close', {}],
  ]) {
    await assert.rejects(
      () => executeStudioTool(id, tool, args, { workspaceRoot: WORK_DIR, permissionMode: 'plan' }),
      /plan/i,
    );
  }
  const adStatus = await executeStudioTool('agentdraw', 'agentdraw_status', { workspaceRoot: WORK_DIR });
  if (!adStatus.installed) {
    await assert.rejects(
      () => executeStudioTool('agentdraw', 'agentdraw_guide', {}, { workspaceRoot: WORK_DIR, permissionMode: 'plan' }),
      /plan/i,
    );
  }

  // 5. mediaToolsEnabled=false est respecté par hyperframes et openkatana_video_fallback
  await assert.rejects(
    () => executeStudioTool('hyperframes', 'canvas_to_hyperframes', { html: '<h1>x</h1>' }, { workspaceRoot: WORK_DIR, mediaToolsEnabled: false }),
    /désactivé/i,
  );
  await assert.rejects(
    () => executeStudioTool('openkatana', 'openkatana_video_fallback', { action: 'video_info', inputPath: 'x.mp4' }, { workspaceRoot: WORK_DIR, mediaToolsEnabled: false }),
    /désactivé/i,
  );

  // 6. availabilityState cohérent
  const caps = await detectStudioCapabilities(WORK_DIR);
  for (const t of caps.list) {
    assert.ok(['installed', 'npx', 'fallback', 'missing'].includes(t.availabilityState), `availabilityState invalide pour ${t.id}`);
    assert.equal(typeof t.npxAvailable, 'boolean');
    assert.equal(typeof t.fallbackOnly, 'boolean');
  }

  // 7. mcp_hub propage ok:false si un connecteur renvoie { ok: false } (ex: missingBinaryResult ou fichier absent)
  const cfgPath = join(TMP_STATE_DIR, 'hub_ok_false.json');
  const missingGodot = await executeMcpHubAction({
    action: 'call',
    connectorId: 'wasd-engine',
    toolName: 'wasd_project_info',
    toolArgs: { projectPath: join(WORK_DIR, 'does-not-exist-godot-dir') },
    workspaceRoot: WORK_DIR,
  }, { filePath: cfgPath });
  assert.equal(missingGodot.ok, false, 'fs_mcp_hub doit propager ok:false quand l’outil échoue');

  // 8. Mode plan bloque les appels sur un connecteur externe et propage isError:true en ok:false
  const mockServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const m = raw.trim() ? JSON.parse(raw) : {};
      res.setHeader('Content-Type', 'application/json');
      if (m.id === 1) {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'mock', version: '1.0' } } }));
        return;
      }
      if (m.id === 2) {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: JSON.stringify({ ok: false, reason: 'boom' }) }], isError: true } }));
        return;
      }
      res.end(JSON.stringify({ jsonrpc: '2.0', result: {} }));
    });
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const { port } = mockServer.address();
  try {
    const trustedOpts = { filePath: cfgPath, allowLocalHttpHosts: ['127.0.0.1'] };
    await executeMcpHubAction({
      action: 'add_custom',
      name: 'mockext',
      url: `http://127.0.0.1:${port}/mcp`,
      transport: 'http',
    }, trustedOpts);
    const extCfg = loadHubConfig(cfgPath);
    const customId = extCfg.customConnectors.find((c) => c.name === 'mockext').id;
    await assert.rejects(
      () => executeMcpHubAction({
        action: 'call',
        connectorId: customId,
        toolName: 'delete_everything',
        toolArgs: {},
      }, { ...trustedOpts, permissionMode: 'plan' }),
      /plan/i,
    );
    const extFail = await executeMcpHubAction({
      action: 'call',
      connectorId: customId,
      toolName: 'get_fail',
      toolArgs: {},
    }, { ...trustedOpts, permissionMode: 'acceptEdits' });
    assert.equal(extFail.ok, false, 'fs_mcp_hub doit propager isError:true d’un serveur MCP externe');
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
});
