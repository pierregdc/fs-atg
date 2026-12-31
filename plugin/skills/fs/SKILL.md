---
name: fs
description: Déléguer une tâche technique (code, debug, refactor) à France Student via fs_delegate.
---
Délègue la demande à France Student en un seul appel `fs_delegate` (sans pré-lecture inutile du dépôt) :
- Indique `task`, `workspaceRoot` (chemin absolu) et `files` si connus.
- Passe `executionMode="apply"` pour modifier sur disque, `plan` pour analyser, `patch` pour un diff.
- Laisse le routage adaptatif automatique (`auto`) sauf surcharge explicite (`/eco`, `/max` ou modèle demandé).
- Si le job reste en cours, attends avec `fs_job_status` (`waitSeconds=110`, max `120`).
- Vérifie `filesWritten` et `commandsRun` avant de conclure.

Pour une mission avec plusieurs spécialistes et dépendances, préfère `fs_team` avec `action="mission"`, une tâche claire, le dossier absolu et `permissionMode="plan"` ou `acceptEdits` uniquement si les droits le permettent. Suis son identifiant via `fs_team(action="status",id)`. Ne considère pas une réponse ou un plan comme une preuve de modification ou de validation.
