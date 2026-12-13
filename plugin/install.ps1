<#
.SYNOPSIS
  Installateur universel 1-clic pour le plugin France Student [ATG] sur Windows (multi-PC).
  Détecte automatiquement le profil utilisateur, installe les dépendances Node.js et génère mcp_config.json.
#>
$ErrorActionPreference = 'Stop'

Write-Host "`n=== Installation France Student [ATG] pour Antigravity ===" -ForegroundColor Cyan

# 1. Vérification de Node.js (>= 18)
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host "ERREUR : Node.js est requis (version 18 ou supérieure). Installe-le depuis https://nodejs.org/" -ForegroundColor Red
  exit 1
}
$nodeVer = (& node -v).Trim()
Write-Host "Node.js détecté : $nodeVer" -ForegroundColor Green

# 2. Chemins source & destination (100 % portables, aucun nom d'utilisateur en dur)
$sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$targetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\fs-atg"

& node (Join-Path $sourceDir 'install_files.mjs') $targetDir
if ($LASTEXITCODE -ne 0) { throw 'Échec de la copie ou de la vérification du plugin.' }

# 5. Installation des dépendances npm (production uniquement)
Write-Host "Installation des dépendances npm..." -ForegroundColor Cyan
Push-Location $targetDir
try {
  & npm install --omit=dev --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    throw "npm install a échoué (code $LASTEXITCODE)."
  }
  Write-Host "Configuration automatique multi-CLI (Antigravity, Claude Code/Desktop, Codex CLI, Cursor, Windsurf, Gemini CLI, VS Code)..." -ForegroundColor Cyan
  & node cli.mjs install --targets auto
} finally {
  Pop-Location
}

Write-Host "`nInstallation terminée avec succès !" -ForegroundColor Green
Write-Host "1. Redémarre Antigravity pour charger le plugin France Student [ATG]." -ForegroundColor Yellow
Write-Host "2. Ouvre le panneau latéral France Student [ATG] puis connecte ton compte France Student." -ForegroundColor Yellow
Write-Host "3. Les futures mises à jour se feront en 1 clic via le bouton 'Mettre à jour' du panneau." -ForegroundColor Yellow
