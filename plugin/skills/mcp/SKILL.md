---
name: mcp
description: Utiliser, activer ou tester les connecteurs MCP productivité du Hub France Student.
---
Utilise `fs_mcp_hub` pour les connecteurs productivité (`git`, `fetch`, `documents`, `sqlite`, `context7`, `github`, `playwright`, `notion`, `obsidian`, `postgres`, `linear`…) et la suite native `studio` (`sculta`, `openpencil`, `officecli`, `hyperframes`, `agentcad`, `clipen`, `agentdraw`, `wasd-engine`, `openkatana`, `agent-browser`, `jolteon`) sans alourdir le contexte Antigravity :
- `action="list"` pour voir les connecteurs actifs et disponibles.
- `action="tools"` puis `action="call"` (`connectorId`, `toolName`, `toolArgs`) pour exécuter un outil.
- `action="verify_all"` ou `action="ping"` pour tester la connexion réelle.
- Laisse les plugins Antigravity natifs gérer leurs propres services (Stitch, Chrome DevTools, Google Workspace, Firebase, Canva, SonarQube).
