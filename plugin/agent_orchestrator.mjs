import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

// Multi-agent DAG orchestrator for the France Student [ATG] "Orchestre" agent.
// Pure coordination module: decoupled from HTTP/UI so it is fully unit-testable.

export const MAX_ORCHESTRA_STEPS = 6;
export const MAX_HANDOFF_STEP_CHARS = 2400;
export const MAX_HANDOFF_TOTAL_CHARS = 7000;
export const MAX_REPAIR_PASSES = 1;

function clipMiddle(text, max) {
  const s = String(text ?? '').trim();
  if (s.length <= max) return s;
  const marker = `\n... [${s.length - max} car. omis] ...\n`;
  const room = Math.max(40, max - marker.length);
  const head = Math.ceil(room * 0.6);
  const tail = room - head;
  return s.slice(0, head) + marker + s.slice(s.length - tail);
}


function escapeRawControlCharsInJsonStrings(input) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) { out += ch; escaped = false; }
      else if (ch === '\\') { out += ch; escaped = true; }
      else if (ch === '"') { out += ch; inString = false; }
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function extractJsonBlock(rawText) {
  const text = String(rawText ?? '').trim();
  const exactFenced = /^```(?:json)?\s*\r?\n([\s\S]*?)```$/i.exec(text);
  let candidate = exactFenced ? exactFenced[1] : text;
  if (!exactFenced) {
    // Allow a single fenced ```json block even with a brief intro/outro, but still reject ambiguous raw text.
    const allFenced = [...text.matchAll(/```json\s*\r?\n([\s\S]*?)```/gi)];
    if (allFenced.length === 1) candidate = allFenced[0][1];
  }
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    try {
      const parsed = JSON.parse(escapeRawControlCharsInJsonStrings(candidate));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }
}

const PROVIDER_REFUSAL_RE = /(?:ne peut pas (?:être|etre) pilot[ée] par un programme externe|cannot be (?:controlled|driven|piloted) by an external program|(?:d[ée]sol[ée][,\s]+)?je ne peux pas (?:r[ée]pondre(?!\s+(?:en|au\s+format|en\s+format|avec\s+un\s+bloc)\s+json\b)|piloter|ex[ée]cuter|effectuer|acc[ée]der|traiter|modifier|supprimer|cliquer|fournir|aider)\b|en tant qu['’](?:ia|intelligence artificielle|assistant).*?je ne peux pas|(?:i['’]m sorry|sorry)[,\s]+(?:but\s+)?i (?:cannot|can['’]t|am unable to)|as an ai(?:\s+language\s+model)?[,\s]+i (?:cannot|can['’]t|am unable to)|i (?:cannot|can['’]t) (?:assist with|help with|fulfill)|policy violation|refused by provider)/i;

export function detectProviderRefusal(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text) return false;
  // Never misclassify a valid JSON plan as a refusal.
  if (extractJsonBlock(text)) return false;
  return PROVIDER_REFUSAL_RE.test(text);
}

const QA_IDS = new Set(['verificateur', 'crash-test']);
function needsMutationLock(agent) {
  const p = agent?.permissions || {};
  return Boolean(p.writeFiles || p.runCommands || (p.pcAccess && !['none', 'observe'].includes(p.pcAccess)));
}
function planFailure(error, errorCode = 'format_error') { return { ok:false, errorCode, error, steps:[], waves:[] }; }

export function buildOrchestratorPlanningPrompt(userTask, specialists, { workspaceRoot = '', rootEntries = [] } = {}) {
  const rosterLines = specialists.map((a) => {
    const p = a.permissions || {};
    const caps = [
      p.readFiles ? 'lecture' : null,
      p.writeFiles ? 'écriture' : null,
      p.runCommands ? 'terminal/tests' : null,
      p.webSearch ? 'web' : null,
      p.pcAccess && p.pcAccess !== 'none' ? `pc:${p.pcAccess}` : null,
    ].filter(Boolean).join(', ') || 'aucun outil';
    return `- "${a.id}" (${a.name}) : ${a.description || 'spécialiste'} [droits: ${caps}]`;
  });
  const rootLine = Array.isArray(rootEntries) && rootEntries.length
    ? `Entrées racine réelles (niveau 1) : ${rootEntries.slice(0, 24).join(', ')}`
    : '';
  return [
    'Construis le plan multi-agent minimal et concret pour la mission ci-dessous.',
    workspaceRoot ? `Workspace confirmé : ${workspaceRoot}` : 'Aucun workspace confirmé (travail sans édition disque).',
    rootLine,
    'Spécialistes ACTIFS autorisés (utilise UNIQUEMENT ces identifiants exacts) :',
    rosterLines.join('\n') || '(aucun spécialiste actif)',
    '',
    'Contraintes de planification :',
    `- Entre 1 et ${MAX_ORCHESTRA_STEPS} étapes maximum.`,
    '- N’inclue que les spécialistes vraiment nécessaires.',
    '- Les étapes indépendantes en lecture seule peuvent ne pas dépendre les unes des autres (parallélisation automatique).',
    '- Toute étape de vérification (verificateur / crash-test) doit dépendre des étapes de modification qu’elle contrôle.',
    '- En lecture seule sans terminal, base les critères sur l’inspection statique des fichiers (ne demande pas de captures ou commandes impossibles).',
    '- Dans les chaînes JSON, n’insère aucun retour à la ligne brut (garde chaque champ sur une ligne ou échappe \\n).',
    '- Réponds EXCLUSIVEMENT avec un bloc JSON valide au schéma exact :',
    '```json',
    '{',
    '  "goal": "Objectif mesurable en 1 phrase",',
    '  "summary": "Stratégie retenue en 1 phrase",',
    '  "steps": [',
    '    {',
    '      "id": "s1",',
    '      "agentId": "code",',
    '      "title": "Titre court",',
    '      "instruction": "Consigne complète et vérifiable pour ce spécialiste",',
    '      "dependsOn": [],',
    '      "acceptanceCriteria": "Preuve attendue"',
    '    }',
    '  ]',
    '}',
    '```',
    '',
    'MISSION UTILISATEUR :',
    String(userTask || '').trim(),
  ].join('\n');
}

function buildTopologicalWaves(steps) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const done = new Set();
  const remaining = new Map(steps.map((s) => [s.id, s]));
  const waves = [];
  while (remaining.size > 0) {
    const ready = [];
    for (const step of remaining.values()) {
      const deps = step.dependsOn;
      if (deps.every((d) => done.has(d))) ready.push(step);
    }
    if (!ready.length) {
      throw new Error('Cycle de dépendances détecté dans le plan Orchestre.');
    }
    // Separate read-only parallel wave from write/command steps so authors never race on disk.
    const writers = ready.filter((s) => s.needsLock);
    const readers = ready.filter((s) => !s.needsLock);
    if (readers.length) {
      waves.push(readers);
      for (const s of readers) { done.add(s.id); remaining.delete(s.id); }
    } else if (writers.length) {
      const single = writers[0];
      waves.push([single]);
      done.add(single.id);
      remaining.delete(single.id);
    }
  }
  return waves;
}


