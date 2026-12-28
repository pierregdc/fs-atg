import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  FULL_CASCADE_MAX_FALLBACK_MODELS,
  acquireGlobalSlot,
  deleteChat,
  downloadGeneratedImage,
  fetchImageGenerationModels,
  streamGeneration,
  loadState,
  fetchModelCatalog,
  fetchQuotaSnapshot,
  fetchAgentsAndModels,
  pickModel,
  modelSupportsClientTools,
  isQuotaExemptModel,
  streamGenerationWithRefusalFallback,
} from './fs_core.mjs';

const PORT = Number(process.env.FS_BRIDGE_PORT || 52000);
const HOST = process.env.FS_BRIDGE_HOST || '127.0.0.1';
const QUOTA_TTL_MS = 20_000;
const MODELS_TTL_MS = 60_000;

let cachedQuota = { at: 0, value: null };
let cachedBundle = { at: 0, value: null };

const VIRTUAL_MODELS = [
  { id: 'fs-auto', label: 'France Student (Auto)', directive: null, effort: 'auto' },
  { id: 'fs-quality', label: 'France Student (Fort)', directive: '/quality', effort: 'deep' },
  { id: 'fs-max', label: 'France Student (Max)', directive: '/max', effort: 'max' },
  { id: 'fs-eco', label: 'France Student (Éco)', directive: '/eco', effort: 'standard' },
  { id: 'fs-hors-quota', label: 'France Student (Hors quota Mistral)', directive: '/mistral', effort: 'standard' },
];

async function getFreshQuota(state) {
  if (Date.now() - cachedQuota.at < QUOTA_TTL_MS && cachedQuota.value !== null) {
    return cachedQuota.value;
  }
  const q = await fetchQuotaSnapshot(state).catch(() => null);
  cachedQuota = { at: Date.now(), value: q };
  return q;
}

async function getFreshBundle(state) {
  if (Date.now() - cachedBundle.at < MODELS_TTL_MS && cachedBundle.value) {
    return cachedBundle.value;
  }
  const bundle = await fetchAgentsAndModels(state).catch(() => ({ ids: [], agentMap: new Map(), metaMap: new Map() }));
  cachedBundle = { at: Date.now(), value: bundle };
  return bundle;
}

function normalizeSchemaType(val) {
  if (!val) return undefined;
  const s = String(val).toLowerCase();
  if (['object', 'string', 'number', 'integer', 'boolean', 'array', 'null'].includes(s)) return s;
  return s;
}

export function normalizeJsonSchema(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
  if (Array.isArray(schema)) return schema.map(normalizeJsonSchema);
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type') {
      out.type = normalizeSchemaType(v);
    } else if (k === 'properties' && v && typeof v === 'object') {
      out.properties = {};
      for (const [pk, pv] of Object.entries(v)) out.properties[pk] = normalizeJsonSchema(pv);
    } else if (k === 'items' && v && typeof v === 'object') {
      out.items = normalizeJsonSchema(v);
    } else if ((k === 'anyOf' || k === 'oneOf' || k === 'allOf') && Array.isArray(v)) {
      out[k] = v.map(normalizeJsonSchema);
    } else {
      out[k] = v;
    }
  }
  if (!out.type && out.properties) out.type = 'object';
  return out;
}

export function geminiToolsToClientTools(geminiTools) {
  const out = [];
  if (!Array.isArray(geminiTools)) return out;
  for (const group of geminiTools) {
    const decls = Array.isArray(group?.functionDeclarations)
      ? group.functionDeclarations
      : (Array.isArray(group?.function_declarations) ? group.function_declarations : []);
    for (const d of decls) {
      if (!d?.name) continue;
      out.push({
        name: String(d.name),
        description: String(d.description || ''),
        parameters: normalizeJsonSchema(d.parameters || d.parametersJsonSchema || { type: 'object', properties: {} }),
      });
    }
  }
  return out;
}

export function openAiToolsToClientTools(openAiTools) {
  const out = [];
  if (!Array.isArray(openAiTools)) return out;
  for (const t of openAiTools) {
    const fn = t?.function || t;
    if (!fn?.name) continue;
    out.push({
      name: String(fn.name),
      description: String(fn.description || ''),
      parameters: normalizeJsonSchema(fn.parameters || { type: 'object', properties: {} }),
    });
  }
  return out;
}

