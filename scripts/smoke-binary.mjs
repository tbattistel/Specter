// Smoke test for a standalone binary: it runs with no Node on its PATH, reports its
// version, validates the example plans, starts the server and serves the UI, runs one task
// through an ACP agent (the mock agent, run by this script's Node), installs the skills,
// and stops the server.
//
// Usage: node scripts/smoke-binary.mjs <binary> [<expected version>]
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [binaryArg, expectedVersion] = process.argv.slice(2);
if (!binaryArg) throw new Error('usage: node scripts/smoke-binary.mjs <binary> [<version>]');
const binary = path.resolve(binaryArg);

const base = mkdtempSync(path.join(tmpdir(), 'specter-smoke-'));
const home = path.join(base, 'home');
const root = path.join(base, 'repo');

// A PATH with no Node on it, so the binary can't lean on one.
const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const noNodePath = (process.env[pathKey] ?? '')
  .split(path.delimiter)
  .filter((d) => d && !existsSync(path.join(d, nodeName)))
  .join(path.delimiter);
const env = {
  ...process.env,
  [pathKey]: noNodePath,
  HOME: home,
  USERPROFILE: home,
  SPECTER_HOME: path.join(home, '.specter'),
};
delete env.SPECTER_NO_SERVER;

let failed = false;
function step(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(
      () => console.log(`ok   ${name}`),
      (e) => {
        failed = true;
        console.log(`FAIL ${name}: ${e.message}`);
      },
    );
}

function specter(...args) {
  const r = spawnSync(binary, args, { env, encoding: 'utf8', timeout: 60_000, windowsHide: true });
  if (r.error) throw r.error;
  if (r.status !== 0)
    throw new Error(`specter ${args.join(' ')} exited ${r.status}: ${r.stderr || r.stdout}`);
  return r.stdout;
}

function check(cond, message) {
  if (!cond) throw new Error(message);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The repo: one approved plan, and the mock ACP agent as its default agent.
cpSync(path.join(repo, 'examples', 'feature-dark-mode'), path.join(root, '.plans', 'dark-mode'), {
  recursive: true,
});
const planFile = path.join(root, '.plans', 'dark-mode', 'plan.json');
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
delete plan.$schema;
writeFileSync(planFile, JSON.stringify({ ...plan, id: 'dark-mode', status: 'approved' }, null, 2));
writeFileSync(
  path.join(root, '.plans', 'specter.config.json'),
  JSON.stringify({
    defaultAgent: 'mock',
    agents: {
      mock: { command: process.execPath, args: [path.join(repo, 'test', 'mock-acp-agent.mjs')] },
    },
  }),
);

let url;
try {
  await step('--version', () => {
    const text = specter('--version').trim();
    const json = JSON.parse(specter('--version', '--json'));
    console.log(`     ${text}`);
    check(/^specter \S+ \(\w+\)$/.test(text), `unexpected output "${text}"`);
    if (expectedVersion)
      check(json.version === expectedVersion.replace(/^v/, ''), `version is ${json.version}`);
    check(json.commit && json.commit !== 'unknown', 'no build commit');
  });

  for (const example of ['feature-dark-mode', 'bug-login-crash'])
    await step(`validate examples/${example}`, () =>
      specter('validate', path.join(repo, 'examples', example)),
    );

  await step('start the server and fetch the UI', async () => {
    url = JSON.parse(specter('open', '--print-url', '--json', '--root', root)).url;
    const html = await (await fetch(url)).text();
    check(html.includes('id="app"'), 'no app root in the page');
    const asset = /(\/assets\/[\w.-]+\.js)/.exec(html)?.[1];
    check(asset, 'the page links no script');
    const res = await fetch(new URL(asset, url));
    check(res.ok && (await res.text()).length > 1000, `${asset} answered ${res.status}`);
  });

  await step('run a task through an ACP agent', async () => {
    check(url, 'no server');
    const origin = new URL(url).origin;
    const token = new URL(url).searchParams.get('t');
    const headers = { 'x-specter-token': token, 'content-type': 'application/json' };
    const taskId = plan.tasks[0].id;
    const res = await fetch(`${origin}/api/plans/dark-mode/runs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ taskIds: [taskId] }),
    });
    const body = await res.text();
    check(res.status === 201, `starting the run answered ${res.status}: ${body}`);
    const { run } = JSON.parse(body);
    let current = run;
    for (let i = 0; i < 120 && current.status === 'running'; i++) {
      await sleep(250);
      current = await (
        await fetch(`${origin}/api/plans/dark-mode/runs/${run.id}`, { headers })
      ).json();
    }
    check(
      current.status === 'done' && current.tasks.every((t) => t.status === 'succeeded'),
      `the run ended ${JSON.stringify(current)}`,
    );
  });

  await step('install-skills', () => {
    specter('install-skills', '--claude', '--home', home);
    for (const skill of ['make-plan', 'open-plan'])
      check(
        existsSync(path.join(home, '.claude', 'skills', skill, 'SKILL.md')),
        `${skill} not installed`,
      );
  });
} finally {
  await step('stop', () => specter('stop', '--root', root));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
}

if (failed) {
  console.log('Smoke test failed.');
  process.exit(1);
}
console.log(`Smoke test passed: ${path.basename(binary)}`);