export function parseOrchestratorPlan(rawText, specialists = []) {
  const parsed = extractJsonBlock(rawText);
  if (!parsed) {
    const trimmed = String(rawText ?? '').trim();
    if (!trimmed) {
      return planFailure('Plan JSON absent ou invalide (réponse vide).', 'empty_response');
    }
    const preview = trimmed.replace(/\s+/g, ' ').slice(0, 180);
    const suffix = trimmed.length > 180 ? '…' : '';
    if (PROVIDER_REFUSAL_RE.test(trimmed)) {
      return planFailure(`Refus fournisseur détecté (réponse : « ${preview}${suffix} »).`, 'provider_refusal');
    }
    return planFailure(`Plan JSON absent ou invalide (réponse texte : « ${preview}${suffix} »).`, 'format_error');
  }
  if (!Array.isArray(parsed.steps) || !parsed.steps.length || parsed.steps.length > MAX_ORCHESTRA_STEPS) {
    return planFailure('Plan JSON invalide : nombre d’étapes non autorisé.', 'invalid_steps');
  }
  const byAgent = new Map(specialists.filter(a => a && a.enabled !== false && a.id !== 'orchestre').map(a => [a.id, a]));
  const steps = [];
  const seenIds = new Set();
  for (const [i,row] of parsed.steps.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return planFailure('Étape invalide.', 'invalid_steps');
    const {id, agentId, instruction, dependsOn} = row;
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,60}$/.test(id) || /^(?:plan|solo|synthesis|repair[0-9]+|recheck[0-9_-]+)$/.test(id) || seenIds.has(id)) return planFailure('Identifiant d’étape invalide, réservé ou dupliqué.', 'invalid_steps');
    if (typeof agentId !== 'string' || !byAgent.has(agentId)) return planFailure('Agent introuvable ou désactivé.', 'unknown_agent');
    if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > 12000) return planFailure('Instruction invalide.', 'invalid_steps');
    if (!Array.isArray(dependsOn) || dependsOn.some(d => typeof d !== 'string' || d === id) || new Set(dependsOn).size !== dependsOn.length) return planFailure('Dépendances invalides.', 'invalid_dependency');
    seenIds.add(id);
    const agent = byAgent.get(agentId);
    steps.push({id, agentId, agentName:agent.name, title:typeof row.title==='string' && row.title.trim() ? row.title.trim().slice(0,90) : agent.name+' - étape '+(i+1), instruction:instruction.trim(), dependsOn:[...dependsOn], acceptanceCriteria:typeof row.acceptanceCriteria==='string' ? row.acceptanceCriteria.trim().slice(0,260) : '', needsLock:needsMutationLock(agent)});
  }
  for(const step of steps) if(step.dependsOn.some(d => !seenIds.has(d))) return planFailure('Dépendance inconnue.', 'invalid_dependency');
  try {
    const waves = buildTopologicalWaves(steps);
    return {ok:true, errorCode:null, goal:String(parsed.goal || '').trim().slice(0,240), summary:String(parsed.summary || '').trim().slice(0,300), steps,waves};
  } catch(err) { return planFailure(err.message, 'cycle'); }
}

