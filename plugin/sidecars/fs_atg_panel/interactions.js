(()=>{
  const input=$('quickAskInput'),more=$('moreAsk'),send=$('quickAskSendBtn');
  const duration=()=>document.body.dataset.motion==='lively'?320:200;
  const animations=new Set();
  const SPOTLIGHT_SEL='.hero,#quickAskCard,.ag-brief,.ag-conv-box,.mcp-v4-status';
  let activeSpot=null,spotRaf=0,spotX=0,spotY=0;
  function clearSpotlight(){
    if(activeSpot){activeSpot.style.removeProperty('--mx');activeSpot.style.removeProperty('--my');activeSpot=null;}
  }
  const isMotionOff=()=>motionDisabled()||document.documentElement.hasAttribute('data-fsp-eco');
  function play(el,frames,ms=duration(),easing='cubic-bezier(.22,1,.36,1)'){
    if(!el||isMotionOff()||document.hidden||typeof el.animate!=='function')return;
    const animation=el.animate(frames,{duration:ms,easing});
    animations.add(animation);
    animation.finished.catch(()=>{}).finally(()=>animations.delete(animation));
    return animation;
  }
  function stopMotion(){
    if(isMotionOff()){
      for(const a of animations)a.cancel();
      clearSpotlight();
    }
  }
  // Progressive MDN View Transitions helper (synchronous fallback when unavailable or eco/reduced-motion)
  window.fsTransition=fn=>{
    if(isMotionOff()||document.hidden||typeof document.startViewTransition!=='function'){fn();return;}
    try{document.startViewTransition(fn);}catch{fn();}
  };
  systemMotion.addEventListener('change',stopMotion);
  new MutationObserver(stopMotion).observe(document.body,{attributes:true,attributeFilter:['data-motion']});
  new MutationObserver(stopMotion).observe(document.documentElement,{attributes:true,attributeFilter:['data-fsp-eco']});
  // Subtle rAF-throttled specular pointer spotlight on primary cards (fine pointers only)
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'||isMotionOff()||document.hidden)return;
    const card=e.target?.closest?.(SPOTLIGHT_SEL)||null;
    if(card!==activeSpot){clearSpotlight();activeSpot=card;}
    if(!card)return;
    spotX=e.clientX;spotY=e.clientY;
    if(spotRaf)return;
    spotRaf=requestAnimationFrame(()=>{
      spotRaf=0;
      if(!activeSpot||isMotionOff())return;
      const r=activeSpot.getBoundingClientRect();
      activeSpot.style.setProperty('--mx',Math.round(spotX-r.left)+'px');
      activeSpot.style.setProperty('--my',Math.round(spotY-r.top)+'px');
    });
  },{passive:true});
  document.addEventListener('pointerleave',clearSpotlight,{passive:true});
  document.addEventListener('click',e=>{
    const button=e.target.closest('button:not(:disabled),.starter-pill');
    if(!button||isMotionOff())return;
    // Productive rule (Apple HIG / Carbon / Animations.dev): no rubber-band bounce on routine utility buttons.
    const isFocal=button.matches('#quickAskSendBtn,#agQuickOrchestrateBtn,#mcpVerifyAllBtn,.ag-mission-btn');
    if(isFocal||document.body.dataset.motion==='lively'){
      play(button,[{scale:'.97'},{scale:'1.016'},{scale:'1'}],170,'cubic-bezier(.34,1.35,.64,1)');
    }
    if(isFocal){
      const existing=document.querySelectorAll('.fs-ripple');
      if(existing.length>=2)existing[0].remove();
      const rect=button.getBoundingClientRect();
      const ring=document.createElement('i');
      ring.className='fs-ripple';ring.setAttribute('aria-hidden','true');
      ring.style.left=(e.detail?e.clientX:rect.left+rect.width/2)+'px';
      ring.style.top=(e.detail?e.clientY:rect.top+rect.height/2)+'px';
      document.body.append(ring);
      ring.addEventListener('animationend',()=>ring.remove(),{once:true});
      setTimeout(()=>ring.remove(),600);
    }
    if(document.body.dataset.motion!=='lively'||!button.matches('.starter-pill,.team-preset-btn,#quickAskSendBtn'))return;
    const rect=button.getBoundingClientRect();
    for(let i=0;i<6;i++){
      const dot=document.createElement('i');
      dot.className='fs-feedback';dot.setAttribute('aria-hidden','true');
      dot.style.left=(e.detail?e.clientX:rect.left+rect.width/2)+'px';
      dot.style.top=(e.detail?e.clientY:rect.top+rect.height/2)+'px';
      document.body.append(dot);
      const angle=Math.PI*i/3;
      const a=play(dot,[{opacity:.72,translate:'0px 0px'},{opacity:0,translate:Math.cos(angle)*26+'px '+Math.sin(angle)*26+'px',scale:'.2'}],360);
      if(a)a.finished.catch(()=>{}).finally(()=>dot.remove());else dot.remove();
    }
  },true);
  if(input)input.addEventListener('focus',()=>play($('quickAskCard'),[{translate:'0 2px',scale:'.997'},{translate:'0 0',scale:'1'}],180,'cubic-bezier(0,0,0,1)'));
  for(const id of ['pct','qtxt','toast','reviewStatus','workQueueStatus','memToast','currentRoute','pageInfo','diagnosticsBody']){
    const el=$(id);if(!el)continue;
    let last=el.textContent;
    new MutationObserver(()=>{
      if(el.textContent===last)return;
      last=el.textContent;
      // Subtle Animations.dev text swap cross-fade with light blur (compositor-friendly, zero layout shift)
      if(last&&el.getClientRects().length) play(el,[{opacity:.4,translate:'0 3px',filter:'blur(1.5px)'},{opacity:1,translate:'0 0',filter:'blur(0)'}],160,'cubic-bezier(0,0,0,1)');
    }).observe(el,{childList:true,subtree:true,characterData:true});
  }
  document.addEventListener('toggle',e=>{
    if(!e.target.open||!e.target.matches('details')||isMotionOff())return;
    const items=e.target.querySelectorAll('.starter-pill,.team-preset-btn,.ag-conv-row,.mcp-v4-native-row');
    // Compact Carbon productive stagger (<= 5 items × 18ms, never invisible flash)
    [...items].slice(0,6).forEach((el,i)=>play(el,[{translate:'0 4px',opacity:.28},{translate:'0 0',opacity:1}],150+Math.min(i,5)*18,'cubic-bezier(0,0,0,1)'));
  },true);
  window.panelLimits=()=>({quotaPct:Number($('limitQuota')?.value||0),minutes:Number($('limitMinutes')?.value||20),turns:Number($('limitTurns')?.value||24),attempts:Number($('limitAttempts')?.value||3)});
  window.requestContext=()=>({allowCostIncrease:Boolean($('allowCostIncrease')?.checked),taskNote:($('taskNote')?.value||'').trim(),reviewOnly:Boolean($('reviewOnly')?.checked),skipMemory:Boolean($('skipMemory')?.checked),limits:window.panelLimits(),account:S.activeAccountId||'default'});
  window.clearTaskNote=sent=>{const el=$('taskNote');if(el&&sent===el.value.trim()){el.value='';el.oninput?.()}};
  window.refreshAccountLabel=()=>{const el=$('sendingAccount');if(el)el.textContent='Compte · '+(S.activeAccountId||'par défaut')+(S.autoAccountFailover?' · bascule automatique activée':' · sans bascule')};
  if(more&&input){
  const fields=document.createElement('div');
  fields.className='fs-controls';
  fields.innerHTML='<details class="fs-fold"><summary>Limites de la demande</summary><label>Quota FS estimé en % (0 sans plafond) <input id="limitQuota" type="number" value="0" min="0" max="100"></label><label>Minutes <input id="limitMinutes" type="number" value="20" min="1" max="120"></label><label>Tours d’outils <input id="limitTurns" type="number" value="24" min="1" max="80"></label><label>Essais de génération <input id="limitAttempts" type="number" value="3" min="1" max="6"></label><label><input id="allowCostIncrease" type="checkbox"> Autoriser pour cet envoi un repli plus coûteux ou de coût inconnu, dans la limite fixée</label><p class="f-help">Limites partagées en équipe et en duel, avec au moins un essai par membre. Le coût facturé dépend du fournisseur.</p></details>'+
    '<label><input id="skipMemory" type="checkbox"> Ignorer la mémoire pour cet envoi</label>'+
    '<div><button class="btn ghost sm" id="keepDraft">Sauver dans le trousseau</button><button class="btn ghost sm" id="readDraft">Reprendre</button><button class="btn ghost sm" id="eraseDraft">Effacer le brouillon</button></div>'+
    '<button class="btn ghost sm" id="suggestTest">Détecter la commande de test</button>'+
    '<button class="btn ghost sm" id="compareRoutes">Comparer les routages hors ligne</button><div class="fs-output" role="status" id="toolResult" hidden></div>';
  more.append(fields);
  const scope=document.createElement('div');scope.className='fs-controls';
  scope.innerHTML='<label><input id="reviewOnly" type="checkbox"> Revue obligatoire avant écriture</label><p class="f-help">La réponse proposera des fichiers complets. Aucune commande ni modification automatique.</p><label>Consigne pour cette tâche uniquement<textarea id="taskNote" rows="2" maxlength="1600" placeholder="Ex. Conserver les noms existants"></textarea></label><div id="taskContext" class="f-help" role="status"></div>';
  fields.prepend(scope);
  const note=$('taskNote');
  note.oninput=()=>{$('taskContext').textContent=note.value?'Portée · prochaine demande. Cette consigne ne sera pas ajoutée à la mémoire.':''};
  $('skipMemory').onchange=()=>{const ex=$('memoryExcerpt');if(ex)ex.textContent=$('skipMemory').checked?'Nouvelle session sans mémoire de projet.':''};
  const account=document.createElement('small');account.id='sendingAccount';account.className='f-help';
  more.before(account);
    window.refreshAccountLabel();
  const show=text=>{const out=$('toolResult');out.hidden=false;out.textContent=text};
  function bind(id,work){
    const button=$(id);if(!button)return;
    button.onclick=async()=>{
      if(button.disabled)return;
      button.disabled=true;button.setAttribute('aria-busy','true');
      const timer=setTimeout(()=>show('Opération en cours…'),500);
      try{await work()}catch(error){show(error.message)}
      finally{clearTimeout(timer);button.disabled=false;button.removeAttribute('aria-busy')}
    };
  }
  for(const [id,action] of [['keepDraft','save'],['readDraft','read'],['eraseDraft','delete']]){
    bind(id,async()=>{
      const root=wsConfirmedRoot(),text=input.value;
      if(!root)throw Error('Confirmez votre dossier avant de gérer un brouillon.');
      const result=await api('/api/project-draft',{root,action,text:action==='save'?text:undefined});
      if(action==='read'&&result.value){
        if(root!==wsConfirmedRoot()||text!==input.value)throw Error('La demande ou le projet a changé.');
        if(input.value && !await panelDecision('Remplacer la saisie ?',result.value.slice(0,200)))return;
        input.value=result.value;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
      }
      show(result.message);
    });
  }
  bind('suggestTest',async()=>{
    const root=wsConfirmedRoot(),r=await api('/api/test-command',{root});
    show(r.message||r.error);
    if(!r.cmd)return;
    if(!r.allowed){show(r.message+' Le mode Complet est requis pour lancer cette commande.');return}
    if(S.actionMode||await panelDecision('Exécuter '+r.cmd+' ?',root+' · les scripts du projet peuvent modifier des fichiers et accéder au réseau.')){
      show('Tests en cours…');const result=await api('/api/test-command',{root,run:true,signature:r.signature});show(result.message||result.error);
    }
  });
  bind('compareRoutes',async()=>{
    const result=await api('/api/routes/compare',{task:input.value});
    show(result.source+'\n'+result.rows.map(row=>row.profile+' · '+row.model+'\n'+row.reason).join('\n\n'));
  });
  }
  const fileToolsEl=$('fileTools');
  if(fileToolsEl){
  const doc=document.createElement('section');
  doc.id='documentCompare';
  doc.innerHTML='<div class="fs-controls"><input id="leftDoc" aria-label="Premier fichier" placeholder="Fichier du projet ou chemin absolu"><input id="rightDoc" aria-label="Second fichier" placeholder="Seconde version facultative"><label>Page, feuille ou diapositive <input type="number" min="1" id="docSection"></label><label>Dernière page PDF <input id="docEnd" type="number" min="1"></label><label><input type="checkbox" id="docOCR"> OCR local sur PDF sans texte</label><button class="btn ghost sm" id="compareDocuments">Afficher</button><div class="fs-output" role="status" hidden></div></div>';
  fileToolsEl.append(doc);
  let compareSeq=0;
  $('compareDocuments').onclick=async e=>{
    const b=e.currentTarget,output=doc.querySelector('.fs-output');
    if(b.disabled)return;
    const seq=++compareSeq;
    b.disabled=true;b.setAttribute('aria-busy','true');output.hidden=false;output.textContent='Extraction locale…';
    try {
      const left=$('leftDoc').value.trim(),right=$('rightDoc').value.trim();
      if(!left)throw Error('Indiquez le fichier à lire.');
      const approved=[left,right].filter(name=>/^(?:[a-z]:|[\\/])/i.test(name));
      if(approved.length&&!await panelDecision('Autoriser cette lecture locale ?',approved.join('\n')+'\nAccès limité à cette lecture, sans envoi au modèle.'))throw Error('Lecture annulée');
      const result=await api('/api/documents/compare',{root:wsConfirmedRoot(),left,right,approved,endPage:Number($('docEnd').value)||undefined,section:Number($('docSection').value)||undefined,ocr:$('docOCR').checked});
      if(seq!==compareSeq)return;
      if(result.content!==undefined){output.textContent=(result.partial?'Extrait tronqué\n':'')+result.content;return}
      output.textContent=(result.partial?'Extraction partielle · ':'')+result.changes.length+' différence(s)\n'+result.changes.map(c=>[c.before.section||'', 'Ligne '+c.before.line+' → '+c.after.line,'− '+c.removed,'+ '+c.added].join('\n')).join('\n');
    }catch(error){if(seq===compareSeq)output.textContent=error.message}finally{if(seq===compareSeq){b.disabled=false;b.removeAttribute('aria-busy')}}
  };
  }
  const nav=$('mainTabs');
  nav.addEventListener('keydown',e=>{
    if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return;
    const tabs=[...nav.querySelectorAll('.tab-btn')],index=tabs.indexOf(e.target);
    if(index<0)return;
    e.preventDefault();e.stopImmediatePropagation();
    const next=tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
    next.click();next.focus();
  },true);
})();

