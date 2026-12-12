<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.svg">
    <img src="docs/images/logo-light.svg" alt="France Student" width="320">
  </picture>
</p>

<h1 align="center">France Student [ATG]</h1>

<p align="center">
  <strong>Délègue tes tâches de code à France Student depuis Antigravity, Claude Code, Codex, Cursor, Windsurf, Gemini CLI ou VS Code.</strong><br>
  Un serveur MCP, un panneau latéral et un bridge HTTP compatible OpenAI / Gemini, dans un seul plugin.
</p>

<p align="center">
  <a href="plugin/plugin.json"><img src="https://img.shields.io/badge/version-2.20.0-2563eb?style=for-the-badge" alt="Version 2.20.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-334155?style=for-the-badge" alt="Licence MIT"></a>
  <a href="https://github.com/pierregdc/fs-atg/actions"><img src="https://img.shields.io/github/actions/workflow/status/pierregdc/fs-atg/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI"></a>
  <a href="#outils-mcp"><img src="https://img.shields.io/badge/MCP-21%20outils-14b8a6?style=for-the-badge" alt="21 outils MCP"></a>
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#fonctionnalités">Fonctionnalités</a> ·
  <a href="#aperçu">Aperçu</a> ·
  <a href="#outils-mcp">Outils MCP</a> ·
  <a href="#routage-des-modèles">Routage</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## Aperçu

Un panneau sombre en **4 onglets** : **Accueil**, **Modèles**, **MCP** et **Réglages**.

<table>
  <tr>
    <td align="center" width="50%"><img src="plugin/assets/screenshots/fs-atg-home.png" alt="Accueil"><br><sub><b>Accueil</b> · curseur de puissance, Auto, équipe IA</sub></td>
    <td align="center" width="50%"><img src="plugin/assets/screenshots/fs-atg-models.png" alt="Modèles"><br><sub><b>Modèles</b> · grille filtrable, Oui / À demander / Non</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="plugin/assets/screenshots/fs-atg-mcp.png" alt="MCP"><br><sub><b>MCP</b> · connecteurs et Hub</sub></td>
    <td align="center"><img src="plugin/assets/screenshots/fs-atg-settings.png" alt="Réglages"><br><sub><b>Réglages</b> · apparence, compte, santé</sub></td>
  </tr>
</table>

## Fonctionnalités

| | |
| :--- | :--- |
| **Délégation en 1 appel** | `fs_delegate` envoie la tâche à France Student, qui lit, écrit et teste sur ton disque. Chaque écriture est annulable avec `/undo`. |
| **Curseur de puissance** | `Léger`, `Standard`, `Élevé`, `Ultra`, ou `Auto` pour laisser le routeur choisir. Tiroir **Personnalisé** pour toute IA texte ou image. |
| **Routage par spécialité** | Chaque famille de modèles garde son domaine : code et UI, backend et maths, rédaction, vision. |
| **Mistral hors-quota** | Les tâches simples passent par une voie séparée qui consomme **0 %** de ton quota. |
| **Économie de quota** | Compaction précoce, sorties d'outils plafonnées, stratégies **Priorité FS**, **Mix** ou **FS seul**. |
| **Multi-CLI** | Une commande configure Antigravity, Claude Code, Claude Desktop, Codex CLI, Cursor, Windsurf, Gemini CLI et VS Code. |
| **Bridge HTTP** | Endpoints compatibles OpenAI `/v1/responses` et `/v1/chat/completions`, ainsi que Gemini, sur `127.0.0.1:52000`. |
| **Mise à jour 1 clic** | Détection via GitHub et installation sans toucher à tes clés, tes réglages ni `mcp_config.json`. |

> [!NOTE]
> Les fonctions marquées **Bêta** (Computer Use, Chrome Bridge, Blender, Hub MCP, Arena, Deep Research) ne sont pas encore testées dans tous les scénarios.

## Installation

**Windows**

```powershell
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
powershell -ExecutionPolicy Bypass -File .\plugin\install.ps1
```

