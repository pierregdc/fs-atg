# France Student [ATG] (`fs-atg` v3.0.0)

Orchestrateur **France Student** complet pour **Antigravity** (Serveur MCP + Sidecar HTML/Node.js avec **8 thèmes** dont **Full Black**, **Mode Liquid Glass** translucide, **curseur de puissance GPU**, **onglet MCP dédié**, **Auto-Updater GitHub** et **Computer Use autonome**).

Il délègue l’exploration, la planification, l’édition atomique de code (`/undo`), le raisonnement approfondi, la création d’artifacts Canvas, la génération d’images IA, le pilotage bureau Windows (*Computer Use* + boucle Vision Live) et les recherches web directement aux modèles France Student afin d’économiser le quota Antigravity.

<div align="center">
  <img src="assets/screenshots/fs-atg-home.png" alt="Onglet Accueil" width="210" />
  <img src="assets/screenshots/fs-atg-models.png" alt="Onglet Modèles" width="210" />
  <img src="assets/screenshots/fs-atg-mcp.png" alt="Onglet MCP" width="210" />
  <img src="assets/screenshots/fs-atg-settings.png" alt="Onglet Réglages" width="210" />
</div>

---

## Nouveautés / Mises à jour — Changelog v3.0.0

- **Vraies actions IA vérifiées (zéro fausse étape)** : suppression définitive du plan synthétique factice ; chaque tâche affiche uniquement les actions réellement exécutées par l’IA (routage, fichiers lus + lignes/cache, recherches + correspondances, diffs `+N −M`, commandes + code de sortie/durée ms, recherche Web + sources, Canvas, replis automatiques et bilan final).
- **Double gain Délégation (FS + Antigravity) & fiabilité cascade** : digestion compacte automatique des jobs ayant déjà écrit sur disque (économie massive de tokens Antigravity), cache LRU 5 min / 160 entrées sur les lectures, et correction du faux cooldown `IA non dispo` lors d’une saturation OpenAI (`no responses upstream has available capacity` bascule désormais en 1 saut sur Claude sans bloquer).
- **Boost Multi-Agent (`fs_team` v3 + lanceur 1-clic)** : jusqu’à **6 spécialistes** en parallèle, auto-spécialisation de modèles complémentaires par rôle (`assignTeamModels`), attente groupée `waitSeconds` + synthèse consolidée en 1 seul appel (`action: "synthesize"` / `buildTeamSynthesis`), et 3 équipes prêtes à l’emploi dans le panneau (*Audit Complet 3 IA*, *Code + UI + Test 3 IA*, *Recherche + Critique 0 %*).
- **Refonte UI claire & sans badges Bêta** : guides de repère sur chaque onglet pour ne jamais se perdre, animations GPU 60 fps maîtrisées (avec chiffres tabulaires), retrait des badges `Bêta` après validation poussée (tests unitaires + 3 modèles différents sur 3 tâches réelles), intégration App Desktop enrichie (détection version, cache process 12s, ouverture directe) et timer inactif à 0 réveil CPU.

---

## Historique — Changelog v2.22.0

- **Mode Auto « Flotte Complète » (tous les modèles, plus seulement Astra/Sonnet)** : affichage et orchestration en direct de toute la flotte active (`Ministral 0 %`, `Haiku 5.5`, `Luna 6`, `Terra 6.1`, `Sol 6.2`, `Sonnet 5.5`, `Fable 5.2`, `Opus 5.5`, `Astra 6.3` et futurs modèles), avec évitement automatique des fournisseurs en incident (`/public/alerts`) et explication en français clair à chaque décision.
- **Boîte rapide + Prompt Booster 0 % + Duel 2 IA sur Accueil** : tape ta demande avec prévisualisation X-Ray en direct (modèle + coût estimé avant d’envoyer), améliore ton brouillon gratuitement via Mistral (`0 %` quota) avec **Booster (0 %)**, ou lance un **Duel 2 IA** parallèle entre deux fournisseurs complémentaires.
- **Actions 1-clic sur chaque compte rendu & Palette `Ctrl+K`** : escalade **`⬆ Plus fort`** vers le palier supérieur, **`✓ Relecture 0 %`** gratuite, **`📋 Copier les sources`**, barre visuelle de répartition de la flotte et recherche globale instantanée.

