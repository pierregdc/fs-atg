import {
  fsJson, OFFICIAL_API_BASE_URL, resolveAuthToken, readSseFrames, resumeChatStream,
} from '../../fs_core.mjs';

const chat = '/chats/{chatId}';
const project = '/projects/{projectId}';
const skill = '/skills/{skillId}';
const file = '/filesv2/{file_id}';
const memory = '/user/@me/memories/{memoryId}';
const mcp = '/mcp/servers/{serverId}';
const bookmark = '/user/@me/saved-messages/{chatId}/{messageId}';

const groups = {
  'Conversations': [
    ['Lister', 'GET', '/chats', { query: ['cursor_chat_id', 'provider'] }],
    ['Rechercher', 'GET', '/chats/search', { query: ['query'] }],
    ['Lire la conversation', 'GET', chat],
    ['Renommer', 'PATCH', chat, { body: ['title'] }],
    ['Épingler', 'PUT', chat + '/pins'],
    ['Désépingler', 'DELETE', chat + '/pins'],
    ['Archiver', 'PUT', chat + '/archive'],
    ['Archives', 'GET', '/chats/archived', { query: ['cursor_chat_id'] }],
    ['Restaurer', 'PUT', chat + '/restore'],
    ['Exporter les messages archivés', 'GET', chat + '/archive/download', { download: 'conversation.json' }],
    ['Modifier un message et créer une branche', 'PATCH', chat + '/messages/{messageId}', { body: ['content'] }],
    ['Usage et contexte', 'GET', chat + '/usage'],
    ['Suivre le flux en cours', 'GET', chat + '/stream', { stream: true }],
    ['Voir les partages', 'GET', chat + '/shares'],
    ['Partager', 'POST', chat + '/shares', { body: ['userEmail', 'permission'], confirm: true }],
    ['Retirer un partage', 'DELETE', chat + '/shares', { body: ['userEmail'], confirm: true }],
    ['Importer un partage ChatGPT', 'POST', '/conversation-imports/openai', { body: ['link', 'model'] }],
  ],
  'Projets': [
    ['Lister', 'GET', '/projects'],
    ['Projets partagés', 'GET', '/projects/shared'],
    ['Créer', 'POST', '/projects', { body: ['name', 'customInstructions'] }],
    ['Lire', 'GET', project],
    ['Modifier', 'PATCH', project, { body: ['name', 'customInstructions'] }],
    ['Conversations du projet', 'GET', project + '/chats', { query: ['cursor_chat_id'] }],
    ['Rattacher la conversation', 'PUT', project + '/chats/{chatId}'],
    ['Détacher la conversation', 'DELETE', project + '/chats/{chatId}'],
    ['Voir les partages', 'GET', project + '/shares'],
    ['Partager', 'POST', project + '/shares', { body: ['userEmail'], confirm: true }],
    ['Retirer un partage', 'DELETE', project + '/shares/{targetUserId}', { confirm: true }],
  ],
  'Fichiers': [
    ['Lister', 'GET', '/filesv2'],
    ['Espace utilisé', 'GET', '/filesv2/usage'],
    ['Formats pris en charge', 'GET', '/filesv2/supported-mime-types'],
    ['Téléverser', 'POST', '/filesv2', { upload: 'file' }],
    ['Détails', 'GET', file],
    ['Télécharger', 'GET', file + '/content', { download: 'fichier-fs' }],
    ['Supprimer', 'DELETE', file, { confirm: true }],
  ],
  'Favoris et mémoire': [
    ['Messages sauvegardés', 'GET', '/user/@me/saved-messages'],
    ['Sauvegarder un message', 'PUT', bookmark],
    ['Retirer un favori', 'DELETE', bookmark],
    ['Mémoires du compte', 'GET', '/user/@me/memories'],
    ['Lire une mémoire', 'GET', memory],
    ['Supprimer une mémoire', 'DELETE', memory, { confirm: true }],
  ],
  'Skills': [
    ['Lister', 'GET', '/skills'],
    ['Skills partagés', 'GET', '/skills/shared'],
    ['Activer ou désactiver un skill partagé', 'POST', '/skills/shared/{skillId}', { body: ['enabled'] }],
    ['Créer avec des fichiers', 'POST', '/skills', { upload: 'files' }],
    ['Versions', 'GET', skill + '/versions'],
    ['Publier une version', 'POST', skill + '/versions', { upload: 'files', query: ['default'] }],
    ['Télécharger une version', 'GET', skill + '/versions/{version}/content', { download: 'skill.zip' }],
    ['Activer ou désactiver', 'POST', skill, { body: ['enabled'] }],
    ['Voir les partages', 'GET', skill + '/shares'],
    ['Partager', 'POST', skill + '/shares', { body: ['userEmail'], confirm: true }],
    ['Retirer un partage', 'DELETE', skill + '/shares/{targetUserId}', { confirm: true }],
  ],
  'Web et quotas': [
    ['Filtres Web', 'GET', '/user/web-search-domains'],
    ['Modifier les filtres Web', 'PUT', '/user/web-search-domains', { body: ['filterType', 'allowedDomains', 'blockedDomains'] }],
    ['Journal de recherche Web', 'GET', '/user/web-search-domains/audit-log'],
    ['Crédits disponibles', 'GET', '/user/rate-limit-credits'],
    ['Activer un crédit', 'POST', '/user/rate-limit-credits/activate', { confirm: true }],
  ],
  'MCP Cloud': [
    ['Lister', 'GET', '/mcp/servers'],
    ['Modifier', 'POST', mcp, { body: ['server_label', 'server_url', 'enabled'] }],
    ['Démarrer la connexion OAuth', 'POST', mcp + '/oauth/start', { oauthStart: true }],
    ['Terminer OAuth avec l’URL de retour', 'POST', '/mcp/servers/oauth/complete', { oauthComplete: true }],
  ],
  'DeskDock': [
    ['État', 'GET', '/deskdock'],
    ['Créer le PC virtuel', 'POST', '/deskdock', { confirm: true }],
    ['Démarrer', 'POST', '/deskdock/start', { confirm: true }],
    ['Arrêter', 'POST', '/deskdock/stop', { confirm: true }],
  ],
  'Infos France Student': [
    ['Alertes publiques', 'GET', '/public/alerts', { public: true }],
    ['Notes de version', 'GET', '/patch-notes'],
    ['Lire une note de version', 'GET', '/patch-notes/{year}/{month}/{name}'],
  ],
};