export function buildFallbackPlan(userTask, specialists = []) {
  const active = specialists.filter((a) => a && a.enabled !== false && a.id !== 'orchestre');
  const taskLower = String(userTask || '').toLowerCase();
  const byId = new Map(active.map((a) => [a.id, a]));
  const isDesignTask = /\b(css|ui|ux|design|couleurs?|boutons?|responsive|espacements?|contraste|style|thème|theme|layout|polir|polish|maquette)\b/i.test(taskLower);
  const taskPositive = taskLower.replace(/\b(?:sans|ne\s+pas|ne)\s+(?:rien\s+)?(?:modifier|modifie|éditer|editer|écrire|ecrire|corriger|corrige|changer|toucher)(?:\s+pas)?\b/gi, ' ');
  const isAuditOnly = /\b(?:audite?r?|analyse?r?|diagnostic|lecture seule|sans modifier|ne modifie pas|relis|relecture|vérifie?r?|verifie?r?)\b/i.test(taskLower)
    && !/\b(?:corrige?r?|modifie?r?|implémente?r?|implemente?r?|crée?r?|cree?r?|ajoute?r?|améliore?r?|ameliore?r?|refactore?r?)\b/i.test(taskPositive);
  const steps = [];
  if (isAuditOnly) {
    const verifier = byId.get('verificateur') || byId.get('crash-test') || active[0];
    if (verifier) {
      steps.push({
        id: 's1', agentId: verifier.id, agentName: verifier.name,
        title: `Audit par ${verifier.name}`, instruction: userTask,
        dependsOn: [], acceptanceCriteria: 'Constats sourcés (fichier:ligne ou test réel) et verdict.',
        needsLock: needsMutationLock(verifier),
      });
    }
  } else {
    const primary = isDesignTask ? (byId.get('design') || byId.get('code') || active[0]) : (byId.get('code') || byId.get('design') || active[0]);
    if (primary) {
      steps.push({
        id: 's1', agentId: primary.id, agentName: primary.name,
        title: `Exécution par ${primary.name}`, instruction: userTask,
        dependsOn: [], acceptanceCriteria: 'Modifications/livraison réalisées avec preuves.',
        needsLock: needsMutationLock(primary),
      });
    }
    const verifier = byId.get('verificateur');
    if (verifier && verifier.id !== primary?.id) {
      steps.push({
        id: 's2', agentId: verifier.id, agentName: verifier.name,
        title: 'Vérification indépendante', instruction: `Vérifie indépendamment le travail effectué pour la demande : ${userTask}`,
        dependsOn: ['s1'], acceptanceCriteria: 'Verdict VALIDÉ, À CORRIGER ou NON CONCLUANT avec preuves.',
        needsLock: needsMutationLock(verifier),
      });
    }
  }
  if (!steps.length && active[0]) {
    steps.push({
      id: 's1', agentId: active[0].id, agentName: active[0].name,
      title: active[0].name, instruction: userTask,
      dependsOn: [], acceptanceCriteria: 'Résultat factuel.', needsLock: needsMutationLock(active[0]),
    });
  }
  return {
    ok: steps.length > 0,
    goal: String(userTask || '').trim().slice(0, 200),
    summary: 'Plan de repli déterministe (le plan JSON initial n’était pas exploitable).',
    steps,
    waves: steps.length ? buildTopologicalWaves(steps) : [],
    fallback: true,
  };
}