---

## Historique — Changelog v2.21.0

- **Fonds d’écran persistants & Coffre-fort externe (`~/.gemini/fs-atg-userdata`)** : 6 fonds intégrés + import d’images personnalisées (PNG/JPG/WebP/GIF/AVIF) avec réglage d’assombrissement et de flou, sauvegardés hors du dossier plugin pour survivre aux mises à jour d’Antigravity, aux réinstallations et aux changements de port.
- **Routeur Auto 2 axes (complexité × spécialité) & auto-compression serveur** : sélection adaptative de `Ministral 0 %` / `Luna` / `Haiku` (trivial/léger) à `Sonnet 5.5` / `Sol 6.2` / `Terra 6.1` (moyen) jusqu’à `Opus 5.5` / `Astra 6.3` / `Fable 5.2` (critique/détaillé), garde-fou sur les textes collés, et pilotage automatique de `promptCompression`.
- **Studio X-Ray, Presets Recherche Web Anti-Slop, Analytics 30j & Vrai Stop Serveur** : simulateur X-Ray local 0 % quota, filtres officiels `/user/web-search-domains` (*Docs Dev*, *Sciences*, *Anti-Slop*), sparkline 7j/30j `/user/tokenusage`, badge Power-Ups, alertes live, recherche Cloud `/chats/search`, liaison Projet FS, Relecture 0 % Mistral et annulation serveur instantanée (`/chats/{id}/stream/cancel`).

---

## Historique — Changelog v2.20.1

- **8 thèmes & vrai Mode Glass** : **Bleu FS**, **Ardoise**, **Minuit**, **Full Black** (OLED), **Gris**, **Rouge**, **Vert** et **Jaune**, avec harmonisation complète des boutons, pilules, focus et anneaux d'accent ; le **Mode Glass** garde le fond du thème actif et floute/réfracte les cartes et le dock flottant.
- **Refonte UI complète & fluide** : interface sombre épurée en **4 onglets** (**Accueil**, **Modèles**, **MCP**, **Réglages**), suppression des doublons et transitions GPU 60 fps.
- **Curseur de puissance Blanc → Bleu (`22 px`)** : sélection **Léger / Standard / Élevé / Ultra**, mode **Auto** grisé qui choisit seul le palier adapté, bulle flottante pendant le glissement et tiroir **Personnalisé** pour choisir une autre IA texte ou un modèle **Image IA**.
- **Routage spécialisé & futurs modèles** : attribution par point fort (**Claude Opus 5.5** Code/UI, **Claude Fable 5.2** Rédaction, **GPT-6.2 Astra** Maths/Backend/API, **Mistral 0 %** à part) + correctif UUID pour la génération/téléchargement d’images.
- **Onglet `MCP` & étiquettes `BÊTA`** : onglet dédié aux connecteurs MCP vérifiés, avec badge **`BÊTA`** sur les fonctions récentes/externes (**Apparence & Couleur d’accent** dans Réglages et passerelles Hub MCP).

---

## Nouveautés / Mises à jour — Changelog v2.12.0

- **Stratégie de quotas — Bêta** : **Priorité FS**, **Mix** ou **FS seul** ajustent la répartition des tâches entre France Student et Antigravity.
- **Aperçu des gains au maintien — Bêta** : maintenez une stratégie pour consulter les estimations de quota Antigravity préservé et de consommation France Student. Ces valeurs sont indicatives.
- **Externe · Bêta** : Hub MCP, pont vers Google Agent / Antigravity et connecteurs externes restent à valider dans leur environnement d'utilisation.
- **Bêta** : Computer Use / Vision Live, Chrome Bridge / extension Chrome, Blender 3D, Arena et Deep Research ne sont pas entièrement testés.

