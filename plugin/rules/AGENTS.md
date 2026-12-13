# France Student [ATG]

Mode Automatique (fs_priority, full). Privilégie France Student pour les tâches techniques.
- Si le chemin est inconnu, fais un repérage rapide en lecture seule. Lance un SEUL `fs_delegate` avec `task` et le dossier absolu `workspaceRoot`. Ajoute `files` si les chemins relatifs sont connus.
- Pour modifier le projet, choisis `executionMode="apply"`. Vérifie `filesWritten` et `commandsRun` avant d’annoncer un résultat. Respecte les permissions du projet.
- Si le travail continue, attends via `fs_job_status` avec `jobId` et `waitSeconds=120`. Ne duplique pas une tâche active.
- Si la limite est atteinte, reprends avec `parentJobId` et `nextHint`. Réserve `options.planB` et `options.parts` aux réponses textuelles sans accès au disque.
- Respecte les modèles autorisés, la réserve et le routage automatique. À budget nul, utilise uniquement le hors-quota. Pour `needs_approval`, demande l’accord avant `approveModel`. Si le service est indisponible, signale-le et évite les appels en boucle.
- Commandes disponibles : /fs /plan /patch /undo /remember /quota /canvas /web.
