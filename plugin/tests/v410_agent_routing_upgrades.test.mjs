import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const TMP_STATE = mkdtempSync(join(tmpdir(), 'fs-atg-upgrades-'));
test.after(() => { try { rmSync(TMP_STATE, { recursive: true, force: true }); } catch { /* ignore */ } });

const {
  buildOrchestratorPlanningPrompt,
  parseOrchestratorPlan,
} = await import('../agent_orchestrator.mjs');
const { DEFAULT_STATE, computeAdaptiveToolTurns, pickModel } = await import('../fs_core.mjs');
const { classifyAutoDelegation, syncWorkspaceFromHook } = await import('../hooks/auto_delegate_hook.mjs');

const READONLY_SPECIALISTS = [
  { id: 'verificateur', name: 'Vérificateur', description: 'Audit sécurité', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } },
  { id: 'design', name: 'Design', description: 'Audit UI/CSS', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } },
];

test('routage intelligent : paliers exempt -> light -> medium -> heavy (actuels + futurs)', () => {
  const pool = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-5.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'claude-opus-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'ministral-14b-latest'];
  const st = { ...DEFAULT_STATE, reasoningEffort: 'auto' };

  const qa = pickModel('Quelle est la différence entre let et const ?', pool, st, undefined, { useClientTools: false, executionMode: 'plan', quotaRemainingPct: 90 });
  assert.equal(qa.model, 'ministral-14b-latest');

  const analysisNoTools = pickModel('Analyse cette architecture et propose 5 améliorations sur le routage et les quotas.', pool, st, undefined, { useClientTools: false, executionMode: 'plan', quotaRemainingPct: 90 });
  assert.equal(analysisNoTools.tier, 'exempt');

  const auditTools = pickModel('Audit rapide strictement en lecture seule : vérifie --fs-blue dans les CSS racine.', pool, st, undefined, { useClientTools: true, executionMode: 'plan', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 });
  assert.equal(auditTools.tier, 'light');

  const lightCode = pickModel('Corrige le bouton Annuler pour fermer le panneau proprement.', pool, st, undefined, { useClientTools: true, executionMode: 'apply', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 });
  assert.equal(lightCode.tier, 'light');

  const midCode = pickModel('Ajoute une route REST /api/health avec validation JSON et tests unitaires.', pool, st, undefined, { useClientTools: true, executionMode: 'apply', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 });
  assert.equal(midCode.tier, 'medium');

  const heavyCode = pickModel('Refonte architecture complète multi-fichiers du moteur distribué avec preuve de concurrence et migration SQL.', pool, st, undefined, { useClientTools: true, executionMode: 'apply', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 });
  assert.equal(heavyCode.tier, 'heavy');

  // Modèles futurs inconnus
  const futurePool = ['gpt-7.0-astra', 'gpt-5.2-sol', 'claude-sonnet-6-0', 'claude-haiku-6-0', 'codestral-latest', 'gemini-4.0-flash'];
  assert.equal(pickModel('Analyse sans outil en lecture seule.', futurePool, st, undefined, { useClientTools: false, executionMode: 'plan', quotaRemainingPct: 90 }).model, 'codestral-latest');
  assert.equal(pickModel('Audit rapide en lecture seule du CSS.', futurePool, st, undefined, { useClientTools: true, executionMode: 'plan', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 }).tier, 'light');
  assert.equal(pickModel('Ajoute une route REST /api/health avec tests.', futurePool, st, undefined, { useClientTools: true, executionMode: 'apply', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 }).tier, 'medium');
  assert.equal(pickModel('Refonte architecture complète multi-fichiers avec preuve formelle.', futurePool, st, undefined, { useClientTools: true, executionMode: 'apply', workspaceRoot: 'c:/tmp/x', quotaRemainingPct: 90 }).tier, 'heavy');

  // Budget de tours adaptatif pour plan
  assert.equal(computeAdaptiveToolTurns({ executionMode: 'plan', promptText: 'Audit court', model: 'claude-haiku-5-5' }), 8);
  assert.equal(computeAdaptiveToolTurns({ executionMode: 'plan', promptText: 'Audit multi-fichiers', model: 'claude-haiku-5-5', filesCount: 5 }), 10);
});

test('hook auto-delegate : filtre les questions méta et auto-synchronise le projet Antigravity', () => {
  const authed = { autoDelegate: true, webSessionConfigured: true, quotaStrategy: 'fs_priority', permissionMode: 'full' };
  assert.equal(classifyAutoDelegation("quelle est l'utilité réel ?", authed).shouldDelegate, false);
  assert.equal(classifyAutoDelegation('ok liste moi des améliorations de fsatg sans blabla', authed).shouldDelegate, false);
  assert.equal(classifyAutoDelegation('donc les agents sont réellement utilisable ?', authed).shouldDelegate, false);
  assert.equal(classifyAutoDelegation('Corrige le bug de rendu dans app.js', authed).shouldDelegate, true);
  assert.equal(classifyAutoDelegation('avec fs liste moi les améliorations', authed).shouldDelegate, true);

  const projA = mkdtempSync(join(TMP_STATE, 'projA-'));
  const projB = mkdtempSync(join(TMP_STATE, 'projB-'));
  const stateFile = join(TMP_STATE, '.fsatg_state.json');
  writeFileSync(stateFile, JSON.stringify({ lastWorkspaceRoot: projA, workspaceRootConfirmed: true, recentWorkspaces: [projA] }), 'utf8');

  const synced = syncWorkspaceFromHook({ hookEventName: 'PreInvocation', workspacePaths: [projB] }, stateFile);
  assert.equal(synced.toLowerCase(), projB.toLowerCase());
  const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
  assert.equal(saved.lastWorkspaceRoot.toLowerCase(), projB.toLowerCase());
  assert.equal(saved.workspaceRootConfirmed, true);
  assert.equal(saved.workspaceRootSource, 'antigravity-hook');
  assert.equal(saved.recentWorkspaces.length, 2);
});