### Historique v2.10.0

- **Routage 12 catégories piloté par l’effort de raisonnement (`Auto` / `Standard` / `Approfondi` / `Maximum`)** : `Maximum` démarre toujours au **#1 meilleur modèle** de la catégorie et cascade du meilleur au moins bon (jusqu’à 15 modèles) ; `Approfondi` démarre au meilleur modèle équilibré économe ; `Standard` démarre sur les modèles légers / Mistral 0 % ; `Auto` choisit l’effort selon la demande et applique le même classement.
- **Test IA aligné sur l’effort actif** : l’analyse de disponibilité suit exactement l’ordre du mode sélectionné (`Fort → Léger` en Max/Auto, `Équilibré → Léger` en Approfondi, `Léger → Éco` en Standard) avec **Mistral 0 % strictement séparé**.
- **Modèles officiels de génération d’images IA (Swagger live)** : découverte automatique via `GET /v3/api-docs` (`gpt-image-2.6-sunburst`, `gpt-image-2.6-flare`, `gpt-image-2.5-sunburst`, `gpt-image-2.5-flare`, `gpt-image-2`), routage par effort et synchronisation `/user/instructions`.
- **Refonte visuelle sans dégradés « IA »** : palette sombre haute précision, aperçu live du routage sous le sélecteur de raisonnement, déclencheur **Images IA**, tarifs/spécialités sur les cartes modèles et **Matrice de routage interactive (12 catégories)** intégrée à l’onglet **Modèles**.

## Nouveautés majeures (v2.6.0)

- **Dock bas & Effet Liquid Glass par défaut (+ option mat épuré)** : verre dépoli (`backdrop-filter: blur`) et pilule élastique actifs par défaut, avec un interrupteur **Effet Liquid Glass** dans **Réglages** pour basculer vers un rendu IDE mat épuré à tout moment.
- **Interface épurée** : l’interrupteur **Interface épurée** des **Réglages** masque les éléments secondaires pour ne garder que l’essentiel.
- **Routage intelligent par spécialité (même en mode `MAX` / `Fort`) & Économie Opus** : `fs_core.mjs` classe `gpt-6.2-sol` / `gpt-6.1-sol` / `gpt-6-sol` / `gpt-6.1-terra` en `medium` (équilibré) et répartit chaque demande selon ses points forts :
  - **Recherche simple, Q/R, résumé, typo, doc courte** → léger (`gpt-6-luna` / `claude-haiku-5-5`, effort `standard`) — jamais Opus ;
  - **Backend, SQL, scripts, tests, debug standard** → `gpt-6.2-sol` ;
  - **UI / Frontend / CSS / Canvas / refonte doc** → `claude-sonnet-5-5` ;
  - **Vision Live / Computer Use** → `gpt-6.1-terra` ;
  - **Algorithmes complexes, concurrence, maths** → `gpt-6.2-astra` ;
  - **Architecture multi-fichiers lourde / sécurité critique** → `claude-opus-5-5` (réservé aux gros chantiers, évité sous `30 %` de budget via `opusEconomyGuard`, sauf `/opus` ou `/heavy`). Le repli en cas d'erreur (`pickFallbackModel`) reste borné au palier (un échec en `light` ne saute jamais vers Opus). `fs_bridge.mjs` applique la même logique sur le dernier tour `User:` (+ détection d'images), et `agents/france-student.md` impose la règle à l'agent natif.
