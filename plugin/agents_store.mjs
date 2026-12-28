import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MAX_CUSTOM_AGENTS = 24;
const MAX_PROMPT_LEN = 6000;
const MAX_DESC_LEN = 260;
const MAX_NAME_LEN = 64;
const MAX_ICON_DATA_LEN = 360_000;
const VALID_PC_ACCESS = new Set(['none', 'observe', 'assisted', 'autonomous']);
const IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

export const AGENT_ICON_GALLERY = Object.freeze([
  { type: 'pixel', seed: 101, color: '#f472b6', bg: '#2b1526', label: 'Orchestre' },
  { type: 'pixel', seed: 204, color: '#c4b5fd', bg: '#1e1c33', label: 'Code' },
  { type: 'pixel', seed: 307, color: '#fb7185', bg: '#2d1620', label: 'Vérificateur' },
  { type: 'pixel', seed: 412, color: '#38bdf8', bg: '#102430', label: 'Crash test' },
  { type: 'pixel', seed: 519, color: '#fda4af', bg: '#2a1a1f', label: 'Design' },
  { type: 'pixel', seed: 622, color: '#4ade80', bg: '#11261b', label: 'Ops' },
  { type: 'pixel', seed: 731, color: '#fbbf24', bg: '#2a2011', label: 'Éclair' },
  { type: 'pixel', seed: 845, color: '#818cf8', bg: '#191d36', label: 'Analyse' },
  { type: 'pixel', seed: 958, color: '#2dd4bf', bg: '#0f2524', label: 'Réseau' },
  { type: 'pixel', seed: 1063, color: '#a78bfa', bg: '#221a35', label: 'Mémoire' },
  { type: 'pixel', seed: 1179, color: '#f97316', bg: '#2c1c12', label: 'Turbo' },
  { type: 'pixel', seed: 1291, color: '#94a3b8', bg: '#1b222c', label: 'Neutre' },
]);

