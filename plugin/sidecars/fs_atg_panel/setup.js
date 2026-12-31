(()=>{
 const by=id=>document.getElementById(id);
 const node=(type,cls,text)=>{const el=document.createElement(type);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el};
 const modes=[
  ['review','Validation','Chaque commande et chaque action de contrôle attendent votre accord.','✓'],
  ['auto','Auto','Les vérifications simples passent seules. Les autres commandes demandent votre accord.','✦'],
  ['autonomous','Autonome','Les commandes admises et les applications autorisées peuvent agir sans nouvelle question.','↗']
 ];
 const flows=[
  ['priority','France Student en priorité','Déléguer les tâches tant que la réserve le permet.'],
  ['balanced','Équilibré','Partager le travail entre Antigravity et France Student.'],
  ['manual','À ma demande','Garder la main dans Antigravity. Déléguer seulement sur demande.'],
  ['only','France Student uniquement','Utiliser exclusivement France Student pour les tâches déléguées.']
 ];
 const button=(label,cls,fn)=>{const b=node('button',cls,label);b.type='button';b.onclick=fn;return b};
 const wizard=node('dialog','gs-wizard');wizard.id='guidedSetup';wizard.setAttribute('aria-labelledby','gsTitle');
 const top=node('header','gs-top'),body=node('div','gs-content'),foot=node('footer','gs-foot'),notice=node('div','gs-notice');
 notice.setAttribute('role','status');
 const card=node('div','gs-layout');card.append(top,body,notice,foot);wizard.append(card);
 const bar=node('div','gs-bar');bar.id='guidedBar';
 const ask=node('dialog','gs-ask');ask.id='guidedQuestion';ask.setAttribute('aria-labelledby','gsAsk');
 document.body.append(wizard,ask);
 let current,step=0,mode,freq,features=false,stopped=false,busy=false,active,reopened=false,refreshing=false,epoch=0;
 const settings=data=>api('/api/guided',data);
 function error(e){notice.textContent=e.message||String(e)}
 function applyMode(){
  settingsSaveSeq++;
  Object.assign(S,{actionMode:current.mode,permissionMode:'full',useClientTools:true,autoDelegate:current.frequency!=='manual',
   quotaStrategy:({balanced:'balanced',only:'fs_only'})[current.frequency]||'fs_priority'});
  if(typeof render==='function'&&stateLoad==='ready')render();
  showBar();void poll();
 }
 function showBar(){
  bar.replaceChildren();
  const head=node('div','gs-bar-head');
  const freqCycle=['priority','balanced','only','manual'];
  const freqMeta={
   priority:{label:'Auto · Priorité FS',auto:true,help:'Antigravity délègue automatiquement code, debug et analyses à France Student (clic pour changer)'},
   balanced:{label:'Auto · Mix',auto:true,help:'Petites retouches Antigravity, tâches moyennes/lourdes déléguées à France Student (clic pour changer)'},
   only:{label:'Auto · FS seul',auto:true,help:'Antigravity délègue systématiquement à France Student (clic pour changer)'},
   manual:{label:'Manuel',auto:false,help:'Délégation uniquement sur /fs ou demande explicite (clic pour réactiver Auto)'}
  };
  const curFreq=freqMeta[current.frequency]?current.frequency:'priority';
  const meta=freqMeta[curFreq];
  const autoPill=node('span','gs-auto-pill'+(meta.auto?' is-auto':''));
  autoPill.id='heroAutoPill';
  autoPill.title=meta.help;
  const dot=node('span','dot');dot.setAttribute('aria-hidden','true');
  autoPill.append(dot,node('span','',meta.label));
  const cfgBtn=button('','gs-config',()=>open(0));
  cfgBtn.title='Configurer l’autonomie et les connecteurs';
  cfgBtn.innerHTML='<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.79 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>Configurer</span>';
  const right=node('div','gs-bar-right');
  right.append(autoPill,cfgBtn);
  head.append(node('span','gs-bar-title',current.limited?'Accès limité':'Autonomie'),right);
  const group=node('div','gs-modes');group.setAttribute('role','group');group.setAttribute('aria-label','Autonomie des actions');
  for(const [id,title,help] of modes){
   const b=button(title,'',async()=>{
    if(current.mode===id&&!current.limited)return;
    const ok=await panelDecision('Activer le mode '+title+' ?',help+'\nAutorise les écritures et les commandes du projet. Les refus et les autorisations de fenêtre restent actifs.');
    if(!ok)return;
    try{current=await settings({op:'save',mode:id,confirmed:true});applyMode()}
    catch(e){flash(e.message,'toast',true)}
   });
   b.title=help;b.dataset.guidedMode=id;b.setAttribute('aria-pressed',String(!current.limited&&current.mode===id));group.append(b);
  }
  bar.append(head,group);
 }
 function showChoice(list,selected,change){
  const group=node('div','gs-choices');group.setAttribute('role','group');
  for(const [id,label,help,icon] of list){
   const b=button('','gs-option',()=>{
    change(id);
    for(const child of group.children)child.setAttribute('aria-pressed',String(child===b));
   });
   b.dataset.pickMode=id;b.setAttribute('aria-pressed',String(selected===id));
   if(icon)b.append(node('i','gs-icon',icon));
   const copy=node('span');copy.append(node('strong','',label),node('small','',help));b.append(copy,node('span','gs-dot'));group.append(b);
  }
  body.append(group);
 }
 function hero(){
  const scene=node('div','gs-scene'),logo=node('div','gs-logo');
  logo.setAttribute('aria-hidden','true');
  const brandSvg=document.querySelector('.brand-logo svg');
  if(brandSvg){
   const svg=brandSvg.cloneNode(true);
   svg.removeAttribute('width');svg.removeAttribute('height');
   logo.append(svg);
  }else{
   const img=node('img');
   img.src=document.querySelector('link[rel=icon]')?.href||'';
   img.alt='France Student';
   logo.append(img);
  }
  const orbit=node('div','gs-orbit');
  for(let i=0;i<8;i++){const spark=node('i');spark.style.setProperty('--i',i);orbit.append(spark)}
  scene.append(orbit,logo);return scene;
 }
 async function finish(skip){
  if(skip&&reopened&&!busy){epoch++;wizard.close();return}
  if(busy){if(!by('gsInstall'))return;stopped=true;notice.textContent='Arrêt après le connecteur en cours…';return}
  busy=true;
  try{
   current=await settings({op:'save',skip,mode,frequency:freq,features,confirmed:!skip});
   epoch++;wizard.close();if(!skip)applyMode();else showBar();
   flash(skip?'Préférences conservées.':'Configuration enregistrée.');
  }catch(e){error(e)}finally{busy=false}
 }
 function open(index){
  if(wizard.open)return;
  reopened=current.finished;step=index;freq=current.frequency||'balanced';mode=current.mode||'auto';features=false;
  wizard.showModal();render();
 }
 function render(){
  const round=++epoch;
  body.replaceChildren();body.scrollTop=0;top.replaceChildren();foot.replaceChildren();notice.textContent='';
  const names=['Bienvenue','Délégation','Connecteurs','Autonomie','Récapitulatif'];
  const rail=node('div','gs-rail');rail.setAttribute('aria-label','Étape '+(step+1)+' sur 5');
  for(let i=0;i<5;i++)rail.append(node('i',i<=step?'on':''));
  top.append(node('span','gs-brand','FSATG'),rail,node('span','gs-count',(step+1)+' / 5'));
  const title=node('h1','gs-title',['Bienvenue sur FSATG','Qui prend la main ?','Vos applications','À vous de décider','Tout est prêt ?'][step]);
  title.id='gsTitle';title.tabIndex=-1;
  const intro=node('p','gs-intro',[
   'Retrouvez France Student dans Antigravity. Choisissez vos outils et décidez quand demander votre accord.',
   'À quelle fréquence Antigravity doit-il déléguer à France Student ?',
   'Découvrez les connecteurs MCP compatibles avec ce PC. Vous choisissez ceux à installer.',
   'Un seul réglage pour les commandes, les applications et le contrôle du bureau.',
   'Ces préférences peuvent être modifiées depuis l’accueil.'
  ][step]);
  const next=button(step===4?'Appliquer et ouvrir':'Continuer','gs-primary',()=>step===4?finish(false):(step++,render()));
  const skip=button(reopened?'Fermer':'Passer','gs-skip',()=>finish(true));
  skip.id='gsSkip';next.id='gsNext';
  const row=node('div','gs-controls');
  if(step)row.append(button('Retour','gs-back',()=>{if(!busy){step--;render()}}));
  row.append(next);foot.append(row,skip);
  if(!step){
   body.append(hero(),title,intro);
   const preview=node('div','gs-preview');
   for(const [number,label,desc] of [
    ['01','Répartir le travail','Équilibrez la délégation entre Antigravity et France Student.'],
    ['02','Installer les connecteurs','Activez à la carte les outils MCP détectés sur ce PC.'],
    ['03','Régler l’autonomie','Définissez quand agir seul ou demander votre accord.']
   ]){
    const line=node('div','gs-preview-row'),badge=node('span','gs-preview-num',number),copy=node('div','gs-preview-copy');
    copy.append(node('b','',label),node('small','',desc));
    line.append(badge,copy);preview.append(line);
   }
   body.append(preview);
  }else body.append(title,intro);
  if(step===1)showChoice(flows,freq,id=>freq=id);
  if(step===2){
   const detect=button('Détecter les connecteurs','gs-outline',async()=>{
    detect.disabled=true;notice.textContent='Détection locale en cours…';detect.classList.add('loading');
    try{
     const res=await api('/api/guided/catalog',{});
     if(epoch!==round)return;
     detect.remove();notice.textContent='';catalog(res.items||[],next,skip);
    }catch(e){if(epoch===round){error(e);detect.disabled=false;detect.classList.remove('loading')}}
   });
   detect.id='gsDetect';body.append(detect,node('p','gs-note','La détection recherche les logiciels et runtimes installés. Aucun connecteur ne sera activé sans votre choix.'));
   next.textContent='Continuer sans installer';
  }
  if(step===3){
   showChoice(modes,mode,id=>mode=id);
   const box=node('label','gs-extra'),check=node('input');check.type='checkbox';check.id='gsFeatures';check.checked=features;check.onchange=()=>features=check.checked;
   box.append(check,node('b','','Activer les fonctions complémentaires'));body.append(box,node('p','gs-note','Recherche web, Canvas, médias, raisonnement, compression, routage intelligent, Chrome et bureau. Sans sélection, vos réglages sont conservés.'));
  }
  if(step===4){
   const summary=node('dl','gs-summary');
   for(const [name,value] of [['Délégation',flows.find(r=>r[0]===freq)?.[1]],['Autonomie',modes.find(r=>r[0]===mode)[1]],['Fonctions',features?'Activer les compléments':'Conserver mes réglages']]){
    summary.append(node('dt','',name),node('dd','',value));
   }
   body.append(summary,node('p','gs-note','Appliquer autorise les écritures et les commandes du projet. Les installations déjà effectuées sont conservées. Les applications refusées, la fenêtre et la durée autorisées ainsi que le quota restent protégés.'));
   if(mode==='autonomous')body.append(node('p','gs-caution','Les scripts peuvent modifier ou supprimer des fichiers avec vos droits. Utilisez ce mode sur un projet de confiance.'));
  }
  title.focus({preventScroll:true});
 }
 function catalog(items,next,skip){
  const ready=items.filter(x=>!x.reason);
  const controls=node('div','gs-controls'),choices=node('div','gs-catalog'),entries=[];
  const install=button('Installer la sélection','gs-outline',async()=>{
   if(busy)return;
   const selected=entries.filter(x=>x.check.checked&&!x.check.disabled);
   if(!selected.length)return;
   stopped=false;busy=true;install.disabled=true;next.disabled=true;skip.textContent='Arrêter et passer';
   for(const entry of entries)entry.check.disabled=true;
   const progress=node('progress','gs-progress');progress.max=selected.length;progress.value=0;
   notice.replaceChildren(progress);const stat=node('span');notice.append(stat);
   let count=0;
   try{
    for(const entry of selected){
     if(stopped)break;
     stat.textContent=(progress.value+1)+' / '+selected.length+' · '+entry.item.name;
     entry.status.textContent='Installation…';
     try{
      const res=await api('/api/guided/install',{id:entry.item.id,confirmed:true});
      if(!res.ok)throw Error(res.message||'Installation non confirmée');
      entry.done=true;count++;entry.status.textContent=res.message||'Configuration enregistrée.';
     }catch(e){entry.status.textContent=e.message;entry.status.classList.add('failed')}
     progress.value++;
    }
   }finally{
    busy=false;stat.textContent=count+' configuration(s) confirmée(s) sur '+selected.length+'. Les détails restent dans la liste.';
    for(const entry of entries){entry.check.disabled=!!entry.done;if(entry.done)entry.check.checked=false}
    next.disabled=false;skip.textContent=reopened?'Fermer':'Passer';sync();
    if(stopped)await finish(true);
   }
  });
  install.id='gsInstall';next.textContent='Continuer';
  function sync(){
   const n=entries.filter(x=>x.check.checked&&!x.check.disabled).length;
   install.disabled=!n;install.textContent='Installer la sélection ('+n+')';
  }
  for(const item of items){
   const label=node('label','gs-connector'),check=node('input');check.type='checkbox';check.disabled=!!item.reason;
   const desc=node('span'),status=node('small','',item.reason||item.origin);
   desc.append(node('b','',item.name),status);label.append(check,desc);choices.append(label);
   if(!item.reason){entries.push({item,check,status});check.onchange=sync}
  }
  body.append(node('b','gs-sub',ready.length+' installables sur '+items.length+' détectés'));
  if(ready.length){
   controls.append(button('Tout sélectionner','gs-back',()=>{if(!busy){for(const x of entries)x.check.checked=!x.done;sync()}}),button('Aucun','gs-back',()=>{if(!busy){for(const x of entries)x.check.checked=false;sync()}}));
   body.append(controls);
  }
  body.append(choices);
  if(ready.length)body.append(node('p','gs-note','Installer autorise le téléchargement et le lancement des composants sélectionnés et la modification de la configuration Antigravity.'),install);
  sync();
 }
 wizard.addEventListener('cancel',e=>{e.preventDefault();void finish(true)});
 async function reply(allow){
  if(!active)return;
  const item=active;active=null;ask.close();ask.replaceChildren();
  try{await settings({op:'answer',id:item.id,allow})}catch(e){flash(e.message,'toast',true)}
  void prompts();
 }
 ask.addEventListener('cancel',e=>{e.preventDefault();void reply(false)});
 async function prompts(){
  if(refreshing||document.hidden)return;
  refreshing=true;
  try{
   const {items}=await api('/api/guided/pending');
   if(active&&!items.some(x=>x.id===active.id)){active=null;ask.close();ask.replaceChildren()}
   if(active||!items.length)return;
   active=items[0];
   const heading=node('h2','',active.kind==='capture'?'Partager cette capture ?':active.kind==='command'?'Exécuter cette commande ?':'Autoriser cette action ?');heading.id='gsAsk';
   const actions=node('div','gs-controls');
   actions.append(button('Non','gs-back',()=>reply(false)),button('Oui, une fois','gs-primary',()=>reply(true)));
   ask.replaceChildren(heading,node('pre','',active.value),node('p','gs-note',active.detail),node('p','gs-note','Sans réponse, cette action sera refusée.'),actions);
   if(active.kind==='capture'){
    const img=node('img','gs-preview');img.alt='Capture de la fenêtre sélectionnée';
    img.style.cssText='max-width:100%;max-height:40vh;object-fit:contain';
    const yes=actions.lastElementChild;yes.disabled=true;
    img.onload=()=>{yes.disabled=false};
    img.onerror=()=>{img.alt='Aperçu indisponible. Partage bloqué.'};
    img.src=active.preview;heading.after(img);
   }
   if(!ask.open)ask.showModal();
  }catch{}finally{refreshing=false}
 }
 let promptTimer=null;
 async function start(){
  try{
   current=await settings({});
   if(!current?.guided)return;
   const optsInner=document.querySelector('#quickOptsFold .quick-opts-inner');
   if(optsInner)optsInner.prepend(bar);
   else document.querySelector('.hero-top')?.after(bar);
   showBar();
   if(!current.finished)open(0);
   if(!promptTimer)promptTimer=setInterval(()=>{if(!document.hidden)void prompts()},1400);
   document.addEventListener('visibilitychange',prompts);
   window.addEventListener('pagehide',()=>{if(promptTimer){clearInterval(promptTimer);promptTimer=null}},{once:true});
   window.syncGuidedMode=st=>{
    current.mode=st.actionMode??null;current.limited=st.permissionMode!=='full'||st.useClientTools===false;
    current.frequency=!st.autoDelegate?'manual':st.quotaStrategy==='balanced'?'balanced':st.quotaStrategy==='fs_only'?'only':'priority';
 
    const signature=current.mode+'-'+current.limited;
    if(bar.dataset.state!==signature){bar.dataset.state=signature;showBar()}
   };
  }catch(e){flash(e.message,'toast',true)}
 }
 void start();
})();