# Guide d’utilisation

[← Accueil](../README.md) · [Fonctionnalités](fonctionnalites.md) · [FAQ](faq.md)

## 1. Premiers pas après l’installation

1. Redémarre **Antigravity** après avoir lancé `install.ps1`, `install.sh` ou `node install.mjs`.
2. Ouvre le panneau **France Student [ATG]**.
3. Va dans **Réglages** et clique sur **Se connecter avec France Student**.
4. Choisis un thème et active ou non le **Mode Liquid Glass**.

## 2. Les 6 commandes rapides

| Commande | Ce qu’elle fait |
|---|---|
| `/fs` | Délègue une tâche technique (code, debug, refactor, tests) via `fs_delegate`. |
| `/plan` | Demande un plan d’action en lecture seule, sans modifier de fichier. |
| `/patch` | Propose un diff ciblé (`TARGET/REPLACE`) à valider avant application. |
| `/undo` | Annule atomiquement la dernière modification écrite par France Student. |
| `/quota` | Affiche ton budget France Student, les économies estimées et le diagnostic. |
| `/mcp` | Active, liste ou teste les connecteurs productivité et Studio du Hub MCP. |

## 3. Les 4 onglets du panneau latéral

- **Accueil** : budget du jour, curseur de puissance (**Auto**, **Léger**, **Standard**, **Élevé**, **Max**), suivi en direct et historique des tâches.
- **Agents** : pilotage des agents spécialisés, lancement d’équipes multi-agents (**Orchestre**), suivi des **missions manuelles** et **conversations persistantes**.
- **MCP** : gestion des ponts natifs (Git, Documents, SQLite, Fetch), ajout de serveurs personnalisés et accès à la **Suite Studio** (11 moteurs).
- **Réglages** : connexion France Student, choix parmi les **8 thèmes**, **Mode Liquid Glass**, stratégie de quotas et vérification des mises à jour.

## 4. Travailler avec les équipes et Orchestre

Pour confier un audit ou une tâche multi-rôles :

- `fs_team({ action: "mission", task: "...", workspaceRoot: "...", permissionMode: "plan" })` pour analyser en lecture seule.
- `fs_team({ action: "status", id: "..." })` pour suivre l’avancement.
- `fs_team({ action: "synthesize", ... })` pour consolider les résultats des agents.

> [!TIP]
> Commence par `permissionMode: "plan"` pour valider le découpage avant d’autoriser l’écriture (`acceptEdits`).

## 5. Utiliser la Suite Studio (11 moteurs)

Les moteurs **Sculta 3D**, **OpenPencil**, **OfficeCLI**, **HyperFrames**, **AgentCAD**, **Clipen**, **AgentDraw**, **WASD Engine**, **OpenKatana**, **Agent Browser** et **Jolteon** sont détectés localement via `fs_mcp_hub` :

- Les outils non installés basculent proprement vers les replis natifs disponibles (`OfficeCLI → doc_tools`, `HyperFrames → media_tools`, etc.).
- En mode `plan`, toutes les écritures et rendus sont bloqués par sécurité.

## 6. Utiliser FS-ATG depuis d’autres IDE ou CLI

Configure automatiquement les outils détectés sur ton PC :

```bash
node plugin/cli.mjs install --targets auto
```

Ou démarre le bridge HTTP local (`http://127.0.0.1:52000`) :

```bash
node plugin/cli.mjs bridge
```

## 7. Laisser l’IA agir avec Computer Use (Windows)

Sur Windows, `fs_computer` peut observer l’écran, lire l’interface (UIA/OCR) et interagir au clavier/souris.

- Garde la fenêtre de travail visible et ferme tout ce qui est privé.
- Les opérations sensibles (suppression, paiement, mot de passe) s’arrêtent pour demander ta confirmation.
- Toutes les actions sont journalisées localement.