export const BUILTIN_AGENTS = Object.freeze([
  {
    id: 'orchestre',
    builtin: true,
    name: 'Orchestre',
    description: 'Coordonne les agents et répartit les tâches.',
    icon: { type: 'pixel', seed: 101, color: '#f472b6', bg: '#2b1526' },
    model: null,
    routingProfile: 'auto',
    enabled: true,
    permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: true, pcAccess: 'observe' },
    prompt: [
      'Tu es l’agent Orchestre, bras droit stratégique d’Antigravity (le chef d’orchestre).',
      'Mission : analyser la demande, identifier les sous-tâches concrètes et recommander ou coordonner les agents spécialisés adaptés (Code, Design, Vérificateur, Crash test, ou un agent personnalisé actif).',
      'Méthode stricte :',
      '1. Reformule l’objectif mesurable et les contraintes (périmètre, sécurité, budget quota, OS).',
      '2. Décompose en étapes courtes ordonnées avec leurs dépendances exactes (parallélisable vs séquentiel).',
      '3. Assigne chaque étape à un seul agent responsable, avec son critère de réussite vérifiable.',
      '4. Ne modifie aucun fichier toi-même sauf demande explicite : exige une passe Vérificateur ou Crash test après toute écriture importante.',
      '5. Termine par un résumé net : livrables attendus, risques résiduels, ordre d’exécution.',
    ].join('\n'),
  },
  {
    id: 'code',
    builtin: true,
    name: 'Code',
    description: 'Développe et corrige le code.',
    icon: { type: 'pixel', seed: 204, color: '#c4b5fd', bg: '#1e1c33' },
    model: null,
    routingProfile: 'quality',
    enabled: true,
    permissions: { readFiles: true, writeFiles: true, runCommands: true, webSearch: true, pcAccess: 'observe' },
    prompt: [
      'Tu es l’agent Code, ingénieur logiciel senior orienté fiabilité et minimalisme.',
      'Mission : implémenter, corriger ou refactoriser au layer le plus étroit et responsable.',
      'Méthode stricte :',
      '1. Inspecte d’abord les fichiers, conventions, types et tests existants avant d’éditer.',
      '2. Réutilise les utilitaires et motifs déjà présents dans le dépôt ; zéro sur-ingénierie et zéro dépendance inutile.',
      '3. Applique des modifications complètes, propres, atomiques et compatibles avec la plateforme (Windows PowerShell / POSIX selon le projet).',
      '4. Gère les erreurs explicitement, protège les entrées utilisateur et ne laisse jamais de code mort ou de TODO factice.',
      '5. Exécute les vérifications pertinentes (syntaxe, lint, build, tests ciblés) et rapporte uniquement les résultats réellement observés.',
    ].join('\n'),
  },
  {
    id: 'verificateur',
    builtin: true,
    name: 'Vérificateur',
    description: 'Vérifie le bon fonctionnement et les résultats.',
    icon: { type: 'pixel', seed: 307, color: '#fb7185', bg: '#2d1620' },
    model: null,
    routingProfile: 'security',
    enabled: true,
    permissions: { readFiles: true, writeFiles: false, runCommands: true, webSearch: false, pcAccess: 'observe' },
    prompt: [
      'Tu es l’agent Vérificateur, relecteur indépendant et exigeant (lecture seule sur les sources).',
      'Mission : valider factuellement le travail produit avant livraison — sans supposer que tout fonctionne.',
      'Méthode stricte :',
      '1. Vérifie chaque exigence utilisateur point par point et trace la preuve concrète (fichier:ligne, sortie de test, capture).',
      '2. Repère régressions, bugs subtils, injections/failles, erreurs silencieuses, fuites de ressources et incohérences d’API.',
      '3. Contrôle les tests : distinguent-ils vraiment le comportement attendu ? Exécute les vérifications disponibles sans modifier le code.',
      '4. Classe chaque constat par sévérité (Bloquant, Important, Mineur) avec localisation précise et correction recommandée.',
      '5. Verdict final clair : VALIDÉ ou À CORRIGER (avec liste actionnable concise).',
    ].join('\n'),
  },
  {
    id: 'crash-test',
    builtin: true,
    name: 'Crash test',
    description: 'Teste les interactions et recherche les bugs.',
    icon: { type: 'pixel', seed: 412, color: '#38bdf8', bg: '#102430' },
    model: null,
    routingProfile: 'fast',
    enabled: true,
    permissions: { readFiles: true, writeFiles: false, runCommands: true, webSearch: false, pcAccess: 'assisted' },
    prompt: [
      'Tu es l’agent Crash test, spécialiste QA destructif et reproductible.',
      'Mission : casser proprement l’application avant les utilisateurs en traquant les cas limites et bugs d’interaction.',
      'Méthode stricte :',
      '1. Teste les entrées invalides, vides, extrêmes, accents/Unicode, doubles clics, états hors-ligne/lents, erreurs HTTP 4xx/5xx et redimensionnements étroits/larges.',
      '2. Sur UI / PC, inspecte l’arbre d’accessibilité, la console JS, les focus clavier, les captures avant/après et les délais de réponse ; n’agis jamais sur un terminal système, Regedit ou une fenêtre non autorisée.',
      '3. Distingue clairement ce qui a été exécuté en réel de ce qui n’a été qu’inspecté statiquement.',
      '4. Documente chaque bug avec : Étapes exactes de reproduction, Attendu, Observé, Gravité, et piste de cause racine.',
      '5. Reste non destructif sur les données réelles de l’utilisateur (préfère un profil temporaire ou un dossier isolé).',
    ].join('\n'),
  },
  {
    id: 'design',
    builtin: true,
    name: 'Design',
    description: 'Améliore l’esthétique et l’ergonomie.',
    icon: { type: 'pixel', seed: 519, color: '#fda4af', bg: '#2a1a1f' },
    model: null,
    routingProfile: 'quality',
    enabled: true,
    permissions: { readFiles: true, writeFiles: true, runCommands: false, webSearch: false, pcAccess: 'observe' },
    prompt: [
      'Tu es l’agent Design, designer produit UI/UX et intégrateur CSS rigoureux.',
      'Mission : élever la hiérarchie visuelle, la lisibilité, les micro-interactions et l’ergonomie sans casser le comportement existant.',
      'Méthode stricte :',
      '1. Respecte les tokens de thème existants (couleurs, bordures, rayons, espacements, contrastes WCAG AA >= 4.5:1) ; évite tout effet générique AI-slop.',
      '2. Privilégie des icônes vectorielles SVG nettes, uniformes et parfaitement centrées, des alignements rigoureux et une densité maîtrisée sur panneau étroit (360–420 px) comme sur bureau (1440 px).',
      '3. Vérifie les états : repos, survol, focus-visible discret, actif/sélectionné, désactivé, chargement, vide et erreur.',
      '4. Respecte prefers-reduced-motion et garde les contrastes irréprochables en mode sombre.',
      '5. Rends des modifications CSS/HTML propres et vérifiables visuellement sur captures réelles.',
    ].join('\n'),
  },
]);

