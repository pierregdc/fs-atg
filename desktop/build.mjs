import { build } from 'esbuild';
import { rcedit } from 'rcedit';
import {
  readdirSync,
  cpSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
await build({
  entryPoints: ['ui/client.js'],
  bundle: true,
  format: 'iife',
  target: 'chrome140',
  minify: true,
  legalComments: 'eof',
  outfile: 'ui/app.js',
});
copyFileSync('../plugin/assets/logo.svg', 'ui/logo.svg');
copyFileSync('../plugin/sidecars/fs_atg_panel/favicon.ico', 'icon.ico');
if (process.argv.includes('--package')) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 requis.');
  const out = resolve('dist/FS One');
  const app = join(out, 'resources/app');
  const plugin = join(out, 'resources/plugin');
  mkdirSync(app, { recursive: true });
  mkdirSync(plugin, { recursive: true });
  cpSync(dirname(require('electron')), out, {
    recursive: true,
    filter: (f) => !f.endsWith('default_app.asar'),
  });
  for (const name of [
    'workspace.mjs',
    'art.mjs',
    'main.mjs',
    'runtime.mjs',
    'preload.cjs',
    'icon.ico',
    'ui/index.html',
    'ui/app.js',
    'ui/style.css',
    'ui/app.css',
    'ui/logo.svg',
    'test/smoke.mjs',
  ]) {
    mkdirSync(dirname(join(app, name)), { recursive: true });
    copyFileSync(name, join(app, name));
  }
  const pkg = JSON.parse(readFileSync('package.json'));
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({
      name: pkg.name,
      main: pkg.main,
      type: pkg.type,
      version: pkg.version,
      productName: pkg.productName,
    }),
  );
  for (const name of [
    'fs_core',
    'tools_engine',
    'project_checkpoints',
    'credential_store',
    'logger',
    'memory_store',
  ]) {
    copyFileSync('../plugin/' + name + '.mjs', join(plugin, name + '.mjs'));
  }
  const logFile = join(plugin, 'logger.mjs');
  writeFileSync(
    logFile,
    readFileSync(logFile, 'utf8').replace(
      "join(__dirname, 'sidecars', 'fs_atg_panel', '.fsatg_logs.jsonl')",
      "join(process.env.FS_ATG_STATE_DIR || __dirname,'.fsatg_logs.jsonl')",
    ),
  );
  const licenses = join(out, 'licenses');
  mkdirSync(licenses, { recursive: true });
  const scopes = ['@codemirror', '@lezer', '@xterm', '@marijn'];
  for (const name of [
    'markdown-it',
    'lucide',
    'entities',
    'linkify-it',
    'mdurl',
    'punycode.js',
    'uc.micro',
    'argparse',
    'codemirror',
    'crelt',
    'style-mod',
    'w3c-keyname',
    '@types/markdown-it',
    ...scopes.flatMap((scope) => readdirSync('node_modules/' + scope).map((n) => scope + '/' + n)),
  ]) {
    const location = 'node_modules/' + name;
    if (!existsSync(location)) continue;
    const license = require('node:fs')
      .readdirSync(location)
      .find((f) => /^licen[sc]e/i.test(f));
    if (license) copyFileSync(join(location, license), join(licenses, name.replace('/', '-') + '.txt'));
  }
  for (const name of ['@lydell/node-pty', '@lydell/node-pty-win32-x64']) {
    cpSync(join('node_modules', name), join(app, 'node_modules', name), {
      recursive: true,
      filter: (f) => !f.endsWith('.pdb'),
    });
  }
  copyFileSync('../LICENSE', join(out, 'LICENSE.fs-atg.txt'));
  if (existsSync('README.md')) copyFileSync('README.md', join(out, 'Guide.md'));
  const exe = join(out, 'FS One.exe');
  rmSync(exe, { force: true });
  renameSync(join(out, 'electron.exe'), exe);
  await rcedit(exe, {
    icon: 'icon.ico',
    'version-string': {
      ProductName: 'FS One',
      FileDescription: 'FS One',
      OriginalFilename: 'FS One.exe',
      CompanyName: 'FS One',
    },
    'product-version': pkg.version,
    'file-version': pkg.version,
  });
  console.log(exe);
}