export function geminiRequestToPrompt(body) {
  let instructions = '';
  let hasImages = false;
  const sys = body?.systemInstruction || body?.system_instruction;
  if (typeof sys === 'string') {
    instructions = sys.trim();
  } else if (Array.isArray(sys?.parts)) {
    instructions = sys.parts.map((p) => p?.text || '').filter(Boolean).join('\n').trim();
  }

  const contents = Array.isArray(body?.contents) ? body.contents : [];
  const turns = [];
  for (const item of contents) {
    const role = item?.role === 'model' ? 'Assistant' : 'User';
    const parts = Array.isArray(item?.parts) ? item.parts : [];
    const lines = [];
    for (const p of parts) {
      if (p?.inlineData || p?.inline_data || p?.fileData || p?.file_data) {
        hasImages = true;
      }
      if (typeof p?.text === 'string' && p.text.trim()) {
        if (!p.thought) lines.push(p.text);
      } else if (p?.functionCall || p?.function_call) {
        const fc = p.functionCall || p.function_call;
        lines.push(`[Tool Call: ${fc.name}(${JSON.stringify(fc.args ?? {})})]`);
      } else if (p?.functionResponse || p?.function_response) {
        const fr = p.functionResponse || p.function_response;
        lines.push(`[Tool Result (${fr.name}): ${JSON.stringify(fr.response ?? {})}]`);
      }
    }
    if (lines.length) turns.push(`${role}:\n${lines.join('\n')}`);
  }
  const prompt = turns.length === 1 && turns[0].startsWith('User:\n')
    ? turns[0].slice('User:\n'.length)
    : (turns.join('\n\n') || 'Bonjour');
  return { instructions, prompt, hasImages };
}

export function openAiMessagesToPrompt(messages) {
  let instructions = '';
  let hasImages = false;
  const turns = [];
  for (const msg of Array.isArray(messages) ? messages : []) {
    if (Array.isArray(msg?.content) && msg.content.some((c) => c?.type === 'image_url' || c?.type === 'input_image')) {
      hasImages = true;
    }
    const rawContent = typeof msg?.content === 'string'
      ? msg.content
      : (Array.isArray(msg?.content)
        ? msg.content.map((c) => (typeof c === 'string' ? c : (c?.text || ''))).filter(Boolean).join('\n')
        : (msg?.content ? JSON.stringify(msg.content) : ''));

    if (msg?.role === 'system' || msg?.role === 'developer') {
      if (rawContent) instructions += (instructions ? '\n\n' : '') + rawContent;
    } else if (msg?.role === 'tool') {
      turns.push(`Tool Result (${msg.name || msg.tool_call_id || 'tool'}):\n${rawContent}`);
    } else if (msg?.role === 'assistant') {
      const blocks = [];
      if (rawContent) blocks.push(rawContent);
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          const fn = tc?.function || {};
          blocks.push(`[Tool Call: ${fn.name || 'tool'}(${fn.arguments || '{}'})]`);
        }
      }
      if (blocks.length) turns.push(`Assistant:\n${blocks.join('\n')}`);
    } else if (rawContent) {
      turns.push(`User:\n${rawContent}`);
    }
  }
  const prompt = turns.length === 1 && turns[0].startsWith('User:\n')
    ? turns[0].slice('User:\n'.length)
    : (turns.join('\n\n') || 'Bonjour');
  return { instructions, prompt, hasImages };
}

function extractLatestUserTurn(prompt) {
  const text = String(prompt ?? '').trim();
  const marker = /(?:^|\n\n)User:\n/g;
  let lastIdx = -1;
  let m;
  while ((m = marker.exec(text)) !== null) lastIdx = m.index + m[0].length;
  return lastIdx >= 0 ? text.slice(lastIdx).trim() : text;
}

