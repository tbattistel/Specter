import { homedir } from 'node:os';
import path from 'node:path';
import { readJson } from '../store/fsutil.js';
import { plansDir } from '../store/paths.js';
import { mergeReviewRisk, type ReviewRiskConfig } from '../review/risk.js';
import type { PermissionPolicy } from './permissions.js';

/** How to start one ACP agent over stdio. */
export interface AgentSpec {
  command: string;
  args?: string[];
  /** Extra environment variables, merged over the current environment. */
  env?: Record<string, string>;
  /** Overrides the config-wide permission policy for this agent. */
  permissions?: PermissionPolicy;
  /** Shown in the agent picker. */
  label?: string;
}

/** The shape of `~/.specter/config.json` and `.plans/specter.config.json`. */
export interface SpecterConfig {
  /** Agent name used when none is picked. */
  defaultAgent?: string;
  /** Default permission policy for every agent. */
  permissions?: PermissionPolicy;
  /** Per-run timeout in seconds; 0 turns it off. */
  timeoutSeconds?: number;
  /** List the repo's agent rule files (AGENTS.md, CLAUDE.md, …) in task prompts. Default true. */
  repoRules?: boolean;
  agents?: Record<string, AgentSpec>;
  /** Risk rules for review cards and reviews: built-ins to turn off, rules to add. */
  reviewRisk?: ReviewRiskConfig;
}

export interface ResolvedAgent extends AgentSpec {
  name: string;
  args: string[];
  env: Record<string, string>;
  permissions: PermissionPolicy;
  builtIn: boolean;
}

/**
 * Built-in agents. Codex runs through the `codex-acp` adapter
 * (`@agentclientprotocol/codex-acp`). Cursor's CLI has an ACP mode, started with
 * `agent acp` (cursor.com/docs/cli/acp; older installs name the binary `cursor-agent`,
 * which takes the same subcommand). Claude Code runs through the `claude-agent-acp`
 * adapter (`@agentclientprotocol/claude-agent-acp`), which uses Claude Code's own login.
 */
export const BUILT_IN_AGENTS: Readonly<Record<string, AgentSpec>> = {
  codex: { label: 'Codex', command: 'codex-acp', args: [] },
  cursor: { label: 'Cursor', command: 'agent', args: ['acp'] },
  claude: { label: 'Claude Code', command: 'claude-agent-acp', args: [] },
};

export const DEFAULT_PERMISSIONS: PermissionPolicy = 'allow';
export const DEFAULT_TIMEOUT_SECONDS = 60 * 60;

export function userConfigFile(home: string = homedir()): string {
  return path.join(home, '.specter', 'config.json');
}

export function repoConfigFile(root: string): string {
  return path.join(plansDir(root), 'specter.config.json');
}

async function readConfig(file: string): Promise<SpecterConfig> {
  try {
    const cfg = await readJson<SpecterConfig>(file, {});
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      throw new Error('expected a JSON object');
    }
    return cfg;
  } catch (e) {
    throw new Error(`${file}: ${(e as Error).message}`, { cause: e });
  }
}

/** Repo config wins over user config; agents are merged by name, field by field. */
export function mergeConfigs(...configs: SpecterConfig[]): SpecterConfig {
  const out: SpecterConfig = { agents: {} };
  for (const c of configs) {
    if (c.defaultAgent !== undefined) out.defaultAgent = c.defaultAgent;
    if (c.permissions !== undefined) out.permissions = c.permissions;
    if (c.timeoutSeconds !== undefined) out.timeoutSeconds = c.timeoutSeconds;
    if (c.repoRules !== undefined) out.repoRules = c.repoRules;
    if (c.reviewRisk !== undefined) out.reviewRisk = mergeReviewRisk(out.reviewRisk, c.reviewRisk);
    for (const [name, spec] of Object.entries(c.agents ?? {})) {
      out.agents![name] = { ...out.agents![name], ...spec } as AgentSpec;
    }
  }
  return out;
}

export async function loadConfig(
  root: string,
  opts: { home?: string } = {},
): Promise<SpecterConfig> {
  const user = await readConfig(userConfigFile(opts.home));
  const repo = await readConfig(repoConfigFile(root));
  return mergeConfigs({ agents: { ...BUILT_IN_AGENTS } }, user, repo);
}

/** Every configured agent, built-ins first. */
export function listAgents(config: SpecterConfig): ResolvedAgent[] {
  return Object.keys(config.agents ?? {}).map((name) => resolveAgent(config, name));
}

export function resolveAgent(config: SpecterConfig, name?: string): ResolvedAgent {
  const agents = config.agents ?? {};
  const pick = name ?? config.defaultAgent ?? Object.keys(agents)[0];
  const spec = pick === undefined ? undefined : agents[pick];
  if (!pick || !spec) {
    const known = Object.keys(agents).join(', ') || 'none';
    throw new Error(
      `unknown agent "${pick ?? ''}". Configured agents: ${known}. Add custom agents under "agents" in .plans/specter.config.json as {"command", "args", "env"}.`,
    );
  }
  if (typeof spec.command !== 'string' || !spec.command) {
    throw new Error(`agent "${pick}" needs a "command" string`);
  }
  return {
    ...spec,
    name: pick,
    args: spec.args ?? [],
    env: spec.env ?? {},
    permissions: spec.permissions ?? config.permissions ?? DEFAULT_PERMISSIONS,
    builtIn: pick in BUILT_IN_AGENTS,
  };
}
