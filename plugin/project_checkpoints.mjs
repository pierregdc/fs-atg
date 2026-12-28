import { createHash, randomUUID } from 'node:crypto';
import { mkdir, lstat, open, readFile, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { STATE_PATH } from './fs_core.mjs';
import { SENSITIVE_FILE_RE } from './tools_engine.mjs';

const dataRoot = join(dirname(STATE_PATH), '.fsatg_checkpoints');
const excluded = new Set([
  '.git', '.hg', '.svn', '.aws', '.ssh', '.codex', '.gnupg', '.agents', '.idea', '.cache',
  '.frst', '.frst-tmp', 'project-checkpoints', 'deferred-work',
  'node_modules', 'dist', 'build', 'out', 'target', 'coverage', 'vendor',
  '.next', '.nuxt', '.output', '.svelte-kit', '.turbo', '.vite', '.parcel-cache',
  '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
  '.gradle', '.dart_tool', 'pods', 'deriveddata', 'obj',
]);
const maxBytes = 32 * 1024 * 1024;
const maxFiles = 3_000;
const maxCheckpoints = 8;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const isMissing = (error) => error?.code === 'ENOENT';

function validateProject(root) {
  if (typeof root !== 'string' || !root.trim() || resolve(root) === dirname(resolve(root))) {
    throw new Error('Choisis un dossier de projet dédié.');
  }
}
function checkpointDirectory(root, store) {
  const identity = process.platform === 'win32' ? root.toLowerCase() : root;
  return join(store, digest(identity).slice(0, 24));
}
function skipped(name) {
  return excluded.has(name.toLowerCase()) || SENSITIVE_FILE_RE.test(name) || name.startsWith('.fsatg_')
    || /(?:^|[._-])(?:secrets?|credentials?)(?:[._-]|$)/i.test(name);
}

export async function acquireProjectMutation(workspace, { signal, wait = false, store = dataRoot } = {}) {
  validateProject(workspace);
  const root = await realpath(workspace);
  const directory = checkpointDirectory(root, store);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'mutation.lock');
  const owner = JSON.stringify({ pid: process.pid, token: randomUUID() });
  for (;;) {
    signal?.throwIfAborted();
    try {
      const file = await open(path, 'wx', 0o600);
      try { await file.writeFile(owner); } finally { await file.close(); }
      return async () => {
        if (await readFile(path, 'utf8').catch(() => '') === owner) await unlink(path).catch(() => {});
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const stat = await lstat(path).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > 60_000) {
        const previous = await readFile(path, 'utf8').catch(() => '');
        let dead = false;
        try {
          const { pid } = JSON.parse(previous);
          if (Number.isInteger(pid) && pid > 0) {
            try { process.kill(pid, 0); } catch (failure) { dead = failure.code === 'ESRCH'; }
          }
        } catch { dead = !previous; }
        if (dead && await readFile(path, 'utf8').catch(() => null) === previous) {
          await unlink(path).catch(() => {});
          continue;
        }
      }
      if (!wait) throw new Error('Une tâche est en train de modifier ce projet.');
      await delay(500, undefined, { signal });
    }
  }
}

async function scan(root) {
  const files = new Map();
  let total = 0;
  let visited = 0;
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (++visited > maxFiles * 3) throw new Error('Trop d’entrées pour créer un point de restauration.');
      if (skipped(entry.name) || entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      const stat = await lstat(path);
      if (stat.isSymbolicLink()) continue;
      const actual = await realpath(path);
      if (actual !== path || !actual.startsWith(root + sep)) continue;
      if (stat.isDirectory()) { await walk(path); continue; }
      if (!stat.isFile()) continue;
      if (files.size >= maxFiles || total + stat.size > maxBytes) {
        throw new Error('Le projet dépasse la limite de restauration (3 000 fichiers ou 32 Mo).');
      }
      const bytes = await readFile(path);
      total += bytes.length;
      if (total > maxBytes) throw new Error('Le projet dépasse 32 Mo.');
      files.set(relative(root, path).split(sep).join('/'), {
        bytes, hash: digest(bytes), mode: stat.mode & 0o777,
      });
    }
  }
  await walk(root);
  return new Map([...files].sort(([a], [b]) => a.localeCompare(b)));
}

async function loadManifest(directory, id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Point de restauration invalide.');
  return JSON.parse(await readFile(join(directory, id, 'manifest.json'), 'utf8'));
}

export async function listProjectCheckpoints(workspace, { store = dataRoot } = {}) {
  validateProject(workspace);
  const root = await realpath(workspace);
  const directory = checkpointDirectory(root, store);
  const entries = await readdir(directory).catch((error) => { if (!isMissing(error)) throw error; return []; });
  const manifests = await Promise.all(entries.filter((id) => /^[a-f0-9-]{36}$/i.test(id))
    .map((id) => loadManifest(directory, id).catch((error) => { if (!isMissing(error)) throw error; return null; })));
  return manifests.filter((item) => item?.root === root)
    .sort((a, b) => b.at - a.at)
    .map(({ id, at, jobId, title, files }) => ({ id, at, jobId, title, fileCount: files.length }));
}

