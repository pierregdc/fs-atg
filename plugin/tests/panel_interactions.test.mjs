import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { extractInlineScripts, PANEL_HTML } from './check-html-script.mjs';

const source = extractInlineScripts(readFileSync(PANEL_HTML, 'utf8'))[0].code;

// Exercise the real inline handlers without starting the sidecar or contacting FS.
function handlers(names, context = {}) {
  const definitions = names.map(name => {
    const start = source.search(new RegExp('^    (?:async )?function ' + name + '\\(', 'm'));
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }', start) + 6);
  });
  return runInNewContext(definitions.join('\n') + '\n({' + names.join(',') + '})', context);
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test('les clics rapides ne sauvegardent que la première et la dernière position', async () => {
  const first = deferred();
  const writes = [];
  let polls = 0;
  const { saveSlider } = handlers(['saveSlider'], {
    sliderWrites: new Map(), poll: () => polls++, S: {},
    pushSettingPatch: patch => { writes.push(patch.cutoffPercent); return first.promise; },
  });
  const change = value => saveSlider('cutoff', {
    previous: { cutoff: 15 }, patch: { cutoffPercent: value }, values: { cutoff: value },
  });
  const saving = change(10);
  change(25);
  change(35);
  change(45);
  assert.deepEqual(writes, [10]);
  first.resolve();
  await saving;
  assert.deepEqual(writes, [10, 45]);
  assert.equal(polls, 1);
});

test('un refus final restaure la dernière position confirmée et signale une seule erreur', async () => {
  const state = { cutoff: 80 };
  const messages = [];
  const { saveSlider } = handlers(['saveSlider'], {
    sliderWrites: new Map(), poll() {}, S: state, flash: msg => messages.push(msg),
    pushSettingPatch: async ({ cutoffPercent }) => { if (cutoffPercent === 80) throw Error('refus'); },
  });
  const change = value => saveSlider('cutoff', {
    previous: { cutoff: 15 }, values: { cutoff: value }, patch: { cutoffPercent: value }, restore() {},
  });
  const saving = change(35);
  change(80);
  await saving;
  assert.equal(state.cutoff, 35);
  assert.deepEqual(messages, ['refus']);
});

test('les réglages restent ordonnés et une erreur métier ne bloque pas la suite', async () => {
  const writes = [];
  const first = deferred();
  const overrides = {};
  const { pushSettingPatch } = handlers(['assertOk', 'pushSettingPatch'], {
    settingsSaveSeq: 0, settingsSaveInFlight: 0, pendingOwners: new Map(),
    settingsTail: Promise.resolve(), pendingUiOverrides: overrides, pollTimer: null,
    clearTimeout, schedulePoll() {}, api: async (_, patch) => {
      writes.push(patch.cutoffPercent);
      return writes.length === 1 ? first.promise : { ok: true };
    },
  });
  const failed = assert.rejects(pushSettingPatch({ cutoffPercent: 5 }), /refus/);
  const second = pushSettingPatch({ cutoffPercent: 10 });
  await Promise.resolve();
  assert.deepEqual(writes, [5]);
  assert.deepEqual(overrides, { cutoff: 10 });
  first.resolve({ ok: false, error: 'refus' });
  await failed;
  await second;
  assert.deepEqual(writes, [5, 10]);
  assert.deepEqual(overrides, {});
});

test('une actualisation tardive ne remplace jamais un état plus récent', async () => {
  const first = deferred();
  let count = 0;
  const notice = {};
  const context = {
    $: id => { assert.equal(id, 'serviceNotice'); return notice; },
    lastPollStarted: 0, lastPollApplied: 0, settingsSaveSeq: 0, settingsSaveInFlight: 0,
    S: {}, sliderWrites: new Map(), loadLocalPolicies: () => ({}), saveLocalPolicies() {},
    localPolicySyncedToServer: true, schedulePoll() {}, render() {}, stateLoad: 'loading',
    api: () => ++count === 1 ? first.promise : Promise.resolve({ cutoff: 40, panelRevision:3,release:{patch:'guide-4'} }),
    renderOfflineState: () => assert.fail('hors ligne inattendu'),
  };
  const { poll } = handlers(['assertOk', 'poll'], context);
  const late = poll();
  await poll();
  first.resolve({ cutoff: 10 });
  await late;
  assert.equal(context.S.cutoff, 40);
  assert.equal(notice.hidden, true);
  assert.equal(context.stateLoad, 'ready');
});

