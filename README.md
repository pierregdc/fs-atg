<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.svg">
    <img src="docs/images/logo-light.svg" alt="France Student" width="380">
  </picture>
</p>

<h1 align="center">France Student pour Antigravity &amp; Multi-CLI (<code>fs-atg</code> v2.20.0)</h1>

<p align="center">
  <strong>Orchestrateur France Student &amp; serveur MCP <code>stdio</code> + Bridge HTTP OpenAI/Gemini pour Antigravity, Claude Code, Claude Desktop, OpenAI Codex CLI, Cursor, Windsurf, Gemini CLI &amp; VS Code</strong><br>
  Refonte visuelle épurée aux couleurs France Student, curseur de puissance GPU (<code>Léger</code> / <code>Standard</code> / <code>Élevé</code> / <code>Ultra</code> + mode <code>Auto</code> libre + tiroir <code>Personnalisé</code> &amp; IA Images), onglet <code>MCP</code> dédié, routage spécialisé par IA et badges <code>BÊTA</code> sur les fonctions récentes.
</p>

<p align="center">
  <a href="plugin/plugin.json"><img src="https://img.shields.io/badge/version-2.20.0-2563eb?style=flat-square" alt="Version 2.20.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-334155?style=flat-square" alt="Licence MIT"></a>
  <a href="https://github.com/pierregdc/fs-atg/actions"><img src="https://img.shields.io/github/actions/workflow/status/pierregdc/fs-atg/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
  <a href="#outils-mcp-exposés"><img src="https://img.shields.io/badge/MCP-21%20outils%20natifs-475569?style=flat-square" alt="21 outils MCP natifs"></a>
  <a href="docs/ROUTING_MATRIX.md"><img src="https://img.shields.io/badge/Routage-12%20catégories-14b8a6?style=flat-square" alt="Matrice de routage 12 catégories"></a>
</p>

---

## Aperçu de l'interface (v2.20.0)

Le panneau latéral adopte un rendu sombre épuré aux couleurs **France Student**, avec transitions GPU 60 fps et une navigation claire en **4 onglets** (**Accueil**, **Modèles**, **MCP**, **Réglages**) :

| Accueil (Curseur de puissance, Auto &amp; Équipe IA) | Modèles (Grille filtrable &amp; Oui / À demander / Non) | MCP (Connecteurs &amp; Hub BÊTA) | Réglages (Apparence BÊTA &amp; Santé) |
| :---: | :---: | :---: | :---: |
| ![Accueil](plugin/assets/screenshots/fs-atg-home.png) | ![Modèles](plugin/assets/screenshots/fs-atg-models.png) | ![MCP](plugin/assets/screenshots/fs-atg-mcp.png) | ![Réglages](plugin/assets/screenshots/fs-atg-settings.png) |

---

## Nouveautés / Mises à jour — Changelog v2.20.0