const operations = new Map();
for (const [group, rows] of Object.entries(groups)) {
  for (const [label, method, path, options = {}] of rows) {
    const id = method + ' ' + path;
    const fields = [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
    operations.set(id, { id, group, label, method, path, fields, ...options });
  }
}

export function accountActions() {
  return [...operations.values()].map(({ id, group, label, fields, query, body, upload, confirm, stream, oauthComplete }) => ({
    id, group, label, fields, query, body, upload, confirm, stream, oauthComplete,
  }));
}

const oauthStates = new Map();
const terminalEvents = new Set(['completed', 'error', 'cancelled']);
const maxFileBytes = 8 * 1024 * 1024;

async function requestFile(state, method, path, body, fetchImpl) {
  let token = await resolveAuthToken(state);
  if (!token) throw new Error('Connecte France Student pour continuer.');
  const send = () => fetchImpl(OFFICIAL_API_BASE_URL + path, {
    method, body, redirect: 'error', signal: AbortSignal.timeout(25_000),
    headers: { Authorization: `Bearer ${token}` },
  });
  let response = await send();
  if (response.status === 401 && state.webSessionConfigured) {
    await response.body?.cancel();
    token = await resolveAuthToken(state, { forceRefresh: true });
    response = await send();
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`France Student a répondu HTTP ${response.status}.`);
  }
  return response;
}

