/**
 * Outil MCP natif Blender (`fs_blender`) pour France Student [ATG].
 * - Zéro dépendance externe (Node.js pur + TCP JSON 127.0.0.1:9876 + CLI headless Blender).
 * - Compatible avec l'addon officiel `blender-mcp` ET notre addon léger `fs_atg_blender_bridge.py`
 *   installable en 1 clic via `action: "install_addon"`.
 * - Fonctionne aussi en mode headless (`blender --background --python`) même si Blender est fermé.
 */
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { logEvent } from './logger.mjs';

const execFileAsync = promisify(execFile);

export const BLENDER_ACTIONS = Object.freeze([
  'status',
  'install_addon',
  'scene_info',
  'object_info',
  'execute_python',
  'create_object',
  'set_material',
  'viewport_screenshot',
  'render',
  'export',
]);

const READ_ONLY_BLENDER_ACTIONS = new Set(['status', 'scene_info', 'object_info', 'viewport_screenshot']);
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 9876;

function isTruthyEnv(value) {
  const s = String(value || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

/** Retourne le port TCP configuré pour le pont Blender (défaut 9876, surchargeable uniquement via FS_ATG_BLENDER_PORT). */
export function getConfiguredBlenderPort() {
  const raw = String(process.env.FS_ATG_BLENDER_PORT || '').trim();
  if (!raw) return DEFAULT_PORT;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
    throw new Error(`FS_ATG_BLENDER_PORT invalide ("${raw}") : un entier entre 1024 et 65535 est requis.`);
  }
  return parsed;
}

/**
 * Valide que la cible TCP Blender est strictement sur loopback (127.0.0.1, ou ::1 uniquement si FS_ATG_BLENDER_ALLOW_IPV6=1)
 * et utilise exclusivement le port configuré pour le pont Blender.
 */
export function validateBlenderEndpoint(host = DEFAULT_HOST, port = undefined) {
  const allowIpv6 = isTruthyEnv(process.env.FS_ATG_BLENDER_ALLOW_IPV6);
  const normalizedHost = (host === undefined || host === null || String(host).trim() === '')
    ? DEFAULT_HOST
    : String(host).trim();
  const allowedHosts = allowIpv6 ? new Set([DEFAULT_HOST, '::1']) : new Set([DEFAULT_HOST]);
  if (!allowedHosts.has(normalizedHost)) {
    throw new Error(
      `Hôte Blender non autorisé ("${normalizedHost}") : seul loopback 127.0.0.1${allowIpv6 ? ' (ou ::1)' : ''} est autorisé.`,
    );
  }
  const configuredPort = getConfiguredBlenderPort();
  const resolvedPort = (port === undefined || port === null || port === '')
    ? configuredPort
    : Number(port);
  if (!Number.isInteger(resolvedPort) || resolvedPort !== configuredPort) {
    throw new Error(
      `Port Blender non autorisé ("${port}") : seul le port configuré (${configuredPort}, via FS_ATG_BLENDER_PORT) est autorisé.`,
    );
  }
  return { host: normalizedHost, port: resolvedPort };
}

/** Chemin du fichier privé stockant le jeton partagé du pont Blender (mode 0600 sur POSIX, profil utilisateur sur Windows). */
export function getBlenderTokenPath() {
  const custom = String(process.env.FS_ATG_BLENDER_TOKEN_FILE || '').trim();
  if (custom) return resolve(custom);
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || join(homedir(), 'AppData', 'Local');
    return join(base, 'fs-atg', 'blender_bridge.token');
  }
  return join(homedir(), '.fs-atg', 'blender_bridge.token');
}

/** Lit le jeton partagé du pont Blender depuis FS_ATG_BLENDER_TOKEN ou le fichier privé utilisateur. */
export function readBlenderToken() {
  const envToken = String(process.env.FS_ATG_BLENDER_TOKEN || '').trim();
  if (envToken) return envToken;
  const tokenPath = getBlenderTokenPath();
  if (!existsSync(tokenPath)) return '';
  try {
    return readFileSync(tokenPath, 'utf-8').trim();
  } catch {
    return '';
  }
}

