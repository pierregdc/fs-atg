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
