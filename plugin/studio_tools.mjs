/**
 * studio_tools.mjs — Suite native Studio & Création (11 moteurs) pour France Student [ATG].
 *
 * Zéro dépendance npm externe :
 * - Détection locale fiable (PATH, %LOCALAPPDATA%\fs-atg\bin, ~/.local/bin, ~/.cargo/bin, Program Files, npm global).
 * - Exécution sécurisée via `execFile` (aucune injection shell), résolution directe des exécutables natifs Windows.
 * - Garde-fou `permissionMode === 'plan'` sur toute action d'écriture, de rendu, de modification navigateur ou d'installation.
 * - Replis natifs immédiats sans binaire externe :
 *     - `hyperframes` → délègue directement à `media_tools.mjs` (déjà intégré).
 *     - `officecli`   → lecture `.docx`/`.xlsx`/`.pptx`/`.pdf`/`.csv` via `doc_tools.mjs`.
 *     - `openkatana`  → info/coupe vidéo via `media_tools.mjs` (FFmpeg).
 *     - `agentdraw`   → création/validation directe de tableaux `.agentdraw.json`.
 *     - `wasd-engine` → parsing natif de `project.godot`.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { executeDocRead } from './doc_tools.mjs';
import { executeMediaAction } from './media_tools.mjs';
import { logEvent } from './logger.mjs';
import { assertSafeProcessArgs, resolveCmdExecution } from './process_runner.mjs';

const execFileAsync = promisify(execFile);

export const STUDIO_BIN_DIR = process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'fs-atg', 'bin')
  : join(homedir(), '.local', 'share', 'fs-atg', 'bin');

export const STUDIO_IDS = Object.freeze([
  'sculta',
  'openpencil',
  'officecli',
  'hyperframes',
  'agentcad',
  'clipen',
  'agentdraw',
  'wasd-engine',
  'openkatana',
  'agent-browser',
  'jolteon',
]);

export const STUDIO_REGISTRY = Object.freeze({
  sculta: Object.freeze({
    id: 'sculta',
    name: 'Sculta 3D',
    role: 'Modélisation 3D / B-rep CAD (alternative légère à Blender)',
    repo: 'https://github.com/wrong-nebula/sculta',
    priority: 5,
    binaries: ['sculta', 'sculta-3d'],
    mcpBinaries: ['sculta-mcp', 'sculta-3d-mcp'],
    npmPackage: 'sculta-3d',
    npmBin: 'sculta-3d',
    npmMcpBin: 'sculta-mcp',
    releaseZipWin: 'https://github.com/wrong-nebula/sculta/releases/latest/download/sculta-windows-x86_64.zip',
    installHint: 'npm install -g sculta-3d  (ou release sculta-windows-x86_64.zip)',
    mcpSpec: (ws = '.') => ({
      command: 'npx',
      args: ['-y', '-p', 'sculta-3d', 'sculta-mcp', '--root', ws || '.'],
    }),
  }),
  openpencil: Object.freeze({
    id: 'openpencil',
    name: 'OpenPencil',
    role: 'Éditeur Figma-like IA, maquettes et design systems éditables',
    repo: 'https://github.com/open-pencil/open-pencil',
    priority: 5,
    binaries: ['openpencil'],
    mcpBinaries: ['openpencil-mcp'],
    npmPackage: '@open-pencil/cli',
    npmBin: '@open-pencil/cli',
    npmMcpPackage: '@open-pencil/mcp',
    npmMcpBin: 'openpencil-mcp',
    installHint: 'npm install -g @open-pencil/cli @open-pencil/mcp',
    mcpSpec: () => ({
      command: 'npx',
      args: ['-y', '@open-pencil/mcp'],
    }),
  }),
  officecli: Object.freeze({
    id: 'officecli',
    name: 'OfficeCLI',
    role: 'Word (.docx), Excel (.xlsx) et PowerPoint (.pptx) pilotables par IA',
    repo: 'https://github.com/iOfficeAI/OfficeCLI',
    priority: 5,
    binaries: ['officecli'],
    mcpBinaries: ['officecli'],
    npmPackage: '@officecli/officecli',
    npmBin: '@officecli/officecli',
    releaseExeWin: 'https://github.com/iOfficeAI/OfficeCLI/releases/latest/download/officecli-win-x64.exe',
    installHint: 'npm install -g @officecli/officecli  (ou officecli-win-x64.exe)',
    mcpSpec: (ws = '.') => ({
      command: 'npx',
      args: ['-y', '@officecli/officecli', 'mcp'],
      cwd: ws || '.',
      ...(process.platform === 'win32' ? { env: { NODE_OPTIONS: '--use-system-ca' } } : {}),
    }),
    nativeFallback: 'doc_tools.mjs (lecture .docx/.xlsx/.pptx/.pdf/.csv)',
  }),
  hyperframes: Object.freeze({
    id: 'hyperframes',
    name: 'HyperFrames',
    role: 'Montage vidéo et motion design HTML → MP4 (déjà intégré dans FS-ATG)',
    repo: 'https://github.com/heygen-com/hyperframes',
    priority: 5,
    binaries: ['hyperframes'],
    mcpBinaries: [],
    npmPackage: 'hyperframes',
    npmBin: 'hyperframes',
    installHint: 'Déjà intégré via fs_mcp_hub / npx -y hyperframes (requiert Node 22+ et FFmpeg)',
    mcpSpec: null,
    nativeFallback: 'media_tools.mjs (canvas_to_hyperframes, hyperframes init/render/normalize-audio)',
  }),
  agentcad: Object.freeze({
    id: 'agentcad',
    name: 'AgentCAD',
    role: 'CAO mécanique paramétrique (build123d / CadQuery, STEP et STL)',
    repo: 'https://github.com/jdilla1277/agentcad',
    priority: 4,
    binaries: ['agentcad'],
    mcpBinaries: ['agentcad'],
    pipPackage: 'agentcad[mcp]',
    installHint: 'uv pip install "agentcad[mcp]"  (Python 3.10–3.12)',
    mcpSpec: (ws = '.', pythonPath = '') => ({
      command: resolveAgentCadPython(ws, pythonPath),
      args: ['-m', 'agentcad.mcp'],
      cwd: ws || '.',
    }),
  }),
  clipen: Object.freeze({
    id: 'clipen',
    name: 'Clipen',
    role: 'Dessin vectoriel 2D / SVG / .ai / trace PNG (alternative Illustrator)',
    repo: 'https://github.com/wrong-nebula/clipen',
    priority: 4,
    binaries: ['clipen'],
    mcpBinaries: ['clipen'],
    npmPublished: false,
    releaseZipWin: 'https://github.com/wrong-nebula/clipen/releases/latest/download/clipen-windows-x86_64.zip',
    installHint: 'Release clipen-windows-x86_64.zip (v0.6.0) ou cargo build --release depuis github.com/wrong-nebula/clipen',
    mcpSpec: () => ({
      command: 'clipen',
      args: ['mcp'],
    }),
  }),
  agentdraw: Object.freeze({
    id: 'agentdraw',
    name: 'AgentDraw',
    role: 'Schémas et tableaux blancs éditables (.agentdraw.json, 44 thèmes)',
    repo: 'https://github.com/agentdraw/agentdraw',
    priority: 4,
    binaries: ['agentdraw'],
    mcpBinaries: [],
    npmPackage: '@aidraw/agentdraw',
    npmBin: '@aidraw/agentdraw',
    installHint: 'npm install -g @aidraw/agentdraw  (ou npx -y @aidraw/agentdraw)',
    mcpSpec: null,
    nativeFallback: 'Création/validation native de fichiers .agentdraw.json',
  }),
  'wasd-engine': Object.freeze({
    id: 'wasd-engine',
    name: 'WASD Engine',
    role: 'Création et test de jeux avec Godot 4 & harnais IA desktop',
    repo: 'https://github.com/WASDEngine/WASD-Engine',
    priority: 4,
    binaries: ['godot', 'godot4', 'Godot_v4'],
    mcpBinaries: [],
    releaseExeWin: 'https://github.com/WASDEngine/WASD-Engine/releases/latest',
    installHint: 'Installe WASD Engine (release desktop Windows) + Godot 4 dans PATH (pour exécution headless)',
    note: 'Le dépôt GitHub main de WASDEngine/WASD-Engine héberge actuellement la base DeepSeek Harness ; l’exécutable desktop est publié dans Releases. Le serveur MCP proposé (@coding-solo/godot-mcp) est un projet tiers sous licence MIT, non publié par WASDEngine/WASD-Engine.',
    mcpSpec: (godotPath = 'godot') => ({
      command: 'npx',
      args: ['-y', '@coding-solo/godot-mcp'],
      env: { GODOT_PATH: godotPath },
      thirdParty: true,
      note: 'Serveur MCP tiers sous licence MIT (@coding-solo/godot-mcp), non publié par WASDEngine/WASD-Engine.',
    }),
    nativeFallback: 'Lecture native de project.godot',
  }),
  openkatana: Object.freeze({
    id: 'openkatana',
    name: 'OpenKatana',
    role: 'Montage de vraies vidéos avec timeline, Studio et MCP',
    repo: 'https://github.com/rk0neki/OpenKatana',
    priority: 4,
    binaries: ['openkatana'],
    mcpBinaries: ['openkatana'],
    installHint: 'git clone https://github.com/rk0neki/OpenKatana.git && python scripts/setup.py  (Python 3.11+ & FFmpeg)',
    mcpSpec: (ws = '.') => ({
      command: 'python',
      args: ['-m', 'openkatana', 'mcp', '--workspace', ws || '.'],
    }),
    nativeFallback: 'media_tools.mjs (video_info / video_edit via FFmpeg)',
  }),
  'agent-browser': Object.freeze({
    id: 'agent-browser',
    name: 'Agent Browser',
    role: 'Navigation web optimisée agents (arbre d’accessibilité @e1, CLI & MCP)',
    repo: 'https://github.com/vercel-labs/agent-browser',
    priority: 4,
    binaries: ['agent-browser'],
    mcpBinaries: ['agent-browser'],
    npmPackage: 'agent-browser',
    npmBin: 'agent-browser',
    installHint: 'npm install -g agent-browser',
    mcpSpec: () => ({
      command: 'agent-browser',
      args: ['mcp'],
    }),
  }),
  jolteon: Object.freeze({
    id: 'jolteon',
    name: 'Jolteon',
    role: 'Rendu 3D headless, éclairage, matériaux OpenPBR & path tracing CPU/Vulkan',
    repo: 'https://github.com/wrong-nebula/jolteon',
    priority: 4,
    binaries: ['jolteon'],
    mcpBinaries: ['jolteon-mcp'],
    npmPublished: false,
    installHint: 'git clone https://github.com/wrong-nebula/jolteon.git && cargo build --release --bin jolteon --bin jolteon-mcp  (--features gpu pour Vulkan)',
    mcpSpec: () => ({
      command: 'jolteon-mcp',
      args: [],
    }),
  }),
});

export const STUDIO_NATIVE_TOOLS = Object.freeze({
  sculta: [
    {
      name: 'sculta_status',
      description: 'Détecte Sculta (binaire natif, npx sculta-3d, sculta-mcp) et retourne les instructions d’installation.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'sculta_eval',
      description: 'Exécute un script Sculta-Pipe (3D B-rep, CSG, bevel, shell) vers .glb/.stl/.step/.3mf/.png.',
      inputSchema: {
        type: 'object',
        required: ['script'],
        properties: {
          script: { type: 'string' },
          outPath: { type: 'string' },
          renderPath: { type: 'string' },
          strict: { type: 'boolean' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'sculta_mcp_config',
      description: 'Retourne la configuration MCP stdio Sculta prête pour un projet.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
  ],
  openpencil: [
    {
      name: 'openpencil_status',
      description: 'Détecte OpenPencil CLI (@open-pencil/cli), MCP (@open-pencil/mcp) et l’application desktop.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'openpencil_cli',
      description: 'Lance une commande @open-pencil/cli (eval, export, info, --help) sur un fichier .fig/.op.',
      inputSchema: {
        type: 'object',
        required: ['subArgs'],
        properties: {
          subArgs: { type: 'array', items: { type: 'string' } },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'openpencil_mcp_config',
      description: 'Retourne la configuration MCP stdio OpenPencil (@open-pencil/mcp).',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
  officecli: [
    {
      name: 'officecli_status',
      description: 'Détecte OfficeCLI (binaire natif ou @officecli/officecli) et le repli natif doc_tools.mjs.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'officecli_read',
      description: 'Lit un fichier .docx/.xlsx/.pptx/.pdf/.csv (via OfficeCLI si dispo, sinon repli natif doc_tools.mjs).',
      inputSchema: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string' },
          maxChars: { type: 'number' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'officecli_run',
      description: 'Exécute une commande OfficeCLI (create, add, set, get, view, dump, batch, validate) en gérant le code sortie 2 (enveloppe JSON).',
      inputSchema: {
        type: 'object',
        required: ['subArgs'],
        properties: {
          subArgs: { type: 'array', items: { type: 'string' } },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'officecli_mcp_config',
      description: 'Retourne la configuration MCP stdio OfficeCLI.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
  ],
  hyperframes: [
    {
      name: 'hyperframes_status',
      description: 'Vérifie les prérequis HyperFrames (Node 22+, npx, FFmpeg, Edge/Chrome SVG) via media_tools.mjs.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'hyperframes_run',
      description: 'Pilote HyperFrames (init, render, normalize-audio) via media_tools.mjs.',
      inputSchema: {
        type: 'object',
        properties: {
          subAction: { type: 'string', enum: ['init', 'render', 'normalize-audio'] },
          projectDir: { type: 'string' },
          inputPath: { type: 'string' },
          outputPath: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'canvas_to_hyperframes',
      description: 'Convertit du HTML/Canvas en projet HyperFrames prêt au rendu MP4 (index.html + hyperframes.json).',
      inputSchema: {
        type: 'object',
        properties: {
          html: { type: 'string' },
          inputPath: { type: 'string' },
          title: { type: 'string' },
          projectDir: { type: 'string' },
          duration: { type: 'number' },
          fps: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
  ],
  agentcad: [
    {
      name: 'agentcad_status',
      description: 'Détecte AgentCAD (PATH, .venv, uv, Python 3.10–3.12) et retourne la commande d’installation.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'agentcad_run',
      description: 'Exécute une commande AgentCAD (init, run, export, inspect, --help).',
      inputSchema: {
        type: 'object',
        required: ['subArgs'],
        properties: {
          subArgs: { type: 'array', items: { type: 'string' } },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'agentcad_mcp_config',
      description: 'Retourne la configuration MCP stdio AgentCAD (`agentcad mcp`).',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
  ],
  clipen: [
    {
      name: 'clipen_status',
      description: 'Détecte Clipen (binaire Rust 2D/SVG/.ai/trace) et la recette pipeline Clipen → Sculta → Jolteon.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'clipen_eval',
      description: 'Exécute un script Clipen (.clipen) vers SVG/AI/DXF/PDF/PNG/Forma avec --strict optionnel.',
      inputSchema: {
        type: 'object',
        required: ['scriptPath'],
        properties: {
          scriptPath: { type: 'string' },
          formats: { type: 'array', items: { type: 'string' } },
          outDir: { type: 'string' },
          strict: { type: 'boolean' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'clipen_trace',
      description: 'Vectorise un PNG en SVG / .ai / .forma via `clipen trace`.',
      inputSchema: {
        type: 'object',
        required: ['inputPath'],
        properties: {
          inputPath: { type: 'string' },
          colors: { type: 'number' },
          svgPath: { type: 'string' },
          aiPath: { type: 'string' },
          formaPath: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'clipen_pipeline_recipe',
      description: 'Génère la recette complète 3 étapes Clipen (2D) → Sculta (3D B-rep) → Jolteon (rendu OpenPBR).',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          sourcePng: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'clipen_mcp_config',
      description: 'Retourne la configuration MCP stdio Clipen (`clipen mcp`).',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
  agentdraw: [
    {
      name: 'agentdraw_status',
      description: 'Détecte AgentDraw (@aidraw/agentdraw) et ses capacités natives.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'agentdraw_create_board',
      description: 'Crée un tableau blanc `.agentdraw.json` éditable nativement (sans dépendance externe).',
      inputSchema: {
        type: 'object',
        properties: {
          outPath: { type: 'string' },
          title: { type: 'string' },
          style: { type: 'string' },
          nodes: { type: 'array', items: { type: 'object' } },
          edges: { type: 'array', items: { type: 'object' } },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'agentdraw_import_svg',
      description: 'Convertit un SVG en tableau blanc `.agentdraw.json` éditable via `@aidraw/agentdraw import-svg`.',
      inputSchema: {
        type: 'object',
        required: ['svgPath'],
        properties: {
          svgPath: { type: 'string' },
          outPath: { type: 'string' },
          style: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'agentdraw_guide',
      description: 'Retourne le guide CLI officiel `@aidraw/agentdraw guide`.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
  ],
  'wasd-engine': [
    {
      name: 'wasd_status',
      description: 'Détecte WASD Engine desktop, Godot 4 CLI et les infos sur la version installée.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'wasd_project_info',
      description: 'Lit nativement un fichier `project.godot` (nom, scène principale, moteur, résolution).',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'wasd_godot_run',
      description: 'Exécute Godot 4 en mode headless (--check-only, --quit, --export-release) sur un projet.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: { type: 'string' },
          mode: { type: 'string', enum: ['check', 'quit', 'export-release', 'export-debug'] },
          preset: { type: 'string' },
          outPath: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'wasd_mcp_config',
      description: 'Retourne la configuration MCP Godot associée à WASD Engine.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
  openkatana: [
    {
      name: 'openkatana_status',
      description: 'Détecte OpenKatana (CLI/MCP Python 3.11+ & FFmpeg) et le repli natif media_tools.mjs.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'openkatana_run',
      description: 'Exécute OpenKatana CLI (`openkatana` ou `python -m openkatana ...`).',
      inputSchema: {
        type: 'object',
        required: ['subArgs'],
        properties: {
          subArgs: { type: 'array', items: { type: 'string' } },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'openkatana_video_fallback',
      description: 'Inspecte ou coupe une vidéo via le moteur natif FFmpeg de FS-ATG (`media_tools.mjs`) si OpenKatana n’est pas installé.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['video_info', 'video_edit'] },
          inputPath: { type: 'string' },
          outputPath: { type: 'string' },
          start: { type: 'string' },
          duration: { type: 'string' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'openkatana_mcp_config',
      description: 'Retourne la configuration MCP stdio OpenKatana (`python -m openkatana mcp --workspace ...`).',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
  ],
  'agent-browser': [
    {
      name: 'agent_browser_status',
      description: 'Détecte `agent-browser` (binaire natif Rust, version et sous-commande MCP).',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'agent_browser_open',
      description: 'Ouvre une URL http(s) dans `agent-browser`.',
      inputSchema: {
        type: 'object',
        required: ['url'],
        properties: { url: { type: 'string' }, session: { type: 'string' } },
      },
    },
    {
      name: 'agent_browser_snapshot',
      description: 'Capture l’arbre d’accessibilité compact avec références @eN.',
      inputSchema: {
        type: 'object',
        properties: {
          interactive: { type: 'boolean' },
          compact: { type: 'boolean' },
          selector: { type: 'string' },
          session: { type: 'string' },
        },
      },
    },
    {
      name: 'agent_browser_click',
      description: 'Clique une référence @eN ou un sélecteur via `agent-browser`.',
      inputSchema: {
        type: 'object',
        required: ['target'],
        properties: { target: { type: 'string' }, session: { type: 'string' } },
      },
    },
    {
      name: 'agent_browser_fill',
      description: 'Remplit un champ (@eN ou sélecteur) via `agent-browser`.',
      inputSchema: {
        type: 'object',
        required: ['target', 'text'],
        properties: { target: { type: 'string' }, text: { type: 'string' }, session: { type: 'string' } },
      },
    },
    {
      name: 'agent_browser_press',
      description: 'Envoie une touche clavier via `agent-browser`.',
      inputSchema: {
        type: 'object',
        required: ['key'],
        properties: { key: { type: 'string' }, session: { type: 'string' } },
      },
    },
    {
      name: 'agent_browser_read',
      description: 'Lit le texte lisible d’une URL (ou de la page active) via `agent-browser read`.',
      inputSchema: {
        type: 'object',
        properties: { url: { type: 'string' }, session: { type: 'string' } },
      },
    },
    {
      name: 'agent_browser_screenshot',
      description: 'Prend une capture d’écran via `agent-browser screenshot`.',
      inputSchema: {
        type: 'object',
        properties: { outPath: { type: 'string' }, fullPage: { type: 'boolean' }, session: { type: 'string' }, workspaceRoot: { type: 'string' } },
      },
    },
    {
      name: 'agent_browser_mcp_call',
      description: 'Appelle directement un outil MCP `agent-browser mcp call <tool> <json>`.',
      inputSchema: {
        type: 'object',
        required: ['tool'],
        properties: { tool: { type: 'string' }, args: { type: 'object' } },
      },
    },
    {
      name: 'agent_browser_close',
      description: 'Ferme la session `agent-browser` active.',
      inputSchema: { type: 'object', properties: { session: { type: 'string' } } },
    },
  ],
  jolteon: [
    {
      name: 'jolteon_status',
      description: 'Détecte Jolteon (`jolteon`, `jolteon-mcp`, backend CPU/Vulkan) et les instructions de compilation Rust.',
      inputSchema: { type: 'object', properties: { workspaceRoot: { type: 'string' } } },
    },
    {
      name: 'jolteon_render',
      description: 'Rend un fichier 3D (.glb, .blend, etc.) via Jolteon (realtime, fast ou path tracing OpenPBR).',
      inputSchema: {
        type: 'object',
        required: ['inputPath'],
        properties: {
          inputPath: { type: 'string' },
          outPath: { type: 'string' },
          mode: { type: 'string', enum: ['realtime', 'fast', 'pt'] },
          backend: { type: 'string', enum: ['auto', 'cpu', 'vulkan', 'gpu'] },
          spp: { type: 'number' },
          res: { type: 'string' },
          strict: { type: 'boolean' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'jolteon_eval',
      description: 'Exécute un script `.jolt` via Jolteon (`jolteon eval ... --out`).',
      inputSchema: {
        type: 'object',
        required: ['scriptPath'],
        properties: {
          scriptPath: { type: 'string' },
          outPath: { type: 'string' },
          backend: { type: 'string', enum: ['auto', 'cpu', 'vulkan', 'gpu'] },
          strict: { type: 'boolean' },
          workspaceRoot: { type: 'string' },
        },
      },
    },
    {
      name: 'jolteon_mcp_config',
      description: 'Retourne la configuration MCP stdio Jolteon (`jolteon-mcp`).',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
});

const READ_ONLY_STUDIO_TOOLS = new Set([
  'sculta_status', 'sculta_mcp_config',
  'openpencil_status', 'openpencil_mcp_config',
  'officecli_status', 'officecli_read', 'officecli_mcp_config',
  'hyperframes_status',
  'agentcad_status', 'agentcad_mcp_config',
  'clipen_status', 'clipen_pipeline_recipe', 'clipen_mcp_config',
  'agentdraw_status',
  'wasd_status', 'wasd_project_info', 'wasd_mcp_config',
  'openkatana_status', 'openkatana_mcp_config',
  'agent_browser_status', 'agent_browser_snapshot', 'agent_browser_read',
  'jolteon_status', 'jolteon_mcp_config',
]);

function assertSafeArgs(subArgs) {
  if (!Array.isArray(subArgs)) return [];
  return assertSafeProcessArgs(subArgs.map((a) => String(a ?? '')));
}

function resolveAgentCadPython(workspaceRoot = '', pythonPath = '') {
  const venvPython = process.platform === 'win32'
    ? resolve(workspaceRoot || '.', '.venv', 'Scripts', 'python.exe')
    : resolve(workspaceRoot || '.', '.venv', 'bin', 'python');
  return existsSync(venvPython) ? venvPython : (pythonPath || 'python');
}

function resolveStudioPath(rawPath, workspaceRoot = '') {
  const cleaned = String(rawPath || '').trim();
  if (!cleaned) throw new Error('Chemin requis.');
  if (isAbsolute(cleaned)) return resolve(cleaned);
  return resolve(workspaceRoot || process.cwd(), cleaned);
}

function validateWebUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) throw new Error('URL requise.');
  const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : `https://${raw}`;
  const parsed = new URL(normalized);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Protocole refusé pour agent-browser : ${parsed.protocol}`);
  }
  return parsed.toString();
}

function candidateSearchDirs(workspaceRoot = '') {
  const home = homedir();
  const dirs = [STUDIO_BIN_DIR];
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    const roaming = process.env.APPDATA || join(home, 'AppData', 'Roaming');
    dirs.push(
      join(roaming, 'npm'),
      join(roaming, 'npm', 'node_modules', 'agent-browser', 'bin'),
      join(home, '.local', 'bin'),
      join(home, '.cargo', 'bin'),
      join(local, 'Microsoft', 'WinGet', 'Links'),
      join(local, 'Programs', 'OpenPencil'),
      join(local, 'Programs', 'WASD Engine'),
      join(local, 'Programs', 'Godot'),
      join(local, 'OpenKatana', '.venv', 'Scripts'),
      join(home, 'OpenKatana', '.venv', 'Scripts'),
      join(process.env.ProgramFiles || 'C:\\Program Files', 'Godot'),
      join(process.env.ProgramFiles || 'C:\\Program Files', 'WASD Engine'),
      join(process.env.ProgramFiles || 'C:\\Program Files', 'OpenPencil'),
    );
  } else {
    dirs.push(join(home, '.local', 'bin'), join(home, '.cargo', 'bin'), '/usr/local/bin', '/opt/homebrew/bin');
  }
  if (workspaceRoot) {
    dirs.push(
      process.platform === 'win32'
        ? join(workspaceRoot, '.venv', 'Scripts')
        : join(workspaceRoot, '.venv', 'bin'),
    );
  }
  return [...new Set(dirs.filter(Boolean))];
}

function resolveKnownBinary(names = [], workspaceRoot = '') {
  const list = Array.isArray(names) ? names : [names];
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];

  // Fast direct check for npm native binary on Windows (`agent-browser-win32-x64.exe`).
  if (process.platform === 'win32' && list.includes('agent-browser')) {
    const nativeExe = join(
      process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'),
      'npm', 'node_modules', 'agent-browser', 'bin', 'agent-browser-win32-x64.exe',
    );
    if (existsSync(nativeExe)) return nativeExe;
  }

  for (const dir of candidateSearchDirs(workspaceRoot)) {
    for (const name of list) {
      for (const ext of exts) {
        const candidate = join(dir, `${name}${ext}`);
        try {
          if (existsSync(candidate) && statSync(candidate).isFile()) {
            // Prefer native .exe over shell shims when possible.
            if (process.platform === 'win32' && ext === '' && existsSync(`${candidate}.exe`)) {
              return `${candidate}.exe`;
            }
            return candidate;
          }
        } catch { /* ignore */ }
      }
    }
  }
  return null;
}