/** Retourne le jeton partagé existant ou génère un nouveau jeton aléatoire 32 octets (hex) dans un fichier privé (0600). */
export function getOrCreateBlenderToken() {
  const envToken = String(process.env.FS_ATG_BLENDER_TOKEN || '').trim();
  if (envToken) {
    return { token: envToken, tokenPath: null, source: 'env' };
  }
  const tokenPath = getBlenderTokenPath();
  if (existsSync(tokenPath)) {
    try {
      const existing = readFileSync(tokenPath, 'utf-8').trim();
      if (existing) {
        if (process.platform !== 'win32') {
          try { chmodSync(tokenPath, 0o600); } catch { /* ignore */ }
        }
        return { token: existing, tokenPath, source: 'file' };
      }
    } catch { /* ignore and regenerate */ }
  }
  const token = randomBytes(32).toString('hex');
  const dir = dirname(tokenPath);
  mkdirSync(dir, process.platform !== 'win32' ? { recursive: true, mode: 0o700 } : { recursive: true });
  writeFileSync(tokenPath, `${token}\n`, process.platform !== 'win32' ? { encoding: 'utf-8', mode: 0o600 } : 'utf-8');
  if (process.platform !== 'win32') {
    try { chmodSync(tokenPath, 0o600); } catch { /* ignore */ }
  }
  return { token, tokenPath, source: 'generated' };
}

