import {createHash,randomUUID} from 'node:crypto';
import {join,dirname} from 'node:path';
import {readFileSync,writeFileSync,renameSync,unlinkSync,appendFileSync,statSync} from 'node:fs';
import {executeChromeAction,getChromeBridgeStatus,CHROME_WRITE_ACTIONS} from './chrome_bridge.mjs';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const safe=['read','extract_markdown','scroll','wait','debug_page'];
export function browserPolicy(dir=root,status=getChromeBridgeStatus,send=executeChromeAction){
 const path=k=>join(dir,'.fsatg_browser_'+k);
 const get=k=>{try{const x=JSON.parse(readFileSync(path(k),'utf8'));if(x.until>Date.now())return x;}catch{}};
 const set=(k,x)=>{const f=path(randomUUID());writeFileSync(f,JSON.stringify(x),{mode:0o600});renameSync(f,path(k))};
 const clear=k=>{try{unlinkSync(path(k))}catch(e){if(e.code!=='ENOENT')throw e}};
 function audit(action,result){
   try{
    if(statSync(path('events'),{throwIfNoEntry:false})?.size>32000)clear('events');
    appendFileSync(path('events'),JSON.stringify({time:Date.now(),action,result})+'\n',{mode:0o600});
   }catch{}
 }
 const site=url=>{const u=new URL(url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Adresse HTTP(S) requise');return u.origin};
 async function target(){
   const st=await status(),tab=st.activeTab;
   if(!st.connected||!Number.isInteger(tab?.id))throw Error('Aucun onglet connecté');
   return {id:tab.id,origin:site(tab.url)};
 }
 const match=(a,b)=>a?.id===b.id&&a?.origin===b.origin;
 async function manage(data={}){
   if(data.op==='stop'){for(const k of ['grant','pending','once','shot'])clear(k);audit('session','fin');return {ok:true}}
   const t=await target();
   if(data.op && !match(data,t))throw Error('Onglet modifié. Actualisez le statut.');
   const grant=get('grant'),pending=get('pending');
   if(data.op==='allow'){
    clear('once');clear('shot');
    set('grant',{...t,until:Date.now()+60000*([1,5,15].includes(data.minutes)?data.minutes:1)});
   }else if(data.op==='once'){
    if(!match(grant,t)||!match(pending,t)||data.ticket!==pending.ticket)throw Error('Demande expirée');
    clear('pending');set('once',{...pending,until:Math.min(grant.until,Date.now()+30000)});
   }else if(data.op==='preview'){
    if(!match(grant,t))throw Error('Autorisez la lecture avant la capture');
    const r=await send({action:'screenshot',tabId:t.id});
    if(!match(await target(),t)||!r.previewImage)throw Error('Capture indisponible');
    return {image:r.previewImage};
   }else if(data.op==='share'){
    if(!match(grant,t)||typeof data.image!=='string'||data.image.length>6000000||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(data.image))throw Error('Aperçu expiré ou image trop volumineuse');
    set('shot',{...t,image:data.image,until:Math.min(grant.until,Date.now()+30000)});
   }
   let history=[];try{history=readFileSync(path('events'),'utf8').trim().split('\n').slice(-8).map(x=>JSON.parse(x))}catch{}
   const g=get('grant'),p=get('pending');
   return {...t,until:match(g,t)?g.until:null,history,request:match(p,t)?{ticket:p.ticket,action:p.action,destination:p.destination}:null};
 }
 async function run(params,options={}){
   const action=params.action;
   if(action==='status'){
    const st=await send({action},options);return {enabled:st.enabled,connected:st.connected,readOnly:st.readOnly};
   }
   if(!options.chromeExtensionEnabled)throw Error('Extension désactivée');
   const t=await target();
   if(!match(get('grant'),t)||params.tabId!=null&&params.tabId!==t.id)throw Error('Autorisez cet onglet dans Réglages → Chrome.');
   if(action==='screenshot'){
    const shot=get('shot');if(!match(shot,t))throw Error('Prévisualisez et partagez une capture dans Réglages → Chrome.');
    unlinkSync(path('shot'));audit(action,'aperçu partagé');
    return {ok:true,image:shot.image};
   }
   if(action==='tabs')return {ok:true,tabs:[{id:t.id,url:t.origin}]};
   if(!safe.includes(action)){
    if(options.permissionMode==='plan'||![...CHROME_WRITE_ACTIONS,'inbox','clear_inbox','cookies_info','netbody','network','console'].includes(action)||action==='eval')throw Error('Action interdite en lecture ou hors de cet onglet.');
    const destination=['goto','newtab'].includes(action)?site(params.url):t.origin;
    const digest=createHash('sha256').update(JSON.stringify(params)).digest('hex');
    const once=get('once');
    if(!match(once,t)||once.digest!==digest){
     set('pending',{...t,destination,action,digest,ticket:randomUUID(),until:Date.now()+60000});
     throw Error('Accord ponctuel requis dans Réglages → Chrome. Réessayez ensuite la même action.');
    }
    unlinkSync(path('once'));
   }
   try{
    const out=await send({...params,tabId:t.id},options);
    if(!match(await target(),t)){await manage({op:'stop'});return {ok:true,message:'Onglet ou domaine modifié, session terminée.'}}
    audit(action,'ok');delete out.previewImage;return out;
   }catch(e){audit(action,'erreur');throw e}
 }
 return {manage,run};
}
export const browserConsent=browserPolicy();

import {redactSecrets} from './logger.mjs';
// Une demande à la fois. Seuls son empreinte et le résumé expurgé sont conservés.
export function connectorPolicy(dir=root){
 const path=k=>join(dir,'.fsatg_mcp_'+k);
 const drop=k=>{try{unlinkSync(path(k))}catch(e){if(e.code!=='ENOENT')throw e}};
 const read=k=>{
  try{const item=JSON.parse(readFileSync(path(k),'utf8'));if(item.until>Date.now())return item;drop(k)}
  catch(e){if(e.code!=='ENOENT')throw e}
 };
 const write=(k,data)=>{
  const tmp=randomUUID();writeFileSync(path(tmp),JSON.stringify(data),{flag:'wx',mode:0o600});renameSync(path(tmp),path(k));
 };
 return {
  request(params,ctx){
   const hash=createHash('sha256').update(JSON.stringify([params,ctx])).digest('hex');
   const once=read('once');
   if(once?.hash===hash){
    const unique=randomUUID();
    try{renameSync(path('once'),path(unique))}catch{return false}
    try{return read(unique)?.hash===hash}finally{drop(unique)}
   }
   const pending=read('pending');
   if(pending?.hash!==hash){
    const details=JSON.stringify(redactSecrets({action:params.action,connector:params.connectorId,tool:params.toolName,champs:Object.keys(params.toolArgs||{}),
     destination:params.exportPath,operation:params.solidworksAction,server:params.serverId,project:ctx.workspace,account:ctx.account}));
    write('pending',{hash,ticket:randomUUID(),until:Date.now()+120000,details:details.slice(0,1200),truncated:details.length>1200});
   }
   return false;
  },
  manage(data={}){
   const item=read('pending');
   if(!data.ticket)return {ok:true,pending:item||null};
   if(!item||item.ticket!==data.ticket)throw Error('Demande modifiée ou expirée.');
   drop('pending');drop('once');
   if(data.allow===true)write('once',{hash:item.hash,until:Date.now()+60000});
   return {ok:true};
  }
 }
}
export const connectorConsent=connectorPolicy();
