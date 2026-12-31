/* FS-ATG v4 settings layout: presentation only. Existing controls, event handlers
 * and category filtering remain authoritative; no API, persistence or permission changes. */
(() => {
  'use strict';
  function init() {
    const root = document.getElementById('tab-settings');
    const bar = document.getElementById('settingsCatBar');
    const essential = document.getElementById('settings-sub-essential');
    if (!root || !bar || !essential || root.dataset.v4Layout === 'ready') return;
    root.dataset.v4Layout = 'ready';
    const pills = [...bar.querySelectorAll('[data-scat]')];
    const cards = [...root.querySelectorAll('[data-settings-cat]')];
    const quick = root.querySelector('.settings-quick-nav');
    if (quick && bar.parentElement === root) root.insertBefore(bar, quick);
    const guide = root.querySelector('.tab-guide > span');
    if (guide) guide.textContent = 'Choisis une catégorie, puis ouvre uniquement les réglages utiles.';
    // Existing button IDs and listeners remain intact. "Tout" is a compact overview.
    const shortLabels = { all:'Tout',account:'Compte',autonomy:'Sécurité',routing:'Modèles',project:'Projet',system:'Système' };
    for (const pill of pills) {
      pill.title = pill.textContent.trim();
      if (shortLabels[pill.dataset.scat]) pill.textContent = shortLabels[pill.dataset.scat];
      pill.setAttribute('role','tab');
    }
    const names = {
      account:['Connexion et compte actif','App officielle et comptes multiples','Préférences Cloud'],
      autonomy:['Outils locaux et autorisations'],
      routing:['Délégation, modèles et budget'],
      project:['Dossier de travail et mémoire'],
      system:['Thème, fonds et animations','Mises à jour, sauvegarde et sessions']
    };
    const seen = new Map(), folds = new Map();
    function setFold(card, open) {
      const item = folds.get(card);
      if (!item) return;
      card.toggleAttribute('data-v4-collapsed', !open);
      item.button.setAttribute('aria-expanded', String(open));
      item.button.setAttribute('aria-label', (open ? 'Replier : ' : 'Développer : ') + item.name);
    }
    function openCard(card) {
      if (!card || card.id === 'pcMcpSettingsCard') return;
      const cat = card.dataset.settingsCat;
      const selected = pills.find(p => p.classList.contains('on'))?.dataset.scat || 'all';
      if (cat && selected !== 'all' && selected !== cat) pills.find(p => p.dataset.scat === cat)?.click();
      if (card instanceof HTMLDetailsElement) card.open = true;
      else setFold(card, true);
    }
    for (const card of cards) {
      if (card.id === 'pcMcpSettingsCard') continue;
      const cat = card.dataset.settingsCat;
      const nth = seen.get(cat) || 0;
      seen.set(cat, nth + 1);
      const title = card.querySelector(':scope > .settings-title, :scope > header > .settings-title');
      if (card instanceof HTMLDetailsElement) continue; // preserve original native details
      if (!title) continue;
      const name = title.textContent.replace(/\s+/g,' ').trim();
      const head = title.parentElement === card ? title : title.parentElement;
      head.classList.add('settings-v4-fold-head');
      const button = document.createElement('button');
      button.type='button';
      button.className='settings-v4-fold-toggle';
      const chevron=document.createElement('span');
      chevron.setAttribute('aria-hidden','true');
      chevron.className='settings-v4-chevron';
      button.append(chevron);
      head.append(button);
      const subtitle=document.createElement('small');
      subtitle.className='settings-v4-fold-subtitle';
      subtitle.textContent=names[cat]?.[nth] || '';
      if(subtitle.textContent) title.append(subtitle);
      folds.set(card,{button,name});
      button.addEventListener('click',()=>setFold(card,card.hasAttribute('data-v4-collapsed')));
      head.addEventListener('click',event=>{
        if(event.target.closest('button,a,input,label,select,textarea')) return;
        setFold(card,card.hasAttribute('data-v4-collapsed'));
      });
      // Opening by focus supports existing search and keyboard destinations.
      card.addEventListener('focusin',event=>{if(event.target===card) setFold(card,true);});
      setFold(card,false);
    }
    // Existing memory details starts expanded in legacy markup. Fold on initial entry only.
    const memory=document.getElementById('settings-sub-memory');
    if(memory) memory.open=false;
    const syncCategory=()=>{
      const active=pills.find(p=>p.classList.contains('on'))?.dataset.scat||'all';
      root.dataset.v4Category=active;
      for(const pill of pills) pill.setAttribute('aria-selected',String(pill.dataset.scat===active));
      // First visit to one category gives a visible useful section, not all forms.
      if(active!=='all') {
        const first=cards.find(card=>card.dataset.settingsCat===active&&folds.has(card));
        if(first&&!cards.some(card=>card.dataset.settingsCat===active&&folds.has(card)&&!card.hasAttribute('data-v4-collapsed'))) setFold(first,true);
      }
    };
    // This handler observes the legacy category listener; it does not duplicate filtering.
    bar.addEventListener('click',syncCategory);
    bar.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      const from=pills.indexOf(event.target);
      if(from<0) return;
      event.preventDefault();
      const to=event.key==='Home'?0:event.key==='End'?pills.length-1:(from+(event.key==='ArrowRight'?1:-1)+pills.length)%pills.length;
      pills[to].click();pills[to].focus();
    });
    syncCategory();
    // Existing search builds buttons from the live .settings-title text. Before its
    // own handler runs, reveal the relevant category and existing card, then let
    // the original handler focus and scroll. No synthetic settings state.
    document.getElementById('settingsMatches')?.addEventListener('click',event=>{
      const btn=event.target.closest('button');
      if(!btn) return;
      const label=btn.textContent.replace(/^.*? > /,'').replace(/\s+/g,' ').trim();
      const title=[...root.querySelectorAll('.settings-title')].find(t=>t.textContent.replace(/\s+/g,' ').trim()===label);
      openCard(title?.closest('[data-settings-cat]'));
    },true);
    document.addEventListener('click',event=>{
      const trigger=event.target.closest('[data-panel-jump]');
      if(trigger){
        const destination=document.getElementById(trigger.dataset.panelJump);
        openCard(destination?.closest('[data-settings-cat]'));
      }
      const command=event.target.closest('#panelCommandList button');
      if(command){
        const label=command.textContent;
        if(/Apparence.*fonds/i.test(label)) openCard(document.getElementById('appearance'));
        else if(/Mémoire du projet/i.test(label)) openCard(document.getElementById('settings-sub-memory'));
        else if(/Diagnostic|Journal de bord/i.test(label)) openCard(document.getElementById('settings-sub-advanced'));
      }
    },true);
    // Native details may be opened by the existing navigation code.
    for(const card of cards) if(card instanceof HTMLDetailsElement) card.addEventListener('toggle',()=>{
      if(card.open&&card.hidden) openCard(card);
    });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();