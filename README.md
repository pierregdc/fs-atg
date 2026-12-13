<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.svg">
    <img src="docs/images/logo-light.svg" alt="France Student [ATG]" width="320">
  </picture>
</p>

<h1 align="center">France Student [ATG]</h1>

<p align="center">
  <strong>Préserve ton quota Antigravity &amp; IDE. Délègue ton code aux meilleurs modèles IA via France Student.</strong><br>
  Serveur MCP (21 outils), panneau latéral <em>Liquid Glass</em>, routage intelligent sur 12 catégories, voie Mistral <b>0 % quota</b> et bridge OpenAI / Gemini pour 8 IDE &amp; CLI.
</p>

<p align="center">
  <a href="plugin/plugin.json"><img src="https://img.shields.io/badge/version-2.20.1-2563eb?style=for-the-badge" alt="Version 2.20.1"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-334155?style=for-the-badge" alt="Licence MIT"></a>
  <a href="https://github.com/pierregdc/fs-atg/actions"><img src="https://img.shields.io/github/actions/workflow/status/pierregdc/fs-atg/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI"></a>
  <a href="#21-outils-mcp"><img src="https://img.shields.io/badge/MCP-21%20outils-14b8a6?style=for-the-badge" alt="21 outils MCP"></a>
  <a href="#8-thèmes--mode-liquid-glass"><img src="https://img.shields.io/badge/Thèmes-8%20%2B%20Liquid%20Glass-6366f1?style=for-the-badge" alt="8 thèmes + Liquid Glass"></a>
</p>

<p align="center">
  <a href="#pourquoi-france-student-atg">Pourquoi FS-ATG</a> ·
  <a href="#linterface-v2201">Interface</a> ·
  <a href="#8-thèmes--mode-liquid-glass">Thèmes &amp; Glass</a> ·
  <a href="#installation-en-10-secondes">Installation</a> ·
  <a href="#résultats-concrets">Comparatifs</a> ·
  <a href="#21-outils-mcp">Outils MCP</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## Pourquoi France Student [ATG] ?

| Ce que tu gagnes | Comment ça marche |
| :--- | :--- |
| **Économie massive de quota IDE** | `fs_delegate` confie exploration, code, UI, debug, tests et images à France Student. Compaction précoce, sorties d'outils plafonnées et stratégies **Priorité FS**, **Mix** ou **FS seul**. |
| **Voie Mistral à 0 % de budget** | Questions rapides, résumés, typo et petites inspections passent sur **Mistral hors-quota** sans consommer ton budget, avec bascule automatique si tu atteins la réserve. |
| **Délégation réelle + `/undo` atomique** | France Student lit, écrit et exécute les tests directement sur ton disque. Chaque modification est réversible en 1 clic via `/undo` ou **Restauration du projet**. |
| **Routage par spécialité & Curseur GPU** | Choisis un palier (`Léger` → `Intensif`) ou laisse **Auto** sélectionner **Claude Opus 5.5**, **Sonnet 5.5**, **Fable 5.2**, **GPT-6.2 Astra / Sol**, **Gemini 4 Hydrogen** ou **Mistral 0 %**. |
| **1 plugin, 8 environnements** | Configure automatiquement **Antigravity**, **Claude Code**, **Claude Desktop**, **Codex CLI**, **Cursor**, **Windsurf**, **Gemini CLI** et **VS Code**, plus un bridge HTTP OpenAI/Gemini local (`127.0.0.1:52000`). |
| **Mises à jour silencieuses en 1 clic** | Vérification GitHub automatique et mise à jour sans jamais écraser tes clés, tes politiques de modèles ou `mcp_config.json`. |

---

## L'interface v2.20.1

Un panneau latéral rapide, pensé pour garder l'essentiel sous la main en **4 onglets** (**Accueil**, **Modèles**, **MCP**, **Réglages**) :