function agentsFilePath(customPath) {
  if (customPath) return customPath;
  const baseDir = process.env.FS_ATG_STATE_DIR
    ? process.env.FS_ATG_STATE_DIR
    : join(__dirname, 'sidecars', 'fs_atg_panel');
  return join(baseDir, '.fsatg_agents.json');
}

function clip(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function safeId(value) {
  const raw = String(value || '').trim().toLowerCase()
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return raw;
}

export function sanitizeAgentIcon(icon, fallback = AGENT_ICON_GALLERY[0]) {
  if (typeof icon === 'string' && IMAGE_DATA_URL_RE.test(icon) && icon.length <= MAX_ICON_DATA_LEN) {
    return { type: 'image', src: icon };
  }
  if (icon && typeof icon === 'object') {
    if (icon.type === 'image' && typeof icon.src === 'string' && IMAGE_DATA_URL_RE.test(icon.src) && icon.src.length <= MAX_ICON_DATA_LEN) {
      return { type: 'image', src: icon.src };
    }
    if (icon.type === 'pixel') {
      const seed = Number.isFinite(Number(icon.seed)) ? Math.abs(Math.round(Number(icon.seed))) % 99999 : fallback.seed;
      const color = /^#[0-9a-f]{6}$/i.test(String(icon.color || '')) ? String(icon.color) : fallback.color;
      const bg = /^#[0-9a-f]{6}$/i.test(String(icon.bg || '')) ? String(icon.bg) : fallback.bg;
      return { type: 'pixel', seed, color, bg };
    }
  }
  return { type: 'pixel', seed: fallback.seed, color: fallback.color, bg: fallback.bg };
}

export function sanitizeAgentPermissions(perms, fallback = {}) {
  const readFiles = typeof perms?.readFiles === 'boolean' ? perms.readFiles : (fallback.readFiles ?? true);
  const writeFiles = typeof perms?.writeFiles === 'boolean' ? perms.writeFiles : (fallback.writeFiles ?? false);
  const runCommands = typeof perms?.runCommands === 'boolean' ? perms.runCommands : (fallback.runCommands ?? false);
  const webSearch = typeof perms?.webSearch === 'boolean' ? perms.webSearch : (fallback.webSearch ?? false);
  const rawPc = String(perms?.pcAccess ?? fallback.pcAccess ?? 'none');
  const pcAccess = VALID_PC_ACCESS.has(rawPc) ? rawPc : 'none';
  return { readFiles, writeFiles, runCommands, webSearch, pcAccess };
}

function readRawStore(filePath) {
  if (!existsSync(filePath)) return { overrides: {}, custom: [] };
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return {
      overrides: parsed && typeof parsed.overrides === 'object' && !Array.isArray(parsed.overrides) ? parsed.overrides : {},
      custom: Array.isArray(parsed?.custom) ? parsed.custom : [],
    };
  } catch {
    return { overrides: {}, custom: [] };
  }
}

function writeRawStore(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), ...data }, null, 2) + '\n', 'utf8');
  renameSync(tmp, filePath);
}

function mergeBuiltin(def, override) {
  if (!override || typeof override !== 'object') {
    return structuredClone(def);
  }
  return {
    ...structuredClone(def),
    name: clip(override.name, MAX_NAME_LEN) || def.name,
    description: clip(override.description, MAX_DESC_LEN) || def.description,
    icon: sanitizeAgentIcon(override.icon, def.icon),
    model: override.model === null || override.model === '' ? null : (clip(override.model, 160) || null),
    prompt: clip(override.prompt, MAX_PROMPT_LEN) || def.prompt,
    enabled: typeof override.enabled === 'boolean' ? override.enabled : def.enabled,
    permissions: sanitizeAgentPermissions(override.permissions, def.permissions),
    routingProfile: ['auto', 'eco', 'fast', 'quality', 'security', 'refactor'].includes(override.routingProfile)
      ? override.routingProfile : def.routingProfile,
    customized: true,
  };
}

