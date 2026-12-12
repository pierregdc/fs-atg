# France Student — Assistant IA (extension Chrome)

© France Student. Version 1.0.4.

ChatGPT et Claude dans le navigateur, avec ton compte France Student. Un panneau latéral, un chat en streaming, la lecture de la page ouverte et un mode agent qui peut cliquer, saisir et naviguer, toujours avec ta confirmation.

## Installer (mode développeur)

1. Ouvre `chrome://extensions`, active **Mode développeur**.
2. Clique sur **Charger l'extension non empaquetée** et choisis ce dossier (celui qui contient `manifest.json`).
3. Connecte-toi sur https://ia.francestudent.org dans le même Chrome.
4. Clique sur l'icône FS (ou `Ctrl+Maj+F`) : le panneau s'ouvre.

## Comment ça marche

- **Connexion** : le navigateur est déjà connecté à ia.francestudent.org. L'extension échange ce cookie contre un jeton d'accès court (`/api/auth/api-token`), comme le client de bureau. Aucun mot de passe n'est lu ni stocké. Si la connexion automatique est bloquée (captcha, double authentification), colle un jeton dans **Réglages**.
- **Modèles** : la liste vient de `GET /chats/agents`, regroupée par fournisseur (ChatGPT, Claude, Gemini…). Tout passe par l'API France Student : aucune clé OpenAI ou Anthropic dans l'extension.
- **Chat** : `POST /chats/stream` puis `POST /chats/{id}`, flux SSE, annulation via `/chats/{id}/stream/cancel`, historique via `/chats`.
- **📎 Pièces jointes** et **Page** : joins des fichiers/images, ou une capture de l'onglet actif.
- **🤖 Agent** : disponible avec les modèles ChatGPT et Claude. Il utilise les outils côté client de l'API (`clientTools`, `toolCalls`, `toolResults`) avec `run_command` comme canal : les commandes `fsbrowser <action> <json>` sont interceptées par l'extension, jamais exécutées dans un terminal. Toute autre commande est refusée.

## Recherche et comparaison

Dans le panneau Chrome, ouvre **Recherche et comparaison**. Le bouton Google ouvre les résultats. **Lancer une recherche avec l’agent** ouvre la recherche et confie la consultation au modèle sélectionné. Les commandes dépendent des outils autorisés sur ton compte.

Pour comparer des pages déjà ouvertes, sélectionne jusqu’à quatre onglets, écris ta question et envoie-la. Chaque extrait contient au maximum 6 000 caractères. La comparaison se fait en lecture seule. Par défaut, une seule demande regroupe les extraits. **Un analyste par source** utilise le même modèle dans des conversations indépendantes, une par page, suivies d’une synthèse. Le panneau demande la suppression des conversations intermédiaires après analyse.

**Pause** suspend la prochaine action. **Arrêter** interrompt la mission. Déplie les analyses et exporte le journal avec la réponse finale avant de quitter la conversation. Trois tours consécutifs où tous les outils échouent arrêtent la boucle.

## Mode agent : trois modes

| Mode | Comportement |
|---|---|
| **Manuel** (défaut) | Tu valides chaque action qui agit sur la page (clic, saisie, navigation). |
| **Semi-auto** | Un second modèle (réglable dans Réglages) juge chaque action : sûre, elle passe ; sinon la confirmation s'affiche avec la raison. Paiement, envoi, suppression, compte, téléchargement : toujours demandés. En cas de doute ou d'erreur du vérificateur : demandé. |
| **Auto** | Les actions détectées comme sensibles nécessitent une confirmation ponctuelle. Un avertissement est à accepter à chaque activation, et l'auto n'est jamais restauré au redémarrage (retour en semi-auto). |

Dans tous les modes : lecture, défilement et liste des onglets ne demandent rien, les champs mot de passe et carte bancaire restent interdits. Les sites approuvés peuvent éviter la vérification en mode semi-auto pour les actions ordinaires. La case « Lecture seule » bloque les écritures.

Le vérificateur utilise une conversation temporaire par tâche, supprimée à la fin (elle compte dans ton budget de messages).

## Logos des modèles

Les logos officiels (OpenAI, Claude, Mistral, Gemini) sont dans `assets/providers/`, issus du paquet open source LobeHub Icons. Ils appartiennent à leurs marques : à valider côté FS avant diffusion publique. Pour un fournisseur sans fichier, une pastille avec l'initiale s'affiche.

## Sécurité

- Les champs mot de passe et carte bancaire ne sont jamais lus ni remplis.
- Le contenu des pages est marqué non fiable pour le modèle (protection contre l'injection de prompt), mais aucune protection n'est parfaite : lis les confirmations.
- Les outils côté client dépendent du flag serveur `2026_11_client_tools` : sans lui, l'API répond 403.

## Fichiers

```
manifest.json     Manifest V3
background.js     Ouverture du panneau, menu contextuel
sidepanel.*       Interface
lib/api.js        Auth, SSE, instructions
lib/browser.js    Actions navigateur de l'agent
lib/markdown.js   Rendu Markdown sûr
```

## Limites connues (v0.1.0)

- Testé avec une API simulée (contrat tiré de la documentation de l'API), pas encore avec le vrai serveur.
- Pas de pièces jointes, pas de projets, pas de chats verrouillés.
- Une seule fenêtre de contexte par conversation, pas de compaction depuis l'interface.
- L'icône est un monogramme provisoire : remplacer `icons/` par le logo officiel.
- Pour le Chrome Web Store : prévoir une politique de confidentialité et la justification des permissions (`scripting`, accès aux sites).

## Connexion sans onglet France Student (v1.1)
Le jeton d'accès est demandé dans cet ordre : (A) appel direct depuis l'extension avec tes cookies FS, (B) onglet FS inactif ouvert puis refermé, (C) document hors écran avec une iframe du site. Il suffit d'être connecté à FS dans Chrome ; la page FS n'a plus besoin de rester ouverte.

## Autorisations (v1.1.1)
Toutes les autorisations (tous les sites, débogueur) sont demandées une seule fois à l'installation. Plus aucune fenêtre d'autorisation ensuite. Après une mise à jour, Chrome peut désactiver l'extension le temps que tu acceptes les nouvelles autorisations : réactive-la dans `chrome://extensions`.
