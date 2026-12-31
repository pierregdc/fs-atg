# Changelog

Historique des versions de **France Student [ATG]** (`fs-atg`).

## v4.0.0

- **Empreinte Antigravity minimale** : consolidation à **7 outils MCP** (`fs_delegate`, `fs_job_status`, `fs_mcp_hub`, `fs_memory`, `fs_status`, `fs_team`, `fs_undo`), **6 skills** (`/fs`, `/plan`, `/patch`, `/undo`, `/quota`, `/mcp`), règles compactes et purge automatique des anciennes entrées `fs-scan-*`.
- **Orchestre & multi-agents** : ajout de `agent_orchestrator.mjs` (DAG multi-agents avec preuve QA corroborée en écriture et synthèse honnête en lecture seule), `manual_missions.mjs` (suivi local des missions humaines) et `persistent_conversations.mjs` (registre par compte/projet/agent).
- **Hub MCP productivité & Suite Studio (11 moteurs)** : refonte de `mcp_hub.mjs` et ajout de `studio_tools.mjs` (`Sculta 3D`, `OpenPencil`, `OfficeCLI`, `HyperFrames`, `AgentCAD`, `Clipen`, `AgentDraw`, `WASD Engine`, `OpenKatana`, `Agent Browser`, `Jolteon`) avec `process_runner.mjs` et garde-fou `permissionMode: "plan"`.
- **Routage intelligent & hook auto-délégation** : escalade `exempt → light → medium → heavy` prête pour les futurs modèles, filtrage des questions méta et auto-synchronisation du projet Antigravity.
- **Panneau latéral v4 & sécurité** : nouveaux layouts `mcp-layout-v4` et `settings-layout-v4`, refonte **Agents** (`agents-panel.js`/`agents-panel.css`), frontière d’autorisation explicite (`france_student_adapter.mjs`), worker Computer Use (`scripts/computer_worker.ps1`), et auto-updater basé sur releases taguées avec vérification SHA-256.
- **Page de présentation GitHub** : nouvelle bannière `docs/banner.svg`, refonte complète du `README.md` dans l’esprit de `fs-plus`, et ajout de `docs/fonctionnalites.md`, `docs/guide.md` et `docs/faq.md`.

## v2.20.1

- **8 thèmes & vrai Mode Glass** : ajout de **Full Black** (OLED), **Gris**, **Rouge**, **Vert** et **Jaune** en plus de **Bleu FS**, **Ardoise** et **Minuit**, avec harmonisation complète des boutons, pilules, focus et anneaux d'accent ; le **Mode Glass** conserve le fond du thème choisi et floute/réfracte les cartes et le dock flottant.
- **Correctif** : le panneau Tâches et équipes et la Restauration du projet se chargent avec le service à jour (routes `/api/tasks`, `/api/checkpoints`).
- **Panneau compte** : opérations explicites, conversations paginées par 20, retour OAuth contrôlé.
- **GitHub & Visuels** : refonte complète du `README.md` avec captures Retina actualisées, présentation des thèmes et comparatifs visuels ; historique déplacé dans ce fichier.

## v2.20.0