- **Agent principal natif Antigravity (`agents/france-student.md`)** : sélectionnable directement comme agent principal dans Antigravity App et `/agents` dans Antigravity CLI (`model: flash` côté enveloppe Antigravity, délégation complète vers France Student). Workflow complet : `fs_delegate` immédiat avec `workspaceRoot` + `contextMode="minimal"`, suivi via `fs_job_status`, pas de relecture des fichiers listés dans `filesWritten`, commandes `/fs`, `/plan`, `/patch`, `/undo`, `/remember`, `/quota`, `/canvas`, `/web`, accord explicite avant tout `needs_approval`, et bascule native transparente pendant un cooldown `IA non dispo`.
- **Bridge local Gemini API & OpenAI (`fs_bridge.mjs`)** : expose France Student sur `http://127.0.0.1:52000` avec appels d’outils natifs (`functionDeclarations` ↔ `functionCall` / `tool_calls`) et respect strict du hors-quota à `0 %`, compatible avec le **`/model` picker natif d’Antigravity CLI** (`customModelsConfig`, via `node fs_bridge.mjs --print-cli-config`) et le **SDK Python Antigravity** (`LocalOpenAIAgentConfig`).
  > **Limite officielle** : le Model Picker graphique d’Antigravity App n’accepte pas de modèles personnalisés. Les modèles virtuels du bridge (`fs-auto`, `fs-quality`, `fs-max`, `fs-eco`, `fs-hors-quota`) ne sont donc utilisables que dans Antigravity CLI et le SDK Python. Dans l’App, passe par l’agent principal `france-student`.
- **Contrôle strict par modèle (`Oui` / `À demander` / `Non`)** :
  - `Oui` : sélection automatique autorisée ;
  - `À demander` : bloque l’exécution et retourne `status: "needs_approval"` avec approbation en 1 clic dans le panneau ou `approveModel="..."` ;
  - `Non` : interdiction absolue (`assertModelNotDenied`), même en secours ou en alias explicite.
- **Mistral hors quota (`Hors quota`)** : les modèles Mistral (`ministral-14b-latest`, `mistral*`, `codestral*`, `devstral*`, `pixtral*`, `magistral*`) passent outre les quotas locaux et la réserve (`cutoffPercent`). En cas de budget à `0 %`, sous réserve, ou sur `429 CHAT_BUDGET_EXHAUSTED`, bascule automatique vers Mistral (avec repli propre en mode texte/patch si `clientTools` n’est pas supporté par le endpoint).
  - **Protection stricte à 0 %** : aucune recherche ni repli vers un modèle à quota. Si aucun Mistral n’est autorisé, l’erreur est explicite (pas de tentative silencieuse).
  - **Isolation de session** : un modèle sans `clientTools` ne réutilise pas le chat persistant du projet ; en cas d’historique d’outils incompatible, nouvel essai sur un chat neuf.
  - **Filtrage `webSearch`** : si un modèle hors-quota échoue avec la recherche web active, un seul nouvel essai sans recherche web sur ce même modèle.
- **Computer Use UIA & Vision Live (`Live`)** :
  - Multi-écrans (`screen_info`, `screenshot` avec `screenIndex` / `deviceName`), **Windows UI Automation (`ui_tree` lecture seule, `ui_click` par `name`/`automationId`)**, liste/focus des fenêtres, souris, clavier, presse-papiers.
  - Upload réel via `POST /filesv2` et attachement aux tours `/chats/stream` pour une boucle itérative Antigravity ↔ France Student (`liveComputerMode`).
- **Outils locaux & Studio zéro-bloat (`fs_mcp_hub`)** : lecture web HTML→Markdown protégée SSRF (`web_fetch.mjs`), extraction `.docx`/`.pptx`/`.xlsx`/CSV/HTML native Windows + PDF optionnel (`doc_tools.mjs`), inspection Git lecture seule (`git_tools.mjs`), et la suite native **Studio & Création (11 moteurs)** via `fs_mcp_hub` : Sculta, OpenPencil, OfficeCLI, HyperFrames (`media_tools.mjs` : images natives Windows, SVG→PNG, FFmpeg, HTML→MP4), AgentCAD, Clipen, AgentDraw, WASD Engine, OpenKatana, Agent Browser et Jolteon.
- **Raisonnement séquentiel (`fs_thinking`)** & **Canvas Live (`fs_canvas`)** : journal de pensée cross-processus (`.fsatg_thinking.json`) et prévisualisation HTML/SVG/Mermaid (une scène 3D reste possible en HTML via une bibliothèque JS).
- **Authentification robuste** : connexion web via navigateur **Chrome ou Microsoft Edge** en profil persistant (`browser_auth.mjs` via CDP) avec renouvellement automatique de session, migration sécurisée dans le **Gestionnaire d’identification Windows** (`windows_credential_store.ps1`), et clé API manuelle.
- **Historique étendu (50 tâches)**, télémétrie modèles (tok/s, TTFT, taux de succès, badge `Instable`), et suivi des économies de tokens Antigravity.

