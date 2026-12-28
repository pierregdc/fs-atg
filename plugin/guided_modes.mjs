import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,unlinkSync,readdirSync,mkdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {redactSecrets} from './logger.mjs';

export const modes=['review','auto','autonomous'];
export const frequency=['manual','balanced','priority','only'];
const root=process.env.FS_ATG_STATE_DIR||join(import.meta.dirname,'sidecars','fs_atg_panel');
const prefix='.fsatg_action_';
const valid=id=>/^[a-f0-9-]{36}$/.test(id);
function unlink(file){try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}}
export function guidePatch(st,data){
 const patch={};
 if(data.skip===true)return {guidedVersion:1};
 if(!modes.includes(data.mode))throw Error('Choisissez le niveau d’autonomie.');
 if(data.confirmed!==true)throw Error('Confirmez le changement de mode.');
 Object.assign(patch,{actionMode:data.mode,permissionMode:'full',useClientTools:true,guidedVersion:1});
 if(data.frequency!==undefined){
  if(!frequency.includes(data.frequency))throw Error('Choisissez une fréquence.');
  patch.autoDelegate=data.frequency!=='manual';
  patch.quotaStrategy=({priority:'fs_priority',balanced:'balanced',only:'fs_only',manual:'fs_priority'})[data.frequency];
 }
 if(data.features===true)Object.assign(patch,{deepThinkingEnabled:true,mediaToolsEnabled:true,enableWebSearch:true,
   webSearchMode:'auto',canvasMode:'auto',smartRouting:true,autoPromptCompression:true,computerUseEnabled:true,chromeExtensionEnabled:true});
 return patch;
}
export function modeFor(dir=root){
 try{return JSON.parse(readFileSync(join(dir,'.fsatg_state.json'),'utf8').replace(/^\uFEFF/,'')).actionMode}
 catch(e){if(e.code==='ENOENT')return null;throw Error('Préférences indisponibles. Action suspendue.')}
}
export function needsReview(mode,kind,value){
 if(!modes.includes(mode))return false;
 if(mode==='review')return true;
 if(mode==='autonomous')return false;
 if(kind==='command')return !/^(?:git (?:status(?: --short)?|branch --show-current|diff --stat)|(?:node|python3?|npm|git|rg|tsc) (?:--version|-v))$/i.test(String(value).trim());
 if(kind==='desktop')return !['mouse_move','scroll'].includes(value);
 return true;
}
export function actionQueue(dir=root){
 const path=id=>join(dir,prefix+id);
 const read=id=>JSON.parse(readFileSync(path(id),'utf8'));
 function list(){
  const result=[];
  for(const name of readdirSync(dir)){
   if(!name.startsWith(prefix))continue;
   const id=name.slice(prefix.length);
   try{
    if(!valid(id)){
     if(/^[a-f0-9-]{36}\.(answer|tmp)$/.test(id)&&Date.now()-statSync(path(id)).mtimeMs>120000)unlink(path(id));
     continue;
    }
    const row=read(id);
    if(row.until<=Date.now()){unlink(path(id));continue}
    if(row.id===id)result.push(row);
   }catch{}
  }
  return result.sort((a,b)=>a.until-b.until);
 }
 function answer(id,allow){
  if(!valid(id))throw Error('Référence invalide.');
  const item=read(id);
  if(item.until<=Date.now())throw Error('Demande expirée.');
  writeFileSync(path(id+'.answer'),allow===true?'yes':'no',{flag:'wx',mode:0o600});
  unlink(path(id));
 }
 async function request({kind,value,detail='',signal,ttl=90000,force=false,preview}){
  signal?.throwIfAborted();
  const mode=modeFor(dir);
  if(!force&&!needsReview(mode,kind,value))return;
  const id=randomUUID(),until=Date.now()+ttl;
  const item={id,kind,value:String(redactSecrets(String(value))).slice(0,2000),detail:String(redactSecrets(String(detail))).slice(0,900),until};
  if(kind==='capture'){
   if(!/^data:image\/(png|jpeg);base64,/.test(preview)||preview.length>2450000)throw Error('Aperçu de capture invalide.');
   item.preview=preview;
  }
  if(String(value).length>2000)throw Error('Commande trop longue pour une validation fiable.');
  mkdirSync(dir,{recursive:true});
  try{
   writeFileSync(path(id+'.tmp'),JSON.stringify(item),{flag:'wx',mode:0o600});
   renameSync(path(id+'.tmp'),path(id));
   while(Date.now()<until){
    signal?.throwIfAborted();
    let result;
    try{result=readFileSync(path(id+'.answer'),'utf8')}catch(e){if(e.code!=='ENOENT')throw e}
    if(result){
     if(result!=='yes')throw Error('Action refusée dans le panneau FSATG.');
     if(modeFor(dir)!==mode)throw Error('Mode modifié pendant la demande. Relancez l’action.');
     return true;
    }
    await delay(240,undefined,{signal});
   }
   throw Error('Accord expiré. Gardez le panneau FSATG ouvert pour répondre.');
  }finally{for(const suffix of ['','.tmp','.answer'])unlink(path(id+suffix))}
 }
 return {list,request,answer};
}
export const guidedActions=actionQueue();
