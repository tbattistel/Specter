# Specter

Cursor-style planning for any agent setup.

You talk to **your own coding agent** (Cursor, Codex or Claude Code). The agent writes and edits a plan, and the plan page, open in that tool's built-in browser, updates instantly.

- **`/open-plan`** shows the plans in this repo, or opens one plan (`/open-plan .plans/dark-mode`).
- **`/make-plan`** opens a compact start form: Title, Requirements (written out, or an issue key or link), Type, Design Involvement and Max questions, with Design and Tasks tabs below that fill in live once you click Start Plan. Text after the command fills in the requirements. The agent writes a first draft of the whole spec, then runs an **adaptive questionnaire on the page**: up to the number of questions you chose, on the design decisions you said you want to make (all, the key ones, or none), one at a time, each chosen from your previous answer. Every answer refines the plan live on the page. You can answer in chat instead at any time.
- **Comments from the page reach your agent.** While the agent is waiting, your answer goes straight to it. Anything typed at other times goes to an inbox that the agent reads on your next message (automatically through a prompt hook where the agent supports one).
- Plans are **spec-driven, like Kiro**: Requirements → Design → Tasks for features, and Bug analysis → Fix design → Tasks for bugs, all on one page with diagrams.
- Approved tasks can be run from the page, each in a fresh agent session over ACP (Agent Client Protocol).
- **Your repo's agent rules apply.** Plans and task runs follow the AGENTS.md, CLAUDE.md, Cursor rules and Kiro steering already in the repo, whichever agent runs them (`specter rules` lists what was found).

Each plan is stored in its own folder:

```
.plans/<slug>/
  plan.json          type, title, status, interview progress, tasks
  requirements.md    features: user stories + EARS acceptance criteria
  bugfix.md          bugs: current / expected / unchanged behavior, reproduction
  design.md          design or fix design, with diagrams
```

## Install

Specter ships through **GitHub Releases** as a standalone `specter` binary per platform (Windows x64, macOS Apple silicon and Intel, Linux x64 and arm64). No Node or Python needed.

macOS / Linux / WSL:

```bash
curl -fsSL https://github.com/tbattistel/Specter/releases/latest/download/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://github.com/tbattistel/Specter/releases/latest/download/install.ps1 | iex
```

The script downloads the right binary, checks it against the release's `SHA256SUMS`, puts it on your PATH (`~/.local/bin`, or `%LOCALAPPDATA%\Programs\specter` on Windows) and installs the skills for the agents it finds. Run it again, or run `specter update`, to upgrade in place. `specter --version` shows the version and the commit it was built from.

No release is published yet. The `latest` links above start working with the first full release (v0.1.0); release candidates are pre-releases, installed with their own links, for example `curl -fsSL https://github.com/tbattistel/Specter/releases/download/v0.1.0-rc.1/install.sh | sh -s -- v0.1.0-rc.1`. Each release's notes show the exact commands. PyPI (`uv tool install`) and npm may come later. How releases are built is in [`docs/releasing.md`](docs/releasing.md).

## Status (2026-12-21)

**Tasks 1–10 are built:** scaffold and CI, the plan format with its loader and validator, the state store, the `specter` CLI, the server (token-protected REST API and a live SSE stream fed by a `.plans/` watcher), the `make-plan` and `open-plan` skills, `specter install-skills`, and the web UI: the Plans and Start pages the live one-page plan view, the ACP client and agent registry, the server's run queue, run controls on the plan page (pick tasks and an agent, Run, Retry, Skip, Cancel, Resume, and a live transcript), Playwright end-to-end tests that run in CI on Linux, macOS and Windows, and the release pipeline: standalone binaries, install scripts, `specter update` and a tag-triggered GitHub Releases workflow. See [`docs/plan-format.md`](docs/plan-format.md) and [`docs/cli.md`](docs/cli.md) and [`docs/agents.md`](docs/agents.md) and [`docs/releasing.md`](docs/releasing.md).

- The v1 build plan is in [`.plans/specter-v1.md`](.plans/specter-v1.md). Building is under way. Task 10 is built and tested by a release dry run; **next is its first release candidate** (pushing a `v0.1.0-rc.1` tag publishes it), then task 11 (smoke tests and docs) using that release.
- v2, in progress: a [review card](docs/review-card.md) on each finished task shows what changed, flags risky files and offers a one-task undo.
- After task 5, the start page was redesigned (Title, Requirements, a one-line footer with Type, Design Involvement and Max questions, then Design and Tasks tabs that fill in live), and the UI moved to a retro handheld theme (grey case, ink lines, magenta and navy accents, a green "screen" for diagrams).

### Picking this back up

