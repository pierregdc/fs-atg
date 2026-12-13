#!/usr/bin/env bash
set -euo pipefail

echo ""
echo "=== Installation France Student [ATG] pour Antigravity ==="

if ! command -v node >/dev/null 2>&1; then
  echo "ERREUR : Node.js >= 18 est requis (https://nodejs.org/)." >&2
  exit 1
fi

echo "Node.js détecté : $(node -v)"

SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/fs-atg"
node "${SOURCE_DIR}/install_files.mjs" "${TARGET_DIR}"
echo "Installation des dépendances npm..."
(cd "${TARGET_DIR}" && npm install --omit=dev --no-audit --no-fund)
echo "Configuration automatique multi-CLI (Antigravity, Claude Code/Desktop, Codex CLI, Cursor, Windsurf, Gemini CLI, VS Code)..."
(cd "${TARGET_DIR}" && node cli.mjs install --targets auto || true)

echo ""
echo "Installation terminée avec succès !"
echo "Redémarre Antigravity puis connecte ton compte dans le panneau France Student [ATG]."
