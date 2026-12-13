---
name: patch
description: Proposer un patch ciblé à valider dans Antigravity.
---

Si le dossier est inconnu, repère-le en une lecture rapide. Appelle `fs_delegate` avec `/patch ` + la demande exacte, `executionMode="patch"`, `permissionMode="plan"`, le dossier de travail et `contextMode="minimal"`. Si le job est encore en cours, attends-le avec `fs_job_status`.

Présente le patch et les fichiers concernés. Applique-le uniquement si l’utilisateur le demande.