(()=>{
 let state,point;
 const canvas=$('maskImage');if(!canvas||!$('browserAccess'))return;const ctx=canvas.getContext('2d');
 function clear(){canvas.width=1;$('maskTools').hidden=true;point=null}
 const loc=e=>{const b=canvas.getBoundingClientRect();return [(e.clientX-b.left)*canvas.width/b.width,(e.clientY-b.top)*canvas.height/b.height]};
 canvas.onpointerdown=e=>{point=loc(e);canvas.setPointerCapture(e.pointerId)};
 canvas.onpointercancel=()=>point=null;
 canvas.onpointerup=e=>{if(!point)return;const [x,y]=loc(e);ctx.fillStyle='black';ctx.fillRect(point[0],point[1],x-point[0],y-point[1]);point=null};
 $('maskClear').onclick=clear;
 let refreshSeq=0;
 async function refresh(op,extra={}){
  const seq=++refreshSeq;
  const prior=state;
  const btns=['accessRead','accessStop','accessOnce','accessShot','maskShare'].map(id=>$(id)).filter(Boolean);
  if(op&&op!=='stop')btns.forEach(b=>{b.disabled=true});
  try{
   const r=await api('/api/chrome/access',{id:prior?.id,origin:prior?.origin,ticket:prior?.request?.ticket,op,...extra});
   if(seq!==refreshSeq)return;
   if(op==='stop'){state=null;clear();$('accessInfo').textContent='Session fermée';$('accessOnce').hidden=true;return}
   if(op==='preview'){
    const img=new Image();img.src=r.image;await img.decode();
    if(seq!==refreshSeq||prior!==state||!$('browserAccess').open)return;
    canvas.width=img.width;canvas.height=img.height;ctx.drawImage(img,0,0);$('maskTools').hidden=false;return;
   }
   if(op==='share'||r.origin!==prior?.origin||r.id!==prior?.id)clear();
   state=r;
   $('accessInfo').textContent=r.origin+' · onglet '+r.id+(r.until?' · lecture jusqu’à '+new Date(r.until).toLocaleTimeString():' · lecture non autorisée')+(op==='share'?' · capture prête pour un partage':'');
   $('accessLog').textContent=(r.history||[]).map(x=>new Date(x.time).toLocaleTimeString()+' '+x.action+' · '+x.result).join(' / ');
   $('accessOnce').hidden=!r.request;
   if(r.request)$('accessOnce').textContent='Autoriser une fois · '+r.request.action+' · '+r.request.destination;
  }catch(e){
   if(seq!==refreshSeq)return;
   clear();state=null;$('accessOnce').hidden=true;$('accessInfo').textContent=e.message;
  }finally{
   if(seq===refreshSeq)btns.forEach(b=>{b.disabled=false});
  }
 }
 $('browserAccess').ontoggle=()=>$('browserAccess').open?refresh():clear();
 $('chromeExtRefreshBtn').addEventListener('click',()=>{if($('browserAccess').open)refresh()});
 $('accessRead').onclick=()=>refresh('allow',{minutes:Number($('accessMinutes').value)});
 $('accessStop').onclick=()=>refresh('stop');
 $('accessOnce').onclick=()=>refresh('once');
 $('accessShot').onclick=()=>refresh('preview');
 $('maskShare').onclick=()=>refresh('share',{image:canvas.toDataURL()});
})();

