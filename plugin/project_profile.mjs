import {createHash,randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {bounds} from './task_runtime.mjs';
function location(path,root){
 if(!root)throw Error('Projet requis');
 const key=resolve(root);
 return path+'.profile-'+createHash('sha256').update(process.platform==='win32'?key.toLowerCase():key).digest('hex')+'.json';
}
export function normalizeProfile(raw,available){
 if(!raw||raw.version!==1||!raw.limits||typeof raw.skipMemory!=='boolean'||Object.keys(raw).some(k=>!['version','limits','skipMemory','connectors'].includes(k)))throw Error('Profil incompatible');
 if(!Object.hasOwn(raw.limits,'quotaPct'))raw={...raw,limits:{...raw.limits,quotaPct:0}};
 const limits=bounds(raw.limits);
 if(Object.keys(raw.limits).length!==4||Object.keys(limits).some(k=>limits[k]!==raw.limits[k]))throw Error('Limites invalides');
 const ids=raw.connectors;
 if(ids!==null&&(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!/^[a-z0-9._-]{1,90}$/i.test(id)||available&&!available.includes(id))))throw Error('Connecteur non activé ou inconnu');
 return {version:1,limits,skipMemory:raw.skipMemory,connectors:ids===null?null:[...new Set(ids)].sort()};
}
export function readProfile(path,root){
 try{return normalizeProfile(JSON.parse(readFileSync(location(path,root),'utf8')))}
 catch(e){if(e.code!=='ENOENT')throw e;return {version:1,limits:bounds(),skipMemory:false,connectors:null}}
}
export function saveProfile(path,root,data,available){
 const file=location(path,root),tmp=file+'.'+randomUUID(),profile=normalizeProfile(data,available);
 writeFileSync(tmp,JSON.stringify(profile),{mode:0o600});renameSync(tmp,file);return profile;
}
export function catalog(list){
 const groups=new Map();
 const rows=list.filter(x=>x.enabled).map(x=>{
  let key=x.command?JSON.stringify([x.command,x.args]):'';
  try{const u=new URL(x.url);key=u.origin+u.pathname}catch{}
  if(key)groups.set(key,[...(groups.get(key)||[]),x.id]);
  const names=[x.tools,x.capabilities,x.toolNames].filter(Array.isArray).flat().map(t=>typeof t==='string'?t:t?.name).filter(Boolean);
  return {id:x.id,key,category:x.category,names};
 });
 return rows.map(({id,key,category,names})=>({id,category,
  alternatives:rows.filter(r=>r.id!==id&&((category&&category!=='other'&&r.category===category)||r.names.some(n=>names.includes(n)))).map(r=>r.id),
  duplicates:(groups.get(key)||[]).filter(other=>other!==id)}));
}