test('buildOrchestratorPlanningPrompt injecte les entrées racine réelles (niveau 1)', () => {
  const prompt = buildOrchestratorPlanningPrompt('Audit', READONLY_SPECIALISTS, {
    workspaceRoot: 'c:/tmp/app',
    rootEntries: ['bench-calc/', 'chess-analyzer/', 'README.md'],
  });
  assert.match(prompt, /Entrées racine réelles/);
  assert.match(prompt, /bench-calc\//);
  assert.match(prompt, /chess-analyzer\//);
  assert.ok(parseOrchestratorPlan('```json\n{"goal":"g","summary":"s","steps":[{"id":"s1","agentId":"design","instruction":"Check CSS","dependsOn":[]}]}\n```', READONLY_SPECIALISTS).ok);
});

test('smoke test MCP stdio (0 réseau) : 7 outils, nettoyage live mort et persistance missions', async () => {
  const isoDir = mkdtempSync(join(TMP_STATE, 'mcp-iso-'));
  const deadLive = join(isoDir, '.fsatg_live_9999999.json');
  writeFileSync(deadLive, '[]', 'utf8');
  const missionId = 'persisted-test-mission-1';
  writeFileSync(join(isoDir, '.fsatg_missions.json'), JSON.stringify({
    version: 1,
    updatedAt: Date.now(),
    missions: [{
      id: missionId,
      title: 'Mission persistée',
      status: 'done',
      workspaceRoot: isoDir,
      permissionMode: 'plan',
      credentialVersion: 0,
      createdAt: Date.now(),
      finishedAt: Date.now(),
      members: [{ stepId: 'plan', agentId: 'orchestre', phase: 'PLANIFICATION', status: 'done', filesRead: ['README.md'] }],
      fileProofs: [],
      qaValidated: false,
      qaSource: 'unverified',
      result: { ok: true, status: 'done', verdict: 'NON_CONCLUANT', synthesis: 'Synthèse persistée' },
    }],
  }), 'utf8');
  writeFileSync(join(isoDir, '.fsatg_state.json'), JSON.stringify({ credentialVersion: 0, permissionMode: 'plan' }), 'utf8');

  const child = spawn('node', [join(PLUGIN_DIR, 'mcp_server.mjs')], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, FS_ATG_STATE_DIR: isoDir },
  });
  const rl = readline.createInterface({ input: child.stdout });
  const pending = new Map();
  let seq = 1;
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    } catch { /* ignore */ }
  });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = seq++;
    pending.set(id, { resolve, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  try {
    await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '1.0' } });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

    const listed = await rpc('tools/list', {});
    assert.equal(listed.tools.length, 7);
    assert.equal(existsSync(deadLive), false, 'le fichier .fsatg_live_<pid> mort doit être supprimé au démarrage');

    const statusRes = await rpc('tools/call', { name: 'fs_team', arguments: { action: 'status', id: missionId } });
    const parsed = JSON.parse(statusRes.content[0].text);
    assert.equal(parsed.id, missionId);
    assert.equal(parsed.status, 'done');
    assert.equal(parsed.result.synthesis, 'Synthèse persistée');
    assert.deepEqual(parsed.members[0].filesRead, ['README.md']);
  } finally {
    child.stdin.end();
    child.kill();
    rl.close();
  }
});

test('contrats panneau/logger : routes picker/suggestions, mcpReloadNeeded et exclusions annulations', () => {
  const mainSrc = readFileSync(join(PLUGIN_DIR, 'sidecars', 'fs_atg_panel', 'main.mjs'), 'utf8');
  assert.match(mainSrc, /app\.api\('\/api\/workspace\/pick'/);
  assert.match(mainSrc, /app\.api\('\/api\/workspace\/suggestions'/);
  assert.match(mainSrc, /mcpReloadNeeded:\s*isMcpReloadNeeded\(\)/);

  const htmlSrc = readFileSync(join(PLUGIN_DIR, 'sidecars', 'fs_atg_panel', 'index.html'), 'utf8');
  assert.match(htmlSrc, /id="wsBrowseBtn"/);
  assert.match(htmlSrc, /id="wsRecentList"/);
  assert.match(htmlSrc, /nextState\.mcpReloadNeeded/);

  const loggerSrc = readFileSync(join(PLUGIN_DIR, 'logger.mjs'), 'utf8');
  assert.match(loggerSrc, /g\[ée\]n\[ée\]ration annul\[ée\]e/);
});
