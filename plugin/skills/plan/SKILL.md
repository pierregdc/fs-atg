---
name: plan
description: Obtenir un plan France Student en lecture seule sans écrire de fichier.
---

# /plan

Si le dossier est inconnu, repère-le en une lecture rapide. Appelle `fs_delegate` avec `/plan ` + la demande exacte, `workspaceRoot`, `files` relatifs si besoin, `executionMode="plan"`, `contextMode="minimal"` et `waitSeconds=45`. Retourne un plan télégraphique (≤ 15 lignes) sans écriture disque. N’appelle `fs_job_status` (`waitSeconds=45`) que si `status` est `waiting` ou `running`.
