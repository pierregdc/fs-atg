/**
 * Auto-Updater GitHub pour France Student [ATG]
 * Vérifie les mises à jour via les releases taguées GitHub sur pierregdc/fs-atg
 * (avec vérification SHA-256 quand une somme de contrôle est publiée) et refuse
 * le téléchargement mutable main.zip ainsi que tout npm install automatique non sollicité.
 * Préserve toujours :
 * - mcp_config.json (chemins spécifiques au PC de l'utilisateur)
 * - node_modules/ (sauf réinstallation explicite avec allowNpmInstall: true)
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
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { syncAgentsRule } from './fs_core.mjs';
import { logEvent } from './logger.mjs';
import { resolveCmdExecution } from './process_runner.mjs';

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
 * Vérifie sur GitHub si une release taguée plus récente est disponible (releases/latest)
 * et récupère l'empreinte SHA-256 éventuelle publiée en asset de release.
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
    const releaseUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
    const relRes = await fetchImpl(releaseUrl, {
      headers: { 'User-Agent': ua, Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    }).catch(() => null);

    let remoteVersion = null;
    let releaseTag = null;
    let releaseZipUrl = null;
    let expectedSha256 = null;
    let commitMessage = '';
    let commitDate = null;
    let htmlUrl = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;

    if (relRes && relRes.ok) {
      const rel = await relRes.json().catch(() => null);
      if (rel?.tag_name && /^v?\d+\.\d+\.\d+/i.test(rel.tag_name)) {
        releaseTag = String(rel.tag_name).trim();
        remoteVersion = releaseTag.replace(/^v/i, '');
        commitMessage = String(rel.name || rel.tag_name).trim();
        commitDate = rel.published_at || null;
        htmlUrl = rel.html_url || htmlUrl;
        releaseZipUrl = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/archive/refs/tags/${encodeURIComponent(releaseTag)}.zip`;
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        const sumAsset = assets.find((a) => /sha256|checksum/i.test(String(a?.name || '')) && /^https:\/\/github\.com\//i.test(String(a?.browser_download_url || '')));
        if (sumAsset) {
          const sumRes = await fetchImpl(sumAsset.browser_download_url, { headers: { 'User-Agent': ua }, signal: controller.signal }).catch(() => null);
          if (sumRes?.ok) {
            const sumText = await sumRes.text().catch(() => '');
            const m = sumText.match(/\b([a-f0-9]{64})\b/i);
            if (m) expectedSha256 = m[1].toLowerCase();
          }
        }
      }
    }

    if (!remoteVersion) {
      const code = relRes?.status || 'aucune release taguée';
      const fallbackResult = {
        ok: true,
        repo: `${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`,
        branch: GITHUB_BRANCH,
        localVersion,
        remoteVersion: localVersion,
        releaseTag: null,
        updateAvailable: false,
        note: `Vérification basée sur les releases taguées (${code}).`,
        releaseUrl: htmlUrl,
        checkedAt: now,
      };
      writeUpdateMeta({ ...meta, lastCheckedAt: now, lastResult: fallbackResult }, metaFile);
      return fallbackResult;
    }

    const versionNewer = compareSemver(remoteVersion, localVersion) > 0;
    const result = {
      ok: true,
      repo: `${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`,
      branch: GITHUB_BRANCH,
      localVersion,
      remoteVersion,
      releaseTag,
      releaseZipUrl,
      expectedSha256,
      installedSha: meta.installedSha ? String(meta.installedSha) : null,
      remoteSha: releaseTag,
      commitMessage,
      commitDate,
      updateAvailable: versionNewer,
      releaseUrl: htmlUrl,
      checkedAt: now,
    };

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
 * Télécharge l'archive ZIP d'une release taguée GitHub (refuse main.zip), vérifie
 * l'empreinte SHA-256 si présente/fournie, et met à jour les fichiers du plugin
 * France Student [ATG] en préservant mcp_config.json, node_modules et .fsatg_*.
 */
export async function applyGithubUpdate({
  fetchImpl = fetch,
  pluginDir = __dirname,
  metaFile = UPDATE_META_FILE,
  expectedSha256 = null,
  allowNpmInstall = false,
} = {}) {
  if (updateInFlight) return await updateInFlight;
  updateInFlight = (async () => {
    const check = await checkForGithubUpdate({ fetchImpl, force: true, pluginDir, metaFile });
    if (!check?.ok || !check?.releaseZipUrl || !check?.releaseTag) {
      throw new Error('Aucune release taguée vérifiable disponible sur GitHub (refus du téléchargement mutable main.zip).');
    }
    const zipUrl = check.releaseZipUrl;
    const requiredHash = String(expectedSha256 || check.expectedSha256 || '').trim().toLowerCase() || null;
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
      const actualSha256 = createHash('sha256').update(buf).digest('hex');
      if (requiredHash && actualSha256 !== requiredHash) {
        throw new Error(`Empreinte SHA-256 invalide (attendu ${requiredHash.slice(0, 12)}…, reçu ${actualSha256.slice(0, 12)}…).`);
      }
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
      if (allowNpmInstall && (depsChanged || !existsSync(join(pluginDir, 'node_modules')))) {
        const npmExec = resolveCmdExecution(
   process.platform === 'win32' ? 'npm.cmd' : 'npm',
          ['install', '--omit=dev', '--no-audit', '--no-fund'],
        );
        await execFileAsync(npmExec.command, npmExec.args, {
          windowsVerbatimArguments: Boolean(npmExec.verbatimArgs),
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
        installedSha: check.releaseTag || null,
        remoteSha: check.releaseTag || null,
        archiveSha256: actualSha256,
        commitMessage: check.commitMessage || '',
        filesUpdated,
        npmInstalled,
        npmInstallRequired: depsChanged && !npmInstalled,
        restartRecommended: true,
        updateAvailable: false,
        checkedAt: now,
      };
      writeUpdateMeta({
        ...meta,
        installedSha: check.releaseTag || meta.installedSha || null,
        lastCheckedAt: now,
        lastResult: finalResult,
      }, metaFile);
      logEvent('info', 'updater', 'update.applied', `Plugin mis à jour vers v${newVersion} (${filesUpdated} fichiers, tag ${check.releaseTag}, sha256=${actualSha256.slice(0, 12)}).`);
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
  autoApply = false,
  fetchImpl = fetch,
  pluginDir = __dirname,
  metaFile = UPDATE_META_FILE,
} = {}) {
  const check = await checkForGithubUpdate({ fetchImpl, force: true, pluginDir, metaFile });
  if (autoApply && check.ok && check.updateAvailable && check.expectedSha256) {
    logEvent('info', 'updater', 'update.auto_start', `Release taguée vérifiable détectée (${check.releaseTag}) : mise à jour…`);
    const applied = await applyGithubUpdate({ fetchImpl, pluginDir, metaFile, expectedSha256: check.expectedSha256, allowNpmInstall: false });
    return { ...applied, autoApplied: true };
  }
  return check;
}
