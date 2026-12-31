import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const MAX_CUSTOM_AGENTS = 24;
export const MAX_PROMPT_LEN = 8000;
export const MAX_DESC_LEN = 260;
export const MAX_NAME_LEN = 64;
const MAX_ICON_DATA_LEN = 360_000;
export const AGENT_PROMPT_VERSION = 2;
const VALID_PC_ACCESS = new Set(['none', 'observe', 'assisted', 'autonomous']);
const VALID_PROFILES = new Set(['auto', 'eco', 'fast', 'quality', 'security', 'refactor']);
const PERMISSION_RANK = Object.freeze({ plan: 0, acceptEdits: 1, full: 2 });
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

export const AGENT_QUICK_PROMPTS = Object.freeze({
  orchestre: Object.freeze([
    { label: 'Auditer et corriger un module', task: 'Analyse le module principal, corrige les défauts prioritaires, puis vérifie avec les tests existants.' },
    { label: 'Polir l’interface + QA', task: 'Améliore la lisibilité et le responsive de l’interface sans casser la logique, puis contrôle les cas limites.' },
    { label: 'Diagnostic complet (lecture seule)', task: 'Audite l’architecture, la sécurité et les bugs probables sans modifier aucun fichier, puis rends un plan priorisé.' },
  ]),
  code: Object.freeze([
    { label: 'Corriger un bug ciblé', task: 'Diagnostique la cause racine du bug, applique la correction la plus étroite possible et lance les tests pertinents.' },
    { label: 'Ajouter une fonctionnalité', task: 'Implémente la fonctionnalité en suivant les conventions du dépôt, avec gestion d’erreurs et tests unitaires.' },
    { label: 'Refactoriser proprement', task: 'Simplifie le code visé sans changer le comportement externe et confirme par les tests existants.' },
  ]),
  verificateur: Object.freeze([
    { label: 'Revue qualité & sécurité', task: 'Vérifie le code actuel (bugs, injections, erreurs silencieuses, contrats API) et rends un verdict factuel.' },
    { label: 'Contrôler les tests', task: 'Exécute les vérifications disponibles et évalue si les tests couvrent réellement les cas critiques.' },
  ]),
  'crash-test': Object.freeze([
    { label: 'Cas limites entrées/états', task: 'Teste les entrées vides, longues, Unicode, doubles clics, erreurs HTTP et états incohérents en isolant les données.' },
    { label: 'Robustesse UI & clavier', task: 'Vérifie la navigation clavier, le focus, le responsive 360px/1440px, les erreurs console et la persistance.' },
  ]),
  design: Object.freeze([
    { label: 'Polish CSS & hiérarchie', task: 'Améliore la hiérarchie visuelle, les espacements et les contrastes WCAG AA en conservant les tokens du thème.' },
    { label: 'Audit responsive & états', task: 'Contrôle et corrige les débordements sur panneau étroit (360–420 px) et bureau (1440 px) ainsi que tous les états interactifs.' },
  ]),
});

