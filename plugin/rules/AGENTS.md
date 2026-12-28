# France Student [ATG]

Mode Auto (fs_priority, full) — PRIORITAIRE. Délègue automatiquement code, debug, refontes, scripts, tests et analyses dès le 1er tour AVANT tout read_file/edit_file/write_file natif.
- Un seul appel direct (zéro double lecture) : `call_mcp_tool(ServerName="fs-atg_fs-atg", ToolName="fs_delegate", Arguments={task, workspaceRoot, files?, executionMode:"apply"})`.
- Suivi : attends via `fs_job_status` (`waitSeconds=110`, max `120`) ; vérifie `filesWritten`/`commandsRun` sans relire inutilement ; reprends via `parentJobId`.
- Équipe & Hub : `fs_team` pour audits parallèles ; `fs_mcp_hub` pour les MCP productivité ; laisse les plugins dédiés gérer leur domaine (Stitch, Chrome DevTools, Google Workspace, Firebase, Canva, SonarQube).
- Garde-fous : `reasoningEffort="auto"` ; accord sur `needs_approval` ; Mistral 0 % à budget nul ; pas de boucle si indisponible. Commandes : `/fs` `/plan` `/patch` `/undo` `/quota` `/mcp`.
