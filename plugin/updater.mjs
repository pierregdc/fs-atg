/**
 * Auto-Updater GitHub pour France Student [ATG]
 * Vérifie automatiquement les mises à jour sur pierregdc/fs-atg (branche main)
 * sans subir le rate-limit GitHub API (source primaire raw.githubusercontent.com + cache-buster)
 * et peut les installer automatiquement en arrière-plan sans jamais écraser :
 * - mcp_config.json (chemins spécifiques au PC de l'utilisateur)
 * - node_modules/ (sauf réinstallation npm si package.json change)
 * - .fsatg_* (état local, clés/sessions, politiques de modèles, mémoire, undo, logs)
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { syncAgentsRule } from './fs_core.mjs';
import { logEvent } from './logger.mjs';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));

export const GITHUB_REPO_OWNER = 'pierregdc';
export const GITHUB_REPO_NAME = 'fs-atg';
export const GITHUB_BRANCH = 'main';
const UPDATE_META_FILE = join(__dirname, '.fsatg_update_meta.json');

let updateInFlight = null;

/** Fichiers/dossiers qui ne doivent JAMAIS être écrasés lors d'une mise à jour. */
const PROTECTED_TOP_ENTRIES = new Set([
  'mcp_config.json',
  'node_modules',
  '.git',
  'wallpapers',
]);

function isProtectedEntry(name) {
  if (!name) return true;
  if (PROTECTED_TOP_ENTRIES.has(name)) return true;
  if (/^(?:\.fsatg|wallpapers|\.env|mcp_config\.json(?:\.|$))/i.test(name)) return true;
  return false;
}

