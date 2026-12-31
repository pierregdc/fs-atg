(() => {
  'use strict';

  const FALLBACK_GALLERY = [
    { type: 'pixel', seed: 101, color: '#38bdf8', bg: '#102430', label: 'Orchestre' },
    { type: 'pixel', seed: 204, color: '#60a5fa', bg: '#132038', label: 'Code' },
    { type: 'pixel', seed: 307, color: '#fb7185', bg: '#2d1620', label: 'Vérificateur' },
    { type: 'pixel', seed: 412, color: '#22d3ee', bg: '#0e2630', label: 'Crash test' },
    { type: 'pixel', seed: 519, color: '#f59e0b', bg: '#2a1f10', label: 'Design' },
    { type: 'pixel', seed: 622, color: '#4ade80', bg: '#11261b', label: 'Ops' },
    { type: 'pixel', seed: 731, color: '#fbbf24', bg: '#2a2011', label: 'Éclair' },
    { type: 'pixel', seed: 845, color: '#38bdf8', bg: '#142136', label: 'Analyse' },
    { type: 'pixel', seed: 958, color: '#2dd4bf', bg: '#0f2524', label: 'Réseau' },
    { type: 'pixel', seed: 1063, color: '#94a3b8', bg: '#1c2432', label: 'Mémoire' },
    { type: 'pixel', seed: 1179, color: '#f97316', bg: '#2c1c12', label: 'Turbo' },
    { type: 'pixel', seed: 1291, color: '#cbd5e1', bg: '#1b222c', label: 'Neutre' },
  ];
  const PALETTES = [
    ['#38bdf8', '#102430'], ['#60a5fa', '#132038'], ['#fb7185', '#2d1620'],
    ['#2dd4bf', '#0f2524'], ['#4ade80', '#11261b'], ['#fbbf24', '#2a2011'],
    ['#f97316', '#2c1c12'], ['#22d3ee', '#0e2630'], ['#94a3b8', '#1b222c'],
  ];
  const IMAGE_OK_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
  const PERM_RANK = { plan: 0, acceptEdits: 1, full: 2 };
  const PROFILE_LABELS = {
    auto: 'Auto',
    quality: 'Qualité',
    fast: 'Rapide',
    eco: 'Éco',
    security: 'Sécurité',
    refactor: 'Refactor',
  };
  const PERM_MODE_LABELS = {
    plan: 'Lecture seule',
    acceptEdits: 'Édition + Undo',
    full: 'Complet + Terminal',
  };

  let agents = [];
  let gallery = [...FALLBACK_GALLERY];
  let quickPrompts = {};
  let roleTemplates = [];
  let desktopGrant = { active: false, pid: null, hwnd: null, allowInput: false, shots: false, remainingSec: 0 };
  let storeMeta = null;
  let maxPromptLen = 8000;
  let globalPermissionMode = 'acceptEdits';
  let useClientTools = true;
  let computerUseEnabled = true;
  let connectionState = 'disconnected';
  let serverModelCount = 0;
  let activeAgents = new Set();
  let activeMissions = [];
  let manualMissions = [];
  let manualExpanded = false;
  let manualLoading = false;
  let agentStats = {};
  let recentRuns = {};
  let expandedRunAgentIds = new Set();
  let expandedAgentIds = new Set();
  let showTemplatesBar = false;
  let filterMode = 'all'; // all | enabled | builtin | custom | running
  let searchQuery = '';
  let loadError = '';
  let loaded = false;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function pixelSvg(icon) {
    const seed = Math.abs(Math.round(Number(icon?.seed) || 101));
    const color = /^#[0-9a-f]{6}$/i.test(String(icon?.color || '')) ? icon.color : '#38bdf8';
    const bg = /^#[0-9a-f]{6}$/i.test(String(icon?.bg || '')) ? icon.bg : '#102430';
    let s = (seed * 1103515245 + 12345) >>> 0;
    const next = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s >>> 24) / 256; };
    const rects = [];
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 3; x++) {
        if (next() > 0.42 || (y === 2 && x === 2)) {
          rects.push(`<rect x="${x + 1}" y="${y + 1}" width="0.88" height="0.88" rx="0.16" fill="${color}"/>`);
          if (x < 2) rects.push(`<rect x="${5 - x}" y="${y + 1}" width="0.88" height="0.88" rx="0.16" fill="${color}"/>`);
        }
      }
    }
    return `<svg viewBox="0 0 7 7" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="7" height="7" rx="1.6" fill="${bg}"/>${rects.join('')}</svg>`;
  }

  function renderAvatarHtml(icon) {
    if (icon && icon.type === 'image' && typeof icon.src === 'string' && IMAGE_OK_RE.test(icon.src)) {
      return `<img src="${esc(icon.src)}" alt="" />`;
    }
    return pixelSvg(icon || FALLBACK_GALLERY[0]);
  }

  function randomPixelIcon() {
    const [color, bg] = PALETTES[Math.floor(Math.random() * PALETTES.length)];
    return { type: 'pixel', seed: Math.floor(Math.random() * 9999) + 1, color, bg };
  }

  async function importSafeIcon(file) {
    const types = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!file || !types.includes(file.type) || file.size > 512 * 1024) {
      throw new Error('Image PNG, JPG, WebP ou GIF de 512 Ko maximum.');
    }
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const starts = (arr) => arr.every((b, i) => bytes[i] === b);
    const word = (o, l) => String.fromCharCode(...bytes.slice(o, o + l));
    const ok = (file.type === 'image/png' && starts([137, 80, 78, 71, 13, 10, 26, 10]))
      || (file.type === 'image/jpeg' && starts([255, 216, 255]))
      || (file.type === 'image/webp' && word(0, 4) === 'RIFF' && word(8, 4) === 'WEBP')
      || (file.type === 'image/gif' && ['GIF87a', 'GIF89a'].includes(word(0, 6)));
    if (!ok) throw new Error('Le fichier ne correspond pas à son format d’image.');
    const bmp = await createImageBitmap(file);
    try {
      const ratio = Math.min(1, 96 / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * ratio));
      canvas.height = Math.max(1, Math.round(bmp.height * ratio));
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      if (!IMAGE_OK_RE.test(dataUrl)) throw new Error('Impossible de convertir cette image.');
      return { type: 'image', src: dataUrl };
    } finally {
      bmp.close?.();
    }
  }

  function liveState() {
    return typeof S !== 'undefined' && S ? S : (window.S || {});
  }

  function modelCatalogList() {
    const st = liveState();
    return Array.isArray(st?.modelCatalog) ? st.modelCatalog : [];
  }

  function resolvedConnState() {
    const st = liveState();
    const catLen = modelCatalogList().length;
    if (catLen > 0 || serverModelCount > 0) return 'ready';
    if (connectionState === 'configured' || (st?.hasKey && st?.modelAvailability?.available !== false)) return 'configured';
    return 'disconnected';
  }

  function isReady() {
    return resolvedConnState() === 'ready';
  }

  function effectiveModelCount() {
    return modelCatalogList().length || serverModelCount;
  }

  function modelDisplay(agent) {
    const cat = modelCatalogList();
    const conn = resolvedConnState();
    const prof = PROFILE_LABELS[agent.routingProfile] || 'Auto';
    if (conn === 'disconnected') return { label: `Auto · ${prof}`, pinned: false };
    if (!agent.model) return { label: `Auto · ${prof}`, pinned: false };
    const hit = cat.find((m) => m.id === agent.model);
    return { label: hit?.name || agent.model, pinned: true };
  }

  function computeCapDetails(agent) {
    const p = agent?.permissions || {};
    const reasons = [];
    if (!useClientTools && (p.readFiles || p.writeFiles || p.runCommands)) {
      reasons.push('Outils locaux désactivés');
    }
    const reqRank = p.runCommands ? 2 : (p.writeFiles ? 1 : 0);
    const globRank = PERM_RANK[globalPermissionMode] ?? 1;
    if (reqRank > globRank) {
      reasons.push(`Plafond global « ${PERM_MODE_LABELS[globalPermissionMode] || globalPermissionMode} »`);
    }
    if (!computerUseEnabled && p.pcAccess && p.pcAccess !== 'none') {
      reasons.push('Contrôle PC désactivé');
    }
    return {
      capped: reasons.length > 0,
      reasons,
      effective: {
        readFiles: Boolean(p.readFiles && useClientTools),
        writeFiles: Boolean(p.writeFiles && useClientTools && globRank >= 1),
        runCommands: Boolean(p.runCommands && useClientTools && globRank >= 2),
        webSearch: Boolean(p.webSearch),
        pcAccess: computerUseEnabled ? (p.pcAccess || 'none') : 'none',
      },
    };
  }

  function isCappedByGlobal(agent) {
    return computeCapDetails(agent).capped;
  }

  function formatRemaining(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function formatRelativeTime(ts) {
    if (!ts) return '';
    const ms = typeof ts === 'number' ? ts : Date.parse(ts);
    if (!Number.isFinite(ms)) return '';
    const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'à l’instant';
    if (diffSec < 3600) return `il y a ${Math.floor(diffSec / 60)} min`;
    if (diffSec < 86400) return `il y a ${Math.floor(diffSec / 3600)} h`;
    return `il y a ${Math.floor(diffSec / 86400)} j`;
  }

  function syncTopAlwaysBar() {
    const bar = document.getElementById('fsAlwaysUseBar');
    if (!bar) return;
    const autoOn = liveState()?.autoDelegate !== false;
    bar.classList.toggle('is-on', autoOn);
  }

  function getStarterTasks(agent) {
    if (Array.isArray(agent?.starterTasks) && agent.starterTasks.length) return agent.starterTasks;
    if (Array.isArray(quickPrompts?.[agent?.id]) && quickPrompts[agent.id].length) return quickPrompts[agent.id];
    return [];
  }

  function permChips(agent) {
    const p = agent.permissions || {};
    const cap = computeCapDetails(agent);
    const eff = cap.effective;
    const chips = [];
    if (agent.id === 'orchestre') chips.push('<span class="ag-perm-chip is-orch">Chef d’orchestre</span>');
    if (p.readFiles) {
      chips.push(`<span class="ag-perm-chip${eff.readFiles ? '' : ' is-capped'}" title="${eff.readFiles ? 'Lecture des fichiers autorisée' : 'Bloqué : outils locaux désactivés'}">Lecture</span>`);
    } else if (p.writeFiles) {
      chips.push('<span class="ag-perm-chip is-warn">Sans lecture</span>');
    }
    if (p.writeFiles) {
      chips.push(`<span class="ag-perm-chip${eff.writeFiles ? ' is-write' : ' is-capped'}" title="${eff.writeFiles ? 'Écriture atomique avec /undo' : 'Plafonné par les droits globaux'}">Édition${eff.writeFiles ? '' : ' (plafonné)'}</span>`);
    }
    if (p.runCommands) {
      chips.push(`<span class="ag-perm-chip${eff.runCommands ? ' is-shell' : ' is-capped'}" title="${eff.runCommands ? 'Commandes terminal bornées' : 'Plafonné par les droits globaux'}">Terminal${eff.runCommands ? '' : ' (plafonné)'}</span>`);
    }
    if (p.webSearch) chips.push('<span class="ag-perm-chip">Web</span>');
    const pcLbl = { observe: 'PC · Obs', assisted: 'PC · Assisté', autonomous: 'PC · Autonome' }[p.pcAccess];
    if (pcLbl) {
      chips.push(`<span class="ag-perm-chip ${eff.pcAccess !== 'none' ? 'is-pc' : 'is-capped'}">${pcLbl}</span>`);
    }
    if (agent.customized) {
      chips.push('<span class="ag-perm-chip is-custom" title="Paramètres ou prompt personnalisés">Personnalisé</span>');
    }
    return chips.join('');
  }

  function renderLiveMissionsBox() {
    if (!activeMissions.length) return '';
    return `<section class="ag-live-box" aria-label="Missions agents en cours">`
      + `<div class="ag-live-head">`
      + `<span class="ag-live-title"><span class="ag-pulse-dot" aria-hidden="true"></span>${activeMissions.length} mission${activeMissions.length > 1 ? 's' : ''} en cours</span>`
      + `<button type="button" class="ag-link-btn" id="agOpenDashLiveBtn">Voir le flux complet</button>`
      + `</div>`
      + activeMissions.map((m) => {
        const steps = Array.isArray(m.orchestraSteps) ? m.orchestraSteps : [];
        const stepsHtml = steps.length
          ? `<div class="ag-wave-steps">${steps.map((s) => {
              const st = s.status || 'pending';
              return `<span class="ag-wave-chip is-${esc(st)}" title="${esc(s.title || s.agentName || s.agentId || '')}">`
                + `<span class="wdot" aria-hidden="true"></span>${esc(s.agentName || s.agentId || 'Étape')}${s.verdict ? ` · ${esc(s.verdict)}` : ''}</span>`;
            }).join('')}</div>`
          : '';
        return `<div class="ag-live-item" data-job-id="${esc(m.id)}">`
          + `<div class="ag-live-row">`
          + `<div class="ag-live-meta">`
          + `<strong>${esc(m.agentName || m.agentId)}</strong>`
          + `<span class="ag-phase-tag">${esc(m.phase || 'EXÉCUTION')}</span>`
          + (m.model ? `<span class="ag-model-tag">${esc(m.model)}</span>` : '')
          + `</div>`
          + `<button type="button" class="ag-link-btn is-danger" data-agent-cancel-job="${esc(m.id)}">Annuler</button>`
          + `</div>`
          + (m.task ? `<div class="ag-live-task">${esc(m.task)}</div>` : '')
          + stepsHtml
          + `</div>`;
      }).join('')
      + `</section>`;
  }

  function renderLastRunDrawer(agent) {
    const runs = Array.isArray(recentRuns?.[agent.id]) ? recentRuns[agent.id] : [];
    const stat = agentStats?.[agent.id] || null;
    if (!runs.length || !stat) {
      return `<div class="ag-card-foot is-idle"><span class="ag-foot-hint">Aucune exécution récente</span></div>`;
    }
    const last = runs[0];
    const isExpanded = expandedRunAgentIds.has(agent.id);
    const statusClass = last.status === 'done' ? 'is-ok' : (last.status === 'error' ? 'is-err' : 'is-neutral');
    const statusLabel = last.status === 'done' ? 'Réussi' : (last.status === 'error' ? 'Échec' : (last.status === 'cancelled' ? 'Annulé' : last.status));
    const rel = formatRelativeTime(last.at);
    return `<div class="ag-card-foot">`
      + `<div class="ag-foot-summary">`
      + `<span class="ag-run-status ${statusClass}"><span class="sdot" aria-hidden="true"></span>${esc(statusLabel)}</span>`
      + `<span class="ag-foot-meta">${esc(last.model || 'Auto')}${rel ? ` · ${esc(rel)}` : ''}${last.filesCount ? ` · ${last.filesCount} fich.` : ''} · ${stat.runs} run${stat.runs > 1 ? 's' : ''}</span>`
      + `<button type="button" class="ag-foot-toggle" data-agent-run-drawer="${esc(agent.id)}" aria-expanded="${isExpanded}">${isExpanded ? 'Masquer' : 'Dernier résultat'}</button>`
      + `</div>`
      + (isExpanded
        ? `<div class="ag-run-drawer">`
          + (last.task ? `<div class="ag-drawer-task"><strong>Mission :</strong> ${esc(last.task)}</div>` : '')
          + (last.verdict ? `<div class="ag-drawer-verdict">Verdict : <strong>${esc(last.verdict)}</strong></div>` : '')
          + (last.filesWritten?.length ? `<div class="ag-drawer-files">Fichiers : ${last.filesWritten.map((f) => typeof f === 'string' ? f : f?.path).filter(Boolean).map((f) => `<code>${esc(f)}</code>`).join(' ')}</div>` : '')
          + `<pre class="ag-drawer-output">${esc(last.summary || '(Aucun résumé enregistré)')}</pre>`
          + `</div>`
        : '')
      + `</div>`;
  }

  function renderAgentCard(agent) {
    const md = modelDisplay(agent);
    const isRunning = activeAgents.has(agent.id);
    const starters = getStarterTasks(agent).slice(0, 2);
    const expanded = expandedAgentIds.has(agent.id);
    const detailsId = "ag-details-" + encodeURIComponent(agent.id);
    return `<article class="ag-card${agent.enabled ? '' : ' is-disabled'}${isRunning ? ' is-running' : ''}${agent.id === 'orchestre' ? ' is-orchestrator' : ''}" data-agent-id="${esc(agent.id)}">
      <div class="ag-card-top">
        <button type="button" class="ag-row-toggle" data-agent-details="${esc(agent.id)}" aria-expanded="${expanded}" aria-controls="${esc(detailsId)}" aria-label="Détails de ${esc(agent.name)}">
          <span class="ag-avatar">${renderAvatarHtml(agent.icon)}</span>
          <span class="ag-info">
            <span class="ag-title-row">
              <strong>${esc(agent.name)}</strong>
              ${isRunning ? '<span class="ag-run-pill"><span class="dot" aria-hidden="true"></span>En cours</span>' : ''}
            </span>
            <span class="ag-desc" title="${esc(agent.description || '')}">${esc(agent.description || 'Agent spécialisé')}</span>
          </span>
          <svg class="ag-row-chevron" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 6 6 6-6 6"/></svg>
        </button>
        <div class="ag-switch-wrap">
          <label class="switch" title="${agent.enabled ? 'Désactiver cet agent' : 'Activer cet agent'}">
            <input type="checkbox" data-agent-toggle="${esc(agent.id)}" ${agent.enabled ? 'checked' : ''} aria-label="Activer ${esc(agent.name)}" />
            <span class="slider"></span>
          </label>
        </div>
      </div>
      <div class="ag-agent-details" id="${esc(detailsId)}" ${expanded ? '' : 'hidden'}>
        <div class="ag-profile-meta">
          <span class="ag-kind-tag${agent.builtin ? '' : ' is-custom'}">${agent.builtin ? 'Intégré' : 'Perso'}</span>
          <span class="ag-model-tag${md.pinned ? ' is-pin' : ''}" title="${esc(agent.model || 'Routage automatique')}">${esc(md.label)}</span>
        </div>
      <div class="ag-badges">${permChips(agent)}</div>
      ${starters.length ? `<div class="ag-card-starters">${starters.map((q, idx) => `<button type="button" class="ag-starter-pill" data-agent-quick="${esc(agent.id)}" data-quick-i="${idx}" ${agent.enabled ? '' : 'disabled'} title="${esc(q.task)}">⚡ ${esc(q.label)}</button>`).join('')}</div>` : ''}
      <div class="ag-actions-bar">
        <button type="button" class="ag-link-btn is-run" data-agent-run="${esc(agent.id)}" ${agent.enabled ? '' : 'disabled'}>${agent.id === 'orchestre' ? 'Orchestrer' : 'Lancer'}</button>
        <button type="button" class="ag-link-btn" data-agent-edit="${esc(agent.id)}">Configurer</button>
        <button type="button" class="ag-link-btn" data-agent-copy-brief="${esc(agent.id)}" title="Copier le brief complet pour l’app officielle France Student">Copier brief</button>
        <button type="button" class="ag-link-btn" data-agent-clone="${esc(agent.id)}" title="Dupliquer cet agent en agent personnalisé">Dupliquer</button>
        ${agent.builtin
          ? (agent.customized ? `<button type="button" class="ag-link-btn" data-agent-reset="${esc(agent.id)}" title="Restaurer le profil par défaut">Réinitialiser</button>` : '')
          : `<button type="button" class="ag-link-btn is-danger" data-agent-del="${esc(agent.id)}">Supprimer</button>`}
      </div>
      ${renderLastRunDrawer(agent)}
      </div>
    </article>`;
  }

  function matchesFilter(agent) {
    if (filterMode === 'enabled' && !agent.enabled) return false;
    if (filterMode === 'builtin' && !agent.builtin) return false;
    if (filterMode === 'custom' && agent.builtin) return false;
    if (filterMode === 'running' && !activeAgents.has(agent.id)) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hay = `${agent.id} ${agent.name} ${agent.description || ''} ${agent.routingProfile || ''} ${agent.model || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderManualMissionsBox() {
    const list = typeof manualMissions !== 'undefined' && Array.isArray(manualMissions) ? manualMissions : [];
    const isOpen = typeof manualExpanded !== 'undefined' && manualExpanded;
    const isBusy = typeof manualLoading !== 'undefined' && manualLoading;
    const activeCount = list.filter((m) => m.status === 'active_manual').length;
    const statusMap = {
      active_manual: ['Active · manuel', 'is-warn'],
      completed_manual: ['Acceptée · manuel', 'is-ok'],
      cancelled: ['Annulée (arrêt durable)', 'is-err'],
      archived: ['Archivée', 'is-idle'],
    };
    const stepStateMap = {
      ready: 'Prêt',
      brief_copied: 'Brief copié',
      awaiting_human: 'Attente humaine',
      imported_unvalidated: 'Import non validé',
      in_review: 'Revue',
      accepted: 'Accepté',
      cancelled: 'Annulé',
    };
    const roleNames = { orchestre: 'Orchestre', code: 'Code', design: 'Design', verificateur: 'Vérificateur', 'crash-test': 'Crash test' };
    return `<details class="ag-conv-box ag-manual-box" id="agManualDetails" ${isOpen ? 'open' : ''}>`
      + `<summary class="ag-conv-summary">`
      + `<span class="ag-conv-title"><strong>Missions manuelles (copier / importer)</strong></span>`
      + `<span class="ag-conv-sum-right">`
      + `<span class="ag-conv-quota" title="Missions locales suivies hors ligne · quota officiel inconnu">${activeCount} active${activeCount > 1 ? 's' : ''} · ${list.length} total</span>`
      + `<span class="ag-conv-pill is-idle">Manuel</span>`
      + `<svg class="ag-conv-chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 6 6 6-6 6"/></svg>`
      + `</span></summary>`
      + `<div class="ag-conv-body">`
      + `<div class="ag-conv-banner">Workflow local sans dépendance de modèle : prépare un brief, colle-le dans France Student, importe la réponse (<strong>texte non fiable, jamais exécuté</strong>), puis valide-la avant transmission. <strong>Ce n’est pas une délégation automatique.</strong> Quota officiel inconnu.</div>`
      + `<div class="ag-manual-bar">`
      + `<button type="button" class="btn sm" id="agManualNewBtn">+ Nouvelle mission manuelle</button>`
      + `<button type="button" class="ag-link-btn" id="agManualRefreshBtn" ${isBusy ? 'disabled' : ''}>${isBusy ? '…' : 'Actualiser'}</button>`
      + `</div>`
      + (!list.length
        ? `<div class="ag-foot-hint">Aucune mission manuelle enregistrée pour ce projet.</div>`
        : list.slice(0, Math.max(8, window.__fsManualLimit || 8)).map((m) => {
            const [sLbl, sCls] = statusMap[m.status] || ['Manuel', 'is-idle'];
            const cancelled = m.status === 'cancelled';
            const archived = m.status === 'archived';
            const canArchive = cancelled || m.status === 'completed_manual';
            const acceptedCount = Number(m.acceptedCount || 0);
            return `<div class="ag-mm-card" data-mm-id="${esc(m.id)}">`
              + `<div class="ag-mm-head">`
              + `<div class="ag-mm-title"><strong>${esc(m.title)}</strong><small>${esc(acceptedCount)} validée(s) · ${esc(m.importedCount)} / ${esc(m.totalSteps)} importée(s) · ${esc(m.projectLabel || '')}</small></div>`
              + `<div class="ag-mm-head-actions"><span class="ag-conv-pill ${sCls}">${esc(sLbl)}</span>${!cancelled && !archived && m.status !== 'completed_manual' ? `<button type="button" class="ag-link-btn is-danger" data-mm-cancel="${esc(m.id)}">Annuler</button>` : ''}${canArchive ? `<button type="button" class="ag-link-btn" data-mm-archive="${esc(m.id)}">Archiver</button>` : ''}</div>`
              + `</div>`
              + `<div class="ag-conv-grid">${(m.steps || []).map((s) => {
                  const hasResp = Boolean(s.hasResponse);
                  const stLabel = stepStateMap[s.status] || s.status;
                  const canReview = !cancelled && !archived && (s.status === 'imported_unvalidated' || s.status === 'in_review');
                  const htmlFlag = s.containsHtmlOrScript ? ' · ⚠ HTML/script inerte' : '';
                  return `<div class="ag-conv-row ag-mm-step" data-mm-step="${esc(s.id)}">`
                    + `<span class="ag-conv-role"><strong>${esc(roleNames[s.agentId] || s.agentName || s.agentId)}</strong><small>${esc(stLabel)}${hasResp ? ` · ${esc(s.modelReported || 'Non précisé')} · ${esc(s.responseChars)} car.` : ''}${esc(htmlFlag)}</small></span>`
                    + `<span class="ag-mm-btns">`
                    + (!cancelled && !archived ? `<button type="button" class="ag-link-btn" data-mm-brief="${esc(m.id)}|${esc(s.id)}">Brief</button>` : '')
                    + (!cancelled && !archived ? `<button type="button" class="ag-link-btn" data-mm-import="${esc(m.id)}|${esc(s.id)}">${hasResp ? 'MAJ' : 'Importer'}</button>` : '')
                    + (canReview ? `<button type="button" class="ag-link-btn" data-mm-accept="${esc(m.id)}|${esc(s.id)}">Valider</button>` : '')
                    + (hasResp ? `<button type="button" class="ag-link-btn" data-mm-view="${esc(m.id)}|${esc(s.id)}">Voir</button>` : '')
                    + `</span></div>`;
                }).join('')}</div>`
              + `</div>`;
          }).join('')
        + (list.length > Math.max(8, window.__fsManualLimit || 8)
          ? `<div class="ag-manual-bar"><button type="button" class="ag-link-btn" id="agManualShowMoreBtn">Afficher plus (${list.length - Math.max(8, window.__fsManualLimit || 8)} restante(s))</button></div>`
          : ''))
      + `</div></details>`;
  }

  function renderAgentsTab({ preserveSearchFocus = false } = {}) {
    const root = document.getElementById('tab-agents');
    if (!root) return;
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const focusFields = ['agentDetails','agentToggle','agentRun','agentEdit','agentClone','agentReset','agentDel','agentRunDrawer','agentQuick','agFilter'];
    const focusField = focusFields.find((key) => focused?.dataset?.[key]);
    const focusValue = focusField ? focused.dataset[focusField] : null;
    const focusId = focused?.id || null;
    let selStart = null;
    let selEnd = null;
    if (preserveSearchFocus) {
      const prevIn = document.getElementById('agSearchIn');
      if (prevIn && document.activeElement === prevIn) {
        selStart = prevIn.selectionStart;
        selEnd = prevIn.selectionEnd;
      } else {
        preserveSearchFocus = false;
      }
    }

    const conn = resolvedConnState();
    const mCount = effectiveModelCount();
    const pillClass = conn === 'ready' ? ' is-online' : (conn === 'configured' ? ' is-configured' : '');
    const pillText = conn === 'ready'
      ? `Prêt · ${mCount} modèle${mCount > 1 ? 's' : ''}`
      : (conn === 'configured' ? 'Configuré (non vérifié)' : 'Fournisseur non connecté');

    const totalEnabled = agents.filter((a) => a.enabled).length;
    const builtinsCount = agents.filter((a) => a.builtin).length;
    const customCount = agents.filter((a) => !a.builtin).length;
    const totalRuns = Object.values(agentStats).reduce((acc, s) => acc + (Number(s?.runs) || 0), 0);
    const totalOk = Object.values(agentStats).reduce((acc, s) => acc + (Number(s?.okCount) || 0), 0);
    const cappedCount = agents.filter((a) => a.enabled && isCappedByGlobal(a)).length;

    const filtered = agents.filter(matchesFilter);
    const builtins = filtered.filter((a) => a.builtin);
    const custom = filtered.filter((a) => !a.builtin);
    const g = desktopGrant || { active: false };

    root.innerHTML =
      `<header class="ag-header">`
      + `<div class="ag-header-title">`
      + `<h2>Agents</h2>`
      + `<p>Crée ton équipe et choisis ses modèles.</p>`
      + `</div>`
      + `<div class="ag-header-right">`
      + (g.active
        ? `<span class="ag-pc-live-pill" title="Session de contrôle PC local natif FS-ATG active">`
          + `<span class="dot" aria-hidden="true"></span>PC ${esc(g.mode === 'observation' ? 'Obs' : (g.mode === 'confirm' ? 'Confirm' : 'Session'))} · PID ${esc(g.pid)} · ${formatRemaining(g.remainingSec)}`
          + `<button type="button" class="ag-pc-stop-inline" id="agPcStopBtn">Arrêter</button>`
          + `</span>`
        : '')
      + `<span class="ag-status-pill${pillClass}"><span class="dot" aria-hidden="true"></span>${esc(pillText)}</span>`
      + `<button type="button" class="btn sm ag-top-create" id="agNewBtn">+ Nouvel agent</button>`
      + `</div>`
      + `</header>`
      + (loadError ? `<div class="ag-alert-err" role="alert"><span>${esc(loadError)}</span><button type="button" class="ag-link-btn" id="agRetryLoadBtn">Réessayer</button></div>` : '')
      + (storeMeta?.recovered ? `<div class="ag-alert-warn" role="status">Le fichier de profils précédent était illisible ; une sauvegarde a été conservée et les agents intégrés ont été restaurés.</div>` : '')
      + `<section class="ag-brief" aria-label="État des agents">`
      + `<div class="ag-brief-main"><span class="ag-brief-caption">Équipe</span><strong>${loaded ? `${totalEnabled} / ${agents.length} actifs` : 'Chargement…'}</strong>${loaded && totalRuns > 0 ? `<small class="ag-brief-caption">${totalOk} / ${totalRuns} missions réussies</small>` : ''}</div>`
      + `<div class="ag-brief-main"><span class="ag-brief-caption">Permissions</span><button type="button" class="ag-kpi-action" id="agJumpPermBtn" title="${esc(!useClientTools ? 'Outils locaux coupés' : (cappedCount > 0 ? `${cappedCount} agent(s) plafonné(s)` : 'Droits du panneau'))}">${loaded && !loadError ? esc(PERM_MODE_LABELS[globalPermissionMode] || globalPermissionMode) : 'À vérifier'} <span aria-hidden="true">›</span></button></div>`
      + `<div class="ag-brief-main"><span class="ag-brief-caption">Modes</span><small class="ag-brief-caption">Unitaire : shell QA sans écriture · Mission : parallèle + synthèse sans shell (attest)</small></div>`
      + `<button type="button" class="btn sm ag-mission-btn" id="agQuickOrchestrateBtn" ${!loaded || loadError || !agents.find((a) => a.id === 'orchestre')?.enabled ? 'disabled' : ''}>Lancer une mission</button>`
      + `</section>`
      + renderLiveMissionsBox()
      + renderManualMissionsBox()
      + `<div class="ag-toolbar">`
      + `<div class="ag-search-wrap">`
      + `<input type="search" id="agSearchIn" value="${esc(searchQuery)}" placeholder="Rechercher un agent, rôle, profil…" aria-label="Rechercher un agent" />`
      + `</div>`
      + `<div class="ag-filter-pills" role="group" aria-label="Filtrer les agents">`
      + [
        ['all', `Tous (${agents.length})`],
        ['enabled', `Actifs (${totalEnabled})`],
        ['builtin', `Intégrés (${builtinsCount})`],
        ['custom', `Perso (${customCount})`],
        ...(activeAgents.size ? [['running', `En cours (${activeAgents.size})`]] : []),
      ].map(([k, lbl]) => `<button type="button" class="ag-filter-pill${filterMode === k ? ' on' : ''}" data-ag-filter="${k}">${esc(lbl)}</button>`).join('')
      + `</div>`
      + (roleTemplates.length
        ? `<button type="button" class="ag-tpl-toggle${showTemplatesBar ? ' on' : ''}" id="agToggleTplBtn">Modèles de rôle (${roleTemplates.length})</button>`
        : '')
      + `</div>`
      + (showTemplatesBar && roleTemplates.length
        ? `<div class="ag-tpl-strip" aria-label="Modèles de spécialistes prêts à l’emploi">`
          + roleTemplates.map((tpl, idx) =>
            `<button type="button" class="ag-tpl-card" data-ag-tpl="${idx}">`
            + `<span class="ag-tpl-ico">${renderAvatarHtml(tpl.icon)}</span>`
            + `<span class="ag-tpl-body"><strong>${esc(tpl.name)}</strong><small>${esc(tpl.description)}</small></span>`
            + `<span class="ag-tpl-plus">+ Créer</span>`
            + `</button>`
          ).join('')
          + `</div>`
        : '')
      + (filtered.length === 0
        ? `<div class="ag-empty">`
          + `<strong>Aucun agent ne correspond à ce filtre.</strong>`
          + `<span>Modifie la recherche ou crée un spécialiste sur mesure.</span>`
          + `<div class="ag-empty-actions"><button type="button" class="btn ghost sm" id="agResetFilterBtn">Tout afficher</button><button type="button" class="btn sm" data-ag-open-new="1">+ Créer un agent</button></div>`
          + `</div>`
        : (builtins.length
            ? `<div class="ag-sec-head"><span>Équipe intégrée</span><span>${builtins.length}</span></div>`
              + `<div class="ag-grid" aria-label="Agents intégrés">${builtins.map(renderAgentCard).join('')}</div>`
            : '')
          + `<div class="ag-sec-head"><span>Agents personnalisés</span><span>${custom.length}${storeMeta?.maxCustomAgents ? ` / ${storeMeta.maxCustomAgents}` : ''}</span></div>`
          + (custom.length
            ? `<div class="ag-grid">${custom.map(renderAgentCard).join('')}</div><button type="button" class="btn ghost sm ag-add-row" data-ag-open-new="1">+ Nouvel agent</button>`
            : `<div class="ag-empty is-compact">`
              + `<div><strong>Aucun spécialiste personnalisé${searchQuery || filterMode !== 'all' ? ' dans cette vue' : ''}.</strong> `
              + `<span>Crée ton propre agent (API, Sécurité, QA, SQL, Docs) ou utilise un modèle de rôle en 1 clic.</span></div>`
              + `<div class="ag-empty-actions">`
              + (roleTemplates.length ? `<button type="button" class="btn ghost sm" id="agShowTplEmptyBtn">Choisir un modèle de rôle</button>` : '')
              + `<button type="button" class="btn sm" data-ag-open-new="1">+ Nouvel agent</button>`
              + `</div></div>`));

    if (preserveSearchFocus) {
      const nextIn = document.getElementById('agSearchIn');
      if (nextIn) {
        nextIn.focus();
        try { if (selStart !== null) nextIn.setSelectionRange(selStart, selEnd); } catch {}
      }
    }
    if (!preserveSearchFocus) {
      const same = focusId ? document.getElementById(focusId) : (focusField ? [...root.querySelectorAll('button,input')].find((el)=>el.dataset?.[focusField]===focusValue) : null);
      if(same && root.contains(same) && !same.disabled) same.focus({preventScroll:true});
    }
    syncTopAlwaysBar();
  }

  async function loadAgentsTab(force = false) {
    if (loaded && !force) {
      renderAgentsTab();
      return;
    }
    try {
      const res = await api('/api/agents', { op: 'list' });
      loadError = '';
      if (Array.isArray(res?.agents)) agents = res.agents;
      if (Array.isArray(res?.gallery) && res.gallery.length) gallery = res.gallery;
      if (res?.quickPrompts && typeof res.quickPrompts === 'object') quickPrompts = res.quickPrompts;
      if (Array.isArray(res?.templates)) roleTemplates = res.templates;
      if (res?.desktopGrant) desktopGrant = res.desktopGrant;
      if (res?.storeMeta) storeMeta = res.storeMeta;
      if (typeof res?.maxPromptLen === 'number') maxPromptLen = res.maxPromptLen;
      if (typeof res?.globalPermissionMode === 'string') globalPermissionMode = res.globalPermissionMode;
      if (typeof res?.useClientTools === 'boolean') useClientTools = res.useClientTools;
      if (typeof res?.computerUseEnabled === 'boolean') computerUseEnabled = res.computerUseEnabled;
      if (typeof res?.connectionState === 'string') connectionState = res.connectionState;
      else if (typeof res?.connected === 'boolean') connectionState = res.connected ? 'ready' : 'disconnected';
      if (typeof res?.modelCount === 'number') serverModelCount = res.modelCount;
      activeAgents = new Set(Array.isArray(res?.activeAgents) ? res.activeAgents : []);
      activeMissions = Array.isArray(res?.activeMissions) ? res.activeMissions : [];
      if (res?.agentStats && typeof res.agentStats === 'object') agentStats = res.agentStats;
      if (res?.recentRuns && typeof res.recentRuns === 'object') recentRuns = res.recentRuns;
      loaded = true;
      void loadManualMissions();
    } catch (err) {
      loadError = err.message || 'Impossible de charger les agents.';
      flash?.(loadError, 'toast', true);
    }
    renderAgentsTab();
  }

  async function loadManualMissions() {
    if (manualLoading) return;
    manualLoading = true;
    try {
      const res = await api('/api/agents', { op: 'manual_missions_list' });
      if (res?.ok && Array.isArray(res.missions)) manualMissions = res.missions;
    } catch { /* keep prior local list */ }
    finally {
      manualLoading = false;
      renderAgentsTab();
    }
  }

  function openManualCreateModal(prefillTask = '') {
    let dlg = document.getElementById('agManualCreateDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'agManualCreateDialog';
      dlg.className = 'ag-modal';
      dlg.innerHTML =
        `<div class="ag-modal-head"><h3>Nouvelle mission manuelle</h3><button type="button" class="ag-modal-close" id="agMcClose" aria-label="Fermer">✕</button></div>`
        + `<div class="ag-modal-body">`
        + `<div class="ag-note">Aucune exécution automatique ni appel réseau : les briefs seront copiables étape par étape avec passage de témoin après import manuel.</div>`
        + `<label class="ag-field">Titre court<input type="text" id="agMcTitle" maxlength="120" placeholder="Ex. Refonte formulaire contact" /></label>`
        + `<label class="ag-field">Objectif de la mission<textarea id="agMcTask" rows="4" placeholder="Décris le besoin, le périmètre et les critères de validation…"></textarea></label>`
        + `<div class="ag-field"><span>Rôles inclus (dans l’ordre)</span><div class="ag-mm-roles">`
        + [['orchestre', 'Orchestre'], ['code', 'Code'], ['design', 'Design'], ['verificateur', 'Vérificateur'], ['crash-test', 'Crash test']]
          .map(([id, lbl]) => `<label class="ag-mm-role-chk"><input type="checkbox" value="${id}" checked /> ${lbl}</label>`).join('')
        + `</div></div>`
        + `<div class="ag-err" id="agMcErr" role="alert"></div>`
        + `</div>`
        + `<div class="ag-modal-foot"><button type="button" class="btn ghost sm" id="agMcCancel">Annuler</button><button type="button" class="btn sm" id="agMcSubmit">Créer la mission manuelle</button></div>`;
      document.body.append(dlg);
      dlg.querySelector('#agMcClose').onclick = () => dlg.close();
      dlg.querySelector('#agMcCancel').onclick = () => dlg.close();
    }
    const ta = dlg.querySelector('#agMcTask');
    const ti = dlg.querySelector('#agMcTitle');
    const err = dlg.querySelector('#agMcErr');
    ta.value = prefillTask || '';
    ti.value = '';
    err.textContent = '';
    const btn = dlg.querySelector('#agMcSubmit');
    btn.onclick = async () => {
      const task = ta.value.trim();
      const roleIds = [...dlg.querySelectorAll('.ag-mm-role-chk input:checked')].map((c) => c.value);
      if (!task) { err.textContent = 'Indique l’objectif de la mission.'; ta.focus(); return; }
      if (!roleIds.length) { err.textContent = 'Sélectionne au moins un rôle.'; return; }
      btn.disabled = true;
      try {
        await api('/api/agents', { op: 'manual_mission_create', title: ti.value.trim(), task, roleIds });
        manualExpanded = true;
        dlg.close();
        await loadManualMissions();
        flash?.('Mission manuelle créée — copie le brief de la 1re étape.');
      } catch (e) { err.textContent = e.message || 'Création impossible.'; }
      finally { btn.disabled = false; }
    };
    if (!dlg.open) dlg.showModal();
    ta.focus();
  }

  function openManualImportModal(missionId, stepId) {
    const mMeta = manualMissions.find((x) => x.id === missionId);
    const stepMeta = mMeta?.steps?.find((x) => x.id === stepId) || null;
    let dlg = document.getElementById('agManualImportDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'agManualImportDialog';
      dlg.className = 'ag-modal';
      dlg.innerHTML =
        `<div class="ag-modal-head"><h3>Importer une réponse France Student</h3><button type="button" class="ag-modal-close" id="agMiClose" aria-label="Fermer">✕</button></div>`
        + `<div class="ag-modal-body">`
        + `<div class="ag-note"><strong>Import manuel</strong> — colle uniquement la vraie réponse obtenue dans France Student. Elle servira de passage de témoin pour l’étape suivante.</div>`
        + `<label class="ag-field">Modèle affiché (optionnel)<input type="text" id="agMiModel" maxlength="80" placeholder="Ex. Ministral 3 14B (laisser vide si non vérifié)" /></label>`
        + `<label class="ag-field">Réponse copiée<textarea id="agMiText" rows="7" placeholder="Colle ici la réponse réelle…"></textarea></label>`
        + `<div class="ag-err" id="agMiErr" role="alert"></div>`
        + `</div>`
        + `<div class="ag-modal-foot"><button type="button" class="btn ghost sm" id="agMiCancel">Annuler</button><button type="button" class="btn sm" id="agMiSubmit">Enregistrer l’import manuel</button></div>`;
      document.body.append(dlg);
      dlg.querySelector('#agMiClose').onclick = () => dlg.close();
      dlg.querySelector('#agMiCancel').onclick = () => dlg.close();
    }
    const ta = dlg.querySelector('#agMiText');
    const mi = dlg.querySelector('#agMiModel');
    const err = dlg.querySelector('#agMiErr');
    ta.value = '';
    mi.value = '';
    err.textContent = '';
    const btn = dlg.querySelector('#agMiSubmit');
    btn.onclick = async () => {
      const responseText = ta.value.trim();
      if (!responseText) { err.textContent = 'Colle une réponse réelle avant de valider.'; ta.focus(); return; }
      btn.disabled = true;
      try {
        const res = await api('/api/agents', {
          op: 'manual_mission_import',
          missionId,
          stepId,
          responseText,
          modelReported: mi.value.trim(),
          attemptId: stepMeta?.attemptId || undefined,
          briefDigest: stepMeta?.briefDigest || undefined,
        });
        dlg.close();
        await loadManualMissions();
        flash?.(res?.idempotent ? 'Import déjà enregistré (idempotent).' : 'Réponse importée (non validée) — clique Valider avant de transmettre le témoin.');
      } catch (e) { err.textContent = e.message || 'Import impossible.'; }
      finally { btn.disabled = false; }
    };
    if (!dlg.open) dlg.showModal();
    ta.focus();
  }

  function openManualViewModal(step) {
    let dlg = document.getElementById('agManualViewDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'agManualViewDialog';
      dlg.className = 'ag-modal';
      dlg.innerHTML =
        `<div class="ag-modal-head"><h3 id="agMvTitle">Réponse importée (manuel)</h3><button type="button" class="ag-modal-close" id="agMvClose" aria-label="Fermer">✕</button></div>`
        + `<div class="ag-modal-body"><div class="ag-note" id="agMvMeta"></div><pre class="ag-drawer-output" id="agMvBody"></pre></div>`
        + `<div class="ag-modal-foot"><button type="button" class="btn ghost sm" id="agMvOk">Fermer</button></div>`;
      document.body.append(dlg);
      dlg.querySelector('#agMvClose').onclick = () => dlg.close();
      dlg.querySelector('#agMvOk').onclick = () => dlg.close();
    }
    dlg.querySelector('#agMvTitle').textContent = `${step.agentName || step.agentId} · import manuel`;
    dlg.querySelector('#agMvMeta').textContent = `Source : import manuel · Modèle indiqué : ${step.modelReported || 'Non précisé'} · ${step.responseText.length} caractères`;
    dlg.querySelector('#agMvBody').textContent = step.responseText;
    if (!dlg.open) dlg.showModal();
  }

  function syncAgentsFromState(st) {
    if (!st || typeof st !== 'object') return;
    let changed = false;
    if (typeof st.permissionMode === 'string' && st.permissionMode !== globalPermissionMode) {
      globalPermissionMode = st.permissionMode;
      changed = true;
    }
    const nextTools = st.useClientTools !== false;
    if (nextTools !== useClientTools) {
      useClientTools = nextTools;
      changed = true;
    }
    const nextComp = st.computerUseEnabled !== false;
    if (nextComp !== computerUseEnabled) {
      computerUseEnabled = nextComp;
      changed = true;
    }
    const activeList = Array.isArray(st.active) ? st.active : [];
    const nextIds = new Set(activeList.map((j) => j?.agentId).filter(Boolean));
    if (nextIds.size !== activeAgents.size || [...nextIds].some((id) => !activeAgents.has(id))) {
      activeAgents = nextIds;
      changed = true;
    }
    const nextMissions = activeList
      .filter((j) => j?.agentId && !j.parentOrchestraId)
      .map((j) => ({
        id: j.id,
        agentId: j.agentId,
        agentName: j.agentName || j.agentId,
        phase: j.phase || 'EXÉCUTION',
        model: j.model || null,
        task: String(j.userTask || j.task || '').slice(0, 220),
        orchestrated: Boolean(j.orchestraPlan || j.agentId === 'orchestre'),
        orchestraPlan: j.orchestraPlan || null,
        orchestraSteps: Array.isArray(j.orchestraSteps) ? j.orchestraSteps : [],
      }));
    if (JSON.stringify(nextMissions) !== JSON.stringify(activeMissions)) {
      activeMissions = nextMissions;
      changed = true;
    }
    if (Array.isArray(st.history)) {
      const nextStats = {};
      const nextRuns = {};
      for (const h of st.history) {
        const aid = h?.agentId;
        if (!aid || h.parentOrchestraId) continue;
        if (!nextStats[aid]) {
          nextStats[aid] = { runs: 0, okCount: 0, failCount: 0, lastAt: null, lastStatus: null, lastModel: null };
          nextRuns[aid] = [];
        }
        nextStats[aid].runs += 1;
        if (h.status === 'done') nextStats[aid].okCount += 1;
        else if (h.status === 'error' || h.status === 'cancelled') nextStats[aid].failCount += 1;
        if (!nextStats[aid].lastAt) {
          nextStats[aid].lastAt = h.finishedAt || h.createdAt || null;
          nextStats[aid].lastStatus = h.status || 'done';
          nextStats[aid].lastModel = h.model || null;
        }
        if (nextRuns[aid].length < 3) {
          nextRuns[aid].push({
            id: h.jobId || h.id || '',
            status: h.status || 'done',
            model: h.model || 'Auto',
            at: h.finishedAt || h.createdAt || null,
            task: String(h.userTask || h.task || '').slice(0, 200),
            verdict: h.orchestraVerdict || null,
            filesCount: Array.isArray(h.filesWritten) ? h.filesWritten.length : 0,
            filesWritten: Array.isArray(h.filesWritten) ? h.filesWritten.slice(0, 12) : [],
            summary: String(h.response || h.error || '').slice(0, 900),
          });
        }
      }
      if (Object.keys(nextStats).length !== Object.keys(agentStats).length || changed) {
        agentStats = nextStats;
        recentRuns = nextRuns;
        changed = true;
      }
    }
    const root = document.getElementById('tab-agents');
    if (changed && loaded && root && !root.hidden && document.activeElement?.id !== 'agSearchIn') {
      renderAgentsTab();
    }
  }

  async function openDesktopWindowGrantPicker(onGranted) {
    let dlg = document.getElementById('agPcGrantDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'agPcGrantDialog';
      dlg.className = 'ag-modal';
      dlg.innerHTML =
        `<div class="ag-modal-head"><h3>Contrôle PC natif FS-ATG</h3><button type="button" class="ag-modal-close" id="agPcGrantClose" aria-label="Fermer">✕</button></div>`
        + `<div class="ag-modal-body" id="agPcGrantBody"></div>`
        + `<div class="ag-modal-foot">`
        + `<button type="button" class="btn ghost sm" id="agPcGrantCancel">Fermer</button>`
        + `<div class="ag-modal-foot-right">`
        + `<button type="button" class="btn ghost sm" id="agPcGrantRevoke" hidden>Arrêt d’urgence</button>`
        + `<button type="button" class="btn sm" id="agPcGrantConfirm">Autoriser la fenêtre</button>`
        + `</div></div>`;
      document.body.append(dlg);
      dlg.querySelector('#agPcGrantClose').onclick = () => dlg.close();
      dlg.querySelector('#agPcGrantCancel').onclick = () => dlg.close();
    }
    const body = dlg.querySelector('#agPcGrantBody');
    const revokeBtn = dlg.querySelector('#agPcGrantRevoke');
    const confirmBtn = dlg.querySelector('#agPcGrantConfirm');
    body.innerHTML = `<div class="ag-note">Recherche des fenêtres éligibles sur le bureau…</div>`;
    confirmBtn.disabled = true;
    if (!dlg.open) dlg.showModal();

    const modeLabel = (m) => (m === 'observation' ? 'Observation' : (m === 'confirm' ? 'Confirmation 1×' : 'Session bornée'));

    try {
      const res = await api('/api/desktop-access', { op: 'list' });
      const wins = Array.isArray(res?.windows) ? res.windows : [];
      const approvals = Array.isArray(res?.approvals) ? res.approvals : [];
      const audit = Array.isArray(res?.recentAudit) ? res.recentAudit : [];
      if (res?.grant) desktopGrant = res.grant;
      revokeBtn.hidden = !desktopGrant?.active;
      revokeBtn.onclick = async () => {
        const stopRes = await api('/api/agents', { op: 'pc_stop' });
        if (stopRes?.desktopGrant) desktopGrant = stopRes.desktopGrant;
        dlg.close();
        renderAgentsTab();
        onGranted?.();
      };
      if (!wins.length) {
        body.innerHTML = `<div class="ag-alert-warn">Aucune fenêtre éligible détectée (les terminaux système et Regedit sont exclus d’office).</div>`;
        return;
      }
      const fsBanner = `<div class="ag-note ag-pc-honest-note">Contrôle local natif FS-ATG, sans dépendance FS Plus. <strong>Indépendant de la délégation automatique France Student (${desktopGrant?.fsConnectorAuthorized ? 'autorisée' : 'bloquée'}).</strong></div>`;
      const pendingHtml = approvals.length
        ? `<div class="ag-pc-approvals"><strong>Actions en attente de validation (${approvals.length})</strong>`
          + approvals.map((a) => `<div class="ag-pc-approval-card">`
            + `<div><strong>${esc(a.summary || a.action)}</strong><small>PID ${esc(a.pid)} · expire dans ${Math.max(0, Math.ceil((a.expiresAt - Date.now()) / 1000))} s</small></div>`
            + `<div class="ag-pc-approval-btns">`
            + `<button type="button" class="btn sm" data-pc-approve="${esc(a.id)}">Autoriser 1×</button>`
            + `<button type="button" class="btn ghost sm" data-pc-deny="${esc(a.id)}">Refuser</button>`
            + `</div></div>`).join('')
          + `</div>`
        : '';
      const auditHtml = `<details class="ag-pc-audit-details"><summary>Journal d’audit PC (${audit.length})</summary>`
        + (audit.length
          ? `<div class="ag-pc-audit-list">${audit.slice(0, 12).map((e) => `<div class="ag-pc-audit-row">`
            + `<span class="ag-pc-audit-status is-${esc(e.status === 'ok' || e.status === 'allowed' ? 'ok' : (e.blocked ? 'blocked' : 'info'))}">${esc(e.status)}</span>`
            + `<span><strong>${esc(e.action || e.event)}</strong> · ${esc(e.permission || e.mode || '-')}${e.textLength != null ? ` · [${esc(e.textLength)} car. masqués]` : ''}${e.reason ? ` · ${esc(e.reason)}` : ''}</span>`
            + `</div>`).join('')}</div>`
          : `<div class="ag-note">Aucune entrée enregistrée.</div>`)
        + `</details>`;

      body.innerHTML =
        fsBanner
        + pendingHtml
        + `<label class="ag-field">Fenêtre cible autorisée<select id="agPcWinSel">`
        + wins.map((w) => {
          const dim = w.rect ? ` · ${w.rect.width}×${w.rect.height}` : '';
          const rJson = w.rect ? JSON.stringify(w.rect) : '';
          return `<option value="${esc(w.hwnd)}" data-pid="${esc(w.pid || '')}" data-proc="${esc(w.processName || '')}" data-title="${esc(w.title || '')}" data-rect="${esc(rJson)}">${esc(w.title || w.processName || `HWND ${w.hwnd}`)} (${esc(w.processName || `PID ${w.pid}`)}${esc(dim)})</option>`;
        }).join('')
        + `</select></label>`
        + `<div class="ag-inline-2">`
        + `<label class="ag-field">Mode de contrôle<select id="agPcModeSel">`
        + `<option value="observation" ${!desktopGrant?.mode || desktopGrant?.mode === 'observation' ? 'selected' : ''}>Observation (captures / lecture seule)</option>`
        + `<option value="confirm" ${desktopGrant?.mode === 'confirm' ? 'selected' : ''}>Demande avant chaque action</option>`
        + `<option value="session" ${desktopGrant?.mode === 'session' ? 'selected' : ''}>Session bornée (autorisation explicite)</option>`
        + `</select></label>`
        + `<label class="ag-field">Durée<select id="agPcDurSel"><option value="1">1 minute</option><option value="5" selected>5 minutes</option><option value="15">15 minutes</option></select></label>`
        + `</div>`
        + `<div class="ag-pc-perms-row">`
        + `<label class="ag-check"><input type="checkbox" id="agPcShotsChk" checked /> Captures</label>`
        + `<label class="ag-check"><input type="checkbox" id="agPcInputChk" /> Clavier / souris</label>`
        + `<label class="ag-check"><input type="checkbox" id="agPcClipChk" /> Presse-papiers</label>`
        + `</div>`
        + `<details class="ag-pc-zone-details"><summary>Zone bornée optionnelle (pixels écran)</summary>`
        + `<div class="ag-pc-zone-grid">`
        + `<input type="number" id="agPcZoneX" placeholder="X" aria-label="Zone X" />`
        + `<input type="number" id="agPcZoneY" placeholder="Y" aria-label="Zone Y" />`
        + `<input type="number" id="agPcZoneW" placeholder="Largeur" aria-label="Zone Largeur" />`
        + `<input type="number" id="agPcZoneH" placeholder="Hauteur" aria-label="Zone Hauteur" />`
        + `</div>`
        + `<button type="button" class="ag-link-btn" id="agPcFillZoneBtn">Reprendre les bornes de la fenêtre</button>`
        + `</details>`
        + auditHtml
        + `<div class="ag-err" id="agPcGrantErr" role="alert"></div>`;

      const modeSel = body.querySelector('#agPcModeSel');
      const shotsChk = body.querySelector('#agPcShotsChk');
      const inputChk = body.querySelector('#agPcInputChk');
      const clipChk = body.querySelector('#agPcClipChk');
      const syncModeChecks = () => {
        const m = modeSel.value;
        if (m === 'observation') {
          shotsChk.checked = true; shotsChk.disabled = false;
          inputChk.checked = false; inputChk.disabled = true;
          clipChk.checked = false; clipChk.disabled = true;
        } else if (m === 'confirm') {
          shotsChk.checked = desktopGrant?.mode === 'confirm' ? Boolean(desktopGrant.shots) : true; shotsChk.disabled = false;
          inputChk.checked = true; inputChk.disabled = true;
          clipChk.checked = desktopGrant?.mode === 'confirm' ? Boolean(desktopGrant.allowClipboard) : false; clipChk.disabled = false;
        } else {
          shotsChk.disabled = false;
          shotsChk.checked = desktopGrant?.mode === 'session' ? Boolean(desktopGrant.shots) : true;
          inputChk.disabled = false;
          inputChk.checked = desktopGrant?.mode === 'session' ? Boolean(desktopGrant.allowInput) : true;
          clipChk.disabled = false;
          clipChk.checked = desktopGrant?.mode === 'session' ? Boolean(desktopGrant.allowClipboard) : false;
        }
      };
      modeSel.onchange = syncModeChecks;
      syncModeChecks();
      if (desktopGrant?.zone) {
        body.querySelector('#agPcZoneX').value = desktopGrant.zone.x;
        body.querySelector('#agPcZoneY').value = desktopGrant.zone.y;
        body.querySelector('#agPcZoneW').value = desktopGrant.zone.width;
        body.querySelector('#agPcZoneH').value = desktopGrant.zone.height;
      }

      body.querySelector('#agPcFillZoneBtn').onclick = () => {
        const opt = body.querySelector('#agPcWinSel')?.selectedOptions?.[0];
        try {
          const r = JSON.parse(opt?.dataset?.rect || 'null');
          if (!r) return;
          body.querySelector('#agPcZoneX').value = r.x;
          body.querySelector('#agPcZoneY').value = r.y;
          body.querySelector('#agPcZoneW').value = r.width;
          body.querySelector('#agPcZoneH').value = r.height;
        } catch {}
      };

      body.querySelectorAll('[data-pc-approve],[data-pc-deny]').forEach((btn) => {
        btn.onclick = async () => {
          const op = btn.dataset.pcApprove ? 'approve' : 'deny';
          const id = btn.dataset.pcApprove || btn.dataset.pcDeny;
          btn.disabled = true;
          try {
            await api('/api/desktop-access', { op, id });
            dlg.close();
            await openDesktopWindowGrantPicker(onGranted);
          } catch (err) {
            btn.disabled = false;
            const errEl = body.querySelector('#agPcGrantErr');
            if (errEl) errEl.textContent = err.message || 'Impossible de traiter cette approbation.';
          }
        };
      });

      confirmBtn.disabled = false;
      confirmBtn.onclick = async () => {
        const sel = body.querySelector('#agPcWinSel');
        const opt = sel?.selectedOptions?.[0];
        const hwnd = Number(sel?.value) || undefined;
        const pid = Number(opt?.dataset?.pid) || undefined;
        const processName = opt?.dataset?.proc || undefined;
        const windowTitle = opt?.dataset?.title || undefined;
        const minutes = Number(body.querySelector('#agPcDurSel')?.value) || 5;
        const mode = modeSel.value;
        const allowInput = mode === 'observation' ? false : (mode === 'confirm' ? true : inputChk.checked);
        const allowClipboard = mode === 'observation' ? false : clipChk.checked;
        const shots = shotsChk.checked;
        const zx = body.querySelector('#agPcZoneX')?.value;
        const zy = body.querySelector('#agPcZoneY')?.value;
        const zw = body.querySelector('#agPcZoneW')?.value;
        const zh = body.querySelector('#agPcZoneH')?.value;
        const hasAnyZone = [zx, zy, zw, zh].some((v) => String(v ?? '').trim() !== '');
        const zone = hasAnyZone ? { x: Number(zx), y: Number(zy), width: Number(zw), height: Number(zh) } : null;
        confirmBtn.disabled = true;
        try {
          await api('/api/desktop-access', { op: 'allow', hwnd, pid, processName, windowTitle, minutes, mode, allowInput, allowClipboard, shots, zone });
          const stRes = await api('/api/agents', { op: 'pc_status' });
          if (stRes?.desktopGrant) desktopGrant = stRes.desktopGrant;
          dlg.close();
          renderAgentsTab();
          flash?.(`Fenêtre autorisée (${modeLabel(mode)}).`);
          onGranted?.();
        } catch (err) {
          const errEl = body.querySelector('#agPcGrantErr');
          if (errEl) errEl.textContent = err.message || 'Impossible d’autoriser cette fenêtre.';
        } finally {
          confirmBtn.disabled = false;
        }
      };
    } catch (err) {
      body.innerHTML = `<div class="ag-alert-err">${esc(err.message || 'Bureau Windows désactivé dans les réglages.')}</div>`;
    }
  }

  function formatStarterLines(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return list.map((q) => `${q.label} | ${q.task}`).join('\n');
  }

  function parseStarterLines(raw) {
    return String(raw || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.indexOf('|');
        if (idx < 0) return { label: line.slice(0, 40), task: line };
        return { label: line.slice(0, idx).trim(), task: line.slice(idx + 1).trim() };
      })
      .filter((x) => x.label && x.task)
      .slice(0, 4);
  }

  function ensureEditorModal() {
    let dlg = document.getElementById('agEditorDialog');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'agEditorDialog';
    dlg.className = 'ag-modal';
    dlg.setAttribute('aria-labelledby', 'agModalTitle');
    dlg.innerHTML =
      `<div class="ag-modal-head"><h3 id="agModalTitle">Nouvel agent</h3><button type="button" class="ag-modal-close" id="agModalClose" aria-label="Fermer">✕</button></div>`
      + `<div class="ag-modal-tabs" role="tablist" aria-label="Étapes de configuration">`
      + `<button type="button" role="tab" id="agStepTab0" aria-controls="agModalBody" aria-selected="true" data-ag-step="0" class="on">1. Identité</button>`
      + `<button type="button" role="tab" id="agStepTab1" aria-controls="agModalBody" aria-selected="false" tabindex="-1" data-ag-step="1">2. Modèle &amp; Prompt</button>`
      + `<button type="button" role="tab" id="agStepTab2" aria-controls="agModalBody" aria-selected="false" tabindex="-1" data-ag-step="2">3. Autorisations</button>`
      + `</div>`
      + `<div class="ag-modal-body" id="agModalBody"></div>`
      + `<div class="ag-modal-foot">`
      + `<button type="button" class="btn ghost sm" id="agCancelBtn">Annuler</button>`
      + `<div class="ag-modal-foot-right">`
      + `<button type="button" class="btn ghost sm" id="agResetBtn" hidden>Réinitialiser</button>`
      + `<button type="button" class="btn ghost sm" id="agPrevBtn">Précédent</button>`
      + `<button type="button" class="btn ghost sm" id="agNextBtn">Suivant</button>`
      + `<button type="button" class="btn sm" id="agSaveBtn">Enregistrer</button>`
      + `</div></div>`;
    document.body.append(dlg);
    dlg.querySelector('#agModalClose').onclick = () => dlg.close();
    dlg.querySelector('#agCancelBtn').onclick = () => dlg.close();
    return dlg;
  }

  function openAgentEditor(agentOrNull, templateSeed = null) {
    const dlg = ensureEditorModal();
    const isEdit = Boolean(agentOrNull && agentOrNull.id);
    const seed = templateSeed ? structuredClone(templateSeed) : null;
    const draft = isEdit
      ? structuredClone(agentOrNull)
      : {
          id: '',
          builtin: false,
          name: seed?.name || '',
          description: seed?.description || '',
          icon: seed?.icon || randomPixelIcon(),
          model: null,
          routingProfile: seed?.routingProfile || 'auto',
          prompt: seed?.prompt || '',
          outputContract: seed?.outputContract || 'Compte rendu factuel avec preuves observables, fichiers concernés et limites restantes.',
          starterTasks: Array.isArray(seed?.starterTasks) ? seed.starterTasks : [],
          enabled: true,
          permissions: seed?.permissions
            ? structuredClone(seed.permissions)
            : { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' },
        };
    let step = 0;
    let showGallery = false;
    let errText = '';

    dlg.querySelector('#agModalTitle').textContent = isEdit
      ? `Configurer · ${draft.name}`
      : (seed ? `Nouvel agent · ${seed.name}` : 'Nouvel agent');
    const resetBtn = dlg.querySelector('#agResetBtn');
    resetBtn.hidden = !draft.builtin;
    resetBtn.onclick = async () => {
      try {
        await api('/api/agents', { op: 'reset', id: draft.id });
        dlg.close();
        await loadAgentsTab(true);
        flash?.(`${draft.name} réinitialisé.`);
      } catch (e) { errText = e.message; renderStep(); }
    };

    const body = dlg.querySelector('#agModalBody');
    const prevBtn = dlg.querySelector('#agPrevBtn');
    const nextBtn = dlg.querySelector('#agNextBtn');
    const saveBtn = dlg.querySelector('#agSaveBtn');

    function renderStep() {
      dlg.querySelectorAll('[data-ag-step]').forEach((b) => {
        const on = Number(b.dataset.agStep) === step;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
      });
      prevBtn.disabled = step === 0;
      nextBtn.hidden = step === 2;
      saveBtn.hidden = !isEdit && step < 2 && !draft.name.trim();

      if (step === 0) {
        const tplPicker = !isEdit && roleTemplates.length
          ? `<div class="ag-field">Pré-remplir depuis un modèle de rôle`
            + `<div class="ag-modal-tpls">`
            + roleTemplates.map((t, i) => `<button type="button" class="ag-quick-chip" data-modal-tpl="${i}">${esc(t.name)}</button>`).join('')
            + `</div></div>`
          : '';
        body.innerHTML =
          tplPicker
          + `<label class="ag-field">Nom *<input type="text" id="agNameIn" maxlength="64" value="${esc(draft.name)}" placeholder="Ex. Architecte API" /></label>`
          + `<label class="ag-field">Description courte<textarea id="agDescIn" rows="2" maxlength="260" placeholder="Rôle et périmètre précis de cet agent…">${esc(draft.description)}</textarea></label>`
          + `<div class="ag-field">Icône<div class="ag-icon-row">`
          + `<div class="ag-icon-preview" id="agIconPreview">${renderAvatarHtml(draft.icon)}</div>`
          + `<button type="button" class="btn ghost sm" id="agRandIconBtn">Aléatoire</button>`
          + `<button type="button" class="btn ghost sm" id="agGalBtn">Galerie</button>`
          + `<button type="button" class="btn ghost sm" id="agFileBtn">Importer image</button>`
          + `<input type="file" id="agFileIconIn" accept="image/png,image/jpeg,image/webp,image/gif" tabindex="-1" hidden />`
          + `</div>`
          + (showGallery
            ? `<div class="ag-gallery">${gallery.map((g, i) => `<button type="button" data-ag-gal="${i}" title="${esc(g.label || '')}" class="${draft.icon?.seed === g.seed && draft.icon?.type === 'pixel' ? 'on' : ''}">${pixelSvg(g)}</button>`).join('')}</div>`
            : '')
          + `</div>`
          + `<div class="ag-err" role="alert">${esc(errText)}</div>`;

        body.querySelectorAll('[data-modal-tpl]').forEach((btn) => {
          btn.onclick = () => {
            const tpl = roleTemplates[Number(btn.dataset.modalTpl)];
            if (!tpl) return;
            draft.name = tpl.name;
            draft.description = tpl.description;
            draft.icon = structuredClone(tpl.icon);
            draft.routingProfile = tpl.routingProfile || 'auto';
            draft.prompt = tpl.prompt || '';
            draft.outputContract = tpl.outputContract || draft.outputContract;
            draft.starterTasks = structuredClone(tpl.starterTasks || []);
            draft.permissions = structuredClone(tpl.permissions);
            errText = '';
            renderStep();
          };
        });
        body.querySelector('#agNameIn').oninput = (e) => {
          draft.name = e.target.value;
          saveBtn.hidden = !isEdit && step < 2 && !draft.name.trim();
        };
        body.querySelector('#agDescIn').oninput = (e) => { draft.description = e.target.value; };
        body.querySelector('#agRandIconBtn').onclick = () => { draft.icon = randomPixelIcon(); renderStep(); };
        body.querySelector('#agGalBtn').onclick = () => { showGallery = !showGallery; renderStep(); };
        body.querySelector('#agFileBtn').onclick = () => { body.querySelector('#agFileIconIn').click(); };
        body.querySelector('#agFileIconIn').onchange = async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            draft.icon = await importSafeIcon(file);
            errText = '';
            showGallery = false;
          } catch (err) {
            errText = err.message;
          }
          renderStep();
        };
        body.querySelectorAll('[data-ag-gal]').forEach((btn) => {
          btn.onclick = () => {
            const g = gallery[Number(btn.dataset.agGal)];
            if (g) draft.icon = { type: 'pixel', seed: g.seed, color: g.color, bg: g.bg };
            renderStep();
          };
        });
      } else if (step === 1) {
        const cat = modelCatalogList();
        const ready = isReady() && cat.length > 0;
        const options = [`<option value="">Auto (recommandé selon le rôle)</option>`]
          .concat(cat.map((m) => `<option value="${esc(m.id)}" ${draft.model === m.id ? 'selected' : ''}>${esc(m.name || m.id)}${m.provider ? ` · ${esc(m.provider)}` : ''}</option>`));
        if (draft.model && !cat.some((m) => m.id === draft.model)) {
          options.push(`<option value="${esc(draft.model)}" selected>${esc(draft.model)} (enregistré)</option>`);
        }
        const curLen = String(draft.prompt || '').length;
        body.innerHTML =
          `<div class="ag-inline-2">`
          + `<label class="ag-field">Modèle assigné<select id="agModelSel">${options.join('')}</select></label>`
          + `<label class="ag-field">Profil de routage<select id="agProfileSel">`
          + [['auto', 'Auto'], ['quality', 'Qualité'], ['fast', 'Rapide'], ['eco', 'Éco'], ['security', 'Sécurité'], ['refactor', 'Refactorisation']]
            .map(([v, l]) => `<option value="${v}" ${draft.routingProfile === v ? 'selected' : ''}>${l}</option>`).join('')
          + `</select></label>`
          + `</div>`
          + (!ready ? `<div class="ag-note">Catalogue en direct non chargé : le choix « Auto » sélectionnera le meilleur modèle disponible dès la connexion.</div>` : '')
          + `<div class="ag-field">`
          + `<div class="ag-label-row"><span>Instructions système (prompt v2)</span><span class="ag-char-count" id="agPromptCount">${curLen} / ${maxPromptLen}</span></div>`
          + `<textarea id="agPromptIn" rows="7" maxlength="${maxPromptLen}" placeholder="Décris le rôle, la méthode, les vérifications exigées et les limites…">${esc(draft.prompt)}</textarea>`
          + (draft.builtin && draft.defaultPrompt ? `<div class="ag-prompt-tools"><button type="button" class="ag-link-btn" id="agRestorePromptBtn">Restaurer le prompt par défaut</button></div>` : '')
          + `</div>`
          + `<label class="ag-field">Contrat de sortie (preuves et structure attendues)<textarea id="agContractIn" rows="2" maxlength="400" placeholder="Ex. Fichiers modifiés, commandes lancées avec code retour et verdict final.">${esc(draft.outputContract || '')}</textarea></label>`
          + `<label class="ag-field">Missions rapides (jusqu’à 4, une par ligne : <code>Titre court | Consigne complète</code>)<textarea id="agStartersIn" rows="3" placeholder="Audit rapide | Analyse ce module et liste les 3 risques principaux.">${esc(formatStarterLines(draft.starterTasks))}</textarea></label>`
          + `<div class="ag-err" role="alert">${esc(errText)}</div>`;
        body.querySelector('#agModelSel').onchange = (e) => { draft.model = e.target.value || null; };
        body.querySelector('#agProfileSel').onchange = (e) => { draft.routingProfile = e.target.value; };
        const pIn = body.querySelector('#agPromptIn');
        const pCnt = body.querySelector('#agPromptCount');
        pIn.oninput = (e) => {
          draft.prompt = e.target.value;
          pCnt.textContent = `${draft.prompt.length} / ${maxPromptLen}`;
        };
        body.querySelector('#agContractIn').oninput = (e) => { draft.outputContract = e.target.value; };
        body.querySelector('#agStartersIn').oninput = (e) => { draft.starterTasks = parseStarterLines(e.target.value); };
        const restoreBtn = body.querySelector('#agRestorePromptBtn');
        if (restoreBtn) {
          restoreBtn.onclick = () => {
            draft.prompt = draft.defaultPrompt;
            if (draft.defaultOutputContract) draft.outputContract = draft.defaultOutputContract;
            pIn.value = draft.prompt;
            const cIn = body.querySelector('#agContractIn');
            if (cIn && draft.defaultOutputContract) cIn.value = draft.outputContract;
            pCnt.textContent = `${draft.prompt.length} / ${maxPromptLen}`;
          };
        }
      } else {
        const p = draft.permissions;
        const cap = computeCapDetails(draft);
        const toggleRow = (key, title, desc) =>
          `<div class="ag-perm-row"><span><strong>${title}</strong><small>${desc}</small></span>`
          + `<label class="switch"><input type="checkbox" data-ag-perm="${key}" aria-label="${esc(title)}" ${p[key] ? 'checked' : ''} /><span class="slider"></span></label></div>`;
        const warnNoRead = !p.readFiles && (p.writeFiles || p.runCommands);
        const needsPcGrant = p.pcAccess === 'autonomous' || p.pcAccess === 'assisted';
        body.innerHTML =
          `<div class="ag-perm-grid">`
          + toggleRow('readFiles', 'Lire les fichiers du projet', 'Exploration et lecture seule dans le dossier confirmé.')
          + toggleRow('writeFiles', 'Modifier les fichiers (+ Undo)', 'Écritures atomiques annulables à tout moment via /undo.')
          + toggleRow('runCommands', 'Exécuter des commandes terminal', 'Scripts, tests et builds bornés dans le workspace.')
          + toggleRow('webSearch', 'Recherche Web', 'Sources récentes en ligne et documentation à jour.')
          + `</div>`
          + `<label class="ag-field">Contrôle PC (Bureau Windows)<select id="agPcSel">`
          + [['none', 'Désactivé'], ['observe', 'Observation seule (captures, fenêtres, UIA)'], ['assisted', 'Assisté (accord sur fenêtre cible)'], ['autonomous', 'Autonome sur fenêtre autorisée']]
            .map(([v, l]) => `<option value="${v}" ${p.pcAccess === v ? 'selected' : ''}>${l}</option>`).join('')
          + `</select></label>`
          + (needsPcGrant
            ? `<div class="ag-pc-grant-inline">`
              + `<div><strong>${desktopGrant?.active ? `Fenêtre active : PID ${esc(desktopGrant.pid)} (${formatRemaining(desktopGrant.remainingSec)})` : 'Aucune fenêtre Windows autorisée'}</strong>`
              + `<small>${p.pcAccess === 'autonomous' ? 'Requis avant tout lancement autonome.' : 'Permet de cibler une fenêtre applicative précise.'}</small></div>`
              + `<button type="button" class="btn ghost sm" id="agModalPickWinBtn">${desktopGrant?.active ? 'Changer / Révoquer' : 'Autoriser une fenêtre…'}</button>`
              + `</div>`
            : '')
          + (warnNoRead ? `<div class="ag-alert-warn">Attention : lecture désactivée — l’agent ne pourra pas inspecter le code avant d’agir.</div>` : '')
          + (cap.capped ? `<div class="ag-alert-warn">Plafond actif : ${esc(cap.reasons.join(' · '))}. Les droits demandés seront bornés à l’exécution.</div>` : '')
          + `<div class="ag-err" role="alert">${esc(errText)}</div>`;
        body.querySelectorAll('[data-ag-perm]').forEach((chk) => {
          chk.onchange = () => { draft.permissions[chk.dataset.agPerm] = chk.checked; renderStep(); };
        });
        body.querySelector('#agPcSel').onchange = (e) => { draft.permissions.pcAccess = e.target.value; renderStep(); };
        const pickWinBtn = body.querySelector('#agModalPickWinBtn');
        if (pickWinBtn) pickWinBtn.onclick = () => openDesktopWindowGrantPicker(() => renderStep());
      }
    }

    const tabBtns = [...dlg.querySelectorAll('[data-ag-step]')];
    tabBtns.forEach((btn, idx) => {
      btn.onclick = () => { step = Number(btn.dataset.agStep); errText = ''; renderStep(); };
      btn.onkeydown = (ev) => {
        if (ev.key === 'ArrowRight') { ev.preventDefault(); const n = tabBtns[(idx + 1) % tabBtns.length]; step = Number(n.dataset.agStep); renderStep(); n.focus(); }
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); const n = tabBtns[(idx - 1 + tabBtns.length) % tabBtns.length]; step = Number(n.dataset.agStep); renderStep(); n.focus(); }
      };
    });
    prevBtn.onclick = () => { if (step > 0) { step--; errText = ''; renderStep(); } };
    nextBtn.onclick = () => {
      if (step === 0 && !draft.name.trim()) { errText = 'Le nom est obligatoire.'; renderStep(); return; }
      errText = '';
      step = Math.min(2, step + 1);
      renderStep();
    };
    saveBtn.onclick = async () => {
      if (!draft.name.trim()) { step = 0; errText = 'Le nom est obligatoire.'; renderStep(); return; }
      saveBtn.disabled = true;
      try {
        await api('/api/agents', { op: 'save', agent: draft });
        dlg.close();
        await loadAgentsTab(true);
        flash?.(`Agent « ${draft.name} » enregistré.`);
      } catch (e) {
        errText = e.message || 'Échec de l’enregistrement';
        renderStep();
      } finally {
        saveBtn.disabled = false;
      }
    };
    renderStep();
    if (!dlg.open) dlg.showModal();
  }

  function openRunModal(agent, prefillTask = '') {
    let dlg = document.getElementById('agRunDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'agRunDialog';
      dlg.className = 'ag-modal';
      dlg.setAttribute('aria-labelledby', 'agRunTitle');
      dlg.innerHTML =
        `<div class="ag-modal-head"><h3 id="agRunTitle">Lancer un agent</h3><button type="button" class="ag-modal-close" id="agRunClose" aria-label="Fermer">✕</button></div>`
        + `<div class="ag-modal-body">`
        + `<div id="agRunMeta" class="ag-note"></div>`
        + `<div id="agRunPcGate" class="ag-pc-grant-inline" hidden></div>`
        + `<div id="agRunOrchWrap" class="ag-orch-wrap" hidden>`
        + `<label class="ag-orch-check"><input type="checkbox" id="agRunOrchChk" checked /><span><strong>Pipeline multi-agent vérifié</strong><small>Orchestre planifie les vagues, délègue aux spécialistes actifs, lance la revue (avec 1 passe de réparation si besoin) puis synthétise.</small></span></label>`
        + `</div>`
        + `<div id="agRunQuickWrap" class="ag-quick-prompts"></div>`
        + `<label class="ag-field">Mission à confier<textarea id="agRunTask" rows="4" placeholder="Décris précisément l’objectif, les fichiers visés et le résultat attendu…"></textarea></label>`
        + `<label class="ag-stay-check"><input type="checkbox" id="agStayHereChk" checked /><span>Suivre la progression en direct dans l’onglet Agents</span></label>`
        + `<details class="ag-prompt-preview"><summary>Inspecter le prompt système &amp; contrat de sortie</summary><pre id="agRunPromptPreview"></pre></details>`
        + `<div id="agRunErr" class="ag-err" role="alert"></div>`
        + `</div>`
        + `<div class="ag-modal-foot"><button type="button" class="btn ghost sm" id="agRunCancel">Annuler</button><button type="button" class="btn sm" id="agRunSubmit">Lancer la mission</button></div>`;
      document.body.append(dlg);
      dlg.querySelector('#agRunClose').onclick = () => dlg.close();
      dlg.querySelector('#agRunCancel').onclick = () => dlg.close();
    }
    const md = modelDisplay(agent);
    const wsRoot = typeof wsConfirmedRoot === 'function' ? (wsConfirmedRoot() || '') : '';
    const cap = computeCapDetails(agent);
    const eff = cap.effective;
    const permText = [
      eff.readFiles ? 'Lecture' : null,
      eff.writeFiles ? 'Écriture+Undo' : null,
      eff.runCommands ? 'Terminal' : null,
      eff.webSearch ? 'Web' : null,
      eff.pcAccess && eff.pcAccess !== 'none' ? `PC:${eff.pcAccess}` : null,
    ].filter(Boolean).join(' · ') || 'Analyse sans outil local';
    dlg.querySelector('#agRunTitle').textContent = `Lancer · ${agent.name}`;
    dlg.querySelector('#agRunMeta').textContent =
      `Modèle : ${md.label} · Droits effectifs : ${permText} · Projet : ${wsRoot || 'aucun confirmé'}`
      + (cap.capped ? ` (${cap.reasons.join(', ')})` : '');

    const pcGate = dlg.querySelector('#agRunPcGate');
    const syncPcGate = () => {
      if (agent.permissions?.pcAccess === 'autonomous' && (!desktopGrant?.active || !desktopGrant?.allowInput)) {
        pcGate.hidden = false;
        pcGate.innerHTML =
          `<div><strong>Fenêtre cible requise pour le mode PC autonome</strong><small>Autorise la fenêtre applicative avant de lancer cet agent.</small></div>`
          + `<button type="button" class="btn sm" id="agRunGrantBtn">Autoriser une fenêtre…</button>`;
        pcGate.querySelector('#agRunGrantBtn').onclick = () => openDesktopWindowGrantPicker(syncPcGate);
      } else {
        pcGate.hidden = true;
        pcGate.innerHTML = '';
      }
    };
    syncPcGate();

    const orchWrap = dlg.querySelector('#agRunOrchWrap');
    const orchChk = dlg.querySelector('#agRunOrchChk');
    const isOrch = agent.id === 'orchestre';
    const autoAuthorized = false; // L'exécution Orchestre du panneau est encore gardée côté serveur (main.mjs) ; utilise fs_team MCP pour l'auto.
    orchWrap.hidden = !isOrch;
    orchChk.checked = isOrch && autoAuthorized;
    orchChk.disabled = isOrch && !autoAuthorized;
    const submitBtn = dlg.querySelector('#agRunSubmit');
    if (submitBtn) {
      submitBtn.disabled = isOrch && !autoAuthorized;
      submitBtn.textContent = isOrch && !autoAuthorized ? 'Délégation auto indisponible' : 'Lancer la mission';
    }
    const orchSmall = orchWrap.querySelector('small');
    if (orchSmall && isOrch && !autoAuthorized) {
      orchSmall.textContent = 'Indisponible faute d’autorisation France Student confirmée. Utilise « Missions manuelles » pour copier les briefs et importer les réponses.';
    }

    const quickWrap = dlg.querySelector('#agRunQuickWrap');
    const presets = getStarterTasks(agent);
    const ta = dlg.querySelector('#agRunTask');
    quickWrap.innerHTML = presets.length
      ? presets.map((q, i) => `<button type="button" class="ag-quick-chip" data-quick-idx="${i}">${esc(q.label)}</button>`).join('')
      : '';
    quickWrap.querySelectorAll('[data-quick-idx]').forEach((btn) => {
      btn.onclick = () => {
        const q = presets[Number(btn.dataset.quickIdx)];
        if (q) { ta.value = q.task; ta.focus(); }
      };
    });
    const contractLine = agent.outputContract ? `\n\n[CONTRAT DE SORTIE]\n${agent.outputContract}` : '';
    dlg.querySelector('#agRunPromptPreview').textContent = (agent.prompt || agent.description || '(aucun prompt défini)') + contractLine;

    const err = dlg.querySelector('#agRunErr');
    ta.value = prefillTask || '';
    err.textContent = '';
    const submit = dlg.querySelector('#agRunSubmit');
    submit.onclick = async () => {
      const task = ta.value.trim();
      if (!task) { err.textContent = 'Indique une tâche à exécuter.'; ta.focus(); return; }
      submit.disabled = true;
      try {
        const res = await api('/api/agents', {
          op: 'run',
          id: agent.id,
          task,
          orchestrate: agent.id === 'orchestre' ? Boolean(orchChk.checked) : false,
          workspaceRoot: wsRoot,
        });
        if (!res?.ok) throw new Error(res?.error || 'Lancement refusé');
        const stayHere = Boolean(dlg.querySelector('#agStayHereChk')?.checked);
        dlg.close();
        flash?.(res.orchestrated
          ? `Mission multi-agent lancée (${res.jobId})`
          : `${agent.name} lancé (${res.jobId})${res.cappedByGlobal ? ' · droits plafonnés' : ''}`);
        activeAgents.add(agent.id);
        await loadAgentsTab(true);
        if (!stayHere && typeof switchTab === 'function') switchTab('dash');
        if (typeof poll === 'function') void poll();
      } catch (e) {
        err.textContent = e.message || 'Impossible de lancer cet agent';
      } finally {
        submit.disabled = false;
      }
    };
    if (!dlg.open) dlg.showModal();
    ta.focus();
  }

  const copyResetTimers = new WeakMap();
  function flashCopyBtn(btn, label = '✓ Copié', ms = 1500) {
    if (!btn) return;
    if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
    btn.textContent = label;
    btn.classList.add('is-copied');
    clearTimeout(copyResetTimers.get(btn));
    copyResetTimers.set(btn, setTimeout(() => {
      btn.textContent = btn.dataset.origLabel || btn.textContent;
      btn.classList.remove('is-copied');
    }, ms));
  }
  async function withBtnLock(btn, work) {
    if (!btn) return work();
    if (btn.disabled) return;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    try { return await work(); }
    finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }

  function bindDelegatedEvents() {
    const root = document.getElementById('tab-agents');
    if (!root || root.dataset.bound === '1') return;
    root.dataset.bound = '1';

    root.addEventListener('toggle', (ev) => {
      if (ev.target.id === 'agManualDetails') manualExpanded = Boolean(ev.target.open);
    }, true);

    root.addEventListener('input', (ev) => {
      if (ev.target.id === 'agSearchIn') {
        searchQuery = ev.target.value || '';
        renderAgentsTab({ preserveSearchFocus: true });
      }
    });

    root.addEventListener('click', async (ev) => {
      if (ev.target.closest('#agRetryLoadBtn')) { await loadAgentsTab(true); return; }
      if (ev.target.closest('#agPcStopBtn')) {
        try {
          const res = await api('/api/agents', { op: 'pc_stop' });
          if (res?.desktopGrant) desktopGrant = res.desktopGrant;
          renderAgentsTab();
          flash?.('Contrôle PC arrêté immédiatement.');
        } catch (err) { flash?.(err.message, 'toast', true); }
        return;
      }
      if (ev.target.closest('#agNewBtn') || ev.target.closest('[data-ag-open-new]')) {
        openAgentEditor(null);
        return;
      }
      if (ev.target.closest('#agQuickOrchestrateBtn')) {
        openManualCreateModal('');
        return;
      }
      if (ev.target.closest('#agManualNewBtn')) {
        openManualCreateModal('');
        return;
      }
      const mmRefreshBtn = ev.target.closest('#agManualRefreshBtn');
      if (mmRefreshBtn) {
        await withBtnLock(mmRefreshBtn, () => loadManualMissions());
        return;
      }
      const mmCancelBtn = ev.target.closest('[data-mm-cancel]');
      const mmCancel = mmCancelBtn?.dataset.mmCancel;
      if (mmCancel) {
        await withBtnLock(mmCancelBtn, async () => {
          try {
            await api('/api/agents', { op: 'manual_mission_cancel', missionId: mmCancel });
            await loadManualMissions();
            flash?.('Mission manuelle annulée (historique conservé).');
          } catch (err) { flash?.(err.message, 'toast', true); }
        });
        return;
      }
      const mmBriefBtn = ev.target.closest('[data-mm-brief]');
      const mmBrief = mmBriefBtn?.dataset.mmBrief;
      if (mmBrief) {
        const [missionId, stepId] = mmBrief.split('|');
        await withBtnLock(mmBriefBtn, async () => {
          try {
            const res = await api('/api/agents', { op: 'manual_mission_brief', missionId, stepId });
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(res.briefText);
            else {
              const ta = document.createElement('textarea');
              ta.value = res.briefText; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
            }
            flashCopyBtn(mmBriefBtn, '✓ Copié', 1500);
            flash?.(`Brief copié${res.handoffCount ? ` (${res.handoffCount} témoin(s) validé(s))` : ''}${res.unvalidatedUpstreamSkipped ? ` · ${res.unvalidatedUpstreamSkipped} import(s) non validé(s) ignoré(s)` : ''}.`);
            await loadManualMissions();
          } catch (err) { flash?.(err.message, 'toast', true); }
        });
        return;
      }
      const mmImport = ev.target.closest('[data-mm-import]')?.dataset.mmImport;
      if (mmImport) {
        const [missionId, stepId] = mmImport.split('|');
        openManualImportModal(missionId, stepId);
        return;
      }
      if (ev.target.closest('#agManualShowMoreBtn')) {
        window.__fsManualLimit = Math.max(8, window.__fsManualLimit || 8) + 25;
        renderAgentsTab();
        return;
      }
      const mmArchiveBtn = ev.target.closest('[data-mm-archive]');
      const mmArchive = mmArchiveBtn?.dataset.mmArchive;
      if (mmArchive) {
        await withBtnLock(mmArchiveBtn, async () => {
          try {
            await api('/api/agents', { op: 'manual_mission_archive', missionId: mmArchive });
            await loadManualMissions();
            flash?.('Mission archivée (conservée dans l’historique).');
          } catch (err) { flash?.(err.message, 'toast', true); }
        });
        return;
      }
      const mmAcceptBtn = ev.target.closest('[data-mm-accept]');
      const mmAccept = mmAcceptBtn?.dataset.mmAccept;
      if (mmAccept) {
        const [missionId, stepId] = mmAccept.split('|');
        await withBtnLock(mmAcceptBtn, async () => {
          try {
            await api('/api/agents', { op: 'manual_mission_review', missionId, stepId, verdict: 'accept' });
            await loadManualMissions();
            flash?.('Étape validée manuellement — témoin prêt pour la suite.');
          } catch (err) { flash?.(err.message, 'toast', true); }
        });
        return;
      }
      const mmViewBtn = ev.target.closest('[data-mm-view]');
      const mmView = mmViewBtn?.dataset.mmView;
      if (mmView) {
        const [missionId, stepId] = mmView.split('|');
        await withBtnLock(mmViewBtn, async () => {
          try {
            const res = await api('/api/agents', { op: 'manual_mission_step', missionId, stepId });
            if (res?.step) openManualViewModal(res.step);
          } catch (err) { flash?.(err.message, 'toast', true); }
        });
        return;
      }
      if (ev.target.closest('#agJumpPermBtn')) {
        if (typeof switchTab === 'function') switchTab('settings');
        return;
      }
      if (ev.target.closest('#agOpenDashLiveBtn')) {
        if (typeof switchTab === 'function') switchTab('dash');
        return;
      }
      if (ev.target.closest('#agToggleTplBtn') || ev.target.closest('#agShowTplEmptyBtn')) {
        showTemplatesBar = !showTemplatesBar;
        renderAgentsTab();
        return;
      }
      if (ev.target.closest('#agResetFilterBtn')) {
        filterMode = 'all';
        searchQuery = '';
        renderAgentsTab();
        return;
      }
      const filterBtn = ev.target.closest('[data-ag-filter]');
      if (filterBtn) {
        filterMode = filterBtn.dataset.agFilter || 'all';
        renderAgentsTab();
        return;
      }
      const tplBtn = ev.target.closest('[data-ag-tpl]');
      if (tplBtn) {
        const tpl = roleTemplates[Number(tplBtn.dataset.agTpl)];
        if (tpl) openAgentEditor(null, tpl);
        return;
      }
      const cancelJobId = ev.target.closest('[data-agent-cancel-job]')?.dataset.agentCancelJob;
      if (cancelJobId) {
        try {
          await api('/api/cancel', { id: cancelJobId });
          flash?.('Annulation demandée.');
          await loadAgentsTab(true);
          if (typeof poll === 'function') void poll();
        } catch (err) { flash?.(err.message, 'toast', true); }
        return;
      }
      const detailsButton = ev.target.closest('[data-agent-details]');
      if (detailsButton) {
        const id = detailsButton.dataset.agentDetails;
        if (expandedAgentIds.has(id)) expandedAgentIds.delete(id); else expandedAgentIds.add(id);
        renderAgentsTab();
        [...root.querySelectorAll('[data-agent-details]')].find((b) => b.dataset.agentDetails === id)?.focus();
        return;
      }
      const drawerId = ev.target.closest('[data-agent-run-drawer]')?.dataset.agentRunDrawer;
      if (drawerId) {
        if (expandedRunAgentIds.has(drawerId)) expandedRunAgentIds.delete(drawerId);
        else expandedRunAgentIds.add(drawerId);
        renderAgentsTab();
        return;
      }
      const quickBtn = ev.target.closest('[data-agent-quick]');
      if (quickBtn) {
        const a = agents.find((x) => x.id === quickBtn.dataset.agentQuick);
        const list = a ? getStarterTasks(a) : [];
        const q = list[Number(quickBtn.dataset.quickI)];
        if (a && a.enabled && q) openRunModal(a, q.task);
        return;
      }
      const editId = ev.target.closest('[data-agent-edit]')?.dataset.agentEdit;
      if (editId) { const a = agents.find((x) => x.id === editId); if (a) openAgentEditor(a); return; }
      const copyBriefId = ev.target.closest('[data-agent-copy-brief]')?.dataset.agentCopyBrief;
      if (copyBriefId) {
        const a = agents.find((x) => x.id === copyBriefId);
        if (a) {
          const text = [
            `Rôle : ${a.name} (${a.id})`,
            a.description ? `Mission : ${a.description}` : '',
            a.outputContract ? `Livrable attendu : ${a.outputContract}` : '',
            '',
            a.prompt || '',
          ].filter(Boolean).join('\n');
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
            else {
              const ta = document.createElement('textarea');
              ta.value = text;
              document.body.append(ta);
              ta.select();
              document.execCommand('copy');
              ta.remove();
            }
            const btn = ev.target.closest('[data-agent-copy-brief]');
            flashCopyBtn(btn, '✓ Copié', 1600);
            flash?.(`Brief de « ${a.name} » copié — prêt à coller dans France Student.`);
          } catch {
            flash?.('Copie impossible : sélectionnez le texte dans Configurer.', 'toast', true);
          }
        }
        return;
      }
      const runId = ev.target.closest('[data-agent-run]')?.dataset.agentRun;
      if (runId) { const a = agents.find((x) => x.id === runId); if (a) openRunModal(a); return; }
      const cloneBtn = ev.target.closest('[data-agent-clone]');
      const cloneId = cloneBtn?.dataset.agentClone;
      if (cloneId) {
        await withBtnLock(cloneBtn, async () => {
          try {
            const res = await api('/api/agents', { op: 'clone', id: cloneId });
            await loadAgentsTab(true);
            flash?.(`Agent « ${res?.agent?.name || cloneId} » créé.`);
          } catch (err) { flash?.(err.message, 'toast', true); }
        });
        return;
      }
      const resetId = ev.target.closest('[data-agent-reset]')?.dataset.agentReset;
      if (resetId) {
        const a = agents.find((x) => x.id === resetId);
        if (!a) return;
        const ok = typeof panelDecision === 'function'
          ? await panelDecision(`Réinitialiser « ${a.name} » ?`, 'Ses instructions et droits par défaut seront restaurés.')
          : confirm(`Réinitialiser « ${a.name} » ?`);
        if (!ok) return;
        try {
          await api('/api/agents', { op: 'reset', id: resetId });
          await loadAgentsTab(true);
          flash?.(`${a.name} réinitialisé.`);
        } catch (err) { flash?.(err.message, 'toast', true); }
        return;
      }
      const delId = ev.target.closest('[data-agent-del]')?.dataset.agentDel;
      if (delId) {
        const a = agents.find((x) => x.id === delId);
        if (!a) return;
        const ok = typeof panelDecision === 'function'
          ? await panelDecision(`Supprimer « ${a.name} » ?`, 'Cet agent personnalisé sera retiré de ce PC.')
          : confirm(`Supprimer « ${a.name} » ?`);
        if (!ok) return;
        try {
          await api('/api/agents', { op: 'delete', id: delId });
          await loadAgentsTab(true);
          flash?.(`Agent « ${a.name} » supprimé.`);
        } catch (err) { flash?.(err.message, 'toast', true); }
      }
    });

    root.addEventListener('change', async (ev) => {
      const toggle = ev.target.closest('[data-agent-toggle]');
      if (!toggle) return;
      const id = toggle.dataset.agentToggle;
      toggle.disabled = true;
      try {
        await api('/api/agents', { op: 'toggle', id, enabled: toggle.checked });
        const a = agents.find((x) => x.id === id);
        if (a) a.enabled = toggle.checked;
        renderAgentsTab();
      } catch (err) {
        toggle.checked = !toggle.checked;
        flash?.(err.message, 'toast', true);
      } finally {
        toggle.disabled = false;
      }
    });
  }

  window.loadAgentsTab = loadAgentsTab;
  window.syncAlwaysUseBar = syncTopAlwaysBar;
  window.syncAgentsFromState = syncAgentsFromState;

  function boot() {
    bindDelegatedEvents();
    void loadAgentsTab(false);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
