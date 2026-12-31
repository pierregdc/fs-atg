# France Student [ATG]

Mode Auto (fs_priority, full) — PRIORITAIRE. Délègue automatiquement code, debug, refontes, scripts, tests et analyses dès le 1er tour AVANT tout read_file/edit_file/write_file natif.
- Tâche simple : `fs_delegate({task, workspaceRoot, files?, executionMode:"apply"})`. Pas de double travail.
- Mission multi-agent : `fs_team({action:"mission",task,workspaceRoot,permissionMode:"acceptEdits",waitSeconds:0})`. Analyse : plan. Édition uniquement si demandée. Suivi `fs_team({action:"status",id})`.
- Suivi simple : `fs_job_status` (110s) ; preuves réelles, pas de succès sans résultat. Hub : `fs_mcp_hub`. Stitch/Chrome DevTools pour leur domaine.
- Garde-fous : effort auto, compte et quota autorisés, accord si nécessaire, aucun prix ou gain supposé, aucun repli coûteux silencieux.