async function whereBin(name) {
  const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(cmd, [name], { windowsHide: true, timeout: 3500 });
    const lines = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return null;
    if (process.platform === 'win32') {
      const exe = lines.find((l) => /\.exe$/i.test(l));
      if (exe) return exe;
      const cmdShim = lines.find((l) => /\.(cmd|bat)$/i.test(l));
      if (cmdShim) return cmdShim;
    }
    return lines[0];
  } catch {
    return null;
  }
}

export async function findStudioBinary(names = [], workspaceRoot = '') {
  const local = resolveKnownBinary(names, workspaceRoot);
  if (local) return local;
  for (const name of names) {
    const found = await whereBin(name);
    if (found) {
      if (process.platform === 'win32' && name === 'agent-browser') {
        const nativeExe = join(dirname(found), 'node_modules', 'agent-browser', 'bin', 'agent-browser-win32-x64.exe');
        if (existsSync(nativeExe)) return nativeExe;
      }
      return found;
    }
  }
  return null;
}

async function runBin(binPath, args = [], { cwd = undefined, timeoutMs = 120_000, stdinText = null } = {}) {
  const execution = resolveCmdExecution(binPath, assertSafeProcessArgs(args));
  return await new Promise((resolvePromise, rejectPromise) => {
    const child = execFile(
      execution.command,
      execution.args,
      {
        cwd,
        windowsHide: true,
        windowsVerbatimArguments: Boolean(execution.verbatimArgs),
        timeout: timeoutMs,
        maxBuffer: 6 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        resolvePromise({
          ok: !err,
          exitCode: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0),
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: err ? String(err.message || err) : null,
        });
      },
    );
    if (stdinText !== null && child.stdin) {
      child.stdin.write(stdinText, 'utf8');
      child.stdin.end();
    }
    child.on('error', rejectPromise);
  });
}

