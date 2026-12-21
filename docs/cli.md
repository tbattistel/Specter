# specter CLI

Every command accepts `--json` (machine-readable output) and `--root <dir>` (repo root; by default the nearest folder with `.plans` or `.git`). A `<plan>` is a slug (`dark-mode`) or a folder (`.plans/dark-mode`).

| Command                                                                     | What it does                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `specter new [--description <text>]`                                        | Create a plan draft and print the start page URL. If a draft was submitted from the page's **Make plan** button and no agent has picked it up, returns that draft instead. Starts the server if needed.                                                 |
| `specter wait <draftId> [--timeout <s>]`                                    | Block until the start page is submitted, then print the answers.                                                                                                                                                                                        |
| `specter ask <plan> --question <text> [--option <text>]... [--timeout <s>]` | Show a question card (up to 4 suggested answers) and block until it's answered, skipped or the interview is finished. Running the same command again after a timeout re-attaches to the open question; an answer given in between is not lost.          |
| `specter inbox <plan\|--all> [--peek]`                                      | Print unread comments and mark them read (`--peek` leaves them unread). Each comment is returned once. `--all --hook` is the prompt-hook form: prints nothing when there are no comments and never fails.                                               |
| `specter list`                                                              | List plans: type, status, task progress, title.                                                                                                                                                                                                         |
| `specter rules`                                                             | List the repo's agent rule files (AGENTS.md, CLAUDE.md, Cursor rules, Kiro steering) and when each applies. Task prompts list the same files; the make-plan skill runs this before drafting.                                                            |
| `specter open [<plan> \| --draft <draftId>] [--print-url]`                  | Open the Plans page, one plan, or a draft's start page in the default browser, or just print the URL.                                                                                                                                                   |
| `specter validate <plan>`                                                   | Check a plan; errors name the file, field and task ID.                                                                                                                                                                                                  |
| `specter serve [--port <n>]`                                                | Run the server in the foreground. Other commands start it in the background automatically.                                                                                                                                                              |
| `specter install-skills [--claude] [--cursor] [--codex]`                    | Install the `make-plan` and `open-plan` skills and the inbox prompt hook (see below).                                                                                                                                                                   |
| `specter update [<version>]`                                                | Standalone binary only: download the latest release (or `<version>`) for this platform, check it against the release's `SHA256SUMS`, replace this binary in place, then reinstall the skills for the agents found. A checksum mismatch changes nothing. |
| `specter stop`                                                              | Stop this repo's server.                                                                                                                                                                                                                                |

`specter --version` (or `-v`) prints the version and the commit it was built from, like `specter 0.1.0 (f84f16a)`; with `--json`, `{"version":…,"commit":…}`.

`--timeout` defaults to 100 seconds, under the usual 2-minute limit on an agent's tool call.

## Exit codes

| Code | Meaning                                                                         |
| ---- | ------------------------------------------------------------------------------- |
| 0    | OK                                                                              |
| 1    | Failed, or problems found (e.g. validation errors)                              |
| 2    | Usage error                                                                     |
| 3    | `wait` / `ask` timed out with nothing to return yet: run the same command again |

## Where state lives

- `.plans/.specter/` (gitignored: Specter writes a `.gitignore` of `*` there the first time it saves state): `drafts/<draftId>.json`, and per plan under `plans/<slug>/`: `questions.json`, `inbox.jsonl`, `inbox-read.json`, `progress.json`, `runs/`, `transcripts/`. Every write is atomic (temp file, then rename); read-modify-write updates take a lock.
- `~/.specter/servers/<hash>.json`: the running server for each repo (port, process ID, version, access token; readable only by you). `SPECTER_HOME` overrides `~/.specter`.

## Browser launching

`open` on macOS, `xdg-open` on Linux, `cmd.exe /c start` on Windows (with `rundll32` as a fallback). Under WSL: `wslview` if installed, otherwise `cmd.exe /c start` or `explorer.exe`. Localhost is used first; if Windows can't reach it, the WSL VM's IP address is used and the reason is printed.

## Server and HTTP API

One server per repo on `127.0.0.1` and a random port; under WSL it also listens on the WSL VM's IP address. Every request needs the server's token, as `?t=<token>` or an `X-Specter-Token` header; the URLs the CLI prints include it. Without it the server answers 401. Built JS and CSS under `/assets/` are public.

| Endpoint                                                      | What it does                                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET /api/health`                                             | Version, root and process ID                                                                |
| `GET /api/plans`                                              | Plan summaries (as `specter list --json`)                                                   |
| `GET /api/plans/:slug`                                        | The plan, validation issues, progress, questions, unread count, agent listening             |
| `POST /api/plans/:slug/approve`                               | Set status to `approved` (only a valid plan that isn't approved yet)                        |
| `POST /api/plans/:slug/questions/:id`                         | `{ "action": "answer", "answer": "…" }`, `{ "action": "skip" }` or `"finish"`               |
| `POST /api/plans/:slug/comments`                              | `{ "target": "R1.2", "text": "…" }`: save to the inbox                                      |
| `GET /api/plans/:slug/progress`, `/questions`                 | State files                                                                                 |
| `GET /api/plans/:slug/runs[/:runId]`, `/transcripts/:task/:n` | Runs and transcripts (written by the runner)                                                |
| `POST /api/drafts`, `GET /api/drafts/:id`                     | Create (the **Make plan** button) or read a draft                                           |
| `POST /api/drafts/:id/submit`                                 | `{ "answers": { "type", "title", "requirements", "involvement", "maxQuestions", "bug"? } }` |
| `GET /api/events`                                             | Server-sent events, below                                                                   |

**Live updates.** The server watches `.plans/` (file events, plus a 1-second rescan for filesystems that miss them, such as WSL's `/mnt`), waits about 50 ms for a burst of writes to settle, then sends:

- `plan`: `{ slug, ok, plan, stale, issues }`. When the files are invalid, `ok` is false, `issues` name the file, and `plan` is the last valid version (`stale: true`).
- `plan-removed`, `questions`, `inbox` (`{ unread }`), `progress`, `runs`, `draft`.
- `listening`: `{ plans, drafts }`, where an agent is waiting in `ask` or `wait`, so the page can show "Agent is listening".
- `hello` on connect, then `ping` every 15 seconds.

## Skills and the prompt hook

`specter install-skills` copies the skills from `skills/` to where each agent looks for them, and adds a prompt hook that runs `specter inbox --all --hook` before each message, so comments typed on the page reach the agent. With no flags it installs for each agent found in your home folder. Running it again changes nothing; it prints each file as `created`, `updated` or `unchanged`.

| Agent       | Skills                     | Prompt hook                                                                            |
| ----------- | -------------------------- | -------------------------------------------------------------------------------------- |
| Claude Code | `~/.claude/skills/<name>/` | `UserPromptSubmit` in `~/.claude/settings.json`                                        |
| Codex       | `~/.agents/skills/<name>/` | `UserPromptSubmit` in `~/.codex/hooks.json` (approve it once with `/hooks` in Codex)   |
| Cursor      | `~/.cursor/skills/<name>/` | None: the skills tell the agent to run `specter inbox --all` at the start of each turn |
