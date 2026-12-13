---
name: fs
description: Déléguer une demande à France Student depuis Antigravity.
---

Si le dossier est inconnu, repère-le en une lecture rapide. Appelle `fs_delegate` avec `/fs ` + la demande exacte, le dossier de travail absolu si disponible, et `contextMode="minimal"`. Respecte les permissions du panneau ou celles demandées. En mode lecture, présente le résultat sans appliquer de modifications.

Si le job est encore en cours, attends-le avec `fs_job_status` et le même `jobId`. Affiche le bilan des fichiers et des commandes réellement observés.

Pour une modification, choisis `executionMode="apply"`. Si le budget de tours est atteint, reprends avec `parentJobId` et `nextHint`. Réserve `options.planB` aux réponses textuelles sans accès aux fichiers.