async function readToolVersion(binPath) {
  if (!binPath) return null;
  try {
    const res = await runBin(binPath, ['--version'], { timeoutMs: 4000 });
    const line = (res.stdout || res.stderr || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return line ? line.slice(0, 120) : null;
  } catch {
    return null;
  }
}

async function resolveNpxBin() {
  const name = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  if (resolveCmdExecution(name).via === 'node-cli') return name;
  return await whereBin(name);
}

function detectWasdDesktopApp() {
  const home = homedir();
  const candidates = process.platform === 'win32'
    ? [
      join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', 'WASD Engine', 'WASD Engine.exe'),
      join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'WASD Engine', 'WASD Engine.exe'),
      join(process.env.ProgramFiles || 'C:\\Program Files', 'WASD Engine', 'WASD Engine.exe'),
    ]
    : ['/Applications/WASD Engine.app'];
  return candidates.find((p) => existsSync(p)) || null;
}

function detectOpenKatanaHome(workspaceRoot = '') {
  const home = homedir();
  const candidates = [
    process.env.OPENKATANA_HOME || '',
    workspaceRoot ? join(workspaceRoot, 'OpenKatana') : '',
    workspaceRoot && existsSync(join(workspaceRoot, 'openkatana', '__init__.py')) ? workspaceRoot : '',
    join(home, 'OpenKatana'),
    process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'OpenKatana')
      : join(home, '.local', 'share', 'OpenKatana'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'openkatana', '__init__.py')) || existsSync(join(dir, 'pyproject.toml'))) {
      if (existsSync(join(dir, 'openkatana'))) return dir;
    }
  }
  return null;
}

