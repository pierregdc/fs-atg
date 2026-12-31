import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const stateDir = mkdtempSync(join(tmpdir(), 'fs-atg-undo-state-'));
process.env.FS_ATG_STATE_DIR = stateDir;
test.after(() => rmSync(stateDir, { recursive: true, force: true }));

const {
  UNDO_DIR,
  createWorkspaceToolRunner,
  getUndoDiff,
  listUndoEntries,
  undoLastChange,
} = await import('../plugin/tools_engine.mjs');
const { workspaceHash } = await import('../plugin/memory_store.mjs');

function makeTempWorkspace(prefix = 'fs-atg-undo-ws-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

function undoPaths(workspaceRoot) {
  const hash = workspaceHash(workspaceRoot);
  return {
    indexPath: join(UNDO_DIR, `${hash}.json`),
    snapDir: join(UNDO_DIR, hash),
    snapPath: (id) => join(UNDO_DIR, hash, `${id}.snap`),
  };
}

let callSeq = 0;
async function execTool(runner, name, args) {
  callSeq += 1;
  const res = await runner.execute({ callId: `c-${callSeq}`, name, arguments: args });
  assert.ok(!res.isError, `${name} failed: ${res.output}`);
  return res.output;
}

test('edit_file and write_file store per-entry snapshots, support diff and undo, and clean up consumed snapshots', async () => {
  const ws = makeTempWorkspace();
  try {
    const fileA = join(ws, 'a.txt');
    writeFileSync(fileA, 'line1\nline2\n', 'utf-8');

    const runner = createWorkspaceToolRunner({ workspaceRoot: ws, jobId: 'job-1' });
    await execTool(runner, 'read_file', { path: 'a.txt' });
    await execTool(runner, 'edit_file', { path: 'a.txt', old_string: 'line2', new_string: 'line2-edited' });
    await execTool(runner, 'write_file', { path: 'created.txt', content: 'brand new\n' });
    await execTool(runner, 'write_file', { path: 'a.txt', content: 'overwritten\n' });

    const entries = listUndoEntries(ws, 10);
    assert.equal(entries.length, 3);
    assert.equal(entries[0].rel, 'a.txt');
    assert.equal(entries[0].existedBefore, true);
    assert.equal(entries[1].rel, 'created.txt');
    assert.equal(entries[1].existedBefore, false);
    assert.equal(entries[2].rel, 'a.txt');
    assert.equal(entries[2].existedBefore, true);

    const { indexPath, snapPath } = undoPaths(ws);
    const rawIndex = readFileSync(indexPath, 'utf-8');
    const parsedIndex = JSON.parse(rawIndex);
    for (const item of parsedIndex) {
      assert.equal('previousContent' in item, false, 'metadata index must not store inline previousContent');
    }
    assert.equal(existsSync(snapPath(entries[0].id)), true);
    assert.equal(existsSync(snapPath(entries[1].id)), false, 'newly created file must not write a .snap file');
    assert.equal(existsSync(snapPath(entries[2].id)), true);

    // Diff for overwrite entry
    const diffOverwrite = getUndoDiff(ws, entries[0].id);
    assert.equal(diffOverwrite.ok, true);
    assert.equal(diffOverwrite.rel, 'a.txt');
    assert.equal(diffOverwrite.existedBefore, true);
    assert.ok(diffOverwrite.lines.some((l) => l.includes('- line2-edited')));
    assert.ok(diffOverwrite.lines.some((l) => l.includes('+ overwritten')));

    // Diff for newly created file entry
    const diffCreated = getUndoDiff(ws, entries[1].id);
    assert.equal(diffCreated.ok, true);
    assert.equal(diffCreated.rel, 'created.txt');
    assert.equal(diffCreated.existedBefore, false);
    assert.ok(diffCreated.lines.some((l) => l.includes('+ brand new')));

    // Undo overwrite -> restores edited content and deletes consumed .snap
    const undo1 = undoLastChange(ws);
    assert.equal(undo1.ok, true);
    assert.equal(undo1.undone.action, 'restored');
    assert.equal(undo1.remaining, 2);
    assert.equal(readFileSync(fileA, 'utf-8'), 'line1\nline2-edited\n');
    assert.equal(existsSync(snapPath(entries[0].id)), false);

    // Undo creation -> unlinks created.txt
    const undo2 = undoLastChange(ws);
    assert.equal(undo2.ok, true);
    assert.equal(undo2.undone.action, 'deleted');
    assert.equal(undo2.remaining, 1);
    assert.equal(existsSync(join(ws, 'created.txt')), false);

    // Undo initial edit -> restores original content and deletes consumed .snap
    const undo3 = undoLastChange(ws);
    assert.equal(undo3.ok, true);
    assert.equal(undo3.undone.action, 'restored');
    assert.equal(undo3.remaining, 0);
    assert.equal(readFileSync(fileA, 'utf-8'), 'line1\nline2\n');
    assert.equal(existsSync(snapPath(entries[2].id)), false);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('eviction at 31 entries removes the oldest entry and deletes its .snap file', async () => {
  const ws = makeTempWorkspace();
  try {
    const file = join(ws, 'counter.txt');
    writeFileSync(file, 'v0\n', 'utf-8');

    const runner = createWorkspaceToolRunner({ workspaceRoot: ws, jobId: 'job-evict' });
    await execTool(runner, 'read_file', { path: 'counter.txt' });

    const createdIds = [];
    for (let i = 1; i <= 31; i += 1) {
      const out = await execTool(runner, 'edit_file', {
        path: 'counter.txt',
        old_string: `v${i - 1}`,
        new_string: `v${i}`,
      });
      const match = out.match(/\[undo:([^\]]+)\]/);
      assert.ok(match, `expected undo id in output: ${out}`);
      createdIds.push(match[1]);
    }

    const entries = listUndoEntries(ws, 50);
    assert.equal(entries.length, 30);
    assert.equal(entries.some((e) => e.id === createdIds[0]), false, 'oldest entry should be evicted');
    assert.equal(entries[0].id, createdIds[30]);

    const { snapDir, snapPath } = undoPaths(ws);
    assert.equal(existsSync(snapPath(createdIds[0])), false, 'evicted snapshot file should be deleted');
    const remainingSnaps = readdirSync(snapDir).filter((f) => f.endsWith('.snap'));
    assert.equal(remainingSnaps.length, 30);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('legacy inline previousContent entries are readable and migrated to .snap files on next save', async () => {
  const ws = makeTempWorkspace();
  try {
    const file = join(ws, 'legacy.txt');
    writeFileSync(file, 'current-v2\n', 'utf-8');

    const { indexPath, snapPath } = undoPaths(ws);
    mkdirSync(UNDO_DIR, { recursive: true });
    const legacyEntries = [
      {
        id: 'leg00001',
        at: '2026-01-01T00:00:00.000Z',
        jobId: 'legacy-job',
        rel: 'legacy.txt',
        existedBefore: true,
        previousContent: 'legacy-v1\n',
        newSummary: 'edit +1 -1',
      },
      {
        id: 'leg00002',
        at: '2026-01-01T00:00:01.000Z',
        jobId: 'legacy-job',
        rel: 'legacy-created.txt',
        existedBefore: false,
        previousContent: null,
        newSummary: 'create +1 -0',
      },
    ];
    writeFileSync(indexPath, JSON.stringify(legacyEntries, null, 2), 'utf-8');

    // Reads work before migration
    const listed = listUndoEntries(ws, 10);
    assert.equal(listed.length, 2);
    assert.equal(listed[0].id, 'leg00001');

    const diffBefore = getUndoDiff(ws, 'leg00001');
    assert.equal(diffBefore.ok, true);
    assert.ok(diffBefore.lines.some((l) => l.includes('- legacy-v1')));
    assert.ok(diffBefore.lines.some((l) => l.includes('+ current-v2')));

    // Next edit triggers saveUndoStack and migrates legacy inline entries
    const runner = createWorkspaceToolRunner({ workspaceRoot: ws, jobId: 'job-migrate' });
    await execTool(runner, 'read_file', { path: 'legacy.txt' });
    await execTool(runner, 'edit_file', { path: 'legacy.txt', old_string: 'current-v2', new_string: 'current-v3' });

    const migratedIndex = JSON.parse(readFileSync(indexPath, 'utf-8'));
    assert.equal(migratedIndex.length, 3);
    for (const item of migratedIndex) {
      assert.equal('previousContent' in item, false, 'migrated index must strip previousContent');
    }
    assert.equal(existsSync(snapPath('leg00001')), true);
    assert.equal(readFileSync(snapPath('leg00001'), 'utf-8'), 'legacy-v1\n');
    assert.equal(existsSync(snapPath('leg00002')), false);

    // Undo the new edit, then undo the migrated legacy entry
    const undoNew = undoLastChange(ws);
    assert.equal(undoNew.ok, true);
    assert.equal(readFileSync(file, 'utf-8'), 'current-v2\n');

    const undoLegacy = undoLastChange(ws, 'leg00001');
    assert.equal(undoLegacy.ok, true);
    assert.equal(undoLegacy.undone.action, 'restored');
    assert.equal(readFileSync(file, 'utf-8'), 'legacy-v1\n');
    assert.equal(existsSync(snapPath('leg00001')), false);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('missing .snap file returns ok: false for getUndoDiff and undoLastChange without overwriting workspace file', async () => {
  const ws = makeTempWorkspace();
  try {
    const file = join(ws, 'safe.txt');
    writeFileSync(file, 'before\n', 'utf-8');

    const runner = createWorkspaceToolRunner({ workspaceRoot: ws, jobId: 'job-missing' });
    await execTool(runner, 'read_file', { path: 'safe.txt' });
    await execTool(runner, 'edit_file', { path: 'safe.txt', old_string: 'before', new_string: 'after-safe' });

    const [entry] = listUndoEntries(ws, 5);
    const { snapPath } = undoPaths(ws);
    unlinkSync(snapPath(entry.id));

    const diffRes = getUndoDiff(ws, entry.id);
    assert.equal(diffRes.ok, false);
    assert.match(diffRes.message, /introuvable/i);

    const undoRes = undoLastChange(ws, entry.id);
    assert.equal(undoRes.ok, false);
    assert.match(undoRes.message, /introuvable/i);
    assert.equal(undoRes.remaining, 1);
    assert.equal(readFileSync(file, 'utf-8'), 'after-safe\n', 'workspace file must not be overwritten with empty content');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('regression: metadata index stays under 16 KiB with 30 snapshots of 500 KiB', async () => {
  const ws = makeTempWorkspace();
  try {
    const file = join(ws, 'large.txt');
    const pad = 'x'.repeat(500 * 1024);
    writeFileSync(file, `marker-0\n${pad}\n`, 'utf-8');

    const runner = createWorkspaceToolRunner({ workspaceRoot: ws, jobId: 'job-bench-size' });
    await execTool(runner, 'read_file', { path: 'large.txt' });

    for (let i = 1; i <= 30; i += 1) {
      await execTool(runner, 'edit_file', {
        path: 'large.txt',
        old_string: `marker-${i - 1}`,
        new_string: `marker-${i}`,
      });
    }

    const { indexPath, snapDir } = undoPaths(ws);
    const indexSize = statSync(indexPath).size;
    assert.ok(indexSize < 16 * 1024, `expected index < 16 KiB, got ${indexSize} bytes`);

    const snaps = readdirSync(snapDir).filter((f) => f.endsWith('.snap'));
    assert.equal(snaps.length, 30);

    const listed = listUndoEntries(ws, 30);
    assert.equal(listed.length, 30);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});
