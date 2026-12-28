// Local rendering fixture. No access to files, accounts or real IPC operations.
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const root = mkdtempSync(join(tmpdir(), 'fsone-preview-'));
process.env.FS_ATG_STATE_DIR = root;
const { Studio } = await import('../runtime.mjs');
const state = new Studio(root, () => {}).snapshot();
const html = readFileSync('ui/index.html', 'utf8').replace(
  '  <script defer',
  '  <script src="fixture.js"></script><script defer',
);
const script = `window.studio={request:async(name,input)=>{
  if(name==='snapshot')return {data:${JSON.stringify(state)}};
  if(name==='chooseFolder')return {data:'Exemple'};
  if(name==='list')return {data:[{name:'src',dir:true,path:'src'},{name:'index.html',path:'index.html'},{name:'style.css',path:'style.css'}]};
  if(name==='readDoc')return {data:{path:input,text:'<!doctype html>\\n<html lang="fr">\\n  <body>Bienvenue dans FS One</body>\\n</html>',eol:'\\n'}};
  if(name==='connect')return {data:{online:true,quota:78.5}};
  if(name==='send'){
    const turn={id:'turn',status:'done',model:'claude-sonnet-5-5',text:input.text,at:Date.now(),response:'## Aperçu local\\n\\nLa navigation est prête.\\n\\n- **Accueil** et menu\\n- Réglages de projet\\n\\n| Fichier | État |\\n| --- | --- |\\n| app.js | Vérifié |',attachments:[],files:[],images:[]};
    return {data:{id:'local',title:input.text,mode:input.mode,turns:[turn]}};
  }
  return {data:null};
},listen:()=>{}}`;
const server = createServer((req, res) => {
  const items = {
    '/': ['text/html', html],
    '/fixture.js': ['text/javascript', script],
    '/app.css': ['text/css', readFileSync('ui/app.css')],
    '/app.js': ['text/javascript', readFileSync('ui/app.js')],
    '/style.css': ['text/css', readFileSync('ui/style.css')],
    '/logo.svg': ['image/svg+xml', readFileSync('ui/logo.svg')],
  };
  const item = items[req.url];
  if (!item) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'Content-Type': item[0] + '; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(item[1]);
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));
setTimeout(() => server.close(), 300000).unref();