export async function createProjectCheckpoint(workspace, { jobId, title } = {}, { store = dataRoot, preserveId = null } = {}) {
  validateProject(workspace);
  const root = await realpath(workspace);
  validateProject(root);
  const files = await scan(root);
  const directory = checkpointDirectory(root, store);
  const id = randomUUID();
  const temp = join(directory, '.pending-' + id);
  const objects = join(temp, 'files');
  await mkdir(objects, { recursive: true, mode: 0o700 });
  const manifest = { id, root, at: Date.now(), jobId, title, files: [] };
  try {
    let index = 0;
    for (const [path, { bytes, hash, mode }] of files) {
      const object = String(index++);
      await writeFile(join(objects, object), bytes, { mode: 0o600 });
      manifest.files.push({ path, hash, mode, object });
    }
    await writeFile(join(temp, 'manifest.json'), JSON.stringify(manifest), { mode: 0o600 });
    await rename(temp, join(directory, id));
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
  const recent = await listProjectCheckpoints(root, { store });
  for (const old of recent.slice(maxCheckpoints)) {
    if (old.id !== preserveId) await rm(join(directory, old.id), { recursive: true, force: true });
  }
  return { id, fileCount: files.size };
}

function compare(manifest, current) {
  const saved = new Map(manifest.files.map((file) => [file.path, file]));
  const changes = [];
  for (const [path, file] of saved) {
    const found = current.get(path);
    if (!found || found.hash !== file.hash || found.mode !== file.mode) {
      changes.push({ path, action: found ? 'restore' : 'create', before: found?.hash ?? null, after: file.hash, mode: found?.mode ?? null, targetMode: file.mode });
    }
  }
  for (const [path, file] of current) {
    if (!saved.has(path)) changes.push({ path, action: 'remove', before: file.hash, after: null, mode: file.mode });
  }
  return { changes, token: digest(JSON.stringify([manifest.id, changes])) };
}

export async function previewProjectRestore(workspace, id, { store = dataRoot } = {}) {
  validateProject(workspace);
  const root = await realpath(workspace);
  const manifest = await loadManifest(checkpointDirectory(root, store), id);
  if (manifest.root !== root) throw new Error('Ce point appartient à un autre projet.');
  const { changes, token } = compare(manifest, await scan(root));
  return { id, at: manifest.at, token, changes: changes.map(({ path, action }) => ({ path, action })) };
}

async function checkedTarget(root, rel, createParents) {
  const parts = rel.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\:\x00-\x1f]/.test(part) || skipped(part))) {
    throw new Error('Chemin non restaurable dans ce point.');
  }
  let parent = root;
  for (const part of parts.slice(0, -1)) {
    parent = join(parent, part);
    if (createParents) await mkdir(parent).catch((error) => { if (error.code !== 'EEXIST') throw error; });
    const stat = await lstat(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink() || await realpath(parent) !== parent) {
      throw new Error('Dossier remplacé ou lien rencontré.');
    }
  }
  const path = join(parent, parts.at(-1));
  const stat = await lstat(path).catch((error) => { if (!isMissing(error)) throw error; return null; });
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error('Un fichier a été remplacé par un lien ou un dossier.');
  return { path, stat };
}

async function replaceFile(path, bytes, mode) {
  const temporary = join(dirname(path), '.fsatg_restore-' + randomUUID());
  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export async function restoreProjectCheckpoint(workspace, id, token, { store = dataRoot } = {}) {
  const release = await acquireProjectMutation(workspace, { store });
  try { return await applyProjectRestore(workspace, id, token, store); }
  finally { await release(); }
}

async function applyProjectRestore(workspace, id, token, store) {
  validateProject(workspace);
  const root = await realpath(workspace);
  const directory = checkpointDirectory(root, store);
  const manifest = await loadManifest(directory, id);
  if (manifest.root !== root) throw new Error('Ce point appartient à un autre projet.');
  const current = await scan(root);
  const preview = compare(manifest, current);
  if (!token || token !== preview.token) throw new Error('Le projet a changé depuis l’aperçu. Vérifie le nouvel aperçu.');
  if (!preview.changes.length) return { restored: 0, safetyCheckpoint: null };
  const safety = await createProjectCheckpoint(root, { title: 'Avant restauration' }, { store, preserveId: id });
  const objects = new Map(manifest.files.map((file) => [file.path, file]));
  const applied = [];
  try {
    for (const change of preview.changes) {
      const previous = current.get(change.path);
      const { path, stat } = await checkedTarget(root, change.path, change.action === 'create');
      const hash = stat ? digest(await readFile(path)) : null;
      if (hash !== change.before || (stat && (stat.mode & 0o777) !== previous?.mode)) {
        throw new Error('Un fichier a changé pendant la restauration.');
      }
      if (change.action === 'remove') await unlink(path);
      else {
        const file = objects.get(change.path);
        if (!/^\d+$/.test(file.object)) throw new Error('Objet de restauration non valide.');
        const bytes = await readFile(join(directory, id, 'files', file.object));
        if (digest(bytes) !== file.hash) throw new Error('Point de restauration endommagé.');
        await replaceFile(path, bytes, file.mode);
      }
      applied.push(change);
    }
  } catch (error) {
    let recovered = true;
    for (const change of applied.reverse()) {
      try {
        const { path, stat } = await checkedTarget(root, change.path, true);
        if ((stat ? digest(await readFile(path)) : null) !== change.after) { recovered = false; continue; }
        const previous = current.get(change.path);
        if (previous) await replaceFile(path, previous.bytes, previous.mode);
        else if (stat) await unlink(path);
      } catch { recovered = false; }
    }
    throw new Error(`${error.message} ${recovered ? 'Les fichiers déjà traités ont été rétablis.' : `Récupération partielle. Point de secours : ${safety.id}.`}`);
  }
  return { restored: applied.length, safetyCheckpoint: safety.id };
}
