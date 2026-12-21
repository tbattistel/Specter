import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { embeddedFile, embeddedPaths } from '../embedded.js';
import { writeFileAtomic } from '../store/fsutil.js';

export type AgentName = 'claude' | 'cursor' | 'codex';

/** Run by the prompt hook: prints unread page comments so they reach the agent. */
export const HOOK_COMMAND = 'specter inbox --all --hook';

export type FileStatus = 'created' | 'updated' | 'unchanged';

export interface AgentInstall {
  agent: AgentName;
  label: string;
  files: { path: string; status: FileStatus }[];
  notes: string[];
}

export interface InstallResult {
  agents: AgentInstall[];
  notes: string[];
}

interface AgentTarget {
  label: string;
  /** Folder whose existence means the agent is installed. */
  marker: (home: string) => string;
  skillsDir: (home: string) => string;
  /** The JSON file holding hooks, if the agent supports a prompt hook. */
  hooksFile?: (home: string) => string;
  notes: string[];
}

const TARGETS: Record<AgentName, AgentTarget> = {
  claude: {
    label: 'Claude Code',
    marker: (h) => path.join(h, '.claude'),
    skillsDir: (h) => path.join(h, '.claude', 'skills'),
    hooksFile: (h) => path.join(h, '.claude', 'settings.json'),
    notes: [],
  },
  cursor: {
    label: 'Cursor',
    marker: (h) => path.join(h, '.cursor'),
    skillsDir: (h) => path.join(h, '.cursor', 'skills'),
    notes: [
      'No prompt hook for Cursor: the skills tell the agent to run "specter inbox" at the start of every turn.',
    ],
  },
  codex: {
    label: 'Codex',
    marker: (h) => path.join(h, '.codex'),
    skillsDir: (h) => path.join(h, '.agents', 'skills'),
    hooksFile: (h) => path.join(process.env.CODEX_HOME || path.join(h, '.codex'), 'hooks.json'),
    notes: ['Codex asks you to review new hooks: run /hooks in Codex once to enable it.'],
  },
};

/** The skills/ folder shipped with Specter (next to package.json). */
export function bundledSkillsDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = path.join(dir, 'skills');
    if (existsSync(path.join(candidate, 'make-plan', 'SKILL.md'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('could not find the bundled skills folder');
    dir = parent;
  }
}

/** The agents whose folder exists in the home folder. */
export function detectAgents(home: string = homedir()): AgentName[] {
  return (Object.keys(TARGETS) as AgentName[]).filter((a) => existsSync(TARGETS[a].marker(home)));
}

/**
 * The skills shipped with Specter, by name: embedded in the standalone binary, or read
 * from the skills/ folder.
 */
export async function bundledSkills(): Promise<{ name: string; content: string }[]> {
  const embedded = embeddedPaths()
    .map((p) => /^skills\/([^/]+)\/SKILL\.md$/.exec(p)?.[1])
    .filter((n): n is string => !!n);
  if (embedded.length)
    return embedded.sort().map((name) => ({
      name,
      content: embeddedFile(`skills/${name}/SKILL.md`)!.toString('utf8'),
    }));
  const source = bundledSkillsDir();
  const names = (await readdir(source, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      name,
      content: await readFile(path.join(source, name, 'SKILL.md'), 'utf8'),
    })),
  );
}

async function writeIfChanged(file: string, content: string): Promise<FileStatus> {
  const current = await readFile(file, 'utf8').catch(() => undefined);
  if (current === content) return 'unchanged';
  await writeFileAtomic(file, content);
  return current === undefined ? 'created' : 'updated';
}

interface HookEntry {
  matcher?: string;
  hooks?: { type?: string; command?: string }[];
}

/**
 * Add the inbox hook under `hooks.UserPromptSubmit` (the same shape in Claude Code's
 * settings.json and Codex's hooks.json), keeping every other setting. Does nothing if a
 * Specter inbox hook is already there.
 */
async function addPromptHook(file: string): Promise<FileStatus> {
  const text = await readFile(file, 'utf8').catch(() => undefined);
  let json: Record<string, unknown> = {};
  if (text?.trim()) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`${file} is not valid JSON; fix it, then run install-skills again`);
    }
  }
  const hooks = (json.hooks ?? {}) as Record<string, HookEntry[]>;
  const entries = hooks.UserPromptSubmit ?? [];
  const present = entries.some((e) => e.hooks?.some((h) => h.command?.includes('specter inbox')));
  if (present) return 'unchanged';
  json.hooks = {
    ...hooks,
    UserPromptSubmit: [...entries, { hooks: [{ type: 'command', command: HOOK_COMMAND }] }],
  };
  await writeFileAtomic(file, JSON.stringify(json, null, 2) + '\n');
  return text === undefined ? 'created' : 'updated';
}

function onPath(cmd: string): boolean {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .some((dir) => dir && exts.some((ext) => existsSync(path.join(dir, cmd + ext))));
}

/**
 * Copy the skills to where each agent looks for them and install the prompt hook. Safe to
 * run repeatedly: files already up to date are left alone and reported as unchanged.
 * With no agents given, installs for every agent found in the home folder (or all three).
 */
export async function installSkills(
  opts: { agents?: AgentName[]; home?: string } = {},
): Promise<InstallResult> {
  const home = path.resolve(opts.home ?? homedir());
  let agents = opts.agents;
  if (!agents?.length) {
    const found = detectAgents(home);
    agents = found.length ? found : (Object.keys(TARGETS) as AgentName[]);
  }
  const skills = await bundledSkills();

  const result: InstallResult = { agents: [], notes: [] };
  for (const agent of agents) {
    const t = TARGETS[agent];
    const files: AgentInstall['files'] = [];
    for (const { name: skill, content } of skills) {
      const dest = path.join(t.skillsDir(home), skill, 'SKILL.md');
      files.push({ path: dest, status: await writeIfChanged(dest, content) });
    }
    if (t.hooksFile) {
      const file = t.hooksFile(home);
      files.push({ path: file, status: await addPromptHook(file) });
    }
    result.agents.push({ agent, label: t.label, files, notes: t.notes });
  }
  if (!onPath('specter')) {
    result.notes.push(
      'note: "specter" is not on your PATH yet, so the skills and hook can\'t run it. Install it, or add it to PATH.',
    );
  }
  return result;
}
