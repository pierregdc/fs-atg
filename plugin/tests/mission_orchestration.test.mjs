import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  buildOrchestratorPlanningPrompt,
  parseOrchestratorPlan,
  runOrchestratedMission,
} = await import('../agent_orchestrator.mjs');
const { DEFAULT_STATE, pickModel } = await import('../fs_core.mjs');

const READONLY_SPECIALISTS = [
  { id: 'verificateur', name: 'Vérificateur', description: 'Audit sécurité', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } },
  { id: 'design', name: 'Design', description: 'Audit UI/CSS', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } },
  { id: 'code', name: 'Code', description: 'Audit technique', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } },
];

const WRITE_SPECIALISTS = [
  { id: 'code', name: 'Code', description: 'Implémentation', enabled: true, permissions: { readFiles: true, writeFiles: true, runCommands: false, webSearch: false, pcAccess: 'none' } },
  { id: 'verificateur', name: 'Vérificateur', description: 'Revue', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } },
];

const ORCHESTRE = { id: 'orchestre', name: 'Orchestre', model: 'ministral-14b-latest', enabled: true, permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' } };

test('parseOrchestratorPlan tolère les retours à la ligne bruts dans les chaînes JSON (cas réel Ministral)', () => {
  const rawFromMinistral = '```json\n{\n  "goal": "Auditer 00-FSONE",\n  "summary": "Audit statique parallèle",\n  "steps": [\n    {\n      "id": "s1",\n      "agentId": "verificateur",\n      "title": "Audit JS",\n      "instruction": "\n        1. Vérifie les erreurs.\n\t2. Vérifie les états.\n      ",\n      "dependsOn": [],\n      "acceptanceCriteria": "\n        - Rapport priorisé.\n      "\n    },\n    {\n      "id": "s2",\n      "agentId": "design",\n      "title": "Audit CSS",\n      "instruction": "Vérifie --fs-blue.",\n      "dependsOn": [],\n      "acceptanceCriteria": "Liste des écarts."\n    }\n  ]\n}\n```';
  const plan = parseOrchestratorPlan(rawFromMinistral, READONLY_SPECIALISTS);
  assert.equal(plan.ok, true, plan.error || 'plan devrait être valide');
  assert.equal(plan.steps.length, 2);
  assert.equal(plan.waves.length, 1, 'les 2 audits indépendants doivent tourner en parallèle');
  assert.equal(plan.waves[0].length, 2);
  assert.match(plan.steps[0].instruction, /1\. Vérifie les erreurs\./);

  // Refuse toujours les textes non-JSON, refus fournisseur et agents inconnus
  assert.equal(parseOrchestratorPlan('Désolé, je ne peux pas piloter cela.', READONLY_SPECIALISTS).errorCode, 'provider_refusal');
  assert.equal(parseOrchestratorPlan('{"steps": [invalid]}', READONLY_SPECIALISTS).ok, false);
  assert.equal(parseOrchestratorPlan('```json\n{"steps":[{"id":"s1","agentId":"inconnu","instruction":"x","dependsOn":[]}]}\n```', READONLY_SPECIALISTS).errorCode, 'unknown_agent');
});

test('buildOrchestratorPlanningPrompt précise le format JSON sans retour brut et le cadre lecture seule', () => {
  const prompt = buildOrchestratorPlanningPrompt('Auditer Chat', READONLY_SPECIALISTS, { workspaceRoot: 'c:/tmp/app' });
  assert.match(prompt, /aucun retour à la ligne brut/i);
  assert.match(prompt, /inspection statique/i);
});

test('runOrchestratedMission lecture seule atteint SYNTHÈSE sans inventer de verdict VALIDE', async () => {
  const phases = [];
  const res = await runOrchestratedMission({
    userTask: 'Auditer Chat et Work en lecture seule',
    orchestraAgent: ORCHESTRE,
    specialists: READONLY_SPECIALISTS,
    workspaceRoot: 'c:/tmp/app',
    maxParallel: 2,
    executeStep: async ({ id, phase, agent }) => {
      phases.push(`${phase}:${agent.id}:${id}`);
      if (phase === 'PLANIFICATION') {
        return {
          status: 'done',
          model: 'ministral-14b-latest',
          response: JSON.stringify({
            goal: 'Audit statique',
            summary: '2 audits parallèles',
            steps: [
              { id: 's1', agentId: 'verificateur', title: 'Audit logique', instruction: 'Lire les fichiers', dependsOn: [], acceptanceCriteria: 'Constats' },
              { id: 's2', agentId: 'design', title: 'Audit CSS', instruction: 'Vérifier les tokens', dependsOn: [], acceptanceCriteria: 'Écarts' },
            ],
          }),
        };
      }
      if (phase === 'SYNTHÈSE') {
        return { status: 'done', model: 'ministral-14b-latest', response: 'Synthèse factuelle (statut NON_CONCLUANT).' };
      }
      return { status: 'done', model: 'gpt-6-luna', response: `Rapport de ${agent.name} : constat mineur.`, filesWritten: [], commandsRun: [] };
    },
  });

  assert.equal(res.status, 'done');
  assert.equal(res.ok, true);
  assert.equal(res.verdict, 'NON_CONCLUANT', 'ne doit jamais inventer VALIDE sans commande observée');
  assert.match(res.synthesis, /Synthèse factuelle/);
  assert.ok(phases.some((p) => p.startsWith('SYNTHÈSE:orchestre:')));
});

test('runOrchestratedMission écriture reste strictement bloqué sans preuve QA corroborée', async () => {
  const phases = [];
  const res = await runOrchestratedMission({
    userTask: 'Modifier app.js',
    orchestraAgent: ORCHESTRE,
    specialists: WRITE_SPECIALISTS,
    workspaceRoot: 'c:/tmp/app',
    executeStep: async ({ phase, agent }) => {
      phases.push(phase);
      if (phase === 'PLANIFICATION') {
        return {
          status: 'done',
          model: 'ministral-14b-latest',
          response: JSON.stringify({
            goal: 'Corriger bug',
            summary: 'Edit puis revue',
            steps: [
              { id: 's1', agentId: 'code', title: 'Edit', instruction: 'Corriger app.js', dependsOn: [], acceptanceCriteria: 'Diff' },
              { id: 's2', agentId: 'verificateur', title: 'Revue', instruction: 'Auditer', dependsOn: ['s1'], acceptanceCriteria: 'Verdict' },
            ],
          }),
        };
      }
      if (agent.id === 'code') {
        return { status: 'done', model: 'gpt-6.2-sol', response: 'Modifié.', filesWritten: [{ path: 'app.js' }], commandsRun: [] };
      }
      return { status: 'done', model: 'gpt-6-luna', response: 'Verdict : VALIDÉ', filesWritten: [], commandsRun: [] };
    },
  });

  assert.equal(res.status, 'blocked');
  assert.equal(res.ok, false);
  assert.equal(res.verdict, 'NON_CONCLUANT');
  assert.ok(!phases.includes('SYNTHÈSE'), 'pas de synthèse distante tant que la QA sur écriture n’est pas corroborée');
});

test('runOrchestratedMission bloque toujours sur A_CORRIGER corroboré même en lecture seule', async () => {
  const res = await runOrchestratedMission({
    userTask: 'Vérifier tests',
    orchestraAgent: ORCHESTRE,
    specialists: READONLY_SPECIALISTS,
    workspaceRoot: 'c:/tmp/app',
    executeStep: async ({ phase }) => {
      if (phase === 'PLANIFICATION') {
        return {
          status: 'done',
          model: 'ministral-14b-latest',
          response: JSON.stringify({
            goal: 'Check',
            summary: 'QA',
            steps: [{ id: 's1', agentId: 'verificateur', title: 'QA', instruction: 'Audit', dependsOn: [], acceptanceCriteria: 'Verdict' }],
          }),
        };
      }
      return { status: 'done', model: 'gpt-6-luna', response: 'Verdict : À CORRIGER', filesWritten: [], commandsRun: [{ command: 'npm test', exitCode: 1 }] };
    },
  });

  assert.equal(res.status, 'blocked');
  assert.equal(res.verdict, 'A_CORRIGER');
});

test('mcp_server.mjs exempte uniquement les phases texte d’Orchestre et avertit sur l’isolation parentJobId', () => {
  const src = readFileSync(join(PLUGIN_DIR, 'mcp_server.mjs'), 'utf8');
  assert.match(src, /function isOrchestratorTextPhase\(job\)/);
  assert.match(src, /job\?\.missionAgentId === 'orchestre'/);
  assert.match(src, /\['PLANIFICATION', 'SYNTHÈSE', 'DIRECT'\]\.includes\(job\?\.missionPhase\)/);
  assert.match(src, /!orchestratorTextOnly && !modelSupportsClientTools\(route\.model\)/);
  assert.match(src, /missionPhase:input\.phase/);
  assert.match(src, /missionRoutingTask:input\.instruction/);
  assert.match(src, /args\.action==='status'\|\|args\.action==='synthesize'/);
  assert.match(src, /ids\.filter\(\(id\) => modelSupportsClientTools\(id\)\)/);
  assert.match(src, /nouvelle session isolée après limite de tours/);
  assert.match(src, /nouvelle session isolée : relis uniquement les fichiers nécessaires/);
  // Préserve le garde-fou anti-400 sur chatId avec tool call en suspens
  assert.match(src, /if \(job\.toolLimitReached && job\.chatId\)/);
});

test('pickModel garde ministral-14b-latest hors-outils/web/canvas/image pour Orchestre', () => {
  const route = pickModel(
    'Construis le plan multi-agent JSON',
    ['ministral-14b-latest', 'gpt-6-luna', 'gpt-6.2-sol', 'claude-sonnet-5-5'],
    { ...DEFAULT_STATE, reasoningEffort: 'auto' },
    'ministral-14b-latest',
    {
      workspaceRoot: 'c:/tmp/app',
      useClientTools: false,
      executionMode: 'plan',
      webSearchMode: 'off',
      canvasMode: 'off',
      imageGenMode: 'off',
      quotaRemainingPct: 90,
    },
  );
  assert.equal(route.model, 'ministral-14b-latest');
  assert.equal(Boolean(route.enableWebSearch), false);
  assert.equal(Boolean(route.enableCanvas), false);
  assert.equal(Boolean(route.enableImageGen), false);
});