- **Refonte visuelle & animations GPU (*v2.20.0*)** : page d'accueil allégée et plus lisible, animations matérielles fluides (`translate3d` / courbes souples) sans doublons ni éléments superflus.
- **Curseur de puissance France Student (`22 px` capsule)** : dégradé blanc → bleu France Student (`Léger`, `Standard`, `Élevé`, `Ultra`) avec bulle flottante en direct, mode **Auto** grisé qui choisit librement le bon palier, et tiroir **Personnalisé** intégré pour sélectionner n'importe quelle autre IA texte ou **IA Image** (ex. `gpt-image-2.6-sunburst`).
- **Routage spécialisé par IA** : chaque famille garde son domaine fort (**Claude Opus 5.5** sur Code/UI, **Claude Fable 5.2** sur Rédaction, **GPT-6.2 Astra** sur Maths/Backend/API, **Mistral 0 %** en voie séparée), avec compatibilité prête pour les prochains modèles et correction du téléchargement d'images par UUID.
- **Nouvel onglet dédié `MCP`** : liste les serveurs MCP disponibles et vérifiés, avec badge **`BÊTA`** sur les intégrations récentes/externes (Hub MCP, passerelles Google/externe, **Apparence & Couleur d'accent** dans Réglages).

---

## Nouveautés / Mises à jour — Changelog v2.12.0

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

---

## Routage par spécialité, Économie Opus &amp; Hors-quota Mistral

- **Routage par spécialité (même en mode `Fort` / `MAX`)** :
  - Recherche / Q/R / résumé / doc courte → léger (`gpt-6-luna` / `claude-haiku-5-5`, effort `standard`) — jamais Opus.
  - Backend, scripts, SQL, tests, debug → `gpt-6.2-sol`.
  - UI, CSS, React/Svelte, Canvas → `claude-sonnet-5-5`.
  - Vision Live / Computer Use → `gpt-6.1-terra`.
  - Algorithmes complexes / maths → `gpt-6.2-astra`.
  - Architecture multi-fichiers lourde / sécurité critique → `claude-opus-5-5` (protégé sous 30 % de budget par `opusEconomyGuard`, sauf `/opus`).
- **Hors-quota Mistral strict à 0 %** : les modèles Mistral (`ministral*`, `mistral*`, `codestral*`, `devstral*`) passent outre les quotas et la réserve. À 0 %, aucune tentative vers un modèle à quota n'est faite.
- **Continuité par modèle** : un modèle donné réutilise sa propre discussion sur `ia.francestudent.org` par projet (`workspace:<path>::<model>`), sans jamais mélanger les historiques entre modèles différents.

---

## Outils MCP exposés

| Outil | Rôle |
| :--- | :--- |
| **`fs_delegate`** | Délégation vers France Student (outils locaux `/undo`, Plan B, Vision Live &amp; Computer Use autonome) |
| **`fs_job_status`** | Suivi temps réel d'un job (`waiting`, `running`, `needs_approval`, `done`, `error`) |
| **`fs_computer`** *(Bêta)* | Capture JPEG/PNG multi-écrans + viseur rouge, UIA (`ui_tree`, `ui_click` + UWP), `wait_for`, `ocr_screen`, souris, clavier `SendInput`, presse-papiers |
| **`fs_canvas`** *(Bêta)* | Création et prévisualisation live d'artifacts HTML, SVG et Mermaid |
| **`fs_thinking`** | Raisonnement séquentiel pas-à-pas avec hypothèses et branches |
| **`fs_fetch`** | Lecture web SSRF-safe (HTML → Markdown + `extractLinks`) |
| **`fs_doc_read`** | Lecture `.docx`, `.pptx`, `.xlsx` (natif), CSV, HTML, Markdown et PDF |
| **`fs_git`** | Inspection Git lecture seule (`status`, `diff`, `log`, `branch`, `show`, `stash_list`) |
| **`fs_media`** *(Bêta)* | Images natives Windows, export SVG→PNG, FFmpeg, passerelle `canvas_to_hyperframes` et rendu MP4 HyperFrames |
| **`fs_blender`** *(Bêta)* | **Blender 3D** (Live TCP `9876` + Headless CLI) : `install_addon`, `scene_info`, `create_object`, `set_material`, `execute_python` (`bpy`), `viewport_screenshot`, `render` PNG et `export` GLB/FBX/OBJ/STL |
| **`fs_mcp_hub`** *(Externe · Bêta)* | Hub MCP externe (connecteurs stdio/HTTP/SSE, pont vers Google Agent / Antigravity &amp; synchro France Student Cloud `/mcp/servers`) |
| **`fs_chrome`** *(Externe · Bêta)* | Extension Chrome optionnelle : onglets ouverts, DevTools console/réseau, extraction Markdown et diagnostic 1-clic |
| **`fs_undo`** | Annulation atomique des écritures disque |
| **`fs_memory`** | Mémoire projet persistante (`FRST.md` + notes + pré-prompt) |
| **`fs_session`** | Statut, compaction et réinitialisation des sessions |
| **`fs_quota` / `fs_diagnostics` / `fs_status` / `fs_catalog` / `fs_logs` / `fs_cancel`** | Budget, diagnostic API/trousseau, catalogue modèles, journaux et annulation |

---

## Installation (multi-PC, 1 clic)

### Option 1 — Installateur universel (recommandé)

```powershell
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
powershell -ExecutionPolicy Bypass -File .\plugin\install.ps1
```

Sur macOS / Linux :
```bash
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
bash ./plugin/install.sh
```

### Option 2 — Script Node

```bash
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
node install.mjs
```

1. Redémarre **Antigravity** puis ouvre le panneau latéral **France Student [ATG]**.
2. Clique sur **Se connecter avec France Student** (session longue durée stockée dans le Trousseau système).
3. Choisis l'agent principal **`france-student`** dans Antigravity App (ou `/agents` dans Antigravity CLI).
4. Les mises à jour suivantes se font en 1 clic via le bouton **Mettre à jour** dans le panneau.
