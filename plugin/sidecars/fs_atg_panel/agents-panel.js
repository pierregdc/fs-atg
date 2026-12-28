(() => {
  'use strict';

  const FALLBACK_GALLERY = [
    { type: 'pixel', seed: 101, color: '#f472b6', bg: '#2b1526', label: 'Orchestre' },
    { type: 'pixel', seed: 204, color: '#c4b5fd', bg: '#1e1c33', label: 'Code' },
    { type: 'pixel', seed: 307, color: '#fb7185', bg: '#2d1620', label: 'Vérificateur' },
    { type: 'pixel', seed: 412, color: '#38bdf8', bg: '#102430', label: 'Crash test' },
    { type: 'pixel', seed: 519, color: '#fda4af', bg: '#2a1a1f', label: 'Design' },
    { type: 'pixel', seed: 622, color: '#4ade80', bg: '#11261b', label: 'Ops' },
    { type: 'pixel', seed: 731, color: '#fbbf24', bg: '#2a2011', label: 'Éclair' },
    { type: 'pixel', seed: 845, color: '#818cf8', bg: '#191d36', label: 'Analyse' },
    { type: 'pixel', seed: 958, color: '#2dd4bf', bg: '#0f2524', label: 'Réseau' },
    { type: 'pixel', seed: 1063, color: '#a78bfa', bg: '#221a35', label: 'Mémoire' },
    { type: 'pixel', seed: 1179, color: '#f97316', bg: '#2c1c12', label: 'Turbo' },
    { type: 'pixel', seed: 1291, color: '#94a3b8', bg: '#1b222c', label: 'Neutre' },
  ];
  const PALETTES = [
    ['#f472b6', '#2b1526'], ['#c4b5fd', '#1e1c33'], ['#fb7185', '#2d1620'],
    ['#38bdf8', '#102430'], ['#fda4af', '#2a1a1f'], ['#4ade80', '#11261b'],
    ['#fbbf24', '#2a2011'], ['#818cf8', '#191d36'], ['#2dd4bf', '#0f2524'],
  ];
  const IMAGE_OK_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

  let agents = [];
  let gallery = [...FALLBACK_GALLERY];
  let pcProfile = null;
  let serverConn = false;
  let serverModelCount = 0;
  let loaded = false;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function pixelSvg(icon) {
    const seed = Math.abs(Math.round(Number(icon?.seed) || 101));
    const color = /^#[0-9a-f]{6}$/i.test(String(icon?.color || '')) ? icon.color : '#a78bfa';
    const bg = /^#[0-9a-f]{6}$/i.test(String(icon?.bg || '')) ? icon.bg : '#1e1c33';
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

  function isConnected() {
    const st = liveState();
    return Boolean((st?.hasKey && st?.modelAvailability?.available !== false) || serverConn || modelCatalogList().length > 0);
  }

  function effectiveModelCount() {
    return modelCatalogList().length || serverModelCount;
  }

  function modelDisplay(agent) {
    const cat = modelCatalogList();
    if (!isConnected() && !cat.length) return { label: 'Non configuré', pinned: false };
    if (!agent.model) return { label: 'Auto (meilleur modèle)', pinned: false };
    const hit = cat.find((m) => m.id === agent.model);
    return { label: hit?.name || agent.model, pinned: true };
  }

  function syncTopAlwaysBar() {
    const bar = document.getElementById('fsAlwaysUseBar');
    if (!bar) return;
    const autoOn = liveState()?.autoDelegate !== false;
    bar.classList.toggle('is-on', autoOn);
    const activeCnt = agents.filter((a) => a.enabled).length;
    const sub = bar.querySelector('#fsAlwaysSub');
    if (sub) {
      sub.textContent = autoOn
        ? (loaded
          ? `Chef d’orchestre · ${activeCnt} agent${activeCnt === 1 ? '' : 's'} actif${activeCnt === 1 ? '' : 's'}`
          : 'Chef d’orchestre actif')
        : 'Délégation manuelle uniquement (/fs)';
    }
    bar.querySelectorAll('[data-always-use]').forEach((btn) => {
      const wantOn = btn.dataset.alwaysUse === 'true';
      const active = wantOn === autoOn;
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  async function setAlwaysUse(on) {
    const bar = document.getElementById('fsAlwaysUseBar');
    bar?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await api('/api/settings', { autoDelegate: on });
      if (typeof S !== 'undefined' && S) S.autoDelegate = on;
      if (typeof renderAutoDelegate === 'function') renderAutoDelegate(true);
      syncTopAlwaysBar();
      flash?.(on ? 'Extension toujours utilisée (Auto orchestré)' : 'Extension à la demande uniquement');
    } catch (err) {
      flash?.(err.message || 'Impossible de modifier le réglage', 'toast', true);
    } finally {
      bar?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  }

  function mountAlwaysUseBar() {
    const dash = document.getElementById('tab-dash');
    if (!dash || document.getElementById('fsAlwaysUseBar')) return;
    const bar = document.createElement('div');
    bar.id = 'fsAlwaysUseBar';
    bar.className = 'fs-always-bar is-on';
    bar.innerHTML =
      `<div class="fs-always-left">`
      + `<span class="fs-always-dot" aria-hidden="true"></span>`
      + `<div class="fs-always-copy"><strong>Extension FSATG</strong><small id="fsAlwaysSub">Chef d’orchestre · 5 agents actifs</small></div>`
      + `</div>`
      + `<div class="fs-always-seg" role="group" aria-label="Utilisation automatique de l’extension">`
      + `<button type="button" data-always-use="true" class="on" aria-pressed="true">Toujours</button>`
      + `<button type="button" data-always-use="false" aria-pressed="false">Sur demande</button>`
      + `</div>`;
    bar.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-always-use]');
      if (!btn) return;
      void setAlwaysUse(btn.dataset.alwaysUse === 'true');
    });
    dash.prepend(bar);
    syncTopAlwaysBar();
  }

  function permChips(agent) {
    const p = agent.permissions || {};
    const chips = [];
    if (p.writeFiles) chips.push('<span class="ag-perm-chip">Édition</span>');
    else if (p.readFiles) chips.push('<span class="ag-perm-chip">Lecture</span>');
    if (p.runCommands) chips.push('<span class="ag-perm-chip">Terminal</span>');
    if (p.webSearch) chips.push('<span class="ag-perm-chip">Web</span>');
    const pcLbl = { observe: 'PC · Obs', assisted: 'PC · Assisté', autonomous: 'PC · Auto' }[p.pcAccess];
    if (pcLbl) chips.push(`<span class="ag-perm-chip is-pc">${pcLbl}</span>`);
    return chips.join('');
  }

  function renderAgentCard(agent) {
    const md = modelDisplay(agent);
    return `<article class="ag-card${agent.enabled ? '' : ' is-disabled'}" data-agent-id="${esc(agent.id)}">
      <div class="ag-avatar">${renderAvatarHtml(agent.icon)}</div>
      <div class="ag-info">
        <div class="ag-title-row">
          <strong>${esc(agent.name)}</strong>
          <span class="ag-model-tag${md.pinned ? ' is-pin' : ''}" title="${esc(agent.model || 'Auto')}">${esc(md.label)}</span>
        </div>
        <div class="ag-desc" title="${esc(agent.description || '')}">${esc(agent.description || 'Agent spécialisé')}</div>
        <div class="ag-badges">${permChips(agent)}</div>
      </div>
      <div class="ag-actions">
        <button type="button" class="ag-link-btn is-run" data-agent-run="${esc(agent.id)}" ${agent.enabled ? '' : 'disabled'}>Lancer</button>
        <button type="button" class="ag-link-btn" data-agent-edit="${esc(agent.id)}">Configurer</button>
        ${agent.builtin ? '' : `<button type="button" class="ag-link-btn is-danger" data-agent-del="${esc(agent.id)}">Supprimer</button>`}
      </div>
      <div class="ag-switch-wrap">
        <label class="switch" title="${agent.enabled ? 'Désactiver cet agent' : 'Activer cet agent'}">
          <input type="checkbox" data-agent-toggle="${esc(agent.id)}" ${agent.enabled ? 'checked' : ''} aria-label="Activer ${esc(agent.name)}" />
          <span class="slider"></span>
        </label>
      </div>
    </article>`;
  }

  function renderAgentsTab() {
    const root = document.getElementById('tab-agents');
    if (!root) return;
    const cat = modelCatalogList();
    const online = isConnected();
    const builtins = agents.filter((a) => a.builtin);
    const custom = agents.filter((a) => !a.builtin);
    const pcGuards = pcProfile?.guardrails || [
      'Terminaux, Regedit et fenêtre Exécuter bloqués à la souris',
      'Coordonnées normalisées multi-écrans & DPI',
      'Ciblage UI Automation insensible aux accents',
    ];
    const mCount = effectiveModelCount();
    root.innerHTML =
      `<header class="ag-header">`
      + `<div><h2>Agents</h2><p>Coordination locale, agents intégrés et personnalisés.</p></div>`
      + `<span class="ag-status-pill${online ? ' is-online' : ''}"><span class="dot" aria-hidden="true"></span>${online ? (mCount ? `Connecté · ${mCount} modèle${mCount > 1 ? 's' : ''}` : 'Connecté') : 'Fournisseur non connecté'}</span>`
      + `</header>`
      + `<div class="ag-sec-head"><span>Agents intégrés</span><span>${builtins.length}</span></div>`
      + `<div class="ag-list">${builtins.map(renderAgentCard).join('')}</div>`
      + `<div class="ag-sec-head"><span>Agents personnalisés</span><span>${custom.length}</span></div>`
      + (custom.length
        ? `<div class="ag-list">${custom.map(renderAgentCard).join('')}</div>`
        : `<div class="ag-empty">Aucun agent personnalisé. Crée ton propre spécialiste avec son icône, son modèle et ses droits PC.</div>`)
      + `<button type="button" class="ag-add-btn" id="agNewBtn">+ Nouvel agent</button>`
      + `<div class="ag-pc-box"><strong>Contrôle PC sécurisé (inspiré de fs-plus)</strong><ul class="ag-pc-grid">${pcGuards.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>`;
    syncTopAlwaysBar();
  }

  async function loadAgentsTab(force = false) {
    if (loaded && !force) {
      renderAgentsTab();
      return;
    }
    try {
      const res = await api('/api/agents', { op: 'list' });
      if (Array.isArray(res?.agents)) agents = res.agents;
      if (Array.isArray(res?.gallery) && res.gallery.length) gallery = res.gallery;
      if (res?.pcProfile) pcProfile = res.pcProfile;
      if (typeof res?.connected === 'boolean') serverConn = res.connected;
      if (typeof res?.modelCount === 'number') serverModelCount = res.modelCount;
      loaded = true;
    } catch (err) {
      flash?.(err.message || 'Impossible de charger les agents', 'toast', true);
    }
    renderAgentsTab();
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
      + `<button type="button" role="tab" id="agStepTab1" aria-controls="agModalBody" aria-selected="false" tabindex="-1" data-ag-step="1">2. Modèle</button>`
      + `<button type="button" role="tab" id="agStepTab2" aria-controls="agModalBody" aria-selected="false" tabindex="-1" data-ag-step="2">3. Autorisations</button>`
      + `</div>`
      + `<div class="ag-modal-body" id="agModalBody"></div>`
      + `<div class="ag-modal-foot">`
      + `<button type="button" class="btn ghost sm" id="agCancelBtn">Annuler</button>`
      + `<div class="ag-modal-foot-right">`
      + `<button type="button" class="btn ghost sm" id="agResetBtn" hidden>Réinitialiser</button>`
      + `<button type="button" class="btn ghost sm" id="agPrevBtn">Précédent</button>`
      + `<button type="button" class="btn sm" id="agNextBtn">Suivant</button>`
      + `<button type="button" class="btn sm" id="agSaveBtn" hidden>Enregistrer</button>`
      + `</div></div>`;
    document.body.append(dlg);
    dlg.querySelector('#agModalClose').onclick = () => dlg.close();
    dlg.querySelector('#agCancelBtn').onclick = () => dlg.close();
    return dlg;
  }

  function openAgentEditor(agentOrNull) {
    const dlg = ensureEditorModal();
    const isEdit = Boolean(agentOrNull);
    const draft = agentOrNull
      ? structuredClone(agentOrNull)
      : {
          id: '', builtin: false, name: '', description: '',
          icon: randomPixelIcon(), model: null, routingProfile: 'auto',
          prompt: '', enabled: true,
          permissions: { readFiles: true, writeFiles: false, runCommands: false, webSearch: false, pcAccess: 'none' },
        };
    let step = 0;
    let showGallery = false;
    let errText = '';

    dlg.querySelector('#agModalTitle').textContent = isEdit ? `Configurer · ${draft.name}` : 'Nouvel agent';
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
      saveBtn.hidden = step !== 2;

      if (step === 0) {
        body.innerHTML =
          `<label class="ag-field">Nom *<input type="text" id="agNameIn" maxlength="64" value="${esc(draft.name)}" placeholder="Ex. Architecte API" /></label>`
          + `<label class="ag-field">Description<textarea id="agDescIn" rows="2" maxlength="260" placeholder="Rôle court de cet agent…">${esc(draft.description)}</textarea></label>`
          + `<div class="ag-field">Icône<div class="ag-icon-row">`
          + `<div class="ag-icon-preview" id="agIconPreview">${renderAvatarHtml(draft.icon)}</div>`
          + `<button type="button" class="btn ghost sm" id="agRandIconBtn">Icône aléatoire</button>`
          + `<button type="button" class="btn ghost sm" id="agGalBtn">Galerie locale</button>`
          + `<button type="button" class="btn ghost sm" id="agFileBtn">Importer une image</button>`
          + `<input type="file" id="agFileIconIn" accept="image/png,image/jpeg,image/webp,image/gif" tabindex="-1" hidden />`
          + `</div>`
          + (showGallery
            ? `<div class="ag-gallery">${gallery.map((g, i) => `<button type="button" data-ag-gal="${i}" title="${esc(g.label || '')}" class="${draft.icon?.seed === g.seed && draft.icon?.type === 'pixel' ? 'on' : ''}">${pixelSvg(g)}</button>`).join('')}</div>`
            : '')
          + `</div>`
          + `<div class="ag-err" role="alert">${esc(errText)}</div>`;
        body.querySelector('#agNameIn').oninput = (e) => { draft.name = e.target.value; };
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
        const connected = isConnected() && cat.length > 0;
        const options = [`<option value="">Auto (recommandé selon le rôle)</option>`]
          .concat(cat.map((m) => `<option value="${esc(m.id)}" ${draft.model === m.id ? 'selected' : ''}>${esc(m.name || m.id)}${m.provider ? ` · ${esc(m.provider)}` : ''}</option>`));
        if (draft.model && !cat.some((m) => m.id === draft.model)) {
          options.push(`<option value="${esc(draft.model)}" selected>${esc(draft.model)} (enregistré)</option>`);
        }
        body.innerHTML =
          `<label class="ag-field">Modèle disponible<select id="agModelSel">${options.join('')}</select></label>`
          + (!connected ? `<div class="ag-note">Fournisseur non connecté : aucun modèle en direct pour l’instant. Le choix « Auto » s’adaptera dès la connexion.</div>` : '')
          + `<label class="ag-field">Profil de routage<select id="agProfileSel">`
          + [['auto', 'Auto'], ['quality', 'Qualité'], ['fast', 'Rapide'], ['eco', 'Éco'], ['security', 'Sécurité'], ['refactor', 'Refactorisation']]
            .map(([v, l]) => `<option value="${v}" ${draft.routingProfile === v ? 'selected' : ''}>${l}</option>`).join('')
          + `</select></label>`
          + `<label class="ag-field">Instructions / prompt<textarea id="agPromptIn" rows="6" maxlength="6000" placeholder="Décris précisément la méthode, les règles et le format de réponse attendu…">${esc(draft.prompt)}</textarea></label>`
          + `<div class="ag-err" role="alert">${esc(errText)}</div>`;
        body.querySelector('#agModelSel').onchange = (e) => { draft.model = e.target.value || null; };
        body.querySelector('#agProfileSel').onchange = (e) => { draft.routingProfile = e.target.value; };
        body.querySelector('#agPromptIn').oninput = (e) => { draft.prompt = e.target.value; };
      } else {
        const p = draft.permissions;
        const toggleRow = (key, title, desc) =>
          `<div class="ag-perm-row"><span><strong>${title}</strong><small>${desc}</small></span>`
          + `<label class="switch"><input type="checkbox" data-ag-perm="${key}" aria-label="${esc(title)}" ${p[key] ? 'checked' : ''} /><span class="slider"></span></label></div>`;
        body.innerHTML =
          `<div class="ag-perm-grid">`
          + toggleRow('readFiles', 'Lire les fichiers du projet', 'Exploration et lecture seule dans le dossier confirmé.')
          + toggleRow('writeFiles', 'Modifier les fichiers (+ Undo)', 'Écritures atomiques annulables via /undo.')
          + toggleRow('runCommands', 'Exécuter des commandes terminal', 'Scripts, tests et builds bornés dans le workspace.')
          + toggleRow('webSearch', 'Recherche Web', 'Sources récentes en ligne et vérification de docs.')
          + `</div>`
          + `<label class="ag-field">Contrôle PC (Bureau Windows)<select id="agPcSel">`
          + [['none', 'Désactivé'], ['observe', 'Observation seule (captures, fenêtres, UIA)'], ['assisted', 'Assisté (accord avant clic/saisie)'], ['autonomous', 'Autonome sur fenêtre autorisée']]
            .map(([v, l]) => `<option value="${v}" ${p.pcAccess === v ? 'selected' : ''}>${l}</option>`).join('')
          + `</select></label>`
          + `<div class="ag-note">Garde-fous actifs (inspirés de fs-plus) : terminaux système, fenêtre Exécuter et Regedit sont strictement bloqués à la souris/clavier ; coordonnées DPI multi-écrans normalisées ; ciblage UIA sans accents.</div>`
          + `<div class="ag-err" role="alert">${esc(errText)}</div>`;
        body.querySelectorAll('[data-ag-perm]').forEach((chk) => {
          chk.onchange = () => { draft.permissions[chk.dataset.agPerm] = chk.checked; };
        });
        body.querySelector('#agPcSel').onchange = (e) => { draft.permissions.pcAccess = e.target.value; };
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
    dlg.showModal();
  }

  function openRunModal(agent) {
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
        + `<label class="ag-field">Mission à confier<textarea id="agRunTask" rows="4" placeholder="Décris précisément ce que cet agent doit faire…"></textarea></label>`
        + `<div id="agRunErr" class="ag-err" role="alert"></div>`
        + `</div>`
        + `<div class="ag-modal-foot"><button type="button" class="btn ghost sm" id="agRunCancel">Annuler</button><button type="button" class="btn sm" id="agRunSubmit">Lancer</button></div>`;
      document.body.append(dlg);
      dlg.querySelector('#agRunClose').onclick = () => dlg.close();
      dlg.querySelector('#agRunCancel').onclick = () => dlg.close();
    }
    const md = modelDisplay(agent);
    dlg.querySelector('#agRunTitle').textContent = `Lancer · ${agent.name}`;
    dlg.querySelector('#agRunMeta').textContent = `Modèle : ${md.label} · Dossier : ${(typeof wsConfirmedRoot === 'function' ? wsConfirmedRoot() : '') || 'aucun confirmé'}`;
    const ta = dlg.querySelector('#agRunTask');
    const err = dlg.querySelector('#agRunErr');
    ta.value = '';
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
          workspaceRoot: typeof wsConfirmedRoot === 'function' ? (wsConfirmedRoot() || '') : '',
        });
        if (!res?.ok) throw new Error(res?.error || 'Lancement refusé');
        dlg.close();
        flash?.(`${agent.name} lancé (${res.jobId || 'en cours'}) !`);
        if (typeof switchTab === 'function') switchTab('dash');
        if (typeof poll === 'function') void poll();
      } catch (e) {
        err.textContent = e.message || 'Impossible de lancer cet agent';
      } finally {
        submit.disabled = false;
      }
    };
    dlg.showModal();
    ta.focus();
  }

  function bindDelegatedEvents() {
    const root = document.getElementById('tab-agents');
    if (!root || root.dataset.bound === '1') return;
    root.dataset.bound = '1';
    root.addEventListener('click', async (ev) => {
      if (ev.target.closest('#agNewBtn')) { openAgentEditor(null); return; }
      const editId = ev.target.closest('[data-agent-edit]')?.dataset.agentEdit;
      if (editId) { const a = agents.find((x) => x.id === editId); if (a) openAgentEditor(a); return; }
      const runId = ev.target.closest('[data-agent-run]')?.dataset.agentRun;
      if (runId) { const a = agents.find((x) => x.id === runId); if (a) openRunModal(a); return; }
      const delId = ev.target.closest('[data-agent-del]')?.dataset.agentDel;
      if (delId) {
        const a = agents.find((x) => x.id === delId);
        if (!a) return;
        const ok = typeof panelDecision === 'function'
          ? await panelDecision(`Supprimer « ${a.name} » ?`, 'Cet agent personnalisé sera supprimé de ce PC.')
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

  function boot() {
    mountAlwaysUseBar();
    bindDelegatedEvents();
    void loadAgentsTab(false);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