---

## Tâches différées, équipes et restauration

Depuis Antigravity, `fs_schedule` accepte une consigne, une date ISO avec fuseau et un budget minimal. La tâche est conservée sur disque et peut être annulée tant qu’elle attend. Le serveur MCP doit être actif au moment de la soumission. L’édition est facultative et dépend des permissions du dossier. Une soumission interrompue n’est pas rejouée automatiquement.

`fs_team` lance de deux à quatre analyses en lecture seule. Les membres ont chacun un rôle, un modèle, un état et un résultat, sous la même limite de parallélisme. Le panneau affiche les tâches différées et les équipes sous **Accueil**.

FS-ATG crée un point avant les tâches qui peuvent modifier un dossier confirmé. Les liens, fichiers sensibles reconnus, dépendances et dossiers de build sont exclus. La limite est de 3 000 fichiers et 32 Mo par point. En cas d’échec de la création, le bilan l’indique et les protections d’écriture ordinaires restent disponibles. La restauration passe par un aperçu daté et une confirmation explicite, puis crée un point de secours.

Le bridge HTTP local expose `POST /v1/images/generations` avec `prompt`, `model` (ID officiel ou `auto`), `n` de 1 à 4 et `response_format` (`b64_json` ou `url`). Les URL sont locales et expirent au bout de 15 minutes. Le bridge vérifie la réserve FS à chaque image. La taille et la qualité sont des indications au générateur. Définis `FS_BRIDGE_IMAGE_TOKEN` pour exiger un jeton Bearer sur ces routes image.

## Outils MCP exposés (`mcp_server.mjs`)

| Outil | Rôle |
|---|---|
| `fs_delegate` | Délègue une tâche avec routage intelligent (`Fort`, `Auto`, `Éco`), outils locaux `/undo`, Plan B et Vision Live |
| `fs_job_status` | Suivi temps réel d’un job (`waiting`, `running`, `needs_approval`, `done`, `failed`) |
| `fs_undo` | Annulation atomique de modifications disque |
| `fs_memory` | Lecture/écriture de la mémoire projet persistante (dossier `.fsatg_memory/` + lecture `FRST.md` / `FRSTCLI.md`) |
| `fs_canvas` | Création/prévisualisation d’artifacts HTML, SVG, Mermaid |
| `fs_computer` | Capture multi-écrans, Windows UIA (`ui_tree`, `ui_click`), fenêtres, souris, clavier, presse-papiers |
| `fs_thinking` | Raisonnement structuré étape par étape avec hypothèses et branches |
| `fs_fetch` | Lecture d’URLs publiques HTTP(S) (garde SSRF) et conversion HTML → Markdown |
| `fs_doc_read` | Lecture de docs Office (`.docx`, `.pptx`, `.xlsx` natifs), CSV, HTML, Markdown et PDF |
| `fs_git` | Inspection Git lecture seule (`status`, `diff`, `log`, `branch`, `show`) |
| `fs_mcp_hub` | Hub MCP productivité & suite native Studio (11 moteurs : Sculta, OpenPencil, OfficeCLI, HyperFrames, AgentCAD, Clipen, AgentDraw, WASD Engine, OpenKatana, Agent Browser, Jolteon) |
| `fs_logs` | Consultation des journaux du connecteur |
| `fs_session` | Gestion et réinitialisation des sessions persistantes par projet |
| `fs_quota` | Lecture du budget restant, de l’heure de reset et du cooldown global |
| `fs_diagnostics` | Vérification auth, connectivité API, catalogue et télémétrie modèles |
| `fs_status` | Statut du connecteur sans appel fournisseur : transport MCP, version, mode Auto/Manuel, outils publiés, créneaux de stream, cooldown global et jobs actifs/en file |
| `fs_catalog` | Découverte lecture seule : `GET /models`, `/metrics/chat-streams` et, selon disponibilité côté compte, `/skills`, `/projects`, `/mcp/servers`, `/filesv2` |
| `fs_cancel` | Annulation d’un job en cours |