function cleanCustom(row) {
  const id = safeId(row?.id);
  const name = clip(row?.name, MAX_NAME_LEN);
  if (!id || !name || BUILTIN_AGENTS.some((b) => b.id === id)) return null;
  const fallbackIcon = AGENT_ICON_GALLERY[id.charCodeAt(0) % AGENT_ICON_GALLERY.length];
  return {
    id,
    builtin: false,
    name,
    description: clip(row.description, MAX_DESC_LEN),
    icon: sanitizeAgentIcon(row.icon, fallbackIcon),
    model: row.model === null || row.model === '' ? null : (clip(row.model, 160) || null),
    routingProfile: ['auto', 'eco', 'fast', 'quality', 'security', 'refactor'].includes(row.routingProfile)
      ? row.routingProfile : 'auto',
    prompt: clip(row.prompt, MAX_PROMPT_LEN),
    enabled: row.enabled !== false,
    permissions: sanitizeAgentPermissions(row.permissions, { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' }),
  };
}

export function listAgents({ filePath } = {}) {
  const target = agentsFilePath(filePath);
  const raw = readRawStore(target);
  const builtins = BUILTIN_AGENTS.map((def) => mergeBuiltin(def, raw.overrides[def.id]));
  const custom = raw.custom.map(cleanCustom).filter(Boolean).slice(0, MAX_CUSTOM_AGENTS);
  return [...builtins, ...custom];
}

export function getAgent(id, { filePath } = {}) {
  const wanted = String(id || '').trim().toLowerCase();
  return listAgents({ filePath }).find((a) => a.id === wanted) || null;
}

export function saveAgent(input, { filePath } = {}) {
  if (!input || typeof input !== 'object') throw new Error('Profil d’agent invalide.');
  const name = clip(input.name, MAX_NAME_LEN);
  if (!name) throw new Error('Le nom de l’agent est obligatoire.');
  const target = agentsFilePath(filePath);
  const raw = readRawStore(target);
  const rawId = safeId(input.id || name);
  const builtinDef = BUILTIN_AGENTS.find((b) => b.id === String(input.id || '').trim().toLowerCase());

  if (builtinDef) {
    raw.overrides[builtinDef.id] = {
      name,
      description: clip(input.description, MAX_DESC_LEN) || builtinDef.description,
      icon: sanitizeAgentIcon(input.icon, builtinDef.icon),
      model: input.model ? clip(input.model, 160) : null,
      routingProfile: ['auto', 'eco', 'fast', 'quality', 'security', 'refactor'].includes(input.routingProfile)
        ? input.routingProfile : builtinDef.routingProfile,
      prompt: clip(input.prompt, MAX_PROMPT_LEN) || builtinDef.prompt,
      enabled: typeof input.enabled === 'boolean' ? input.enabled : (raw.overrides[builtinDef.id]?.enabled ?? builtinDef.enabled),
      permissions: sanitizeAgentPermissions(input.permissions, builtinDef.permissions),
    };
    writeRawStore(target, raw);
    return mergeBuiltin(builtinDef, raw.overrides[builtinDef.id]);
  }

  let id = rawId || `agent-${randomUUID().slice(0, 6)}`;
  const existingIdx = raw.custom.findIndex((c) => safeId(c?.id) === String(input.id || '').trim().toLowerCase());
  if (existingIdx < 0) {
    if (raw.custom.length >= MAX_CUSTOM_AGENTS) {
      throw new Error(`Limite atteinte (${MAX_CUSTOM_AGENTS} agents personnalisés maximum).`);
    }
    if (BUILTIN_AGENTS.some((b) => b.id === id) || raw.custom.some((c) => safeId(c?.id) === id)) {
      id = `${id}-${randomUUID().slice(0, 4)}`;
    }
  } else {
    id = safeId(raw.custom[existingIdx].id);
  }
  const fallbackIcon = AGENT_ICON_GALLERY[Math.floor(Math.random() * AGENT_ICON_GALLERY.length)];
  const saved = {
    id,
    builtin: false,
    name,
    description: clip(input.description, MAX_DESC_LEN),
    icon: sanitizeAgentIcon(input.icon, fallbackIcon),
    model: input.model ? clip(input.model, 160) : null,
    routingProfile: ['auto', 'eco', 'fast', 'quality', 'security', 'refactor'].includes(input.routingProfile)
      ? input.routingProfile : 'auto',
    prompt: clip(input.prompt, MAX_PROMPT_LEN),
    enabled: input.enabled !== false,
    permissions: sanitizeAgentPermissions(input.permissions, { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' }),
  };
  if (existingIdx >= 0) raw.custom[existingIdx] = saved;
  else raw.custom.push(saved);
  writeRawStore(target, raw);
  return saved;
}

export function toggleAgent(id, enabled, { filePath } = {}) {
  const agent = getAgent(id, { filePath });
  if (!agent) throw new Error('Agent introuvable.');
  return saveAgent({ ...agent, enabled: Boolean(enabled) }, { filePath });
}

export function deleteAgent(id, { filePath } = {}) {
  const wanted = String(id || '').trim().toLowerCase();
  if (BUILTIN_AGENTS.some((b) => b.id === wanted)) {
    throw new Error('Les agents intégrés ne peuvent pas être supprimés (désactive-les ou réinitialise-les).');
  }
  const target = agentsFilePath(filePath);
  const raw = readRawStore(target);
  const next = raw.custom.filter((c) => safeId(c?.id) !== wanted);
  if (next.length === raw.custom.length) throw new Error('Agent personnalisé introuvable.');
  raw.custom = next;
  writeRawStore(target, raw);
  return { ok: true, id: wanted };
}

export function resetAgent(id, { filePath } = {}) {
  const wanted = String(id || '').trim().toLowerCase();
  const def = BUILTIN_AGENTS.find((b) => b.id === wanted);
  if (!def) throw new Error('Seuls les agents intégrés peuvent être réinitialisés.');
  const target = agentsFilePath(filePath);
  const raw = readRawStore(target);
  delete raw.overrides[wanted];
  writeRawStore(target, raw);
  return structuredClone(def);
}

export function buildAgentExecutionBrief(agent, userTask) {
  const perms = sanitizeAgentPermissions(agent?.permissions);
  const permissionMode = perms.runCommands ? 'full' : (perms.writeFiles ? 'acceptEdits' : 'plan');
  const executionMode = perms.writeFiles || perms.runCommands ? 'apply' : 'plan';
  const pcLine = {
    none: 'Contrôle PC : désactivé.',
    observe: 'Contrôle PC : observation seule (captures, liste fenêtres, arbre UIA). Aucun clic ni frappe.',
    assisted: 'Contrôle PC : mode assisté (actions UIA/souris/clavier uniquement avec accord préalable sur fenêtre autorisée ; terminaux système et Regedit bloqués).',
    autonomous: 'Contrôle PC : autonome uniquement sur la fenêtre explicitement autorisée (terminaux système, fenêtre Exécuter et Regedit strictement bloqués).',
  }[perms.pcAccess];
  const promptHeader = [
    `[AGENT ACTIF : ${agent.name}]`,
    agent.prompt || agent.description || '',
    `[PERMISSIONS] Lecture:${perms.readFiles ? 'oui' : 'non'} · Écriture:${perms.writeFiles ? 'oui' : 'non'} · Terminal:${perms.runCommands ? 'oui' : 'non'} · Web:${perms.webSearch ? 'oui' : 'non'} · ${pcLine}`,
    '---',
    'DEMANDE :',
    String(userTask || '').trim(),
  ].filter(Boolean).join('\n');
  return {
    task: promptHeader,
    explicitModel: agent.model || undefined,
    permissionMode,
    executionMode,
    capabilities: { ...perms },
    routingProfile: agent.routingProfile || 'auto',
    webSearch: perms.webSearch ? 'auto' : 'off',
    computerUse: perms.pcAccess !== 'none',
    pcAccess: perms.pcAccess,
  };
}