export function buildHandoffContext(upstreamResults = []) {
  if (!upstreamResults.length) return '';
  const blocks = [];
  let total = 0;
  for (const r of upstreamResults) {
    const files = Array.isArray(r.filesWritten) && r.filesWritten.length
      ? `Fichiers modifiés : ${r.filesWritten.map((f) => typeof f === 'string' ? f : f.path).filter(Boolean).slice(0, 12).join(', ')}`
      : '';
    const cmds = Array.isArray(r.commandsRun) && r.commandsRun.length
      ? `Commandes : ${r.commandsRun.slice(-5).map((c) => `${c.command} [exit=${c.exitCode}]`).join(' ; ')}`
      : '';
    const header = `### Étape ${r.id} · ${r.agentName} (${r.status})`;
    const body = clipMiddle(r.response || r.error || '(aucune sortie)', MAX_HANDOFF_STEP_CHARS);
    const remaining = MAX_HANDOFF_TOTAL_CHARS - total - (blocks.length ? 2 : 0);
    if (remaining < 60) break;
    const chunk = clipMiddle([header, files, cmds, body].filter(Boolean).join('\n'), remaining);
    blocks.push(chunk);
    total += chunk.length + (blocks.length > 1 ? 2 : 0);
  }
  return blocks.join('\n\n');
}

export function detectVerificationVerdict(text) {
  const s = String(text || '');
  if (!s.trim()) return 'NON_CONCLUANT';
  const norm = s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const scrubbed = norm.replace(/\b(?:aucun|sans|zero)\s+(?:defaut|point|constat|probleme)\s*(?:\[\s*bloquant\s*\]|bloquant|a\s*corriger)/g, '');
  if (/(?:^|[\s:.,;!*_(\[-])a\s*corriger(?=$|[\s:.,;!*_)\]-])|\[bloquant\]/.test(scrubbed)) return 'A_CORRIGER';
  if (/non\s+concluant|preuves?\s+insuffisantes?/.test(norm)) return 'NON_CONCLUANT';
  if (/verdict\s*[:*_\s-]*valide(?:$|\s|[.,;!*_)\]-])|^\s*valide(?:$|\s|[.,;!*_)\]-])/m.test(norm)) return 'VALIDE';
  return 'NON_CONCLUANT';
}

function chooseRepairAgent(findingsText, specialists) {
  const active = specialists.filter((a) => a && a.enabled !== false && a.id !== 'orchestre' && a.permissions?.writeFiles);
  if (!active.length) return null;
  const looksUi = /\b(css|contraste|espacement|responsive|margin|padding|overflow|alignement|focus-visible|wcag|couleurs?|design)\b/i.test(findingsText);
  if (looksUi) return active.find((a) => a.id === 'design') || active.find((a) => a.id === 'code') || active[0];
  return active.find((a) => a.id === 'code') || active[0];
}

export function buildOrchestratorRepairPrompt(userTask, findingsText) {
  return [
    'Applique une correction ciblée pour résoudre UNIQUEMENT les problèmes bloquants/importants relevés ci-dessous, puis relance les vérifications disponibles.',
    'Ne réécris pas ce qui fonctionne déjà.',
    '',
    `Mission d’origine : ${String(userTask || '').trim()}`,
    '',
    'Constats à corriger :',
    clipMiddle(findingsText, 3500),
  ].join('\n');
}

export function buildOrchestratorSynthesisPrompt(userTask, stepResults, { fallbackUsed = false, repairPerformed = false, verdict = 'NON_CONCLUANT' } = {}) {
  const summaryBlocks = stepResults.map((r) => {
    const files = (r.filesWritten || []).map((f) => typeof f === 'string' ? f : f.path).filter(Boolean).join(', ') || 'aucun';
    const cmds = (r.commandsRun || []).map((c) => `${c.command} (exit=${c.exitCode})`).join(' ; ') || 'aucune';
    return [
      `## ${r.id} · ${r.agentName} [${r.status}]${r.model ? ` · modèle: ${r.model}` : ''}`,
      `Fichiers écrits : ${files}`,
      `Commandes : ${cmds}`,
      clipMiddle(r.response || r.error || '(aucune sortie)', 2200),
    ].join('\n');
  });
  return [
    'Rédige la synthèse finale factuelle de la mission multi-agent ci-dessous.',
    'Interdiction absolue d’inventer une modification, un test ou un résultat absent des rapports.',
    `Statut de vérification observé : ${verdict}${fallbackUsed ? ' (plan de repli utilisé)' : ''}${repairPerformed ? ' (1 passe de correction exécutée)' : ''}.`,
    '',
    `Mission initiale : ${String(userTask || '').trim()}`,
    '',
    'Rapports réels des spécialistes :',
    summaryBlocks.join('\n\n'),
    '',
    'Structure exigée :',
    '1. Résultat global & statut vérifié',
    '2. Travail réellement effectué (par agent, avec fichiers & commandes observés)',
    '3. Problèmes, échecs ou points non vérifiés restants',
    '4. Prochaine action recommandée (si incomplet)',
  ].join('\n');
}