export async function getStudioToolStatus(id, workspaceRoot = '') {
  const spec = STUDIO_REGISTRY[id];
  if (!spec) throw new Error(`Outil Studio inconnu : "${id}".`);

  const [binPath, mcpBinPath, npxPath] = await Promise.all([
    findStudioBinary(spec.binaries, workspaceRoot),
    spec.mcpBinaries?.length ? findStudioBinary(spec.mcpBinaries, workspaceRoot) : Promise.resolve(null),
    resolveNpxBin(),
  ]);

  let version = null;
  let extra = {};
  if (id === 'hyperframes') {
    const mediaCaps = await executeMediaAction({ action: 'capabilities' }, { mediaToolsEnabled: true }).catch(() => ({ ok: false }));
    extra = { media: mediaCaps, ready: Boolean(mediaCaps.hyperframesReady) };
  } else if (id === 'wasd-engine') {
    const appPath = detectWasdDesktopApp();
    extra = { desktopAppPath: appPath, godotPath: binPath, note: spec.note };
  } else if (id === 'openkatana') {
    const katanaHome = detectOpenKatanaHome(workspaceRoot);
    const [pythonPath, ffmpegPath] = await Promise.all([whereBin('python'), whereBin('ffmpeg')]);
    extra = { openkatanaHome: katanaHome, pythonPath, ffmpegPath };
  } else if (id === 'agentcad') {
    const [uvPath, pythonPath] = await Promise.all([whereBin('uv'), whereBin('python')]);
    extra = { uvPath, pythonPath };
  } else if (id === 'officecli') {
    extra = { nativeReadFallback: true };
  }

  if (binPath && id !== 'hyperframes') {
    version = await readToolVersion(binPath);
  }

  const npxFallbackAvailable = Boolean(spec.npmPackage && spec.npmPublished !== false && npxPath);
  const installed = id === 'hyperframes'
    ? Boolean(extra.ready)
    : id === 'wasd-engine'
      ? Boolean(binPath || extra.desktopAppPath)
      : id === 'openkatana'
        ? Boolean(binPath || extra.openkatanaHome)
        : Boolean(binPath);

  const usableNow = installed || npxFallbackAvailable || Boolean(spec.nativeFallback);
  const fallbackOnly = !installed && !npxFallbackAvailable && Boolean(spec.nativeFallback);
  let availabilityState = 'missing';
  if (installed) availabilityState = 'installed';
  else if (npxFallbackAvailable) availabilityState = 'npx';
  else if (fallbackOnly) availabilityState = 'fallback';

  let mcpConfig = null;
  if (id === 'wasd-engine') mcpConfig = spec.mcpSpec(binPath || 'godot');
  else if (id === 'agentcad') mcpConfig = spec.mcpSpec(workspaceRoot, extra.pythonPath);
  else if (spec.mcpSpec) mcpConfig = spec.mcpSpec(workspaceRoot);

  return {
    ok: true,
    id: spec.id,
    name: spec.name,
    role: spec.role,
    repo: spec.repo,
    priority: spec.priority,
    installed,
    usableNow,
    binPath,
    mcpBinPath,
    version,
    npxAvailable: Boolean(npxPath),
    npxFallbackAvailable,
    fallbackOnly,
    availabilityState,
    npmPackage: spec.npmPackage || null,
    nativeFallback: spec.nativeFallback || null,
    installHint: spec.installHint,
    mcpConfig,
    ...extra,
  };
}

