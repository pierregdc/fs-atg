import { setupEditor } from './ide.js';
import { setupArt, extractHTML } from './art.js';
import MarkdownIt from 'markdown-it';
import {
  PanelLeft,
  SquarePen,
  MessageSquare,
  Image,
  FolderCode,
  Layers3,
  Search,
  Gauge,
  UserRound,
  ChevronRight,
  Settings,
  FolderOpen,
  Download,
  SlidersHorizontal,
  Paperclip,
  Globe,
  ArrowUp,
  WandSparkles,
  X,
  ArrowUpRight,
  CodeXml,
  PenLine,
  ChevronDown,
  Trash2,
  Check,
  Copy,
  LoaderCircle,
  Square,
  History,
  FileText,
  FolderClosed,
  ArrowLeft,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  Plus,
  Clock3,
  Save,
  PanelRight,
  Terminal,
  FileCode2,
  FilePlus2,
  FolderPlus,
  Play,
  Film,
} from 'lucide';
const icons = {
  PanelLeft,
  SquarePen,
  MessageSquare,
  Image,
  FolderCode,
  Layers3,
  Search,
  Gauge,
  UserRound,
  ChevronRight,
  Settings,
  FolderOpen,
  Download,
  SlidersHorizontal,
  Paperclip,
  Globe,
  ArrowUp,
  WandSparkles,
  X,
  ArrowUpRight,
  CodeXml,
  PenLine,
  ChevronDown,
  Trash2,
  Check,
  Copy,
  LoaderCircle,
  Square,
  History,
  FileText,
  FolderClosed,
  ArrowLeft,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  Plus,
  Clock3,
  Save,
  PanelRight,
  Terminal,
  FileCode2,
  FilePlus2,
  FolderPlus,
  Play,
  Film,
};
const $ = (id) => document.getElementById(id);
const find = (s) => document.querySelector(s);
const each = (s, fn) => document.querySelectorAll(s).forEach(fn);
const esc = (value) =>
  String(value ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '&': '&amp;' })[c],
  );
