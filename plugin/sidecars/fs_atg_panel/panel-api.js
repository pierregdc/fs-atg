    const getPanelAuthHeaders = (() => {
      let token = '';
      try {
        if (typeof window !== 'undefined') {
          const hash = window.location?.hash || '';
          if (hash.length > 1) {
            const params = new URLSearchParams(hash.slice(1));
            const raw = params.get('token');
            if (raw) {
              token = raw;
              params.delete('token');
              const nextHash = params.toString();
              const cleanUrl = window.location.pathname + window.location.search + (nextHash ? '#' + nextHash : '');
              if (window.history?.replaceState) window.history.replaceState(null, '', cleanUrl);
            }
          }
        }
      } catch { /* ignore */ }
      return () => (token ? { 'X-FSATG-Token': token } : {});
    })();
    let panelTrigger;
    if(typeof document!=='undefined')document.addEventListener('click',event=>{
      const trigger=event.target.closest?.('button');
      panelTrigger=trigger;
      setTimeout(()=>{if(panelTrigger===trigger)panelTrigger=null},0);
    },true);
    function lockPanelAction(button){
      if(!button||button.disabled)return ()=>{};
      button.disabled=true;button.setAttribute('aria-busy','true');
      return ()=>{button.disabled=false;button.removeAttribute('aria-busy')};
    }
    function panelRequestId(){
      if(crypto.randomUUID)return crypto.randomUUID();
      const bytes=crypto.getRandomValues(new Uint8Array(16));
      bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
      return Array.from(bytes,(n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('');
    }
    const requestsInProgress=new Map();
    function api(path,body) {
      if(body===undefined)return panelRequest(path);
      const key=JSON.stringify([path,body]);
      if(requestsInProgress.has(key))return requestsInProgress.get(key);
      if((path==='/api/delegate'||(path==='/api/agents'&&body?.op==='run'))&&!body.requestId)body={...body,requestId:panelRequestId()};
      const pending=panelRequest(path,body).finally(()=>requestsInProgress.delete(key));
      requestsInProgress.set(key,pending);
      return pending;
    }
    async function panelRequest(path, body) {
      const backgroundRead = path === '/api/mcp/catalog-search' ||
        (path === '/api/mcp-hub' && ['cloud_list', 'status'].includes(body?.action)) ||
        (path === '/api/mcp/scan-pc' && body?.force === false) ||
        path === '/api/logs';
      const trigger = backgroundRead ? null : panelTrigger;
      if(['/api/mcp/ai-guide','/api/innovations/boost-prompt'].includes(path)&&!await panelDecision('Utiliser le modèle ?', 'Compte '+(S.activeAccountId||'actif')+' · consommation de quota possible.'))throw Error('Demande annulée');
      if(path==='/api/mcp/decision' && body?.decision==='allow'){
        const c=await api('/api/mcp/inspect',{connectorId:body.connectorId});
        const text=[c.source,c.mode,c.origin,c.command,c.keys?.length?'Variables · '+c.keys.join(', '):'', 'Autorise le lancement et la mise à jour de la configuration Antigravity.'].filter(Boolean).join('\n');
        if(!await panelDecision('Activer '+c.name+' ?',text))throw Error('Activation annulée');
        body={...body,confirmed:true};
      }
      const sidecarToken =
        (typeof window !== 'undefined' && (
          window.__ANTIGRAVITY_SIDECAR_CONFIG__?.token ||
          new URLSearchParams(window.__ANTIGRAVITY_SIDECAR_SEARCH__ || location.search || '').get('token')
        )) || '';
      const fetcher = window.sidecar?.fetch
        ? window.sidecar.fetch.bind(window.sidecar)
        : (url, opts = {}) => {
            const headers = new Headers(opts.headers || {});
            if (sidecarToken && !headers.has('X-Sidecar-Token')) {
              headers.set('X-Sidecar-Token', sidecarToken);
            }
            const panelAuth = getPanelAuthHeaders();
            for (const [k, v] of Object.entries(panelAuth)) {
              if (v && !headers.has(k)) headers.set(k, v);
            }
            return fetch(url, { ...opts, headers });
          };
      const reference=body?.jobId||body?.id||body?.requestId||panelRequestId().slice(0,8);
      const readOnly=backgroundRead||body===undefined||['/api/documents/compare','/api/routes/compare','/api/mcp/inspect','/api/report','/api/performance'].includes(path);
      const controller=new AbortController();
      const release=lockPanelAction(trigger);
      const command=path==='/api/test-command'&&body?.run;
      let notice,interval;
      const start=Date.now();
      const timer=readOnly?setTimeout(()=>controller.abort(Error('Délai de lecture dépassé. Actualisez le panneau.')),45000):null;
      const slow=!backgroundRead && (body!==undefined||trigger)?setTimeout(()=>{
        notice=document.createElement('aside');notice.className='fs-wait';notice.setAttribute('role','status');
        const label=document.createElement('span');notice.append(label);
        function update(){label.textContent='En cours · '+path.split('/').pop()+' · '+Math.floor((Date.now()-start)/1000)+' s'}
        update();interval=setInterval(update,1000);
        {
          const cancel=document.createElement('button');cancel.type='button';cancel.className='btn ghost sm';
          cancel.textContent=command?'Annuler la commande':readOnly?'Arrêter la lecture':'Arrêter l’attente';
          if(!readOnly&&!command)cancel.title='Une écriture déjà transmise peut aboutir. Actualisez pour vérifier.';
          cancel.onclick=()=>controller.abort(Error(command?'Arrêt de la commande demandé.':readOnly?'Lecture interrompue.':'Attente interrompue. Vérifiez le résultat avant de relancer.'));
          notice.append(cancel);
        }
        let stack=document.getElementById('fsWaitStack');
        if(!stack){stack=document.createElement('div');stack.id='fsWaitStack';document.body.append(stack)}
        (document.querySelector('dialog[open]')||stack).append(notice);
      },1200):null;
      try{
      const res = await fetcher(path, body === undefined ? { method: 'GET',signal:controller.signal } : {
        signal:controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const ct = res.headers?.get?.('content-type') || '';
      if (!ct.includes('application/json')) {
        if (res.status === 404) {
          const error = new Error('Ressource introuvable (HTTP 404).');
          error.code = 'PANEL_ENDPOINT_UNAVAILABLE';
          error.status = 404;
          throw error;
        }
        throw new Error(`Réponse non JSON (HTTP ${res.status})`);
      }
      const json = await res.json();
      if(json&&json.ok===false&&typeof json==='object'){
        json.code ||= res.ok?'ACTION_REFUSED':'HTTP_'+res.status;
        json.reference ||= reference;
        if(res.ok&&!json.needsApproval){
          json.nextAction ||= json.hint||'Consultez les détails de cette action dans le journal.';
          json.error=[json.error||json.message||'Action refusée',json.code,'référence '+(json.jobId||json.reference),json.nextAction].join(' · ');
          if(['/api/settings','/api/workspace','/api/memory','/api/guided','/api/desktop-access','/api/agents'].includes(path))
            throw Object.assign(Error(json.error),{data:json,code:json.code,status:res.status});
        }
      }
      if (!res.ok) {
        const err = new Error(json.error || json.message || `HTTP ${res.status}`);
        err.status = res.status;
        err.code = json.code || 'HTTP_'+res.status;
        const isSidecarAuth = res.status === 401 && (
          String(json.error || '').toLowerCase() === 'unauthorized' ||
          (!window.sidecar?.fetch && !sidecarToken)
        );
        const default401Hint = isSidecarAuth
          ? 'Session sidecar non authentifiée — ouvrez le panneau depuis Antigravity.'
          : 'Reconnectez le compte.';
        const next=json.hint||json.nextAction||({401:default401Hint,403:'Vérifiez les autorisations.',409:'Actualisez l’aperçu.',429:'Attendez avant de réessayer.'})[res.status]||'Consultez le diagnostic du panneau.';
        err.message+=' · '+err.code+' · référence '+(json.jobId||reference)+' · '+next;
        err.data = json;
        throw err;
      }
      return json;
      }catch(err){
        if(!err.data){
          const code=controller.signal.aborted?'CANCELLED':err.code||'PANEL_NETWORK';
          const error=Error((controller.signal.reason?.message||err.message)+' · '+code+' · référence '+reference+' · Vérifiez le service du panneau avant de réessayer.');
          error.code=code;error.status=err.status;throw error;
        }
        throw err;
      }finally{release();clearTimeout(timer);clearTimeout(slow);clearInterval(interval);notice?.remove()}
    }