export async function detectStudioCapabilities(workspaceRoot = '') {
  const entries = await Promise.all(STUDIO_IDS.map((id) => getStudioToolStatus(id, workspaceRoot)));
  const byId = {};
  for (const e of entries) byId[e.id] = e;
  return {
    ok: true,
    count: entries.length,
    installedCount: entries.filter((e) => e.installed).length,
    usableCount: entries.filter((e) => e.usableNow).length,
    binDir: STUDIO_BIN_DIR,
    tools: byId,
    list: entries,
  };
}

export function buildClipenScultaJolteonRecipe({ name = 'logo_3d', sourcePng = 'logo.png', workspaceRoot = '' } = {}) {
  const safe = String(name || 'logo_3d').replace(/[^a-zA-Z0-9._-]/g, '_');
  const outDir = workspaceRoot ? join(workspaceRoot, 'studio_out', safe) : `studio_out/${safe}`;
  return {
    ok: true,
    pipeline: 'clipen -> sculta -> jolteon',
    workspaceRoot: workspaceRoot || null,
    outDir,
    stages: [
      {
        step: 1,
        engine: 'clipen',
        purpose: 'Vectorisation 2D et export profil Forma/Sculta + SVG/.ai',
        command: ['clipen', 'trace', sourcePng, '--colors', '4', '--svg', `${outDir}/${safe}.svg`, '--ai', `${outDir}/${safe}.ai`, '--forma', `${outDir}/${safe}.forma`],
      },
      {
        step: 2,
        engine: 'sculta',
        purpose: 'Extrusion 3D B-rep étanche vers GLB et vérification --strict',
        command: ['sculta', 'eval', '--strict', '--out', `${outDir}/${safe}.glb`, `${outDir}/${safe}.forma`],
      },
      {
        step: 3,
        engine: 'jolteon',
        purpose: 'Rendu OpenPBR studio path-tracé (CPU ou Vulkan)',
        command: ['jolteon', 'render', `${outDir}/${safe}.glb`, '--mode', 'pt', '--spp', '32', '--backend', 'auto', '--out', `${outDir}/${safe}.png`],
      },
    ],
  };
}

