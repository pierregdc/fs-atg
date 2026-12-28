import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import * as fs from '../plugin/fs_core.mjs';
import {
  buildToolInstructions,
  createWorkspaceToolRunner,
  toolsForPermissionMode,
  recordToolActivity,
  clearReadCache,
} from '../plugin/tools_engine.mjs';
import {
  createProjectCheckpoint,
  acquireProjectMutation,
  listProjectCheckpoints,
  previewProjectRestore,
  restoreProjectCheckpoint,
} from '../plugin/project_checkpoints.mjs';
import { projectPath } from './workspace.mjs';
import { redactSecrets } from '../plugin/logger.mjs';

export const levels = [
  ['Auto', 'auto', 'auto'],
  ['Léger', 'standard', 'eco'],
  ['Standard', 'standard', 'auto'],
  ['Équilibré', 'deep', 'eco'],
  ['Élevé', 'deep', 'auto'],
  ['Expert', 'deep', 'quality'],
  ['Intensif', 'max', 'quality'],
];
export function friendly(error) {
  const message = String(error?.message ?? error);
  if (/401|403|unauthorized/i.test(message)) return 'Accès refusé. Vérifiez votre clé France Student.';
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(message))
    return 'France Student est inaccessible. Vérifiez la connexion Internet.';
  if (/timeout|timed out/i.test(message)) return 'France Student a mis trop de temps à répondre.';
  return redactSecrets(message).slice(0, 450);
}
export function read(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}
export function write(file, value) {
  writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}