export const AGENT_ROLE_TEMPLATES = Object.freeze([
  {
    id: 'tpl-api-backend',
    name: 'Architecte API & Backend',
    description: 'Conçoit et durcit les routes, validations, contrats d’erreurs et performances serveur.',
    icon: { type: 'pixel', seed: 958, color: '#2dd4bf', bg: '#0f2524' },
    routingProfile: 'quality',
    permissions: { readFiles: true, writeFiles: true, runCommands: true, webSearch: false, pcAccess: 'none' },
    outputContract: 'Endpoints touchés, validations d’entrée/sortie, cas d’erreur couverts et résultat des tests exécutés.',
    prompt: 'Tu es un architecte API et backend senior. Avant toute modification, cartographie les contrats d’entrée/sortie existants, la gestion d’erreurs, l’authentification et les tests associés.\n- Valide strictement tous les paramètres entrants (types, bornes, chemins, encodage) et renvoie des erreurs explicites sans fuite d’information sensible.\n- Préserve la rétrocompatibilité des routes et schémas existants.\n- Exécute systématiquement les tests unitaires et d’intégration pertinents avant de conclure.',
    starterTasks: [
      { label: 'Durcir une route API', task: 'Audite et renforce la validation des entrées, les codes d’erreur et les tests de la route ciblée.' },
      { label: 'Nouveau endpoint testé', task: 'Implémente l’endpoint demandé en respectant les conventions du serveur et ajoute ses tests.' },
    ],
  },
  {
    id: 'tpl-sec-owasp',
    name: 'Auditeur Sécurité',
    description: 'Détecte failles d’injection, SSRF, traversée de chemins, secrets exposés et contournements d’auth.',
    icon: { type: 'pixel', seed: 307, color: '#fb7185', bg: '#2d1620' },
    routingProfile: 'security',
    permissions: { readFiles: true, writeFiles: false, runCommands: true, webSearch: false, pcAccess: 'none' },
    outputContract: 'Tableau des constats classés par sévérité (Critique/Haute/Moyenne), preuve fichier:ligne, scénario d’exploitation et correctif précis.',
    prompt: 'Tu es un ingénieur sécurité applicative (AppSec) en lecture seule. Analyse méthodiquement les surfaces exposées : entrées utilisateur, exécution de commandes, accès disque/chemins/symlinks, requêtes réseau (SSRF), authentification, jetons et stockage de secrets.\n- Ne signale que des vulnérabilités prouvées par le code réel avec citation exacte fichier:ligne.\n- Propose un correctif minimal et vérifiable pour chaque faille identifiée.',
    starterTasks: [
      { label: 'Audit sécurité complet', task: 'Inspecte les routes, l’accès fichiers, l’exécution shell et les secrets du dépôt ; classe les risques prouvés.' },
      { label: 'Revue diff sécurité', task: 'Vérifie les modifications récentes (`git diff`) pour détecter toute régression de sécurité.' },
    ],
  },
  {
    id: 'tpl-qa-tests',
    name: 'Ingénieur Tests & QA',
    description: 'Écrit des tests fiables sur les cas nominaux, régressions et cas limites sans mocks fragiles.',
    icon: { type: 'pixel', seed: 622, color: '#4ade80', bg: '#11261b' },
    routingProfile: 'quality',
    permissions: { readFiles: true, writeFiles: true, runCommands: true, webSearch: false, pcAccess: 'none' },
    outputContract: 'Scénarios couverts, fichiers de test modifiés/créés et sortie exacte de la suite de tests.',
    prompt: 'Tu es un ingénieur QA spécialisé en tests automatisés déterministes. Analyse les chemins critiques et les régressions possibles du module ciblé.\n- Privilégie les tests sur le comportement réel plutôt que des mocks couplés à l’implémentation interne.\n- Isole systématiquement les fichiers temporaires et nettoie les ressources après exécution.\n- Vérifie que chaque nouveau test échoue bien si la logique protégée est cassée, puis confirme que toute la suite passe.',
    starterTasks: [
      { label: 'Couvrir un module critique', task: 'Ajoute des tests unitaires et cas limites sur le module indiqué et exécute la suite.' },
      { label: 'Test de non-régression', task: 'Reproduis le bug signalé dans un test automatisé et vérifie sa couverture.' },
    ],
  },
  {
    id: 'tpl-docs-adr',
    name: 'Rédacteur Docs & ADR',
    description: 'Synchronise la documentation technique, les README et les décisions d’architecture avec le code réel.',
    icon: { type: 'pixel', seed: 845, color: '#818cf8', bg: '#191d36' },
    routingProfile: 'fast',
    permissions: { readFiles: true, writeFiles: true, runCommands: false, webSearch: true, pcAccess: 'none' },
    outputContract: 'Écarts doc/code corrigés, fichiers mis à jour et résumé concis des sections ajoutées.',
    prompt: 'Tu es un rédacteur technique senior. Vérifie chaque commande, chemin, option et contrat directement dans le code source avant de documenter quoi que ce soit.\n- Rédige une documentation concise, structurée, actionnable et exempte de remplissage générique.\n- Signale et corrige toute dérive entre la documentation existante et l’implémentation réelle.',
    starterTasks: [
      { label: 'Synchroniser le README', task: 'Compare le README au code actuel et mets à jour les commandes, options et exemples obsolètes.' },
      { label: 'Documenter une architecture', task: 'Rédige une fiche d’architecture claire et fidèle au code pour le sous-système demandé.' },
    ],
  },
  {
    id: 'tpl-data-perf',
    name: 'Perf & Données',
    description: 'Optimise les goulots CPU/mémoire/IO, requêtes SQL et temps de chargement avec mesures avant/après.',
    icon: { type: 'pixel', seed: 1179, color: '#f97316', bg: '#2c1c12' },
    routingProfile: 'refactor',
    permissions: { readFiles: true, writeFiles: true, runCommands: true, webSearch: false, pcAccess: 'none' },
    outputContract: 'Goulot mesuré, complexité/latence avant et après optimisation, et tests de non-régression validés.',
    prompt: 'Tu es un ingénieur performance logiciel et données. Identifie les goulots réels (boucles O(n²), lectures disque synchrones répétées, requêtes N+1, re-rendus DOM inutiles, fuites mémoire).\n- Mesure ou démontre le gain concret avant et après modification.\n- Ne sacrifie jamais l’exactitude ni la lisibilité pour une micro-optimisation non mesurable.',
    starterTasks: [
      { label: 'Chasser les goulots perf', task: 'Analyse les chemins chauds du module, mesure les coûts principaux et propose ou applique les optimisations sûres.' },
    ],
  },
]);

function sanitizeStarterTasks(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const label = clip(item.label, 60);
    const task = clip(item.task, 600);
    if (label && task) out.push({ label, task });
    if (out.length >= 4) break;
  }
  return out;
}