export async function resolveBridgeRoute(requestedModelId, prompt, state, bundle, quota, { hasImages = false } = {}) {
  const cleanReq = String(requestedModelId || 'fs-auto')
    .replace(/^models\//i, '')
    .replace(/^fs:/i, '')
    .trim();
  const virtual = VIRTUAL_MODELS.find((v) => v.id === cleanReq.toLowerCase());
  const latestTurn = extractLatestUserTurn(prompt);
  const rawTask = virtual?.directive ? `${virtual.directive} ${latestTurn}` : latestTurn;
  const explicitModel = !virtual && cleanReq && cleanReq !== 'auto' ? cleanReq : null;
  const effectiveState = virtual?.effort ? { ...state, reasoningEffort: virtual.effort } : state;

  const route = pickModel(rawTask, bundle.ids || [], effectiveState, explicitModel, {
    metaMap: bundle.metaMap,
    hasImages,
    quotaRemainingPct: quota?.remainingPct ?? null,
    cutoffPercent: state?.cutoffPercent ?? 15,
    webSearchMode: 'off',
    canvasMode: 'off',
    imageGenMode: 'off',
  });
  return { route, effectiveState };
}

export function buildAntigravityCliConfig(port = PORT) {
  const base = `http://${HOST}:${port}`;
  const customModels = {};
  for (const vm of VIRTUAL_MODELS) {
    customModels[vm.id] = {
      modelName: `gemini-api://${base}/models/${vm.id}`,
      label: vm.label,
      maxTokens: 128000,
      toolFormatterType: 'TOOL_FORMATTER_TYPE_XML',
      modelFeatures: {
        supportsToolCalls: true,
        supportsThinking: true,
        supportsImages: false,
        supportsVideo: false,
        supportsPdf: false,
        supportsAudio: false,
      },
    };
  }
  return {
    modelProvider: 'gemini',
    customModelsConfig: {
      customModels,
    },
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function geminiUsageFrom(usage) {
  if (!usage) return undefined;
  const promptTokenCount = Number(usage.input_tokens ?? usage.promptTokenCount ?? 0);
  const candidatesTokenCount = Number(usage.output_tokens ?? usage.candidatesTokenCount ?? 0);
  const totalTokenCount = Number(usage.total_tokens ?? usage.totalTokenCount ?? (promptTokenCount + candidatesTokenCount));
  return { promptTokenCount, candidatesTokenCount, totalTokenCount };
}

function geminiPartsFromResult(result) {
  const parts = [];
  if (result?.text) parts.push({ text: result.text });
  for (const tc of result?.toolCalls || []) {
    parts.push({
      functionCall: {
        name: tc.name,
        args: tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : {},
      },
    });
  }
  if (!parts.length) parts.push({ text: '' });
  return parts;
}

function imageRequestError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function isLocalImageClient(req) {
  if (req.headers.origin || req.headers['sec-fetch-site']) return false;
  const remote = String(req.socket.remoteAddress || '');
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return false;
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(String(req.headers.host || ''))) return false;
  const expected = process.env.FS_BRIDGE_IMAGE_TOKEN;
  if (!expected) return true;
  const token = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /i, ''));
  const serverToken = Buffer.from(expected);
  return token.length === serverToken.length && timingSafeEqual(token, serverToken);
}

function parseImageOptions(body) {
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt || prompt.length > 12_000) throw imageRequestError('Renseigne un prompt de 1 à 12 000 caractères.');
  const count = body.n ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 4) throw imageRequestError('n doit être compris entre 1 et 4.');
  const format = body.response_format ?? 'b64_json';
  if (!['b64_json', 'url'].includes(format)) throw imageRequestError('response_format attend b64_json ou url.');
  if (body.model !== undefined && (typeof body.model !== 'string' || !body.model.trim() || body.model.length > 100)) {
    throw imageRequestError('Identifiant de générateur invalide.');
  }
  if (body.size !== undefined && !['auto', '1024x1024', '1024x1536', '1536x1024'].includes(body.size)) {
    throw imageRequestError('Taille non prise en charge.');
  }
  if (body.quality !== undefined && !['auto', 'standard', 'medium', 'high', 'hd'].includes(body.quality)) {
    throw imageRequestError('Qualité non prise en charge.');
  }
  return { prompt, count, format, model: body.model || 'auto', size: body.size, quality: body.quality };
}