/** Addon Blender autonome (Blender 3.x / 4.x / 5.x) ouvrant un pont TCP JSON local authentifié 127.0.0.1:9876. */
export const BLENDER_ADDON_PYTHON = `bl_info = {
    "name": "France Student [ATG] MCP Bridge",
    "author": "France Student [ATG]",
    "version": (1, 1, 0),
    "blender": (3, 6, 0),
    "location": "View3D > Sidebar > France Student",
    "description": "Pont TCP JSON local authentifié (127.0.0.1:9876) pour piloter Blender via MCP fs_blender",
    "category": "Interface",
}

import bpy
import hmac
import io
import json
import os
import queue
import socket
import threading
import traceback
from contextlib import redirect_stdout

_server_sock = None
_server_thread = None
_running = False
_cmd_queue = queue.Queue()
_MAX_PAYLOAD_BYTES = 4 * 1024 * 1024

def _get_bridge_port():
    raw = os.environ.get("FS_ATG_BLENDER_PORT", "").strip()
    if raw:
        try:
            p = int(raw)
            if 1024 <= p <= 65535:
                return p
        except ValueError:
            pass
    return 9876

def _get_token_file_path():
    custom = os.environ.get("FS_ATG_BLENDER_TOKEN_FILE", "").strip()
    if custom:
        return custom
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
        return os.path.join(base, "fs-atg", "blender_bridge.token")
    return os.path.join(os.path.expanduser("~"), ".fs-atg", "blender_bridge.token")

def _load_bridge_token():
    env_tok = os.environ.get("FS_ATG_BLENDER_TOKEN", "").strip()
    if env_tok:
        return env_tok
    path = _get_token_file_path()
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""

def _handle_command(cmd):
    ctype = cmd.get("type", "")
    params = cmd.get("params") or {}
    if ctype == "get_scene_info":
        objs = []
        for o in bpy.context.scene.objects:
            objs.append({
                "name": o.name,
                "type": o.type,
                "location": [round(v, 4) for v in o.location],
                "scale": [round(v, 4) for v in o.scale],
                "materials": [m.name for m in getattr(o.data, "materials", []) if m],
            })
        return {
            "scene": bpy.context.scene.name,
            "engine": bpy.context.scene.render.engine,
            "frame_current": bpy.context.scene.frame_current,
            "object_count": len(objs),
            "objects": objs[:100],
        }
    if ctype == "get_object_info":
        name = params.get("name", "")
        o = bpy.data.objects.get(name)
        if not o:
            raise ValueError(f"Objet introuvable : {name}")
        info = {
            "name": o.name,
            "type": o.type,
            "location": [round(v, 4) for v in o.location],
            "rotation_euler": [round(v, 4) for v in o.rotation_euler],
            "scale": [round(v, 4) for v in o.scale],
            "modifiers": [m.name for m in o.modifiers],
            "materials": [m.name for m in getattr(o.data, "materials", []) if m],
        }
        if o.type == "MESH" and o.data:
            info["vertices"] = len(o.data.vertices)
            info["polygons"] = len(o.data.polygons)
        return info
    if ctype == "execute_code":
        if not _load_bridge_token():
            raise PermissionError("execute_code bloqué : authentification du pont Blender non configurée.")
        code = params.get("code", "")
        buf = io.StringIO()
        ns = {"bpy": bpy, "result": None}
        with redirect_stdout(buf):
            exec(code, ns, ns)
        return {"stdout": buf.getvalue()[:8000], "result": ns.get("result")}
    raise ValueError(f"Commande inconnue : {ctype}")

def _process_queue():
    while not _cmd_queue.empty():
        cmd, res_q = _cmd_queue.get_nowait()
        try:
            out = _handle_command(cmd)
            res_q.put({"status": "success", "result": out})
        except Exception as e:
            res_q.put({"status": "error", "message": str(e), "traceback": traceback.format_exc()[-1500:]})
    return 0.05 if _running else None

def _client_worker(conn):
    try:
        conn.settimeout(15.0)
        chunks = []
        total = 0
        cmd = None
        while True:
            data = conn.recv(65536)
            if not data:
                break
            total += len(data)
            if total > _MAX_PAYLOAD_BYTES:
                conn.sendall(json.dumps({"status": "error", "message": "Payload trop volumineux."}).encode("utf-8"))
                return
            chunks.append(data)
            try:
                cmd = json.loads(b"".join(chunks).decode("utf-8"))
                break
            except json.JSONDecodeError:
                continue
        if not chunks:
            return
        if cmd is None:
            cmd = json.loads(b"".join(chunks).decode("utf-8"))
        if not isinstance(cmd, dict):
            conn.sendall(json.dumps({"status": "error", "message": "Payload JSON invalide."}).encode("utf-8"))
            return
        expected_token = _load_bridge_token()
        if not expected_token:
            conn.sendall(json.dumps({
                "status": "error",
                "code": "auth_unconfigured",
                "message": "Authentification du pont Blender non configurée. Réexécute install_addon ou définis FS_ATG_BLENDER_TOKEN.",
            }).encode("utf-8"))
            return
        provided_token = cmd.get("token")
        if not isinstance(provided_token, str) or not provided_token or not hmac.compare_digest(provided_token, expected_token):
            conn.sendall(json.dumps({
                "status": "error",
                "code": "unauthorized",
                "message": "Jeton d'authentification manquant ou invalide pour le pont Blender.",
            }).encode("utf-8"))
            return
        res_q = queue.Queue()
        _cmd_queue.put((cmd, res_q))
        resp = res_q.get(timeout=120.0)
        conn.sendall(json.dumps(resp).encode("utf-8"))
    except Exception as e:
        try:
            conn.sendall(json.dumps({"status": "error", "message": str(e)}).encode("utf-8"))
        except Exception:
            pass
    finally:
        try:
            conn.close()
        except Exception:
            pass

def _accept_loop(port):
    global _server_sock, _running
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", port))
    s.listen(5)
    s.settimeout(0.5)
    _server_sock = s
    while _running:
        try:
            conn, _ = s.accept()
            threading.Thread(target=_client_worker, args=(conn,), daemon=True).start()
        except socket.timeout:
            continue
        except OSError:
            break

def start_bridge(port=None):
    global _running, _server_thread
    if _running:
        return
    if port is None:
        port = _get_bridge_port()
    _running = True
    _server_thread = threading.Thread(target=_accept_loop, args=(port,), daemon=True)
    _server_thread.start()
    bpy.app.timers.register(_process_queue, first_interval=0.05)

def stop_bridge():
    global _running, _server_sock
    _running = False
    if _server_sock:
        try:
            _server_sock.close()
        except Exception:
            pass
        _server_sock = None

class FSATG_OT_StartBridge(bpy.types.Operator):
    bl_idname = "fsatg.start_bridge"
    bl_label = "Démarrer le pont MCP (local authentifié)"
    def execute(self, context):
        port = _get_bridge_port()
        start_bridge(port)
        self.report({"INFO"}, f"Pont MCP France Student actif sur 127.0.0.1:{port}")
        return {"FINISHED"}

class FSATG_OT_StopBridge(bpy.types.Operator):
    bl_idname = "fsatg.stop_bridge"
    bl_label = "Arrêter le pont MCP"
    def execute(self, context):
        stop_bridge()
        self.report({"INFO"}, "Pont MCP arrêté")
        return {"FINISHED"}

class FSATG_PT_Panel(bpy.types.Panel):
    bl_label = "France Student [ATG]"
    bl_idname = "FSATG_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "France Student"
    def draw(self, context):
        layout = self.layout
        if _running:
            layout.label(text=f"Pont MCP actif : 127.0.0.1:{_get_bridge_port()}", icon="CHECKMARK")
            layout.operator("fsatg.stop_bridge", icon="CANCEL")
        else:
            layout.label(text="Pont MCP arrêté", icon="RADIOBUT_OFF")
            layout.operator("fsatg.start_bridge", icon="PLAY")

def register():
    bpy.utils.register_class(FSATG_OT_StartBridge)
    bpy.utils.register_class(FSATG_OT_StopBridge)
    bpy.utils.register_class(FSATG_PT_Panel)
    start_bridge()

def unregister():
    stop_bridge()
    bpy.utils.unregister_class(FSATG_PT_Panel)
    bpy.utils.unregister_class(FSATG_OT_StopBridge)
    bpy.utils.unregister_class(FSATG_OT_StartBridge)

if __name__ == "__main__":
    register()
`;