**macOS / Linux**

```bash
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
bash ./plugin/install.sh
```

**Avec Node (toutes plateformes)**

```bash
node install.mjs
```

Ensuite :

1. Redémarre **Antigravity** et ouvre le panneau **France Student [ATG]**.
2. Clique sur **Se connecter avec France Student**. La session est stockée dans le trousseau du système.
3. Choisis l'agent **`france-student`** dans Antigravity (ou `/agents` en CLI).

Pour configurer les autres outils : `node plugin/cli.mjs install --targets auto`.

## Outils MCP

| Outil | Rôle |
| :--- | :--- |
| `fs_delegate` | Délégation vers France Student (outils locaux, `/undo`, Plan B, Computer Use) |
| `fs_job_status` | Suivi d'un job : `waiting`, `running`, `needs_approval`, `done`, `error` |
| `fs_computer` *(Bêta)* | Captures multi-écrans, UI Automation, OCR, souris et clavier |
| `fs_canvas` *(Bêta)* | Aperçu live d'artifacts HTML, SVG et Mermaid |
| `fs_thinking` | Raisonnement séquentiel avec hypothèses et branches |
| `fs_fetch` | Lecture web sécurisée (HTML vers Markdown) |
| `fs_doc_read` | Lecture de `.docx`, `.pptx`, `.xlsx`, CSV, HTML, Markdown et PDF |
| `fs_git` | Git en lecture seule (`status`, `diff`, `log`, `branch`, `show`, `stash_list`) |
| `fs_media` *(Bêta)* | Images, SVG vers PNG, FFmpeg, rendu vidéo HyperFrames |
| `fs_blender` *(Bêta)* | Blender 3D en direct ou headless : scène, matériaux, rendu, export |
| `fs_mcp_hub` *(Externe · Bêta)* | Hub de connecteurs stdio / HTTP / SSE |
| `fs_chrome` *(Externe · Bêta)* | Extension Chrome : onglets, DevTools, extraction Markdown |
| `fs_undo` · `fs_memory` · `fs_session` | Annulation, mémoire projet, sessions |
| `fs_quota` · `fs_diagnostics` · `fs_status` · `fs_catalog` · `fs_logs` · `fs_cancel` | Budget, diagnostic, catalogue, journaux, annulation |

## Routage des modèles

Le niveau de raisonnement décide du modèle de départ, sur **12 catégories** ([matrice complète](docs/ROUTING_MATRIX.md)).

| Raisonnement | Départ | Exemples |
| :--- | :--- | :--- |
| `max` | Meilleur modèle de la catégorie | `claude-opus-5-5`, `gpt-6.2-astra` |
| `deep` | Meilleur modèle équilibré | `claude-sonnet-5-5`, `gpt-6.2-sol`, `gpt-6.1-terra` |
| `standard` | Modèle léger | `claude-haiku-5-5`, `gpt-6-luna`, Mistral 0 % |
| `auto` | Selon la complexité détectée | Même cascade ordonnée |

## Comparatifs

<table>
  <tr>
    <td align="center"><img src="docs/images/chess-fs.png" alt="Échecs, France Student"><br><sub>Échecs · France Student</sub></td>
    <td align="center"><img src="docs/images/chess-antigravity.png" alt="Échecs, Antigravity"><br><sub>Échecs · Antigravity</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/calc-fs.png" alt="Calculatrice, France Student"><br><sub>Calculatrice · France Student</sub></td>
    <td align="center"><img src="docs/images/calc-antigravity.png" alt="Calculatrice, Antigravity"><br><sub>Calculatrice · Antigravity</sub></td>
  </tr>
</table>

## Documentation

- [Changelog](CHANGELOG.md)
- [Matrice de routage](docs/ROUTING_MATRIX.md)
- [Économies de tokens](docs/token-savings.md)
- [Couverture de l'API](docs/API_COVERAGE.md)

## Licence

[MIT](LICENSE)
