# Agents (ACP)

Specter runs approved tasks with coding agents over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), on stdio. Each task gets a fresh agent process and session in the repo root. All ACP code is in `src/acp`.

## Built-in agents

| Name     | Command            | Notes                                                                                                                                                          |
| -------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codex`  | `codex-acp`        | The Codex adapter: `npm i -g @agentclientprotocol/codex-acp` (formerly `@zed-industries/codex-acp`)                                                            |
| `cursor` | `agent acp`        | Cursor CLI's ACP mode. If your install names the binary `cursor-agent`, override `command`.                                                                    |
| `claude` | `claude-agent-acp` | The Claude Code adapter: `npm i -g @agentclientprotocol/claude-agent-acp`. It uses Claude Code's login (or `ANTHROPIC_API_KEY`) and your `~/.claude` settings. |

With no `defaultAgent` set, the first one, `codex`, is the default.

## Config

Read from `~/.specter/config.json`, then `.plans/specter.config.json` (repo wins; agents merge field by field):

```json
{
  "defaultAgent": "codex",
  "permissions": "allow",
  "timeoutSeconds": 3600,
  "agents": {
    "cursor": { "command": "cursor-agent" },
    "my-agent": {
      "command": "my-agent",
      "args": ["--acp"],
      "env": { "MY_AGENT_MODEL": "fast" },
      "permissions": { "allow": ["read", "edit", "search", "execute"], "default": "reject" }
    }
  }
}
```

**Permissions** answer the agent's `session/request_permission` calls, since nobody is watching a run: `"allow"` (default), `"reject"`, or `{ "allow": [kinds], "reject": [kinds], "default": "allow" | "reject" }` with ACP tool kinds (`read`, `edit`, `delete`, `move`, `search`, `execute`, `think`, `fetch`, `switch_mode`, `other`). One-time options are preferred over "always" ones.

## Result rule

The prompt holds the plan overview, the requirements (or bug analysis) the task covers, the design, the task and its acceptance criteria. The agent must end its last message with:

```
SPECTER_RESULT {"status":"success","summary":"..."}
```

| Outcome     | When                                                                            |
| ----------- | ------------------------------------------------------------------------------- |
| `succeeded` | stopReason `end_turn` and the last line reports `success`                       |
| `failed`    | the last line reports `failure`, or another stopReason                          |
| `no-result` | `end_turn` without a valid result line                                          |
| `crashed`   | the process failed to start, exited or broke the connection                     |
| `timed-out` | no end of turn before the timeout; `session/cancel`, then the process is killed |
| `cancelled` | stopped by the caller                                                           |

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

| Endpoint                                              | Does                                         |
| ----------------------------------------------------- | -------------------------------------------- |
| `GET /api/agents`                                     | Agents for the picker, and the default       |
| `POST /api/plans/:slug/runs` `{taskIds, agent?}`      | Start a run (the plan must be approved)      |
| `POST /api/plans/:slug/runs/:runId/retry` `{taskId?}` | Retry a failed task and continue             |
| `POST /api/plans/:slug/runs/:runId/skip` `{taskId}`   | Skip a failed or pending task                |
| `POST /api/plans/:slug/runs/:runId/cancel`            | Stop the agent; remaining tasks stay pending |
| `POST /api/plans/:slug/runs/:runId/resume`            | Continue, retrying failed tasks              |

The SSE stream sends `run` events with the run record and `transcript` events with each new transcript entry.