(()=>{
 const host=$('moreAsk');if(!host)return;
 const el=document.createElement('details');el.className='fs-fold';el.id='profileBox';
 el.innerHTML='<summary>Préférences du projet</summary><p>Limites, mémoire et connecteurs MCP déjà activés. Aucun accès supplémentaire ne sera accordé.</p><label><input id="restrictHub" type="checkbox"> Limiter les connecteurs à la sélection</label><div id="hubChoices"></div><textarea id="projectJson" aria-label="Profil à importer ou copier" placeholder="Collez un profil JSON"></textarea><button id="profileExport">Exporter en JSON</button><button id="profileReview">Prévisualiser</button><button id="profileSave" hidden>Confirmer les changements</button><pre id="profileDiff" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>';
 host.append(el);
 let root,proposal;
 const info=text=>$('profileDiff').textContent=text;
 function render(r){
   const p=r.next;
   $('limitQuota').value=p.limits.quotaPct??0;$('limitMinutes').value=p.limits.minutes;$('limitTurns').value=p.limits.turns;$('limitAttempts').value=p.limits.attempts;
   $('skipMemory').checked=p.skipMemory;$('restrictHub').checked=!!p.connectors;
   $('hubChoices').replaceChildren();
   for(const row of r.list){
    const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.value=row.id;c.checked=p.connectors?.includes(row.id)??true;
    l.append(c,row.id+' · '+(row.category||'MCP')+(row.duplicates.length?' · même service que '+row.duplicates.join(', '):row.alternatives?.length?' · alternatives possibles : '+row.alternatives.join(', '):''));
    $('hubChoices').append(l);
   }
 }
 const form=()=>({version:1,limits:window.panelLimits(),skipMemory:$('skipMemory').checked,connectors:$('restrictHub').checked?[...$('hubChoices').querySelectorAll('input:checked')].map(c=>c.value):null});
 function reset(){proposal=null;$('profileSave').hidden=true;info('')}
 async function request(data={}){
   const previous=root,r=await api('/api/project-profile',{root,...data});
   if(previous!==root||root!==wsConfirmedRoot())throw Error('Projet modifié');
   if(!r?.next)throw Error(r?.error||'Profil indisponible');return r;
 }
 const safe=fn=>async()=>{try{await fn()}catch(e){reset();info(e.message)}};
 const sync=safe(async()=>{
   const next=wsConfirmedRoot();
   if(next===root)return;
   if(root){$('taskNote').value='';$('taskNote').oninput()}root=next;reset();$('projectJson').value='';render({list:[],next:{limits:{minutes:20,turns:24,attempts:3}}});
   if(root)render(await request());
 });
 window.syncProjectProfile=sync;sync();
 el.ontoggle=safe(async()=>{if(el.open&&root){const r=await request();render({...r,next:form().connectors===null?form():{...form(),connectors:r.current.connectors}})}});
 $('profileExport').onclick=()=>{reset();$('projectJson').value=JSON.stringify(form(),null,2);$('projectJson').select();info('Copiez le JSON sélectionné.')};
 el.oninput=e=>{reset();if(e.target!==$('projectJson'))$('projectJson').value=''};
 for(const id of ['limitQuota','limitMinutes','limitTurns','limitAttempts','skipMemory'])$(id).addEventListener('input',()=>{reset();$('projectJson').value=''});
 $('profileReview').onclick=safe(async()=>{
   const btn=$('profileReview');if(btn.disabled)return;btn.disabled=true;btn.setAttribute('aria-busy','true');
   try{
     reset();const raw=$('projectJson').value.trim(),r=await request({profile:raw?JSON.parse(raw):form()});
     proposal=r.next;info('Enregistré\n'+JSON.stringify(r.current,null,2)+'\nProposé\n'+JSON.stringify(proposal,null,2));$('profileSave').hidden=false;
   }finally{btn.disabled=false;btn.removeAttribute('aria-busy')}
 });
 $('profileSave').onclick=safe(async()=>{
   const btn=$('profileSave');if(!proposal||btn.disabled)return;btn.disabled=true;btn.setAttribute('aria-busy','true');
   try{
     const r=await request({profile:proposal,save:true});render(r);reset();info('Profil enregistré pour ce projet.');
   }finally{btn.disabled=false;btn.removeAttribute('aria-busy')}
 });
})();

