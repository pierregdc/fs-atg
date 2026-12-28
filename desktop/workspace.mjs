import { lstat, realpath, readdir, readFile, open, mkdir, rename, unlink } from 'node:fs/promises';
import { join, resolve, dirname, parse, sep } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { SENSITIVE_FILE_RE } from '../plugin/tools_engine.mjs';

const hidden = (name) =>
  /^(?:\.git|node_modules|\.ssh|\.aws|\.codex|\.gnupg|\.fsatg.*|\.svn|\.hg|con|prn|aux|nul|com\d|lpt\d)$/i.test(
    name,
  ) || SENSITIVE_FILE_RE.test(name);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function projectPath(root, path = '', create = false) {
  if (
    !root ||
    root === parse(root).root ||
    (await realpath(root)) !== root ||
    !(await lstat(root)).isDirectory()
  )
    throw new Error('Choisissez un dossier de projet valide.');
  if (!path && !create) return root;
  const parts = path.split('/');
  let file = root;
  for (const [index, name] of parts.entries()) {
    if (!name || /[\\/:*?"<>|\x00-\x1f]|[ .]$/.test(name) || hidden(name))
      throw new Error('Chemin exclu du projet.');
    file = join(file, name);
    if (!resolve(file).startsWith(root + sep)) throw new Error('Chemin hors projet.');
    if (create && index === parts.length - 1) break;
    const meta = await lstat(file);
    if (meta.isSymbolicLink() || (await realpath(file)) !== file)
      throw new Error('Les liens ne sont pas pris en charge.');
  }
  return file;
}
export async function listFiles(root, path = '') {
  const files = await readdir(await projectPath(root, path), { withFileTypes: true });
  return files
    .filter((f) => !hidden(f.name) && (f.isFile() || f.isDirectory()) && !f.isSymbolicLink())
    .map((f) => ({ name: f.name, dir: f.isDirectory(), path: path ? path + '/' + f.name : f.name }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'fr', { numeric: true }));
}
export async function readDoc(root, path) {
  const file = await projectPath(root, path);
  const meta = await lstat(file);
  if (!meta.isFile() || meta.size > 2 * 1024 * 1024)
    throw new Error('Choisissez un fichier texte de moins de 2 Mo.');
  const bytes = await readFile(file);
  if (bytes.includes(0)) throw new Error('Fichier binaire ou encodage incompatible.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return {
    path,
    text,
    hash: digest(bytes),
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    bom: bytes.subarray(0, 3).toString() === '\ufeff',
  };
}
export async function createDoc(root, { path, dir }) {
  const file = await projectPath(root, path, true);
  if (dir) await mkdir(file);
  else await (await open(file, 'wx')).close();
  return path;
}
export async function writeDoc(root, { path, text, hash }) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 2 * 1024 * 1024)
    throw new Error('Fichier trop volumineux.');
  const file = await projectPath(root, path);
  const doc = await readDoc(root, path);
  if (doc.hash !== hash)
    throw new Error('Le fichier a changé sur le disque. Copiez vos modifications avant de le recharger.');
  const temp = join(dirname(file), '.fsone-' + randomUUID() + '.tmp');
  const buf = Buffer.from((doc.bom ? '\ufeff' : '') + text.replace(/\r?\n/g, doc.eol));
  const handle = await open(temp, 'wx');
  try {
    try {
      await handle.writeFile(buf);
    } finally {
      await handle.close();
    }
    if ((await readDoc(root, path)).hash !== hash) throw new Error('Fichier modifié pendant la sauvegarde.');
    await rename(temp, file);
    return digest(buf);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export function editorOps(studio, post, win, dialog) {
  let pty,
    dirty = false;
  const root = () => studio.data.workspace;
  const stop = () => {
    const old = pty;
    pty = null;
    old?.kill();
  };
  win.on('closed', stop);
  win.webContents.on('did-start-loading', stop);
  const ensureClean = () => {
    if (dirty) throw new Error('Enregistrez ou fermez vos onglets modifiés.');
  };
  return {
    ensureClean,
    stop,
    isDirty: () => dirty,
    ops: {
      list: (path) => listFiles(root(), path),
      readDoc: (path) => readDoc(root(), path),
      createDoc: (data) => {
        studio.idle();
        return createDoc(root(), data);
      },
      writeDoc: (data) => {
        studio.idle();
        return writeDoc(root(), data);
      },
      dirty: (value) => {
        dirty = !!value;
      },
      stopShell: stop,
      startShell: async ({ cols, rows }) => {
        const cwd = await projectPath(root());
        if (pty) return;
        if (
          dialog.showMessageBoxSync(win, {
            title: 'Terminal local',
            message: 'Ouvrir PowerShell dans ce dossier ?',
            detail:
              cwd +
              '\nLes commandes que vous saisissez utilisent les droits de votre compte Windows. L’assistant n’a pas accès au terminal.',
            buttons: ['Annuler', 'Ouvrir'],
            cancelId: 0,
            defaultId: 1,
          }) !== 1
        )
          return false;
        const { default: terminal } = await import('@lydell/node-pty');
        if (cwd !== root() || pty) return false;
        const shell = process.platform === 'win32'
          ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
          : (process.env.SHELL || '/bin/sh');
        const shellArgs = process.platform === 'win32' ? ['-NoLogo', '-NoProfile'] : [];
        const processPty = (pty = terminal.spawn(shell, shellArgs, {
          cwd,
          cols,
          rows,
          env: { ...process.env, TERM: 'xterm-256color' },
        }));
        pty.onData((text) => {
          if (pty === processPty) post('terminal', text);
        });
        pty.onExit(() => {
          if (pty === processPty) {
            pty = null;
            post('shellExit', true);
          }
        });
        return true;
      },
      input: (text) => {
        if (typeof text === 'string' && text.length <= 100000) pty?.write(text);
      },
      resize: ({ cols, rows }) => {
        if (cols >= 2 && cols <= 800 && rows > 0 && rows <= 300) pty?.resize(cols, rows);
      },
    },
  };
}