test('annuler le déplacement de la réserve ne déclenche aucune écriture', () => {
  const events = [];
  const ctx = {
    gaugePointer: 9, gaugeFrame: 12, draggingCutoff: 57, S: { cutoff: 15 },
    gaugeWrap: { classList: { remove() {} }, hasPointerCapture: () => false },
    cancelAnimationFrame() {}, saveCutoff: () => assert.fail('écriture imprévue'),
    applyCutoffVisual: v => events.push(v),
  };
  const { finishGaugeDrag } = handlers(['finishGaugeDrag'], ctx);
  finishGaugeDrag({ type: 'pointercancel', pointerId: 7 });
  assert.equal(ctx.draggingCutoff, 57);
  finishGaugeDrag({ type: 'pointercancel', pointerId: 9 });
  finishGaugeDrag({ type: 'lostpointercapture', pointerId: 9 });
  assert.deepEqual(events, [15]);
  assert.equal(ctx.draggingCutoff, null);
});

test('une saisie effectuée pendant la sauvegarde reste un brouillon', () => {
  const input = { value: 'première version' };
  const editedFields = new Set(['note']);
  const { captureEdits, syncField } = handlers(['captureEdits', 'syncField'], {
    $: () => input, editedFields,
  });
  const accepted = captureEdits(['note']);
  input.value = 'nouvelle version';
  accepted();
  syncField('note', 'première version');
  assert.equal(input.value, 'nouvelle version');
  captureEdits(['note'])();
  syncField('note', 'version synchronisée');
  assert.equal(input.value, 'version synchronisée');
});

test('la barre ne compte que les étapes explicites et terminées', () => {
  const { jobProgress } = handlers(['jobProgress']);
  assert.equal(jobProgress({ activityLog: [{ label: 'Lecture' }] }), null);
  const result = jobProgress({ checklist: [null, { text: 'Lire', status: 'done' },
    { text: 'Modifier', status: 'in_progress' }, { text: 'Tester', status: 'pending' }] });
  assert.equal(result.fraction, 1 / 3);
  assert.equal(result.done, 1);
  assert.equal(result.total, 3);
});

test('le mode sans animation et la préférence système bloquent les effets JavaScript', () => {
  const systemMotion = { matches: true };
  const dataset = { motion: 'lively' };
  const { animateFeedback } = handlers(['motionDisabled', 'animateFeedback'], {
    systemMotion, document: { body: { dataset } }, feedbackAnimations: new WeakMap(),
  });
  let starts = 0, cancels = 0;
  const target = { animate() { starts++; return { cancel() { cancels++; } }; } };
  animateFeedback(target, [], 200);
  systemMotion.matches = false;
  dataset.motion = 'still';
  animateFeedback(target, [], 200);
  assert.equal(starts, 0);
  dataset.motion = 'smooth';
  animateFeedback(target, [], 200);
  animateFeedback(target, [], 200);
  assert.equal(starts, 2);
  assert.equal(cancels, 1);
});

test('le rapport copié contient la réponse complète et les actions, sans sortie de terminal', () => {
  const { formatJobReport } = handlers(['formatJobReport']);
  const response = 'Texte long '.repeat(400);
  const report = formatJobReport({ response, filesWritten: [{ path: 'a.js' }], commandsRun: [{ command: 'node --test', exitCode: 0, output: 'secret' }] });
  assert.ok(report.includes(response));
  assert.match(report, /a\.js/);
  assert.match(report, /node --test · code 0/);
  assert.doesNotMatch(report, /secret/);
});

test('multi-clics et modales: tous les showModal sont gardés, fsTabSettle nettoie panel-enter et flashCopyBtn préserve le libellé d’origine', () => {
  const dir = new URL('../sidecars/fs_atg_panel/', import.meta.url);
  for (const name of ['index.html', 'agents-panel.js', 'interactions.js', 'setup.js']) {
    const text = readFileSync(new URL(name, dir), 'utf8');
    const calls = [...text.matchAll(/showModal\(\)/g)];
    assert.ok(calls.length > 0, `${name} devrait contenir showModal()`);
    for (const m of calls) {
      const ctx = text.slice(Math.max(0, m.index - 400), m.index + 12);
      assert.match(ctx, /\.open/, `showModal() sans garde .open dans ${name}: ${ctx}`);
    }
  }
  const htmlText = readFileSync(new URL('index.html', dir), 'utf8');
  assert.match(htmlText, /fsTabSettle/, 'animationend doit aussi nettoyer panel-enter après fsTabSettle');
  const agentsText = readFileSync(new URL('agents-panel.js', dir), 'utf8');
  assert.match(agentsText, /function flashCopyBtn\(/);
  assert.match(agentsText, /dataset\.origLabel/);
  assert.match(agentsText, /function withBtnLock\(/);
  const interactionsText = readFileSync(new URL('interactions.js', dir), 'utf8');
  assert.match(interactionsText, /data-fsp-eco/);
  assert.match(interactionsText, /window\.fsTransition=/);
});