export function readLocalPluginVersion(pluginDir = __dirname) {
  try {
    const pkg = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf-8'));
    return String(pkg?.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

export function readUpdateMeta(metaFile = UPDATE_META_FILE) {
  try {
    if (existsSync(metaFile)) {
      return JSON.parse(readFileSync(metaFile, 'utf-8'));
    }
  } catch { /* ignore */ }
  return { installedSha: null, lastCheckedAt: 0, lastResult: null };
}

function writeUpdateMeta(meta, metaFile = UPDATE_META_FILE) {
  try {
    writeFileSync(metaFile, JSON.stringify(meta, null, 2), 'utf-8');
  } catch { /* ignore */ }
}

/** Compare deux versions semver "x.y.z" → >0 si a > b, <0 si a < b, 0 si égal. */
export function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Vérifie sur GitHub si une version ou un commit plus récent est disponible sur main.
 * Utilise raw.githubusercontent.com (sans rate-limit, avec cache-buster) en source primaire
 * et api.github.com en enrichissement (non bloquant si rate-limité).
 */
export async function checkForGithubUpdate({ fetchImpl = fetch, force = false, pluginDir = __dirname, metaFile = UPDATE_META_FILE } = {}) {
  const localVersion = readLocalPluginVersion(pluginDir);
  const meta = readUpdateMeta(metaFile);
  const now = Date.now();
  if (!force && meta.lastResult?.localVersion === localVersion && compareSemver(meta.lastResult.remoteVersion, localVersion) >= 0 && now - Number(meta.lastCheckedAt || 0) < 2 * 60_000) {
    return { ...meta.lastResult, localVersion, cached: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  const ua = `FranceStudent-ATG/${localVersion}`;

  try {
    const pkgUrl = `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/${GITHUB_BRANCH}/plugin/package.json?t=${now}`;
    const commitUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/commits/${GITHUB_BRANCH}`;

    const [pkgRes, commitRes] = await Promise.all([
      fetchImpl(pkgUrl, {
        headers: { 'User-Agent': ua, 'Cache-Control': 'no-cache' },
        signal: controller.signal,
      }).catch(() => null),
      fetchImpl(commitUrl, {
        headers: { 'User-Agent': ua, Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      }).catch(() => null),
    ]);

    let remoteVersion = null;
    if (pkgRes && pkgRes.ok) {
      try {
        const remotePkg = await pkgRes.json();
        if (remotePkg?.version) remoteVersion = String(remotePkg.version).trim();
      } catch { /* ignore */ }
    }

    let remoteSha = '';
    let commitMessage = '';
    let commitDate = null;
    if (commitRes && commitRes.ok) {
      try {
        const commitData = await commitRes.json();
        remoteSha = String(commitData?.sha || '').trim();
        commitMessage = String(commitData?.commit?.message || '').split('\n')[0].trim();
        commitDate = commitData?.commit?.committer?.date || commitData?.commit?.author?.date || null;
      } catch { /* ignore */ }
    }

    if (!remoteVersion && !remoteSha) {
      const code = commitRes?.status || pkgRes?.status || 'réseau';
      throw new Error(`Impossible de joindre GitHub (${code})`);
    }

    const effectiveRemoteVersion = remoteVersion || localVersion;
    const shortSha = remoteSha ? remoteSha.slice(0, 7) : null;
    const versionNewer = compareSemver(effectiveRemoteVersion, localVersion) > 0;
    const shaChanged = Boolean(remoteSha && meta.installedSha && remoteSha !== meta.installedSha);
    const updateAvailable = versionNewer || (shaChanged && !!remoteVersion && compareSemver(remoteVersion, localVersion) === 0);

    const result = {
      ok: true,
      repo: `${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`,
      branch: GITHUB_BRANCH,
      localVersion,
      remoteVersion: effectiveRemoteVersion,
      installedSha: meta.installedSha ? String(meta.installedSha).slice(0, 7) : null,
      remoteSha: shortSha,
      fullRemoteSha: remoteSha || null,
      commitMessage,
      commitDate,
      updateAvailable,
      releaseUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/commits/${GITHUB_BRANCH}`,
      checkedAt: now,
    };

    // IMPORTANT : ne jamais écraser meta.installedSha lors d'un simple check (sinon on masque les commits suivants).
    writeUpdateMeta({
      ...meta,
      lastCheckedAt: now,
      lastResult: result,
    }, metaFile);
    return result;
  } catch (e) {
    return {
      ok: false,
      localVersion,
      updateAvailable: false,
      error: String(e?.message || e),
      checkedAt: now,
    };
  } finally {
    clearTimeout(timer);
  }
}

function copyTreeFiltered(srcDir, dstDir) {
  let copied = 0;
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir)) {
    if (isProtectedEntry(entry)) continue;
    const srcPath = join(srcDir, entry);
    const dstPath = join(dstDir, entry);
    const st = statSync(srcPath);
    if (st.isDirectory()) {
      copied += copyTreeFiltered(srcPath, dstPath);
    } else if (st.isFile()) {
      copyFileSync(srcPath, dstPath);
      copied++;
    }
  }
  return copied;
}

/**
 * Télécharge l'archive ZIP de la branche main sur GitHub, met à jour les fichiers
 * du plugin France Student [ATG] en préservant mcp_config.json, node_modules et .fsatg_*.
 */
export async function applyGithubUpdate({ fetchImpl = fetch, pluginDir = __dirname, metaFile = UPDATE_META_FILE } = {}) {
  if (updateInFlight) return await updateInFlight;
  updateInFlight = (async () => {
    const check = await checkForGithubUpdate({ fetchImpl, force: true, pluginDir, metaFile });
    const zipUrl = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/archive/refs/heads/${GITHUB_BRANCH}.zip?t=${Date.now()}`;
    const tempBase = join(tmpdir(), `fs-atg-update-${Date.now()}`);
    const zipPath = join(tempBase, 'update.zip');
    const extractDir = join(tempBase, 'extracted');

    mkdirSync(tempBase, { recursive: true });
    try {
      const res = await fetchImpl(zipUrl, {
        headers: { 'User-Agent': `FranceStudent-ATG/${readLocalPluginVersion(pluginDir)}` },
      });
      if (!res.ok) throw new Error(`Téléchargement GitHub échoué : HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1024) throw new Error('Archive ZIP GitHub invalide ou vide.');
      writeFileSync(zipPath, buf);

      mkdirSync(extractDir, { recursive: true });
      if (process.platform === 'win32') {
        await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
        ], { timeout: 60_000, windowsHide: true });
      } else {
        await execFileAsync('unzip', ['-qo', zipPath, '-d', extractDir], { timeout: 60_000 });
      }

      const roots = readdirSync(extractDir).filter((d) => statSync(join(extractDir, d)).isDirectory());
      if (!roots.length) throw new Error('Archive GitHub sans dossier racine.');
      const candidates = [
        resolve(extractDir, roots[0], 'plugin'),
        resolve(extractDir, roots[0], 'plugins', 'fs-atg'),
        resolve(extractDir, roots[0]),
      ];
      const sourcePluginDir = candidates.find((dir) => existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'mcp_server.mjs')));
      if (!sourcePluginDir) {
        throw new Error('Dossier du plugin (plugin/) introuvable dans l’archive GitHub.');
      }

      const oldPkgRaw = existsSync(join(pluginDir, 'package.json'))
        ? readFileSync(join(pluginDir, 'package.json'), 'utf-8')
        : '';
      const newPkgRaw = readFileSync(join(sourcePluginDir, 'package.json'), 'utf-8');
      if (compareSemver(readLocalPluginVersion(sourcePluginDir), readLocalPluginVersion(pluginDir)) < 0) {
        throw new Error('La version téléchargée est antérieure à la version installée.');
      }
      const depsChanged = (() => {
        try {
          const a = JSON.stringify(JSON.parse(oldPkgRaw).dependencies || {});
          const b = JSON.stringify(JSON.parse(newPkgRaw).dependencies || {});
          return a !== b;
        } catch {
          return true;
        }
      })();

      const filesUpdated = copyTreeFiltered(sourcePluginDir, pluginDir);

      let npmInstalled = false;
      if (depsChanged || !existsSync(join(pluginDir, 'node_modules'))) {
        const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        await execFileAsync(npmCmd, ['install', '--omit=dev', '--no-audit', '--no-fund'], {
          cwd: pluginDir,
          timeout: 120_000,
          windowsHide: true,
        });
        npmInstalled = true;
      }

      try { syncAgentsRule(); } catch { /* best-effort */ }

      const newVersion = readLocalPluginVersion(pluginDir);
      const now = Date.now();
      const meta = readUpdateMeta(metaFile);
      const finalResult = {
        ok: true,
        updated: true,
        autoApplied: false,
        localVersion: newVersion,
        remoteVersion: check.remoteVersion || newVersion,
        installedSha: check.fullRemoteSha ? check.fullRemoteSha.slice(0, 7) : null,
        remoteSha: check.remoteSha || null,
        commitMessage: check.commitMessage || '',
        filesUpdated,
        npmInstalled,
        restartRecommended: true,
        updateAvailable: false,
        checkedAt: now,
      };
      writeUpdateMeta({
        ...meta,
        installedSha: check.fullRemoteSha || meta.installedSha || null,
        lastCheckedAt: now,
        lastResult: finalResult,
      }, metaFile);
      logEvent('info', 'updater', 'update.applied', `Plugin mis à jour vers v${newVersion} (${filesUpdated} fichiers, commit ${check.remoteSha || 'main'}).`);
      return finalResult;
    } finally {
      try { rmSync(tempBase, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  })().finally(() => {
    updateInFlight = null;
  });
  return await updateInFlight;
}

/**
 * Vérifie GitHub et, si `autoApply` est vrai et qu'une mise à jour existe,
 * télécharge et installe automatiquement la mise à jour en arrière-plan.
 */
export async function checkAndAutoApplyGithubUpdate({
  autoApply = true,
  fetchImpl = fetch,
  pluginDir = __dirname,
  metaFile = UPDATE_META_FILE,
} = {}) {
  const check = await checkForGithubUpdate({ fetchImpl, force: true, pluginDir, metaFile });
  if (autoApply && check.ok && check.updateAvailable) {
    logEvent('info', 'updater', 'update.auto_start', `Mise à jour GitHub détectée (v${check.localVersion} → v${check.remoteVersion}) : installation automatique…`);
    const applied = await applyGithubUpdate({ fetchImpl, pluginDir, metaFile });
    return { ...applied, autoApplied: true };
  }
  return check;
}