const TERMINAL_STEP = new Set(['done','error','cancelled','needs_approval','blocked','skipped','denied','refused']);
function normalizeStepResult(value, signal) {
  if(signal?.aborted) return {status:'cancelled',error:'Annulé.'};
  if(!value || !TERMINAL_STEP.has(value.status)) return {status:'error',error:'Statut terminal explicite manquant.'};
  // The host may mark a streamed refusal as done. Never treat a refusal as a deliverable.
  const providerChannelRefusal = /(?:chat\s+France\s+Student\s+ne\s+peut\s+pas\s+(?:être|etre)\s+pilot[ée]\s+par\s+un\s+programme\s+externe|France\s+Student\s+chat\s+cannot\s+be\s+(?:controlled|driven|piloted)\s+by\s+an\s+external\s+program)/i;
  if(value.status==='refused'||value.errorCode==='provider_refusal'||(value.status==='done'&&providerChannelRefusal.test(String(value.response||'').trim()))) {
    return {...value,status:'refused',errorCode:'provider_refusal',error:value.error||'Refus du fournisseur : délégation non autorisée.'};
  }
  return value;
}
// A verdict from model text alone is never confirmation. Host-observed command results
// or explicitly attested verification evidence are required (never parse evidence from prose).
function corroboratedQa(r) {
  if(r.status !== 'done') return 'NON_CONCLUANT';
  const verdict=detectVerificationVerdict(r.response);
  const observed=(r.commandsRun || []).filter(c => Number.isInteger(c?.exitCode));
  if(verdict==='VALIDE' && observed.length && observed.every(c=>c.exitCode===0)) return verdict;
  if(verdict==='A_CORRIGER' && observed.length && observed.some(c=>c.exitCode!==0)) return verdict;
  if(r.verification?.observed === true && r.verification?.verdict === verdict && verdict !== 'NON_CONCLUANT') return verdict;
  return 'NON_CONCLUANT';
}

export function collectMissionFileProofs(workspaceRoot, steps = []) {
  const realRoot = realpathSync(workspaceRoot);
  const seen = new Set();
  const proofs = [];
  for (const step of steps) {
    for (const entry of (step.filesWritten || [])) {
      const rawPath = typeof entry === 'string' ? entry : entry?.path;
      if (!rawPath || /^[\\/]{2}/.test(String(rawPath))) continue;
      const abs = isAbsolute(rawPath) ? resolve(rawPath) : resolve(realRoot, rawPath);
      if (!existsSync(abs)) continue;
      let realFile;
      try { realFile = realpathSync(abs); } catch { continue; }
      const rel = relative(realRoot, realFile);
      if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) continue;
      if (seen.has(rel)) continue;
      const st = statSync(realFile);
      if (!st.isFile()) continue;
      seen.add(rel);
      const buf = readFileSync(realFile);
      proofs.push({
        path: rel.replace(/\\/g, '/'),
        sha256: createHash('sha256').update(buf).digest('hex'),
        bytes: buf.length,
      });
    }
  }
  return proofs;
}

export function verifyMissionFileProofs(workspaceRoot, fileProofs = []) {
  const realRoot = realpathSync(workspaceRoot);
  for (const proof of fileProofs) {
    const rawPath = proof?.path;
    if (typeof rawPath !== 'string' || !rawPath.trim() || /^[\\/]{2}/.test(rawPath) || isAbsolute(rawPath) || rawPath.includes('\0')) {
      throw new Error(`Preuve invalide : chemin relatif requis (${String(rawPath || '')}).`);
    }
    const abs = resolve(realRoot, rawPath);
    const lexRel = relative(realRoot, abs);
    if (!lexRel || lexRel === '..' || lexRel.startsWith(`..${sep}`) || isAbsolute(lexRel)) {
      throw new Error(`Preuve invalide : chemin hors workspace (${rawPath}).`);
    }
    if (!existsSync(abs)) throw new Error(`Preuve invalide : fichier absent (${rawPath}).`);
    const realFile = realpathSync(abs);
    const rel = relative(realRoot, realFile);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new Error(`Preuve invalide : chemin hors workspace (${rawPath}).`);
    }
    if (!statSync(realFile).isFile()) {
      throw new Error(`Preuve invalide : n’est pas un fichier (${rawPath}).`);
    }
    const actualSha = createHash('sha256').update(readFileSync(realFile)).digest('hex');
    if (actualSha !== proof.sha256) {
      throw new Error(`Preuve périmée : le fichier ${rawPath} a été modifié depuis la mission.`);
    }
  }
  return true;
}

