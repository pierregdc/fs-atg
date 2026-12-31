# Questions fréquentes (FAQ)

[← Accueil](../README.md) · [Fonctionnalités](fonctionnalites.md) · [Guide d’utilisation](guide.md)

## Pourquoi FS-ATG v4 n’expose-t-il que 7 outils MCP dans Antigravity ?

Pour économiser tes tokens à chaque message. Chaque outil MCP enregistré ajoute un schéma JSON envoyé au modèle. En regroupant la productivité et les 11 moteurs Studio derrière `fs_mcp_hub` (et les diagnostics derrière `fs_status`), FS-ATG réduit fortement la taille du prompt tout en gardant les mêmes capacités.

## Mes clés, sessions ou réglages peuvent-ils être publiés ou écrasés ?

Non.
- Le `.gitignore` exclut `mcp_config.json*`, `node_modules/`, les fichiers `.env` et tous les fichiers runtime `.fsatg*`.
- L’installateur (`install_files.mjs`) et l’auto-updater (`updater.mjs`) préservent systématiquement `mcp_config.json`, `node_modules/` et tes données `.fsatg_*`.
- L’auto-updater ne télécharge que des releases taguées de `pierregdc/fs-atg` et vérifie le hash **SHA-256** quand il est publié.

## Comment fonctionne le routage Mistral 0 % ?

Les tâches simples éligibles (petites questions, résumés, vérifications rapides) ou les phases texte d’Orchestre peuvent être orientées vers la voie hors-quota (`exempt` — ex. `ministral-14b-latest`) sans consommer ton budget principal. Les modèles nécessitant des outils d’édition, la recherche web ou des images basculent automatiquement vers les paliers adaptés (`light` → `medium` → `heavy`).

## Est-ce que FS-ATG fonctionne sur macOS et Linux ?

Oui. Le cœur MCP, le panneau latéral, le Hub MCP, les ponts natifs, le routage et le bridge CLI fonctionnent sur **Windows, macOS et Linux** avec Node.js 22+. Seules les fonctions spécifiques à Windows (UI Automation / `computer_worker.ps1`, Gestionnaire d’identification Windows) sont propres à Windows.

## Comment annuler une modification faite par France Student ?

Utilise la commande `/undo` ou l’outil `fs_undo` pour revenir atomiquement à l’état précédent des fichiers modifiés lors de la dernière tâche.

## Que faire si un moteur de la Suite Studio n’est pas installé ?

Ouvre l’onglet **MCP** pour voir l’état de détection (`status` / `ping`) de chaque moteur. Plusieurs connecteurs proposent un repli natif intégré (par exemple **OfficeCLI → doc_tools** ou **HyperFrames → media_tools**).

## Comment mettre à jour ou désinstaller FS-ATG ?

- **Mettre à jour** : vérifie depuis **Réglages**, ou récupère la dernière version du dépôt et relance `install.ps1` / `install.sh` / `node install.mjs`.
- **Désinstaller** : supprime le dossier `~/.gemini/config/plugins/fs-atg` et retire l’entrée `fs-atg` de ta configuration MCP si besoin.

## Ce projet est-il officiel ?

Non. **FS-ATG** est un projet open source indépendant sous licence **MIT**. Il n’est affilié ni à France Student ni à Google.