async function generateLocalImages(options, signal) {
  const state = loadState();
  const [images, agents] = await Promise.all([fetchImageGenerationModels(state), fetchAgentsAndModels(state)]);
  if (options.model !== 'auto' && !images.models.some((model) => model.id === options.model)) {
    throw imageRequestError('Ce générateur d’image ne figure pas dans le catalogue France Student.');
  }
  const eligible = agents.ids.filter((id) => agents.agentMap.has(id) && !isQuotaExemptModel(id, agents.metaMap?.get(id)));
  if (!agents.available || !eligible.length) throw imageRequestError('Aucun agent France Student compatible disponible.', 503);
  const items = [];
  const lease = await acquireGlobalSlot(state, 'bridge-image-' + randomUUID(), signal);
  try {
    for (let i = 0; i < options.count; i++) {
      const current = loadState();
      if (current.credentialVersion !== state.credentialVersion) throw imageRequestError('Le compte France Student a changé.', 409);
      const quota = await fetchQuotaSnapshot(current);
      if (!Number.isFinite(quota.remainingPct) || quota.remainingPct <= (current.cutoffPercent ?? 15)) {
        throw imageRequestError('Réserve FS atteinte ou budget inconnu.', 429);
      }
      const details = [options.size && options.size !== 'auto' ? `Format souhaité : ${options.size}.` : '',
        options.quality && options.quality !== 'auto' ? `Qualité souhaitée : ${options.quality}.` : ''].filter(Boolean).join(' ');
      const route = pickModel(`Génère une seule image : ${options.prompt}
${details}`, eligible,
        { ...current, imageModelPreference: options.model }, undefined, {
          metaMap: agents.metaMap, imageModels: images.models,
          imageGenMode: 'on', webSearchMode: 'off', canvasMode: 'off', quotaRemainingPct: quota.remainingPct,
        });
      if (route.needsApproval || !route.imageGenerationModel) throw imageRequestError('Le modèle demande une autorisation dans le panneau.', 403);
      let temporaryId;
      try {
        const result = await streamGeneration({
          state: current, model: route.model, agentMap: agents.agentMap, prompt: route.prompt,
          enableImageGen: true, imageGenerationModel: route.imageGenerationModel, requireImageModel: true, enableWebSearch: false,
          clientTools: [], signal, onChatId: (chatId) => { temporaryId = chatId; },
        });
        temporaryId ||= result.chatId;
        const image = result.generatedImages?.find((item) => item.id && item.chatId && item.messageId && item.resultAvailable);
        if (!image) throw imageRequestError('Le moteur n’a retourné aucune image téléchargeable.', 502);
        const file = await downloadGeneratedImage(current, image.chatId, image.messageId, image.id, { signal });
        if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'].includes(file.contentType)
            || file.bytes > 12 * 1024 * 1024) throw imageRequestError('Image trop volumineuse ou format inattendu.', 502);
        items.push({ buffer: file.buffer, contentType: file.contentType, revised_prompt: image.revisedPrompt || undefined });
      } finally {
        if (temporaryId) await deleteChat(current, temporaryId).catch(() => {});
      }
    }
    return { items };
  } catch (error) {
    if (!items.length || signal.aborted) throw error;
    return { items, warning: `${items.length}/${options.count} images générées. ${String(error.message).slice(0, 170)}` };
  } finally { lease.release(); }
}

async function readImageRequest(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || ''))) {
    throw imageRequestError('Content-Type application/json requis.', 415);
  }
  if (Number(req.headers['content-length'] || 0) > 65_536) throw imageRequestError('Corps de requête trop volumineux.', 413);
  let length = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 65_536) throw imageRequestError('Corps de requête trop volumineux.', 413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw imageRequestError('JSON invalide.'); }
  return parseImageOptions(body);
}

export async function generateMcpText({ task, model = 'fs-auto' }, signal) {
  const state = loadState();
  const [quota, bundle] = await Promise.all([getFreshQuota(state), getFreshBundle(state)]);
  const { route, effectiveState } = await resolveBridgeRoute(model, task, state, bundle, quota);
  if (!route.model || route.needsApproval) throw new Error('Choix du modèle à confirmer.');
  const result = await streamGenerationWithRefusalFallback({
    state: effectiveState, model: route.model, prompt: task, instructions: '',
    fallbackChain: route.fallbackChain, mistralFallbackChain: route.mistralFallbackChain,
    availableModels: bundle.ids, agentMap: bundle.agentMap, quotaRemainingPct: quota?.remainingPct,
    quotaBypass: Boolean(route.quotaBypass), reasoningEffort: route.reasoningEffort,
    clientTools: [], enableWebSearch: false, enableCanvas: false, signal,
  });
  if (!result.text) throw new Error('Réponse vide.');
  return { model: result.model || route.model, response: result.text };
}

