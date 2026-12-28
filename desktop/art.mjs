import { BrowserWindow, dialog, session } from 'electron';
import { writeFile, readFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export function artOps(win) {
  let view,
    source = '',
    ticket;
  const url = 'fsone-art://local/scene';
  const isolated = session.fromPartition('art-' + randomUUID(), { cache: false });
  isolated.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  isolated.setPermissionCheckHandler(() => false);
  isolated.on('will-download', (event) => event.preventDefault());
  isolated.webRequest.onBeforeRequest((details, cb) =>
    cb({ cancel: details.url !== url && !details.url.startsWith('data:') }),
  );
  isolated.protocol.handle(
    'fsone-art',
    () =>
      new Response(source, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-src 'none'; connect-src 'none'; worker-src 'none'",
        },
      }),
  );
  function stop() {
    ticket = null;
    if (view && !view.isDestroyed()) view.destroy();
    view = null;
    source = '';
  }
  win.on('closed', stop);
  win.webContents.on('did-start-loading', stop);
  return {
    loadHTML: async () => {
      const result = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [{ name: 'Création HTML', extensions: ['html', 'htm'] }],
      });
      if (result.canceled) return;
      if ((await stat(result.filePaths[0])).size > 2000000) throw new Error('Document trop volumineux.');
      return readFile(result.filePaths[0], 'utf8');
    },
    renderHTML: async (html) => {
      stop();
      if (typeof html !== 'string' || html.length > 2000000) throw new Error('Document HTML invalide.');
      source = html;
      const window = (view = new BrowserWindow({
        width: 1280,
        height: 720,
        useContentSize: true,
        show: false,
        backgroundColor: '#ffffff',
        webPreferences: {
          session: isolated,
          offscreen: true,
          backgroundThrottling: false,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          webviewTag: false,
          devTools: false,
        },
      }));
      const web = window.webContents;
      web.setWindowOpenHandler(() => ({ action: 'deny' }));
      web.on('will-navigate', (e) => e.preventDefault());
      web.on('will-attach-webview', (e) => e.preventDefault());
      web.on('will-prevent-unload', (e) => e.preventDefault());
      web.on('unresponsive', () => {
        if (view === window) stop();
      });
      web.setAudioMuted(true);
      web.setFrameRate(30);
      await web.loadURL(url);
      if (view !== window) throw new Error('Aperçu fermé.');
      return (ticket = randomUUID());
    },
    frame: async ({ id, png }) => {
      if (!view || ticket !== id) throw new Error('Relancez la prévisualisation.');
      const frame = await view.webContents.capturePage(undefined, { stayHidden: true });
      if (frame.isEmpty()) return null;
      const out =
        frame.getSize().width === 1280 && frame.getScaleFactors()[0] === 1
          ? frame
          : frame.resize({ width: 1280, height: 720 });
      return png ? out.toPNG() : out.toJPEG(93);
    },
    stopHTML: stop,
    saveArt: async ({ format, bytes }) => {
      if (!['html', 'png', 'webm'].includes(format) || !bytes?.length || bytes.length > 80000000)
        throw new Error('Export invalide.');
      const result = await dialog.showSaveDialog(win, {
        defaultPath: 'FS-One-' + Date.now() + '.' + format,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });
      if (result.canceled) return false;
      if (!result.filePath.toLowerCase().endsWith('.' + format))
        throw new Error('Vérifiez l’extension du fichier.');
      await writeFile(result.filePath, bytes);
      return true;
    },
  };
}