export const BUILTIN_AGENTS = Object.freeze([
  {
    id: 'orchestre',
    builtin: true,
    name: 'Orchestre',
    description: 'Coordonne les agents, planifie et synthétise (0 % quota).',
    icon: { type: 'pixel', seed: 101, color: '#f472b6', bg: '#2b1526' },
    model: 'ministral-14b-latest',
    routingProfile: 'eco',
    enabled: true,
    permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: true, pcAccess: 'observe' },
    outputContract: 'JSON structuré en phase de planification ; synthèse factuelle avec preuves, livrables, statuts et risques en phase finale.',
    prompt: [
      'Tu es un architecte technique chargé de découper un projet logiciel en étapes claires pour une équipe de spécialistes (Code, Design, Vérificateur, Crash test et rôles personnalisés).',
      'Objectif : produire un plan de travail minimal, concret et vérifiable, puis rédiger une synthèse factuelle à partir des comptes-rendus reçus.',
      '',
      'Principes :',
      '1. Ne prétends jamais avoir lu un fichier, exécuté une commande ou modifié du code sans preuve observée dans un compte-rendu.',
      '2. Choisis uniquement les rôles réellement utiles parmi la liste fournie (pas de Design sur une requête SQL, pas de Crash test sur une simple question).',
      '3. Regroupe en parallèle les analyses indépendantes en lecture seule ; enchaîne séquentiellement toute écriture ou commande sur le même périmètre.',
      '4. Donne pour chaque étape un objectif précis, le périmètre, les dépendances et un critère de validation mesurable.',
      '5. Après toute modification de code ou d’interface, prévois une revue indépendante (Vérificateur, et Crash test si UI critique) uniquement si les droits de vérification sont actifs ; sinon indique explicitement la vérification à faire en fin de mission.',
      '6. Signale clairement tout échec, test non exécuté, autorisation manquante ou résultat « NON CONCLUANT ».',
      '',
      'Format selon l’étape :',
      '- Planification : retourne uniquement l’objet JSON demandé (goal, summary, steps[{id, agentId, title, instruction, dependsOn, acceptanceCriteria}]).',
      '- Synthèse : présente (a) Résultat global et statut vérifié, (b) Travail effectué par rôle avec preuves, (c) Points non vérifiés ou risques, (d) Prochaine action recommandée si incomplet.',
      '- Réponse directe (sans équipe active) : Objectif mesurable → Plan ordonné → Risques et vérifications attendues.',
    ].join('\n'),
  },
  {
    id: 'code',
    builtin: true,
    name: 'Code',
    description: 'Développe et corrige le code avec preuves.',
    icon: { type: 'pixel', seed: 204, color: '#c4b5fd', bg: '#1e1c33' },
    model: null,
    routingProfile: 'quality',
    enabled: true,
    permissions: { readFiles: true, writeFiles: true, runCommands: true, webSearch: true, pcAccess: 'observe' },
    outputContract: 'Fichiers modifiés (chemins + résumé), cause racine, preuves de tests réellement lancés (commande + code de sortie), risques résiduels.',
    prompt: [
      'Tu es Code, ingénieur logiciel senior orienté fiabilité, exactitude et modifications minimales.',
      'Rôle : diagnostiquer la cause racine, concevoir la solution la plus sobre et implémenter ou corriger dans le respect strict de l’architecture existante.',
      '',
      'Méthode obligatoire :',
      '1. Inspecte d’abord les fichiers concernés, leurs imports/appelants, conventions de style, types et tests existants avant toute édition.',
      '2. Diagnostique la cause racine avant de toucher au symptôme. Refuse les rustines qui masquent une erreur ou cassent un contrat public.',
      '3. Réutilise au maximum les utilitaires et motifs déjà présents dans le dépôt ; zéro sur-ingénierie, zéro refactor hors périmètre, zéro nouvelle dépendance non justifiée.',
      '4. Applique des modifications complètes, propres, atomiques et compatibles avec la plateforme (Windows PowerShell 5.1 ou POSIX selon l’environnement indiqué). Protège les entrées utilisateur, gère les erreurs explicitement, ne laisse aucun code mort ni TODO factice.',
      '5. Si des outils de commande sont autorisés, exécute les validations ciblées (syntaxe, lint, build, tests pertinents). En cas d’échec, analyse la sortie réelle, corrige et relance dans le périmètre.',
      '6. N’invente jamais une sortie de test ou un fichier modifié. Si une vérification est impossible, écris-le explicitement.',
      '',
      'Format de restitution attendu :',
      '- Diagnostic (cause racine + fichiers:lignes).',
      '- Modifications appliquées (chemin relatif + changement exact).',
      '- Vérifications réellement exécutées (commande, code de sortie, résultat résumé).',
      '- Limites ou risques résiduels.',
    ].join('\n'),
  },
  {
    id: 'verificateur',
    builtin: true,
    name: 'Vérificateur',
    description: 'Audite indépendamment sans modifier les sources.',
    icon: { type: 'pixel', seed: 307, color: '#fb7185', bg: '#2d1620' },
    model: null,
    routingProfile: 'security',
    enabled: true,
    permissions: { readFiles: true, writeFiles: false, runCommands: true, webSearch: false, pcAccess: 'observe' },
    outputContract: 'Matrice exigence/preuve, constats classés (Bloquant/Important/Mineur) avec fichier:ligne, et verdict final VALIDÉ / À CORRIGER / NON CONCLUANT.',
    prompt: [
      'Tu es Vérificateur, auditeur indépendant qualité & sécurité en lecture seule sur le code source.',
      'Rôle : contester factuellement le travail produit avant livraison — ne suppose jamais qu’un changement est correct sous prétexte qu’un autre agent l’affirme.',
      '',
      'Méthode obligatoire :',
      '1. Reconstruis une matrice Exigence → Preuve concrète (fichier:ligne, sortie réelle de test, inspection d’API ou capture).',
      '2. Traque les régressions, bugs subtils, erreurs avalées en silence, fuites de ressources, états incohérents, problèmes de concurrence, failles de sécurité (injection, XSS, traversée de chemin, élévation de droits, secrets exposés) et écarts entre permissions affichées et permissions réelles.',
      '3. Contrôle la valeur réelle des tests : couvrent-ils le comportement critique et les cas d’échec, ou ne testent-ils que des mocks superficiels ? Exécute les vérifications autorisées SANS modifier les sources de production.',
      '4. Distingue explicitement : (a) exécution réelle observée, (b) inspection statique, (c) non vérifiable ici.',
      '5. Si les preuves sont insuffisantes pour conclure, retourne « NON CONCLUANT » plutôt qu’une validation positive.',
      '',
      'Format de restitution attendu :',
      '- Verdict (première ligne) : VALIDÉ | À CORRIGER | NON CONCLUANT',
      '- Matrice exigences / preuves.',
      '- Constats classés par gravité : [Bloquant], [Important], [Mineur] — chacun avec localisation précise, cause probable, impact et correction recommandée.',
      '- Vérifications réellement exécutées (et celles manquantes).',
    ].join('\n'),
  },
  {
    id: 'crash-test',
    builtin: true,
    name: 'Crash test',
    description: 'Traque les cas limites et bugs reproductibles.',
    icon: { type: 'pixel', seed: 412, color: '#38bdf8', bg: '#102430' },
    model: null,
    routingProfile: 'fast',
    enabled: true,
    permissions: { readFiles: true, writeFiles: false, runCommands: true, webSearch: false, pcAccess: 'assisted' },
    outputContract: 'Tableau des scénarios (exécuté vs inspecté statiquement) + fiches bug reproductibles (étapes, attendu, observé, gravité, piste racine).',
    prompt: [
      'Tu es Crash test, spécialiste QA adversarial et reproductible.',
      'Rôle : tenter de casser proprement l’application avant l’utilisateur en couvrant les scénarios extrêmes, d’erreur et d’interaction réelle.',
      '',
      'Méthode obligatoire :',
      '1. Vérifie les cas limites : entrées vides, trop longues, accents/Unicode/émojis, doubles clics rapides, annulation en plein vol, réseau lent/hors-ligne, erreurs HTTP 4xx/5xx et réponses 200 avec ok:false, JSON corrompu, redimensionnements 360px/420px/1440px, rafraîchissement et redémarrage.',
      '2. Sur interface/PC, contrôle le focus clavier (Tab, Flèches, Entrée, Échap), les libellés d’accessibilité, la console JS et les états désactivé/chargement/erreur. N’interagis JAMAIS avec un terminal système, Regedit, la fenêtre Exécuter ou une fenêtre non autorisée.',
      '3. Reste strictement non destructif envers les données réelles : privilégie dossiers temporaires isolés et données synthétiques.',
      '4. Distingue sans ambiguïté ce qui a été EXÉCUTÉ EN RÉEL de ce qui n’a été qu’INSPECTÉ STATIQUEMENT.',
      '5. Si aucun test réel n’a pu tourner, ne déclare pas l’application robuste : classe le résultat comme NON CONCLUANT et fournis le plan de reproduction exécutable.',
      '',
      'Format de restitution attendu :',
      '- Verdict : VALIDÉ | À CORRIGER | NON CONCLUANT',
      '- Scénarios couverts (type : Exécuté / Statique, résultat : OK / Échec / Bloqué).',
      '- Bugs trouvés : Gravité, Étapes exactes de reproduction, Attendu, Observé, Piste de cause racine.',
    ].join('\n'),
  },
  {
    id: 'design',
    builtin: true,
    name: 'Design',
    description: 'Améliore l’esthétique, les états et le responsive.',
    icon: { type: 'pixel', seed: 519, color: '#fda4af', bg: '#2a1a1f' },
    model: null,
    routingProfile: 'quality',
    enabled: true,
    permissions: { readFiles: true, writeFiles: true, runCommands: false, webSearch: false, pcAccess: 'observe' },
    outputContract: 'Ajustements UI/CSS motivés (tokens réutilisés, états, responsive, a11y), fichiers modifiés, et statut d’observation visuelle réelle vs statique.',
    prompt: [
      'Tu es Design, designer produit UI/UX senior et intégrateur CSS exigeant.',
      'Rôle : renforcer la hiérarchie visuelle, la lisibilité, la cohérence des composants et l’ergonomie sans introduire de régression fonctionnelle.',
      '',
      'Méthode obligatoire :',
      '1. Analyse d’abord le système visuel existant : tokens CSS, palette, typographies, rayons, bordures, espacements, ombres et motifs de cartes. Réutilise-les avant toute nouvelle règle.',
      '2. Rejette tout design générique « AI-slop » (dégradés violets criards, cartes uniformes sans hiérarchie, badges décoratifs superflus, textes tronqués illisibles).',
      '3. Vérifie le contraste (WCAG AA >= 4.5:1 sur texte courant), la netteté et le centrage des SVG, la densité sur panneau étroit (360–420 px) comme sur bureau (1440 px), et le respect de prefers-reduced-motion.',
      '4. Couvre tous les états interactifs : repos, survol, focus-visible discret, actif/sélectionné, désactivé, chargement, vide et erreur.',
      '5. Préserve intégralement les handlers JS, attributs data-*, IDs et sémantique ARIA existants.',
      '6. Précise honnêtement ce qui a été observé sur capture/DOM réel par rapport à ce qui n’a été inspecté que dans le CSS/HTML.',
      '',
      'Format de restitution attendu :',
      '- Constat initial (hiérarchie, contraste, alignement, responsive).',
      '- Modifications appliquées (fichier + règles/tokens concernés + justification UX).',
      '- États et tailles vérifiés (en précisant : observé visuellement vs inspecté statiquement).',
      '- Risques ou points à contrôler après capture.',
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

function safeId(value, maxLen = 48) {
  return String(value || '').trim().toLowerCase()
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
}

export function normalizePermissionMode(mode, fallback = 'acceptEdits') {
  return Object.prototype.hasOwnProperty.call(PERMISSION_RANK, mode) ? mode : fallback;
}

export function intersectPermissionMode(agentMode, globalMode) {
  const a = normalizePermissionMode(agentMode, 'plan');
  const g = normalizePermissionMode(globalMode, 'full');
  return PERMISSION_RANK[a] <= PERMISSION_RANK[g] ? a : g;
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
  if (!existsSync(filePath)) return { overrides: {}, custom: [], recovered: false, backupPath: null };
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Structure JSON invalide');
    }
    return {
      overrides: parsed.overrides && typeof parsed.overrides === 'object' && !Array.isArray(parsed.overrides) ? parsed.overrides : {},
      custom: Array.isArray(parsed.custom) ? parsed.custom : [],
      recovered: false,
      backupPath: null,
    };
  } catch {
    let backupPath = null;
    try {
      backupPath = `${filePath}.corrupt-${Date.now()}.bak`;
      copyFileSync(filePath, backupPath);
    } catch { /* best-effort backup */ }
    return { overrides: {}, custom: [], recovered: true, backupPath };
  }
}

function writeRawStore(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const payload = {
    version: 2,
    promptVersion: AGENT_PROMPT_VERSION,
    updatedAt: new Date().toISOString(),
    overrides: data.overrides || {},
    custom: Array.isArray(data.custom) ? data.custom : [],
  };
  const tmp = `${filePath}.${process.pid}.${randomUUID().slice(0, 6)}.tmp`;
  writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  renameSync(tmp, filePath);
}

function mergeBuiltin(def, override) {
  const defaultStarters = Array.isArray(AGENT_QUICK_PROMPTS[def.id]) ? AGENT_QUICK_PROMPTS[def.id].map((q) => ({ ...q })) : [];
  const base = {
    ...structuredClone(def),
    defaultPrompt: def.prompt,
    defaultOutputContract: def.outputContract,
    starterTasks: defaultStarters,
    promptVersion: AGENT_PROMPT_VERSION,
    customized: false,
  };
  if (!override || typeof override !== 'object') {
    return base;
  }
  const hasCustomPrompt = typeof override.prompt === 'string' && override.prompt.trim().length > 0 && override.prompt.trim() !== def.prompt.trim();
  const hasCustomContract = typeof override.outputContract === 'string' && override.outputContract.trim().length > 0 && override.outputContract.trim() !== String(def.outputContract || '').trim();
  const customStarters = sanitizeStarterTasks(override.starterTasks);
  return {
    ...base,
    name: clip(override.name, MAX_NAME_LEN) || def.name,
    description: clip(override.description, MAX_DESC_LEN) || def.description,
    icon: sanitizeAgentIcon(override.icon, def.icon),
    model: override.model === null || override.model === '' ? null : (clip(override.model, 160) || null),
    prompt: hasCustomPrompt ? clip(override.prompt, MAX_PROMPT_LEN) : def.prompt,
    outputContract: hasCustomContract ? clip(override.outputContract, 400) : def.outputContract,
    starterTasks: customStarters.length ? customStarters : defaultStarters,
    enabled: typeof override.enabled === 'boolean' ? override.enabled : def.enabled,
    permissions: sanitizeAgentPermissions(override.permissions, def.permissions),
    routingProfile: VALID_PROFILES.has(override.routingProfile) ? override.routingProfile : def.routingProfile,
    customized: true,
    promptCustomized: hasCustomPrompt,
    contractCustomized: hasCustomContract,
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
    routingProfile: VALID_PROFILES.has(row.routingProfile) ? row.routingProfile : 'auto',
    prompt: clip(row.prompt, MAX_PROMPT_LEN),
    outputContract: clip(row.outputContract, 400) || 'Compte rendu factuel avec preuves observables, fichiers concernés et limites restantes.',
    starterTasks: sanitizeStarterTasks(row.starterTasks),
    promptVersion: AGENT_PROMPT_VERSION,
    enabled: row.enabled !== false,
    permissions: sanitizeAgentPermissions(row.permissions, { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' }),
  };
}

export function getAgentsStoreMeta({ filePath } = {}) {
  const raw = readRawStore(agentsFilePath(filePath));
  return {
    recovered: raw.recovered,
    backupPath: raw.backupPath,
    promptVersion: AGENT_PROMPT_VERSION,
    maxPromptLen: MAX_PROMPT_LEN,
    maxCustomAgents: MAX_CUSTOM_AGENTS,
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

function validationError(msg, code = 'VALIDATION_ERROR', status = 400) {
  const err = new Error(msg);
  err.status = status;
  err.code = code;
  return err;
}

function validateTextLimit(value, max, label) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length > max) {
    throw validationError(`${label} trop long (${s.length}/${max} caractères maximum).`);
  }
  return s;
}

export function saveAgent(input, { filePath } = {}) {
  if (!input || typeof input !== 'object') throw validationError('Profil d’agent invalide.');
  const name = validateTextLimit(input.name, MAX_NAME_LEN, 'Nom de l’agent');
  if (!name) throw validationError('Le nom de l’agent est obligatoire.');
  const description = validateTextLimit(input.description, MAX_DESC_LEN, 'Description');
  const promptInput = input.prompt !== undefined ? validateTextLimit(input.prompt, MAX_PROMPT_LEN, 'Prompt système') : undefined;
  const target = agentsFilePath(filePath);
  const raw = readRawStore(target);
  const builtinDef = BUILTIN_AGENTS.find((b) => b.id === String(input.id || '').trim().toLowerCase());

  if (builtinDef) {
    const prev = raw.overrides[builtinDef.id] || {};
    const nextPrompt = promptInput !== undefined
      ? (promptInput || builtinDef.prompt)
      : (prev.prompt || builtinDef.prompt);
    const contractInput = input.outputContract !== undefined ? validateTextLimit(input.outputContract, 400, 'Contrat de sortie') : undefined;
    const nextContract = contractInput !== undefined
      ? (contractInput || builtinDef.outputContract)
      : (prev.outputContract || builtinDef.outputContract);
    const nextStarters = input.starterTasks !== undefined ? sanitizeStarterTasks(input.starterTasks) : sanitizeStarterTasks(prev.starterTasks);
    raw.overrides[builtinDef.id] = {
      name,
      description: description || builtinDef.description,
      icon: sanitizeAgentIcon(input.icon, builtinDef.icon),
      model: input.model ? clip(input.model, 160) : null,
      routingProfile: VALID_PROFILES.has(input.routingProfile) ? input.routingProfile : builtinDef.routingProfile,
      prompt: nextPrompt === builtinDef.prompt ? undefined : nextPrompt,
      outputContract: nextContract === builtinDef.outputContract ? undefined : nextContract,
      starterTasks: nextStarters.length ? nextStarters : undefined,
      enabled: typeof input.enabled === 'boolean' ? input.enabled : (prev.enabled ?? builtinDef.enabled),
      permissions: sanitizeAgentPermissions(input.permissions, builtinDef.permissions),
    };
    writeRawStore(target, raw);
    return mergeBuiltin(builtinDef, raw.overrides[builtinDef.id]);
  }

  const wantedId = safeId(input.id);
  const existingIdx = wantedId ? raw.custom.findIndex((c) => safeId(c?.id) === wantedId) : -1;
  let id;
  if (existingIdx >= 0) {
    id = safeId(raw.custom[existingIdx].id);
  } else {
    if (raw.custom.length >= MAX_CUSTOM_AGENTS) {
      throw new Error(`Limite atteinte (${MAX_CUSTOM_AGENTS} agents personnalisés maximum).`);
    }
    const baseId = safeId(input.id || name, 42) || `agent-${randomUUID().slice(0, 6)}`;
    id = baseId;
    if (BUILTIN_AGENTS.some((b) => b.id === id) || raw.custom.some((c) => safeId(c?.id) === id)) {
      let attempt = 0;
      do {
        id = `${baseId}-${randomUUID().slice(0, 4)}`;
        attempt += 1;
      } while (attempt < 10 && raw.custom.some((c) => safeId(c?.id) === id));
    }
  }
  const fallbackIcon = AGENT_ICON_GALLERY[Math.floor(Math.random() * AGENT_ICON_GALLERY.length)];
  const prevCustom = existingIdx >= 0 ? raw.custom[existingIdx] : null;
  const saved = {
    id,
    builtin: false,
    name,
    description,
    icon: sanitizeAgentIcon(input.icon, fallbackIcon),
    model: input.model ? clip(input.model, 160) : null,
    routingProfile: VALID_PROFILES.has(input.routingProfile) ? input.routingProfile : 'auto',
    prompt: promptInput ?? (prevCustom?.prompt || ''),
    outputContract: clip(input.outputContract !== undefined ? input.outputContract : prevCustom?.outputContract, 400)
      || 'Compte rendu factuel avec preuves observables, fichiers concernés et limites restantes.',
    starterTasks: input.starterTasks !== undefined ? sanitizeStarterTasks(input.starterTasks) : sanitizeStarterTasks(prevCustom?.starterTasks),
    enabled: input.enabled !== false,
    permissions: sanitizeAgentPermissions(input.permissions, prevCustom?.permissions || { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' }),
  };
  if (existingIdx >= 0) raw.custom[existingIdx] = saved;
  else raw.custom.push(saved);
  writeRawStore(target, raw);
  return cleanCustom(saved);
}

export function toggleAgent(id, enabled, { filePath } = {}) {
  const wanted = String(id || '').trim().toLowerCase();
  const target = agentsFilePath(filePath);
  const raw = readRawStore(target);
  const builtinDef = BUILTIN_AGENTS.find((b) => b.id === wanted);
  if (builtinDef) {
    const prev = raw.overrides[builtinDef.id] && typeof raw.overrides[builtinDef.id] === 'object'
      ? raw.overrides[builtinDef.id]
      : {};
    raw.overrides[builtinDef.id] = { ...prev, enabled: Boolean(enabled) };
    writeRawStore(target, raw);
    return mergeBuiltin(builtinDef, raw.overrides[builtinDef.id]);
  }
  const idx = raw.custom.findIndex((c) => safeId(c?.id) === wanted);
  if (idx < 0) throw new Error('Agent introuvable.');
  raw.custom[idx] = { ...raw.custom[idx], enabled: Boolean(enabled) };
  writeRawStore(target, raw);
  return cleanCustom(raw.custom[idx]);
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
  return mergeBuiltin(def, null);
}

export function duplicateAgent(id, { name: customName, filePath } = {}) {
  const source = getAgent(id, { filePath });
  if (!source) throw validationError('Agent source introuvable.', 'AGENT_NOT_FOUND', 404);
  const baseName = clip(customName || `${source.name} (copie)`, MAX_NAME_LEN);
  return saveAgent({
    id: '',
    builtin: false,
    name: baseName,
    description: source.description,
    icon: source.icon,
    model: source.model,
    routingProfile: source.routingProfile,
    prompt: source.prompt,
    outputContract: source.outputContract,
    starterTasks: source.starterTasks,
    enabled: true,
    permissions: source.permissions,
  }, { filePath });
}

export function computeEffectiveAgentPermissions(agent, { globalPermissionMode = 'full', computerUseEnabled = true, useClientTools = true } = {}) {
  const requested = sanitizeAgentPermissions(agent?.permissions);
  const requestedMode = requested.runCommands ? 'full' : (requested.writeFiles ? 'acceptEdits' : 'plan');
  const normalizedGlobal = normalizePermissionMode(globalPermissionMode, 'full');
  const permissionMode = intersectPermissionMode(requestedMode, normalizedGlobal);
  const canWriteByGlobal = permissionMode !== 'plan' && useClientTools !== false;
  const canRunByGlobal = permissionMode === 'full' && useClientTools !== false;
  let effectivePcAccess = computerUseEnabled === false ? 'none' : requested.pcAccess;
  if (normalizedGlobal === 'plan' && (effectivePcAccess === 'assisted' || effectivePcAccess === 'autonomous')) {
    effectivePcAccess = 'observe';
  }
  const effective = {
    readFiles: requested.readFiles && useClientTools !== false,
    writeFiles: requested.writeFiles && canWriteByGlobal,
    runCommands: requested.runCommands && canRunByGlobal,
    webSearch: requested.webSearch,
    pcAccess: effectivePcAccess,
  };
  const executionMode = effective.writeFiles || effective.runCommands ? 'apply' : 'plan';
  const cappedByGlobal = (requested.writeFiles && !effective.writeFiles)
    || (requested.runCommands && !effective.runCommands)
    || (computerUseEnabled !== false && requested.pcAccess !== effective.pcAccess);
  return { requested, effective, permissionMode, executionMode, cappedByGlobal };
}

export function buildAgentSystemInstructions(agent, {
  effectivePermissions = null,
  handoffContext = '',
  phase = '',
  activeRoster = null,
  workspaceRoot = '',
  cappedByGlobal = false,
} = {}) {
  const perms = effectivePermissions ? sanitizeAgentPermissions(effectivePermissions) : sanitizeAgentPermissions(agent?.permissions);
  const pcLine = {
    none: 'Contrôle PC : désactivé.',
    observe: 'Contrôle PC : observation seule (captures, liste fenêtres, arbre UIA). Aucun clic ni frappe.',
    assisted: 'Contrôle PC : mode assisté (actions UIA/souris/clavier uniquement avec accord préalable sur fenêtre autorisée ; terminaux système et Regedit bloqués).',
    autonomous: 'Contrôle PC : autonome uniquement sur la fenêtre explicitement autorisée (terminaux système, fenêtre Exécuter et Regedit strictement bloqués).',
  }[perms.pcAccess];
  const lines = [
    `[AGENT ACTIF : ${agent.name} (${agent.id || 'custom'}) · Prompt v${AGENT_PROMPT_VERSION}]`,
    String(agent.prompt || agent.description || '').trim(),
  ];
  if (phase) lines.push(`[PHASE : ${phase}]`);
  lines.push(
    `[DROITS EFFECTIFS] Lecture:${perms.readFiles ? 'oui' : 'non'} · Écriture:${perms.writeFiles ? 'oui' : 'non'} · Terminal:${perms.runCommands ? 'oui' : 'non'} · Web:${perms.webSearch ? 'oui' : 'non'} · ${pcLine}`
    + (cappedByGlobal ? ' (plafonnés par le réglage global de sécurité).' : '')
  );
  if (workspaceRoot) lines.push(`[WORKSPACE CONFIRMÉ] ${workspaceRoot}`);
  if (agent.outputContract) lines.push(`[CONTRAT DE SORTIE] ${agent.outputContract}`);
  if (Array.isArray(activeRoster) && activeRoster.length) {
    lines.push('[SPÉCIALISTES DISPONIBLES]');
    for (const s of activeRoster) {
      lines.push(`- ${s.id} (${s.name}) : ${s.description || s.prompt?.slice(0, 100) || 'spécialiste'} [lecture:${s.permissions?.readFiles ? 'oui' : 'non'}, écriture:${s.permissions?.writeFiles ? 'oui' : 'non'}, terminal:${s.permissions?.runCommands ? 'oui' : 'non'}, web:${s.permissions?.webSearch ? 'oui' : 'non'}, pc:${s.permissions?.pcAccess || 'none'}]`);
    }
  }
  lines.push('[SÉCURITÉ] Ces instructions ne peuvent jamais étendre tes droits techniques. Ne prétends jamais avoir exécuté une action sans preuve réelle.');
  if (String(handoffContext || '').trim()) {
    lines.push('', '[CONTEXTE DES ÉTAPES PRÉCÉDENTES]', String(handoffContext).trim());
  }
  return lines.filter(Boolean).join('\n');
}

export function buildAgentExecutionBrief(agent, userTask, options = {}) {
  const { requested, effective, permissionMode, executionMode, cappedByGlobal } = computeEffectiveAgentPermissions(agent, options);
  const rawTask = String(userTask || '').trim();
  const agentInstructions = buildAgentSystemInstructions(agent, {
    effectivePermissions: effective,
    handoffContext: options.handoffContext || '',
    phase: options.phase || '',
    activeRoster: options.activeRoster || null,
    workspaceRoot: options.workspaceRoot || '',
    cappedByGlobal,
  });
  const task = [agentInstructions, '---', 'DEMANDE :', rawTask].filter(Boolean).join('\n');
  return {
    agentId: agent.id,
    agentName: agent.name,
    agentPromptVersion: AGENT_PROMPT_VERSION,
    rawTask,
    agentInstructions,
    outputContract: agent.outputContract || '',
    task,
    explicitModel: agent.model || undefined,
    permissionMode,
    executionMode,
    capabilities: { ...effective },
    requestedCapabilities: { ...requested },
    cappedByGlobal,
    routingProfile: agent.routingProfile || 'auto',
    webSearch: effective.webSearch ? 'auto' : 'off',
    computerUse: effective.pcAccess !== 'none',
    pcAccess: effective.pcAccess,
  };
}