const icon = (name) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  icons[name]
    .map(
      ([tag, attr]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attr)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('') +
  '</svg>';
each('[data-icon]', (el) => {
  el.innerHTML = icon(el.dataset.icon);
});
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.renderer.rules.image = (tokens, i) => esc(tokens[i].content || 'Illustration');
const modes = { chat: 'Chat', image: 'Images', project: 'IDE', html: 'Image HTML', clip: 'Clip HTML' };
const isArt = () => ['image', 'html', 'clip'].includes(mode);
const art = setupArt({ $, show, button, modal: $('dialog'), request, notice });
const ide = setupEditor({
  $,
  icon,
  esc,
  request,
  notice,
  workspace: () => state.workspace,
  show,
  modal: $('dialog'),
  button,
  art,
});
const drafts = new Map(),
  lastThread = new Map();
let state,
  mode = 'chat',
  threadId = '',
  level = Number(localStorage.level) || 0,
  web = false,
  edit = false,
  attachments = [],
  sending = false;
let model = '',
  imageModel = '',
  toastTimer;
const selection = () => (mode === 'image' ? imageModel : model);
const current = () => state.threads.find((t) => t.id === threadId);
const busy = () => state.threads.find((t) => t.turns.at(-1)?.status === 'running');
const baseName = (path) => path?.split(/[\\/]/).pop() || '';
const modal = $('dialog');
const fmt = (id) => {
  const found = [...state.models, ...state.images].find((m) => m.id === id);
  if (found?.name && found.name !== id) return found.name;
  return String(id || '')
    .replace(/^claude-(\w+)-(\d+)-(\d+)$/i, 'Claude $1 $2.$3')
    .replace(/^gpt-/i, 'GPT ')
    .replaceAll('-', ' ')
    .replace(/\b[a-z]/g, (l) => l.toUpperCase());
};
function waves() {
  let art =
    '<defs><linearGradient id="wave"><stop stop-color="#3260c9"/><stop offset=".46" stop-color="#459fff"/><stop offset="1" stop-color="#386dfa"/></linearGradient></defs>';
  for (const sign of [-1, 1]) {
    art += '<g fill="none" stroke="url(#wave)" stroke-width=".92">';
    for (let i = 0; i < 21; i++) {
      const d = (i - 10) * sign;
      art += `<path opacity="${0.12 + (10 - Math.abs(d)) * 0.023}" d="M0 ${76 + d} C172 ${25 + d * 5} 223 ${142 - d * 3} 338 ${78 + d * 2} S510 ${55 - d * 5} 620 ${80 - d * 2} S780 ${43 + d * 5} 920 ${67 + d}"/>`;
    }
    art += '</g>';
  }
  $('waves').innerHTML = art;
}
function appearance() {
  document.body.dataset.theme = localStorage.theme || 'fs';
  document.body.classList.toggle('glass', !!localStorage.glass && localStorage.glass !== 'off');
  document.body.classList.toggle('intense', localStorage.glass === 'intense');
  document.body.classList.toggle('still', localStorage.motion === 'off');
}
function notice(text) {
  if (modal.open) {
    $('modalError').textContent = text;
    return;
  }
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4200);
}
async function request(name, data) {
  const res = await window.studio.request(name, data);
  if (res.error) throw new Error(res.error);
  return res.data;
}
function show(title, html) {
  $('modalTitle').textContent = title;
  $('content').innerHTML = html + '<div role="alert" class="error" id="modalError"></div>';
  if (!modal.open) modal.showModal();
  $('content').scrollTop = 0;
}
function button(action, text, ico = '', css = '', value = '') {
  return `<button class="${css}" data-action="${action}" data-value="${esc(value)}">${ico ? icon(ico) : ''}${text}</button>`;
}
function options(action, rows, active) {
  return (
    '<div class="options">' +
    rows.map(([id, text]) => button(action, text, '', id === active ? 'selected' : '', id)).join('') +
    '</div>'
  );
}
const ideas = {
  chat: [
    ['CodeXml', 'Développer', 'Créer une application ou corriger du code', 'Aide-moi à développer '],
    ['PenLine', 'Rédiger', 'Structurer un texte ou clarifier une idée', 'Aide-moi à rédiger '],
    ['Image', 'Illustrer', 'Transformer une idée en image', ''],
  ],
  image: [
    [
      'Image',
      'Illustration',
      'Paysage imaginaire au crépuscule',
      'Une illustration éditoriale de montagnes au crépuscule, en aplats de bleu et de corail, ',
    ],
    [
      'PenLine',
      'Affiche',
      'Composition et typographie',
      'Affiche minimaliste au format portrait, avec pour titre « ',
    ],
    [
      'Layers3',
      'Rendu 3D',
      'Matières et lumière de studio',
      'Rendu 3D en lumière naturelle douce, sur fond uni, de ',
    ],
  ],
  html: [
    ['Layers3', 'Paysage', 'Illustration SVG', 'Une vallée dans la brume au lever du soleil, '],
    ['Image', 'Affiche', 'Composition graphique', 'Une affiche géométrique de festival, '],
    ['CodeXml', 'Importer', 'Ouvrir un fichier HTML', ''],
  ],
  clip: [
    ['Film', 'Générique', 'Titres animés', 'Anime une typographie cinétique avec le titre '],
    ['Layers3', 'Scène', 'Animation en boucle', 'Un système solaire animé sur un fond étoilé, '],
    ['CodeXml', 'Importer', 'Ouvrir un fichier HTML', ''],
  ],
  project: [
    [
      'Search',
      'Explorer',
      'Comprendre la structure du projet',
      'Présente la structure du projet et ses principaux points d’entrée.',
    ],
    [
      'ShieldCheck',
      'Vérifier',
      'Identifier les problèmes potentiels',
      'Examine le projet et liste les erreurs probables avec des exemples précis.',
    ],
    [
      'FileText',
      'Documenter',
      'Préparer un guide de démarrage',
      'Prépare un guide de démarrage à partir de ce projet.',
    ],
  ],
};
function history() {
  const q = $('search').value.toLowerCase();
  const threads = state.threads.filter(
    (t) => !q || t.turns.some((m) => (m.text + ' ' + m.response).toLowerCase().includes(q)),
  );
  $('history').innerHTML =
    threads
      .map(
        (t) =>
          `<div class="thread ${t.id === threadId ? 'on' : ''}">${button('thread', '<span>' + esc(t.title) + '</span>', t.turns.at(-1).status === 'running' ? 'Clock3' : { chat: 'MessageSquare', project: 'FolderCode', image: 'Image', html: 'CodeXml', clip: 'Film' }[t.mode], '', t.id)}<button data-action="remove" data-value="${esc(t.id)}" title="Supprimer">${icon('Trash2')}</button></div>`,
      )
      .join('') || '<div class="empty">' + (q ? 'Aucun résultat' : 'Aucune discussion') + '</div>';
}
function toolbar() {
  $('model').innerHTML =
    icon(mode === 'image' ? 'Image' : 'Layers3') +
    '<span>' +
    esc(selection() ? fmt(selection()) : mode === 'project' ? 'Auto' : 'Modèle automatique') +
    '</span>' +
    icon('ChevronDown');
  const stop = busy();
  const send = find('.send');
  send.innerHTML = icon(stop ? (stop.id === threadId ? 'Square' : 'ArrowRight') : 'ArrowUp');
  send.title = stop
    ? stop.id === threadId
      ? 'Interrompre la réponse'
      : 'Voir la tâche en cours'
    : 'Envoyer (Entrée)';
  send.classList.toggle('stop', !!stop);
  send.disabled = sending;
  const webButton = find('[data-action="web"]');
  webButton.hidden = mode === 'image';
  webButton.setAttribute('aria-pressed', String(web));
  find('[data-action="auto"]').setAttribute('aria-pressed', String(!level));
  $('level').textContent = level ? '· ' + state.levels[level] : '';
  $('scale').innerHTML = state.levels
    .slice(1)
    .map(
      (label, i) =>
        `<button data-action="level" data-value="${i + 1}" class="${level === 0 ? 'auto' : i < level ? 'lit' : ''} ${level === i + 1 ? 'chosen' : ''}" aria-pressed="${level === i + 1}">${label}</button>`,
    )
    .join('');
  $('folder').innerHTML =
    icon('FolderOpen') +
    '<span class="clip">' +
    esc(baseName(state.workspace) || 'Ouvrir un projet') +
    '</span>';
  $('folder').title = state.workspace || 'Ouvrir un projet';
  $('attachments').innerHTML = attachments
    .map((file) =>
      button(
        'detach',
        '<span class="clip">' + esc(file.name) + '</span>' + icon('X'),
        'FileText',
        '',
        file.id,
      ),
    )
    .join('');
  const project = $('projectBar');
  $('format').hidden = !isArt();
  if (isArt())
    $('format').innerHTML = options(
      'format',
      [
        ['image', 'Modèle d’image'],
        ['html', 'Image HTML'],
        ['clip', 'Clip HTML'],
      ],
      mode,
    );
  project.hidden = mode !== 'project' && (mode !== 'chat' || !state.workspace);
  if (!project.hidden) {
    project.innerHTML =
      button(
        'folder',
        '<span class="clip">' + esc(baseName(state.workspace) || 'Choisir un dossier') + '</span>',
        'FolderOpen',
      ) +
      button('read', 'Lecture seule', '', !edit ? 'selected' : '') +
      button('edit', 'Édition', '', edit ? 'selected' : '') +
      (state.workspace ? button('restore', 'Restaurer', 'History') : '');
  }
  $('pct').textContent = Number.isFinite(state.quota)
    ? state.quota.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %'
    : '—';
  $('budget').value = state.quota || 0;
  $('who').innerHTML = state.online
    ? 'France Student<small>Connecté</small>'
    : state.remembered
      ? 'Hors connexion<small>France Student</small>'
      : 'Se connecter<small>France Student</small>';
}
function render() {
  const t = current();
  each('nav [data-mode]', (b) =>
    b.classList.toggle('selected', (isArt() ? 'image' : mode) === b.dataset.mode),
  );
  document.body.classList.toggle('coding', mode === 'project');
  $('ide').hidden = mode !== 'project';
  if (mode === 'project') ide.refresh().catch((e) => notice(e.message));
  $('threadTitle').textContent =
    t?.title ||
    {
      chat: 'Nouvelle discussion',
      image: 'Nouvelle image',
      html: 'Image HTML',
      clip: 'Clip HTML',
      project: baseName(state.workspace) || 'Nouveau projet',
    }[mode];
  $('export').hidden = !t;
  $('intro').hidden = $('ideas').hidden = !!t;
  $('messages').hidden = !t;
  $('prompt').placeholder = {
    chat: 'Écrivez votre message…',
    image: 'Décrivez l’image à créer…',
    html: 'Décrivez la composition à générer…',
    clip: 'Décrivez la scène et son mouvement…',
    project: 'Que souhaitez-vous faire dans le projet ?',
  }[mode];
  $('intro').querySelector('h1').textContent = {
    chat: 'Que souhaitez-vous créer ?',
    image: 'Imaginez une image',
    html: 'Créez une image en HTML',
    clip: 'Animez une scène',
    project: 'Assistant du projet',
  }[mode];
  $('subtitle').textContent = {
    chat: state.workspace
      ? 'Les fichiers consultés dans ce projet sont transmis à France Student.'
      : 'Ouvrez un dossier pour lire ou modifier des fichiers avec l’assistant.',
    image: 'Précisez le sujet, le style et le cadrage souhaités.',
    html: 'Une page autonome à prévisualiser et à exporter en PNG.',
    clip: 'Une boucle HTML de six secondes à exporter en WebM.',
    project: state.workspace
      ? 'Les outils travaillent dans le dossier sélectionné.'
      : 'Ouvrez un dossier pour analyser ou modifier ses fichiers.',
  }[mode];
  $('ideas').innerHTML = ideas[mode]
    .map(([ico, title, text], i) =>
      button(
        'idea',
        '<i>' +
          icon(ico) +
          '</i><strong>' +
          title +
          '</strong>' +
          icon('ArrowUpRight') +
          '<small>' +
          text +
          '</small>',
        '',
        '',
        i,
      ),
    )
    .join('');
  history();
  toolbar();
  $('turns').replaceChildren();
  if (t) for (const turn of t.turns) displayTurn(turn);
  bottom();
}
function bottom() {
  requestAnimationFrame(() => ($('messages').scrollTop = $('messages').scrollHeight));
}
function displayTurn(turn) {
  let node = $('turn-' + turn.id);
  if (!node) {
    node = document.createElement('article');
    node.className = 'turn';
    node.id = 'turn-' + turn.id;
    $('turns').append(node);
  }
  const expanded = node.querySelector('details')?.open;
  const running = turn.status === 'running';
  const actions = turn.activityLog || [];
  const alias = turn.generator || turn.model;
  const usage = turn.usage?.total_tokens;
  const links = (turn.sources || [])
    .filter((s) => /^https?:\/\//.test(s.url))
    .map((s) => `<li><a href="${esc(s.url)}">${esc(s.title || s.url)}</a></li>`);
  node.innerHTML = `<div class="ask">${esc(turn.text)}${turn.attachments.length ? '<small>' + esc(turn.attachments.join(' · ')) + '</small>' : ''}</div>
    <div class="turnHead"><img src="logo.svg" alt="">${esc(alias ? fmt(alias) : 'France Student')}<time>${usage ? esc(usage) + ' jetons · ' : ''}${new Date(turn.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</time></div>
    ${actions.length ? '<details ' + (expanded ? 'open' : '') + '><summary>' + actions.length + ' actions</summary>' + actions.map((a) => '<small>' + esc(a.label) + '</small>').join('') + '</details>' : ''}
    ${!running && extractHTML(turn.response) ? button('art', 'Ouvrir l’aperçu HTML', 'Play', 'primary', turn.id) + '<details><summary>Voir la réponse et le code</summary><div class="answer">' + md.render(turn.response) + '</div></details>' : '<div class="answer">' + md.render(turn.response || '') + '</div>'}
    ${running ? '<div class="activity">' + icon('LoaderCircle') + esc(turn.phase || 'En attente') + '</div>' : ''}
    ${(turn.images || []).map((i) => '<div class="picture" data-image="' + esc(i.id) + '">' + button('loadImage', 'Afficher l’image', 'Image', '', i.id) + '</div>').join('')}
    ${turn.files.map((f) => '<small>✓ ' + esc(f.path) + ' · +' + esc(f.added) + ' −' + esc(f.removed) + '</small>').join('')}
    ${turn.error ? '<p class="error">' + esc(turn.error) + '</p>' : ''}
    ${links.length ? '<details><summary>Sources</summary><ul>' + links.join('') + '</ul></details>' : ''}
    ${!running ? '<div class="inline">' + (turn.response ? button('copy', 'Copier', 'Copy', '', turn.id) : '') + button('reuse', 'Reprendre la demande', 'RefreshCw', '', turn.id) + '</div>' : ''}`;
  if (!running && state.online)
    node.querySelectorAll('.picture').forEach((el) => loadImage(el, el.dataset.image).catch(() => {}));
}
async function loadImage(el, id) {
  const src = await request('image', id);
  const img = document.createElement('img');
  img.className = 'generated';
  img.alt = 'Image générée';
  img.src = src;
  el.replaceChildren(img);
  el.insertAdjacentHTML('beforeend', button('saveImage', 'Enregistrer', 'Download', '', id));
}

function settings() {
  show(
    'Réglages',
    `<h3>Thème</h3>${options(
      'theme',
      [
        ['fs', 'Bleu FS'],
        ['slate', 'Ardoise'],
        ['black', 'Noir'],
      ],
      localStorage.theme || 'fs',
    )}
    <h3>Mode Glass</h3>${options(
      'glass',
      [
        ['off', 'Désactivé'],
        ['subtle', 'Subtil'],
        ['intense', 'Intense'],
      ],
      localStorage.glass || 'off',
    )}
    <h3>Animations</h3>${options(
      'motion',
      [
        ['off', 'Aucune'],
        ['on', 'Fluides'],
      ],
      localStorage.motion || 'on',
    )}
    <div class="row"><h3>Réserve France Student</h3><span id="percent">${state.cutoff} %</span></div>
    <input id="cutoff" aria-label="Réserve" type="range" min="0" max="90" value="${state.cutoff}">
    <p>En dessous de ce niveau, le routage privilégie les modèles hors quota disponibles.</p>
    <div class="row">${button('account', 'Compte France Student', 'UserRound')}<small>FS One · 0.1.0</small></div>`,
  );
  $('cutoff').oninput = (e) => ($('percent').textContent = e.target.value + ' %');
  $('cutoff').onchange = async (e) => {
    try {
      state.cutoff = await request('cutoff', Number(e.target.value));
    } catch (err) {
      notice(err.message);
    }
  };
}
function account() {
  show(
    'Compte France Student',
    state.online
      ? `<p>Compte connecté · ${state.models.length} modèles de discussion.</p><p>${state.remembered ? 'Votre clé est chiffrée avec votre profil Windows.' : 'La clé sera oubliée à la fermeture.'}</p><div class="row">${button('refresh', 'Actualiser', 'RefreshCw')}${button('disconnect', 'Déconnexion', '', 'danger')}</div>`
      : `<p>Utilisez votre clé API France Student. La connexion à FS One est indépendante de celle de l’extension.</p>
    <form id="auth"><input type="password" id="key" autocomplete="off" placeholder="Clé API France Student" aria-label="Clé API" required>
    <div class="row"><a href="https://ia.francestudent.org/">France Student ↗</a><button type="submit" class="primary">Se connecter ${icon('ArrowRight')}</button></div></form>
    ${state.remembered ? button('refresh', 'Réessayer avec la clé enregistrée', 'RefreshCw') + button('disconnect', 'Oublier la clé', '', 'danger') : ''}
    <small>Votre clé reste chiffrée sur cet ordinateur si le stockage sécurisé est disponible. Les demandes et les fichiers joints sont envoyés à France Student. La génération d’images peut changer le modèle d’image du compte.</small>`,
  );
  if ($('auth')) {
    $('key').focus();
    $('auth').onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button');
      btn.disabled = true;
      btn.textContent = 'Connexion…';
      try {
        Object.assign(state, await request('connect', $('key').value));
        modal.close();
        toolbar();
        notice('Compte connecté. Vous pouvez envoyer votre demande.');
        $('prompt').focus();
      } catch (err) {
        notice(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Se connecter';
      }
    };
  }
}
function models() {
  const image = mode === 'image';
  show(
    image ? 'Modèles d’image' : 'Modèles de discussion',
    `<p>${(image ? state.imageLive : state.live) ? 'Catalogue France Student' : 'Catalogue indicatif · connectez-vous pour vérifier les disponibilités.'}</p>
    <input id="filter" type="search" placeholder="Rechercher un modèle…" aria-label="Rechercher un modèle">
    <div class="list" id="choices"></div>`,
  );
  const items = image ? state.images : state.models;
  function refresh() {
    const q = $('filter').value.toLowerCase();
    const results = items.filter((m) => [m.id, m.name, m.provider].join(' ').toLowerCase().includes(q));
    $('choices').innerHTML =
      [{ id: '', name: 'Automatique' }, ...results]
        .map((m) => {
          const selected = m.id === selection();
          const detail = m.id
            ? m.free
              ? 'Hors quota'
              : { heavy: 'Fort', medium: 'Équilibré', light: 'Léger' }[m.tier] || 'France Student'
            : 'Selon la demande et le budget';
          return button(
            'model',
            '<span>' +
              esc(m.id ? fmt(m.id) : m.name) +
              '<small>' +
              esc(detail) +
              '</small></span>' +
              (selected ? icon('Check') : ''),
            m.id ? (image ? 'Image' : 'Layers3') : 'WandSparkles',
            selected ? 'selected' : '',
            m.id,
          );
        })
        .join('') + (results.length ? '' : '<p>Aucun modèle trouvé.</p>');
  }
  $('filter').oninput = refresh;
  refresh();
  $('filter').focus();
}
function folder() {
  show(
    'Projet local',
    `<p>${esc(state.workspace)}</p><p>Le mode Lecture seule autorise la consultation des fichiers dans ce dossier. Le mode Édition permet aussi de les modifier. Le contenu consulté peut être envoyé à France Student.</p>
    <div class="list">${button('project', 'Travailler sur ce projet', 'FolderCode') + button('showFolder', 'Afficher dans l’Explorateur', 'FolderOpen') + button('restore', 'Points de restauration', 'History') + button('choose', 'Changer de dossier', 'FolderClosed') + button('leave', 'Fermer le projet', 'X')}</div>`,
  );
}
async function checkpoints() {
  const items = await request('checkpoints');
  show(
    'Points de restauration',
    '<p>Les huit derniers points du projet sont conservés sur ce PC. Les dossiers de dépendances, les liens et certains fichiers sensibles sont exclus.</p><div class="list">' +
      (items.length
        ? items
            .map((p) =>
              button(
                'preview',
                '<span>' +
                  esc(p.title) +
                  '<small>' +
                  new Date(p.at).toLocaleString('fr-FR') +
                  ' · ' +
                  p.fileCount +
                  ' fichiers</small></span>' +
                  icon('ChevronRight'),
                'Clock3',
                '',
                p.id,
              ),
            )
            .join('')
        : '<p>Aucun point pour le moment. Une sauvegarde sera créée avant chaque demande en mode Édition.</p>') +
      '</div>',
  );
}
let restorePreview;
async function preview(id) {
  const p = (restorePreview = await request('preview', id));
  show(
    'Vérifier la restauration',
    '<p>' +
      p.changes.length +
      ' changement(s) dans ' +
      esc(baseName(state.workspace)) +
      '</p>' +
      p.changes
        .map(
          (c) =>
            '<div class="row"><span>' +
            esc(c.path) +
            '</span><small>' +
            { restore: 'Rétablir', create: 'Recréer', remove: 'Supprimer' }[c.action] +
            '</small></div>',
        )
        .join('') +
      '<div class="row">' +
      button('restore', 'Retour', 'ArrowLeft') +
      (p.changes.length ? button('applyRestore', 'Confirmer la restauration', '', 'danger') : '') +
      '</div>',
  );
}
function start(modeName, id = '', resume = false) {
  drafts.set(threadId || mode, { text: $('prompt').value, attachments, web });
  lastThread.set(mode, threadId);
  mode = modeName;
  threadId = id;
  edit = false;
  const draft = resume ? drafts.get(threadId || mode) : null;
  attachments = draft?.attachments || [];
  web = draft?.web || false;
  $('prompt').value = draft?.text || '';
  if (mode === 'project') document.body.classList.remove('noAssistant');
  render();
  $('prompt').focus();
}
async function send() {
  if (sending) return;
  if (busy()) {
    if (busy().id !== threadId) start(busy().mode, busy().id, true);
    else await request('cancel', busy().id);
    return;
  }
  if (!$('prompt').value.trim()) {
    $('prompt').focus();
    return;
  }
  if (!state.online) return account();
  if (mode === 'project' && !state.workspace) return notice('Ouvrez un projet pour commencer.');
  if (current()?.root && current().root !== state.workspace)
    return notice('Rouvrez le dossier associé à cette discussion.');
  sending = true;
  toolbar();
  try {
    const origin = mode,
      originId = threadId;
    const t = await request('send', {
      thread: threadId,
      activePath: mode === 'project' ? ide.activePath() : '',
      text: $('prompt').value,
      attachments: attachments.map((a) => a.id),
      edit,
      mode,
      model: selection(),
      level,
      web: mode !== 'image' && web,
    });
    state.threads = [t, ...state.threads.filter((item) => item.id !== t.id)];
    drafts.delete(originId || origin);
    if (mode !== origin || threadId !== originId) {
      lastThread.set(origin, t.id);
      history();
      return;
    }
    threadId = t.id;
    attachments = [];
    $('prompt').value = '';
    render();
  } finally {
    sending = false;
    toolbar();
  }
}
async function action(b) {
  const { action: a, value: v } = b.dataset;
  if (b.dataset.mode) {
    const next = b.dataset.mode;
    if (next !== mode && !(next === 'image' && isArt())) start(next, lastThread.get(next) || '', true);
    return;
  }
  switch (a) {
    case 'format':
      if (mode !== v) start(v, lastThread.get(v) || '', true);
      break;
    case 'art':
      art(extractHTML(current().turns.find((t) => t.id === v).response), mode === 'clip');
      break;
    case 'openHistory':
      show(
        'Discussions',
        '<div class="list">' +
          (state.threads.map((t) => button('thread', esc(t.title), 'MessageSquare', '', t.id)).join('') ||
            'Aucune discussion.') +
          '</div>',
      );
      break;
    case 'new':
      start(mode);
      lastThread.delete(mode);
      break;
    case 'search':
      $('search').hidden = !$('search').hidden;
      $('search').value = '';
      history();
      if (!$('search').hidden) $('search').focus();
      break;
    case 'collapse':
      document.body.classList.toggle('collapsed');
      break;
    case 'thread':
      modal.close();
      start(state.threads.find((t) => t.id === v).mode, v, true);
      break;
    case 'close':
      modal.close();
      break;
    case 'remove':
      show(
        'Supprimer la discussion ?',
        '<p>Cette action efface la copie locale de cette discussion. Les fichiers du projet sont conservés.</p><div class="row">' +
          button('close', 'Annuler') +
          button('confirmRemove', 'Supprimer', 'Trash2', 'danger', v) +
          '</div>',
      );
      break;
    case 'confirmRemove':
      await request('remove', v);
      for (const [key, id] of lastThread) if (id === v) lastThread.delete(key);
      state.threads = state.threads.filter((t) => t.id !== v);
      modal.close();
      if (threadId === v) {
        threadId = '';
        start(mode);
      } else history();
      break;
    case 'models':
      models();
      break;
    case 'model':
      if (mode === 'image') imageModel = v;
      else model = v;
      modal.close();
      toolbar();
      $('prompt').focus();
      break;
    case 'auto':
    case 'level':
      level = Number(v) || 0;
      localStorage.level = level;
      if (mode === 'image') imageModel = '';
      else model = '';
      toolbar();
      break;
    case 'settings':
      settings();
      break;
    case 'theme':
    case 'motion':
    case 'glass':
      localStorage[a] = v;
      appearance();
      settings();
      break;
    case 'account':
      account();
      break;
    case 'refresh':
    case 'disconnect':
      Object.assign(state, await request(a));
      modal.close();
      toolbar();
      notice(a === 'refresh' ? 'Catalogue et budget actualisés.' : 'Compte déconnecté.');
      break;
    case 'idea': {
      if (['html', 'clip'].includes(mode) && v === '2') {
        art(await request('loadHTML'), mode === 'clip');
        break;
      }
      const example = ideas[mode][v][3];
      if (mode === 'chat' && v === '2') start('image');
      $('prompt').value = example;
      $('prompt').focus();
      break;
    }
    case 'folder':
      if (state.workspace) {
        folder();
        break;
      }
    case 'choose': {
      const next = await request('chooseFolder');
      if (next) {
        const draft = $('prompt').value;
        state.workspace = next;
        modal.close();
        lastThread.clear();
        start(mode === 'chat' ? 'chat' : 'project');
        $('prompt').value = draft;
        await ide.refresh(true);
      }
      break;
    }
    case 'project':
      modal.close();
      start('project');
      break;
    case 'leave':
      state.workspace = await request('closeFolder');
      modal.close();
      lastThread.clear();
      start('chat');
      await ide.refresh();
      break;
    case 'showFolder':
      await request('showFolder');
      break;
    case 'restore':
      await checkpoints();
      break;
    case 'preview':
      await preview(v);
      break;
    case 'applyRestore':
      await request('restore', { id: restorePreview.id, token: restorePreview.token });
      modal.close();
      await ide.refresh(true);
      notice('Projet restauré.');
      break;
    case 'read':
      edit = false;
      toolbar();
      break;
    case 'edit':
      if (!state.workspace) {
        notice('Choisissez d’abord le dossier.');
        break;
      }
      show(
        'Autoriser les modifications ?',
        '<p>France Student pourra lire et modifier les fichiers de ce dossier. Une sauvegarde précédera chaque demande. Les commandes système restent désactivées.</p><p>' +
          esc(state.workspace) +
          '</p><div class="row">' +
          button('close', 'Annuler') +
          button('allowEdit', 'Autoriser l’édition', 'Check', 'primary') +
          '</div>',
      );
      break;
    case 'allowEdit':
      edit = true;
      modal.close();
      toolbar();
      break;
    case 'web':
      web = !web;
      toolbar();
      break;
    case 'attach':
      attachments = [...attachments, ...(await request('attach'))].slice(0, 6);
      toolbar();
      break;
    case 'detach':
      attachments = attachments.filter((item) => item.id !== v);
      toolbar();
      break;
    case 'send':
      await send();
      break;
    case 'loadImage':
      await loadImage(b.parentElement, v);
      break;
    case 'saveImage':
      if (await request('saveImage', v)) notice('Image enregistrée.');
      break;
    case 'copy':
      await navigator.clipboard.writeText(current().turns.find((t) => t.id === v).response);
      notice('Réponse copiée.');
      break;
    case 'reuse':
      $('prompt').value = current().turns.find((t) => t.id === v).text;
      $('prompt').focus();
      break;
    case 'export':
      if (await request('export', threadId)) notice('Discussion exportée.');
      break;
    default:
      await ide.act(a, v, b);
  }
}
document.addEventListener('click', (e) => {
  const link = e.target.closest('a');
  if (link) {
    e.preventDefault();
    request('link', link.getAttribute('href')).catch((err) => notice(err.message));
    return;
  }
  const b = e.target.closest('[data-action],[data-mode]');
  if (b && state) action(b).catch((err) => notice(err.message));
});
modal.addEventListener('close', () => {
  $('content').replaceChildren();
});
$('search').oninput = history;
document.addEventListener('keydown', (e) => {
  if (modal.open || !state || e.isComposing) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    start(mode);
  }
  if (e.ctrlKey && e.key.toLowerCase() === 'k' && mode !== 'project') {
    e.preventDefault();
    document.body.classList.remove('collapsed');
    $('search').hidden = false;
    $('search').focus();
  }
  if (e.key === 'Enter' && !e.shiftKey && e.target === $('prompt')) {
    e.preventDefault();
    if (!busy()) send().catch((err) => notice(err.message));
  }
});
window.studio.listen((event, data) => {
  if (event === 'terminal' || event === 'shellExit') return ide.receive(event, data);
  if (event === 'notice') return notice(data);
  if (!state) return;
  if (event === 'catalog') {
    Object.assign(state, data);
    toolbar();
    return;
  }
  const thread = state.threads.find((t) => t.id === data.thread);
  if (!thread) return;
  const i = thread.turns.findIndex((turn) => turn.id === data.turn.id);
  if (i < 0) return;
  thread.turns[i] = data.turn;
  if (threadId === thread.id) {
    const box = $('messages'),
      follow = box.scrollHeight - box.scrollTop - box.clientHeight < 100;
    displayTurn(data.turn);
    if (follow) bottom();
  }
  if (data.turn.status !== 'running') {
    toolbar();
    history();
    if (data.turn.files.length) ide.refresh(true).catch((e) => notice(e.message));
  }
});
appearance();
waves();
request('snapshot')
  .then((data) => {
    state = data;
    render();
  })
  .catch((error) => notice(error.message));