export function parseProjectGodot(text = '') {
  const result = {
    name: null,
    mainScene: null,
    features: [],
    renderer: null,
    viewportWidth: null,
    viewportHeight: null,
    sections: [],
  };
  let section = '';
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec) {
      section = sec[1];
      result.sections.push(section);
      continue;
    }
    const kv = /^([^=]+)=(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].trim();
    const val = kv[2].trim().replace(/^"(.*)"$/, '$1');
    if (section === 'application') {
      if (key === 'config/name') result.name = val;
      if (key === 'run/main_scene') result.mainScene = val;
      if (key === 'config/features') {
        result.features = [...val.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      }
    } else if (section === 'rendering' && key === 'renderer/rendering_method') {
      result.renderer = val;
    } else if (section === 'display') {
      if (key === 'window/size/viewport_width') result.viewportWidth = Number(val) || null;
      if (key === 'window/size/viewport_height') result.viewportHeight = Number(val) || null;
    }
  }
  return result;
}

export function createAgentDrawBoard({ title = 'Tableau France Student', style = 'boardroom', nodes = [], edges = [] } = {}) {
  const normalizedNodes = (Array.isArray(nodes) && nodes.length ? nodes : [
    { id: 'n1', label: 'Entrée', x: 80, y: 120, width: 180, height: 64, kind: 'rect' },
    { id: 'n2', label: 'Traitement', x: 340, y: 120, width: 200, height: 64, kind: 'rect' },
    { id: 'n3', label: 'Sortie', x: 620, y: 120, width: 180, height: 64, kind: 'rect' },
  ]).map((n, idx) => ({
    id: String(n.id || `n${idx + 1}`),
    label: String(n.label || n.text || `Nœud ${idx + 1}`),
    x: Number.isFinite(Number(n.x)) ? Number(n.x) : 80 + (idx * 240),
    y: Number.isFinite(Number(n.y)) ? Number(n.y) : 120,
    width: Number.isFinite(Number(n.width)) ? Math.max(40, Number(n.width)) : 180,
    height: Number.isFinite(Number(n.height)) ? Math.max(32, Number(n.height)) : 64,
    kind: String(n.kind || 'rect'),
  }));
  const normalizedEdges = (Array.isArray(edges) && edges.length ? edges : (
    normalizedNodes.length >= 2
      ? normalizedNodes.slice(0, -1).map((n, i) => ({
        id: `e${i + 1}`,
        from: n.id,
        to: normalizedNodes[i + 1].id,
        label: '',
      }))
      : []
  )).map((e, idx) => ({
    id: String(e.id || `e${idx + 1}`),
    from: String(e.from || e.source || ''),
    to: String(e.to || e.target || ''),
    label: String(e.label || ''),
  }));
  return {
    version: 1,
    format: 'agentdraw',
    title: String(title || 'Tableau France Student'),
    style: String(style || 'boardroom'),
    createdAt: new Date().toISOString(),
    nodes: normalizedNodes,
    edges: normalizedEdges,
  };
}

function parseOfficeCliEnvelope(res) {
  const txt = String(res.stdout || '').trim();
  const lastJsonLine = txt.split(/\r?\n/).filter(Boolean).at(-1) || '';
  try {
    const env = JSON.parse(txt.startsWith('{') ? txt : lastJsonLine);
    if (env && typeof env === 'object' && ('success' in env || 'warnings' in env || 'error' in env)) {
      return env;
    }
  } catch { /* non-JSON output */ }
  return null;
}

function missingBinaryResult(spec, extraHint = '', workspaceRoot = '') {
  // Le premier argument de mcpSpec est un chemin Godot pour wasd-engine, un workspace pour les autres.
  const specArg = spec.id === 'wasd-engine' ? undefined : (workspaceRoot || '.');
  return {
    ok: false,
    status: 'not_installed',
    id: spec.id,
    name: spec.name,
    error: `${spec.name} n’est pas installé localement.`,
    installHint: extraHint || spec.installHint,
    repo: spec.repo,
    mcpConfig: spec.mcpSpec ? spec.mcpSpec(specArg) : null,
  };
}

async function resolveBinOrNpx(spec, workspaceRoot = '') {
  const bin = await findStudioBinary(spec.binaries, workspaceRoot);
  if (bin) return { bin, via: 'binary', prefixArgs: [] };
  if (spec.npmPackage && spec.npmPublished !== false) {
    const npx = await resolveNpxBin();
    if (npx) return { bin: npx, via: 'npx', prefixArgs: ['-y', spec.npmBin || spec.npmPackage] };
  }
  return null;
}

