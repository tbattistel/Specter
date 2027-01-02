# Agents (ACP)

Specter runs a plan's tasks with coding agents over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), on stdio. Each task gets a fresh agent process and session in the repo root. All ACP code is in `src/acp`.

## Built-in agents

| Name     | Command            | Notes                                                                                                                                                          |
| -------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codex`  | `codex-acp`        | The Codex adapter: `npm i -g @agentclientprotocol/codex-acp` (formerly `@zed-industries/codex-acp`)                                                            |
| `cursor` | `agent acp`        | Cursor CLI's ACP mode. If your install names the binary `cursor-agent`, override `command`.                                                                    |
| `claude` | `claude-agent-acp` | The Claude Code adapter: `npm i -g @agentclientprotocol/claude-agent-acp`. It uses Claude Code's login (or `ANTHROPIC_API_KEY`) and your `~/.claude` settings. |

With no `defaultAgent` set, the default is the first agent whose command is installed, or `codex` if none is.

**Installed or not.** Specter looks for each agent's command on its PATH (with `PATHEXT` on Windows) every time the page asks, so an agent installed while Specter runs shows up after **Check again**, without a restart, as long as it lands in a folder that was already on the PATH when Specter started. The picker marks missing agents "(not installed)", disables Run for them and shows the install command with a Copy button. Starting a run with a missing agent is refused with the command to install it, and a task run whose command has gone missing fails with the same message instead of `ENOENT`.

## Config

Read from `~/.specter/config.json`, then `.plans/specter.config.json` (repo wins; agents merge field by field):

```json
{
  "defaultAgent": "codex",
  "permissions": "allow",
  "timeoutSeconds": 3600,
  "repoRules": true,
  "agents": {
    "cursor": { "command": "cursor-agent" },
    "my-agent": {
      "command": "my-agent",
      "args": ["--acp"],
      "installCommand": "npm i -g my-agent",
      "env": { "MY_AGENT_MODEL": "fast" },
      "permissions": { "allow": ["read", "edit", "search", "execute"], "default": "reject" }
    }
  }
}
```

**Permissions** answer the agent's `session/request_permission` calls, since nobody is watching a run: `"allow"` (default), `"reject"`, or `{ "allow": [kinds], "reject": [kinds], "default": "allow" | "reject" }` with ACP tool kinds (`read`, `edit`, `delete`, `move`, `search`, `execute`, `think`, `fetch`, `switch_mode`, `other`). One-time options are preferred over "always" ones.

**installCommand** (a command, shown with a Copy button) or **installHelp** (a sentence) on an agent tells people how to install it when its command is missing.

**loginCommand** on an agent is the shell command that signs it in. When an agent refuses to run because it isn't signed in, the error names the command and the task shows a **Sign in** button that runs it. The command has to open the browser itself and exit when it's done, because it gets no terminal. If you change Cursor's `command` to `cursor-agent`, set this to `cursor-agent login` too.

**repoRules** (default `true`) lists the repo's agent rule files in every task prompt; see below.

## Repo rules

Specter respects the agent rules already in the repo. Before each run it looks for them (`src/rules`) and adds a **Repo rules** section to the prompt that lists each file and when it applies. It never copies their text: the agent reads the files itself, so prompts stay small and never go stale.

| Found                                                                                        | Applies                                                                                                                                                      |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md`, `.claude/CLAUDE.md`, `.cursorrules` at the root | always                                                                                                                                                       |
| `.cursor/rules/**/*.md` and `*.mdc`                                                          | from the front matter: `alwaysApply: true` always, `globs` to matching files, otherwise when relevant (with its `description`); no front matter means always |
| `.kiro/steering/**/*.md`                                                                     | from the front matter: `inclusion: always` (the default) always, `fileMatch` to files matching `fileMatchPattern`, `manual` when relevant                    |
| `AGENTS.md` and `CLAUDE.md` in subfolders                                                    | to files under that folder                                                                                                                                   |

Files git ignores are skipped (except a root `CLAUDE.local.md`), as are `node_modules`, `dist`, `.git` and `.specter` folders. Outside a git repo the tree is walked to depth 6. The section lists at most 25 files; `specter rules` lists them all. It also says that the plan decides what to build and the rules decide how: on a conflict the agent follows the plan and names the conflict in its summary, never stops to ask, and still ends with the result line. If listing fails, the run goes on without the section and the error is written to the transcript. Set `"repoRules": false` to leave the section out.

Specter has no rule file of its own: to tell agents about your product, put it in one of the files above.

## Result rule

The prompt holds the plan overview, the requirements (or bug analysis) the task covers, the design, the repo rules, the task and its acceptance criteria. The agent must end its last message with:

```
SPECTER_RESULT {"status":"success","summary":"..."}
```

| Outcome      | When                                                                            |
| ------------ | ------------------------------------------------------------------------------- |
| `succeeded`  | stopReason `end_turn` and the last line reports `success`                       |
| `failed`     | the last line reports `failure`, or another stopReason                          |
| `no-result`  | `end_turn` without a valid result line                                          |
| `crashed`    | the process failed to start, exited or broke the connection                     |
| `signed-out` | the agent answered with ACP's "authentication required" error                   |
| `timed-out`  | no end of turn before the timeout; `session/cancel`, then the process is killed |
| `cancelled`  | stopped by the caller                                                           |

The line may also carry notes for the [review card](review-card.md). They are optional; a malformed one is dropped and never changes the outcome:

| Field         | Shape                                    | Meaning                                   |
| ------------- | ---------------------------------------- | ----------------------------------------- |
| `reviewFocus` | up to three `{ "file", "line"?, "why" }` | where a human should look, riskiest first |
| `deviations`  | list of strings                          | where the agent departed from design.md   |
| `testsAdded`  | list of strings                          | tests the agent added or changed          |

## Transcripts

Every event is appended to `.plans/.specter/plans/<slug>/transcripts/<taskId>/<attempt>.jsonl`: `start` (with the prompt), `session`, each `update` (`session/update` payload), `permission` decisions, `stderr`, `stop` and `end`.

## Testing

`test/mock-acp-agent.mjs` is a scriptable ACP agent; set `MOCK_ACP_SCENARIO` to `success`, `failure`, `no-result`, `crash`, `hang` or `cancel`. A `MOCK_ACP_SCRIPT` entry can also be `{ "scenario", "write", "result" }`: `write` maps paths to new contents (or `null` to delete) and `result` adds fields to the result line.

## Run queue

The server's runner (`src/runner`) runs the selected tasks one at a time in dependency order. A failed task pauses the run and leaves the rest pending. The queue lives in `.plans/.specter/plans/<slug>/runs/<runId>.json`; after a server restart, a task that was running is reported as failed and the run is paused.

| Endpoint                                              | Does                                                 |
| ----------------------------------------------------- | ---------------------------------------------------- |
| `GET /api/agents`                                     | Agents for the picker, and the default               |
| `POST /api/agents/:name/login`                        | Run the agent's `loginCommand`; answers when it ends |
| `POST /api/plans/:slug/runs` `{taskIds, agent?}`      | Start a run (the interview must be over)             |
| `POST /api/plans/:slug/runs/:runId/retry` `{taskId?}` | Retry a failed task and continue                     |
| `POST /api/plans/:slug/runs/:runId/skip` `{taskId}`   | Skip a failed or pending task                        |
| `POST /api/plans/:slug/runs/:runId/cancel`            | Stop the agent; remaining tasks stay pending         |
| `POST /api/plans/:slug/runs/:runId/resume`            | Continue, retrying failed tasks                      |

The SSE stream sends `run` events with the run record and `transcript` events with each new transcript entry.
