import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { loadState, saveState, writeLiveJobs } from './fs_core.mjs';
import { generateMcpText } from './fs_bridge.mjs';

const request = {
  task: z.string().trim().min(1).max(32000),
  model: z.string().trim().min(1).max(128).optional(),
};
const annotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };

async function trackedGeneration(member, signal) {
  const startedAt = Date.now();
  const job = {
    jobId: randomUUID(), client: 'MCP Web', status: 'running', startedAt, createdAt: startedAt,
    title: [member.role, member.task.split('\n')[0].slice(0, 80)].filter(Boolean).join(' · '),
    model: member.model || 'fs-auto', activityPhase: 'working',
  };
  writeLiveJobs([job]);
  const heartbeat = setInterval(() => writeLiveJobs([job]), 15000);
  try {
    const result = await generateMcpText(member, signal);
    Object.assign(job, result, { status: 'done' });
    return result;
  } catch (error) {
    job.status = signal.aborted ? 'cancelled' : 'error';
    job.error = signal.aborted ? 'Demande interrompue.' : 'La génération a échoué.';
    throw error;
  } finally {
    clearInterval(heartbeat);
    writeLiveJobs([]);
    try {
      const state = loadState();
      state.history = [{ ...job, endedAt: Date.now() }, ...(state.history || [])];
      saveState(state);
    } catch { console.warn('Compte rendu MCP non enregistré.'); }
  }
}

function textServer(generate, signal) {
  const server = new McpServer({ name: 'france-student-text', version: '1.0.0' });
  async function run(member) {
    try {
      signal.throwIfAborted();
      const result = await generate(member, signal);
      return { role: member.role, status: 'done', ...result };
    } catch {
      return { role: member.role, status: 'error', error: 'Génération indisponible. Vérifie le modèle, la connexion et le quota France Student.' };
    }
  }
  server.registerTool('fs_ask', {
    description: 'Envoie une demande de texte à France Student et renvoie la réponse complète. Consomme du quota.',
    inputSchema: request, annotations,
  }, async args => {
    const result = await run(args);
    return { isError: result.status === 'error', content: [{ type: 'text', text: result.response || result.error }] };
  });
  server.registerTool('fs_team', {
    description: 'Soumet deux à quatre tâches de texte indépendantes. Une génération par rôle, avec la réponse complète de chacun.',
    inputSchema: { members: z.array(z.object({ ...request, role: z.string().trim().min(1).max(80) })).min(2).max(4) },
    annotations,
  }, async ({ members }) => {
    const results = [];
    for (const member of members) results.push(await run(member));
    return { isError: results.every(r => r.status === 'error'),
      content: results.map(result => ({ type: 'text', text: JSON.stringify(result) })) };
  });
  return server;
}

// Dedicated listener for a trusted private tunnel or authenticated reverse proxy.
export function createWebMcp({ token = process.env.FS_MCP_TOKEN, generate = trackedGeneration } = {}) {
  if (!token || token.trim().length < 32) throw new Error('FS_MCP_TOKEN doit contenir au moins 32 caractères.');
  const expected = Buffer.from('Bearer ' + token);
  let busy = false;
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url !== '/mcp') return res.writeHead(404).end();
    if (req.headers.origin) return res.writeHead(403).end();
    const auth = Buffer.from(req.headers.authorization || '');
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
      return res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
    }
    if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end();
    if (busy) return res.writeHead(429, { 'Retry-After': '5' }).end();
    busy = true;
    const controller = new AbortController();
    const server = textServer(generate, controller.signal);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.once('close', () => controller.abort());
    try {
      await server.connect(transport);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const request = new Request('http://127.0.0.1/mcp', {
        method: 'POST', headers: req.headers, body: Buffer.concat(chunks), signal: controller.signal,
      });
      const response = await transport.handleRequest(request);
      const body = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(body);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    } finally {
      busy = false;
      await server.close().catch(() => {});
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createWebMcp().listen(52001, '127.0.0.1', () => console.log('MCP France Student · http://127.0.0.1:52001/mcp'));
}