export function createBridgeServer({ imageGenerator = generateLocalImages } = {}) {
  const imageCache = new Map();
  let imageBusy = false;
  return http.createServer(async (req, res) => {
    const reqOrigin = String(req.headers.origin || '');
    if (reqOrigin && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
    } else if (reqOrigin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Forbidden origin' }));
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const pathname = parsedUrl.pathname;
    const altSse = parsedUrl.searchParams.get('alt') === 'sse';

    if (pathname === '/health' && req.method === 'GET') {
      const state = loadState();
      const quota = await getFreshQuota(state);
      return sendJson(res, 200, {
        ok: true,
        bridge: 'fs-atg',
        port: PORT,
        quotaRemainingPct: quota?.remainingPct ?? null,
        virtualModels: VIRTUAL_MODELS.map((v) => v.id),
      });
    }

    if (pathname === '/v1/images/generations' || pathname.startsWith('/v1/images/result/')) {
      res.removeHeader('Access-Control-Allow-Origin');
      res.setHeader('Cache-Control', 'no-store');
      if (!isLocalImageClient(req)) return sendJson(res, 403, { error: { message: 'Client local ou jeton requis.' } });
      for (const [id, file] of imageCache) if (file.expiry < Date.now()) imageCache.delete(id);
      if (req.method === 'GET' && pathname.startsWith('/v1/images/result/')) {
        const file = imageCache.get(pathname.split('/').at(-1));
        if (!file) return sendJson(res, 404, { error: { message: 'Image expirée ou inconnue.' } });
        res.writeHead(200, { 'Content-Type': file.contentType, 'X-Content-Type-Options': 'nosniff' });
        return res.end(file.buffer);
      }
      if (pathname !== '/v1/images/generations' || req.method !== 'POST') {
        return sendJson(res, 405, { error: { message: 'Méthode non prise en charge.' } });
      }
      if (imageBusy) return sendJson(res, 429, { error: { message: 'Une génération locale est déjà en cours.' } });
      imageBusy = true;
      const abort = new AbortController();
      res.once('close', () => { if (!res.writableEnded) abort.abort(); });
      try {
        const options = await readImageRequest(req);
        const result = await imageGenerator(options, AbortSignal.any([abort.signal, AbortSignal.timeout(600_000)]));
        const data = (Array.isArray(result) ? result : result.items).map(({ buffer, contentType, revised_prompt }) => {
          if (options.format === 'b64_json') return { b64_json: buffer.toString('base64'), revised_prompt };
          const id = randomUUID();
          if (imageCache.size >= 8) imageCache.delete(imageCache.keys().next().value);
          imageCache.set(id, { buffer, contentType, expiry: Date.now() + 15 * 60_000 });
          return { url: `http://${req.headers.host}/v1/images/result/${id}`, revised_prompt };
        });
        return sendJson(res, 200, { created: Math.floor(Date.now() / 1000), data, ...(result.warning ? { warning: result.warning } : {}) });
      } catch (error) {
        const code = error.status >= 400 && error.status <= 599 ? error.status : 502;
        return sendJson(res, code, { error: { message: String(error.message || 'Échec de la génération').slice(0, 250) } });
      } finally { imageBusy = false; }
    }

    // 1. OpenAI Models list: GET /v1/models
    if (pathname === '/v1/models' && req.method === 'GET') {
      try {
        const state = loadState();
        const cat = await fetchModelCatalog(state).catch(() => ({ models: [] }));
        const now = Math.floor(Date.now() / 1000);
        const modelsList = [
          ...VIRTUAL_MODELS.map((vm) => ({
            id: vm.id,
            object: 'model',
            created: now,
            owned_by: 'francestudent',
            name: vm.label,
          })),
          ...(cat?.models || []).map((m) => ({
            id: m.id || m.name,
            object: 'model',
            created: now,
            owned_by: 'francestudent',
            name: m.name || m.id,
          })),
        ];
        return sendJson(res, 200, { object: 'list', data: modelsList });
      } catch (err) {
        return sendJson(res, 500, { error: { message: err.message } });
      }
    }

    // 2. Gemini Models list: GET /v1beta/models or /models
    if ((pathname === '/v1beta/models' || pathname === '/models') && req.method === 'GET') {
      try {
        const state = loadState();
        const cat = await fetchModelCatalog(state).catch(() => ({ models: [] }));
        const toGemini = (id, displayName, ctx = 128000) => ({
          name: `models/${id}`,
          baseModelId: id,
          version: '1.0',
          displayName: displayName || id,
          description: `France Student bridge (${id})`,
          inputTokenLimit: ctx || 128000,
          outputTokenLimit: 16384,
          supportedGenerationMethods: ['generateContent', 'streamGenerateContent'],
        });
        const models = [
          ...VIRTUAL_MODELS.map((vm) => toGemini(vm.id, vm.label, 200000)),
          ...(cat?.models || []).map((m) => toGemini(m.id || m.name, m.name || m.id, m.contextWindow)),
        ];
        return sendJson(res, 200, { models });
      } catch (err) {
        return sendJson(res, 500, { error: { message: err.message } });
      }
    }

    // 3. Gemini generateContent / streamGenerateContent (for Antigravity CLI customModelsConfig)
    const geminiMatch = /^\/(?:v1beta|v1)?\/?models\/([^:/]+):(generateContent|streamGenerateContent)$/i.exec(pathname);
    if (geminiMatch && req.method === 'POST') {
      const requestedModel = decodeURIComponent(geminiMatch[1]);
      const action = geminiMatch[2];
      const isStream = action.toLowerCase() === 'streamgeneratecontent';
      let raw = '';
      for await (const chunk of req) raw += chunk;

      const ac = new AbortController();
      req.on('close', () => ac.abort());

      try {
        const body = JSON.parse(raw || '{}');
        const state = loadState();
        const [quota, bundle] = await Promise.all([getFreshQuota(state), getFreshBundle(state)]);
        const { instructions, prompt, hasImages } = geminiRequestToPrompt(body);
        const { route, effectiveState } = await resolveBridgeRoute(requestedModel, prompt, state, bundle, quota, { hasImages });
        const rawClientTools = geminiToolsToClientTools(body.tools);
        const clientTools = modelSupportsClientTools(route.model) ? rawClientTools : [];

        if (isStream && altSse) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          const writeEvent = (payload) => {
            if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
          };
          const result = await streamGenerationWithRefusalFallback({
            state: effectiveState,
            model: route.model,
            fallbackChain: route.fallbackChain,
            mistralFallbackChain: route.mistralFallbackChain,
            maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, (bundle.ids || []).length),
            availableModels: bundle.ids || [],
            quotaBypass: Boolean(route.quotaBypass),
            quotaRemainingPct: quota?.remainingPct ?? null,
            agentMap: bundle.agentMap,
            instructions,
            prompt,
            clientTools,
            returnToolCalls: clientTools.length > 0,
            reasoningEffort: route.reasoningEffort || undefined,
            enableWebSearch: false,
            enableCanvas: false,
            signal: ac.signal,
            onReasoning: (delta) => {
              if (!delta) return;
              writeEvent({
                candidates: [{ index: 0, content: { role: 'model', parts: [{ thought: true, text: delta }] } }],
                modelVersion: route.model,
              });
            },
            onText: (chunk) => {
              if (!chunk) return;
              writeEvent({
                candidates: [{ index: 0, content: { role: 'model', parts: [{ text: chunk }] } }],
                modelVersion: route.model,
              });
            },
          });

          const finalParts = [];
          for (const tc of result?.toolCalls || []) {
            finalParts.push({
              functionCall: {
                name: tc.name,
                args: tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : {},
              },
            });
          }
          writeEvent({
            candidates: [{
              index: 0,
              content: { role: 'model', parts: finalParts.length ? finalParts : [{ text: '' }] },
              finishReason: 'STOP',
            }],
            ...(geminiUsageFrom(result?.usage) ? { usageMetadata: geminiUsageFrom(result.usage) } : {}),
            modelVersion: result?.model || route.model,
          });
          res.end();
          return;
        }

        const result = await streamGenerationWithRefusalFallback({
          state: effectiveState,
          model: route.model,
          fallbackChain: route.fallbackChain,
          mistralFallbackChain: route.mistralFallbackChain,
          maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, (bundle.ids || []).length),
          availableModels: bundle.ids || [],
          quotaBypass: Boolean(route.quotaBypass),
          quotaRemainingPct: quota?.remainingPct ?? null,
          agentMap: bundle.agentMap,
          instructions,
          prompt,
          clientTools,
          returnToolCalls: clientTools.length > 0,
          reasoningEffort: route.reasoningEffort || undefined,
          enableWebSearch: false,
          enableCanvas: false,
          signal: ac.signal,
        });

        const payload = {
          candidates: [{
            index: 0,
            content: { role: 'model', parts: geminiPartsFromResult(result) },
            finishReason: 'STOP',
          }],
          ...(geminiUsageFrom(result?.usage) ? { usageMetadata: geminiUsageFrom(result.usage) } : {}),
          modelVersion: result?.model || route.model,
        };
        return sendJson(res, 200, isStream ? [payload] : payload);
      } catch (err) {
        if (!res.headersSent) {
          return sendJson(res, Number(err?.status) || 500, {
            error: { code: Number(err?.status) || 500, message: err.message, status: 'INTERNAL' },
          });
        }
        res.end();
        return;
      }
    }

    // 4. OpenAI Chat Completions: POST /v1/chat/completions (for Antigravity Python SDK LocalOpenAIAgentConfig)
    if ((pathname === '/v1/chat/completions' || pathname === '/chat/completions') && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;

      const ac = new AbortController();
      req.on('close', () => ac.abort());

      try {
        const body = JSON.parse(raw || '{}');
        const requestedModel = body.model || 'fs-auto';
        const state = loadState();
        const [quota, bundle] = await Promise.all([getFreshQuota(state), getFreshBundle(state)]);
        const { instructions, prompt, hasImages } = openAiMessagesToPrompt(body.messages);
        const { route, effectiveState } = await resolveBridgeRoute(requestedModel, prompt, state, bundle, quota, { hasImages });
        const rawClientTools = openAiToolsToClientTools(body.tools);
        const clientTools = modelSupportsClientTools(route.model) ? rawClientTools : [];
        const stream = body.stream !== false;
        const completionId = 'chatcmpl-' + randomUUID();
        const created = Math.floor(Date.now() / 1000);

        if (stream) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          const result = await streamGenerationWithRefusalFallback({
            state: effectiveState,
            model: route.model,
            fallbackChain: route.fallbackChain,
            mistralFallbackChain: route.mistralFallbackChain,
            maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, (bundle.ids || []).length),
            availableModels: bundle.ids || [],
            quotaBypass: Boolean(route.quotaBypass),
            quotaRemainingPct: quota?.remainingPct ?? null,
            agentMap: bundle.agentMap,
            instructions,
            prompt,
            clientTools,
            returnToolCalls: clientTools.length > 0,
            reasoningEffort: route.reasoningEffort || undefined,
            enableWebSearch: false,
            enableCanvas: false,
            signal: ac.signal,
            onText: (chunk) => {
              if (!chunk || res.writableEnded) return;
              res.write(`data: ${JSON.stringify({
                id: completionId,
                object: 'chat.completion.chunk',
                created,
                model: route.model,
                choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }],
              })}\n\n`);
            },
            onReasoning: (delta) => {
              if (!delta || res.writableEnded) return;
              res.write(`data: ${JSON.stringify({
                id: completionId,
                object: 'chat.completion.chunk',
                created,
                model: route.model,
                choices: [{ index: 0, delta: { reasoning_content: delta }, finish_reason: null }],
              })}\n\n`);
            },
          });

          const returnedTools = result?.toolCalls || [];
          if (returnedTools.length) {
            res.write(`data: ${JSON.stringify({
              id: completionId,
              object: 'chat.completion.chunk',
              created,
              model: result?.model || route.model,
              choices: [{
                index: 0,
                delta: {
                  tool_calls: returnedTools.map((tc, idx) => ({
                    index: idx,
                    id: tc.callId || `call_${randomUUID().slice(0, 8)}`,
                    type: 'function',
                    function: {
                      name: tc.name,
                      arguments: JSON.stringify(tc.arguments ?? {}),
                    },
                  })),
                },
                finish_reason: null,
              }],
            })}\n\n`);
          }
          res.write(`data: ${JSON.stringify({
            id: completionId,
            object: 'chat.completion.chunk',
            created,
            model: result?.model || route.model,
            choices: [{ index: 0, delta: {}, finish_reason: returnedTools.length ? 'tool_calls' : 'stop' }],
          })}\n\n`);
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        const result = await streamGenerationWithRefusalFallback({
          state: effectiveState,
          model: route.model,
          fallbackChain: route.fallbackChain,
          mistralFallbackChain: route.mistralFallbackChain,
          maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, (bundle.ids || []).length),
          availableModels: bundle.ids || [],
          quotaBypass: Boolean(route.quotaBypass),
          quotaRemainingPct: quota?.remainingPct ?? null,
          agentMap: bundle.agentMap,
          instructions,
          prompt,
          clientTools,
          returnToolCalls: clientTools.length > 0,
          reasoningEffort: route.reasoningEffort || undefined,
          enableWebSearch: false,
          enableCanvas: false,
          signal: ac.signal,
        });

        const returnedTools = result?.toolCalls || [];
        return sendJson(res, 200, {
          id: completionId,
          object: 'chat.completion',
          created,
          model: result?.model || route.model,
          choices: [{
            index: 0,
            message: {
              role: 'assistant',
              content: result?.text || (returnedTools.length ? null : ''),
              ...(returnedTools.length ? {
                tool_calls: returnedTools.map((tc) => ({
                  id: tc.callId || `call_${randomUUID().slice(0, 8)}`,
                  type: 'function',
                  function: {
                    name: tc.name,
                    arguments: JSON.stringify(tc.arguments ?? {}),
                  },
                })),
              } : {}),
            },
            finish_reason: returnedTools.length ? 'tool_calls' : 'stop',
          }],
        });
      } catch (err) {
        if (!res.headersSent) {
          return sendJson(res, Number(err?.status) || 500, { error: { message: err.message } });
        }
        res.end();
        return;
      }
    }

    // 5. OpenAI Responses API: POST /v1/responses (pour OpenAI Codex CLI, etc.)
    if ((pathname === '/v1/responses' || pathname === '/responses') && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const state = loadState();
        const inputItems = Array.isArray(body?.input)
          ? body.input.map((it) => {
              if (typeof it === 'string') return { role: 'user', content: it };
              const c = Array.isArray(it?.content)
                ? it.content.map((p) => p?.text || p?.input_text || '').filter(Boolean).join('\n')
                : String(it?.content || it?.output || '');
              return { role: it?.role || 'user', content: c };
            })
          : [{ role: 'user', content: String(body?.input || '') }];

        const messages = [];
        if (body?.instructions) messages.push({ role: 'system', content: String(body.instructions) });
        messages.push(...inputItems);

        const [quota, bundle] = await Promise.all([getFreshQuota(state), getFreshBundle(state)]);
        const { instructions, prompt, hasImages } = openAiMessagesToPrompt(messages);
        const rawTools = openAiToolsToClientTools(body?.tools);
        const { route, effectiveState } = await resolveBridgeRoute(body?.model || 'fs-auto', prompt, state, bundle, quota, {
          hasImages,
        });
        const clientTools = modelSupportsClientTools(route.model) ? rawTools : [];
        const stream = Boolean(body?.stream);
        const respId = `resp_${randomUUID().slice(0, 12)}`;
        const msgId = `msg_${randomUUID().slice(0, 12)}`;
        const ac = new AbortController();
        req.on('close', () => ac.abort());

        if (stream) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(`event: response.created\ndata: ${JSON.stringify({ type: 'response.created', response: { id: respId, object: 'response', status: 'in_progress', model: route.model } })}\n\n`);
          const result = await streamGenerationWithRefusalFallback({
            state: effectiveState,
            model: route.model,
            fallbackChain: route.fallbackChain,
            mistralFallbackChain: route.mistralFallbackChain,
            maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, (bundle.ids || []).length),
            availableModels: bundle.ids || [],
            quotaBypass: Boolean(route.quotaBypass),
            quotaRemainingPct: quota?.remainingPct ?? null,
            agentMap: bundle.agentMap,
            instructions,
            prompt,
            clientTools,
            returnToolCalls: clientTools.length > 0,
            reasoningEffort: route.reasoningEffort || undefined,
            enableWebSearch: false,
            enableCanvas: false,
            signal: ac.signal,
            onText: (chunk) => {
              if (!chunk || res.writableEnded) return;
              res.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', item_id: msgId, output_index: 0, content_index: 0, delta: chunk })}\n\n`);
            },
          });
          res.write(`event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: { id: respId, object: 'response', status: 'completed', model: result?.model || route.model, output_text: result?.text || '' } })}\n\n`);
          res.end();
          return;
        }

        const result = await streamGenerationWithRefusalFallback({
          state: effectiveState,
          model: route.model,
          fallbackChain: route.fallbackChain,
          mistralFallbackChain: route.mistralFallbackChain,
          maxFallbackAttempts: Math.max(FULL_CASCADE_MAX_FALLBACK_MODELS, (bundle.ids || []).length),
          availableModels: bundle.ids || [],
          quotaBypass: Boolean(route.quotaBypass),
          quotaRemainingPct: quota?.remainingPct ?? null,
          agentMap: bundle.agentMap,
          instructions,
          prompt,
          clientTools,
          returnToolCalls: clientTools.length > 0,
          reasoningEffort: route.reasoningEffort || undefined,
          enableWebSearch: false,
          enableCanvas: false,
          signal: ac.signal,
        });

        return sendJson(res, 200, {
          id: respId,
          object: 'response',
          status: 'completed',
          model: result?.model || route.model,
          output_text: result?.text || '',
          output: [{
            id: msgId,
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: result?.text || '' }],
          }],
        });
      } catch (err) {
        if (!res.headersSent) {
          return sendJson(res, Number(err?.status) || 500, { error: { message: err.message } });
        }
        res.end();
        return;
      }
    }

    return sendJson(res, 404, { error: { message: 'Not found' } });
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase();
if (isMain) {
  if (process.argv.includes('--print-cli-config')) {
    console.log(JSON.stringify(buildAntigravityCliConfig(PORT), null, 2));
    process.exit(0);
  }
  const server = createBridgeServer();
  server.listen(PORT, HOST, () => {
    console.log(`FS_BRIDGE_READY http://${HOST}:${PORT} (Gemini API + OpenAI compatible)`);
  });
}