export function evaluateMissionAttestation(mission, args = {}) {
  const proofs = Array.isArray(mission?.fileProofs) ? mission.fileProofs : [];
  const allDone = Array.isArray(mission?.result?.steps) && mission.result.steps.length > 0 && mission.result.steps.every((s) => s.status === 'done');
  if (mission?.status !== 'awaiting_verification' || !proofs.length || !mission?.result?.plan?.ok || !allDone) {
    throw new Error(`Mission non attestable (statut=${mission?.status}, preuves=${proofs.length}, etapesTerminees=${allDone}).`);
  }
  const verdict = args.verdict;
  if (!['VALIDE', 'A_CORRIGER'].includes(verdict)) {
    throw new Error('Attestation : verdict "VALIDE" ou "A_CORRIGER" requis.');
  }
  const evidence = Array.isArray(args.evidence) ? args.evidence : [];
  if (!evidence.length) {
    throw new Error('Attestation : au moins une preuve réelle (command + exitCode) est requise.');
  }
  for (const row of evidence) {
    if (!row || typeof row.command !== 'string' || !row.command.trim() || !Number.isInteger(row.exitCode)) {
      throw new Error('Attestation : chaque preuve doit contenir command et exitCode entier.');
    }
  }
  if (verdict === 'VALIDE' && evidence.some((e) => e.exitCode !== 0)) {
    throw new Error('Attestation refusée : verdict VALIDE incompatible avec un exitCode non nul.');
  }
  if (verdict === 'A_CORRIGER' && evidence.every((e) => e.exitCode === 0)) {
    throw new Error('Attestation refusée : verdict A_CORRIGER requiert au moins un échec observé (exitCode != 0).');
  }
  verifyMissionFileProofs(mission.workspaceRoot, proofs);
  const attestation = {
    at: Date.now(),
    verdict,
    source: 'host-attested',
    evidence: evidence.map((e) => ({ command: e.command.trim(), exitCode: e.exitCode, ...(e.summary ? { summary: String(e.summary).slice(0, 600) } : {}) })),
    verifiedFiles: proofs,
    findings: args.findings ? String(args.findings).slice(0, 6000) : null,
  };
  return {
    attestation,
    qaSource: 'host-attested',
    qaValidated: verdict === 'VALIDE',
    status: verdict === 'VALIDE' ? 'done' : 'needs_repair',
    verdict,
  };
}

export function buildLocalPartialSummary(steps = [], reason = '') {
  const lines = [];
  if (reason) lines.push(reason);
  if (steps.length) {
    const doneCount = steps.filter((s) => s.status === 'done').length;
    lines.push(`Bilan local (${doneCount}/${steps.length} étape(s) terminée(s)) :`);
    for (const s of steps) {
      const files = (s.filesWritten || []).map((f) => typeof f === 'string' ? f : f.path).filter(Boolean);
      const cmds = (s.commandsRun || []).filter((c) => Number.isInteger(c?.exitCode));
      const meta = [
        files.length ? `fichiers: ${files.slice(0, 8).join(', ')}` : null,
        cmds.length ? `commandes: ${cmds.slice(-3).map((c) => `${c.command} [exit=${c.exitCode}]`).join('; ')}` : null,
        s.error ? `motif: ${clipMiddle(s.error, 140)}` : null,
      ].filter(Boolean).join(' · ');
      lines.push(`- ${s.id} (${s.agentName || s.agentId}) [${s.status}]${meta ? ` — ${meta}` : ''}`);
    }
  }
  return lines.join('\n');
}

