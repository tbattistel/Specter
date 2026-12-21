# Specter v1 — build plan

**Status:** approved, in progress (tasks 1–11 built; real-agent smoke tests and the first release still open) · **Created:** 2026-12-01 · **Updated:** 2026-12-21 (smoke tests and docs)

Specter gives any coding agent a Cursor-style planning page. You talk to **your own agent** (in Cursor, Codex or Claude Code); the agent writes and edits the plan files; the plan page, open in that tool's built-in browser, updates instantly.

- `/open-plan` shows the plans in this repo, or opens one plan.
- `/make-plan` opens a one-page start form, writes a first draft of the whole spec, then refines it through an adaptive questionnaire on the page: each question is chosen from your previous answer.
- Plans follow spec-driven development, like Kiro: **Requirements → Design → Tasks** for features, and **Bug analysis → Fix design → Tasks** for bugs.
- A runner can execute approved tasks, each in a fresh agent session over ACP (Agent Client Protocol).

> This build plan is markdown on purpose. Plans that Specter creates use the plan folder format described below.

## How it works

```mermaid
sequenceDiagram
  actor U as You
  participant A as Your agent (Cursor / Codex / Claude Code)
  participant G as specter CLI + server
  participant P as Plan page (agent's built-in browser)
  U->>A: /make-plan add dark mode
  A->>G: specter new --description "add dark mode"
  G-->>A: start page URL
  A->>P: open URL in built-in browser
  U->>P: fill in the one-page form, Submit
  A->>G: specter wait (returns the form answers)
  A->>A: read the repo, write first draft of the spec
  G-->>P: file change → SSE → page shows the plan
  loop Interview: N questions
    A->>G: specter ask (next question + suggested answers)
    G-->>P: question card appears on the plan page
    U->>P: pick an answer or type one
    G-->>A: specter ask returns the answer
    A->>A: edit requirements / design / tasks, choose the next question
    G-->>P: page updates instantly, changes highlighted
  end
  U->>P: Approve
```

### `/open-plan`

| You type | What happens |
|---|---|
| `/open-plan` | Opens the **Plans** page: every plan in the repo with its title, Feature or Bug badge, status, task progress and last update, plus a **Make plan** button. |
| `/open-plan .plans/dark-mode` | Opens that plan. |

### `/make-plan`

| You type | What happens |
|---|---|
| `/make-plan` | Opens the start page with everything empty. |
| `/make-plan add dark mode to settings` | Opens the start page with Requirements filled in, so you usually only add a title. |
| **Make plan** button in the app | Opens the start page. After you click Start Plan, the page shows "Run `/make-plan` in your agent to continue" with a copy button. `/make-plan` with no text picks up the waiting draft. |

**The start page** keeps all input in the top quarter of the screen:

- **Title:** the plan's title. No template text.
- **Requirements:** placeholder "Provide an issue key/link or write requirements yourself". The agent looks up an issue key or link with the tools it has (for example `gh issue view`), or asks you to paste it.
- A one-line footer under the Requirements box, with hover tooltips for the details:
  - **Type:** Feature or Bug, guessed from the requirements; one click to change.
  - **Design Involvement:** *Ask me everything* (you make all the design decisions), *Big calls only* (default: you make the key ones, such as scope, architecture and UX; the agent decides the details) or *You decide* (the agent decides and asks only when it's stuck).
  - **Max questions:** an upper bound, 0–20 (default 10; 0 skips the interview). A guideline: the agent stops sooner when nothing important is left to ask.
  - **Start Plan** button.
- Below that, **Design** and **Tasks** tabs. They're empty until you click Start Plan, then fill in live as the agent writes the plan. The question card appears above them during the interview.

### The first draft, then the interview

1. After you click Start Plan, the agent reads the repo and writes a **first draft of all three spec sections at once**. The Design and Tasks tabs on the start page fill in as it writes, with a link to the full plan page.
2. The draft is only the starting point. The agent then runs an **adaptive questionnaire on the page**: up to N questions, one at a time, on the decisions your Involvement says you want to make. Each question appears as a card with 2–4 suggested answers to click and a text box for your own answer.
3. After each answer, the agent edits the spec and then writes **the next logical question based on your answer and the updated plan**. Questions target the biggest remaining gaps or risks. Most of the plan's detail comes from the interview.
4. While the agent works, the card shows "Thinking about your answer…". The page shows "Question 3 of up to 8" and briefly highlights each section that changed.
5. The card also has **Skip** (the agent picks a different question) and **Finish early** (ends the interview).
6. You can answer in chat instead at any time; the agent accepts either.
7. When the interview ends, the plan's status becomes **Ready for review**. You can keep refining in chat or with comments, then click **Approve**.

### Talking to the agent from the page

A web page can't push a message into an agent's chat, so Specter uses two mechanisms that work in every agent:

- **The agent waits for the page.** `specter wait` (start page) and `specter ask` (questionnaire) block until you answer, then return your text. Tool calls have time limits, so they exit with code 3 on timeout and the skill calls them again.
- **An inbox for everything else.** Text typed when the agent isn't waiting (a comment on a requirement, design section or task) is saved to the plan's inbox. The page shows which state it's in: **"Agent is listening"** or **"Saved — your agent will see this next time you message it."** The agent reads the inbox with `specter inbox`: automatically through a prompt hook where the agent supports one (Claude Code's `UserPromptSubmit`, Cursor's hooks; Codex to be checked), and otherwise because the skill tells it to check at the start of every turn.

### The plan page

Everything on one page, in this order, with a sticky table of contents to jump between sections:

1. **Header:** title, Feature or Bug badge, status, interview progress, Approve button. During the interview, the current **question card** sits right below the header.
2. **Overview:** two or three sentences.
3. **Requirements** (features): user stories, each with acceptance criteria in EARS format ("WHEN … THE SYSTEM SHALL …").
   **Bug analysis** (bugs): current, expected and unchanged behavior, and steps to reproduce.
4. **Design** (features): architecture diagram first, then data flow, components, interfaces and error handling.
   **Fix design** (bugs): root cause, a diagram of the broken path, and the fix.
5. **Tasks:** the live, colour-coded task flowchart, then the task list. Each task shows which requirements it covers. Bug plans always start with a failing regression test and end with a check of everything listed under unchanged behavior.

Uncluttered by default: each section opens on a short summary, details (acceptance criteria, file lists) are collapsed, one accent colour per status, plenty of whitespace. Every section, requirement and task has a small **Comment** button that sends text to the agent's inbox.

## Decisions

- **Your agent does the planning.** Specter doesn't run its own planning agent. The CLI and skills give your agent what it needs; the UI shows the result.
- **Live updates:** the server watches `.plans/`, re-parses a plan when its files change, and pushes it over SSE. The page patches in place without losing scroll position. Target: under 300 ms from file save to screen. If a file is mid-edit and invalid, the page keeps the last valid version and shows a small warning with the validation error.
- **Built-in browsers first:** the page must work in Cursor's, Codex's and Claude Code's built-in browsers, and in a normal browser as the fallback. That means: plain `http://127.0.0.1`, no pop-ups or new windows, no service workers, no reliance on cookies or local storage, and a layout that works down to 420 px wide. The skills tell the agent to open the URL in its own browser if it has one, otherwise `specter open` uses the default browser.
- **Plan format:** one folder per plan, close to Kiro's layout and easy to read in pull requests:

  ```
  .plans/<slug>/
    plan.json          id, type (feature|bugfix), title, status, interview {asked, total}, tasks[]
    requirements.md    features: user stories + EARS acceptance criteria (IDs like R1, R1.2)
    bugfix.md          bugs: current / expected / unchanged behavior, reproduction
    design.md          design or fix design, with ```mermaid diagrams
  ```

  Tasks live in `plan.json` because they need structure: `id`, `title`, `description`, `dependsOn`, `requirements` (IDs they cover) and `acceptance`.
- **Language:** TypeScript on Node 20+.
- **Distribution (v1):** GitHub Releases only. Each release has a standalone `specter` binary per platform (no runtime needed) and one-line install scripts for macOS/Linux/WSL and Windows. PyPI and npm come later. Skills call the installed `specter` directly, not `npx`.
- **HTTP:** Hono, with REST endpoints and server-sent events (SSE).
- **UI:** Svelte 5 (runes syntax only, enforced by lint), built with Vite. Assets ship prebuilt in the package, work offline and are served from memory.
- **Diagrams:** the task flowchart is generated from `plan.json` with Svelte Flow and ELK.js, coloured by status. Diagrams in `design.md` and `bugfix.md` are Mermaid in a green "screen" theme, loaded only on pages that have them, behind a `DiagramRenderer` registry.
- **Maintainability boundaries:** all ACP code stays in `src/acp`; Svelte Flow and ELK.js stay behind one `StepGraph` component and one `layout(tasks)` function.
- **Projects later:** `kind: "project"` and `parentId` are reserved. The UI uses a view registry, so a kanban view can be added later.
- **Runs live in the server, not the browser tab**, so closing the tab doesn't stop a run. A task succeeds only when the agent ends normally (ACP stopReason `end_turn`) and its last line is a `SPECTER_RESULT` JSON line reporting success.

## Layout

```
skills/make-plan/SKILL.md      skills/open-plan/SKILL.md
schema/plan.v1.schema.json
src/{cli,plan,store,server,watch,launch,acp,runner}
web/            Svelte UI: pages/ (plans, start, plan), graph/, renderers/diagrams/, theme
test/           unit, scripted fake agent, mock ACP agent, Playwright e2e
.plans/<slug>/  plans (committed)
.plans/.specter/   drafts, progress and transcripts (gitignored)
```

## Tasks

Each task is sized to fit in **one agent session of about 300k tokens of context**: reading this plan and the existing code, writing the code and tests, and fixing failures. A fresh agent must be able to complete each task with only this plan and the repo.

```mermaid
flowchart LR
  T1[1 Foundation + plan format] --> T2[2 State + CLI]
  T2 --> T3[3 Server, live updates, skills]
  T3 --> T4[4 UI shell, plans list, start page]
  T4 --> T5[5 Plan page]
  T2 --> T6[6 ACP client]
  T3 --> T7[7 Run queue]
  T6 --> T7
  T5 --> T8[8 Run controls UI]
  T7 --> T8
  T8 --> T9[9 E2E tests]
  T9 --> T10[10 Release]
  T10 --> T11[11 Smoke + docs]
```

Task 6 only needs task 2, so it can run in parallel with tasks 3–5. Tasks 1–5 deliver the full planning experience; tasks 6–8 add running tasks from the page.

### 1. `s-foundation`: Repo scaffold and plan format
Depends on: none

**Scaffold.** `package.json` with a `specter` bin, TypeScript, Vite with Svelte 5, Hono, vitest, eslint (with the Svelte runes-only rule) and prettier, and `.gitignore` (including `.plans/.specter/`). CI on ubuntu, macOS and Windows. `dev` scripts: `vite dev` for the UI, `node --watch` for the server.

**Plan format.** JSON Schema for `plan.json`, and documented conventions for `requirements.md`, `bugfix.md` and `design.md` (headings, requirement IDs, EARS criteria). A loader in `src/plan` reads a plan folder into one model. The validator checks:
- the schema, and that the right markdown files exist for the plan's type,
- task IDs are unique and match `^t-[a-z0-9-]+$`,
- every `dependsOn` target exists and there are no cycles,
- every requirement ID a task references exists in `requirements.md`,
- `kind: project` is rejected in v1 with a clear message.

Error messages name the file, the field or heading, and the task ID, clearly enough for an agent to fix them in one retry. Include one example feature plan and one example bug plan.

- [x] `npm ci && npm run build && npm test` passes on all three CI operating systems
- [x] `specter --version` prints the version
- [x] Both example plans pass validation
- [x] A test fixture for each type of error fails with a message naming the file, the field and the task ID

### 2. `s-state-cli`: State store, CLI and browser launcher
Depends on: `s-foundation`

**State store** under `.plans/.specter/`: `drafts/<draftId>.json` (start-page answers), and per plan `questions.json` (the open question and past answers), `inbox.jsonl` (comments not yet read by the agent), `progress.json`, `runs/<runId>.json` and `transcripts/<taskId>/<attempt>.jsonl`. Writes are atomic (temp file, then rename). Progress is keyed by task ID, so editing a plan keeps progress while task IDs stay the same.

**CLI** (all commands support `--json` and documented exit codes):
- `specter new [--description <text>]`: create a draft (or return a submitted draft that's waiting), make sure the server is running, print the start page URL
- `specter wait <draftId> [--timeout <s>]`: block until the start page is submitted, then print the answers; exit code 3 on timeout so the skill can call it again
- `specter ask <plan> --question <text> [--option <text>]... [--timeout <s>]`: show a question card on the plan page, block until it's answered, skipped or the interview is finished, then print the result; calling it again after a timeout re-attaches to the same open question instead of creating a new one
- `specter inbox <plan|--all> [--peek]`: print unread comments and mark them read (unless `--peek`)
- `specter list`, `specter open [<plan>] [--print-url]`, `specter validate <plan>`, `specter serve`, `specter stop`

**Browser launcher:** `open` on macOS, `xdg-open` on Linux, `start` on Windows. Under WSL: `wslview` if present, otherwise `cmd.exe /c start` or `explorer.exe`, using localhost first and falling back to the WSL VM's IP address with a logged reason.

- [x] Killing the process mid-write never leaves a corrupt state file
- [x] `wait` and `ask` return the answer within 1 second of it being submitted, and exit with code 3 on timeout
- [x] Re-running `ask` after a timeout re-attaches to the open question; an answer given between the two calls is not lost
- [x] `inbox` returns each comment exactly once
- [x] Unit tests cover which launch command is chosen on each platform
- [x] `specter open --print-url` works where no browser is available

### 3. `s-server-live`: Server, live updates and skills
Depends on: `s-state-cli`

**Server.** Hono on 127.0.0.1 on a random free port. Writes `~/.specter/servers/<hash of repo root>.json` (port, process ID, token, version), one server per repo; later CLI calls health-check and reuse it, or start a new detached server. (Task 2 already built this lifecycle without the token; this task adds the token. For the WSL fallback in task 2's launcher to work, bind the WSL VM's IP address as well when Windows can't reach localhost.) Every request needs the per-server token in the URL. REST endpoints for plans, drafts (read and submit), questions (answer, skip, finish early), comments, approval, progress, runs and transcripts, plus one SSE stream. The server tracks whether an agent is currently waiting on a plan (an `ask` or `wait` call is open), so the page can show "Agent is listening".

**Live updates.** A watcher on `.plans/` debounces changes (about 50 ms), reloads and validates the affected plan, and pushes either the new plan model or the validation errors over SSE. A test measures save-to-event time.

**Skills.**
- `make-plan`: run `specter new` (passing any text after the command as the description); open the URL in the agent's own browser if it has one, otherwise run `specter open`; call `specter wait` until the form is submitted; read the repo; write the first draft of all three spec sections; then run the interview with `specter ask`, up to N questions one at a time, on the decisions the user's Involvement covers, each with 2–4 suggested answers; stop sooner when nothing important is left. After every answer: edit the spec, update `interview.asked`, run `specter validate`, and only then choose the next question from the answer and the updated plan. On Skip, ask a different question; on Finish early, stop. Accept answers typed in chat too. Set status to Ready for review at the end.
- Both skills: check `specter inbox` at the start of every turn and act on any comments. Includes the spec-writing rules: EARS criteria, a diagram in every design, tasks sized to about 300k tokens of context, the bug plan rules (regression test first, unchanged-behavior check last), and what makes a good interview question.
- `open-plan`: run `specter open` (or `specter list --print-url`) and open the URL the same way.
- `specter install-skills [--claude|--cursor|--codex]` copies the skills to where each agent looks for them, and installs a prompt hook that adds unread inbox comments to your next message where the agent supports one (Claude Code's `UserPromptSubmit`, Cursor's hooks; check Codex).

- [x] Two CLI calls in a row start exactly one server; a stale `server.json` is replaced automatically
- [x] A request without the token gets a 401
- [x] Saving a plan file produces an SSE event in under 300 ms
- [x] Saving an invalid file produces an error event naming the file, and the last valid plan stays available
- [x] The installer can be run repeatedly without side effects and prints where it wrote files
- [ ] In Claude Code, a comment saved on the page appears in the agent's context on the next message through the installed hook (the hook's output is unit-tested and was checked by running it as Claude Code does in task 11; not yet seen in a live Claude Code session)

Built notes: skills install to `~/.claude/skills`, `~/.cursor/skills` and `~/.agents/skills` (Codex). The `UserPromptSubmit` hook goes in `~/.claude/settings.json` and `~/.codex/hooks.json` (Codex asks the user to approve it with `/hooks`). Cursor's hook docs couldn't be checked, so Cursor relies on the skill telling the agent to run `specter inbox` each turn. `specter open --draft <id>` opens a start page. Until task 4, the server serves a placeholder page if the UI isn't built.

### 4. `s-ui-start`: UI shell, Plans page and start page
Depends on: `s-server-live`

- Svelte 5 app with three pages: **Plans**, **Start** and **Plan** (the Plan page is filled in by task 5).
- Retro handheld theme from CSS variables: mid-grey case, ink lines, magenta and navy accents, a pale green "screen" for diagrams, and a status palette. Fonts and assets bundled; no CDN.
- Works in Cursor's, Codex's and Claude Code's built-in browsers: no pop-ups, no new windows, no service workers, no cookie or local-storage dependence, and no horizontal scrolling at 420 px wide.
- **Plans page:** title, type badge, status, task progress, last update, and a **Make plan** button.
- **Start page:** Title, Requirements, and a footer with Type, Design Involvement, Max questions and Start Plan, all in the top quarter of the screen; Design and Tasks tabs below. Starting saves the draft. If no agent is waiting on the draft, the page shows the "Run `/make-plan` in your agent" message with a copy button.
- When the agent writes the first draft, the Design and Tasks tabs fill in live, with a link to the full plan page.

- [x] Works with no network connection
- [x] The Start page's form takes at most a quarter of the screen at 1280×800, and works at 420 px wide
- [x] Submitting the form while `specter wait` is running returns the exact answers to the CLI
- [x] The app's JavaScript bundle (excluding lazily loaded chunks) is under 150 KB gzipped

Built notes: the JS bundle is about 24 KB gzipped. Fonts are the system font stack, so nothing is downloaded. `plan.json` gained an optional `draftId`; the make-plan skill sets it, and the Start page switches to the plan whose `draftId` matches (or, failing that, to the first new plan after the agent picked up the draft). The Plan page is a live header and overview until task 5. Checked by hand in the built-in browser at 1280×800 (the bug form fits exactly) and 420 px (no horizontal scrolling); Playwright coverage comes in task 9.

### 5. `s-plan-page`: The one-page plan view
Depends on: `s-ui-start`

- One page: header (title, badge, status, "Interview 3 of 8", Approve button), Overview, Requirements or Bug analysis, Design or Fix design, Tasks, with a sticky table of contents.
- Markdown rendering for lists, tables and code. EARS criteria and file lists are collapsed by default.
- Mermaid diagrams in the design sections in the green "screen" theme, loaded only when present; an unknown diagram type shows its source.
- **Task flowchart:** `StepGraph` with Svelte Flow and ELK.js (left to right, edges from `dependsOn`), nodes coloured by status (grey pending, blue pulsing running, green succeeded, red failed). Clicking a node jumps to the task. Tasks link to the requirements they cover and back.
- **Live updates:** apply SSE updates in place, keep scroll position, briefly highlight changed sections, and show a small warning banner with the error when a file is invalid.
- **Question card:** below the header during the interview: "Question 3 of 8", the question, 2–4 answer buttons, a text box, Skip and Finish early. After answering it shows "Thinking about your answer…" until the next question arrives. Past questions and answers are listed, collapsed, under the card.
- **Comments:** a Comment button on each section, requirement and task. A status chip shows "Agent is listening" or "Saved — your agent will see this next time you message it".

- [x] Editing `design.md` on disk updates the page in under 300 ms without moving the scroll position, and highlights the Design section
- [x] Answering a question card returns the answer to a waiting `specter ask`, and the next card appears when the agent asks it
- [x] The question card and comment box are fully usable by keyboard and at 420 px wide
- [x] A 20-task plan lays out without overlapping nodes
- [x] A screenshot test of the example feature plan and bug plan at 1280 px and 420 px wide (done in task 9)

Built notes: measured in the built-in browser, a `design.md` save reached the page in 68 ms and the Design highlight started at 84 ms, with the scroll position unchanged. The question card and comment box were driven by keyboard only at 420 px (no horizontal scrolling). The layout test (`test/plan-page.test.ts`) checks a 20-task plan for overlaps. Markdown is rendered with marked and sanitized with DOMPurify. Mermaid, Svelte Flow and ELK.js load lazily; the main bundle is about 65 KB gzipped. The flowchart fits the width down to 60% zoom; wider graphs pan. Per-plan SSE events now include the plan's `slug`.

Changes after task 5 (on the same branch): the start page became Title + Requirements (an issue key/link or written requirements) with a one-line footer (Type, Design Involvement: *Ask me everything* / *Big calls only* / *You decide*, Max questions as a guideline, Start Plan) and Design and Tasks tabs that fill in live, instead of switching to the plan page. The bug prompts were removed from the form; draft answers are now `{type, title, requirements, involvement, maxQuestions}`. The UI moved to a retro handheld theme. Not yet tried: the make-plan skill in a live agent session.

### 6. `s-acp`: ACP client and agent registry
Depends on: `s-state-cli`

- An ACP client over stdio, built on the official TypeScript SDK. All ACP code stays in `src/acp`.
- Agents configured in `~/.specter/config.json` and `.plans/specter.config.json`. Codex (via `codex-acp`) and Cursor (via the Cursor CLI's ACP mode) are built in; verified: Cursor's ACP mode is `agent acp` (cursor.com/docs/cli/acp). Custom agents are `{command, args, env}`.
- Each task gets a fresh agent process and session in the repo root, with a configurable permission policy.
- The prompt contains the plan's overview, the relevant requirements and design, the task, its acceptance criteria and the `SPECTER_RESULT` rule.
- A mock ACP agent can be scripted to succeed, report failure, omit the result line, crash or hang.

- [x] Against the mock agent, all five outcomes are classified correctly
- [x] Every session update is appended to the task's transcript JSONL

### 7. `s-runner`: Run queue
Depends on: `s-acp`, `s-server-live`

The server owns the queue: it orders the selected task IDs by dependencies and runs them one at a time. On failure it pauses and keeps the rest; retry, skip, cancel and resume are REST endpoints. Queue state is saved, so after a server restart an interrupted run is reported as failed, not lost. Progress goes out over SSE.

- [x] In a batch of 3 where task 2 fails: task 1 succeeds, task 2 fails, task 3 stays pending; retrying task 2 continues to task 3
- [x] Closing every browser tab during a run has no effect on the run

Built notes: `src/runner` holds the queue; one running run per plan (starting a new run cancels a paused one). Endpoints: `GET /api/agents`, `POST /api/plans/:slug/runs {taskIds, agent?}`, `POST …/runs/:runId/{retry,skip,cancel,resume}` (`retry` and `skip` take `{taskId}`). SSE adds `run` (the run record) and `transcript` (one entry of the running task) events. Starting a run moves an approved plan to In progress; it becomes Done when every task has succeeded or been skipped.

### 8. `s-ui-run`: Run controls on the plan page
Depends on: `s-plan-page`, `s-runner`

Shown once a plan is approved: checkboxes on tasks (list and flowchart), an agent picker, a Run button, a spinner on the running task, checkmarks only on tasks that succeeded, red failed tasks with Retry and Skip, a queue bar when paused, and a transcript drawer that streams live output. Reopening the page restores all of it from the server.

- [x] Reloading mid-run shows the same running task and the live transcript
- [x] Only tasks with status `succeeded` show a checkmark

Built notes: checked in the built-in browser against the mock agent (a crash, a scripted failure, Retry continuing to the next task, Cancel, Resume offered, a reload mid-run, 420 px wide with no horizontal scrolling). Ticking a task also ticks its unfinished dependencies; unticking unticks the tasks that need it. Every unfinished task is ticked until you change the selection. Retry and Skip act inside a paused or cancelled run; a failure outside one gets Retry only, which starts a new run of that task. The transcript drawer follows the running task after Run, Retry or Resume, and on reopening the page mid-run; it lists every attempt. The selection and helpers are in `web/src/lib/runs.ts` (unit-tested in `test/run-ui.test.ts`). Task 8's branch also merges task 5's branch, which wasn't on main yet.

### 9. `s-e2e`: Automated end-to-end tests

_Also carries task 5's screenshot test: the example feature and bug plans at 1280 px and 420 px wide._

Depends on: `s-ui-run`

Playwright tests against a real server, a scripted fake agent (a test script that drives the CLI and edits plan files the way an agent would), and the mock ACP agent. Cases:
- `/make-plan` flow: start page → submit → first draft appears → 3 questions answered on the page, each followed by live spec edits and the next question → approve,
- Skip and Finish early on the question card; an `ask` timeout and re-run while the card stays open,
- a comment saved while no agent is waiting is returned once by `specter inbox`,
- the **Make plan** button flow with a later `/make-plan` picking up the draft,
- a single run, a batch run, a failure then retry,
- closing and reopening the tab mid-run, restarting the server mid-run.

- [x] All cases pass in CI on ubuntu, macOS and Windows

Built notes: `npm run test:e2e` (`playwright test`, after `npm run build`) runs 12 tests in Chromium; CI installs Chromium with `npx playwright install --with-deps chromium`, runs them after the unit tests and uploads the HTML report, screenshots included, as an artifact. They took 32 s on ubuntu, 49 s on Windows and about 2 minutes on macOS. The fake agent is `test/e2e/agent.ts`: it runs the built CLI with `--json` (`new`, `wait`, `ask`, `inbox`, `open --print-url`, `stop`) and writes plan files from the examples with atomic renames. Each test gets its own temp repo, `SPECTER_HOME` and server, stopped afterwards. Runs use the mock ACP agent through `.plans/specter.config.json`, with `MOCK_ACP_SCRIPT` for per-task failures and hangs and `MOCK_ACP_DELAY_MS` to keep a task running while the tab is closed. The restart test stops the server with `specter stop` mid-run, opens the page from the new server's link (the token changes), and checks the interrupted task is failed and Resume finishes it. The screenshot tests attach full-page screenshots to the report but don't compare pixels, since fonts differ across the three operating systems; they check that every section heading, the Mermaid diagram and the flowchart render and that nothing scrolls sideways. Also fixed a race in `test/app.test.ts` that failed once on Windows: the invalid-file test took the first `plan` event, which could be the previous test's valid one.

### 10. `s-release`: Standalone binaries and GitHub Releases
Depends on: `s-e2e`

**Standalone binary.** Bundle the CLI, server and built UI into one executable per platform with Node's single-executable application (SEA) feature: Windows x64, macOS arm64 and x64, Linux x64 and arm64. Users need no Node or other runtime. If SEA can't embed the UI assets or spawn ACP agents reliably, fall back to `bun build --compile` and record why.

**Install scripts**, attached to every release:
- `install.sh` (macOS, Linux, WSL) and `install.ps1` (Windows).
- Detect OS and CPU, download the matching binary from the latest release (or a version passed as an argument), verify it against `SHA256SUMS`, and put it on the PATH (`~/.local/bin`, or `%LOCALAPPDATA%\Programs\specter` on Windows, adding it to the user PATH if needed).
- Then run `specter install-skills` for each agent found (Claude Code, Cursor, Codex).
- Running the script again upgrades in place.

**CLI:** `specter update` re-runs the same steps from inside the program; `specter --version` shows the version and build commit.

**Release workflow.** A GitHub Actions workflow triggered by a `v*` tag runs the full test suite, builds every binary on its native runner, smoke-tests each binary (`--version`, `validate` on the example plans, start the server and fetch the UI), and publishes a GitHub Release with the binaries, `SHA256SUMS`, both install scripts and release notes generated from commits.

PyPI wheels (for `uv tool install` / `uvx`) and npm are **out of scope for v1**. Keep the build output so they can wrap the same binaries later.

- [ ] Pushing a `v0.1.0-rc.1` tag produces a release with five binaries, `SHA256SUMS` and both install scripts
- [ ] On a clean machine for each OS (no Node installed), the one-line install puts `specter` on the PATH, and `specter --version` and `/open-plan` work
- [x] The install script refuses a binary whose checksum doesn't match
- [x] Re-running the install script, or `specter update`, upgrades an older version in place

Built notes: Node's single executable (SEA) works on four of the five platforms. The exception is macOS x64: Node doesn't support SEA there (dyld refuses the injected binary with "unsupported thread-local, larger than 4GB", and Node's docs list macOS as arm64 only), so `specter-darwin-x64` falls back to `bun build --compile` from the same source, with the assets passed in as base64 strings; it runs the same smoke, end-to-end and install tests. `npm run build:binary` (`scripts/build-binary.mjs`) bundles `src/cli/standalone.ts` with esbuild into one CommonJS file (SEA needs CommonJS; `import.meta.url` points at the bundle), embeds `dist/web` and `skills/` as SEA assets with an `index.json` list, and injects the blob into the running Node with postject (macOS: signature removed, then an ad-hoc one). `src/embedded.ts` reads the assets: the server serves the UI from them and `install-skills` writes the skills from them. The binary starts the server and ACP agents as its own child processes; a run through the mock ACP agent works with no Node on PATH. Version and commit are baked in (`SPECTER_VERSION` from the tag); `specter --version` prints `specter 0.1.0 (f84f16a)` and `--json` adds `commit`. `specter update [<version>]` (`src/update`) downloads the release binary for the platform, checks `SHA256SUMS`, replaces the running binary (renamed aside on Windows), then runs `install-skills` if an agent is installed; outside the binary it says to update the way you installed. `install.sh` and `install.ps1` default to `releases/latest/download`, take a version, refuse a checksum mismatch, install to `~/.local/bin` or `%LOCALAPPDATA%\Programs\specter`, add it to the shell profile or user PATH, and run `install-skills` for agents found. `SPECTER_DOWNLOAD_URL` points the scripts and `update` at another folder for tests. The release workflow runs CI, builds each binary on its own runner with Node 24, smoke tests it (`scripts/smoke-binary.mjs`: no Node on PATH, `--version`, `validate`, server and UI, one ACP run, `install-skills`) and runs the e2e tests against it (`SPECTER_E2E_BINARY`), tests both install scripts and `specter update` on all five runners against a local copy of the release (bad checksum refused, upgrade from an older build), and only then publishes. Tags with a hyphen are published as pre-releases, so the `latest` links start working at v0.1.0; release candidates install with their own links, which the generated notes show. A run by hand or a pull request touching the release files does a dry run without publishing. The binaries aren't code signed: a manual download triggers macOS Gatekeeper and Windows SmartScreen warnings (the install scripts don't). Details in `docs/releasing.md`. The dry run on pull request #8 passed on all five runners: every binary's smoke and end-to-end tests, and the install tests (bad checksum refused by both scripts and by `specter update`, upgrades in place from an older build). The first two checkboxes wait for the `v0.1.0-rc.1` tag.

### 11. `s-smoke-docs`: Smoke tests and docs
Depends on: `s-release`

**Smoke tests.** Use binaries installed from the release candidate. A checklist in `docs/smoke-test.md` for `/make-plan` and `/open-plan` with real agents: Cursor, Codex and Claude Code, each using **its own built-in browser** and the default-browser fallback, on Windows, macOS, Linux and WSL (NAT and mirrored networking). Record the exact way each agent opens a URL in its browser, and update the skills if it differs. Record results in the doc.

**Docs.** README: install (the one-line scripts and manual download), updating, the two skills, the start page and interview, the plan folder format, agent config including custom ACP agents, where state is stored, reserved project fields, and how to develop Specter.

- [ ] Every agent × OS combination is recorded as pass, as fail with a link to an issue, or as N/A with a reason
- [ ] A new user can go from the one-line install to an approved plan by following only the README

Built notes: no release was published (the `v0.1.0-rc.1` tag wasn't pushed), so these checks used a build from source instead of release binaries. `docs/smoke-test.md` holds the checklist and the results: only Claude Code on Linux has been tried, partly, because Claude Code couldn't sign in in the build container; every other agent × OS cell is recorded as "not run", so the first checkbox stays open. The make-plan flow was run step by step as the skill says (`new`, `wait`, writing and validating the plan, `ask` with a timeout and re-attach, Finish early, approval) and passed; the `UserPromptSubmit` hook was run the way Claude Code runs it; and Claude Code (through its ACP adapter) listed both skills as commands. Fixes from this: Specter writes `.plans/.specter/.gitignore` so state never shows in the user's `git status`; the skills pre-approve `specter` commands in Claude Code (`allowed-tools: Bash(specter:*)`), carry argument hints, and say a terminal agent opens pages with `specter open`; Claude Code is a built-in run agent (`claude`, through `claude-agent-acp`, the `@agentclientprotocol/claude-agent-acp` adapter), checked up to the sign-in. The README was rewritten for a new user: install by script, manual download and from source (`npm link` or a locally built binary), `install-skills`, a walk-through from `/make-plan` to Approve in Claude Code, updating, the plan format, agents, where state lives and development. The second checkbox waits for someone new to follow it end to end.

## Open items

- Confirm how each agent opens a URL in its built-in browser: Claude Code in a terminal has none and uses `specter open` (confirmed); the Claude Code desktop app, Cursor and Codex are still to be checked (see `docs/smoke-test.md`).
- Run the smoke checklist in `docs/smoke-test.md` with real, signed-in agents on each OS, including a task run with the `claude` agent.
- Publish the first release (`v0.1.0-rc.1`, then `v0.1.0`); task 10's first two checkboxes wait for it.
- ~~Confirm the command that starts Cursor's CLI in ACP mode~~: confirmed in `s-acp`: `agent acp` (older installs: `cursor-agent acp`).
- Confirm which prompt hooks Cursor and Codex offer for delivering inbox comments (in `s-server-live`).
- ~~Confirm Kiro's bugfix-spec structure~~: confirmed in `s-foundation` (headings and WHEN … THEN templates match; Specter adds C/E/U IDs). See docs/plan-format.md.
