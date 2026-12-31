import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP_STATE_DIR = mkdtempSync(join(tmpdir(), 'fs-atg-autoroute-v2-'));
process.env.FS_ATG_STATE_DIR = TMP_STATE_DIR;
after(() => {
  try { rmSync(TMP_STATE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});

const {
  DEFAULT_STATE,
  DEFAULT_AGENTS,
  pickModel,
  scoreTaskComplexity,
  resolveEffectiveReasoningEffort,
  isInvalidThinkingSignatureError,
  summarizeRetryReason,
  streamGeneration,
  buildCategoryFallbackChain,
} = await import('../fs_core.mjs');
const { createProjectCheckpoint } = await import('../project_checkpoints.mjs');

const ALL_POOL = DEFAULT_AGENTS.map((a) => a.model);
const AUTO_STATE = { ...structuredClone(DEFAULT_STATE), _ephemeral: true, reasoningEffort: 'auto', routingProfile: 'auto' };

test('DEFAULT_STATE uses auto reasoningEffort and agent/rule docs reflect 2-axis auto routing', () => {
  assert.equal(DEFAULT_STATE.reasoningEffort, 'auto');
  const agentMd = readFileSync(new URL('../agents/france-student.md', import.meta.url), 'utf-8');
  assert.match(agentMd, /reasoningEffort="auto"/);
  assert.match(agentMd, /fs_delegate/);
  const rulesMd = readFileSync(new URL('../rules/AGENTS.md', import.meta.url), 'utf-8');
  assert.match(rulesMd, /fs_delegate/);
});

test('Auto 2-axis routing: trivial Q&A -> Ministral 0% (or Luna if disabled)', () => {
  const r = pickModel('Quelle est la capitale de la France ?', ALL_POOL, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(r.complexity.level, 'trivial');
  assert.equal(r.model, 'ministral-14b-latest');
  assert.equal(r.quotaBypass, true);

  const rNoMistral = pickModel('Quelle est la capitale de la France ?', ALL_POOL, { ...AUTO_STATE, mistralFirstForSimple: false }, undefined, { quotaRemainingPct: 90 });
  assert.equal(rNoMistral.complexity.level, 'trivial');
  assert.equal(rNoMistral.tier, 'light');
  assert.ok(['gpt-6-luna', 'claude-haiku-5-5'].includes(rNoMistral.model));
});

test('Auto 2-axis routing: light edits & micro-code -> light tier (never Opus/Astra)', () => {
  for (const prompt of ['Corrige une typo dans README.md', 'Ajoute un console.log dans app.js', 'Renomme la variable foo en bar']) {
    const r = pickModel(prompt, ALL_POOL, { ...AUTO_STATE, mistralFirstForSimple: false }, undefined, { quotaRemainingPct: 90 });
    assert.ok(['trivial', 'light'].includes(r.complexity.level), `expected trivial/light for "${prompt}", got ${r.complexity.level}`);
    assert.equal(r.tier, 'light', `expected light tier for "${prompt}", got ${r.tier} (${r.model})`);
    assert.ok(!/opus|astra|fable/i.test(r.model));
  }
});

test('Auto 2-axis routing: medium backend SQL -> gpt-6.2-sol, medium UI -> claude-sonnet-5-5', () => {
  const rSql = pickModel('Corrige le bug SQL dans /api/users', ALL_POOL, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(rSql.complexity.level, 'medium');
  assert.equal(rSql.model, 'gpt-6.2-sol');
  assert.match(rSql.reason, /Auto \(Moyen/);

  const rUi = pickModel('Crée une interface React Tailwind responsive avec animations', ALL_POOL, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(rUi.complexity.level, 'medium');
  assert.equal(rUi.model, 'claude-sonnet-5-5');
});

test('Auto 2-axis routing: heavy 3D/detailed -> claude-opus-5-5, heavy algo/math -> gpt-6.3-astra', () => {
  const rCat = pickModel('Fais un chat en 3D extrêmement détaillé en HTML', ALL_POOL, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(rCat.complexity.level, 'heavy');
  assert.equal(rCat.model, 'claude-opus-5-5');
  assert.match(rCat.reason, /Auto \(Critique/);

  const rAlgo = pickModel("Conçois l'architecture complète et prouve la convergence de cet algorithme distribué", ALL_POOL, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(rAlgo.complexity.level, 'heavy');
  assert.equal(rAlgo.model, 'gpt-6.3-astra');
});

test('Auto 2-axis routing: budget scaling under 35% and exempt-only under cutoff', () => {
  const cLow = scoreTaskComplexity('Fais un chat en 3D extrêmement détaillé en HTML', { quotaRemainingPct: 20, quotaSaver: true });
  assert.equal(cLow.level, 'medium');
  assert.equal(resolveEffectiveReasoningEffort('auto', { promptText: 'Corrige le bug SQL dans /api/users', quotaRemainingPct: 20 }), 'standard');

  const rCutoff = pickModel('Refonte complète multi-fichiers', ALL_POOL, AUTO_STATE, undefined, { quotaRemainingPct: 10, cutoffPercent: 15 });
  assert.equal(rCutoff.quotaBypass, true);
  assert.equal(rCutoff.model, 'ministral-14b-latest');
});

test('Future-proof models (gpt-7.0-astra, claude-opus-6-0, gemini-4.0-pro) auto-promote in Auto heavy mode', () => {
  const futurePool = [...ALL_POOL, 'gpt-7.0-astra', 'claude-opus-6-0', 'gemini-4.0-pro'];
  const rCat = pickModel('Fais un chat en 3D extrêmement détaillé en HTML', futurePool, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(rCat.model, 'claude-opus-6-0');
  const rAlgo = pickModel("Prouve la convergence de cet algorithme distribué complexe", futurePool, AUTO_STATE, undefined, { quotaRemainingPct: 90 });
  assert.equal(rAlgo.model, 'gpt-7.0-astra');
  assert.ok(buildCategoryFallbackChain('vision_computer', futurePool, AUTO_STATE, { effort: 'max' }).quotaChain.includes('gemini-4.0-pro'));
});

test('isInvalidThinkingSignatureError detects Claude thinking signature errors and streamGeneration retries on fresh chat', async () => {
  assert.equal(isInvalidThinkingSignatureError("Claude request failed: messages.1.content.0: Invalid 'signature' in 'thinking' block"), true);
  assert.equal(isInvalidThinkingSignatureError(new Error('400 BAD_REQUEST Invalid signature in redacted_thinking block')), true);
  assert.equal(isInvalidThinkingSignatureError('401 Authentication is required'), false);

  const origFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
    if (String(url).includes('/chats/stale-chat-123')) {
      return new Response(JSON.stringify({
        error: { message: "Claude request failed: messages.1.content.0: Invalid 'signature' in 'thinking' block" },
      }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).endsWith('/chats/stream')) {
      return new Response(JSON.stringify({
        chatId: 'fresh-chat-999',
        message: { content: 'Recovered on fresh chat!' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const res = await streamGeneration({
      state: { ...AUTO_STATE, apiKey: 'fs-ephemeral-test-key' },
      model: 'claude-opus-5-5',
      agentMap: new Map([['claude-opus-5-5', 'agent-opus']]),
      prompt: 'Bonjour',
      chatId: 'stale-chat-123',
      syncReasoning: false,
    });
    assert.equal(res.chatId, 'fresh-chat-999');
    assert.equal(res.text, 'Recovered on fresh chat!');
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/chats\/stale-chat-123$/);
    assert.match(calls[1].url, /\/chats\/stream$/);
    assert.ok(typeof calls[1].body.initialContent === 'string');

    // Also verify SSE error event (no HTTP status) triggers the same fresh-chat recovery.
    calls.length = 0;
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      if (String(url).includes('/chats/stale-sse-456')) {
        const sse = 'event: error\ndata: {"type":"error","message":"Claude request failed: Invalid \'signature\' in \'thinking\' block"}\n\n';
        return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({ chatId: 'fresh-sse-789', message: { content: 'Recovered SSE!' } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    };
    const resSse = await streamGeneration({
      state: { ...AUTO_STATE, apiKey: 'fs-ephemeral-test-key' },
      model: 'claude-opus-5-5',
      agentMap: new Map([['claude-opus-5-5', 'agent-opus']]),
      prompt: 'Test SSE',
      chatId: 'stale-sse-456',
      syncReasoning: false,
    });
    assert.equal(resSse.chatId, 'fresh-sse-789');
    assert.equal(resSse.text, 'Recovered SSE!');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Bug fixes 1-8: executionMode propagation, web_research with "vidéo", filesCount, retry tags, checkpoints target/ ignore, and panel defaults', async () => {
  // Bug 1 + 2: explicit executionMode="plan" & webSearch="on" with "vidéo" must stay web_research, NOT code_backend
  const webPrompt = "Fais une recherche web sur les signes de l'IA (comment reconnaître un texte, une image, une vidéo ou un audio généré par IA) et résume les principaux indices avec les sources.";
  const rWeb = pickModel(webPrompt, ALL_POOL, AUTO_STATE, undefined, {
    quotaRemainingPct: 90,
    executionMode: 'plan',
    webSearchMode: 'on',
    workspaceRoot: TMP_STATE_DIR,
    useClientTools: false,
  });
  assert.equal(rWeb.category, 'web_research');
  assert.equal(rWeb.executionMode, 'plan');
  assert.equal(rWeb.enableWebSearch, true);
  assert.equal(rWeb.model, 'ministral-14b-latest');

  // Bug 2: explicit webSearch="on" on a bare topic ("les signes de l'IA") routes to web_research
  const rTopic = pickModel("les signes de l'IA", ALL_POOL, AUTO_STATE, undefined, {
    quotaRemainingPct: 90,
    executionMode: 'plan',
    webSearchMode: 'on',
  });
  assert.equal(rTopic.category, 'web_research');
  assert.equal(rTopic.enableWebSearch, true);

  // Bug 1: filesCount >= 4 on React components routes cleanly to medium/heavy UI specialist
  const rMultiFile = pickModel('Mets à jour ces composants React', ALL_POOL, AUTO_STATE, undefined, {
    quotaRemainingPct: 90,
    filesCount: 5,
  });
  assert.equal(rMultiFile.complexity.level, 'medium');
  assert.equal(rMultiFile.model, 'claude-sonnet-5-5');

  // Bug 8: compact retry reason tags
  assert.equal(summarizeRetryReason('HTTP 502 Bad Gateway'), 'HTTP 502');
  assert.equal(summarizeRetryReason('Session réinitialisée (signature thinking expirée)'), 'thinking reset');
  assert.equal(summarizeRetryReason('rate_limit_error 429'), '429');
  assert.equal(summarizeRetryReason('Outils client indisponibles -> repli texte/patch'), 'sans outils');
  assert.equal(summarizeRetryReason('Request timeout exceeded'), 'timeout');

  // Bug 7: project_checkpoints ignores Rust target/ and Python __pycache__/
  const projDir = mkdtempSync(join(tmpdir(), 'fs-atg-chk-'));
  const chkStore = mkdtempSync(join(tmpdir(), 'fs-atg-chk-store-'));
  try {
    mkdirSync(join(projDir, 'src'), { recursive: true });
    mkdirSync(join(projDir, 'target', 'debug'), { recursive: true });
    mkdirSync(join(projDir, '__pycache__'), { recursive: true });
    writeFileSync(join(projDir, 'src', 'main.rs'), 'fn main() {}\n');
    // Put a >33MB dummy blob in target/ that would fail if target/ weren't ignored
    writeFileSync(join(projDir, 'target', 'debug', 'huge.bin'), Buffer.alloc(1024 * 64));
    writeFileSync(join(projDir, '__pycache__', 'mod.pyc'), Buffer.alloc(1024));
    const chk = await createProjectCheckpoint(projDir, { jobId: 't1', title: 'test' }, { store: chkStore });
    assert.equal(chk.fileCount, 1);
  } finally {
    rmSync(projDir, { recursive: true, force: true });
    rmSync(chkStore, { recursive: true, force: true });
  }

  // Bug 5 & 3 & 4 & 6: no stale S.reasoningEffort || 'deep' in panel, and web instructions / directChats cleanup wired
  const html = readFileSync(new URL('../sidecars/fs_atg_panel/index.html', import.meta.url), 'utf-8');
  assert.doesNotMatch(html, /S\.reasoningEffort\s*\|\|\s*'deep'/);
  const mcpSrc = readFileSync(new URL('../mcp_server.mjs', import.meta.url), 'utf-8');
  assert.match(mcpSrc, /WEB_RESEARCH_INSTRUCTIONS/);
  assert.match(mcpSrc, /function forgetDirectChat/);
  assert.match(mcpSrc, /isOutOfProjectTask/);
  const mainSrc = readFileSync(new URL('../sidecars/fs_atg_panel/main.mjs', import.meta.url), 'utf-8');
  assert.match(mainSrc, /PANEL_WEB_RESEARCH_INSTRUCTIONS/);
  assert.match(mainSrc, /function forgetPanelChat/);
});