export async function runOrchestratedMission({
  userTask, orchestraAgent, specialists=[], workspaceRoot='', rootEntries=[], executeStep, onEvent=()=>{},
  signal, maxRepairPasses=0, maxParallel=2, allowFallback=false,
}={}) {
  if(typeof executeStep!=='function') throw new Error('executeStep requis pour runOrchestratedMission.');
  const limit=Math.max(1,Math.min(MAX_ORCHESTRA_STEPS,Number.isInteger(maxParallel)?maxParallel:2));
  const active=specialists.filter(a=>a && a.enabled!==false && a.id!=='orchestre');
  const byAgent=new Map(active.map(a=>[a.id,a]));
  const results=new Map(), steps=[], repairSteps=[];
  let plan=planFailure('Planification non exécutée.'), verdict='NON_CONCLUANT', fallbackUsed=false;
  const cancelled=()=>Boolean(signal?.aborted);
  const result=(status,synthesis='',errorCode=null)=>({ok:status==='done',status,errorCode,plan,steps,repairSteps,synthesis,verdict,fallbackUsed,cancelled:cancelled()||status==='cancelled'});
  const call=async input=>{
    if(cancelled()) return {status:'cancelled',error:'Annulé avant dispatch.'};
    try {return normalizeStepResult(await executeStep({...input,signal}),signal);}
    catch(error) {return {status:cancelled()?'cancelled':'error',error:String(error?.message||error)};}
  };
  if(cancelled()) return result('cancelled','Mission annulée avant lancement.');
  if(!active.length) {
    const solo=await call({id:'solo',phase:'DIRECT',agent:orchestraAgent,title:'Planification directe',instruction:userTask,handoffContext:'',readOnly:true});
    steps.push(solo);
    plan={ok:true,goal:userTask,summary:'Aucun spécialiste actif : réponse directe.',steps:[],waves:[]};
    return result(solo.status,solo.response||solo.error||'',solo.errorCode||null);
  }
  onEvent({type:'plan.started',label:'Orchestre analyse la mission.'});
  const planning=await call({id:'plan',phase:'PLANIFICATION',agent:orchestraAgent,title:'Planification multi-agent',instruction:buildOrchestratorPlanningPrompt(userTask,active,{workspaceRoot,rootEntries}),handoffContext:'',activeRoster:active,readOnly:true});
  if(planning.status!=='done') {
    if(planning.status==='refused') {
      plan=planFailure(planning.error||'Refus du fournisseur.',planning.errorCode||'provider_refusal');
      onEvent({type:'plan.refused',label:plan.error,errorCode:plan.errorCode});
    }
    return result(planning.status,planning.error||'Planification interrompue.',planning.errorCode||null);
  }
  plan=parseOrchestratorPlan(planning.response||'',active);
  if(!plan.ok) {
    // Never silently fall back on a provider refusal; fail loudly with distinct status & errorCode.
    if(plan.errorCode==='provider_refusal') {
      onEvent({type:'plan.refused',label:plan.error,errorCode:plan.errorCode});
      return result('refused',plan.error,'provider_refusal');
    }
    if(allowFallback) {
      const fb=buildFallbackPlan(userTask,active);
      if(fb.ok) {
        plan=fb;
        fallbackUsed=true;
        onEvent({type:'plan.fallback',label:plan.summary});
      }
    }
    if(!plan.ok) {
      onEvent({type:'plan.invalid',label:plan.error,errorCode:plan.errorCode});
      return result('blocked',plan.error,plan.errorCode||'format_error');
    }
  }
  onEvent({type:'plan.created',plan,fallbackUsed,label:fallbackUsed?'Plan de repli validé.':'Plan validé.'});
  function record(step,value) {
    const r={id:step.id,agentId:step.agentId,agentName:step.agentName||step.agentId,title:step.title,status:value.status,model:value.model||null,requestedModel:value.requestedModel||null,routedModel:value.routedModel||null,reportedModel:value.reportedModel||null,modelEvidence:value.modelEvidence||null,response:String(value.response||''),error:value.error||null,errorCode:value.errorCode||null,filesWritten:Array.isArray(value.filesWritten)?value.filesWritten:[],commandsRun:Array.isArray(value.commandsRun)?value.commandsRun:[],verification:value.verification};
    results.set(r.id,r); steps.push(r);
    onEvent({type:r.status==='done'?'step.completed':'step.skipped',step:r});
    return r;
  }
  async function runOne(step,phase='EXÉCUTION') {
    if(cancelled()) return record(step,{status:'cancelled',error:'Annulé avant dispatch.'});
    const dep=(step.dependsOn||[]).map(d=>results.get(d));
    if(dep.some(d=>!d||d.status!=='done')) return record(step,{status:'blocked',error:'Prérequis incomplet.'});
    const agent=byAgent.get(step.agentId);
    if(!agent||agent.enabled===false) return record(step,{status:'skipped',error:'Agent désactivé ou introuvable.'});
    onEvent({type:'step.started',step,agent});
    const r=await call({id:step.id,phase,agent,title:step.title,instruction:step.instruction+(step.acceptanceCriteria?'\n\nCritère d’acceptation : '+step.acceptanceCriteria:''),handoffContext:buildHandoffContext(dep),readOnly:!step.needsLock});
    return record(step,r);
  }
  let stopped=false;
  for(const wave of plan.waves) {
    for(let i=0;i<wave.length;i+=limit) {
      const batch=wave.slice(i,i+limit);
      if(stopped||cancelled()) {
        for(const step of batch) record(step,{status:cancelled()?'cancelled':'blocked',error:'Mission interrompue avant dispatch.'});
        continue;
      }
      const settled=await Promise.all(batch.map(step=>runOne(step)));
      if(settled.some(r=>r.status!=='done')) stopped=true;
    }
  }
  const failure=()=>steps.find(r=>r.status==='refused')||steps.find(r=>!['done','blocked'].includes(r.status))||steps.find(r=>r.status==='blocked');
  if(stopped||cancelled()) {
    const failed=failure();
    return result(cancelled()?'cancelled':(failed?.status||'blocked'),buildLocalPartialSummary(steps,'Exécution interrompue ; aucune synthèse distante supplémentaire.'),cancelled()?null:(failed?.errorCode||null));
  }
  const qa=steps.filter(r=>QA_IDS.has(r.agentId));
  const verdictFor=list=>!list.length?'NON_CONCLUANT':list.some(r=>corroboratedQa(r)==='A_CORRIGER')?'A_CORRIGER':list.every(r=>corroboratedQa(r)==='VALIDE')?'VALIDE':'NON_CONCLUANT';
  verdict=verdictFor(qa);
  // Repair is opt-in and only follows a corroborated, completed QA request.
  if(verdict==='A_CORRIGER' && maxRepairPasses>0 && qa.every(r=>corroboratedQa(r)!=='NON_CONCLUANT')) {
    const findings=qa.filter(r=>corroboratedQa(r)==='A_CORRIGER').map(r=>r.response).join('\n\n');
    const fixer=chooseRepairAgent(findings,active);
    if(fixer) {
      onEvent({type:'repair.started',agent:fixer,label:'Correction ciblée.'});
      const fix=await runOne({id:'repair1',agentId:fixer.id,agentName:fixer.name,title:'Correction ciblée',instruction:buildOrchestratorRepairPrompt(userTask,findings),dependsOn:qa.map(q=>q.id),needsLock:true},'CORRECTION');
      repairSteps.push(fix);
      if(fix.status!=='done'||cancelled()) return result(cancelled()?'cancelled':fix.status,buildLocalPartialSummary(steps,'Correction interrompue.'),fix.errorCode||null);
      const rechecks=[];
      for(const [i,q] of qa.entries()) {
        const a=byAgent.get(q.agentId);
        const recheck=await runOne({id:'recheck'+(i+1),agentId:q.agentId,agentName:q.agentName,title:'Re-vérification',instruction:'Revérifie les défauts et l’intégralité de ton contrôle précédent : '+userTask,dependsOn:['repair1',q.id],needsLock:needsMutationLock(a)},'RE-VÉRIFICATION');
        repairSteps.push(recheck); rechecks.push(recheck);
        if(recheck.status!=='done'||cancelled()) return result(cancelled()?'cancelled':recheck.status,buildLocalPartialSummary(steps,'Re-vérification interrompue.'),recheck.errorCode||null);
      }
      verdict=verdictFor(rechecks);
    }
  }
  if(cancelled()) return result('cancelled',buildLocalPartialSummary(steps,'Mission annulée.'));
  const hasMutations = steps.some((s) => Array.isArray(s.filesWritten) && s.filesWritten.length > 0) || plan.steps.some((s) => s.needsLock);
  const requiredQa = hasMutations;
  if (verdict === 'A_CORRIGER' || (requiredQa && verdict !== 'VALIDE')) return result('blocked', buildLocalPartialSummary(steps, 'Vérification requise non corroborée ; aucune synthèse distante supplémentaire.'));
  onEvent({type:'synthesis.started',label:'Synthèse des rapports.'});
  const synth=await call({id:'synthesis',phase:'SYNTHÈSE',agent:orchestraAgent,title:'Synthèse finale',instruction:buildOrchestratorSynthesisPrompt(userTask,steps,{fallbackUsed,repairPerformed:repairSteps.length>0,verdict}),handoffContext:'',readOnly:true});
  return result(synth.status,synth.response||synth.error||'',synth.errorCode||null);
}