export class Studio {
  constructor(folder, emit, engine = fs) {
    mkdirSync(folder, { recursive: true });
    this.fs = engine;
    this.emit = emit;
    this.file = join(folder, 'workspace.json');
    this.data = read(this.file, { threads: [], workspace: '', cutoff: 15 });
    this.key = '';
    this.jobs = new Map();
    for (const t of this.data.threads)
      for (const turn of t.turns) {
        if (turn.status === 'running') {
          turn.status = 'cancelled';
          turn.error = 'Interrompu à la fermeture de l’application.';
        }
      }
  }
  save() {
    write(this.file, this.data);
  }
  state(key = this.key) {
    return {
      ...fs.DEFAULT_STATE,
      _ephemeral: true,
      apiKey: key,
      credentialVersion: 'desktop',
      permissionMode: 'plan',
      cutoffPercent: this.data.cutoff,
      reasoningEffort: 'auto',
      routingProfile: 'auto',
      autoUpdate: false,
      computerUseEnabled: false,
      showReasoning: false,
    };
  }
  catalog() {
    const bundle = this.bundle || fs.defaultModelsBundle();
    const rows = fs.enrichModelsCatalog(bundle.ids, bundle.metaMap || new Map(), this.state(), [], {
      persist: false,
    });
    return {
      models: rows.map(({ id, name, provider, tier }) => ({
        id,
        name,
        provider,
        tier,
        free: fs.isQuotaExemptModel(id),
      })),
      images: (this.images || fs.DEFAULT_IMAGE_MODELS).map(({ id, name, tier }) => ({ id, name, tier })),
      live: !!this.bundle,
      quota: this.quota?.remainingPct ?? null,
      online: !!this.key,
      imageLive: this.imageLive,
      levels: levels.map((l) => l[0]),
    };
  }
  snapshot() {
    return { ...this.catalog(), ...this.data };
  }
  idle() {
    if (this.jobs.size) throw new Error('Attendez la fin de la réponse ou interrompez-la.');
  }
  async connect(key) {
    this.idle();
    if (!key) throw new Error('Saisissez une clé France Student.');
    const state = this.state(key);
    const [quota, bundle, imageData] = await Promise.all([
      this.fs.fetchQuotaSnapshot(state),
      this.fs.fetchAgentsAndModels(state),
      this.fs.fetchImageGenerationModels(state, { force: true }).catch(() => null),
    ]);
    if (!bundle.available || !bundle.ids.length) throw new Error('Aucun modèle disponible pour ce compte.');
    Object.assign(this, {
      key,
      quota,
      bundle,
      images: imageData?.models,
      imageLive: imageData?.source === 'swagger-openapi',
      updated: Date.now(),
    });
    return this.catalog();
  }
  disconnect() {
    this.idle();
    Object.assign(this, { key: '', quota: null, bundle: null, images: null, imageLive: false });
    for (const t of this.data.threads) for (const turn of t.turns) delete turn.chatId;
    this.save();
    return this.catalog();
  }
  thread(id) {
    const t = this.data.threads.find((item) => item.id === id);
    if (!t) throw new Error('Discussion introuvable.');
    return t;
  }
  remove(id) {
    if (this.jobs.has(id)) throw new Error('Interrompez la demande avant de supprimer la discussion.');
    this.data.threads = this.data.threads.filter((t) => t.id !== id);
    this.save();
  }
  setWorkspace(root) {
    this.idle();
    clearReadCache();
    this.data.workspace = root;
    this.save();
    return root;
  }
  async checkpoints() {
    return this.data.workspace ? listProjectCheckpoints(this.data.workspace) : [];
  }
  async preview(id) {
    this.idle();
    return previewProjectRestore(this.data.workspace, id);
  }
  async restore({ id, token }) {
    this.idle();
    const result = await restoreProjectCheckpoint(this.data.workspace, id, token);
    clearReadCache();
    return result;
  }
  async image(id) {
    const item = this.data.threads
      .flatMap((t) => t.turns)
      .flatMap((turn) => turn.images || [])
      .find((i) => i.id === id);
    if (!item || !this.key) throw new Error('Connectez-vous pour récupérer cette image.');
    const result = await this.fs.downloadGeneratedImage(this.state(), item.chatId, item.messageId, id, {
      signal: AbortSignal.timeout(30000),
    });
    if (!/^image\/(?:png|jpeg|webp|gif|avif)$/.test(result.contentType) || result.bytes > 20 * 1024 * 1024)
      throw new Error('Format d’image non pris en charge.');
    return result;
  }
  send(input, paths = []) {
    const text = String(input.text || '').trim();
    if (!this.key) throw new Error('Connectez votre compte France Student.');
    if (!text || text.length > 60000)
      throw new Error('La demande doit contenir entre 1 et 60 000 caractères.');
    const image = input.mode === 'image';
    const project = input.mode === 'project';
    const root = project || input.mode === 'chat' ? this.data.workspace : '';
    if (project && !root) throw new Error('Choisissez un dossier.');
    if (
      input.model &&
      !(image ? this.images || fs.DEFAULT_IMAGE_MODELS : this.bundle.ids).some(
        (m) => (m.id || m) === input.model,
      )
    )
      throw new Error('Actualisez la liste des modèles.');
    const t = input.thread
      ? this.thread(input.thread)
      : { id: randomUUID(), title: text.split('\n')[0].slice(0, 90), mode: input.mode, root, turns: [] };
    if (t.mode !== input.mode || t.root !== root)
      throw new Error('Le contexte a changé. Ouvrez une nouvelle discussion.');
    this.idle();
    const controller = new AbortController();
    const turn = {
      id: randomUUID(),
      text,
      response: '',
      status: 'running',
      at: Date.now(),
      activityLog: [],
      files: [],
      images: [],
      activePath: project ? String(input.activePath || '').slice(0, 512) : '',
      attachments: paths.map((p) => basename(p)),
      level: levels[input.level] ? Number(input.level) : 0,
      web: !!input.web,
      edit: !!root && input.edit === true,
      requested: input.model || '',
    };
    t.turns.push(turn);
    this.data.threads = [t, ...this.data.threads.filter((item) => item !== t)];
    this.save();
    this.jobs.set(t.id, controller);
    setImmediate(() => this.run(t, turn, paths, controller));
    return t;
  }
  async run(t, turn, paths, controller) {
    const { signal } = controller;
    const image = t.mode === 'image';
    const permissionMode = turn.edit ? 'acceptEdits' : 'plan';
    const executionMode = turn.edit ? 'apply' : t.root ? 'plan' : 'generate';
    let release, timer, runner;
    const update = () => this.emit('turn', { thread: t.id, turn });
    const stage = (name) => {
      turn.phase = name;
      update();
    };
    try {
      stage('Choix du modèle');
      const [, reasoningEffort, routingProfile] = levels[turn.level];
      const state = {
        ...this.state(),
        reasoningEffort,
        routingProfile,
        permissionMode,
        imageModelPreference: (image && turn.requested) || 'auto',
      };
      if (!this.quota?.at || Date.now() - this.quota.at > 20000)
        this.quota = await this.fs.fetchQuotaSnapshot(state);
      if (Date.now() - this.updated > 600000) {
        const bundle = await this.fs.fetchAgentsAndModels(state);
        if (bundle.available) {
          this.bundle = bundle;
          this.updated = Date.now();
          this.emit('catalog', this.catalog());
        }
      }
      signal.throwIfAborted();
      const { ids: all, agentMap, metaMap } = this.bundle;
      const suitable = (id) =>
        (!t.root || fs.modelSupportsClientTools(id)) &&
        ((!t.root && !image && !paths.length) || agentMap.has(id));
      const ids = all.filter(suitable);
      if (!ids.length || (!image && turn.requested && !ids.includes(turn.requested)))
        throw new Error('Choisissez un modèle compatible avec les outils de cette demande.');
      if (t.root) await projectPath(t.root);
      const art = t.mode === 'html' || t.mode === 'clip';
      const brief = art
        ? 'Crée un unique document HTML autonome au format 16:9 (1280 × 720), plein écran, sans marges. Utilise uniquement CSS, SVG ou Canvas et JS intégrés. Aucun accès réseau, lien externe, dépendance ni commande. Renvoie le code complet dans un seul bloc HTML. ' +
          (t.mode === 'clip'
            ? 'Animation fluide de 6 secondes en boucle automatique dès le chargement, sans interface ni audio. '
            : 'Illustration fixe prête pour export PNG. ') +
          'Sujet : '
        : '';
      const task = image ? 'Génère cette image : ' + turn.text : brief + turn.text;
      const route = this.fs.pickModel(task, ids, state, (!image && turn.requested) || undefined, {
        metaMap,
        imageModels: this.images || fs.DEFAULT_IMAGE_MODELS,
        workspaceRoot: t.root,
        useClientTools: !!t.root,
        hasImages: paths.some((p) => /\.(jpe?g|png|webp)$/i.test(p)),
        canvasMode: 'off',
        webSearchMode: turn.web ? 'on' : 'off',
        imageGenMode: image ? 'on' : 'off',
        quotaRemainingPct: this.quota.remainingPct,
        cutoffPercent: this.data.cutoff,
      });
      if (route.needsApproval)
        throw new Error('Ce modèle nécessite une autorisation. Choisissez un autre modèle.');
      turn.model = route.model;
      turn.generator = image ? turn.requested || route.imageGenerationModel : '';
      const clientTools = t.root ? toolsForPermissionMode(permissionMode, executionMode) : [];
      if (!suitable(route.model))
        throw new Error('Ce modèle ne peut pas accéder au projet. Choisissez un modèle compatible.');
      const maxToolTurns = fs.computeAdaptiveToolTurns({
        reasoningEffort: route.reasoningEffort || reasoningEffort,
        routingProfile,
        executionMode,
        promptText: task,
        model: turn.model,
      });
      if (t.root) {
        clearReadCache();
        if (turn.edit) {
          stage('Sauvegarde du projet');
          release = await acquireProjectMutation(t.root, { signal });
          turn.checkpoint = await createProjectCheckpoint(t.root, {
            jobId: turn.id,
            title: turn.text.slice(0, 80),
          });
        }
        runner = createWorkspaceToolRunner({
          workspaceRoot: t.root,
          permissionMode,
          jobId: turn.id,
          onMutation: (files) => {
            turn.files = files;
            update();
          },
        });
      }
      const fileIds = [];
      for (const path of paths) {
        signal.throwIfAborted();
        stage('Envoi de ' + basename(path));
        fileIds.push(await this.fs.uploadFileToFs(state, path, { signal }));
      }
      signal.throwIfAborted();
      const previous = t.turns.filter((it) => it.status === 'done');
      const last = previous.at(-1);
      const chatId =
        !image && last?.model === route.model && last.edit === turn.edit ? last.chatId : undefined;
      const context =
        !chatId && !image && last
          ? previous
              .slice(-3)
              .map((it) => 'Utilisateur : ' + it.text + '\nRéponse : ' + it.response)
              .join('\n')
              .slice(-6500) + '\n\nNouvelle demande : '
          : '';
      stage(image ? 'Création de l’image' : 'Préparation de la réponse');
      const result = await this.fs.streamGenerationWithRefusalFallback({
        state,
        model: route.model,
        agentMap,
        availableModels: ids.filter(suitable),
        chatId,
        preserveChat: !!chatId,
        fallbackChain: route.fallbackChain?.filter(suitable),
        mistralFallbackChain: route.mistralFallbackChain?.filter(suitable),
        quotaBypass: route.quotaBypass,
        quotaRemainingPct: this.quota.remainingPct,
        prompt:
          context +
          (route.prompt || task) +
          (turn.activePath
            ? '\nFichier ouvert dans l’éditeur (chemin relatif) : ' + JSON.stringify(turn.activePath)
            : ''),
        fileIds,
        enableWebSearch: turn.web,
        enableImageGen: image ? true : undefined,
        imageGenerationModel: turn.generator || undefined,
        requireImageModel: image,
        syncReasoning: false,
        reasoningEffort: route.reasoningEffort || reasoningEffort,
        clientTools,
        maxToolTurns,
        signal,
        instructions: t.root
          ? buildToolInstructions({ clientTools, workspaceRoot: t.root, maxToolTurns })
          : 'Réponds dans la langue de la demande. Utilise Markdown lorsque cela facilite la lecture.',
        executeToolCall: runner
          ? async (call) => {
              signal.throwIfAborted();
              return runner.execute(call);
            }
          : null,
        onToolCall: ({ name, args }) => {
          recordToolActivity(turn, name, args);
          stage(turn.activityLog.at(-1)?.label || 'Analyse du dossier');
        },
        onWebSearch: ({ status }) =>
          stage(status === 'completed' ? 'Recherche terminée' : 'Recherche sur le Web'),
        onRetry: ({ to }) => {
          turn.response = '';
          turn.model = to;
          stage('Changement de modèle');
        },
        onText: (delta) => {
          turn.response += delta;
          turn.phase = 'Rédaction';
          timer ??= setTimeout(() => {
            timer = null;
            update();
          }, 65);
        },
      });
      signal.throwIfAborted();
      turn.response = result.text || turn.response;
      turn.model = result.model || route.model;
      turn.images = (result.generatedImages || [])
        .filter((i) => i.id && i.messageId)
        .map((i) => ({ id: i.id, chatId: i.chatId || result.chatId, messageId: i.messageId }));
      turn.sources = (result.webSearchSources || []).slice(0, 15);
      turn.usage = result.usage;
      if (image && !turn.images.length)
        throw new Error('Aucune image récupérable dans la réponse. Vérifiez le modèle et le budget image.');
      if (result.toolLimitReached) throw new Error(result.nextHint);
      if (!turn.response && !turn.images.length && !turn.files.length)
        throw new Error('Le modèle n’a renvoyé aucun contenu.');
      turn.chatId = result.chatId;
      turn.status = 'done';
    } catch (error) {
      turn.status = signal.aborted ? 'cancelled' : 'error';
      turn.error = signal.aborted ? 'Demande interrompue.' : friendly(error);
    } finally {
      clearTimeout(timer);
      try {
        await release?.();
      } catch {
        turn.error = 'Le verrou du projet n’a pas pu être libéré.';
      }
      this.jobs.delete(t.id);
      turn.ended = Date.now();
      turn.phase = '';
      try {
        this.save();
      } catch {
        turn.error = 'Enregistrement local impossible. Copiez votre réponse.';
      }
      update();
      const key = this.key;
      this.fs
        .fetchQuotaSnapshot(this.state())
        .then((q) => {
          if (key === this.key) {
            this.quota = q;
            this.emit('catalog', this.catalog());
          }
        })
        .catch(() => {});
    }
  }
}
