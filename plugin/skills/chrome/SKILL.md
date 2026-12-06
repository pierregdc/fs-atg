---
name: chrome
description: Piloter ton vrai navigateur Chrome (onglets connectés, DOM, DevTools console/réseau, extraction Markdown, diagnostic 1-clic et boîte de réception) via l’extension optionnelle France Student Chrome (`fs_chrome`).
---

# /chrome — Extension Chrome réelle (`fs_chrome`)

Utilise l’outil MCP `fs_chrome` pour interagir avec le **vrai Chrome déjà ouvert** de l’utilisateur (sans relancer de navigateur headless ni perdre ses sessions connectées).

## Actions clés
- `fs_chrome({ action: "status" })` : vérifie si l’extension Chrome est connectée, affiche l’onglet actif et le nombre d’éléments dans la boîte de réception.
- `fs_chrome({ action: "debug_page" })` : **diagnostic Dev 1-clic** (URL + titre + erreurs console + requêtes réseau 4xx/5xx + résumé DOM) — idéal pour débugger `localhost` ou une web app ouverte.
- `fs_chrome({ action: "extract_markdown" })` : extrait le contenu principal de la page ouverte en **Markdown propre** (même derrière login ou SPA JS).
- `fs_chrome({ action: "read" })` / `screenshot` / `tabs` / `switch` / `goto` / `newtab` : lecture DOM numérotée `[ref]`, capture d’écran et gestion d’onglets.
- `fs_chrome({ action: "click" | "type" | "select" | "press" | "scroll" | "eval", ... })` : interaction sur la page (bloqué automatiquement en mode Lecture seule `plan` ou si Lecture seule est coché dans Chrome ; mots de passe et cartes bancaires toujours interdits).
- `fs_chrome({ action: "inbox" })` : récupère les pages, sélections ou diagnostics DevTools envoyés depuis Chrome via le bouton **→ ATG** ou le clic droit.
