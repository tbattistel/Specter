import { spawn, type ChildProcess } from 'node:child_process';
import type { ResolvedAgent } from './config.js';
import { killTree } from './process.js';

/** Long enough to find a password and a second factor. */
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;
const OUTPUT_TAIL = 2000;

/**
 * Runs agents' login commands, such as `claude auth login`. The command opens the browser
 * itself and exits once the person has signed in, so no terminal is needed.
 */
export class AgentLogins {
  private running = new Map<string, { child: ChildProcess; stop: (why: string) => void }>();

  constructor(private readonly timeoutMs = LOGIN_TIMEOUT_MS) {}

  /**
   * Start the agent's login and wait for it to finish; rejects if it fails. Calling it
   * again for the same agent starts over, which reopens a sign-in page that was closed.
   */
  login(agent: ResolvedAgent, cwd: string): Promise<void> {
    const command = agent.loginCommand;
    const label = agent.label ?? agent.name;
    if (!command) return Promise.reject(new Error(`${label} has no login command`));
    this.running.get(agent.name)?.stop('Sign-in was started again.');
    return new Promise((resolve, reject) => {
      const child = spawn(command, {
        cwd,
        env: { ...process.env, ...agent.env },
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        // Its own process group, so killTree also stops what the shell started.
        detached: process.platform !== 'win32',
      });
      let output = '';
      const collect = (chunk: string) => (output = (output + chunk).slice(-OUTPUT_TAIL));
      child.stdout.setEncoding('utf8').on('data', collect);
      child.stderr.setEncoding('utf8').on('data', collect);

      const finish = (error?: string) => {
        clearTimeout(timer);
        if (this.running.get(agent.name)?.child === child) this.running.delete(agent.name);
        if (error) reject(new Error(error));
        else resolve();
      };
      const stop = (why: string) => {
        finish(why);
        killTree(child);
      };
      const timer = setTimeout(
        () => stop('Sign-in took too long and was stopped. Try again.'),
        this.timeoutMs,
      );
      this.running.set(agent.name, { child, stop });
      child.on('error', (e) => finish(`Could not run \`${command}\`: ${e.message}`));
      child.on('close', (code) => {
        const tail = output.trim();
        finish(
          code === 0
            ? undefined
            : `\`${command}\` didn't sign you in (exit code ${code})${tail ? `: ${tail}` : ''}`,
        );
      });
    });
  }

  /** Stop every login still waiting. */
  close(): void {
    for (const { stop } of [...this.running.values()]) stop('Specter stopped.');
  }
}
