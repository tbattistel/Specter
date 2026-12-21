import path from 'node:path';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { EXIT, main } from '../src/cli/main.js';

const root = path.resolve(import.meta.dirname, '..');

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('specter CLI', () => {
  it('--version prints the package version and build commit', async () => {
    const { code, out, err } = await run('--version');
    expect({ code, err }).toEqual({ code: EXIT.OK, err: '' });
    expect(out).toMatch(new RegExp(`^specter ${pkg.version.replace(/\./g, '\\.')} \\((\\w+)\\)$`));
    const json = JSON.parse((await run('-v', '--json')).out);
    expect(json).toEqual({ version: pkg.version, commit: expect.stringMatching(/^\w+$/) });
  });

  it('validate passes for both examples', async () => {
    for (const ex of ['examples/feature-dark-mode', 'examples/bug-login-crash']) {
      const r = await run('validate', path.join(root, ex));
      expect(r.code).toBe(EXIT.OK);
      expect(r.out).toMatch(/is valid$/);
    }
  });

  it('validate exits 1 with errors on stderr', async () => {
    const r = await run('validate', path.join(root, 'examples'));
    expect(r.code).toBe(EXIT.FAILED);
    expect(r.err).toMatch(/^plan\.json: not found/);
  });

  it('validate --json prints issues', async () => {
    const r = await run('validate', '--json', path.join(root, 'examples/bug-login-crash'));
    expect(JSON.parse(r.out)).toEqual({ ok: true, issues: [] });
  });

  it('unknown commands and options are usage errors', async () => {
    expect((await run('nope')).code).toBe(EXIT.USAGE);
    expect((await run('--nope')).code).toBe(EXIT.USAGE);
    expect((await run('validate')).code).toBe(EXIT.USAGE);
  });
});