async function download(state, path, filename, fetchImpl) {
  const response = await requestFile(state, 'GET', path, undefined, fetchImpl);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxFileBytes) throw new Error('Le téléchargement dépasse 8 Mo.');
    chunks.push(chunk);
  }
  const header = response.headers.get('content-disposition') || '';
  const providerName = header.match(/filename="([^"]+)"/i)?.[1];
  return { download: { filename: (providerName || filename).replace(/[\\/:*?"<>|\x00-\x1F]/g, '_'), base64: Buffer.concat(chunks).toString('base64') } };
}

async function watchChat(state, chatId, cursor) {
  const timeout = AbortSignal.timeout(10_000);
  let text = '';
  let lastEventId = String(cursor ?? '0');
  if (!/^\d+$/.test(lastEventId)) throw new Error('Curseur de flux invalide.');
  let status = 'running';
  let error;
  try {
    const response = await resumeChatStream(state, chatId, lastEventId, timeout);
    if (!response) throw new Error('Connecte France Student pour suivre le flux.');
    for await (const { id, event } of readSseFrames(response.body)) {
      if (id) lastEventId = id;
      if (event.type === 'response.output_text.delta') text = (text + String(event.delta || '')).slice(-60_000);
      if (terminalEvents.has(event.type)) {
        status = event.type;
        error = event.type === 'error' ? event.message : undefined;
        break;
      }
    }
    await response.body.cancel().catch(() => {});
    if (status === 'running') status = 'closed';
  } catch (failure) {
    if (!timeout.aborted) throw failure;
  }
  return { stream: { text, lastEventId, status, error } };
}

function prepareBody(names, values) {
  if (!names) return undefined;
  const body = {};
  for (const name of names) {
    const value = values[name];
    if (['allowedDomains', 'blockedDomains'].includes(name)) {
      body[name] = String(value || '').split(/[\s,]+/).filter(Boolean);
    } else if (name === 'enabled') {
      if (value === 'true' || value === 'false') body[name] = value === 'true';
    } else if (typeof value === 'string' && value.trim()) {
      body[name] = value.trim();
    }
  }
  return body;
}

export async function executeAccountAction(state, data, { json = fsJson, fetchImpl = fetch } = {}) {
  const action = operations.get(data?.action);
  if (!action) throw new Error('Action France Student inconnue.');
  if (action.confirm && data.confirmed !== true) throw new Error('Confirme cette action.');
  const values = data.values || {};
  let path = action.path.replace(/\{(\w+)\}/g, (_match, field) => {
    const value = String(values[field] || '').trim();
    if (!value || value === '.' || value === '..' || /[\x00-\x1F]/.test(value)) throw new Error(`Renseigne ${field}.`);
    return encodeURIComponent(value);
  });
  const query = new URLSearchParams();
  if (action.query?.includes('cursor_chat_id')) query.set('limit', '20');
  for (const key of action.query || []) if (values[key]) query.set(key, values[key]);
  if (query.size) path += `?${query}`;

  if (action.stream) return watchChat(state, values.chatId, data.cursor);
  if (action.download) return download(state, path, action.download, fetchImpl);
  if (action.public) {
    const response = await fetchImpl(OFFICIAL_API_BASE_URL + path, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`France Student a répondu HTTP ${response.status}.`);
    return { result: await response.json() };
  }
  if (action.upload) {
    const files = Array.isArray(data.files) ? data.files : [];
    if (!files.length || files.length > (action.upload === 'file' ? 1 : 15)) throw new Error('Sélectionne les fichiers à envoyer.');
    const form = new FormData();
    let size = 0;
    for (const file of files) {
      if (typeof file?.base64 !== 'string' || typeof file?.name !== 'string') throw new Error('Fichier invalide.');
      const bytes = Buffer.from(file.base64, 'base64');
      size += bytes.length;
      if (size > maxFileBytes) throw new Error('Les fichiers dépassent 8 Mo au total.');
      form.append(action.upload, new Blob([bytes]), file.name.replace(/^.*[\\/]/, ''));
    }
    const response = await requestFile(state, 'POST', path, form, fetchImpl);
    const raw = await response.text();
    return { result: raw ? JSON.parse(raw) : null };
  }

  let body = prepareBody(action.body, values);
  if (action.oauthComplete) {
    const callback = new URL(String(values.callbackUrl || ''));
    const code = callback.searchParams.get('code');
    const flow = callback.searchParams.get('state');
    const pending = oauthStates.get(flow);
    if (!code || !pending || Date.now() >= pending.expiresAt || pending.credentialVersion !== state.credentialVersion) {
      throw new Error('Retour OAuth invalide ou expiré. Démarre une nouvelle connexion.');
    }
    body = { code, state: flow };
  }
  if (action.path === '/conversation-imports/openai') {
    const link = new URL(body?.link || '');
    if (link.protocol !== 'https:' || !['chatgpt.com', 'chat.openai.com'].includes(link.hostname) || !/^\/share\/[0-9a-f-]+\/?$/i.test(link.pathname)) {
      throw new Error('Utilise un lien de partage public ChatGPT.');
    }
  }
  const result = await json(state, action.method, path, body, AbortSignal.timeout(20_000));
  if (action.oauthStart) {
    const url = new URL(result?.authorization_url);
    if (url.protocol !== 'https:' || !result.state) throw new Error('URL OAuth non valide.');
    for (const [flow, pending] of oauthStates) if (Date.now() >= pending.expiresAt) oauthStates.delete(flow);
    oauthStates.set(result.state, { expiresAt: Date.now() + 10 * 60_000, credentialVersion: state.credentialVersion });
    return { authorizationUrl: url.href };
  }
  if (action.oauthComplete) {
    oauthStates.delete(body.state);
    return { result: { connected: true } };
  }
  if (action.path.startsWith('/mcp/servers')) {
    const confidential = new Set(['authorization', 'headers', 'access_token', 'refresh_token', 'oauth_token', 'client_secret']);
    return { result: JSON.parse(JSON.stringify(result ?? null, (key, value) => confidential.has(key.toLowerCase()) ? undefined : value)) };
  }
  return { result };
}
