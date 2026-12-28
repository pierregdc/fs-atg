import {redactSecrets} from './logger.mjs';
export const release={plugin:'3.0.0',extension:'2.0.0',panel:3,protocol:2,state:3,patch:'guide-4',minimumNode:'22.15.0'};
export function bounds(data={}){
 const limit=(v,min,max,d)=>Number.isInteger(v)?Math.min(max,Math.max(min,v)):d;
 return {minutes:limit(data?.minutes,1,120,20),turns:limit(data?.turns,1,80,24),attempts:limit(data?.attempts,1,6,3),quotaPct:limit(data?.quotaPct,0,100,0)};
}
export function batchBudget(data,size,now=Date.now()){
 const b=bounds(data);
 return {until:now+b.minutes*60000,turns:b.turns,attempts:Math.max(size,b.attempts),usedTurns:0,usedAttempts:0,quotaPct:b.quotaPct,reservedPct:0};
}
const owners=new WeakMap(),active=new WeakMap(),clocks=new WeakMap();
export function startClock(job,ac){
 const b=job.limits??=batchBudget({},1,job.createdAt||Date.now());
 const expire=()=>{job.expired=true;ac.abort(Error('Durée maximale atteinte'));};
 const left=b.until-Date.now();
 active.set(ac.signal,b);owners.set(ac.signal,job);
 if(left<=0)expire();
 else clocks.set(job,setTimeout(expire,left).unref());
}
export function stopClock(job){clearTimeout(clocks.get(job));clocks.delete(job)}
export function consume(signal,kind){
 signal?.throwIfAborted();
 const b=active.get(signal);
 if(!b)return;
 const counter=kind==='turns'?'usedTurns':'usedAttempts';
 if(Date.now()>=b.until || b[counter]>=b[kind]){
  const error=Error(kind==='turns'?'Limite de tours atteinte':'Limite des essais atteinte');
  error.noPlanB=true;error.budgetExceeded=true;throw error;
 }
 b[counter]++;
}
export function reserveQuota(signal,estimate){
 const b=active.get(signal);
 if(!b?.quotaPct)return;
 const delta=estimate?.deltaPct;
 if(!Number.isFinite(delta)||delta<=0||Math.round((b.reservedPct+delta)*10)>b.quotaPct*10){
   const err=Error('Plafond estimé du quota FS atteint ou coût inconnu. Vérifiez les limites de la demande.');
   err.noPlanB=true;err.budgetExceeded=true;throw err;
 }
 b.reservedPct=Math.round((b.reservedPct+delta)*10)/10;
}
export function firstByte(signal){
 const job=owners.get(signal);
 if(job)job.firstByteAt??=Date.now();
}
export function timing(job,now=Date.now()){
 const end=job.endedAt??now;
 const elapsed=(a,b)=>a&&b?Math.max(0,b-a):null;
 return {queue:elapsed(job.createdAt,job.startedAt??end),firstByte:elapsed(job.startedAt,job.firstByteAt),firstText:elapsed(job.startedAt,job.firstTextAt),
   generation:elapsed(job.firstTextAt,end),tools:(job.activityLog||[]).reduce((n,e)=>n+(['done','route','model','queue'].includes(e.kind)?0:(e.durationMs||0)),0),total:elapsed(job.createdAt,end)};
}
export function draftEligible(text){
 return typeof text==='string' && !!text.trim() && Buffer.byteLength(text)<2100 && redactSecrets(text)===text &&
 !/BEGIN .*PRIVATE KEY|password|mot de passe|secret|token|clé api|api[_ -]?key|authorization|cookie|[a-z0-9+/_=-]{32,}/i.test(text);
}
export function contradictions(list){
 const result=[],byTopic=new Map();
 list.forEach((value,i)=>{
  const raw=String(value||'').trim();
  const match=raw.match(/^(.{2,80}?)\s*[:=]\s*([^:\n]{1,120})$/);
  const negative=/\b(?:ne pas|jamais|never|not|interdit|sans)\b/i;
  const topic=match?match[1]:raw.replace(/\b(?:ne pas|jamais|never|not|interdit|sans|toujours|always|utiliser|use)\b/gi,' ');
  const key=topic.toLowerCase().replace(/\s+/g,' ').trim();
  if(key.length<2)return;
  const answer=match?match[2].toLowerCase().trim():negative.test(raw)?'-':'+';
  const prev=byTopic.get(key);
  if(prev&&prev.answer!==answer)result.push([prev.i,i]);
  byTopic.set(key,{answer,i});
 });
 return result;
}
export function testCommand(files,scripts={}){
 if(files.includes('package.json') && typeof scripts.test==='string')return 'npm test';
 if(files.includes('Cargo.toml'))return 'cargo test';
 if(files.includes('go.mod'))return 'go test ./...';
 if(files.some(x=>['pytest.ini','pyproject.toml'].includes(x)))return 'python -m pytest';
 if(files.includes('tests') && files.includes('package.json'))return 'node --test';
 return null;
}

