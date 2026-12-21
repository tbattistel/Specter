// Builds the standalone `specter` binary for the platform it runs on, with Node's
// single-executable application (SEA) feature: the CLI and server are bundled into one
// CommonJS file, the built UI (dist/web) and the skills are embedded as assets, and the
// result is injected into a copy of the running Node binary.
//
// Node doesn't support single executables on Intel Macs (dyld refuses the injected binary:
// "unsupported thread-local, larger than 4GB"), so there the binary is built with Bun's
// compiler instead: the same bundle, with the assets passed in as base64 strings.
//
// Usage: npm run build:binary   (runs `vite build` first)
// Env:   SPECTER_VERSION  version to report (default: package.json); a leading "v" is dropped
//        SPECTER_COMMIT   commit to report (default: GITHUB_SHA or `git rev-parse HEAD`)
//        SPECTER_BUILD_WITH=bun  use Bun on any platform (`bun` must be on PATH)
// Output: dist/binary/specter-<linux|darwin|windows>-<x64|arm64>[.exe]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'dist', 'binary');
const pkg = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'));

const os = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[process.platform];
const arch = { x64: 'x64', arm64: 'arm64' }[process.arch];
if (!os || !arch) throw new Error(`can't build a binary for ${process.platform}-${process.arch}`);
const name = `specter-${os}-${arch}${os === 'windows' ? '.exe' : ''}`;

const version = (process.env.SPECTER_VERSION || pkg.version).replace(/^v/, '');
let commit = process.env.SPECTER_COMMIT || process.env.GITHUB_SHA;
if (!commit) {
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  } catch {
    commit = 'unknown';
  }
}
commit = commit.slice(0, 7);

const web = path.join(repo, 'dist', 'web');
if (!existsSync(path.join(web, 'index.html')))
  throw new Error('dist/web is missing: run `npm run build:web` first');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// The files to embed: every file of the built UI under web/ and every file under skills/.
const assets = {};
const add = (dir, prefix) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) add(abs, `${prefix}${entry.name}/`);
    else assets[`${prefix}${entry.name}`] = abs;
  }
};
add(web, 'web/');
add(path.join(repo, 'skills'), 'skills/');

const exe = path.join(out, name);
const useBun = process.env.SPECTER_BUILD_WITH === 'bun' || (os === 'darwin' && arch === 'x64');
if (useBun) buildWithBun();
else await buildWithNode();

async function buildWithNode() {
  // 1. One CommonJS bundle. import.meta.url has no CommonJS equivalent, so it points at the
  //    bundle itself; the code that needs files reads the embedded assets instead.
  const bundle = path.join(out, 'specter.cjs');
  await build({
    entryPoints: [path.join(repo, 'src', 'cli', 'standalone.ts')],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    legalComments: 'none',
    logLevel: 'warning',
    define: {
      __SPECTER_BUILD__: JSON.stringify({ version, commit }),
      'import.meta.url': '__specter_import_meta_url',
    },
    banner: {
      js: 'const __specter_import_meta_url = require("node:url").pathToFileURL(__filename).href;',
    },
  });

  // 2. The assets, plus index.json listing them (node:sea can't list assets on every
  //    Node version).
  const index = path.join(out, 'index.json');
  writeFileSync(index, JSON.stringify(Object.keys(assets).sort()));
  const seaAssets = { ...assets, 'index.json': index };

  // 3. The SEA blob.
  const blob = path.join(out, 'sea-prep.blob');
  const config = path.join(out, 'sea-config.json');
  writeFileSync(
    config,
    JSON.stringify(
      {
        main: bundle,
        output: blob,
        disableExperimentalSEAWarning: true,
        useSnapshot: false,
        useCodeCache: false,
        assets: seaAssets,
      },
      null,
      2,
    ),
  );
  execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

  // 4. Inject it into a copy of this Node binary. macOS needs the signature removed first
  //    and an ad-hoc one added back, or the binary is killed on launch (Apple silicon).
  copyFileSync(process.execPath, exe);
  if (os === 'darwin') execFileSync('codesign', ['--remove-signature', exe], { stdio: 'inherit' });
  const { inject } = require('postject');
  await inject(exe, 'NODE_SEA_BLOB', readFileSync(blob), {
    sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    machoSegmentName: os === 'darwin' ? 'NODE_SEA' : undefined,
    overwrite: true,
  });
  if (os === 'darwin') execFileSync('codesign', ['--sign', '-', exe], { stdio: 'inherit' });
}

function buildWithBun() {
  // The entry sets the assets, then loads the CLI (a dynamic import, so it runs second).
  const encoded = Object.fromEntries(
    Object.entries(assets).map(([key, abs]) => [key, readFileSync(abs).toString('base64')]),
  );
  writeFileSync(path.join(out, 'assets.json'), JSON.stringify(encoded));
  const entry = path.join(out, 'bun-entry.mjs');
  const cli = path.relative(out, path.join(repo, 'src', 'cli', 'standalone.ts'));
  writeFileSync(
    entry,
    `import assets from './assets.json' with { type: 'json' };\n` +
      `globalThis.__SPECTER_ASSETS__ = assets;\n` +
      `await import(${JSON.stringify(`./${cli.split(path.sep).join('/')}`)});\n`,
  );
  const target = `bun-${os}-${arch}`;
  execFileSync(
    'bun',
    [
      'build',
      '--compile',
      `--target=${target}`,
      '--define',
      `__SPECTER_BUILD__=${JSON.stringify({ version, commit })}`,
      entry,
      '--outfile',
      exe,
    ],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );
}

const sha = createHash('sha256').update(readFileSync(exe)).digest('hex');
const mb = (statSync(exe).size / 1024 / 1024).toFixed(1);
console.log(
  `Built ${path.relative(repo, exe)} (specter ${version}, ${commit}, ${useBun ? 'Bun' : `Node ${process.version}`}, ${mb} MB)`,
);
console.log(`sha256 ${sha}`);
