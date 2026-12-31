<p align="center">
  <img src="docs/banner.svg" alt="FS-ATG, une extension open source pour Antigravity" width="100%">
</p>

<p align="center">
  <strong>Moins de quota consommé. Plus de modèles à tes côtés.</strong><br>
  Un panneau latéral Liquid Glass, un orchestrateur d’agents et un hub MCP pour déléguer tes tâches techniques à France Student.
</p>

<p align="center">
  <a href="#installer"><strong>⬇ Installer FS-ATG v4.0.0</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="docs/guide.md"><strong>Lire le guide</strong></a>
</p>
<p align="center">
  <a href="../../releases">Versions</a> ·
  <a href="docs/fonctionnalites.md">Fonctionnalités</a> ·
  <a href="docs/guide.md">Guide</a> ·
  <a href="docs/faq.md">FAQ</a> ·
  <a href="docs/ROUTING_MATRIX.md">Routage</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

**FS-ATG** (*France Student [ATG]*) est une extension et un plugin open source indépendants pour **Antigravity**. Il relie ton IDE à ton compte **France Student** avec une empreinte minimale (**7 outils MCP** et **6 commandes**), pour garder tes quotas légers tout en gardant un contrôle complet sur chaque modification.

> [!NOTE]
> **FS-ATG 4.0.0** fonctionne sur **Windows, macOS et Linux** (Node.js 22+). Le projet est indépendant et n’est pas affilié à France Student ni à Google.

## Un espace qui va plus loin

| | Découvre |
|---|---|
| ⚡ **Délégation légère (7 outils)** | Un hook auto-délègue les tâches techniques à France Student sans alourdir le contexte d’Antigravity, avec `/undo` atomique. |
| 🤖 **Orchestre & Agents** | Planifie et suis des équipes multi-agents (DAG avec preuve QA), des missions manuelles et des conversations persistantes. |
| 🎯 **Routage intelligent & Mistral 0 %** | Passe automatiquement du palier hors-quota (`0 %`) aux modèles légers, équilibrés ou intensifs selon la tâche réelle. |
| 🧩 **Hub MCP & Suite Studio (11 moteurs)** | Connecte tes outils productivité (Git, Docs, SQLite, Web) et tes 11 moteurs créatifs/médias sans surcharger Antigravity. |
| 🎨 **8 thèmes & Mode Liquid Glass** | Personnalise ton panneau latéral (**Bleu FS**, **Ardoise**, **Minuit**, **Full Black**, **Gris**, **Rouge**, **Vert**, **Jaune**). |
| 🔒 **Sécurité & Mises à jour vérifiées** | Session stockée localement, auto-update via releases taguées GitHub avec contrôle **SHA-256** et préservation de ta config. |

[Explorer toutes les fonctionnalités →](docs/fonctionnalites.md)

## Aperçu de l’interface

Un panneau latéral rapide et épuré, pensé en **4 onglets** (**Accueil**, **Agents**, **MCP**, **Réglages**) :

<table>
  <tr>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-home.png" alt="Onglet Accueil — budget live et curseur de puissance"><br>
      <sub><b>Accueil</b><br>Quota live, puissance &amp; suivi</sub>
    </td>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-models.png" alt="Onglet Modèles — catalogue et règles par modèle"><br>
      <sub><b>Modèles &amp; Agents</b><br>Catalogue, Orchestre &amp; missions</sub>
    </td>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-mcp.png" alt="Onglet MCP — connecteurs productivité et Suite Studio"><br>
      <sub><b>MCP</b><br>Connecteurs &amp; 11 moteurs Studio</sub>
    </td>
    <td align="center" width="25%">
      <img src="plugin/assets/screenshots/fs-atg-settings.png" alt="Onglet Réglages — 8 thèmes et Mode Liquid Glass"><br>
      <sub><b>Réglages</b><br>8 thèmes, Liquid Glass &amp; compte</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="plugin/assets/screenshots/fs-atg-home.png" alt="Thème Bleu FS + Liquid Glass" width="220">&nbsp;&nbsp;
  <img src="plugin/assets/screenshots/fs-atg-theme-red.png" alt="Thème Rouge + Liquid Glass" width="220">&nbsp;&nbsp;
  <img src="plugin/assets/screenshots/fs-atg-theme-black.png" alt="Thème Full Black OLED + Liquid Glass" width="220">
</p>

## Installer

> [!IMPORTANT]
> **Node.js 22+ et un compte France Student sont nécessaires.** L’installateur génère une configuration portable `${PLUGIN_ROOT}` sans écraser tes clés ni tes réglages existants.

### Sur Windows (PowerShell)

```powershell
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
powershell -ExecutionPolicy Bypass -File .\plugin\install.ps1
```

### Sur macOS / Linux

```bash
git clone https://github.com/pierregdc/fs-atg.git
cd fs-atg
bash ./plugin/install.sh
```

### Installation universelle (Node.js)

```bash
node install.mjs
```

1. Redémarre **Antigravity**, puis ouvre le panneau **France Student [ATG]**.
2. Clique sur **Se connecter avec France Student** *(session stockée dans le trousseau / stockage local protégé)*.
3. *(Optionnel)* Configure aussi **Claude Code**, **Codex CLI**, **Cursor**, **Windsurf**, **Gemini CLI** et **VS Code** : `node plugin/cli.mjs install --targets auto`.

Pour mettre à jour plus tard, relance l’installateur ou passe par le vérificateur intégré dans **Réglages** (releases taguées + SHA-256).

## Prendre en main FS-ATG

| Je veux… | Par où commencer ? |
|---|---|
| Découvrir toutes les fonctionnalités en détail | [Explorer les fonctionnalités](docs/fonctionnalites.md) |
| Utiliser `/fs`, Orchestre, le Hub MCP ou la Suite Studio | [Lire le guide d’utilisation](docs/guide.md) |
| Comprendre le routage et les paliers de modèles | [Voir la matrice de routage](docs/ROUTING_MATRIX.md) |
| Résoudre un problème ou vérifier la sécurité | [Consulter la FAQ](docs/faq.md) |
| Voir ce qui a changé entre chaque version | [Ouvrir le changelog](CHANGELOG.md) |
| Signaler un bug ou proposer une idée | [Ouvrir une issue](../../issues/new/choose) |

> [!CAUTION]
> Le module **Computer Use** (`fs_computer` sur Windows) permet à l’IA d’observer l’écran et d’agir au clavier/souris à ta demande. Garde un œil sur ses actions, ferme les fenêtres sensibles et valide explicitement les opérations critiques.

## Licence & Crédits

Distribué sous licence [MIT](LICENSE).  
Conçu pour fonctionner avec **France Student** et **Antigravity** (sans inclure leurs binaires ni leurs services propriétaires).  
Les mesures de tokens et la documentation API sont disponibles dans [`docs/token-savings.md`](docs/token-savings.md) et [`docs/API_COVERAGE.md`](docs/API_COVERAGE.md).