export async function executeStudioTool(connectorId, toolName, args = {}, {
  workspaceRoot = '',
  permissionMode = 'acceptEdits',
  mediaToolsEnabled = true,
} = {}) {
  const id = String(connectorId || '').trim().toLowerCase();
  const spec = STUDIO_REGISTRY[id];
  if (!spec) throw new Error(`Connecteur Studio inconnu : "${id}".`);

  const tool = String(toolName || '').trim();
  const prefix = id === 'wasd-engine' ? 'wasd' : id.replace(/-/g, '_');
  const isReadOnly = READ_ONLY_STUDIO_TOOLS.has(tool)
    || (tool === 'openkatana_video_fallback' && String(args.action || 'video_info') !== 'video_edit');
  // agentdraw_guide est contrôlé dans son handler : autorisé en plan seulement si le binaire est installé.
  const checkedInHandler = id === 'agentdraw' && tool === 'agentdraw_guide';
  if (permissionMode === 'plan' && !isReadOnly && !checkedInHandler) {
    throw new Error(`Action Studio "${tool}" bloquée en mode "plan" (lecture seule).`);
  }
  const ws = args.workspaceRoot || workspaceRoot || '';

  // --- Shared status & MCP config handlers ---
  if (tool === `${prefix}_status`) {
    return await getStudioToolStatus(id, ws);
  }
  if (tool === `${prefix}_mcp_config`) {
    const status = await getStudioToolStatus(id, ws);
    return {
      ok: true,
      id,
      name: spec.name,
      installed: status.installed,
      mcpConfig: status.mcpConfig,
      installHint: spec.installHint,
    };
  }

  // --- Sculta ---
  if (id === 'sculta' && tool === 'sculta_eval') {
    const runner = await resolveBinOrNpx(spec, ws);
    if (!runner) return missingBinaryResult(spec);
    const cliArgs = [...runner.prefixArgs, 'eval'];
    if (args.strict) cliArgs.push('--strict');
    if (args.outPath) cliArgs.push('--out', resolveStudioPath(args.outPath, ws));
    if (args.renderPath) cliArgs.push('--render', resolveStudioPath(args.renderPath, ws));
    const script = String(args.script || '');
    if (!script.trim()) throw new Error('Paramètre "script" Sculta-Pipe requis.');
    const res = await runBin(runner.bin, cliArgs, { cwd: ws || undefined, stdinText: script });
    logEvent('info', 'studio', 'sculta.eval', `Sculta eval (${runner.via}, exit=${res.exitCode})`);
    return { ok: res.ok, engine: 'sculta', via: runner.via, exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000), outPath: args.outPath || null, renderPath: args.renderPath || null };
  }

  // --- OpenPencil ---
  if (id === 'openpencil' && tool === 'openpencil_cli') {
    const runner = await resolveBinOrNpx(spec, ws);
    if (!runner) return missingBinaryResult(spec);
    const subArgs = assertSafeArgs(args.subArgs);
    if (!subArgs.length) throw new Error('Paramètre "subArgs" requis pour openpencil_cli.');
    const res = await runBin(runner.bin, [...runner.prefixArgs, ...subArgs], { cwd: ws || undefined });
    return { ok: res.ok, engine: 'openpencil', via: runner.via, exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
  }

  // --- OfficeCLI ---
  if (id === 'officecli') {
    if (tool === 'officecli_read') {
      const target = resolveStudioPath(args.path, ws);
      const bin = await findStudioBinary(spec.binaries, ws);
      if (bin && /\.(docx|xlsx|pptx)$/i.test(target)) {
        const res = await runBin(bin, ['view', target, 'outline'], { cwd: ws || undefined, timeoutMs: 25_000 });
        const env = parseOfficeCliEnvelope(res);
        if (env ? env.success !== false : res.ok) {
          return { ok: true, engine: 'officecli', path: target, content: res.stdout.slice(0, args.maxChars || 16_000), warnings: env?.warnings || [] };
        }
      }
      const fallback = await executeDocRead({ path: target, maxChars: args.maxChars, workspaceRoot: ws });
      return { ...fallback, fallbackFrom: 'officecli' };
    }
    if (tool === 'officecli_run') {
      const runner = await resolveBinOrNpx(spec, ws);
      if (!runner) return missingBinaryResult(spec);
      const subArgs = assertSafeArgs(args.subArgs);
      if (!subArgs.length) throw new Error('Paramètre "subArgs" requis pour officecli_run.');
      const res = await runBin(runner.bin, [...runner.prefixArgs, ...subArgs], { cwd: ws || undefined });
      const env = parseOfficeCliEnvelope(res);
      // OfficeCLI exit code 2 means caveats: inspect envelope.success rather than exitCode alone.
      const ok = env && typeof env.success === 'boolean' ? env.success : res.ok;
      return {
        ok,
        engine: 'officecli',
        via: runner.via,
        exitCode: res.exitCode,
        warnings: env?.warnings || [],
        envelope: env,
        stdout: res.stdout.slice(0, 6000),
        stderr: res.stderr.slice(0, 2000),
      };
    }
  }

  // --- HyperFrames (delegates directly to existing media_tools.mjs) ---
  if (id === 'hyperframes') {
    if (tool === 'hyperframes_run') {
      return await executeMediaAction(
        { action: 'hyperframes', subAction: args.subAction || 'init', projectDir: args.projectDir, inputPath: args.inputPath, outputPath: args.outputPath },
        { permissionMode, mediaToolsEnabled, workspaceRoot: ws },
      );
    }
    if (tool === 'canvas_to_hyperframes') {
      return await executeMediaAction(
        { ...args, action: 'canvas_to_hyperframes' },
        { permissionMode, mediaToolsEnabled, workspaceRoot: ws },
      );
    }
  }

  // --- AgentCAD ---
  if (id === 'agentcad' && tool === 'agentcad_run') {
    const bin = await findStudioBinary(spec.binaries, ws);
    if (!bin) return missingBinaryResult(spec, '', ws);
    const subArgs = assertSafeArgs(args.subArgs);
    if (!subArgs.length) throw new Error('Paramètre "subArgs" requis pour agentcad_run.');
    const res = await runBin(bin, subArgs, { cwd: ws || undefined });
    return { ok: res.ok, engine: 'agentcad', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
  }

  // --- Clipen ---
  if (id === 'clipen') {
    if (tool === 'clipen_pipeline_recipe') {
      return buildClipenScultaJolteonRecipe({ name: args.name, sourcePng: args.sourcePng, workspaceRoot: ws });
    }
    const bin = await findStudioBinary(spec.binaries, ws);
    if (!bin) return missingBinaryResult(spec);
    if (tool === 'clipen_eval') {
      const cliArgs = ['eval'];
      if (args.strict) cliArgs.push('--strict');
      cliArgs.push(resolveStudioPath(args.scriptPath, ws));
      if (Array.isArray(args.formats) && args.formats.length) {
        cliArgs.push('--out', args.formats.join(','));
      }
      if (args.outDir) cliArgs.push('--out-dir', resolveStudioPath(args.outDir, ws));
      const res = await runBin(bin, cliArgs, { cwd: ws || undefined });
      return { ok: res.ok, engine: 'clipen', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
    }
    if (tool === 'clipen_trace') {
      const cliArgs = ['trace', resolveStudioPath(args.inputPath, ws)];
      if (args.colors) cliArgs.push('--colors', String(Math.max(2, Math.min(32, Math.round(Number(args.colors))))));
      if (args.svgPath) cliArgs.push('--svg', resolveStudioPath(args.svgPath, ws));
      if (args.aiPath) cliArgs.push('--ai', resolveStudioPath(args.aiPath, ws));
      if (args.formaPath) cliArgs.push('--forma', resolveStudioPath(args.formaPath, ws));
      const res = await runBin(bin, cliArgs, { cwd: ws || undefined });
      return { ok: res.ok, engine: 'clipen', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
    }
  }

  // --- AgentDraw ---
  if (id === 'agentdraw') {
    if (tool === 'agentdraw_create_board') {
      const board = createAgentDrawBoard({
        title: args.title,
        style: args.style,
        nodes: args.nodes,
        edges: args.edges,
      });
      const outPath = resolveStudioPath(args.outPath || 'board.agentdraw.json', ws);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, JSON.stringify(board, null, 2), 'utf-8');
      return { ok: true, engine: 'agentdraw', native: true, path: outPath, nodeCount: board.nodes.length, edgeCount: board.edges.length, board };
    }
    if (tool === 'agentdraw_guide' && permissionMode === 'plan' && !(await findStudioBinary(spec.binaries, ws))) {
      throw new Error('Action Studio "agentdraw_guide" bloquée en mode "plan" : AgentDraw n’est pas installé localement et le téléchargement via npx -y est interdit dans ce mode.');
    }
    const runner = await resolveBinOrNpx(spec, ws);
    if (!runner) return missingBinaryResult(spec);
    if (tool === 'agentdraw_import_svg') {
      const svgPath = resolveStudioPath(args.svgPath, ws);
      const outPath = resolveStudioPath(args.outPath || svgPath.replace(/\.svg$/i, '') + '.agentdraw.json', ws);
      const cliArgs = [...runner.prefixArgs, 'import-svg', svgPath, '--out', outPath, '--style', String(args.style || 'boardroom'), '--json'];
      const res = await runBin(runner.bin, cliArgs, { cwd: ws || undefined });
      return { ok: res.ok, engine: 'agentdraw', via: runner.via, outPath, exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
    }
    if (tool === 'agentdraw_guide') {
      const res = await runBin(runner.bin, [...runner.prefixArgs, 'guide'], { cwd: ws || undefined, timeoutMs: 30_000 });
      return { ok: res.ok, engine: 'agentdraw', via: runner.via, stdout: res.stdout.slice(0, 12_000), stderr: res.stderr.slice(0, 2000) };
    }
  }

  // --- WASD Engine / Godot 4 ---
  if (id === 'wasd-engine') {
    if (tool === 'wasd_project_info') {
      const base = resolveStudioPath(args.projectPath || ws || '.', ws);
      const godotFile = extname(base).toLowerCase() === '.godot' ? base : join(base, 'project.godot');
      if (!existsSync(godotFile)) {
        return { ok: false, status: 'not_found', engine: 'wasd-engine', error: `Fichier project.godot introuvable : ${godotFile}` };
      }
      const parsed = parseProjectGodot(readFileSync(godotFile, 'utf-8'));
      return { ok: true, engine: 'wasd-engine', path: godotFile, project: parsed };
    }
    if (tool === 'wasd_godot_run') {
      const bin = await findStudioBinary(spec.binaries, ws);
      if (!bin) return missingBinaryResult(spec, 'Installe Godot 4 (godot.exe dans PATH) et/ou WASD Engine depuis https://github.com/WASDEngine/WASD-Engine/releases/latest');
      const projectDir = resolveStudioPath(args.projectPath || ws || '.', ws);
      const mode = String(args.mode || 'check').toLowerCase();
      const cliArgs = ['--headless', '--path', projectDir];
      if (mode === 'check') cliArgs.push('--check-only', '--quit');
      else if (mode === 'quit') cliArgs.push('--quit');
      else if (mode === 'export-release' || mode === 'export-debug') {
        if (!args.preset || !args.outPath) throw new Error('Paramètres "preset" et "outPath" requis pour export Godot.');
        cliArgs.push(mode === 'export-release' ? '--export-release' : '--export-debug', String(args.preset), resolveStudioPath(args.outPath, ws));
      } else {
        throw new Error(`Mode Godot invalide : "${mode}".`);
      }
      const res = await runBin(bin, cliArgs, { cwd: projectDir, timeoutMs: 120_000 });
      return { ok: res.ok, engine: 'wasd-engine', godotPath: bin, mode, exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
    }
  }

  // --- OpenKatana ---
  if (id === 'openkatana') {
    if (tool === 'openkatana_video_fallback') {
      const action = args.action === 'video_edit' ? 'video_edit' : 'video_info';
      return await executeMediaAction({ ...args, action }, { permissionMode, mediaToolsEnabled, workspaceRoot: ws });
    }
    if (tool === 'openkatana_run') {
      const subArgs = assertSafeArgs(args.subArgs);
      if (!subArgs.length) throw new Error('Paramètre "subArgs" requis pour openkatana_run.');
      const bin = await findStudioBinary(spec.binaries, ws);
      if (bin) {
        const res = await runBin(bin, subArgs, { cwd: ws || undefined });
        return { ok: res.ok, engine: 'openkatana', via: 'binary', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
      }
      const katanaHome = detectOpenKatanaHome(ws);
      if (katanaHome) {
        const venvPy = process.platform === 'win32'
          ? join(katanaHome, '.venv', 'Scripts', 'python.exe')
          : join(katanaHome, '.venv', 'bin', 'python');
        const pyBin = existsSync(venvPy) ? venvPy : await whereBin('python');
        if (pyBin) {
          const res = await runBin(pyBin, ['-m', 'openkatana', ...subArgs], { cwd: katanaHome });
          return { ok: res.ok, engine: 'openkatana', via: 'python-module', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
        }
      }
      return missingBinaryResult(spec);
    }
  }

  // --- Agent Browser ---
  if (id === 'agent-browser') {
    const bin = await findStudioBinary(spec.binaries, ws);
    if (!bin) return missingBinaryResult(spec);
    const sessionArgs = args.session ? ['--session', String(args.session)] : [];
    let cliArgs = null;
    if (tool === 'agent_browser_open') {
      cliArgs = [...sessionArgs, 'open', validateWebUrl(args.url)];
    } else if (tool === 'agent_browser_snapshot') {
      cliArgs = [...sessionArgs, 'snapshot'];
      if (args.interactive !== false) cliArgs.push('-i');
      if (args.compact) cliArgs.push('-c');
      if (args.selector) cliArgs.push('-s', String(args.selector));
    } else if (tool === 'agent_browser_click') {
      cliArgs = [...sessionArgs, 'click', String(args.target || '').trim()];
    } else if (tool === 'agent_browser_fill') {
      cliArgs = [...sessionArgs, 'fill', String(args.target || '').trim(), String(args.text ?? '')];
    } else if (tool === 'agent_browser_press') {
      cliArgs = [...sessionArgs, 'press', '--', String(args.key || 'Enter')];
    } else if (tool === 'agent_browser_read') {
      cliArgs = [...sessionArgs, 'read'];
      if (args.url) cliArgs.push(validateWebUrl(args.url));
    } else if (tool === 'agent_browser_screenshot') {
      cliArgs = [...sessionArgs, 'screenshot'];
      if (args.fullPage) cliArgs.push('--full');
      if (args.outPath) cliArgs.push(resolveStudioPath(args.outPath, ws));
    } else if (tool === 'agent_browser_mcp_call') {
      const mcpTool = String(args.tool || '').trim();
      if (!mcpTool) throw new Error('Paramètre "tool" requis pour agent_browser_mcp_call.');
      cliArgs = ['mcp', 'call', mcpTool, JSON.stringify(args.args || {})];
    } else if (tool === 'agent_browser_close') {
      cliArgs = [...sessionArgs, 'close'];
    }
    if (cliArgs) {
      const res = await runBin(bin, cliArgs, { cwd: ws || undefined, timeoutMs: 60_000 });
      return { ok: res.ok, engine: 'agent-browser', binPath: bin, exitCode: res.exitCode, stdout: res.stdout.slice(0, 12_000), stderr: res.stderr.slice(0, 2000) };
    }
  }

  // --- Jolteon ---
  if (id === 'jolteon') {
    const bin = await findStudioBinary(spec.binaries, ws);
    if (!bin) return missingBinaryResult(spec);
    if (tool === 'jolteon_render') {
      const input = resolveStudioPath(args.inputPath, ws);
      const cliArgs = ['render', input, '--mode', String(args.mode || 'fast'), '--backend', String(args.backend || 'auto')];
      if (args.spp) cliArgs.push('--spp', String(Math.max(1, Math.min(4096, Math.round(Number(args.spp))))));
      if (args.res) cliArgs.push('--res', String(args.res));
      if (args.strict) cliArgs.push('--strict');
      if (args.outPath) cliArgs.push('--out', resolveStudioPath(args.outPath, ws));
      const res = await runBin(bin, cliArgs, { cwd: ws || undefined, timeoutMs: 180_000 });
      return { ok: res.ok, engine: 'jolteon', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
    }
    if (tool === 'jolteon_eval') {
      const script = resolveStudioPath(args.scriptPath, ws);
      const cliArgs = ['eval', script, '--backend', String(args.backend || 'auto')];
      if (args.strict) cliArgs.push('--strict');
      if (args.outPath) cliArgs.push('--out', resolveStudioPath(args.outPath, ws));
      const res = await runBin(bin, cliArgs, { cwd: ws || undefined, timeoutMs: 180_000 });
      return { ok: res.ok, engine: 'jolteon', exitCode: res.exitCode, stdout: res.stdout.slice(0, 6000), stderr: res.stderr.slice(0, 2000) };
    }
  }

  throw new Error(`Outil Studio non géré : ${id}.${tool}`);
}
