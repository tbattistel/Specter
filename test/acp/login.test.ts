import { describe, expect, it } from 'vitest';
import { AgentLogins, resolveAgent } from '../../src/acp/index.js';

const agent = (loginCommand?: string) =>
  resolveAgent({ agents: { mine: { label: 'Mine', command: 'mine', loginCommand } } }, 'mine');
const WAITS = 'node -e "setTimeout(() => {}, 60000)"';
const cwd = process.cwd();

describe('AgentLogins', () => {
  it('resolves when the login command succeeds', async () => {
    await expect(
      new AgentLogins().login(agent('node -e "process.exit(0)"'), cwd),
    ).resolves.toBeUndefined();
  });

  it('reports what the command said when it fails', async () => {
    await expect(
      new AgentLogins().login(agent(`node -e "console.error('denied');process.exitCode=2"`), cwd),
    ).rejects.toThrow(/exit code 2\): denied/);
  });

  it('rejects an agent without a login command', async () => {
    await expect(new AgentLogins().login(agent(), cwd)).rejects.toThrow('no login command');
  });

  it('starting again replaces the login that was waiting', async () => {
    const logins = new AgentLogins();
    const first = expect(logins.login(agent(WAITS), cwd)).rejects.toThrow('started again');
    await logins.login(agent('node -e "process.exit(0)"'), cwd);
    await first;
  });

  it('stops a login that takes too long, and all of them on close', async () => {
    await expect(new AgentLogins(300).login(agent(WAITS), cwd)).rejects.toThrow('too long');
    const logins = new AgentLogins();
    const waiting = expect(logins.login(agent(WAITS), cwd)).rejects.toThrow('Specter stopped');
    logins.close();
    await waiting;
  });
});
