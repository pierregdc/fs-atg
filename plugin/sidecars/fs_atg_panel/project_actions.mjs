import {readFileSync,readdirSync,lstatSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {readCredential,writeCredential,deleteCredential} from '../../credential_store.mjs';
import {workspaceHash} from '../../memory_store.mjs';
import {approvedDocument,executeDocRead} from '../../doc_tools.mjs';
import {compareDocuments} from '../../change_sets.mjs';
import {draftEligible,testCommand,release} from '../../task_runtime.mjs';
import {loadState,pickModel} from '../../fs_core.mjs';
import {createWorkspaceToolRunner} from '../../tools_engine.mjs';
import {acquireProjectMutation} from '../../project_checkpoints.mjs';
import {report,fixture,replay} from '../../task_diagnostics.mjs';
import {readLogs} from '../../logger.mjs';
import {createHash} from 'node:crypto';
import {catalog,readProfile,saveProfile,normalizeProfile} from '../../project_profile.mjs';
import {allHubConnectors,MCP_HUB_CONFIG_PATH} from '../../mcp_hub.mjs';
export function projectActions(app,{workspaceView,modelCache,profiles}){
  function project(data){
    const state=loadState(),ws=workspaceView(state);
    if(!ws.workspaceRootConfirmed||data.root!==ws.workspaceRoot)throw Error('Confirmez le dossier dans Accueil.');
    return ws.workspaceRoot;
  }
  app.api('/api/report',()=>report(loadState(),readLogs({level:'error',limit:200})));
  app.api('/api/reproduction',data=>{
    if(data.replay){
      const timeline=[];
      const summary=replay(data.replay,event=>timeline.push(event));
      return {summary,timeline};
    }
    const job=loadState().history?.find(j=>data.id&&(j.jobId||j.id)===data.id);
    if(!job)throw Error('Tâche absente de l’historique');
    return fixture(job);
  });
  app.api('/api/project-profile',data=>{
    const root=project(data),list=catalog(allHubConnectors()),ids=list.map(x=>x.id);
    const current=readProfile(MCP_HUB_CONFIG_PATH,root);
    const next=data.profile?normalizeProfile(data.profile,ids):current;
    if(data.save===true&&data.profile)saveProfile(MCP_HUB_CONFIG_PATH,root,next,ids);
    return {current,next,list};
  });
  app.api('/api/project-draft',async data=>{
    const target='FranceStudent.ATG.Draft.'+workspaceHash(project(data));
    if(data.action==='save'){
      if(!draftEligible(data.text))throw Error('Saisie vide, trop longue (2 Ko) ou potentiellement sensible. Brouillon non enregistré.');
      if(!(await writeCredential(data.text,target)).stored)throw Error('Trousseau indisponible.');
      return {message:'Brouillon enregistré dans le trousseau du système.'};
    }
    if(data.action==='delete'){
      if(!(await deleteCredential(target)).available)throw Error('Trousseau indisponible.');
      return {message:'Brouillon supprimé.'};
    }
    if(data.action!=='read')throw Error('Action inconnue');
    const result=await readCredential(target);
    if(!result.available)throw Error('Trousseau indisponible.');
    return {value:result.value,message:result.value?'Brouillon restauré.':'Aucun brouillon.'};
  });
  app.api('/api/documents/compare',async data=>{
    const workspaceRoot=project(data);
    const read=path=>executeDocRead({...(isAbsolute(path)?approvedDocument(path,data.approved?.find(x=>x===path)):{path,workspaceRoot}),maxChars:80000,section:data.section,endPage:data.endPage,cellRefs:true,ocr:data.ocr===true});
    if(!data.right){
      const doc=await read(data.left);
      if(!doc.ok)throw Error(doc.error);
      return {content:doc.content,partial:doc.truncated};
    }
    return compareDocuments(await read(data.left),await read(data.right));
  });
  app.api('/api/test-command',async data=>{
    const root=project(data),files=readdirSync(root),file=join(root,'package.json');
    let scripts;
    if(files.includes('package.json')){
      const stat=lstatSync(file);
      if(stat.isFile()&&stat.size<512000)scripts=JSON.parse(readFileSync(file,'utf8')).scripts;
    }
    const cmd=testCommand(files,scripts);
    const signature=createHash('sha256').update(JSON.stringify([cmd,scripts])).digest('hex');
    const st=loadState(),allowed=st.permissionMode==='full'&&st.useClientTools!==false;
    if(data.run){
      if(!allowed||!cmd||data.signature!==signature)throw Error('Permission ou commande modifiée. Relancez la détection.');
      const release=await acquireProjectMutation(root,{wait:false});
      try{
        const runner=createWorkspaceToolRunner({workspaceRoot:root,permissionMode:'full',executionMode:'apply',signal:AbortSignal.any([AbortSignal.timeout(60000),data[Symbol.for('fsatg.requestSignal')]].filter(Boolean))});
        const result=await runner.execute({callId:'validation',name:'run_command',arguments:{command:cmd,timeout_ms:55000}});
        const [record]=runner.getCommandsRun();
        return {message:record?cmd+' · code '+record.exitCode+' · '+record.durationMs+' ms\n'+record.output:result.output};
      }finally{await release()}
    }
    return {cmd,allowed,signature,message:cmd?'Commande suggérée · '+cmd+'\nAucune exécution. Vérifiez le script avant de le lancer.':'Aucune commande reconnue.'};
  });
  app.api('/api/routes/compare',data=>{
    const task=String(data.task||'').trim();
    if(!task)throw Error('Saisissez une demande.');
    const st=loadState(),cache=modelCache(),live=cache?.ids?.length;
    const ids=live?cache.ids:['claude-sonnet-5-5','gpt-6.2-sol','ministral-14b-latest'];
    const rows=[...profiles].map(profile=>{
      try{
        const r=pickModel(task,ids,{...st,routingProfile:profile,preferredModel:''},undefined,{metaMap:cache?.metaMap||new Map(),quotaRemainingPct:null});
        return {profile,model:r.model,reason:r.plainReason||r.reason||r.category};
      }catch(e){return {profile,model:'Indisponible',reason:e.message}}
    });
    return {rows,source:live?'Catalogue en cache · '+new Date(cache.at).toLocaleString('fr-FR'):'Simulation · modèles de secours, disponibilité inconnue'};
  });
  app.api('/api/performance',()=>({release,node:process.versions.node,uptimeSeconds:Math.round(process.uptime()),memoryBytes:process.memoryUsage().rss}));
}