<table>
  <tr>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-home.png" alt="Onglet Accueil — Budget, Curseur de puissance et Comptes rendus"><br>
      <sub><b>Accueil</b><br>Quota live, curseur de puissance, tâches &amp; restauration</sub>
    </td>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-models.png" alt="Onglet Modèles — Catalogue, filtres et politiques Oui / À demander / Non"><br>
      <sub><b>Modèles</b><br>Catalogue live, paliers, favoris &amp; règles par modèle</sub>
    </td>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-mcp.png" alt="Onglet MCP — Connecteurs locaux et Hub MCP"><br>
      <sub><b>MCP</b><br>Outils locaux, extensions &amp; Hub 68+ connecteurs</sub>
    </td>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-settings.png" alt="Onglet Réglages — 8 thèmes, Mode Glass et connexion France Student"><br>
      <sub><b>Réglages</b><br>8 thèmes, Mode Glass, animations &amp; budget</sub>
    </td>
  </tr>
</table>

---

## 8 thèmes & Mode Liquid Glass

Active le **Mode Glass** pour transformer cartes, dock flottant et pilules en verre dépoli translucide avec reflets spéculaires et flou au défilement, tout en gardant le fond de ton thème :

**Bleu FS** · **Ardoise** · **Minuit** · **Full Black** *(OLED)* · **Gris** · **Rouge** · **Vert** · **Jaune**

<table>
  <tr>
    <td align="center" width="33%">
      <img src="plugin/assets/screenshots/fs-atg-home.png" alt="Thème Bleu FS + Liquid Glass" width="240"><br>
      <sub><b>Bleu FS</b> · Liquid Glass</sub>
    </td>
    <td align="center" width="33%">
      <img src="plugin/assets/screenshots/fs-atg-theme-red.png" alt="Thème Rouge + Liquid Glass" width="240"><br>
      <sub><b>Rouge</b> · Liquid Glass</sub>
    </td>
    <td align="center" width="33%">
      <img src="plugin/assets/screenshots/fs-atg-theme-black.png" alt="Thème Full Black + Liquid Glass" width="240"><br>
      <sub><b>Full Black</b> · Liquid Glass</sub>
    </td>
  </tr>
</table>

---

## Installation en 10 secondes

**Windows (PowerShell)**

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

**Toutes plateformes via Node**

```bash
node install.mjs
```

1. Redémarre **Antigravity** puis ouvre le panneau **France Student [ATG]**.
2. Clique sur **Se connecter avec France Student** *(session stockée dans le trousseau système)*.
3. Sélectionne l'agent **`france-student`** dans Antigravity App (ou `/agents` en CLI).
4. *(Optionnel)* Configure tous tes autres CLI/IDE d'un coup : `node plugin/cli.mjs install --targets auto`.

---

## Résultats concrets

Comparatifs obtenus sur des tâches complètes d'interface et de logique générées via `fs_delegate` :

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/chess-fs.png" alt="Jeu d'échecs généré avec France Student"><br>
      <sub><b>Avec France Student [ATG]</b> · Échecs complets, plateau soigné &amp; logique valide</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/chess-antigravity.png" alt="Jeu d'échecs généré sans délégation"><br>
      <sub><b>Sans délégation</b> · Rendu brut basique</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/calc-fs.png" alt="Calculatrice générée avec France Student"><br>
      <sub><b>Avec France Student [ATG]</b> · Calculatrice moderne, finitions &amp; ergonomie</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/calc-antigravity.png" alt="Calculatrice générée sans délégation"><br>
      <sub><b>Sans délégation</b> · Layout minimaliste</sub>
    </td>
  </tr>
</table>

---

## Routage intelligent (12 catégories)

Chaque tâche est analysée localement et routée selon son domaine et le palier choisi ([voir la matrice complète](docs/ROUTING_MATRIX.md)) :

