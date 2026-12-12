---
name: web
description: Rechercher sur le Web avec France Student ou lire une URL publique.
---

- Pour une recherche, appelle `fs_delegate` avec la demande exacte, `webSearch="on"`, `permissionMode="plan"` et `contextMode="minimal"`. Cite les sources retournées.
- Pour lire une URL publique précise, appelle `fs_fetch` avec `url`. Si le texte est indisponible, indique l’erreur.
- Si une recherche est encore en cours, utilise `fs_job_status` avec son `jobId`.