(()=>{
 let bridgeSeq=0;
 if($('checkBridges'))$('checkBridges').onclick=async()=>{
  const btn=$('checkBridges'),results=$('bridgeResults');if(!results||btn.disabled)return;
  const seq=++bridgeSeq;btn.disabled=true;btn.setAttribute('aria-busy','true');results.textContent='Vérification en cours…';
  try{
   const {items}=await api('/api/bridge-diagnostics',{});
   if(seq!==bridgeSeq)return;
   results.replaceChildren(...items.map(item=>{
    const row=document.createElement('p'),title=document.createElement('strong');
    title.textContent=item.name+' · '+item.status;
    row.append(title,document.createElement('br'),item.version,document.createElement('br'),item.expected);
    return row;
   }));
  }catch(e){if(seq===bridgeSeq)results.textContent=e.message}
  finally{if(seq===bridgeSeq){btn.disabled=false;btn.removeAttribute('aria-busy')}}
 };
 const select=$('desktopTarget'),out=$('desktopStatus');
 if(!select||!out||!$('desktopScope'))return;
 let desktopSeq=0;
 const desktopBtns=['desktopList','desktopAllow','desktopEnd'].map(id=>$(id)).filter(Boolean);
 async function send(op){
   const seq=++desktopSeq;
   if(op!=='status')desktopBtns.forEach(b=>{b.disabled=true;b.setAttribute('aria-busy','true')});
   try{
    const pid=Number(select.value),hwnd=Number(select.selectedOptions[0]?.dataset.hwnd);
    const r=await api('/api/desktop-access',{op,pid,hwnd,minutes:Number($('desktopDuration').value),shots:$('desktopShots').checked,allowInput:$('desktopInput').checked});
    if(seq!==desktopSeq)return;
    if(r.error)throw Error(r.error);
    if(r.windows){
      select.replaceChildren(new Option('Choisir une fenêtre',''));
      for(const w of r.windows){const o=new Option(w.processName+' · '+w.title,w.pid);o.dataset.hwnd=w.hwnd;select.append(o)}
    }
    const g=r.grant||r;
    out.textContent=g.until?'PID '+g.pid+' · fin à '+new Date(g.until).toLocaleTimeString()+(g.shots?' · captures autorisées':' · sans capture')+(g.allowInput?' · contrôle':' · consultation'):'Aucune session en cours';
   }catch(e){if(seq===desktopSeq)out.textContent=e.message}
   finally{if(seq===desktopSeq)desktopBtns.forEach(b=>{b.disabled=false;b.removeAttribute('aria-busy')})}
 }
 $('desktopScope').ontoggle=()=>{if($('desktopScope').open)send('status')};
 $('desktopList').onclick=()=>send('list');$('desktopAllow').onclick=()=>send('allow');$('desktopEnd').onclick=()=>send('stop');
})();

