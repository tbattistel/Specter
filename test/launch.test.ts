import { describe, expect, it } from 'vitest';
import { chooseWslUrl, launchCommands, type LaunchEnv } from '../src/launch/index.js';

const url = 'http://127.0.0.1:4321/plans/dark-mode?t=abc&x=1';
const env = (e: Partial<LaunchEnv>): LaunchEnv => ({
  platform: 'linux',
  isWsl: false,
  hasWslview: false,
  ...e,
});
const names = (e: Partial<LaunchEnv>) => launchCommands(url, env(e)).map((c) => c.command);

describe('launchCommands', () => {
  it('macOS uses open', () => {
    expect(launchCommands(url, env({ platform: 'darwin' }))).toEqual([
      { command: 'open', args: [url] },
    ]);
  });

  it('Linux uses xdg-open', () => {
    expect(launchCommands(url, env({}))).toEqual([{ command: 'xdg-open', args: [url] }]);
  });

  it('Windows uses start through cmd.exe, quoting the URL, with rundll32 as fallback', () => {
    const [first, second] = launchCommands(url, env({ platform: 'win32' }));
    expect(first).toEqual({
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', `"start "" "${url}""`],
      windowsVerbatimArguments: true,
    });
    expect(second?.command).toBe('rundll32.exe');
  });

  it('WSL prefers wslview, then cmd.exe start (escaping &), then explorer.exe', () => {
    expect(names({ isWsl: true, hasWslview: true })).toEqual([
      'wslview',
      'cmd.exe',
      'explorer.exe',
    ]);
    const cmds = launchCommands(url, env({ isWsl: true }));
    expect(cmds.map((c) => c.command)).toEqual(['cmd.exe', 'explorer.exe']);
    expect(cmds[0]?.args).toEqual(['/c', 'start', '""', url.replace('&', '^&')]);
  });

  it('refuses non-http URLs', () => {
    expect(() => launchCommands('file:///etc/passwd', env({}))).toThrow(/non-http/);
    expect(() => launchCommands('http://x/" & calc', env({}))).toThrow(/non-http/);
  });
});

describe('chooseWslUrl', () => {
  it('uses localhost when Windows can reach it', () => {
    expect(chooseWslUrl(url, { localhostReachable: true, vmIp: '172.20.1.2' })).toEqual({ url });
  });

  it('falls back to the WSL VM IP address with a reason', () => {
    const r = chooseWslUrl(url, { localhostReachable: false, vmIp: '172.20.1.2' });
    expect(r.url).toBe('http://172.20.1.2:4321/plans/dark-mode?t=abc&x=1');
    expect(r.reason).toMatch(/WSL IP address 172\.20\.1\.2/);
  });

  it('keeps localhost and explains when the IP is unknown', () => {
    const r = chooseWslUrl(url, { localhostReachable: false });
    expect(r.url).toBe(url);
    expect(r.reason).toMatch(/unknown/);
  });
});
