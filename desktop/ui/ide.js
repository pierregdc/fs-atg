import { basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

const language = (path) => {
  const ext = path.split('.').pop().toLowerCase();
  if (/^(mjs|cjs|js|ts|jsx|tsx)$/.test(ext))
    return javascript({ jsx: ext.endsWith('x'), typescript: ext.startsWith('t') });
  return { py: python, json, html, htm: html, css, md: markdown }[ext]?.() || [];
};
export function setupEditor({ $, icon, esc, request, notice, workspace, show, modal, button, art }) {
  let active = '',
    openedRoot = null,
    view,
    terminal,
    fit,
    alive = false;
  const tabs = new Map(),
    expanded = new Set();
  const current = () => tabs.get(active);
  const report = (e) => notice(e.message);
  const send = (name, data) => request(name, data).catch(report);
  const changed = () =>
    send(
      'dirty',
      [...tabs.values()].some((t) => t.dirty),
    );
  function status() {
    const tab = current();
    if (!tab) return;
    const pos = view.state.selection.main.head,
      line = view.state.doc.lineAt(pos);
    $('cursor').textContent =
      'Ln ' +
      line.number +
      ', Col ' +
      (pos - line.from + 1) +
      '   ·   UTF-8   ·   ' +
      (tab.eol === '\n' ? 'LF' : 'CRLF');
    $('location').textContent = tab.path.split('/').join('  ›  ');
    $('location').title = tab.path;
  }
  function draw() {
    $('tabline').innerHTML = Array.from(
      tabs,
      ([path, t]) =>
        '<div class="doc ' +
        (active === path ? 'active' : '') +
        '">' +
        button('activate', esc(path.split('/').pop()) + (t.dirty ? ' ●' : ''), 'FileCode2', '', path) +
        '<button data-action="closeTab" data-value="' +
        esc(path) +
        '" title="Fermer">' +
        icon('X') +
        '</button></div>',
    ).join('');
    $('tabline').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('editorEmpty').hidden = !!active;
    $('docArea').hidden = !active;
    $('viewHTML').hidden = !/\.html?$/i.test(active);
    $('saveDoc').disabled = !active;
    $('reloadDoc').disabled = !active;
    if (!active) $('cursor').textContent = $('location').textContent = '';
    else status();
    for (const item of $('files').querySelectorAll('[data-value]'))
      item.classList.toggle('picked', item.dataset.value === active);
  }
  function activate(path) {
    if (!tabs.has(path)) return;
    if (current()) current().state = view.state;
    active = path;
    if (!view) view = new EditorView({ state: current().state, parent: $('docArea') });
    else view.setState(current().state);
    draw();
    view.focus();
  }
  async function load(path, reload = false) {
    if (tabs.has(path) && !reload) return activate(path);
    const root = workspace(),
      tab = await request('readDoc', path);
    if (root !== workspace()) return;
    tab.state = EditorState.create({
      doc: tab.text,
      extensions: [
        basicSetup,
        oneDark,
        language(path),
        keymap.of([indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (!current()) return;
          if (update.docChanged) {
            const dirty = !update.state.doc.eq(tab.saved);
            if (tab.dirty !== dirty) {
              tab.dirty = dirty;
              draw();
              changed();
            }
          }
          if (update.selectionSet || update.docChanged) status();
        }),
      ],
    });
    tab.saved = tab.state.doc;
    if (active === path) active = '';
    tabs.set(path, tab);
    activate(path);
    changed();
  }
  async function save() {
    const tab = current();
    if (!tab || !tab.dirty) return;
    const doc = view.state.doc;
    tab.hash = await request('writeDoc', { path: tab.path, text: doc.toString(), hash: tab.hash });
    tab.saved = doc;
    tab.dirty = !doc.eq((current() === tab ? view : tab).state.doc);
    changed();
    draw();
    notice('Fichier enregistré.');
  }
  async function tree(path, parent) {
    const files = await request('list', path);
    parent.replaceChildren();
    for (const f of files) {
      const entry = document.createElement('button');
      entry.dataset.value = f.path;
      entry.dataset.action = f.dir ? 'expandDir' : 'loadDoc';
      entry.innerHTML =
        (f.dir ? icon('ChevronRight') + icon('FolderClosed') : icon('FileCode2')) +
        '<span>' +
        esc(f.name) +
        '</span>';
      entry.title = f.path;
      entry.classList.toggle('picked', active === f.path);
      parent.append(entry);
      if (f.dir) {
        const node = document.createElement('div');
        node.hidden = !expanded.has(f.path);
        parent.append(node);
        entry.setAttribute('aria-expanded', String(!node.hidden));
        if (!node.hidden) await tree(f.path, node);
      }
    }
    if (!files.length) parent.innerHTML = '<small>Dossier vide</small>';
  }
  async function refresh(sync = false) {
    const root = workspace();
    if (root !== openedRoot) {
      openedRoot = root;
      tabs.clear();
      expanded.clear();
      active = '';
      changed();
      view?.destroy();
      view = null;
      alive = false;
      terminal?.reset();
      $('console').hidden = true;
    }
    $('treeTitle').textContent = root ? root.split(/[\\/]/).pop() : 'Explorateur';
    $('files').replaceChildren();
    draw();
    if (!root) {
      $('files').innerHTML = button('choose', 'Ouvrir un dossier', 'FolderOpen');
      return;
    }
    await tree('', $('files'));
    if (sync) {
      for (const [path, tab] of tabs) {
        if (tab.dirty) continue;
        const latest = await request('readDoc', path).catch(() => null);
        if (!latest) {
          close(path);
          continue;
        }
        if (latest.hash !== tab.hash) {
          if (path === active) await load(path, true);
          else close(path);
        }
      }
    }
  }
  function close(path) {
    const selected = path === active;
    tabs.delete(path);
    if (selected) {
      active = '';
      if (tabs.size) activate([...tabs.keys()].pop());
    }
    draw();
    changed();
  }
  function confirm(path, action) {
    show(
      'Modifications non enregistrées',
      '<p>' +
        esc(path) +
        ' contient des modifications locales.</p><div class="row">' +
        button('close', 'Annuler') +
        button(action, 'Abandonner les modifications', '', 'danger', path) +
        '</div>',
    );
  }
  async function toggleTerminal() {
    if (!workspace()) return notice('Ouvrez un dossier pour utiliser PowerShell.');
    const panel = $('console');
    if (!panel.hidden) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    if (!terminal) {
      terminal = new Terminal({
        fontSize: 13,
        fontFamily: 'Consolas, monospace',
        theme: { background: '#101113', foreground: '#e8e8ec' },
        allowProposedApi: false,
      });
      fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open($('tty'));
      terminal.onData((s) => {
        if (alive) send('input', s);
      });
      terminal.onResize((size) => {
        if (alive) send('resize', size);
      });
      new ResizeObserver(() => {
        if (!panel.hidden && panel.offsetWidth) fit.fit();
      }).observe($('tty'));
    }
    fit.fit();
    if (!alive) {
      alive = true;
      try {
        if (!(await request('startShell', { cols: terminal.cols, rows: terminal.rows }))) {
          alive = false;
          panel.hidden = true;
        }
      } catch (e) {
        alive = false;
        panel.hidden = true;
        throw e;
      }
    }
    terminal.focus();
  }
  async function act(a, v, b) {
    switch (a) {
      case 'loadDoc':
        return load(v);
      case 'activate':
        return activate(v);
      case 'saveDoc':
        return save();
      case 'closeTab':
        if (tabs.get(v)?.dirty) return confirm(v, 'discardDoc');
        return close(v);
      case 'discardDoc':
        modal.close();
        return close(v);
      case 'reloadDoc':
        if (current()?.dirty) return confirm(active, 'forceReload');
        return load(active, true);
      case 'forceReload':
        modal.close();
        return load(v, true);
      case 'refreshTree':
        return refresh(true);
      case 'expandDir': {
        const node = b.nextElementSibling;
        node.hidden = !node.hidden;
        b.setAttribute('aria-expanded', String(!node.hidden));
        if (node.hidden) expanded.delete(v);
        else {
          expanded.add(v);
          await tree(v, node);
        }
        return;
      }
      case 'newFile':
      case 'newDir': {
        if (!workspace()) return notice('Ouvrez un dossier.');
        const dir = a === 'newDir';
        show(
          dir ? 'Nouveau dossier' : 'Nouveau fichier',
          '<form id="newDoc"><input placeholder="Chemin dans le projet" id="newName" required><div class="row">' +
            button('create', 'Créer', 'Plus', 'primary') +
            '</div></form>',
        );
        $('newName').focus();
        $('newDoc').onsubmit = async (e) => {
          e.preventDefault();
          try {
            const path = $('newName').value.trim().replaceAll('\\', '/');
            await request('createDoc', { path, dir });
            modal.close();
            let prefix = '';
            for (const segment of path.split('/').slice(0, -1)) {
              prefix += (prefix ? '/' : '') + segment;
              expanded.add(prefix);
            }
            await refresh();
            if (!dir) await load(path);
          } catch (error) {
            report(error);
          }
        };
        return;
      }
      case 'terminal':
        return toggleTerminal();
      case 'endShell':
        alive = false;
        await request('stopShell');
        $('console').hidden = true;
        terminal?.reset();
        return;
      case 'toggleFiles':
        $('ide').classList.toggle('noTree');
        return;
      case 'toggleAssistant':
        document.body.classList.toggle('noAssistant');
        return;
      case 'viewHTML':
        return art(view.state.doc.toString(), false);
    }
  }
  document.addEventListener('keydown', (e) => {
    if (modal.open || $('ide').hidden || !e.ctrlKey) return;
    if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      save().catch(report);
    }
    if (e.key === '`') {
      e.preventDefault();
      toggleTerminal().catch(report);
    }
    if (e.key.toLowerCase() === 'b') {
      e.preventDefault();
      $('ide').classList.toggle('noTree');
    }
  });
  return {
    act,
    refresh,
    activePath: () => active,
    receive: (event, data) => {
      if (event === 'terminal') terminal?.write(data);
      if (event === 'shellExit') {
        alive = false;
        terminal?.writeln('\r\n[Terminal fermé]');
      }
    },
  };
}