function resolvePathSafe(rawPath, workspaceRoot) {
  const cleaned = String(rawPath || '').trim();
  if (!cleaned) return null;
  if (isAbsolute(cleaned)) return resolve(cleaned);
  return workspaceRoot ? resolve(workspaceRoot, cleaned) : resolve(cleaned);
}

/** Détecte l'exécutable Blender installé sur Windows, macOS ou Linux. */
export function findBlenderExecutable() {
  const custom = String(process.env.FS_ATG_BLENDER_PATH || process.env.BLENDER_PATH || '').trim();
  if (custom && existsSync(custom)) return custom;

  if (process.platform === 'win32') {
    const bases = [
      join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation'),
      join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Blender Foundation'),
      join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam', 'steamapps', 'common', 'Blender'),
    ];
    const found = [];
    for (const base of bases) {
      if (!existsSync(base)) continue;
      const direct = join(base, 'blender.exe');
      if (existsSync(direct)) found.push(direct);
      try {
        for (const entry of readdirSync(base)) {
          const cand = join(base, entry, 'blender.exe');
          if (existsSync(cand)) found.push(cand);
        }
      } catch { /* ignore */ }
    }
    if (found.length) {
      // Préférer la version la plus récente (tri décroissant naturel)
      found.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      return found[0];
    }
  } else if (process.platform === 'darwin') {
    const macCand = '/Applications/Blender.app/Contents/MacOS/Blender';
    if (existsSync(macCand)) return macCand;
  } else {
    for (const p of ['/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender']) {
      if (existsSync(p)) return p;
    }
  }
  return null;
}

/** Vérifie si le pont TCP Blender local est joignable (timeout court 800 ms). */
export async function probeBlenderTcp(host = DEFAULT_HOST, port = undefined, timeoutMs = 800) {
  const endpoint = validateBlenderEndpoint(host, port);
  return await new Promise((resolveProbe) => {
    const sock = net.createConnection({ host: endpoint.host, port: endpoint.port });
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* ignore */ }
      resolveProbe(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => done(true));
    sock.on('timeout', () => done(false));
    sock.on('error', () => done(false));
  });
}

