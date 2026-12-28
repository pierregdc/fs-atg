# FS One pour Windows

Ouvrir **FS One.exe** dans le dossier complet **FS One**. La version portable x64 ne nécessite ni Antigravity, ni installation de Node.js. Le binaire de développement est non signé. Pour déplacer l’application, copier tout le dossier, y compris `resources`, `locales` et les DLL.

## Démarrer

L’éditeur et le terminal sont utilisables hors connexion. Pour les générations, utiliser **Se connecter** avec une clé API France Student. L’application ne récupère pas la clé de l’extension. Le même compte partage son budget entre les applications.

- **Chat** — Envoyer avec Entrée et insérer une ligne avec Maj + Entrée. La sélection du modèle est automatique ou manuelle. Choisir un palier réactive le routage automatique. Ouvrir un dossier pour autoriser la lecture de ses fichiers. Passer en **Édition** et confirmer pour permettre les modifications par l’assistant. Les fichiers consultés et les pièces jointes sont transmis à France Student. La réponse complète et les actions sont accessibles depuis l’historique. Une seule demande est exécutée à la fois.
- **Images** — Choisir un générateur du compte ou le mode **Image HTML** ou **Clip HTML**. Le modèle d’image sélectionné peut être enregistré dans les préférences France Student. En HTML, un modèle de texte écrit une page autonome. Cliquer sur **Ouvrir l’aperçu HTML** puis enregistrer le HTML ou un PNG. Pour la vidéo, cliquer sur **Capturer 6 s**, attendre la fin, puis **Enregistrer le WebM**. La capture silencieuse est en 1 280 × 720, à cadence variable. **Importer** ouvre une page HTML locale. L’aperçu utilise un rendu isolé qui bloque les ressources externes. Un fichier HTML exporté et ouvert dans un navigateur ordinaire ne bénéficie plus de cette isolation.
- **IDE** — Ouvrir un dossier dédié puis créer ou modifier des fichiers texte UTF-8 de 2 Mo maximum. Les chemins de création sont relatifs au dossier, avec des sous-dossiers déjà existants. Ctrl + S enregistre, Ctrl + F recherche et Ctrl + B masque l’explorateur. Le point dans un onglet signale des changements non enregistrés. En cas de conflit, conserver une copie du texte avant de recharger. L’assistant latéral reçoit le chemin du fichier actif et travaille sur les versions enregistrées. Le terminal PowerShell démarre après confirmation. Les commandes saisies manuellement ont les droits de la session Windows. Le mode **Lecture seule** concerne uniquement l’assistant.

## Données et restauration

L’historique et les sauvegardes sont stockés localement sous `%APPDATA%\FS One`, indépendamment de l’extension. La clé est chiffrée avec Electron safeStorage si disponible. Sinon, elle reste en mémoire pour la session. Les discussions, le contenu des fichiers sauvegardés et les journaux locaux ne sont pas chiffrés par l’application. La déconnexion conserve l’historique local. Supprimer une discussion locale ne la supprime pas du compte distant.

L’édition par l’assistant crée un point avant chaque demande. **Restaurer** présente les changements à vérifier avant confirmation, y compris les fichiers créés depuis le point qui seraient supprimés. Huit points par projet sont conservés. Les liens, les dépendances, certains fichiers sensibles et les dossiers de compilation sont exclus. Le moteur limite chaque sauvegarde à 3 000 fichiers et 32 Mo. Les enregistrements manuels et les commandes du terminal ne créent pas de point automatique.

## Développement

Depuis `fs-atg/desktop` avec Node.js 24 ou ultérieur et npm sur Windows x64, garder le dossier frère `plugin` dans le dépôt. Exécuter `npm ci` puis `npm start`. Les scripts d’installation d’Electron et les dépendances facultatives Windows de node-pty sont nécessaires.

- `npm test` vérifie le moteur, le protocole de diffusion simulé, l’éditeur et les sauvegardes avec des projets temporaires.
- `npm run smoke` ouvre une fenêtre Electron masquée avec un profil temporaire et vérifie les contrôles et le rendu HTML. Le test écrit une capture `preview.png`.
- `npm run build` reconstruit `dist/FS One`. Fermer l’application avant de remplacer son dossier. Le paquet utilise les modules de FS-ATG, sans intégrer le profil ou la configuration personnelle du plugin.