- **Branches:** tasks 1–9 are on `main`. Task 10 is in a pull request from `claude/task-10-release`. Push the release candidate tag from `main` once it's merged.
- **Check everything:** `npm run build && npm test && npm run lint && npm run typecheck && npm run format:check`, then `npm run test:e2e` (the first time, run `npx playwright install chromium`). `npm run build:binary` builds the standalone binary for this machine into `dist/binary/`; `node scripts/smoke-binary.mjs dist/binary/<file>` smoke tests it.
- **See the UI:** `npm run build`, then in a scratch git repo with the example plans copied into `.plans/`, run `node <specter>/dist/src/cli/index.js open --print-url` (or `new` for a start page) and open the URL.
- **Try the real workflow (not done yet):** `npm link` here, then `specter install-skills --claude`, then type `/make-plan <idea>` in a new Claude Code session. This adds skills to `~/.claude/skills` and a `UserPromptSubmit` hook to `~/.claude/settings.json`; delete those to undo.
- **Not verified yet:** the make-plan skill running inside a live agent session, the Claude Code hook in a live session, Cursor's hook format, the WSL dual-address server, and runs with real Codex or Cursor agents (only the mock ACP agent so far).
- The plan now covers the agent-driven flow above, the one-page start form, Kiro-style specs, live updates, the folder-per-plan format and the tech stack below.
- Open items: how each agent opens a URL in its built-in browser; which prompt hooks Cursor and Codex offer for the comment inbox. (Cursor's ACP command is confirmed: `agent acp`.)

## Tech stack

| Layer           | Choice                                                                                 | Why                                                                                               |
| --------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| CLI + server    | TypeScript on Node 20+                                                                 | The official ACP SDK is TypeScript, and it runs everywhere, WSL included.                         |
| HTTP            | [Hono](https://hono.dev)                                                               | Small and fast; easy REST and server-sent events (SSE).                                           |
| Live updates    | File watcher on `.plans/` → SSE                                                        | The page updates in under 300 ms after the agent saves a file.                                    |
| UI              | [Svelte 5](https://svelte.dev) (runes syntax only, enforced by lint)                   | Compiles to plain JavaScript with almost no runtime, so the UI is small and fast.                 |
| Build           | [Vite](https://vite.dev)                                                               | Instant hot reload while developing; prebuilt static assets ship in the package and work offline. |
| Task flowchart  | [Svelte Flow](https://svelteflow.dev) + [ELK.js](https://eclipse.dev/elk/) auto-layout | Generated from the tasks' dependencies, coloured by status, updated live.                         |
| Design diagrams | Mermaid in a green "screen" theme, loaded only when used                               | Agents can write it easily inside `design.md`.                                                    |
| Tests           | vitest, Playwright, a scripted fake agent, a mock ACP agent                            | Unit and end-to-end tests run in CI on Linux, macOS and Windows.                                  |

**Built-in browsers first:** the UI must work in Cursor's, Codex's and Claude Code's built-in browsers, with the default browser as a fallback. That means plain localhost, no pop-ups or new windows, no service workers, no cookie or local-storage dependence, and a layout that works down to 420 px wide.

**Maintainability rules:**

- All ACP code stays in `src/acp`. The protocol is young, so changes to it should touch one module.
- Svelte Flow and ELK.js stay behind one `StepGraph` component and one `layout(tasks)` function.
- Skills call an installed `specter` binary, not `npx`, to avoid about a second of startup delay.

## Next steps

Build the remaining tasks below, in order. Next: the task 10 release candidate, then task 11 (smoke tests and docs).

Each task is sized to fit in **one agent session of about 300k tokens of context**, including reading the plan and existing code, writing the code and tests, and fixing failures. A fresh agent should be able to complete each task with only the plan and the repo as context.

| #   | Task                                    | Covers                                                                                                                                                                                                              | Depends on |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | **Foundation and plan format**          | Repo scaffold and CI; the plan folder format (schema, markdown conventions), loader and validator; example feature and bug plans                                                                                    | —          |
| 2   | **State and CLI**                       | State store with atomic writes; `specter new`, `wait`, `ask`, `inbox`, `list`, `open`, `validate`, `serve`, `stop`; cross-platform browser launcher, including WSL                                                  | 1          |
| 3   | **Server, live updates and skills**     | Hono server with token and reuse; file watcher → SSE; draft, question, comment and approval endpoints; `/make-plan` (draft, then adaptive questionnaire) and `/open-plan` skills; installer with inbox prompt hooks | 2          |
| 4   | **UI shell, Plans page and start page** | Svelte app, retro handheld theme, built-in-browser compatibility; Plans list; compact start form with Design and Tasks tabs that fill in live                                                                       | 3          |
| 5   | **Plan page**                           | One page: header, overview, requirements or bug analysis, design, tasks; Mermaid diagrams; task flowchart; question cards and comment buttons; live in-place updates with change highlights                         | 4          |
| 6   | **ACP client**                          | ACP client and agent registry (Codex, Cursor, custom), permission policy, task prompt, `SPECTER_RESULT`, transcripts, mock agent                                                                                    | 2          |
| 7   | **Run queue**                           | Dependency-ordered queue, pause on failure, retry, skip, cancel and resume, survives restarts                                                                                                                       | 3, 6       |
| 8   | **Run controls UI**                     | Task selection, agent picker, Run button, live status, Retry and Skip, queue bar, transcript drawer                                                                                                                 | 5, 7       |
| 9   | **End-to-end tests**                    | Playwright: `/make-plan` flow with live interview edits, Make plan button flow, runs, failures, tab and server restarts                                                                                             | 8          |
| 10  | **Release**                             | Standalone `specter` binary per platform; one-line install scripts with checksum checks; `specter update`; tag-triggered GitHub Releases workflow                                                                   | 9          |
| 11  | **Smoke tests and docs**                | Real Cursor, Codex and Claude Code in their built-in browsers on Windows, macOS, Linux and WSL, using the release build; README and config docs                                                                     | 10         |

Tasks 1–5 deliver the full planning experience; tasks 6–8 add running tasks from the page. Task 6 can run in parallel with tasks 3–5.