/** Envoie une commande JSON authentifiée au pont TCP Blender local. */
export async function sendBlenderTcpCommand(type, params = {}, { host = DEFAULT_HOST, port = undefined, timeoutMs = 30_000, token = undefined } = {}) {
  const endpoint = validateBlenderEndpoint(host, port);
  const allowLegacyUnauth = isTruthyEnv(process.env.FS_ATG_BLENDER_ALLOW_LEGACY_UNAUTH);
  const resolvedToken = (typeof token === 'string' && token.trim()) ? token.trim() : readBlenderToken();
  if (!resolvedToken && !allowLegacyUnauth) {
    throw new Error(
      'Jeton d’authentification du pont Blender introuvable. Réexécute action="install_addon" pour installer le pont authentifié (ou définis FS_ATG_BLENDER_TOKEN).',
    );
  }
  const payload = resolvedToken ? { type, params, token: resolvedToken } : { type, params };

  return await new Promise((resolveCmd, rejectCmd) => {
    const sock = net.createConnection({ host: endpoint.host, port: endpoint.port });
    const chunks = [];
    let settled = false;
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* ignore */ }
      if (err) rejectCmd(err);
      else resolveCmd(data);
    };
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => {
      sock.write(JSON.stringify(payload));
      sock.end();
    });
    sock.on('data', (chunk) => chunks.push(chunk));
    sock.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return finish(new Error('Réponse vide du pont TCP Blender.'));
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.status === 'error') {
          if (parsed.code === 'unauthorized' || parsed.code === 'auth_unconfigured') {
            return finish(new Error(
              `${parsed.message || 'Authentification du pont Blender refusée.'} Réexécute action="install_addon" et recharge l’addon dans Blender.`,
            ));
          }
          return finish(new Error(parsed.message || 'Erreur Blender'));
        }
        return finish(null, parsed?.result ?? parsed);
      } catch {
        return finish(new Error('Réponse JSON invalide du pont TCP Blender.'));
      }
    });
    sock.on('timeout', () => finish(new Error(`Délai dépassé (${timeoutMs} ms) sur le pont Blender ${endpoint.host}:${endpoint.port}.`)));
    sock.on('error', (err) => finish(new Error(`Pont Blender inaccessible (${endpoint.host}:${endpoint.port}) : ${err.message}`)));
  });
}