(()=>{
 const el=document.createElement('details');el.className='fs-fold';
 el.innerHTML='<summary>Rejouer les événements exportés</summary><p>Simulation locale de la chronologie. Aucune commande ne sera exécutée.</p><input type="file" accept=".json" aria-label="Événements JSON" style="max-width:100%"><pre class="fs-output" role="status" hidden></pre>';
 $('logList').before(el);
 el.querySelector('input').onchange=async e=>{
  const file=e.target.files[0],out=el.querySelector('pre');if(!file)return;
  out.hidden=false;
  try{
    if(file.size>500000)throw Error('Fichier de 500 Ko maximum.');
    const {summary,timeline}=assertOk(await api('/api/reproduction',{replay:JSON.parse(await file.text())}));
    out.textContent=summary.status+' · '+summary.events+' événements · '+summary.errors+' erreurs · '+summary.failedCommands+' commandes en échec\n'+timeline.map(x=>'+'+x.elapsed+' ms · '+x.kind+' · '+x.status).join('\n');
  }catch(err){out.textContent=err.message}
 };
})();

(()=>{
 const dialog=document.createElement('dialog');dialog.id='duelDialog';
 dialog.innerHTML='<form method="dialog"><button class="btn ghost sm">Fermer</button></form><h3>Comparer les réponses</h3><p>Vérifiez la justesse, les sources et les contraintes de la demande. Les temps et les coûts estimés sont indiqués séparément.</p><div class="versions"></div>';
 document.body.append(dialog);
 document.addEventListener('click',e=>{
  const id=e.target.closest('[data-compare-duel]')?.dataset.compareDuel;if(!id)return;
  const pair=(S.history||[]).filter(j=>j.duelId===id).slice(0,2);
  if(pair.length!==2){flash('La seconde réponse est encore attendue ou absente de l’historique.','toast',true);return}
  const grid=dialog.querySelector('.versions');grid.replaceChildren();
  for(const row of pair){
   const col=document.createElement('article');
   const add=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;col.append(el);return el};
   add('h4',row.model||'Modèle inconnu');
   const q=row.quotaEstimate;
   const cost=!q||q.exempt?'quota non confirmé':'quota estimé '+q.deltaPct+' %';
   add('p',(row.timing?.total??'—')+' ms · '+cost+' · '+(row.filesRead||[]).length+' fichiers lus · '+(row.commandsRun||[]).length+' commandes');
   add('pre',row.response||row.error||'Sans réponse');
   if(row.response){
    const button=add('button','Choisir et copier');button.className='btn ghost sm';
    let copyTimer=null;
    button.onclick=async()=>{
      const ok=await copyText(row.response);
      button.textContent=ok?'✓ Réponse copiée':'Copie indisponible';
      button.classList.toggle('is-copied',ok);
      clearTimeout(copyTimer);
      copyTimer=setTimeout(()=>{button.textContent='Choisir et copier';button.classList.remove('is-copied');},1600);
    };
   }
   grid.append(col);
  }
  if(!dialog.open)dialog.showModal();
 });
})();
