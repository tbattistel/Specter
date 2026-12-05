import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface LaunchEnv {
  platform: NodeJS.Platform;
  /** Running inside Windows Subsystem for Linux. */
  isWsl: boolean;
  /** `wslview` (from wslu) is on the PATH. */
  hasWslview: boolean;
}

export interface LaunchCommand {
  command: string;
  args: string[];
  /** Pass args to cmd.exe exactly as written (Windows only). */
  windowsVerbatimArguments?: boolean;
}

/**
 * The commands to try, in order, to open `url` in the default browser.
 * Pure, so the choice per platform is unit-tested.
 */
export function launchCommands(url: string, env: LaunchEnv): LaunchCommand[] {
  if (!/^https?:\/\/[^\s"]+$/.test(url)) throw new Error(`refusing to open a non-http URL: ${url}`);
  switch (env.platform) {
    case 'darwin':
      return [{ command: 'open', args: [url] }];
    case 'win32':
      return [
        // `start` treats the first quoted argument as a window title, hence the empty "".
        // Inside quotes cmd.exe leaves & and ? alone.
        {
          command: 'cmd.exe',
          args: ['/d', '/s', '/c', `"start "" "${url}""`],
          windowsVerbatimArguments: true,
        },
        { command: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] },
      ];
    default:
      if (env.isWsl) {
        const viaWindows: LaunchCommand[] = [
          // From WSL, interop passes each arg to cmd.exe; ^ escapes & for cmd.
          { command: 'cmd.exe', args: ['/c', 'start', '""', url.replace(/&/g, '^&')] },
          { command: 'explorer.exe', args: [url] },
        ];
        return env.hasWslview ? [{ command: 'wslview', args: [url] }, ...viaWindows] : viaWindows;
      }
      return [{ command: 'xdg-open', args: [url] }];
  }
}

export function detectWsl(): boolean {
  if (process.platform !== 'linux') return false;
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return true;
  try {
    return /microsoft|wsl/i.test(readFileSync('/proc/version', 'utf8'));
  } catch {
    return false;
  }
}

function onPath(cmd: string): boolean {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .some((dir) => dir && existsSync(path.join(dir, cmd)));
}

export function detectLaunchEnv(): LaunchEnv {
  const isWsl = detectWsl();
  return { platform: process.platform, isWsl, hasWslview: isWsl && onPath('wslview') };
}

/**
 * Pick the host the Windows browser should use for a server inside WSL. Localhost works
 * with WSL's default localhost forwarding and with mirrored networking; when Windows can't
 * reach it, fall back to the WSL VM's IP address and say why.
 */
export function chooseWslUrl(
  url: string,
  opts: { localhostReachable: boolean; vmIp?: string },
): { url: string; reason?: string } {
  if (opts.localhostReachable) return { url };
  if (!opts.vmIp) {
    return {
      url,
      reason: "Windows can't reach the server on localhost and the WSL IP address is unknown",
    };
  }
  return {
    url: url.replace(new URL(url).hostname, opts.vmIp),
    reason: `Windows can't reach the server on localhost (localhost forwarding may be off); using the WSL IP address ${opts.vmIp}`,
  };
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout) =>
      resolve(err ? undefined : stdout.trim()),
    );
  });
}

/**
 * Under WSL: can Windows reach `url`'s /api/health? Uses Windows' own curl.exe. The
 * access token (`?t=`) is carried over from `url`.
 */
export async function windowsCanReach(url: string): Promise<boolean> {
  const health = new URL('/api/health', url);
  const token = new URL(url).searchParams.get('t');
  if (token) health.searchParams.set('t', token);
  const code = await run(
    'curl.exe',
    ['-s', '-o', 'NUL', '-w', '%{http_code}', '--max-time', '2', health.href],
    4000,
  );
  return code === '200';
}

export async function wslVmIp(): Promise<string | undefined> {
  const out = await run('hostname', ['-I'], 2000);
  return out?.split(/\s+/)[0] || undefined;
}

export interface LaunchResult {
  ok: boolean;
  /** The URL actually opened (may differ under WSL). */
  url: string;
  command?: string;
  /** Why the WSL IP address was used, or why opening failed. */
  reason?: string;
}

/** Start one command; succeed if it is still running after a moment or exits with 0. */
function tryCommand(c: LaunchCommand): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };
    let child;
    try {
      child = spawn(c.command, c.args, {
        stdio: 'ignore',
        detached: process.platform !== 'win32',
        windowsHide: true,
        windowsVerbatimArguments: c.windowsVerbatimArguments,
      });
    } catch {
      return done(false);
    }
    child.once('error', () => done(false));
    child.once('exit', (code) => done(code === 0));
    setTimeout(() => {
      child.unref();
      done(true);
    }, 1500).unref();
  });
}

/** Open `url` in the user's default browser. Never throws. */
export async function openInBrowser(
  url: string,
  env: LaunchEnv = detectLaunchEnv(),
): Promise<LaunchResult> {
  let target = url;
  let reason: string | undefined;
  if (env.isWsl) {
    const chosen = chooseWslUrl(url, {
      localhostReachable: await windowsCanReach(url),
      vmIp: await wslVmIp(),
    });
    target = chosen.url;
    reason = chosen.reason;
  }
  for (const c of launchCommands(target, env)) {
    if (await tryCommand(c)) return { ok: true, url: target, command: c.command, reason };
  }
  return { ok: false, url: target, reason: reason ?? 'no browser could be started' };
}