/** Exécute un script Python `bpy` en mode headless via `blender --background`. */
export async function runBlenderHeadless(pythonCode, { blenderPath = null, blendFile = null, timeoutMs = 90_000 } = {}) {
  const bin = blenderPath || findBlenderExecutable();
  if (!bin) {
    throw new Error('Blender introuvable sur ce PC. Installe Blender (https://www.blender.org/download/) ou définis FS_ATG_BLENDER_PATH.');
  }
  const tmpFile = join(tmpdir(), `fs-atg-blender-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.py`);
  writeFileSync(tmpFile, pythonCode, 'utf-8');
  try {
    const args = ['--background'];
    if (blendFile && existsSync(blendFile)) args.push(blendFile);
    args.push('--python-exit-code', '1', '--python', tmpFile);
    const { stdout, stderr } = await execFileAsync(bin, args, {
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, mode: 'headless', blenderPath: bin, stdout: String(stdout || '').slice(-8000), stderr: String(stderr || '').slice(-2000) };
  } finally {
    try { rmSync(tmpFile, { force: true }); } catch { /* ignore */ }
  }
}

export function buildCreateObjectPython(params = {}) {
  const kind = String(params.objectType || params.primitive || 'cube').toLowerCase();
  const name = JSON.stringify(String(params.name || `FS_${kind}`));
  const loc = Array.isArray(params.location) && params.location.length === 3 ? params.location.map(Number) : [0, 0, 0];
  const rot = Array.isArray(params.rotation) && params.rotation.length === 3 ? params.rotation.map(Number) : [0, 0, 0];
  const scl = Array.isArray(params.scale) && params.scale.length === 3 ? params.scale.map(Number) : [1, 1, 1];
  const ops = {
    cube: 'bpy.ops.mesh.primitive_cube_add(size=2, location=loc)',
    sphere: 'bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=loc)',
    icosphere: 'bpy.ops.mesh.primitive_ico_sphere_add(radius=1, location=loc)',
    cylinder: 'bpy.ops.mesh.primitive_cylinder_add(radius=1, depth=2, location=loc)',
    plane: 'bpy.ops.mesh.primitive_plane_add(size=4, location=loc)',
    cone: 'bpy.ops.mesh.primitive_cone_add(radius1=1, depth=2, location=loc)',
    torus: 'bpy.ops.mesh.primitive_torus_add(location=loc)',
    monkey: 'bpy.ops.mesh.primitive_monkey_add(location=loc)',
    camera: 'bpy.ops.object.camera_add(location=loc)',
    light: 'bpy.ops.object.light_add(type="AREA", location=loc)',
    text: 'bpy.ops.object.text_add(location=loc)',
  };
  const op = ops[kind] || ops.cube;
  const colorCode = Array.isArray(params.color) && params.color.length >= 3
    ? `
mat = bpy.data.materials.new(name=obj.name + "_Mat")
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
if bsdf:
    bsdf.inputs["Base Color"].default_value = (${Number(params.color[0])}, ${Number(params.color[1])}, ${Number(params.color[2])}, ${Number(params.color[3] ?? 1)})
obj.data.materials.append(mat)
`
    : '';
  return `import bpy
loc = (${loc.join(', ')})
${op}
obj = bpy.context.active_object
obj.name = ${name}
obj.rotation_euler = (${rot.join(', ')})
obj.scale = (${scl.join(', ')})
${colorCode}
result = {"name": obj.name, "type": obj.type, "location": list(obj.location), "scale": list(obj.scale)}
`;
}

export function buildMaterialPython(params = {}) {
  const objName = JSON.stringify(String(params.name || params.objectName || ''));
  const matName = JSON.stringify(String(params.materialName || 'FS_Material'));
  const col = Array.isArray(params.color) && params.color.length >= 3
    ? `(${Number(params.color[0])}, ${Number(params.color[1])}, ${Number(params.color[2])}, ${Number(params.color[3] ?? 1)})`
    : '(0.2, 0.5, 0.9, 1.0)';
  const metallic = Number(params.metallic ?? 0);
  const roughness = Number(params.roughness ?? 0.4);
  return `import bpy
obj = bpy.data.objects.get(${objName}) if ${objName} else bpy.context.active_object
if not obj or not hasattr(obj.data, "materials"):
    raise ValueError("Objet cible introuvable ou sans support matériaux.")
mat = bpy.data.materials.get(${matName}) or bpy.data.materials.new(name=${matName})
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
if bsdf:
    bsdf.inputs["Base Color"].default_value = ${col}
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = ${metallic}
    if "Roughness" in bsdf.inputs:
        bsdf.inputs["Roughness"].default_value = ${roughness}
if len(obj.data.materials) == 0:
    obj.data.materials.append(mat)
else:
    obj.data.materials[0] = mat
result = {"object": obj.name, "material": mat.name, "metallic": ${metallic}, "roughness": ${roughness}}
`;
}

export async function executeBlenderAction(params = {}, {
  permissionMode = 'acceptEdits',
  workspaceRoot = '',
  allowExecutePython = false,
} = {}) {
  const action = String(params?.action || 'status').trim().toLowerCase();
  if (!BLENDER_ACTIONS.includes(action)) {
    throw new Error(`Action fs_blender invalide : "${action}". Actions : ${BLENDER_ACTIONS.join(', ')}`);
  }
  if (permissionMode === 'plan' && !READ_ONLY_BLENDER_ACTIONS.has(action)) {
    throw new Error(`Action Blender "${action}" bloquée en mode Lecture seule (plan).`);
  }

  const { host, port } = validateBlenderEndpoint(params.host, params.port);

  if (action === 'status') {
    const blenderPath = findBlenderExecutable();
    let blenderVersion = null;
    if (blenderPath) {
      try {
        const { stdout } = await execFileAsync(blenderPath, ['--version'], { windowsHide: true, timeout: 6000 });
        blenderVersion = String(stdout || '').split(/\r?\n/)[0]?.trim() || null;
      } catch { /* ignore */ }
    }
    const liveConnected = await probeBlenderTcp(host, port);
    return {
      ok: true,
      action: 'status',
      installed: Boolean(blenderPath),
      blenderPath,
      blenderVersion,
      liveConnected,
      host,
      port,
      hint: !liveConnected
        ? 'Ouvre Blender et active l’addon "France Student [ATG] MCP Bridge" (action="install_addon") pour le pilotage temps réel, ou utilise le mode headless automatiquement.'
        : 'Pont Blender temps réel connecté !',
    };
  }

  if (action === 'install_addon') {
    let targetPath = resolvePathSafe(params.outputPath, workspaceRoot);
    if (!targetPath) {
      if (process.platform === 'win32') {
        const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
        const blenderRoot = join(appData, 'Blender Foundation', 'Blender');
        let verDir = null;
        if (existsSync(blenderRoot)) {
          const vers = readdirSync(blenderRoot).filter((d) => /^\d+\.\d+/.test(d)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
          if (vers.length) verDir = join(blenderRoot, vers[0], 'scripts', 'addons');
        }
        targetPath = verDir ? join(verDir, 'fs_atg_blender_bridge.py') : join(workspaceRoot || homedir(), 'fs_atg_blender_bridge.py');
      } else {
        targetPath = join(workspaceRoot || homedir(), 'fs_atg_blender_bridge.py');
      }
    }
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, BLENDER_ADDON_PYTHON, 'utf-8');
    const tokenInfo = getOrCreateBlenderToken();
    logEvent('info', 'blender', 'blender.install_addon', `Addon Blender écrit dans ${targetPath}.`);
    return {
      ok: true,
      action: 'install_addon',
      addonPath: targetPath,
      tokenPath: tokenInfo.tokenPath,
      tokenSource: tokenInfo.source,
      instructions: 'Dans Blender : Édition → Préférences → Extensions / Add-ons → recherche "France Student [ATG] MCP Bridge" et coche la case (ou Installer depuis le disque). Recharge l’addon si une ancienne version était active.',
    };
  }

  const live = await probeBlenderTcp(host, port);
  const blendFile = resolvePathSafe(params.blendFile, workspaceRoot);

  if (action === 'scene_info') {
    if (live) {
      const data = await sendBlenderTcpCommand('get_scene_info', {}, { host, port });
      return { ok: true, mode: 'live', ...data };
    }
    const res = await runBlenderHeadless(`import bpy, json
objs = [{"name": o.name, "type": o.type, "location": [round(v, 4) for v in o.location]} for o in bpy.context.scene.objects]
print("FS_JSON:" + json.dumps({"scene": bpy.context.scene.name, "engine": bpy.context.scene.render.engine, "object_count": len(objs), "objects": objs[:80]}))
`, { blendFile });
    const m = /FS_JSON:(\{[\s\S]*\})/.exec(res.stdout);
    return { ok: true, mode: 'headless', ...(m ? JSON.parse(m[1]) : { stdout: res.stdout }) };
  }

  if (action === 'object_info') {
    const name = String(params.name || params.objectName || '').trim();
    if (!name) throw new Error('Paramètre "name" requis pour object_info.');
    if (live) {
      const data = await sendBlenderTcpCommand('get_object_info', { name }, { host, port });
      return { ok: true, mode: 'live', ...data };
    }
    const res = await runBlenderHeadless(`import bpy, json
o = bpy.data.objects.get(${JSON.stringify(name)})
if not o: raise ValueError("Objet introuvable")
print("FS_JSON:" + json.dumps({"name": o.name, "type": o.type, "location": [round(v, 4) for v in o.location], "scale": [round(v, 4) for v in o.scale]}))
`, { blendFile });
    const m = /FS_JSON:(\{[\s\S]*\})/.exec(res.stdout);
    return { ok: true, mode: 'headless', ...(m ? JSON.parse(m[1]) : { stdout: res.stdout }) };
  }

  if (action === 'execute_python') {
    const execOptIn = Boolean(allowExecutePython || isTruthyEnv(process.env.FS_ATG_BLENDER_ALLOW_EXEC));
    if (!execOptIn) {
      throw new Error(
        'Action "execute_python" désactivée par défaut pour des raisons de sécurité. Définis FS_ATG_BLENDER_ALLOW_EXEC=1 (ou active allowExecutePython) pour autoriser l’exécution de code Python arbitraire dans Blender.',
      );
    }
    const code = String(params.code || '').trim();
    if (!code) throw new Error('Paramètre "code" Python requis pour execute_python.');
    if (live && !blendFile) {
      const data = await sendBlenderTcpCommand('execute_code', { code }, { host, port });
      logEvent('info', 'blender', 'blender.execute_python', 'Script bpy exécuté en direct dans Blender.');
      return { ok: true, mode: 'live', ...data };
    }
    const res = await runBlenderHeadless(code, { blendFile });
    logEvent('info', 'blender', 'blender.execute_python', 'Script bpy exécuté en mode headless.');
    return res;
  }

  if (action === 'create_object') {
    const code = buildCreateObjectPython(params);
    if (live) {
      const data = await sendBlenderTcpCommand('execute_code', { code }, { host, port });
      return { ok: true, mode: 'live', ...data };
    }
    const saveOut = resolvePathSafe(params.saveBlendPath, workspaceRoot);
    const fullCode = saveOut ? `${code}\nbpy.ops.wm.save_as_mainfile(filepath=${JSON.stringify(saveOut)})\n` : code;
    return await runBlenderHeadless(fullCode, { blendFile });
  }

  if (action === 'set_material') {
    const code = buildMaterialPython(params);
    if (live) {
      const data = await sendBlenderTcpCommand('execute_code', { code }, { host, port });
      return { ok: true, mode: 'live', ...data };
    }
    const saveOut = resolvePathSafe(params.saveBlendPath, workspaceRoot);
    const fullCode = saveOut ? `${code}\nbpy.ops.wm.save_as_mainfile(filepath=${JSON.stringify(saveOut)})\n` : code;
    return await runBlenderHeadless(fullCode, { blendFile });
  }

  if (action === 'viewport_screenshot' || action === 'render') {
    const outPath = resolvePathSafe(params.outputPath, workspaceRoot) || join(tmpdir(), `fs-blender-${Date.now()}.png`);
    mkdirSync(dirname(outPath), { recursive: true });
    const w = Math.max(256, Math.min(3840, Math.round(Number(params.width || (action === 'viewport_screenshot' ? 960 : 1280)))));
    const h = Math.max(256, Math.min(2160, Math.round(Number(params.height || (action === 'viewport_screenshot' ? 540 : 720)))));
    const samples = Math.max(4, Math.min(256, Math.round(Number(params.samples || (action === 'viewport_screenshot' ? 16 : 32)))));
    const engine = String(params.engine || '').toUpperCase();
    const code = `import bpy
s = bpy.context.scene
s.render.resolution_x = ${w}
s.render.resolution_y = ${h}
s.render.resolution_percentage = 100
s.render.filepath = ${JSON.stringify(outPath)}
s.render.image_settings.file_format = "PNG"
${engine === 'CYCLES' ? `s.render.engine = "CYCLES"\ns.cycles.samples = ${samples}` : ''}
if not s.camera:
    bpy.ops.object.camera_add(location=(5, -5, 4), rotation=(1.1, 0, 0.785))
    s.camera = bpy.context.active_object
bpy.ops.render.render(write_still=True)
result = {"path": ${JSON.stringify(outPath)}, "width": ${w}, "height": ${h}}
`;
    if (live && !blendFile) {
      await sendBlenderTcpCommand('execute_code', { code }, { host, port, timeoutMs: 120_000 });
    } else {
      await runBlenderHeadless(code, { blendFile, timeoutMs: 120_000 });
    }
    const bytes = existsSync(outPath) ? statSync(outPath).size : 0;
    const base64 = bytes > 0 && bytes <= 4 * 1024 * 1024 ? readFileSync(outPath).toString('base64') : null;
    return { ok: bytes > 0, action, mode: live && !blendFile ? 'live' : 'headless', path: outPath, width: w, height: h, bytes, base64 };
  }

  if (action === 'export') {
    const fmt = String(params.format || extname(params.outputPath || '').replace(/^\./, '') || 'glb').toLowerCase();
    const outPath = resolvePathSafe(params.outputPath, workspaceRoot) || join(workspaceRoot || tmpdir(), `scene_export.${fmt}`);
    mkdirSync(dirname(outPath), { recursive: true });
    let exportOp = `bpy.ops.export_scene.gltf(filepath=${JSON.stringify(outPath)}, export_format="GLB")`;
    if (fmt === 'gltf') exportOp = `bpy.ops.export_scene.gltf(filepath=${JSON.stringify(outPath)}, export_format="GLTF_SEPARATE")`;
    else if (fmt === 'fbx') exportOp = `bpy.ops.export_scene.fbx(filepath=${JSON.stringify(outPath)})`;
    else if (fmt === 'obj') exportOp = `bpy.ops.wm.obj_export(filepath=${JSON.stringify(outPath)})`;
    else if (fmt === 'stl') exportOp = `bpy.ops.wm.stl_export(filepath=${JSON.stringify(outPath)})`;
    const code = `import bpy\n${exportOp}\nresult = {"path": ${JSON.stringify(outPath)}, "format": ${JSON.stringify(fmt)}}\n`;
    if (live && !blendFile) {
      await sendBlenderTcpCommand('execute_code', { code }, { host, port, timeoutMs: 60_000 });
    } else {
      await runBlenderHeadless(code, { blendFile, timeoutMs: 60_000 });
    }
    return { ok: existsSync(outPath), action: 'export', format: fmt, path: outPath, bytes: existsSync(outPath) ? statSync(outPath).size : 0 };
  }

  throw new Error(`Action non gérée : ${action}`);
}
