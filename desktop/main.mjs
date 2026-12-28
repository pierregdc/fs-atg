import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, Menu, session, protocol } from 'electron';
import { dirname, join, basename, sep, parse } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  realpathSync,
  mkdtempSync,
} from 'node:fs';
import { tmpdir } from 'node:os';

import { artOps } from './art.mjs';
protocol.registerSchemesAsPrivileged([{ scheme: 'fsone-art', privileges: { standard: true, secure: true } }]);
const here = dirname(fileURLToPath(import.meta.url));
const smoke = process.argv.includes('--smoke-test');
const dir = smoke ? mkdtempSync(join(tmpdir(), 'fsone-')) : join(app.getPath('appData'), 'FS One');
mkdirSync(dir, { recursive: true });
app.setPath('userData', dir);
app.setName('FS One');
app.setAppUserModelId('ai.francestudent.fsone');
process.env.FS_ATG_STATE_DIR = join(dir, 'engine');
delete process.env.FS_ATG_API_KEY;
const keyPath = join(dir, 'account.bin');
let win,
  studio,
  connecting = false;
const files = new Map();
const index = pathToFileURL(join(here, 'ui/index.html')).href;
const post = (event, data) => {
  if (win && !win.isDestroyed()) win.webContents.send('update', event, data);
};
function allowedLink(url) {
  const u = new URL(url);
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
    throw new Error('Lien non autorisé.');
  return u.href;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    win?.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app
    .whenReady()
    .then(start)
    .catch((err) => {
      if (smoke) console.error(err);
      else dialog.showErrorBox('FS One — démarrage impossible', err.message);
      app.exit(1);
    });
}
async function start() {
  const { Studio, friendly } = await import('./runtime.mjs');
  studio = new Studio(dir, post);
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
  win = new BrowserWindow({
    width: 1320,
    height: 890,
    minWidth: 890,
    minHeight: 690,
    show: false,
    backgroundColor: '#0b101a',
    title: 'FS One',
    icon: join(here, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const { editorOps, projectPath } = await import('./workspace.mjs');
  const editor = editorOps(studio, post, win, dialog);
  win.on('close', (e) => {
    if (
      editor.isDirty() &&
      dialog.showMessageBoxSync(win, {
        message: 'Fermer sans enregistrer les fichiers modifiés ?',
        buttons: ['Annuler', 'Fermer sans enregistrer'],
        defaultId: 0,
        cancelId: 0,
      }) !== 1
    ) {
      e.preventDefault();
      return;
    }
    if (
      studio.jobs.size &&
      dialog.showMessageBoxSync(win, {
        type: 'question',
        buttons: ['Continuer', 'Interrompre et quitter'],
        title: 'Tâche en cours',
        message: 'Interrompre la demande avant de quitter ?',
        defaultId: 0,
        cancelId: 0,
      }) === 0
    )
      e.preventDefault();
    else for (const job of studio.jobs.values()) job.abort();
  });
  async function connect(key, persist) {
    if (connecting) throw new Error('Connexion en cours.');
    connecting = true;
    try {
      const result = await studio.connect(key.trim());
      if (persist) {
        rmSync(keyPath, { force: true });
        if (safeStorage.isEncryptionAvailable())
          writeFileSync(keyPath, safeStorage.encryptString(studio.key));
      }
      return { ...result, remembered: existsSync(keyPath) };
    } finally {
      connecting = false;
    }
  }
  const ops = {
    ...editor.ops,
    ...artOps(win),
    snapshot: () => ({ ...studio.snapshot(), remembered: existsSync(keyPath) }),
    connect: (key) => connect(key, true),
    refresh: () => connect(studio.key || safeStorage.decryptString(readFileSync(keyPath)), false),
    disconnect: () => {
      if (connecting) throw new Error('Connexion en cours.');
      const result = studio.disconnect();
      rmSync(keyPath, { force: true });
      return { ...result, remembered: false };
    },
    chooseFolder: async () => {
      const answer = await dialog.showOpenDialog(win, {
        title: 'Ouvrir un projet',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (answer.canceled) return null;
      const path = realpathSync.native(answer.filePaths[0]);
      const normalized = path.toLowerCase(),
        profile = dir.toLowerCase();
      if (
        path === parse(path).root ||
        normalized === app.getPath('home').toLowerCase() ||
        normalized === profile ||
        normalized.startsWith(profile + sep) ||
        profile.startsWith(normalized + sep)
      )
        throw new Error('Sélectionnez un dossier de projet dédié.');
      editor.ensureClean();
      studio.idle();
      editor.stop();
      return studio.setWorkspace(path);
    },
    closeFolder: () => {
      editor.ensureClean();
      studio.idle();
      editor.stop();
      return studio.setWorkspace('');
    },
    showFolder: async () => {
      if (studio.data.workspace) {
        const message = await shell.openPath(await projectPath(studio.data.workspace));
        if (message) throw new Error(message);
      }
    },
    attach: async () => {
      const selection = await dialog.showOpenDialog(win, {
        title: 'Joindre des fichiers à la demande',
        properties: ['openFile', 'multiSelections'],
      });
      return selection.filePaths.slice(0, 6).map((path) => {
        const id = randomUUID();
        files.set(id, path);
        return { id, name: basename(path) };
      });
    },
    send: (input) => {
      if (connecting) throw new Error('Connexion en cours.');
      if (!['chat', 'project', 'image', 'html', 'clip'].includes(input.mode))
        throw new Error('Mode inconnu.');
      const paths = (input.attachments || []).slice(0, 6).map((id) => {
        if (!files.has(id)) throw new Error('Ajoutez à nouveau le fichier.');
        return files.get(id);
      });
      if (input.edit) editor.ensureClean();
      const t = studio.send(input, paths);
      files.clear();
      return t;
    },
    cancel: (id) => studio.jobs.get(id)?.abort(),
    remove: (id) => studio.remove(id),
    cutoff: (value) => {
      studio.data.cutoff = Math.max(0, Math.min(90, Number(value) || 0));
      studio.save();
      return studio.data.cutoff;
    },
    checkpoints: () => studio.checkpoints(),
    preview: (id) => studio.preview(id),
    restore: (data) => {
      editor.ensureClean();
      return studio.restore(data);
    },
    image: async (id) => (await studio.image(id)).dataUrl,
    saveImage: async (id) => {
      const result = await studio.image(id);
      const path = await dialog.showSaveDialog(win, {
        defaultPath: 'FS-One-' + Date.now() + '.' + result.contentType.split('/')[1],
      });
      if (!path.canceled) writeFileSync(path.filePath, result.buffer);
      return !path.canceled;
    },
    export: async (id) => {
      const t = studio.thread(id);
      const path = await dialog.showSaveDialog(win, {
        defaultPath: 'Discussion FS One.md',
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (path.canceled) return false;
      writeFileSync(
        path.filePath,
        t.turns
          .map((turn) =>
            [
              '## Vous',
              turn.text,
              '## ' + (turn.generator || turn.model || 'France Student'),
              turn.response,
              turn.error,
              ...turn.files.map((f) => '- ' + f.path),
              ...(turn.sources || []).map((s) => s.url),
            ]
              .filter(Boolean)
              .join('\n\n'),
          )
          .join('\n\n---\n\n'),
      );
      return true;
    },
    link: (url) => shell.openExternal(allowedLink(url)),
  };
  ipcMain.handle('studio', async (e, name, data) => {
    if (
      e.sender !== win.webContents ||
      e.senderFrame !== win.webContents.mainFrame ||
      e.senderFrame.url !== index ||
      !Object.hasOwn(ops, name)
    )
      return { error: 'Action non autorisée.' };
    try {
      return { data: await ops[name](data) };
    } catch (err) {
      return { error: friendly(err) };
    }
  });
  if (smoke)
    win.webContents.on('console-message', (_event, details) => console.log(details?.message || details));
  await win.loadURL(index);
  if (smoke) {
    await import('./test/smoke.mjs').then((m) => m.check(win));
    app.exit(0);
    return;
  }
  win.show();
  if (existsSync(keyPath)) {
    try {
      post('catalog', await ops.refresh());
    } catch (e) {
      post('notice', friendly(e));
    }
  }
}
