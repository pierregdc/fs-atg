(() => {
  const ui = {
    group: $('fsAccountGroup'), action: $('fsAccountAction'), form: $('fsAccountForm'),
    fields: $('fsAccountFields'), run: $('fsAccountRun'), stop: $('fsAccountStop'),
    status: $('fsAccountStatus'), result: $('fsAccountResult'),
  };
  const labels = {
    chatId: 'Conversation', messageId: 'Message', projectId: 'Projet FS', file_id: 'Fichier FS',
    skillId: 'Skill', memoryId: 'Mémoire', serverId: 'Serveur MCP', version: 'Version',
    targetUserId: 'Identifiant utilisateur', query: 'Rechercher', title: 'Titre', name: 'Nom',
    customInstructions: 'Instructions du projet', content: 'Nouveau contenu',
    userEmail: 'Adresse e-mail du destinataire', permission: 'Accès',
    link: 'Lien public ChatGPT', model: 'Identifiant du modèle FS',
    enabled: 'État', filterType: 'Filtre actif', allowedDomains: 'Domaines autorisés',
    blockedDomains: 'Domaines bloqués', default: 'Version par défaut',
    server_label: 'Nom du serveur', server_url: 'URL du serveur',
    callbackUrl: 'URL de retour OAuth', files: 'Fichiers', cursor_chat_id: 'Curseur de pagination',
    provider: 'Fournisseur (facultatif)', year: 'Année', month: 'Mois',
  };
  const choices = {
    permission: [['View', 'Lecture'], ['Write', 'Écriture']],
    enabled: [['true', 'Activé'], ['false', 'Désactivé']],
    default: [['false', 'Non'], ['true', 'Oui']],
    filterType: [['allowlist', 'Liste des domaines autorisés'], ['blocklist', 'Liste des domaines bloqués']],
  };
  const selectedIds = {};
  const savedFields = { allowedDomains: '', blockedDomains: '' };
  let actions = new Map();
  let loading = null;
  let running = false;
  let followStream = false;
  let alertsLoadedAt = 0;
  const search = $('accountActionSearch');
  const retry = $('accountRetry');
  let pageCursors = [''];
  let requestedPage = null;
  retry.addEventListener('click', () => window.loadFsAccount());
  function setBusy(busy) {
    ui.form.setAttribute('aria-busy', String(busy));
    for (const control of [ui.run, ui.group, ui.action, search]) control.disabled = busy || !actions.size;
    ui.fields.inert = busy;
    $('accountActionMatches').inert = busy;
  }
  setBusy(false);

  function accountError(error) {
    const message = String(error.message || '');
    const status = Number(message.match(/HTTP\s+(\d{3})/)?.[1] || error.status);
    if (status === 401) return 'Reconnecte ton compte France Student pour continuer.';
    if (status === 403) return 'Ton compte ne permet pas cette action.';
    if (status === 429) return 'Trop de demandes. Réessaie dans quelques instants.';
    if (status === 400) return 'Vérifie les informations demandées et réessaie.';
    if (status >= 500) return 'France Student est momentanément indisponible.';
    if (error instanceof TypeError || error instanceof SyntaxError) {
      return 'Impossible de lire la réponse du service. Réessaie dans un instant.';
    }
    return message && !message.includes('{') ? message : 'Impossible de charger ces données.';
  }

  async function submitAccount(request) {
    try {
      return await api('/api/fs-account', request);
    } catch (error) {
      // Older hosts omit the required page size. Their chat shortcut sets it.
      if (request.action !== 'GET /chats' || request.values.cursor_chat_id || request.values.provider ||
          !/MISSING_PARAMETER/.test(error.message) || !/limit/.test(error.message)) throw error;
      return { result: await api('/api/chats', { action: 'list' }) };
    }
  }

  function option(value, label) {
    return new Option(label, value);
  }

  async function loadAlerts() {
    if (Date.now() - alertsLoadedAt < 120_000) return;
    alertsLoadedAt = Date.now();
    try {
      const response = await api('/api/fs-account', { action: 'GET /public/alerts' });
      const container = $('fsAccountAlerts');
      const alerts = Array.isArray(response?.result?.alerts) ? response.result.alerts : [];
      container.replaceChildren(...alerts.slice(0, 3).map((alert) => {
        const card = document.createElement('div');
        card.className = 'card';
        const title = document.createElement('strong');
        title.textContent = alert.title || 'France Student';
        const message = document.createElement('span');
        message.textContent = alert.message || '';
        card.append(title, message);
        return card;
      }));
      container.hidden = !alerts.length;
    } catch { /* Alerts are optional when their public endpoint is unavailable. */ }
  }

  window.loadFsAccount = async () => {
    void loadAlerts();
    if (actions.size) return;
    if (loading) return loading;
    retry.hidden = true;
    setBusy(true);
    ui.status.textContent = 'Chargement des actions…';
    loading = (async () => {
      try {
        const response = await api('/api/fs-account-actions');
        const catalog = Array.isArray(response?.actions) ? response.actions.filter(action =>
          typeof action?.id === 'string' && typeof action.group === 'string' &&
          typeof action.label === 'string' && Array.isArray(action.fields)
        ) : [];
        if (!catalog.length) throw new Error('Le catalogue des actions est indisponible pour le moment.');
        actions = new Map(catalog.map(action => [action.id, action]));
        const groups = [...new Set(catalog.map(action => action.group))];
        ui.group.replaceChildren(...groups.map((group) => option(group, group)));
        setBusy(false);
        ui.status.textContent = '';
        showActions({ load: true });
        renderActionMatches();
      } catch (error) {
        actions.clear();
        retry.hidden = false;
        ui.status.textContent = accountError(error);
      } finally {
        setBusy(running);
        loading = null;
      }
    })();
    return loading;
  };

  function renderActionMatches() {
    const input = $('accountActionSearch');
    const box = $('accountActionMatches');
    const query = panelFoldText(input.value.trim());
    box.hidden = !query;
    box.replaceChildren();
    if (!query) return;
    const matches = [...actions.values()].filter(action =>
      panelFoldText([action.label, action.group, action.id].join(' ')).includes(query)
    );
    for (const action of matches) {
      const match = document.createElement('button');
      match.type = 'button';
      match.className = 'btn ghost sm';
      match.textContent = action.group + ' · ' + action.label;
      match.onclick = () => {
        if (running) return;
        ui.group.value = action.group;
        showActions({ selection: action.id });
        input.value = '';
        renderActionMatches();
        ui.action.focus();
      };
      box.append(match);
    }
    if (!matches.length) box.textContent = actions.size ? 'Aucune action correspondante.' : 'Actions indisponibles pour le moment.';
  }

  function showActions({ load = false, selection } = {}) {
    ui.action.replaceChildren(...[...actions.values()].filter((action) => action.group === ui.group.value)
      .map((action) => option(action.id, action.label)));
    if (selection) ui.action.value = selection;
    showFields();
    const action = actions.get(ui.action.value);
    if (load && !running && action?.id.startsWith('GET ') && !action.fields.length && !action.stream) ui.form.requestSubmit();
  }

  function showFields() {
    pageCursors = [''];
    requestedPage = null;
    const action = actions.get(ui.action.value);
    ui.fields.replaceChildren();
    ui.result.replaceChildren();
    ui.status.textContent = '';
    if (!action) return;
    const fieldNames = [...action.fields, ...(action.query || []), ...(action.body || [])];
    if (action.oauthComplete) fieldNames.push('callbackUrl');
    if (action.upload) fieldNames.push('files');

    for (const name of fieldNames) {
      if (name === 'cursor_chat_id' || name === 'provider') {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        ui.fields.append(input);
        continue;
      }
      const field = document.createElement('label');
      field.textContent = labels[name] || name;
      const isTextarea = ['content', 'customInstructions', 'allowedDomains', 'blockedDomains'].includes(name);
      const input = document.createElement(choices[name] ? 'select' : isTextarea ? 'textarea' : 'input');
      input.name = name;
      if (choices[name]) {
        input.append(...choices[name].map(([value, label]) => option(value, label)));
      } else if (name === 'files') {
        input.type = 'file';
        input.multiple = action.upload === 'files';
        input.required = true;
      } else if (name === 'userEmail') {
        input.type = 'email';
      }
      const initial = selectedIds[name] ?? savedFields[name];
      if (initial !== undefined) input.value = initial;
      if (action.fields.includes(name) || ['callbackUrl', 'query'].includes(name)) input.required = true;
      field.append(input);
      ui.fields.append(field);
    }
    if (action.confirm) {
      const confirmField = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.name = 'confirmed';
      check.required = true;
      check.style.width = 'auto';
      confirmField.append(check, ' Je confirme cette action sur mon compte FS');
      ui.fields.append(confirmField);
    }
    ui.run.textContent = action.id === 'GET /chats' ? 'Afficher les conversations' : action.label;
  }

  function displayValue(value, depth = 0) {
    if (!value || typeof value !== 'object') return value;
    if (depth > 64) return '[Structure trop profonde]';
    if (Array.isArray(value)) return value.map((entry) => displayValue(entry, depth + 1));
    return Object.fromEntries(Object.entries(value).filter(([key]) => !/^(?:authorization|headers|cookie|setcookie|apikey|password|secret|clientsecret|(?:access|refresh|oauth|id)?token)$/i.test(key.replace(/[-_]/g, '')))
      .map(([key, item]) => [key, displayValue(item, depth + 1)]));
  }

  function button(label, action) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn ghost sm';
    control.textContent = label;
    control.addEventListener('click', async () => {
      control.disabled = true;
      try { await action(); } catch (error) { ui.status.textContent = accountError(error); }
      finally { control.disabled = false; }
    });
    return control;
  }

  function selectRecord(field, id, label) {
    selectedIds[field] = id;
    const input = ui.form.elements.namedItem(field);
    if (input) input.value = id;
    ui.status.textContent = label + ' sélectionné';
  }

  function renderRecord(row, field, fallbackTitle) {
    const card = document.createElement('article');
    card.className = 'card';
    const title = document.createElement('strong');
    const label = String(row.title || row.name || row.filename || row.server_label || row.path || row.id || fallbackTitle);
    title.textContent = label;
    card.append(title);
    if (typeof row.contextUsagePercent === 'number' || typeof row.tokenUsage?.totalTokenCount === 'number' || typeof row.availableCount === 'number' || row.oauth_status) {
      const summary = document.createElement('div');
      summary.textContent = [
        typeof row.contextUsagePercent === 'number' ? 'Contexte · ' + row.contextUsagePercent + ' %' : '',
        typeof row.tokenUsage?.totalTokenCount === 'number' ? row.tokenUsage.totalTokenCount.toLocaleString('fr-FR') + ' jetons' : '',
        typeof row.availableCount === 'number' ? row.availableCount + (row.availableCount > 1 ? ' crédits disponibles' : ' crédit disponible') : '',
        row.oauth_status ? 'OAuth · ' + row.oauth_status : '',
      ].filter(Boolean).join(' · ');
      card.append(summary);
    }
    const id = row.id || row.server_id || row.file_id || row.messageId;
    if (id && field) {
      const controls = document.createElement('div');
      controls.className = 'account-controls';
      card.append(controls);
      controls.append(button('Sélectionner', () => selectRecord(field, id, label)));
      if (field === 'chatId' && !row.isArchived && ui.action.value !== 'GET /chats/archived') {
        const link = document.createElement('a');
        link.className = 'btn ghost sm';
        link.href = 'https://ia.francestudent.org/chat/' + encodeURIComponent(id);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Ouvrir ↗';
        link.title = 'Ouvrir sur France Student';
        controls.append(link);
      }
      if (field === 'projectId') {
        controls.append(button('Associer au dossier actif', async () => {
          assertOk(await api('/api/fs-project', { projectId: id }));
          ui.status.textContent = 'Projet associé au dossier actif.';
          await poll();
        }));
      }
      if (field === 'file_id') {
        controls.append(button('Copier l’identifiant', async () => {
          if (!await copyText(String(id))) throw new Error('Copie impossible.');
          ui.status.textContent = 'Identifiant copié.';
        }));
      }
    }
    const detail = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = 'Détails JSON';
    const content = document.createElement('pre');
    content.textContent = JSON.stringify(displayValue(row), null, 2);
    detail.append(heading, button('Copier les détails', async () => {
      if (!await copyText(content.textContent)) throw new Error('Copie impossible.');
      ui.status.textContent = 'Détails copiés.';
    }), content);
    card.append(detail);
    return card;
  }

  function renderResult(result, action) {
    ui.result.replaceChildren();
    if (result === undefined || result === null) return;
    if (action.id === 'GET /user/web-search-domains') {
      savedFields.filterType = result.filterType;
      savedFields.allowedDomains = result.allowedDomains?.join('\n') || '';
      savedFields.blockedDomains = result.blockedDomains?.join('\n') || '';
    }
    const allLists = ['chats', 'projects', 'memories', 'servers', 'skills', 'files', 'data', 'items', 'messages', 'chatMessages'];
    const found = allLists.find((key) => Array.isArray(result[key]));
    const groupField = {
      Conversations: 'chatId', Projets: 'projectId', Fichiers: 'file_id',
      'Favoris et mémoire': action.id.includes('saved-messages') ? 'messageId' : 'memoryId',
      Skills: 'skillId', 'MCP Cloud': 'serverId',
    }[action.group];
    const isChatSharing = action.id.includes('/shares');
    const field = isChatSharing ? 'targetUserId'
      : found === 'chatMessages' || found === 'messages' ? 'messageId'
      : action.id.includes('/projects/{projectId}/chats') ? 'chatId' : groupField;
    const rows = Array.isArray(result) ? result : found ? result[found] : [result];
    if (action.id === 'GET /chats') {
      ui.status.textContent = rows.length ? rows.length + (rows.length === 1 ? ' conversation' : ' conversations') : 'Aucune conversation.';
    } else if (!rows.length) ui.result.textContent = 'Aucun résultat.';
    if (action.id === 'GET /projects') {
      ui.result.append(button('Dissocier le dossier actif', async () => {
        assertOk(await api('/api/fs-project', { projectId: '' }));
        ui.status.textContent = 'Association retirée.';
        await poll();
      }));
    }
    if (found === 'chatMessages' && result.id) selectedIds.chatId = result.id;
    const records = document.createElement('div');
    records.className = 'account-records';
    if (rows.length > 1) {
      const filter = document.createElement('input');
      filter.type = 'search';
      filter.className = 'panel-control';
      filter.placeholder = 'Filtrer les résultats de cette page';
      filter.setAttribute('aria-label', filter.placeholder);
      filter.addEventListener('input', () => {
        const query = panelFoldText(filter.value.trim());
        let visible = 0;
        for (const record of records.children) {
          record.hidden = !panelFoldText(record.querySelector('pre')?.textContent ?? record.textContent).includes(query);
          if (!record.hidden) visible++;
        }
        ui.status.textContent = visible + ' sur ' + rows.length + ' résultats';
      });
      ui.result.append(filter);
    }
    ui.result.append(records);
    for (const row of rows) {
      if (row && typeof row === 'object') records.append(renderRecord(row, field, action.label));
      else {
        const line = document.createElement('p');
        line.textContent = String(row);
        records.append(line);
      }
    }
    if (rows.length) ui.result.append(button('Exporter la page en JSON', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(displayValue(result), null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'france-student-resultat.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }));
    if (action.query?.includes('cursor_chat_id')) {
      const nav = document.createElement('div');
      nav.className = 'account-controls';
      function turnPage(cursors) {
        if (running || !ui.form.reportValidity()) return;
        requestedPage = cursors;
        ui.form.elements.namedItem('cursor_chat_id').value = cursors.at(-1);
        ui.form.requestSubmit();
      }
      if (pageCursors.length > 1) nav.append(button('Précédente', () => turnPage(pageCursors.slice(0, -1))));
      const cursor = rows.at(-1)?.id;
      if (result.hasMore && cursor && !pageCursors.includes(cursor)) {
        nav.append(button('Suivante', () => turnPage([...pageCursors, cursor])));
      }
      if (nav.childElementCount) {
        nav.prepend('Page ' + pageCursors.length);
        ui.result.append(nav);
      }
    } else if (result.hasMore) {
      ui.status.textContent = 'Résultats partiels. Affine la recherche si nécessaire.';
    }
  }

  async function encodeFiles(files) {
    const list = [...files];
    if (list.reduce((size, file) => size + file.size, 0) > 8 * 1024 * 1024) throw new Error('Les fichiers dépassent 8 Mo.');
    return Promise.all(list.map((file) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Impossible de lire ' + file.name));
      reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(',')[1] });
      reader.readAsDataURL(file);
    })));
  }

  function downloadFile({ base64, filename }) {
    const blob = new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  $('accountActionSearch').addEventListener('input', renderActionMatches);
  ui.group.addEventListener('change', () => showActions({ load: true }));
  ui.action.addEventListener('change', showFields);
  ui.stop.addEventListener('click', () => { followStream = false; });
  ui.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (running) return;
    const action = actions.get(ui.action.value);
    if (!action) return;
    running = true;
    setBusy(true);
    const form = new FormData(ui.form);
    const values = Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));
    const request = { action: action.id, values, confirmed: form.has('confirmed') };
    const cursorField = ui.form.elements.namedItem('cursor_chat_id');
    if (cursorField) cursorField.value = '';
    const targetPage = requestedPage;
    requestedPage = null;
    if (!targetPage) ui.result.replaceChildren();
    ui.result.inert = true;
    ui.status.textContent = 'Chargement…';
    try {
      if (action.upload) request.files = await encodeFiles(ui.form.elements.files.files);
      if (action.stream) {
        followStream = true;
        ui.stop.hidden = false;
        const pre = document.createElement('pre');
        pre.className = 'card';
        ui.result.replaceChildren(pre);
        let cursor = '0';
        do {
          const { stream } = await api('/api/fs-account', { ...request, cursor });
          cursor = stream.lastEventId;
          pre.textContent = (pre.textContent + stream.text).slice(-60_000);
          if (stream.status !== 'running') {
            ui.status.textContent = stream.error || ({ completed: 'Génération terminée', cancelled: 'Génération annulée', closed: 'Flux fermé' }[stream.status] || stream.status);
            return;
          }
          ui.status.textContent = 'Suivi de la génération en cours';
          if (followStream) await new Promise((resolve) => setTimeout(resolve, 600));
        } while (followStream);
        ui.status.textContent = 'Suivi arrêté';
        return;
      }
      const response = await submitAccount(request);
      ui.status.textContent = 'Action terminée';
      if (response.download) downloadFile(response.download);
      else if (response.authorizationUrl) {
        const link = document.createElement('a');
        link.href = response.authorizationUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Ouvrir l’autorisation du serveur MCP';
        ui.result.replaceChildren(link);
        ui.status.textContent = 'Autorise le serveur dans le navigateur. Si un lien de retour est fourni, utilise Terminer OAuth.';
      } else {
        pageCursors = targetPage || [''];
        renderResult(response.result, action);
      }
    } catch (error) {
      ui.status.textContent = accountError(error);
    } finally {
      running = false;
      ui.result.inert = false;
      setBusy(false);
      const confirmation = ui.form.elements.namedItem('confirmed');
      if (confirmation) confirmation.checked = false;
      ui.stop.hidden = true;
    }
  });
})();