export const evaluationCases={
 code:{prompt:'En JavaScript, que vaut [2,3,4].map(x=>x*2).filter(x=>x>5).join(",") ? Réponds uniquement par le résultat.',check:/^6, ?8$/},
 writing:{prompt:'Écris une phrase de 5 à 10 mots contenant le mot automne et finissant par un point.',check:/^(?=.*\bautomne\b)(?:\S+\s+){4,9}\S+\.$/iu},
 research:{prompt:'Source A (2022) 12 km. Source B (2024) 15 km. Donne la valeur la plus récente sous la forme « nombre km [source] », sans autre texte.',check:/^15 km \[B\]$/i},
 analysis:{prompt:'Une série vaut 8, 3, 10, 4, 5. Donne la médiane en chiffres uniquement.',check:/^5$/}
};

export function checkFallback(signal,initial,next,baseCost,nextCost,baseTier,nextTier,fromRate,toRate) {
 const budget=active.get(signal);
 if(initial===next||budget?.allowCostIncrease===true)return;
 const higherRate=['input','output'].some(k=>Number.isFinite(toRate?.[k])&&Number.isFinite(fromRate?.[k])&&toRate[k]>fromRate[k]);
 const levels=['light','medium','heavy'];
 if(!higherRate&&Number.isFinite(baseCost)&&Number.isFinite(nextCost)&&nextCost<=baseCost&&
    levels.includes(nextTier)&&levels.indexOf(nextTier)<=levels.indexOf(baseTier))return;
 const error=Error('Repli vers '+next+' interrompu avant envoi. Coût supérieur ou inconnu. Vérifiez le modèle ou autorisez ce repli dans les limites de la demande.');
 error.noPlanB=true;error.budgetExceeded=true;throw error;
}

const transitions={
 queued:['waiting','cancelled','error'],
 waiting:['running','needs_approval','cancelled','error','done'],
 running:['done','error','cancelled','needs_approval']
};
export function transition(job,status,at=Date.now()){
 const from=job.status??'queued';
 if(!transitions[from]?.includes(status))throw Error('Transition de tâche invalide · '+from+' → '+status);
 job.timeline??=[{status:from,at:job.createdAt||at}];
 job.timeline.push({status,at});
 job.status=status;
}
export function memberEvidence(job){
 const files=new Set(job?.filesRead||job?.files||[]);
 const checks=(job?.commandsRun||[]).map((cmd,i)=>({index:i+1,exit:cmd.cancelled?null:cmd.exitCode??null}));
 return String(job?.response||job?.summary||'').slice(0,1800).split(/\n+/).map(s=>s.trim()).filter(Boolean).slice(0,24).map(line=>({
   text:line,author:job.role,jobId:job.jobId||job.id,files:[...files].filter(path=>typeof path==='string'&&path&&line.includes(path)),
   checks:checks.filter(c=>new RegExp('(?:commande|test)\\s*#'+c.index+'(?![0-9])','i').test(line))
 }));
}
export function memberDisagreements(members){
 const claims=members.flatMap((m,i)=>memberEvidence(m).map(c=>({...c,i})));
 const pairs=contradictions(claims.map(c=>c.text)).map(pair=>pair.map(i=>claims[i].i)).filter(([a,b])=>a!==b);
 return [...new Set(pairs.map(p=>p.join(',')))].map(p=>p.split(',').map(i=>members[+i].role));
}
