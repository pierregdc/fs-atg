import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-agents-test-'));
process.env.FS_ATG_STATE_DIR = TMP_DIR;
after(() => { try { rmSync(TMP_DIR, { recursive: true, force: true }); } catch {} });

const {
  AGENT_ICON_GALLERY,
  BUILTIN_AGENTS,
  buildAgentExecutionBrief,
  deleteAgent,
  getAgent,
  listAgents,
  resetAgent,
  sanitizeAgentIcon,
  saveAgent,
  toggleAgent,
} = await import('../agents_store.mjs');

const {
  foldUiLabel,
  getComputerControlProfile,
  isProtectedWindowTarget,
  mapViewPointToScreen,
} = await import('../computer_use.mjs');

test('agents_store : 5 agents intégrés exacts avec prompts détaillés et icônes valides', () => {
  const list = listAgents();
  assert.equal(BUILTIN_AGENTS.length, 5);
  assert.deepEqual(list.map((a) => a.id), ['orchestre', 'code', 'verificateur', 'crash-test', 'design']);
  for (const agent of list) {
    assert.ok(agent.name && agent.description);
    assert.ok(agent.prompt.length >= 200, `Prompt trop court pour ${agent.id}`);
    assert.equal(agent.icon.type, 'pixel');
    assert.equal(agent.enabled, true);
  }
  assert.ok(AGENT_ICON_GALLERY.length >= 12);
});

test('agents_store : CRUD complet + rejet des icônes invalides + reset agent intégré', () => {
  const badSvg = sanitizeAgentIcon('data:image/svg+xml,<svg onload=alert(1)></svg>');
  assert.equal(badSvg.type, 'pixel', 'Les SVG bruts non validés doivent retomber sur pixel');

  const created = saveAgent({
    name: 'Architecte API',
    description: 'Conçoit les schémas OpenAPI',
    icon: { type: 'pixel', seed: 777, color: '#38bdf8', bg: '#102430' },
    model: 'gpt-6.3-astra',
    prompt: 'Conçois des APIs REST strictes et documentées.',
    permissions: { readFiles: true, writeFiles: true, runCommands: false, webSearch: true, pcAccess: 'observe' },
  });
  assert.equal(created.builtin, false);
  assert.equal(created.model, 'gpt-6.3-astra');
  assert.equal(created.permissions.pcAccess, 'observe');

  const toggled = toggleAgent(created.id, false);
  assert.equal(toggled.enabled, false);

  const brief = buildAgentExecutionBrief(created, 'Créer /api/health');
  assert.equal(brief.permissionMode, 'acceptEdits');
  assert.equal(brief.executionMode, 'apply');
  assert.equal(brief.explicitModel, 'gpt-6.3-astra');
  assert.match(brief.task, /Architecte API/);
  assert.match(brief.task, /observation seule/i);

  assert.throws(() => deleteAgent('code'), /ne peuvent pas être supprimés/);
  const updatedCode = saveAgent({ id: 'code', name: 'Code Perso', prompt: 'Nouveau prompt' });
  assert.equal(updatedCode.name, 'Code Perso');
  const restoredCode = resetAgent('code');
  assert.equal(restoredCode.name, 'Code');

  deleteAgent(created.id);
  assert.equal(getAgent(created.id), null);
});

test('computer_use : garde-fous fs-plus (fenêtres protégées, UIA sans accents, mapping DPI)', () => {
  assert.equal(isProtectedWindowTarget({ processName: 'WindowsTerminal.exe' }), true);
  assert.equal(isProtectedWindowTarget({ processName: 'powershell' }), true);
  assert.equal(isProtectedWindowTarget({ processName: 'regedit' }), true);
  assert.equal(isProtectedWindowTarget({ className: 'ConsoleWindowClass' }), true);
  assert.equal(isProtectedWindowTarget({ processName: 'notepad.exe', className: 'Notepad' }), false);

  assert.equal(foldUiLabel('Enregistrer — Édition'), 'enregistrer — edition');
  assert.deepEqual(mapViewPointToScreen(100, 50, { originX: 1920, originY: 0, scale: 0.5 }), { x: 2121, y: 101 });

  const prof = getComputerControlProfile();
  assert.ok(prof.actionsCount >= 18);
  assert.ok(prof.protectedWindows.includes('powershell'));
  assert.ok(prof.protectedWindows.includes('git-bash'));
  assert.ok(prof.protectedWindows.includes('mmc'));
  assert.ok(prof.protectedWindows.includes('taskmgr'));
  assert.ok(prof.guardrails.length >= 3);
});

test('permissions granulaires : Vérificateur et Crash test ne reçoivent JAMAIS edit_file/write_file', async () => {
  const { toolsForPermissionMode } = await import('../tools_engine.mjs');
  for (const id of ['verificateur', 'crash-test']) {
    const agent = getAgent(id);
    assert.equal(agent.permissions.writeFiles, false);
    const brief = buildAgentExecutionBrief(agent, 'Audit');
    const tools = toolsForPermissionMode(brief.permissionMode, brief.executionMode, brief.capabilities);
    assert.ok(tools.includes('read_file'), `${id} doit pouvoir lire`);
    assert.ok(tools.includes('run_command'), `${id} doit pouvoir lancer les tests`);
    assert.ok(!tools.includes('edit_file'), `${id} NE DOIT PAS recevoir edit_file`);
    assert.ok(!tools.includes('write_file'), `${id} NE DOIT PAS recevoir write_file`);
  }
  const noReadTools = toolsForPermissionMode('plan', 'plan', { readFiles: false, writeFiles: false, runCommands: false });
  assert.equal(noReadTools.length, 0);
});