- **Refonte visuelle & animations GPU (*v2.20.0*)** : page d'accueil allégée et plus lisible, animations matérielles fluides (`translate3d` / courbes souples) sans doublons ni éléments superflus.
- **Curseur de puissance France Student (`22 px` capsule)** : dégradé blanc → bleu France Student (`Léger`, `Standard`, `Élevé`, `Ultra`) avec bulle flottante en direct, mode **Auto** grisé qui choisit librement le bon palier, et tiroir **Personnalisé** intégré pour sélectionner n'importe quelle autre IA texte ou **IA Image** (ex. `gpt-image-2.6-sunburst`).
- **Routage spécialisé par IA** : chaque famille garde son domaine fort (**Claude Opus 5.5** sur Code/UI, **Claude Fable 5.2** sur Rédaction, **GPT-6.2 Astra** sur Maths/Backend/API, **Mistral 0 %** en voie séparée), avec compatibilité prête pour les prochains modèles et correction du téléchargement d'images par UUID.
- **Nouvel onglet dédié `MCP`** : liste les serveurs MCP disponibles et vérifiés, avec badge **`BÊTA`** sur les intégrations récentes/externes (Hub MCP, passerelles Google/externe, **Apparence & Couleur d'accent** dans Réglages).

---

## v2.12.0

- **Stratégie de quotas — Bêta** : choisissez **Priorité FS**, **Mix** ou **FS seul** pour ajuster la répartition des tâches entre France Student et Antigravity.
- **Aperçu des gains au maintien — Bêta** : maintenez une stratégie pour afficher les estimations d'économie de quota Antigravity et de consommation France Student. Ces chiffres sont indicatifs, pas des mesures garanties.
- **Externe · Bêta** : le Hub MCP, le pont vers Google Agent / Antigravity et les connecteurs externes nécessitent une validation dans leur environnement d'utilisation.
- **Bêta** : Computer Use et Vision Live, Chrome Bridge / extension Chrome, Blender 3D, Arena et Deep Research sont à utiliser avec prudence : leurs scénarios ne sont pas tous entièrement testés.

### Historique v2.10.0

1. **Impact réel du Raisonnement (`Auto` / `Standard` / `Approfondi` / `Maximum`) sur 12 catégories** ([voir la matrice complète](docs/ROUTING_MATRIX.md)) :
   - **Maximum (`max`)** : démarre toujours au **#1 meilleur modèle** de la catégorie (`claude-opus-5-5` en Code/Archi/UI/Texte/3D, `gpt-6.2-astra` en Backend/Recherche Web/Intégration/Vision/Maths) et descend dans l’ordre jusqu’à **15 modèles** disponibles.
   - **Approfondi (`deep`)** : démarre au **meilleur modèle équilibré économe** (`claude-sonnet-5-5`, `gpt-6.2-sol` ou `gpt-6.1-terra`) puis descend vers les modèles légers.
   - **Standard (`standard`)** : démarre sur le **meilleur modèle léger** (`claude-haiku-5-5` / `gpt-6-luna`) ou **Mistral 0 %** sur les catégories simples éligibles.
   - **Auto (`auto`)** : détecte la catégorie et la complexité de la demande pour choisir le palier adéquat avec exactement la même logique ordonnée.
2. **Analyse de disponibilité (`Test IA`) dans l’ordre du mode de raisonnement** :
   - Teste du **meilleur vers le moins bon** en `Maximum`/`Auto`, du **meilleur Approfondi vers le moins bon** en `Approfondi`, et du **meilleur Standard vers le moins bon** en `Standard`, avec **Mistral 0 % séparé**.
3. **Voie Mistral Hors-Quota (0 %) strictement séparée** :
   - Jamais mélangée dans les classements payants ; dédiée aux tâches simples en `Standard` et au secours sans quota (`0 %` / `CHAT_BUDGET_EXHAUSTED`).
4. **Découverte live des modèles de génération d’images IA (`API Swagger`)** :
   - Récupère automatiquement `gpt-image-2.6-sunburst`, `gpt-image-2.6-flare`, `gpt-image-2.5-sunburst`, `gpt-image-2.5-flare` et `gpt-image-2` depuis `https://api.francestudent.ai/v3/api-docs` + `/user/instructions`, les route selon l’effort (`2.6-sunburst` en Max, `2.6-flare` en Approfondi, `2.5-flare` en Standard) et permet leur sélection directe depuis l’onglet **Modèles** ou **Réglages → Compte France Student**.
5. **Refonte visuelle haute précision (« Obsidian Precision »)** :
   - Fini les dégradés néon « IA » et halos flous : palette graphite sombre inspirée de Linear/Raycast/Zed, jauge graduée avec zone de réserve hachurée, **aperçu en direct du routage actif** sous le sélecteur de raisonnement, déclencheur **Images IA**, tarifs API réels (`$4/$20`, `0 %`) + spécialités sur les cartes modèles, et **tableau récapitulatif interactif des 12 catégories** (avec cascades dépliables) dans **Modèles → Matrice de routage**.

## Nouveautés v2.9.0 → v2.9.3

0. **Bouton « Test IA » en 1 seule conversation (v2.9.3)** :
   - Envoie `"yo"` aux IA autorisées (Ministral 0 % en premier) dans **une seule conversation partagée** (via changement d’`agentId` sur `/chats/{id}`), affiche en direct le statut (`Dispo · latence` / `Indispo`) sur chaque carte modèle et **supprime automatiquement la conversation de test** à la fin (`0` conv résiduelle).
1. **Anti-spam conversations France Student (v2.9.2)** :
   - Suppression automatique (`DELETE /chats/{id}`) des conversations orphelines créées par un essai raté/refusé lors d’un fallback, sans jamais toucher aux sessions persistantes existantes.
   - Cascade de repli plafonnée à **3 modèles max**, réutilisation d’**une seule conversation** en Plan B (`parts`), et règle `AGENTS.md` imposant **1 seul appel `fs_delegate` par demande**.
2. **Panneau épuré, Raisonnement `Auto` & Jauge liée au modèle choisi (v2.9.1)** :
   - Suppression de la zone de saisie redondante et des boutons `Live` superflus ; ajout du bouton **Auto** sur le sélecteur de raisonnement (`Auto | Standard | Approfondi | Maximum`).
   - La barre d’estimation du quota FS après exécution (`0,2 % / tour`, `0 %` sur Ministral) est liée au modèle choisi et attend le choix du modèle en mode `Auto`.
3. **Hub MCP compatible France Student Cloud (`/mcp/servers`) (v2.9.1)** :
   - Enregistrement de `fs_mcp_hub` dans `mcp_server.mjs`, `MCP_TOOL_CATALOG` et le panneau **Réglages → Essentiel** (ajout, suppression et synchronisation **Hub → France Student Cloud** pour que les modèles FS utilisent nativement vos serveurs MCP HTTP/SSE).
4. **Auth.js v5 & Économies quota Antigravity (v2.9.0)** :
   - Support complet `__Secure-authjs.session-token` (chunked `.0/.1`), en-tête `francestudent-client-version`, règle `AGENTS.md` réduite de **75 %**, cache lecture ciblé **120 s**, `fitToolOutputs` `8 Ko / 24 Ko` et suppression des faux refus GPT-6.2 Sol/Luna.

## Nouveautés v2.8.0

1. **Mises à jour GitHub automatiques fiabilisées (`updater.mjs`)** :
   - Détection via `raw.githubusercontent.com` (zéro rate-limit GitHub API + cache-buster) et **installation automatique en arrière-plan** (`autoUpdate: true`, vérification au démarrage et toutes les 30 min) avec rechargement automatique de l’interface — sans jamais écraser tes clés, `mcp_config.json` ou réglages.
2. **Mistral hors-quota (0 % budget) séparé &amp; Économie de quota radicale** :
   - Les tâches simples, questions, résumés, traductions, recherches web peu coûteuses et inspections de code sont routées automatiquement vers **Mistral hors-quota (0 % de quota consommé)**, affiché dans sa **propre section dédiée** dans l’onglet **Modèles** + compteur `req 0%` dans l’accueil.
   - Compaction précoce à **45 %**, `maxToolTurns` plafonné à **10**, sorties d’outils allégées (`read_file` 160 lignes / 8 Ko, `search_files` 6,5 Ko) et instructions concises pour diviser drastiquement le quota consommé par session.
3. **Connexion navigateur renforcée (`browser_auth.mjs`)** :
   - Fallback automatique sur profil temporaire isolé si le profil persistant est verrouillé, support Chrome/Edge/Brave/Vivaldi/Opera, et détection cookie 2× plus rapide (`500 ms`).

## Nouveautés v2.7.0

1. **Compatibilité universelle CLI &amp; IDE (`plugin/cli.mjs` + `fs_bridge.mjs`)** :
   - Configuration automatique en 1 commande (`node plugin/cli.mjs install --targets auto` ou bouton **Sync CLI/IDE** dans les Réglages) pour **Antigravity**, **Claude Code** (`~/.claude.json`), **Claude Desktop**, **OpenAI Codex CLI** (`~/.codex/config.toml`), **Cursor**, **Windsurf**, **Gemini CLI** et **VS Code**.
   - **Bridge HTTP compatible OpenAI `/v1/responses` + `/v1/chat/completions` &amp; Gemini API** (`node plugin/cli.mjs bridge` sur `http://127.0.0.1:52000`) pour utiliser France Student directement dans **Codex CLI**, **OpenCode** ou le terminal (`node plugin/cli.mjs ask "..."`).
2. **Réduction massive de la consommation de quota (`quotaSaver`)** :
   - **Effort de raisonnement `standard` par défaut** (escaladé en `deep` uniquement sur vrai code/backend et `max` sur algo/archi complexe), **Canvas en mode `auto`** (au lieu de `on` permanent) et **compaction automatique des chats à `55 %`** (au lieu de `80 %`).
   - **Compression locale des prompts** (`compactPromptText`) et **plafonnement des sorties d’outils** (`read_file` à 220 lignes / 11 Ko, `search_files` à 9 Ko) pour diviser par ~2 les tokens d’entrée par tour.
   - **Bascule Light automatique sous `40 %` de budget** sur les tâches courtes non-critiques.
3. **Rééquilibrage des modèles (fini le « tout-Sonnet »)** :
   - **Backend / API / SQL / tests / bugs / code standard** → `gpt-6.2-sol` / `gpt-6.1-sol`.
   - **Petites retouches UI/CSS, doc/README courte, recherche, Q/R** → modèles **Light** (`gpt-6-luna` / `claude-haiku-5-5`).
   - **HTML/CSS courant** → `gpt-6.1-terra` / `gpt-6.2-sol` ; **Sonnet** est désormais réservé aux vrais chantiers Design/UI avancés ou Canvas complexes.

## Nouveautés v2.6.1

1. **Computer Use autonome &amp; économe piloté par France Student (`liveComputerMode`)** :
   - Antigravity envoie **1 seule requête** `fs_delegate(..., liveComputerMode: true)` : France Student (`gpt-6.1-terra`) pilote la boucle en **une seule discussion sur `ia.francestudent.org`**.
   - **Captures JPEG légères (`maxWidth: 1280`, ~60–80 Ko)** au lieu de PNG 3 Mo + **viseur rouge `(x, y)`** dessiné sur la capture suivante à l'endroit exact du clic précédent pour vérifier/ajuster automatiquement.
   - **Windows 11 UWP/Store &amp; OCR natif** : fallback `AutomationElement.RootElement` pour les apps Store (Calculatrice, Deezer, etc.), capture ciblée par fenêtre (`windowTitle`), `wait_for`, saisie clavier Win32 `SendInput` et `ocr_screen` (`Windows.Media.Ocr.OcrEngine`, 0 dépendance).
   - **Garde de sécurité** : arrêt automatique avec demande de confirmation sur toute action sensible (paiement, suppression, mot de passe).
2. **Historique récent 100 % France Student** :
   - N'affiche que les vraies exécutions France Student (plus aucun bruit d'appels outils locaux), avec lien direct **Ouvrir sur FS ↗** (`https://ia.francestudent.org/chat/<chatId>`) et export **Markdown (`.md`)** en 1 clic.