---

## Installation rapide (multi-PC, 1 clic)

### Option 1 — Installateur universel (recommandé)

Détecte automatiquement ton profil utilisateur (`%USERPROFILE%` / `$HOME`), génère `mcp_config.json` avec les bons chemins et installe les dépendances Node.js sans aucune édition manuelle :

- **Windows (PowerShell)** :
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\plugin\install.ps1
  ```
- **macOS / Linux** :
  ```bash
  bash ./plugin/install.sh
  ```

### Mises à jour automatiques (GitHub)

Le panneau latéral vérifie automatiquement les mises à jour sur `pierregdc/fs-atg` (`main`) **au démarrage d'Antigravity et toutes les heures**. Lorsqu'une mise à jour est disponible, un bouton **Mettre à jour** apparaît en haut du panneau (et dans **Réglages → Mises à jour GitHub & Santé PC**) et met à jour le plugin sans jamais écraser ta clé/session, `mcp_config.json`, tes politiques de modèles ou ton historique.

### Option 2 — Installation manuelle

1. Copie le dossier `fs-atg` dans `%USERPROFILE%\.gemini\config\plugins\fs-atg`. Vérifie que `node` est accessible depuis l'environnement qui lance Antigravity.
2. Installe les dépendances du serveur MCP (`@modelcontextprotocol/sdk` et `zod`) à la racine du plugin :
   ```powershell
   cd "$env:USERPROFILE\.gemini\config\plugins\fs-atg"
   npm ci
   ```
   Le panneau n'a pas de dépendances npm propres. Son module `sidecar_sdk` est fourni par l'hôte Antigravity : ne l'installe pas avec npm et ne lance pas `main.mjs` directement avec Node pour tester le panneau.
3. Exécute `node install_files.mjs .` dans le dossier du plugin. La commande crée `mcp_config.json` si nécessaire et corrige le chemin `<HOME>` d’une ancienne installation. Les configurations existantes sont conservées.

4. Active le plugin dans Antigravity. Ouvre **France Student [ATG]**, puis clique sur **Connexion navigateur** ou renseigne ta clé ou ton jeton.

### Serveur MCP ou panneau : où chercher ?

- **Les outils `fs_*` n'apparaissent pas ou `fs_status` ne répond pas** : consulte les journaux MCP dans Antigravity. Vérifie le chemin dans `mcp_config.json`, l'accès à `node` et l'installation de `@modelcontextprotocol/sdk` et `zod` à la racine du plugin. `fs_status` permet de vérifier le connecteur sans appeler France Student.
- **`fs_status` répond, mais le panneau ne s'ouvre pas ou affiche « Sidecar indisponible »** : consulte les journaux du panneau ou du sidecar dans Antigravity, puis recharge la fenêtre. Vérifie que le dossier `sidecars/fs_atg_panel` a été copié en entier. Une erreur de chargement de `sidecar_sdk` concerne l'hôte du panneau, pas les dépendances npm du serveur MCP.

### Vérifications locales

Depuis la racine du plugin, lance `npm run check` pour vérifier la syntaxe des modules et du script du panneau, puis `npm test` pour lancer les tests de régression. Ces commandes ne nécessitent ni Antigravity ni une connexion France Student. Elles ne remplacent pas un essai du panneau dans Antigravity.
