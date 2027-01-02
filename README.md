# Specter

Cursor-style planning for any agent setup.

You talk to **your own coding agent** (Claude Code, Cursor or Codex). The agent writes and edits a plan, and the plan page, open in your browser (or the agent's built-in one), updates instantly.

- **`/make-plan <idea>`** opens a compact start form. The agent writes the requirements, then asks you a few questions on the page, one at a time, each chosen from your previous answer, and only then writes the design and tasks.
- **`/open-plan`** shows the plans in this repo, or opens one plan (`/open-plan dark-mode`).
- Plans are **spec-driven, like Kiro**: Requirements → Design → Tasks for features, and Bug analysis → Fix design → Tasks for bugs, each in its own tab on the plan page, with diagrams.
- **Comments from the page reach your agent**, and tasks can be run from the page once the interview is over, each in a fresh agent session over ACP (Agent Client Protocol).
- **Your repo's agent rules apply.** Plans and task runs follow the AGENTS.md, CLAUDE.md, Cursor rules and Kiro steering already in the repo, whichever agent runs them (`specter rules` lists what was found).

Contents: [Install](#install) · [Your first plan](#your-first-plan-in-claude-code) · [Updating](#updating) · [How it works](#how-it-works) · [Running tasks](#running-tasks-with-an-agent) · [Where things are stored](#where-things-are-stored) · [Developing Specter](#developing-specter) · [Status](#status)

## Install

Pick one of three ways. Each gives you a `specter` command and installs the skills for your agent.

### 1. Install script (from a release)

macOS / Linux / WSL:

```bash
curl -fsSL https://github.com/tbattistel/Specter/releases/latest/download/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://github.com/tbattistel/Specter/releases/latest/download/install.ps1 | iex
```

The script downloads the standalone binary for your OS and CPU (no Node needed), checks it against the release's `SHA256SUMS`, puts it in `~/.local/bin` (or `%LOCALAPPDATA%\Programs\specter`), adds that folder to your PATH if needed, and runs `specter install-skills` for the agents it finds. Open a new terminal afterwards so the PATH change applies.

> **No release is published yet.** The `latest` links start working with the first release; a release candidate installs with its own link, for example `curl -fsSL https://github.com/tbattistel/Specter/releases/download/v0.1.0-rc.1/install.sh | sh -s -- v0.1.0-rc.1`. Until then, install from source (option 3).

### 2. Manual download (from a release)

From the [Releases page](https://github.com/tbattistel/Specter/releases), download the binary for your platform (`specter-darwin-arm64`, `specter-darwin-x64`, `specter-linux-x64`, `specter-linux-arm64` or `specter-windows-x64.exe`) and `SHA256SUMS`, then (macOS shown):

```bash
shasum -a 256 -c SHA256SUMS --ignore-missing     # Linux: sha256sum -c SHA256SUMS --ignore-missing
mkdir -p ~/.local/bin
mv specter-darwin-arm64 ~/.local/bin/specter && chmod +x ~/.local/bin/specter
xattr -d com.apple.quarantine ~/.local/bin/specter 2>/dev/null   # macOS: the binaries aren't signed
specter install-skills
```

`~/.local/bin` must be on your PATH. On Windows, put `specter-windows-x64.exe` in a folder on your PATH as `specter.exe` and run `specter install-skills`; SmartScreen warns once because the binary isn't signed.

### 3. From source

Needs git, Node 20.19 or newer and npm.

```bash
git clone https://github.com/tbattistel/Specter.git specter
cd specter
npm ci
npm run build
npm link                          # puts `specter` on your PATH
specter --version
specter install-skills --claude   # or --cursor / --codex; no flag = every agent found
```

If `npm link` fails with EACCES (npm's global folder belongs to root, common with the Node installer from nodejs.org), use a Node from Homebrew, nvm or fnm, or build a standalone binary instead:

```bash
npm run build:binary              # dist/binary/specter-<os>-<cpu>, about 125 MB
mkdir -p ~/.local/bin
cp dist/binary/specter-darwin-arm64 ~/.local/bin/specter   # the file name it printed
specter install-skills --claude
```

On an Intel Mac, `build:binary` needs [Bun](https://bun.sh) and `SPECTER_BUILD_WITH=bun npm run build:binary` (Node can't make single executables there).

To update a source install: `git pull && npm ci && npm run build`, then `specter install-skills` again. An `npm link` install uses the new build straight away; a copied binary needs `npm run build:binary` and copying again.

### What `install-skills` does

| Agent       | Skills go to                                  | Prompt hook                                         |
| ----------- | --------------------------------------------- | --------------------------------------------------- |
| Claude Code | `~/.claude/skills/make-plan/`, `…/open-plan/` | `UserPromptSubmit` in `~/.claude/settings.json`     |
| Cursor      | `~/.cursor/skills/…`                          | none: the skills tell the agent to check each turn  |
| Codex       | `~/.agents/skills/…`                          | `~/.codex/hooks.json` (run `/hooks` once to enable) |

The hook runs `specter inbox --all --hook` before each of your messages: it adds comments you typed on the plan page to the message, and prints nothing otherwise. Running `install-skills` again is safe and prints what changed. To undo, delete those skill folders and the hook entry. Start a new agent session afterwards so it sees the skills.

## Your first plan in Claude Code

1. In a terminal, `cd` into a git repo and start Claude Code (`claude`).
2. Type `/make-plan add a CSV export to the reports page`. Text after the command becomes the requirements; it can also be an issue key or link, which Claude looks up (for example with `gh issue view`).
3. Claude runs `specter new`, which starts a small local server for this repo, then `specter open --draft <id>`, which opens the **start page** in your default browser. The skills allow `specter` commands without a permission prompt each time.
4. On the start page, check the **Title** and **Requirements**, then the footer:
   - **Type:** Feature or Bug.
   - **Design Involvement:** _Ask me everything_, _Big calls only_ (the default: scope, architecture, UX) or _You decide_.
   - **Max questions:** an upper bound, 0–20 (0 skips the interview).
5. Click **Start Plan**. Claude looks at the repo and writes the requirements into `.plans/<slug>/`, asks its questions, then writes the design and tasks. The Design and Tasks tabs on the left light up once the interview is over; follow the link to the full plan page, which has the same Requirements, Design and Tasks tabs. The open tab is kept in the URL, so a reload or a shared link opens it again.
6. **The interview:** a question card appears on the plan page with 2–4 suggested answers and a text box. Click an answer or type your own; Claude edits the plan (the changed sections flash) and asks the next question. **Skip** asks something else; **Finish early** ends the interview. You can answer in the Claude Code chat instead.
7. When the interview ends the plan is **Ready for review**. Comment on any section, requirement or task with its **Comment** button (Claude gets the comment with your next message), or keep refining in chat.
8. Tick the tasks to start and click **Run**, or keep refining the plan first. The plan's files in `.plans/<slug>/` are ordinary files to commit with your code.

`/open-plan` brings the Plans page back later; `/open-plan <slug>` opens one plan. `specter stop` stops the repo's server; any later command starts it again.

**Good to know.** `specter wait` and `specter ask` give up after 100 seconds with exit code 3, to stay under Claude Code's 2-minute tool limit; the skill runs them again, so "exit code 3" in the transcript is normal. Claude Code in a terminal has no built-in browser, so pages open in your default browser; if nothing opens, `specter open --print-url` prints the link.

## Updating

- Release install: `specter update` (or `specter update v0.2.0`) downloads the new binary, checks it, replaces itself and reinstalls the skills. Re-running the install script does the same.
- Source install: see [From source](#3-from-source).

`specter --version` shows the version and the commit it was built from.

## How it works

```mermaid
sequenceDiagram
  actor U as You
  participant A as Your agent
  participant G as specter CLI + server
  participant P as Plan page
  U->>A: /make-plan add dark mode
  A->>G: specter new --description "add dark mode"
  A->>P: specter open (start page)
  U->>P: fill in the start form, Start Plan
  A->>G: specter wait (returns the answers)
  A->>A: read the repo, write the requirements
  G-->>P: file change, live update
  loop up to N questions
    A->>G: specter ask (question + suggested answers)
    U->>P: pick or type an answer
    G-->>A: the answer
    A->>A: edit the plan, choose the next question
  end
  U->>P: Run tasks
```

- **Your agent does the planning.** Specter has no model of its own: the skills tell your agent how to use the `specter` CLI, and the page shows the result.
- **The page talks back two ways.** While the agent is waiting (`specter wait` on the start page, `specter ask` during the interview), your answer goes straight to it and the page shows "Agent is listening". Anything typed at other times goes to the plan's inbox, which the agent reads with `specter inbox` on your next message (automatically through the prompt hook in Claude Code and Codex).
- **Live updates.** The server watches `.plans/` and pushes each change to the page in well under 300 ms, keeping your scroll position. If a file is mid-edit and invalid, the page keeps the last valid version and shows the error.

### The plan format

Each plan is a folder, easy to read in a pull request:

```
.plans/<slug>/
  plan.json          type, title, status, interview progress, tasks
  requirements.md    features: user stories + EARS acceptance criteria (R1, R1.2, …)
  bugfix.md          bugs: current / expected / unchanged behavior, reproduction
  design.md          design or fix design, with Mermaid diagrams
```

Statuses go `draft` → `interviewing` → `ready-for-review` → `in-progress` → `done`. There is no approval step: tasks can run from `ready-for-review` on, and the first run moves the plan to `in-progress`. `specter validate <slug>` checks a plan and names the file, field and task for each problem. The full reference, including the `kind` and `parentId` fields reserved for future multi-plan projects (`kind: "project"` is rejected in v1), is [`docs/plan-format.md`](docs/plan-format.md); two examples are in [`examples/`](examples/). Every CLI command is in [`docs/cli.md`](docs/cli.md).

## Running tasks with an agent

Each task shows its heading, its status and one line of toggles (**Description**, **Acceptance checks**, **Comment**, and **Review** after a run); one panel opens at a time. Once the interview is over, the plan page shows checkboxes on its tasks, an agent picker and a **Run** button. Each task runs in a fresh agent session over ACP, in dependency order; a failure pauses the run with **Retry** and **Skip**, and a drawer streams the transcript. Runs belong to the server, so closing the tab doesn't stop them. After each task, a [review card](docs/review-card.md) shows what changed, flags risky files and offers a one-task undo.

Built-in agents (install the adapter or CLI yourself):

| Name     | Command            | Install                                                                   |
| -------- | ------------------ | ------------------------------------------------------------------------- |
| `codex`  | `codex-acp`        | `npm i -g @agentclientprotocol/codex-acp`                                 |
| `cursor` | `agent acp`        | the Cursor CLI                                                            |
| `claude` | `claude-agent-acp` | `npm i -g @agentclientprotocol/claude-agent-acp` (uses your Claude login) |

Set the default and add custom ACP agents in `~/.specter/config.json` or the repo's `.plans/specter.config.json`:

```json
{
  "defaultAgent": "claude",
  "agents": {
    "my-agent": { "command": "my-agent", "args": ["--acp"], "env": { "MODEL": "fast" } }
  }
}
```

Each task prompt also lists the repo's agent rule files (AGENTS.md, CLAUDE.md, Cursor rules, Kiro steering) and tells the agent to follow them; `specter rules` shows what was found, and `"repoRules": false` turns it off. Permission policies, timeouts, repo rules and the result rule are in [`docs/agents.md`](docs/agents.md).

## Where things are stored

- `.plans/<slug>/`: the plans. Commit them.
- `.plans/.specter/`: drafts, questions, the comment inbox, run progress and transcripts. Specter writes a `.gitignore` there, so none of it shows in `git status`.
- `.plans/specter.config.json`: optional repo config for run agents.
- `~/.specter/`: `config.json` (your config) and `servers/` (one record per running repo server: port, process ID and access token, readable only by you). `SPECTER_HOME` moves it.

The server listens on `127.0.0.1` on a random port, one per repo, and every request needs the token that's in the URLs the CLI prints.

## Developing Specter

```bash
npm ci
npm run build && npm test && npm run lint && npm run typecheck && npm run format:check
npx playwright install chromium && npm run test:e2e   # end-to-end tests, after a build
npm run dev            # UI with hot reload; run `npm run dev:server` alongside for the API
npm run build:binary   # standalone binary for this machine in dist/binary/
```

- `npm run promo` records the promo video from the real pages and saves it as `promo/specter-promo.mp4`. It needs a build, and `npm run promo:setup` once (it installs ffmpeg, a speech model's library and Chromium without changing `package.json`; run it again after `npm ci`). The story and voiceover are in [`test/promo/story.ts`](test/promo/story.ts); after changing a spoken line, run `npm run promo:voice`. Watch the video before you post it.
- The task list is the [issues on GitHub](https://github.com/tbattistel/Specter/issues). [`AGENTS.md`](AGENTS.md) says how to pick up, write and finish a task.
- The v1 build plan is [`.plans/specter-v1.md`](.plans/specter-v1.md), smoke-test results are in [`docs/smoke-test.md`](docs/smoke-test.md), and releases are described in [`docs/releasing.md`](docs/releasing.md).
- All ACP code stays in `src/acp`; Svelte Flow and ELK.js stay behind one `StepGraph` component and one `layout(tasks)` function; skills call the installed `specter`, not `npx`.

| Layer           | Choice                                                                     |
| --------------- | -------------------------------------------------------------------------- |
| CLI + server    | TypeScript on Node 20+, [Hono](https://hono.dev), server-sent events       |
| UI              | [Svelte 5](https://svelte.dev) (runes only), [Vite](https://vite.dev)      |
| Task flowchart  | [Svelte Flow](https://svelteflow.dev) + [ELK.js](https://eclipse.dev/elk/) |
| Design diagrams | Mermaid, loaded only when a plan has one                                   |
| Tests           | vitest, Playwright, a scripted fake agent, a mock ACP agent                |
| Distribution    | Node single-executable binaries (Bun for Intel Macs), GitHub Releases      |

## Status

All eleven v1 tasks are built. `/make-plan` has been tried live from an IDE's agent thread on macOS; task runs with real agents haven't been completed yet. What's next is in the [issues on GitHub](https://github.com/tbattistel/Specter/issues). [`docs/smoke-test.md`](docs/smoke-test.md) lists what has and hasn't been tested on each OS. No release has been published yet.
