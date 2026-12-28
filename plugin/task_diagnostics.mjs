import {release,timing} from './task_runtime.mjs';
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const kindSet=new Set('info done route image team model request tool read write edit file command test retry fallback quota api web search error status approval generation read_file write_file edit_file run_command list_files search_files'.split(' '));
const statusSet=new Set('queued waiting active running submitted paused cancelled failed done ok info warn error success needs_approval skipped started completed pending'.split(' '));
const number=x=>Number.isFinite(x)?Math.max(0,Math.round(x)):null;
const allowed=(s,set)=>set.has(s)?s:'unknown';
export function incident(error){
 const text=[error?.status,error?.code,error?.message??error].filter(Boolean).join(' ');
 if(/model.not.found|404|modèle absent/i.test(text))return 'missing_model';
 if(/blocked.model|modèle interdit|modèle non autorisé|modèle .*désactivé/i.test(text))return 'blocked_model';
 if(/content.policy|content.filter|moderat/i.test(text))return 'content';
 if(!text)return null;
 if(/401|auth|expir.*token|session expir/i.test(text))return 'auth';
 if(/403|forbidden|non autoris/i.test(text))return 'permission';
 if(/budget|quota|plafond/i.test(text))return 'quota';
 if(/429|rate.limit/i.test(text))return 'rate_limit';
 if(/satur|capacity|503|overload/i.test(text))return 'provider';
 if(/refus|content.filter|moderat/i.test(text))return 'content';
 if(/timeout|délai|durée maximale/i.test(text))return 'timeout';
 if(/fetch|network|ECONN|DNS|réseau/i.test(text))return 'network';
 if(/abort|annul/i.test(text))return 'cancelled';
 return 'other';
}
export function fixture(job){
 const t=job.timing||timing(job);
 const measures=Object.fromEntries(['queue','firstByte','firstText','generation','tools','total'].map(k=>[k,number(t[k])]));
 const events=(job.activityLog||[]).slice(-500).map(e=>({
  kind:allowed(e.kind,kindSet),status:allowed(e.status,statusSet),
  durationMs:number(e.durationMs),offsetMs:number(e.at-job.createdAt)
 }));
 const commands=(job.commandsRun||[]).slice(-100).map(e=>({durationMs:number(e.durationMs),exitCode:Number.isSafeInteger(e.exitCode)?e.exitCode:null}));
 return {schema:2,status:allowed(job.status,statusSet),error:incident(job.error),measures,events,commands};
}
export function replay(data,onEvent=()=>{}){
 if(![1,2].includes(data?.schema)||!Array.isArray(data.events)||data.events.length>500||!Array.isArray(data.commands)||data.commands.length>100)throw Error('Format de reproduction invalide');
 let elapsed=0,errors=0;
 for(const e of data.events){
   const kind=allowed(e.kind,kindSet),status=allowed(e.status,statusSet);
   elapsed=Math.max(elapsed,number(e.offsetMs)??0);
   if(['error','failed'].includes(status))errors++;
   onEvent({kind,status,elapsed,durationMs:number(e.durationMs)});
 }
 const failedCommands=data.commands.filter(c=>Number.isInteger(c.exitCode)&&c.exitCode!==0).length;
 return {status:allowed(data.status,statusSet),events:data.events.length,errors,failedCommands,elapsedMs:number(data.measures?.total)??elapsed};
}
export function report(st,logs=[]){
 const incidents={};
 for(const e of logs.slice(-200))if(e.level==='error'){
  const group=incident(e.message)||'other';incidents[group]=(incidents[group]||0)+1;
 }
 return {schema:2,at:new Date().toISOString(),release,node:process.versions.node,platform:process.platform,
   capabilities:{tools:st.useClientTools!==false,chrome:!!st.chromeExtensionEnabled,desktop:st.computerUseEnabled!==false,
     write:st.permissionMode!=='plan'&&st.useClientTools!==false,workspaceConfirmed:!!st.workspaceRootConfirmed},
   history:(st.history||[]).slice(0,20).map(j=>({status:allowed(j.status,statusSet),error:incident(j.error),durationMs:number(j.endedAt-j.createdAt)})),incidents};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const p=process.argv[2];if(!p||statSync(p).size>500000)throw Error('Fichier JSON de 500 Ko maximum attendu.');
 console.log(replay(JSON.parse(readFileSync(p,'utf8')),e=>console.log(e)));
}
