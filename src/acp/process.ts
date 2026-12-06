import { spawn, type ChildProcess } from 'node:child_process';

const isWindows = process.platform === 'win32';

/** Quote one argument for cmd.exe. */
function cmdQuote(arg: string): string {
  if (arg && !/[\s"&|<>^%()!]/.test(arg)) return arg;
  return `"${arg
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, '$1$1')
    .replace(/%/g, '"^%"')}"`;
}

/**
 * Start an agent process with piped stdio. On Windows, a command that isn't an `.exe`
 * (e.g. the `codex-acp.cmd` shim npm installs) is run through cmd.exe, since Node can't
 * spawn batch files directly. On other platforms the agent leads its own process group,
 * so `killTree` also stops anything it started.
 */
export function spawnAgent(
  command: string,
  args: string[],
  opts: { cwd: string; env: Record<string, string> },
): ChildProcess {
  const env = { ...process.env, ...opts.env };
  if (isWindows && !/\.exe$/i.test(command)) {
    const line = [command, ...args].map(cmdQuote).join(' ');
    return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
      cwd: opts.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(command, args, {
    cwd: opts.cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: !isWindows,
  });
}

/** Kill a process and its children. Safe to call more than once. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (isWindows) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
      .on('error', () => child.kill())
      .unref();
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}
