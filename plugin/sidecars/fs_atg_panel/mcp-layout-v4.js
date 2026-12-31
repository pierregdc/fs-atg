// FS-ATG v4 MCP layout, built exclusively from the existing live UI.
(() => {
  'use strict';
  function mount() {
    const tab = document.getElementById('tab-mcp');
    const get = id => document.getElementById(id);
    const health = get('sysHealthCard'), catalog = get('mcpCatalogExplorerCard');
    const list = get('mcpCatalogResults'), verify = get('mcpVerifyAllBtn');
    const add = get('mcpAddToggleBtn'), count = get('mcpCatalogTotalChip');
    const results = get('sysVerifyResults');
    if (!tab || !health || !catalog || !list || !verify || !add || !count || !results) return;
    if (tab.dataset.mcpLayoutV4 === 'mounted') return;
    const doc = tab.ownerDocument;
    const el = (tag, cls, label) => {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (label) node.textContent = label;
      return node;
    };
    const scroll = node => {
      if (node) node.scrollIntoView({block:'nearest',behavior:'auto'});
    };
    const initialHead = health.querySelector('.pc-scan-head');
    const initialMetrics = health.querySelector('.mcp-native-grid');
    const initialActions = health.querySelector('.actions');
    if (!initialHead || !initialMetrics || !initialActions) return;
    tab.dataset.mcpLayoutV4 = 'mounted';

    const guide = tab.querySelector('.tab-guide');
    if (guide?.querySelector('strong')) guide.querySelector('strong').textContent = 'Connexion des outils';
    if (guide?.querySelector('span')) guide.querySelector('span').textContent = 'Contrôle les outils à disposition des agents.';

    const hero = el('div','mcp-v4-status');
    const text = el('div','mcp-v4-status-copy');
    const title = el('div','mcp-v4-eyebrow','État du hub');
    const status = el('h2','mcp-v4-status-title','À vérifier');
    const sub = el('p','mcp-v4-status-sub','Lance un test pour vérifier les connecteurs actifs.');
    const counts = el('div','mcp-v4-counts');
    // Count is the original live catalogue badge. Never synthesize a count.
    if (count.textContent === 'Hub Productivité') count.textContent = 'Catalogue à charger';
    counts.append(count);
    text.append(title,status,sub,counts);
    verify.classList.add('mcp-v4-verify');
    hero.append(text,verify);

    const tools = el('div','mcp-v4-quick-actions');
    const action = el('div','mcp-v4-action');
    const actionLabel = el('span','mcp-v4-action-caption','Serveur MCP personnalisé');
    // Move the existing button, retaining its original form toggle listener.
    action.append(add,actionLabel);
    add.classList.add('mcp-v4-add');
    const logBlock = el('div','mcp-v4-action');
    const log = el('button','btn ghost sm mcp-v4-log','Journal');
    log.type = 'button';
    log.setAttribute('aria-controls','mcpV4Diagnostics');
    log.setAttribute('aria-expanded','false');
    logBlock.append(log,el('span','mcp-v4-action-caption','Résultats de diagnostic'));
    tools.append(action,logBlock);
    const diagnostics = el('details','mcp-v4-diagnostics settings-fold');
    diagnostics.id = 'mcpV4Diagnostics';
    diagnostics.append(el('summary','','Diagnostics & compatibilité Antigravity'));
    const diagnosticBody = el('div','mcp-v4-diagnostic-body');
    // Only move the existing elements. Their ids, handlers, and state are intact.
    for (const child of [...health.children]) diagnosticBody.append(child);
    diagnostics.append(diagnosticBody);
    health.append(hero,tools,diagnostics);

    const refreshStatus = () => {
      // The original result container is populated by the real verify-all handler.
      // Presence of results proves there is a report, not that every connector is healthy.
      const rows = [...results.querySelectorAll('.sys-verify-row')];
      const hasReport = !results.hidden && rows.length > 0;
      const next = verify.disabled ? 'Vérification en cours' : hasReport ? 'Diagnostic disponible' : 'À vérifier';
      const nextSub = verify.disabled ? 'Consulte le journal une fois le test terminé.' :
        hasReport ? 'Consulte le journal pour les résultats de chaque connecteur.' :
        'Lance un test pour vérifier les connecteurs actifs.';
      if (status.textContent !== next) status.textContent = next;
      if (sub.textContent !== nextSub) sub.textContent = nextSub;
      if (hero.dataset.state !== (verify.disabled ? 'running' : hasReport ? 'report' : 'unknown')) hero.dataset.state = verify.disabled ? 'running' : hasReport ? 'report' : 'unknown';
    };
    const statusObserver = new MutationObserver(refreshStatus);
    statusObserver.observe(results,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    statusObserver.observe(verify,{attributes:true,attributeFilter:['disabled']});
    refreshStatus();

    log.addEventListener('click',() => {
      diagnostics.open = true;
      scroll(results.hidden ? diagnostics : results);
    });
    diagnostics.addEventListener('toggle',() => log.setAttribute('aria-expanded',String(diagnostics.open)));
    add.addEventListener('click',() => {
      const form = get('mcpAddForm');
      if (form && !form.hidden) {
        scroll(form);
        get('mcpCustomName')?.focus({preventScroll:true});
      }
    });
    // Surface the original warning/error toasts even when diagnostics are folded.
    const toast = get('sysHealthToast');
    if (toast) hero.append(toast);
    if (get('sysCompatBadge')) get('sysCompatBadge').title = 'Compatibilité Antigravity (distincte des tests MCP)';

    const sectionLabel = catalog.querySelector('.mcp-catalog-head .settings-title > span:not(.hchip)');
    if (sectionLabel) sectionLabel.textContent = 'Catalogue des connecteurs';
    const nativeHeading = el('h3','mcp-v4-section','Connecteurs locaux natifs');
    nativeHeading.dataset.mcpV4Group = 'native';
    const remoteHeading = el('h3','mcp-v4-section','Autres connecteurs');
    remoteHeading.dataset.mcpV4Group = 'other';
    // Rows are rebuilt by the original renderer. Preserve the result parent,
    // the same actual row elements, event delegation, status and controls.
    // Reorder only the direct rows and add non-interactive section dividers.
    const catalogObserver = new MutationObserver(() => arrange());
    function arrange() {
      catalogObserver.disconnect();
      try {
        const rows = [...list.children].filter(n => n.matches('.mcp-cat-row'));
        const native = rows.filter(n => n.querySelector('.mcp-match-pill.is-installed'));
        const other = rows.filter(n => !native.includes(n));
        for (const row of rows) {
          const isNative = native.includes(row);
          row.classList.toggle('mcp-v4-native-row',isNative);
          if (isNative) {
            // Decorative icon only. Existing connector names/status stay untouched.
            const name = row.querySelector('.pc-app-name');
            const icon = name?.querySelector('.mcp-v4-row-icon');
            if (name && !icon) {
              const glyph = el('span','mcp-v4-row-icon');
              glyph.setAttribute('aria-hidden','true');
              const id = (row.dataset.mcatId || '').toLowerCase();
              glyph.dataset.icon = id.includes('git') ? 'git' : id.includes('sqlite') ? 'db' : id.includes('fetch') ? 'web' : id.includes('doc') ? 'doc' : 'tool';
              name.prepend(glyph);
            }
          }
        }
        const ordered = [...(native.length ? [nativeHeading,...native] : []), ...(other.length ? [remoteHeading,...other] : [])];
        if (!native.length) nativeHeading.remove();
        if (!other.length) remoteHeading.remove();
        if (ordered.length && ordered.some((node,index)=>list.children[index]!==node)) {
          for (const node of ordered) list.append(node);
        }
      } finally { catalogObserver.observe(list,{childList:true}); }
    }
    arrange();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();