3. **Auto-Updater GitHub (1 clic) &amp; Santé PC** :
   - Vérification automatique sur `pierregdc/fs-atg` (`main`) **au démarrage et toutes les heures**.
   - Un bandeau **Mettre à jour** apparaît dès qu'une mise à jour est disponible : télécharge l'archive GitHub et met à jour le plugin **sans jamais écraser** `mcp_config.json`, `node_modules/` ni les fichiers `.fsatg_*` (clé/session, politiques de modèles, mémoire, historique).
   - **Santé PC** (Node, Images natives, FFmpeg, HyperFrames, Edge/Chrome SVG) et liste des **Discussions actives par modèle** avec réinitialisation individuelle.
4. **Installateurs universels multi-PC (1 clic)** :
   - [`plugin/install.ps1`](plugin/install.ps1) (Windows) et [`plugin/install.sh`](plugin/install.sh) (macOS/Linux) détectent automatiquement le dossier utilisateur et génèrent `mcp_config.json` sans aucun chemin en dur.
5. **Outils locaux boostés** :
   - `fs_fetch` (`extractLinks`), `fs_git` (`stash_list`), `fs_media` (`canvas_to_hyperframes` pour convertir un artifact `fs_canvas` en projet vidéo MP4 HyperFrames, images natives Windows, SVG→PNG, FFmpeg).