| Palier | Stratégie | Modèles typiques |
| :--- | :--- | :--- |
| **`Auto`** | Choisit le palier optimal selon la complexité réelle | Mistral 0 % → Opus / Astra |
| **`Léger`** | Vitesse maximale &amp; hors-quota pour tâches simples | `ministral-14b-latest`, `codestral-latest`, `gpt-6-luna` |
| **`Standard`** | Rédaction, retouches rapides &amp; vérifications | `claude-haiku-5-5`, `gpt-6-luna` |
| **`Élevé`** | Meilleur ratio qualité/quota pour dev quotidien &amp; UI | `claude-sonnet-5-5`, `gpt-6.2-sol`, `gpt-6.1-terra` |
| **`Intensif` (`max`)** | Modèle #1 de chaque spécialité (Code, Backend, Maths, 3D, Texte) | `claude-opus-5-5`, `claude-fable-5-2`, `gpt-6.2-astra` |

> [!NOTE]
> Tu gardes le contrôle total par modèle : **Oui** (libre), **À demander** (validation requise) ou **Non** (bloqué même en repli).

---

## 21 outils MCP

Les outils essentiels sont actifs dès l'installation ; les modules expérimentaux sont clairement marqués **Bêta**.

<details>
<summary><b>Afficher la liste complète des 21 outils MCP</b></summary>

| Outil | Rôle |
| :--- | :--- |
| `fs_delegate` | Délégation autonome vers France Student (lecture/écriture `/undo`, Plan B, Vision Live) |
| `fs_job_status` | Suivi temps réel (`waiting`, `running`, `needs_approval`, `done`, `error`) |
| `fs_undo` | Annulation atomique des écritures disque |
| `fs_memory` | Mémoire projet persistante (`.fsatg_memory/` + `FRST.md`) |
| `fs_session` | Statut, compaction et réinitialisation des sessions par modèle |
| `fs_schedule` | Tâches différées avec seuil de budget minimal |
| `fs_team` | Lancement d'équipes d'analyse multi-agents en lecture seule |
| `fs_computer` *(Bêta)* | Captures multi-écrans, Windows UIA, OCR natif, souris et clavier |
| `fs_canvas` *(Bêta)* | Prévisualisation live d'artifacts HTML, SVG et Mermaid |
| `fs_thinking` | Raisonnement séquentiel pas-à-pas avec hypothèses et branches |
| `fs_fetch` | Lecture web SSRF-safe (HTML → Markdown + extraction de liens) |
| `fs_doc_read` | Lecture `.docx`, `.pptx`, `.xlsx`, CSV, HTML, Markdown et PDF |
| `fs_git` | Inspection Git lecture seule (`status`, `diff`, `log`, `branch`, `show`, `stash_list`) |
| `fs_media` *(Bêta)* | Images natives Windows, SVG → PNG, FFmpeg et rendu vidéo HyperFrames |
| `fs_blender` *(Bêta)* | Contrôle Blender 3D TCP `9876` / headless (scènes, matériaux, rendu, export GLB/STL) |
| `fs_mcp_hub` *(Externe · Bêta)* | Hub de 68+ connecteurs stdio / HTTP / SSE &amp; synchro France Student Cloud |
| `fs_chrome` *(Externe · Bêta)* | Extension Chrome : onglets, console/réseau DevTools &amp; extraction Markdown |
| `fs_quota` · `fs_diagnostics` · `fs_status` · `fs_catalog` · `fs_logs` · `fs_cancel` | Budget, diagnostic trousseau/API, catalogue live, journaux et annulation |

</details>

> [!IMPORTANT]
> Les fonctions marquées **Bêta** ou **Externe** (`fs_computer`, `fs_chrome`, `fs_blender`, `fs_mcp_hub`, `fs_media`, *Deep Research*) sont en évolution active et nécessitent une validation selon ton environnement.

---

## Documentation & Licence

- [Historique des versions (`CHANGELOG.md`)](CHANGELOG.md)
- [Matrice de routage 12 catégories](docs/ROUTING_MATRIX.md)
- [Économies de tokens](docs/token-savings.md)
- [Couverture API](docs/API_COVERAGE.md)

Distribué sous licence [MIT](LICENSE).
