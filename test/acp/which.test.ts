import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  agentInstalled,
  defaultAgentName,
  findCommand,
  missingAgentMessage,
  pathValue,
  resolveAgent,
  type SpecterConfig,
} from '../../src/acp/index.js';

const isWindows = process.platform === 'win32';
const dir = await mkdtemp(path.join(tmpdir(), 'specter-which-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

/** A runnable file named like an npm-installed command on this OS. */
async function fakeCommand(folder: string, name: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  const file = path.join(folder, isWindows ? `${name}.cmd` : name);
  await writeFile(file, isWindows ? '@echo off\r\n' : '#!/bin/sh\n');
  if (!isWindows) await chmod(file, 0o755);
  return file;
}

const pathKey = isWindows ? 'Path' : 'PATH';
const withPath = (value: string) => ({
  ...process.env,
  PATH: undefined,
  Path: undefined,
  [pathKey]: value,
});

describe('findCommand on this OS', () => {
  it('finds nothing with an empty PATH', () => {
    expect(findCommand('claude-agent-acp', { env: withPath('') })).toBeUndefined();
    expect(findCommand('node', { env: withPath('') })).toBeUndefined();
  });

  it('finds a command in a folder on the PATH, as npm installs it', async () => {
    const bin = path.join(dir, 'bin');
    const file = await fakeCommand(bin, 'claude-agent-acp');
    expect(findCommand('claude-agent-acp', { env: withPath(bin) })?.toLowerCase()).toBe(
      file.toLowerCase(),
    );
  });

  it('reads the PATH on every call, so a later install is found', async () => {
    const later = path.join(dir, 'later');
    await mkdir(later);
    const env = withPath(later);
    expect(findCommand('codex-acp', { env })).toBeUndefined();
    await fakeCommand(later, 'codex-acp');
    expect(findCommand('codex-acp', { env })).toBeDefined();
  });

  it('checks a path with a folder in it as is', () => {
    expect(findCommand(process.execPath, { env: withPath('') })).toBeDefined();
    expect(findCommand(path.join(dir, 'nope', 'agent'), { env: withPath('') })).toBeUndefined();
  });

  it.skipIf(isWindows)('ignores a file that is not executable', async () => {
    const bin = path.join(dir, 'noexec');
    await mkdir(bin);
    await writeFile(path.join(bin, 'agent'), '#!/bin/sh\n');
    await chmod(path.join(bin, 'agent'), 0o644);
    expect(findCommand('agent', { env: withPath(bin) })).toBeUndefined();
  });
});

describe('pathValue', () => {
  it('reads Path in any case on Windows, PATH only elsewhere', () => {
    expect(pathValue({ Path: 'C:\\bin' }, 'win32')).toBe('C:\\bin');
    expect(pathValue({ PATH: '/usr/bin' }, 'win32')).toBe('/usr/bin');
    expect(pathValue({ Path: '/usr/bin' }, 'linux')).toBe('');
    expect(pathValue({ PATH: undefined, Path: 'C:\\bin' }, 'win32')).toBe('C:\\bin');
  });
});

describe('agent install status', () => {
  const config: SpecterConfig = {
    agents: {
      claude: {
        label: 'Claude Code',
        command: 'specter-test-missing-claude-agent-acp',
        installCommand: 'npm i -g @agentclientprotocol/claude-agent-acp',
      },
      here: { command: process.execPath },
    },
  };

  it('marks a missing command and names how to install it', () => {
    const claude = resolveAgent(config, 'claude');
    expect(agentInstalled(claude, dir)).toBe(false);
    expect(missingAgentMessage(claude)).toBe(
      "Claude Code can't start: the command \"specter-test-missing-claude-agent-acp\" isn't installed or isn't on the PATH. Install it with: npm i -g @agentclientprotocol/claude-agent-acp",
    );
    expect(agentInstalled(resolveAgent(config, 'here'), dir)).toBe(true);
  });

  it('defaults to the first installed agent unless config names one', () => {
    expect(defaultAgentName(config, dir)).toBe('here');
    expect(defaultAgentName({ ...config, defaultAgent: 'claude' }, dir)).toBe('claude');
  });
});
