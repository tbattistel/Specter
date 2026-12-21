# Specter v2 — task list and plans

**Status:** planning; item 7 is in PR #9, item 8 is being built, the rest wait for a go · **Created:** 2026-12-21 · **Updated:** 2026-12-21

This file is the shared task list for Specter after v1. It lists what is left of v1, then every v2 item with its plan in short: requirements, design, tasks, open questions and what it depends on. Each item was planned against `main` at f84f16a. Plans follow the same spec style as [`specter-v1.md`](specter-v1.md): EARS acceptance criteria, then design, then tasks sized to one agent session of about 300k tokens.

When an item is built, its full plan should move into its own plan folder and this file should keep one line pointing to it.

## Status at a glance

| # | Item | State | Waits on |
|---|---|---|---|
| v1-10 | Standalone binaries and GitHub Releases (`s-release`) | Merged (PR #8) | The `v0.1.0-rc.1` tag |
| v1-11 | Smoke tests and docs (`s-smoke-docs`) | Not started | v1-10 and the rc tag |
| 1 | [Review tab](#1-review-tab) | Planned | Go; agent picker for model choice; folder move |
| 2 | [Rename commands to `/specter`, `/specter-plan`, `/specter-review`](#2-rename-commands) | Planned | Folder move (same PR is fine) |
| 3 | [Move to a configurable `.specter/` folder](#3-move-to-a-configurable-specter-folder) | Planned | Go |
| 4 | [Epic planning](#4-epic-planning) | On hold | v1 done, then go |
| 5 | [Jira integration](#5-jira-integration) | Planned | Folder move, rename, epic planning |
| 6 | [Agent and model picker, auto start](#6-agent-and-model-picker-and-auto-start) | Planned | Go |
| 7 | [Follow the repo's agent rules](#7-follow-the-repos-agent-rules) | Open in PR #9 | Review and merge |
| 8 | [Review card after each task run](#8-review-card-after-each-task-run) | Being built on its own branch | none |
| 9 | [Optional tasks and pause points](#9-optional-tasks-and-pause-points) | Planned | Go |
| 10 | [Correctness properties](#10-correctness-properties) | Planned | Go; rename for the skill task |

### Land order

```mermaid
flowchart LR
  R8[v1-10 release, merged] --> RC[rc tag] --> S11[v1-11 smoke + docs]
  R8 --> MV[3 .specter/ folder move]
  MV --> RN[2 command rename]
  RN --> RV[1 Review tab]
  PK[6 agent + model picker] --> RV
  MV --> EP[4 epic planning]
  RN --> EP
  EP --> JI[5 Jira]
  RN --> JI
  R8 --> OP[9 optional + pause]
  RN --> CP[10 correctness properties]
  RU[7 repo agent rules]
  RC8[8 review card]
  RC8 -. shares src/review/risk.ts .- RV
```

- Release PR #8 is merged, so the folder move and the rename can branch from `main` now. The rename can land in the same PR as the folder move.
- Items 7 and 8 need nothing from the others. Item 8 and the Review tab share `src/review/diff.ts`, `src/review/risk.ts`, the `reviewRisk` config and the `humanReview` shape: whichever is built first writes them.
- Epic planning waits until v1 is done.

## Left from v1

Full text in [`specter-v1.md`](specter-v1.md), tasks 10 and 11.

- **Task 10, `s-release`** (merged in PR #8). Built: Node SEA binaries (macOS x64 built with `bun build --compile`, since Node SEA on macOS supports arm64 only), `install.sh`, `install.ps1`, `specter update`, the release workflow (dry run on PRs that touch release files, publish only on a `v*` tag), `docs/releasing.md`. The dry run passed on all five runners, including the install tests. Left: push the `v0.1.0-rc.1` tag on `main` to tick the first two checkboxes. Hyphenated tags publish as pre-releases.
- **Task 11, `s-smoke-docs`.** Smoke-test the rc binaries with Cursor, Codex and Claude Code on Windows, macOS, Linux and WSL, record results in `docs/smoke-test.md`, and finish the README.
- **v1 open items:** confirm how each agent opens a URL in its built-in browser; confirm which prompt hooks Cursor and Codex offer for delivering inbox comments.

---

## 1. Review tab

**State:** planned, build on go. **Tasks:** `r-core` → `r-queue-api` → `r-ui` → `r-e2e-docs`.

A new **Reviews** tab runs standalone review prompts (Security, Bugs, Plan check, Vague requirements, plus custom kinds) against an open pull request or the current branch, in a fresh read-only agent session using the user's own agent login, and keeps the results in Specter. Each review opens with what needs a human's eyes. It reuses `runAgentTask` in `src/acp/client.ts`, so no API key and no new agent setup. Out of scope for now: posting comments or a commit status to GitHub, a GitHub Action, blocking merges.

### Requirements

- **R1 Pick what to review.** List the repo's open PRs (number, title, author, branch) through the local `gh` login (R1.1). If `gh` is missing or signed out, say so in one line and still offer the current branch (R1.2). The current branch is reviewed against its merge base with the default branch, uncommitted changes included (R1.3). `/specter-review` opens the tab in the agent's built-in browser, with a PR number or branch after the command already picked (R1.4).
- **R2 Run a review.** Each kind's button starts one fresh session for that kind, with the agent and model picked in that button's own dropdown (R2.1, R2.7, R2.8: dropdowns start on the default agent and model and change independently). Permission requests to edit, delete, move or run a command are rejected; read, search and think are allowed (R2.2). The transcript streams to the page and the review keeps running with every tab closed (R2.3). Cancel stops it (R2.4). A diff over the size cap sends the changed-file list and a truncated diff and names the cut files (R2.5). Reviews run one at a time in their own queue, alongside task runs (R2.6).
- **R3 Results live in Specter.** Show the summary, risk areas ranked most to least risky, and findings grouped by severity with file and line (R3.1). A reply with no valid result block is kept as Markdown and marked unstructured, not failed (R3.2). Reviews survive restarts; one cut off by a restart reads interrupted (R3.3). A review of a PR that has new commits is marked out of date with the commit it ran against (R3.4).
- **R4 Review kinds.** Built-in Security, Bugs and Plan check look for correctness and security problems, skip style, and name places a human should look (R4.1). A linked plan's requirements and design go into the prompt, and Plan check reports which acceptance criteria the diff meets, misses or breaks (R4.2). Custom kinds come from the repo or user config (R4.3). Every kind reports correctness, security and performance findings only, with file and line, at most 10 per review (R4.4). Plan check rates drift from the plan's intent from 1 (perfect alignment) to 5 (major drift) (R4.5). A Vague requirements kind reviews a linked plan, not a diff, and reports untestable words (fast, easy, user friendly, appropriate) and features with no IF … THEN error case (R4.6).
- **R5 Act on a finding.** Fix prompt shows a ready prompt with file, line, problem and fix, with Copy (R5.1). With a linked plan, Send to inbox adds the finding to that plan's comment inbox (R5.2). Comments on a review go to that review's inbox, which the `/specter-review` skill reads like plan comments (R5.3).
- **R6 Show what needs a human.** A Needs human review section above the findings lists each flagged file with category and reason (R6.1). Specter flags files itself, by path and by added or removed lines, in these categories: auth and permissions, money, data deletion, schema and migrations, public APIs, new dependencies, CI and secrets (R6.2). It flags tests that were deleted, newly skipped, or lost assertions (R6.3). The agent's `reviewFocus` (2 or 3 places, each with file, line, why) shows there too (R6.4), and so does Plan check drift of 3 or more (R6.5). With nothing flagged, no high finding and drift 2 or lower, the review reads **Low risk**; no review is ever labelled approved (R6.6). `reviewRisk` rules in config add to or turn off the built-in rules (R6.7).

### Design

| Piece | Where | What it does |
|---|---|---|
| Targets | `src/review/targets.ts` | `listTargets()` via `gh pr list --json number,title,author,headRefName,headRefOid`; `loadDiff(target)` via `gh pr diff <n>` or `git diff <merge-base>` |
| Kinds | `src/review/kinds.ts` | Built-in prompts merged with `reviewKinds` from the config files `loadConfig` reads |
| Prompt | `src/review/prompt.ts` | `buildReviewPrompt(kind, diff, plan?)`: instructions, "skip style", diff capped at 200 KB with the full changed-file list, linked plan, result-block rule |
| Result | `src/review/result.ts` | `parseReview(text)` reads the last fenced `specter-review` JSON block |
| Risk | `src/review/risk.ts` | Computes flags from the diff, independent of the agent (shared with item 8) |
| Store | `src/store/reviews.ts` | `.specter/reviews/<id>/`: `review.json`, `transcript.jsonl`, `inbox.jsonl` |
| Queue | `src/review/queue.ts` | One review at a time, separate from the task `Runner`; emits `review` and `review-transcript` |
| UI | `web/src/pages/ReviewsPage.svelte`, `ReviewPage.svelte` | Plans / Reviews switch in the header, routes `/reviews` and `/reviews/:id` |

- **Read-only sessions.** `runAgentTask` with policy `{ allow: ['read', 'search', 'think'], default: 'reject' }` (the existing `PermissionPolicy` type supports it). The picked model is set on the session before the prompt (item 6). Specter fetches the diff, so the agent never needs `gh` or `git`.
- **Record.** `{ id, kind, agent, model, target: { type: 'pr' | 'branch', number?, branch, headSha }, plan?, status: queued | running | done | unstructured | failed | cancelled | interrupted, result?, reply, truncatedFiles?, humanReview?, createdAt, endedAt? }`. One record per button press; the list groups by target. `humanReview: { level: 'needs-human' | 'low-risk', flags[], weakenedTests[], focus[], drift? }`.
- **Endpoints.** `GET /api/reviews/targets`, `GET /api/review-kinds`, `GET /api/reviews`, `GET /api/reviews/:id`, `GET /api/reviews/:id/transcript`, `POST /api/reviews { target, kind, agent, model?, plan? }`, `POST /api/reviews/:id/cancel`. SSE adds `review` and `review-transcript`.
- **UI.** Target picker (PRs first, then current branch), optional plan picker, one button per kind each with the shared agent and model picker from item 6. Kinds that need a plan are disabled until one is picked. Past reviews newest first with status and an Out of date badge. A review page shows summary, ranked risk areas, findings by severity (collapsed past five), Fix prompt, and the transcript drawer. Works at 420 px.
- **Built-in risk rules** (a starting list, visible on each review and editable per repo):

  | Category | Paths | Added or removed lines |
  |---|---|---|
  | Auth and permissions | `auth`, `session`, `permission`, `middleware` | `password`, `token`, `jwt`, `role`, `authorize` |
  | Money | `billing`, `payment`, `invoice` | `price`, `amount`, `currency`, `refund` |
  | Data deletion | | `DELETE FROM`, `DROP`, `TRUNCATE`, `rm -rf`, `.delete(`, `unlink(` |
  | Schema and migrations | `migrations/`, `*.sql`, `*.prisma`, `schema/` | `ALTER TABLE`, `CREATE TABLE` |
  | Public APIs | `openapi*`, route files, package entry points | `app.get(`, `router.`, changed `export` lines in entry points |
  | New dependencies | `package.json`, lock files, `requirements*.txt`, `go.mod`, `Cargo.toml` | |
  | CI and secrets | `.github/workflows/`, `.env*`, `*.pem`, `Dockerfile` | `secret`, `API_KEY`, `PRIVATE KEY` |
  | Weakened tests | deleted test files | new `.skip`, `xit`, `xdescribe`; fewer `expect(` or `assert` lines than the base |

- **Why a first filter, never an approval.** The best AI reviewer on GitHub's ReviewBench finds about 26% of known issues, and AI reviewers comment far more on style and design and far less on security and correctness than people do (ARCTIC paper). So the prompt steers to correctness and security, and the page shows Low risk at best. Specter's edge is that intent is already written down: the plan's requirements, design and acceptance criteria. See [Background research](#background-research-what-needs-human-review).

### Tasks

| Task | Covers | Depends on | Done when |
|---|---|---|---|
| `r-core`: targets, kinds, prompt, result parser, store, `reviewKinds` config, `src/review/risk.ts` | R1.1–R1.3, R2.5, R3.2, R4.1–R4.5, R6.2, R6.3, R6.7 | none | A fixture diff touching a migration, `package.json` and a test with a new skip is flagged in all three; a fake `gh` lists PRs, no `gh` still lists the branch; a diff over 200 KB is cut with every file listed; `parseReview` accepts a valid block and gives `unstructured` otherwise |
| `r-queue-api`: queue, endpoints, SSE, mock agent replies with a review block | R2.1–R2.4, R2.6, R3.3, R3.4, R4.6 | `r-core`; item 6 for models | Two kinds with two agents on one target make two `done` records with transcripts; an edit or execute request is rejected and logged; a review during a task run leaves the run alone; a restart mid-review reads `interrupted` |
| `r-ui`: header switch, pages, forms, results, Fix prompt, `specter review` CLI for `/specter-review` | R1.2, R1.4, R2.7, R2.8, R3.1, R3.4, R5, R6.1, R6.4–R6.6 | `r-queue-api` | A reload mid-review shows the same live transcript; findings group by severity; no horizontal scroll at 420 px |
| `r-e2e-docs`: Playwright against the mock agent, `docs/reviews.md`, README line | | `r-ui` | e2e passes on Linux, macOS and Windows; one real review with Cursor or Codex on a small PR, noted in the docs |

### Open questions

- Read-only depends on the agent asking. If Cursor's or Codex's ACP mode runs reads or commands without asking permission, the prompt is the only guard. The real run in `r-e2e-docs` should check.
- Diff cap: 200 KB is a first guess; a big PR could be split into one review per group of files.
- Commit `review.json` or not. Transcripts probably belong in gitignored state either way.
- Rule noise: real reviews should show whether the starting list needs trimming.
- Later: post a commit status or PR comments through `gh`; run as a GitHub Action; show a plan's reviews on its plan page; read review rules repos already keep (`REVIEW.md`, `## Code Review Rules` in `AGENTS.md`, `.cursor/BUGBOT.md`); have the harness run a verify command; review with a different model than the one that wrote the code.

---

## 2. Rename commands

**State:** planned. PR #8 (merged) also touched skill names, so branch from current `main`. Can share a PR with item 3; land order is folder move, then rename.

| Old | New | Behaviour |
|---|---|---|
| `/open-plan` | `/specter` | No argument: Plans page. With a slug: that plan. Also carries the "edit a plan" guidance. |
| `/make-plan` | `/specter-plan` | Same flow; text after it is the description. |
| (new) | `/specter-review <plan or PR>` | Opens the Review tab (item 1). Until that ships, opens the plan page. |

**Files.** `skills/make-plan` → `skills/specter-plan`, `skills/open-plan` → `skills/specter`, new `skills/specter-review`; `src/install/index.ts` (the `bundledSkillsDir` marker is `'make-plan'`; add cleanup of old folders); `src/cli/commands.ts` (install-skills summary, "No plans yet" hint); `src/store/drafts.ts` comments; `web/src/pages/StartPage.svelte` (copy button and "Run /make-plan"); `web/src/pages/PlansPage.svelte` (empty text); `README.md`; `docs/cli.md`; `test/install.test.ts`; `test/e2e/make-plan.spec.ts` (rename the file too); `test/e2e/agent.ts` comment. From PR #8: `scripts/smoke-binary.mjs`, `scripts/test-install.sh`, `scripts/test-install.ps1`. Leave `specter-v1.md` as history, or add a note.

**Existing installs.** `install-skills` only writes, so old `make-plan` and `open-plan` folders would keep answering. `install-skills` removes `~/.{claude,cursor,agents}/skills/{make-plan,open-plan}` only when their `SKILL.md` is Specter's (frontmatter name matches and it mentions `specter `), and reports "removed". Users rerun `install-skills` or `specter update`.

**With the folder move.** Update the `.plans` mentions in the same files: both skills (5), README (6), `docs/agents.md`, `docs/cli.md`, `docs/plan-format.md` (10), `PlanPage` and `StartPage` (1 each). Skills should say "the plans folder" and let `specter` print the path, not hardcode it.

---

## 3. Move to a configurable `.specter/` folder

**State:** planned, build on go; branch from current `main` (PR #8 is merged).

### Target layout

```
.specter/
  config.json        repo config (was .plans/specter.config.json); committed
  plans/<slug>/      plans (default plansDir); committed
  reviews/           review results (default reviewsDir); committed
  .state/            drafts, questions, inbox, progress, runs, transcripts, listeners; ignored
  .gitignore         one line ".state/", written by Specter when it creates .specter/
```

New repo-config fields `plansDir` (default `.specter/plans`) and `reviewsDir` (default `.specter/reviews`). Repo config only, not `~/.specter/config.json`, so a team shares one layout. `.specter/` itself and `.state/` stay fixed so Specter can always find the config first.

### Problems found with the first proposal, and fixes

1. **Root finding would land on the home folder.** `findRoot` walks up looking for the marker before it tries `.git`, and `~/.specter/` already exists for anyone who ran Specter (server registry, user config). Fix: check `.specter` and `.git` together at each level (nearest wins) and never count the Specter home (`SPECTER_HOME` or `~/.specter`) as a repo marker.
2. **Configured paths must stay inside the repo**, since the server writes plan files from the page. Reject absolute paths, `..`, `.`, anything inside `.specter/.state`, and `plansDir` equal to `reviewsDir`.
3. **State no longer lives inside the plans folder.** The watcher must walk two bases with prefixes (`plans/…`, `state/…`), and a third for reviews later.
4. **Nothing ignores state in user repos today.** Writing `.specter/.gitignore` with `.state/` fixes it without touching the root `.gitignore`.
5. **Skills hardcode `.plans/<slug>/`.** `specter new` (and `--json`) prints the plans folder, and the skills say "write in the folder `specter new` printed". `install-skills` must be rerun after upgrading.

### Old repos

No release is tagged yet, so the only old layouts are test repos and this repo's own `.plans/`. Proposed small fallback: if `.specter/` is missing and `.plans/` exists, use the old layout and print "This repo uses the old .plans/ folder. Run specter migrate to move it to .specter/." `specter migrate` moves plans, state and config (`git mv` for tracked files) and writes `.specter/.gitignore`. It can be dropped if the move lands before the first release.

### Files

- **Code (12):** `src/store/paths.ts` (layout resolver reading `plansDir`/`reviewsDir`, cached per root; `findRoot` fix; `stateDir` → `.specter/.state`; `reviewsDir()`; legacy detection), `src/acp/config.ts` (config at `.specter/config.json`, new fields), `src/watch/index.ts` (two-base scan, per-folder watchers on Linux), `src/store/plans.ts`, `inbox.ts`, `listening.ts`, `drafts.ts`, `src/runner/index.ts`, `src/cli/commands.ts` (`new` prints the folder, new `migrate`), `src/cli/main.ts`, `src/server/app.ts` (layout read once at start), `src/plan/load.ts`.
- **Tests:** `test/helpers/tmp.ts`, `test/acp/client.test.ts`, `test/acp/units.test.ts`, `test/app.test.ts`, `test/cli-commands.test.ts`, `test/install.test.ts`, `test/runner.test.ts`, `test/e2e/agent.ts`, plus from PR #8 `test/e2e/global-setup.ts` and `scripts/smoke-binary.mjs`. New: `findRoot` with `~/.specter` present, legacy fallback, migrate, a custom `plansDir` end to end, rejected `plansDir` values.
- **Docs, skills, schema, config (12):** `README.md`, `docs/cli.md`, `docs/agents.md`, `docs/plan-format.md`, `schema/plan.v1.schema.json`, both skills, `.gitignore`, `.prettierignore`, `eslint.config.js`, and move this folder's plans to `.specter/plans/` with the README link fixed.
- Installers need no change; release notes should say to rerun `specter install-skills`.

---

## 4. Epic planning

**State:** on hold. Keep it on the list; build only after v1 is done and on go.

An epic is a plan folder with `kind: "epic"` and an `epic.md`. Each slice is an ordinary feature or bug plan whose `parentId` names the epic. Slices start in a new `outline` status with just a title and summary and are specced one at a time with the usual interview. The Plans page shows each epic with its slices under it, and the epic page rolls up progress. Builds on what v1 reserved: `parentId`, and `kind` (which today only rejects `"project"`).

### Requirements

- **R1 Epic folders.** `kind: "epic"` requires `epic.md` and an ordered `slices` list, and not `type`, `requirements.md`, `design.md` or tasks (R1.1). `epic.md` must have `## Goals`, `## Scope`, `## Non-goals`, `## Slices` (R1.2). Errors for a slice that is missing or whose `parentId` isn't the epic (R1.3), a `parentId` that is missing or not an epic (R1.4), slice `dependsOn` cycles or links outside the epic (R1.5); a warning for a plan with `parentId` the epic doesn't list (R1.6). `kind: "project"` still fails with the v1 message (R1.7).
- **R2 Outline slices.** An `outline` slice needs only `plan.json` with title, summary and empty tasks (R2.1). `outline` without `parentId` is an error (R2.2). Runs on an epic or an outline slice are refused with a 409 that says what to do (R2.3).
- **R3 Plans page grouping.** Slices show under their epic in order with type, status and progress (R3.1); the epic row shows slices done and tasks done across slices (R3.2); plans without `parentId` list as today (R3.3); a slice whose epic is broken lists on its own with a warning (R3.4).
- **R4 Epic page.** Overview, rendered `epic.md` and a slice graph with status (R4.1); slices link back to their epic (R4.2); **Spec this slice** on an outline slice creates a linked start-page draft and shows the command (R4.3); approving an epic changes no slice (R4.4); comments on epics reach `specter inbox` (R4.5).
- **R5 Skill.** Picking **Epic** on the start page records type `epic`; the skill writes the epic folder and one outline slice per slice, then interviews about scope and slicing (R5.1). `specter wait` prints the epic id and slice slug for a linked draft (R5.2). Speccing a slice keeps its slug and `parentId`, moves it `outline` → `interviewing`, and reads `epic.md` and earlier slices first (R5.3). `specter new --slice <slug>` makes a linked draft (R5.4).
- **R6 Roll-up.** A run on a slice of an approved epic sets the epic `in-progress` (R6.1); all slices `done` sets the epic `done` (R6.2).

### Design

- **Format.** Slices are flat sibling folders under the plans folder, linked by `parentId`, so routes, store, runner, slugs and progress keep working unchanged.

  ```
  .specter/plans/checkout-v2/    plan.json (kind "epic"), epic.md
  .specter/plans/checkout-api/   plan.json (parentId "checkout-v2"), requirements.md, design.md
  .specter/plans/checkout-ui/    plan.json (parentId "checkout-v2", status "outline")
  ```

  Epic `plan.json`: `version: 1`, `id`, `kind: "epic"`, `title`, `overview`, `status`, `interview`, timestamps, `tasks: []`, and `slices: [{ id, dependsOn }]`. `type` becomes optional for epics only, via `if`/`then` in the schema. The format stays version 1 (additive); older binaries reject epics. `outline` joins `PLAN_STATUSES` before `draft`. `epic.md`: `# <title>`, the four headings, and `### <slug>: <title>` per slice; a mermaid diagram is recommended (warning only).
- **Validation.** `src/plan/types.ts` (`kind: 'plan' | 'epic' | 'project'`, `outline`, `slices`, `markdown.epic`, parsed `epic`); `src/plan/load.ts` branches on `kind`; new `src/plan/epic.ts` with `parseEpic()` and `checkLinks(root, plan)` for R1.3–R1.6, called by `specter validate` and `listPlans` (single-folder `loadPlan` stays pure); cycles reuse `findCycles()`. Messages name file, field and slice, in the style of `formatIssue`.
- **Store, API, runner.** `PlanSummary` gains `kind`, `parentId`, and for epics `slices` plus a roll-up `{ slicesDone, slicesTotal, tasksDone, tasksTotal }`. `GET /api/plans/:slug` adds slice summaries for an epic and `{ epic: { slug, title } }` for a slice. `Runner.start` adds the two 409s; `setPlanStatus` updates the parent epic.
- **Web.** `PlansPage.svelte` renders epics as cards with a roll-up bar and indented slice rows; `PlanPage.svelte` epic view with `epic.md` and the slice graph through `StepGraph.svelte`; `outline` pill and `epic` badge.
- **Drafts, CLI, skill.** Drafts accept type `epic` and an optional `slice`; `POST /api/drafts` accepts `{ slice }` and pre-fills from the slice; `specter new --slice`; Epic and Slice sections in the plan skill.
- Out of scope: nested epics, epics across repos, a kanban view. Jira is item 5.

### Tasks

| # | Task | Covers | Depends on | Done when |
|---|---|---|---|---|
| 1 | `t-epic-format`: types, schema, load branches, `plan/epic.ts`, validate wiring, docs, `examples/epic-checkout` | R1, R2.1, R2.2 | Folder move | Unit tests per criterion; the example validates; `kind: "project"` still fails with the v1 message |
| 2 | `t-epic-store-api`: summaries and roll-up, API extras, runner 409s, status roll-up | R2.3, R3.2, R6 | 1 | Server and runner tests cover both 409s and both R6 transitions |
| 3 | `t-plans-page-groups`: grouped epic cards, pill, badge | R3 | 2 | An epic with three slices renders in order; an orphan slice shows its warning |
| 4 | `t-epic-page`: epic view, slice breadcrumb, approve and comments | R4.1, R4.2, R4.4, R4.5 | 2 | Epic view covered; approving an epic leaves every slice unchanged |
| 5 | `t-slice-drafts`: draft type and slice link, start-page Epic option, Spec this slice, `specter new --slice`, `specter wait` lines | R4.3, R5.1, R5.2, R5.4 | 4 | Drafts and CLI tests cover the linked draft end to end |
| 6 | `t-skill-epic`: Epic and Slice skill sections, README, `docs/cli.md`, Playwright spec | R5.1, R5.3 | 5, command rename | The e2e epic spec passes in CI |

Tasks 3 and 4 can run side by side after 2.

### Open question

- Should approving an epic offer to spec the first outline slice straight away, or stay a separate click?

---

## 5. Jira integration

**State:** planned, build on go. Depends on the folder move (plan paths), the command rename (both edit the skills) and epic planning (the epic parts).

Specter **reads** Jira to get the descriptions it plans from, and **writes** in one place only: after an epic is approved, it can send the epic and its slices to Jira once the user approves a preview. Every Jira call goes through the Atlassian MCP on the agent that launched Specter, so Specter holds no Jira credentials. Out of scope: writing plain plans or tasks to Jira, moving issues between statuses, deleting issues, and Jira access for ACP task runs (they start with `mcpServers: []` and stay that way).

### Requirements

- **R1 Start a plan from a Jira issue.** A Jira key (`ABC-123`) or browse link alone in Requirements shows a "Jira issue: your agent will read it" hint (R1.1). The agent reads summary, description, type and status before drafting (R1.2). A Bug with Type unset becomes a bugfix plan (R1.3). Key, URL, site, type, summary and Jira's updated time are saved in `plan.json` under `jira.source` (R1.4). With no Atlassian tools or a failed read, the agent asks for a paste and leaves `jira` out (R1.5).
- **R2 Tasks from child issues.** The agent writes tasks from each child's summary and description (R2.1), saves the child's key and URL on the task (R2.2), and splits a child too big for one session into tasks that share its key (R2.3).
- **R3 Epic from a Jira epic.** With epic planning, a Jira Epic starts a Specter epic whose slice outlines come from its children, keeping their keys (R3.1); without it, a feature plan with tasks from the children (R3.2).
- **R4 Re-read.** **Re-read from Jira** on the plan page (or asking in chat) re-reads every linked issue (R4.1); changed issues are listed in chat and the affected requirements and tasks updated, keeping task IDs (R4.2); with no changes, say so (R4.3).
- **R5 Links.** The source key links from the plan header (R5.1); task and slice keys link from cards and flowchart nodes (R5.2).
- **R6 Send an approved epic to Jira (the one write).** **Send to Jira** shows on an approved epic, site and project prefilled from repo config (R6.1). The agent builds a preview of the epic and one story per slice, each marked create or update, shown with Approve and Cancel (R6.2). No write before Approve (R6.3). Then it creates issues with no key, updates summary and description of the rest, and saves each key (R6.4). An epic that started from a Jira epic reuses that epic and its children (R6.5). Failed writes keep the saved keys, show Jira's message and offer Retry for those items only (R6.6). Never delete, transition or reassign issues (R6.7).
- **R7 Access stays with the agent.** No writes outside R6 (R7.1); no Jira tokens, passwords or OAuth state in Specter's config, state or plan files (R7.2); ACP task runs keep no MCP servers (R7.3).

### Design

- **Plan format** (optional fields, still `version: 1`): `"jira": { "site", "source": { "key", "url", "type", "summary", "updated" } }` on the plan; `"jira": { "key", "url", "updated" }` on a task; `"jira": { "key", "url" }` on an epic's slice entries; `jira.lastExport` on an epic. Keys match `^[A-Z][A-Z0-9_]+-\d+$`, URLs must be https. Files: schema, `src/plan/types.ts`, `src/plan/validate.ts`, `docs/plan-format.md`. Builds before this reject the fields (`additionalProperties: false`). Repo config `.specter/config.json` gets `jira: { site, project, storyType }` for the export only, no secrets.
- **Reading.** The plan skill's issue-key step becomes a Jira section: find the site (`getAccessibleAtlassianResources`), read the issue (`getJiraIssue`) and children (`searchJiraIssuesUsingJql`, `parent = ABC-100`), turn the text into EARS requirements and tasks, save keys and `updated` times. The open skill handles Re-read. Both skills say: outside the epic export, call no tool that creates, edits, transitions, comments on or links issues. Skills name the action as well as the tool, since the MCP has renamed tools before.
- **Page.** `StartPage.svelte` hint; `PlanPage.svelte` source link; `TaskList.svelte` and `graph/TaskNode.svelte` keys. Re-read posts an inbox comment with target `jira` through the existing `POST /api/plans/:slug/comments`, so no new endpoint.
- **Epic export.** `src/store/jira.ts` keeps one `jira.json` per epic in its gitignored state folder (via `planState`): request, preview rows, per-item results. CLI: `specter jira preview <epic> --file <json>` blocks until Approve or Cancel (exit 3 on timeout, re-attaches when run again, like `specter ask`); `specter jira record <epic> --item <epic|sliceId> --key <K> --url <U>` or `--error <msg>`; `specter jira done <epic>`. Server: `GET`, `POST …/jira/request`, `…/approve`, `…/cancel`, `…/retry` under `/api/plans/:slug/`, a `jira` SSE event, a Jira panel on the epic page. The skill creates with `createJiraIssue`, updates with `editJiraIssue`, and labels issues `specter-<slug>` to find them again if keys are lost.
- **Errors.** No Jira tools: the agent says so; an export request closes as failed with the reason. A partial write keeps recorded keys and Retry sends only failed items.

### Tasks

| # | Task | Covers | Depends on | Done when |
|---|---|---|---|---|
| 1 | `j-format`: `jira` fields, schema, types, validator, docs, example, config loader | R1.4, R2.2, R5 (data), R7.2 | Folder move | Existing examples still validate; keyed plans validate; a bad key or non-https URL fails naming field and task; config merges `jira` |
| 2 | `j-read-skills`: Jira read sections in both skills, paste fallback, no-writes rule | R1.2, R1.3, R1.5, R2, R3.2, R4, R7.1 | 1, command rename | Fake agent with stubbed reads ends with `jira.source` and keyed tasks; live check with Claude Code and the Atlassian MCP (plan from a story with 3 children, edit one, Re-read changes only that task); no tools → paste and no `jira` |
| 3 | `j-read-page`: hint, header link, key badges, Re-read button | R1.1, R4.1, R5 | 1 | Hint on key or browse link; keys link at 420 px; Re-read adds one inbox comment with target `jira` |
| 4 | `j-epic-import`: Jira epics start Specter epics | R3.1, R5.2 for slices | 2, epic planning | An epic with 3 children gives 3 slice outlines with keys |
| 5 | `j-export-core`: `src/store/jira.ts`, `specter jira` commands, endpoints, SSE, panel | R6.1, R6.2, R6.3, R6.6 | 1, epic planning | Send to Jira only on approved epics; `preview` returns within 1 s of Approve or Cancel, exits 3 on timeout, re-attaches; `record` keeps the rest of `plan.json` byte for byte |
| 6 | `j-export-skill`: the agent writes the epic to Jira | R6.4, R6.5, R6.7, R7.3 | 4, 5 | Live check on a test project: send a 3-slice epic, resend with no duplicates, retry one forced failure; an imported epic updates and creates none; a test asserts ACP sessions start with no MCP servers |

Tasks 1 to 3 deliver reading for plain plans; 4 to 6 need epic planning.

### Open questions

- Slices go as Stories under the Jira epic and tasks stay in Specter. Should tasks also go as sub-tasks?
- Read more than summary, description and children (comments, acceptance-criteria fields, linked Confluence pages)?
- Should Re-read ask before changing requirements edited by hand?
- Plans with `jira` fields fail in older builds. Fine if everyone runs `specter update`?

---

## 6. Agent and model picker and auto start

**State:** planned, build on go.

One shared agent and model picker next to Start Plan, the Run button and each Review action. Start Plan launches the chosen agent itself instead of waiting for someone to type `/make-plan`. Every picker starts on the configured default agent (`defaultAgent`, else the first configured) and that agent's default model; Specter does not try to detect which agent opened it. Reuses `RunControls.svelte`'s existing picker and `runAgentTask`.

### Requirements

- **R1 One picker everywhere.** List every configured agent, built-ins first (R1.1); select the default on load (R1.2); "No agents configured" disables the button (R1.3); a pick applies to that action only, never the configured default (R1.4).
- **R2 Start Plan launches the agent.** A dropdown next to Start Plan with a last option "Don't launch (I'll run /make-plan)" (R2.1). Start Plan with an agent and no listener saves the answers and starts that agent over ACP with the make-plan instructions (R2.2). If an agent is listening on the draft, hand it over and launch nothing, showing "An agent is waiting for this plan" (R2.3). "Don't launch" keeps today's flow (R2.4). Show status (starting, writing the draft, waiting for your answer, finished, failed) and Stop; questions use the existing card (R2.5). On failure show the error and last output lines, keep the answers, allow retry with any agent (R2.6). At most one launch per draft (R2.7).
- **R3 A dropdown per Review action**, each starting on the default, independent of the others (R3.1–R3.3).
- **R4 Claude Code built in**, through its ACP adapter (R4.1). A missing built-in command says which command and links the setup notes, not a raw spawn error (R4.2).
- **R5 Pick the model everywhere.** A model dropdown next to every agent dropdown (R5.1), filled from what the agent reports over ACP, else from config (R5.2), starting on `defaultModel`, else the agent's current model, labelled "(default)" (R5.3). With no models, one disabled "Agent's default model" entry with a config hint (R5.4). "Loading models…" while loading, and Start still works (R5.5). The pick applies to that session only (R5.6). A rejected model fails the run before the prompt, with no silent fallback (R5.7). Agent and model are recorded on each task run, launch and review (R5.8).

### Design

- **Start Plan flow.** The page loads `GET /api/agents` once. Submit sends `POST /api/drafts/:id/submit` with `{ answers, launch: { agent, model? } }`. If an agent is listening, stop there. Otherwise `launcher.start(draftId, agent, model)` writes a launch record and runs `runAgentTask` in the repo root with `buildPlanPrompt(draftId)`. The agent runs `specter wait <draftId>` (returns at once), writes the plan with `draftId`, then asks with `specter ask`; the start page already finds the plan by `draftId`. When the session ends the record is done (a plan exists) or failed.
- **Components.** `web/src/components/AgentPicker.svelte` (the select from `RunControls.svelte`, props `agents`, bindable `agent` and `model`, optional `noneLabel`); `web/src/lib/agents.svelte.ts` (one fetch per page); `src/runner/launch.ts` `DraftLauncher` (one launch per draft, `AbortController` for Stop, SSE like `Runner`, records left running at start become failed with "Specter restarted"); `buildPlanPrompt(draftId)` in `src/acp/prompt.ts` (the installed make-plan skill body behind a short preface: draft ID, skip the start-page steps, ask only with `specter ask`, run `specter inbox --all` before each question; names the exact command if `specter` isn't on PATH); `claude: { label: 'Claude Code', command: <adapter binary> }` in `src/acp/config.ts`; `/api/agents` adds `installed`.
- **Model choice.** Model IDs are each agent's own and never mapped across agents.
  1. ACP config options (preferred): the `session/new` response's `configOptions` select with `category: "model"` gives `options` and `currentValue`; switch with `session/set_config_option`. Both are in the stable schema of `@agentclientprotocol/sdk` 2.12.1.
  2. Older `models: { availableModels, currentModelId }` with `session/set_model`, only when 1 finds nothing.
  3. Config fallback: `models: [{ id, label }]` plus `modelArgs: ["--model", "{model}"]` or `modelEnv: "NAME"`.
  4. Nothing: the disabled "Agent's default model" entry.

  A probe runs `initialize` and `session/new`, reads the list, stops without a prompt, and caches in memory and `stateDir(root)/agents/<name>.models.json` with the agent's name and version; it refreshes in the background after a day and on "Refresh models". Default: `defaultModel` (repo config beats user config), else the agent's current. `runAgentTask` takes `model?` and sets it right after `session/new`.
- **Data.** `stateDir(root)/drafts/<draftId>.launch.json` (`{ draftId, agent, model?, status, startedAt, endedAt?, error?, slug? }`) and `<draftId>.transcript.jsonl`.
- **API.** `GET /api/agents` adds `installed`; new `GET /api/agents/:name/models` (`{ models, current, default, source }`, `?refresh=1`); `POST /api/drafts/:id/submit` takes `launch`; new `GET /api/drafts/:id/launch`, `POST /api/drafts/:id/launch` (retry, reopens a consumed draft with no plan), `POST /api/drafts/:id/launch/cancel`; SSE adds `launch` and `launch-transcript`. All routes keep the per-server token check.
- **Limits.** Launches use a new `planTimeoutSeconds` (default 0, off) and rely on Stop; task runs keep `timeoutSeconds`. Permissions follow the agent's policy, as for task runs.

### Tasks

| ID | Task | Covers | Depends on |
|---|---|---|---|
| `t-agent-picker` | Shared picker component and agents store; `RunControls` uses it | R1, R5.1, R5.4, R5.5 | none |
| `t-claude-builtin` | Claude Code built-in, `installed`, "not installed" handling, docs | R4 | none |
| `t-model-backend` | Model probe and cache, config fallback, set model on session, record model | R5.2, R5.3, R5.6–R5.8 | none |
| `t-launch-backend` | Draft launcher, plan prompt, routes and events | R2.2, R2.3, R2.6, R2.7 | none |
| `t-run-controls-model` | Model dropdown on the plan page's Run controls | R5.1 | `t-agent-picker`, `t-model-backend` |
| `t-start-page-launch` | Picker, status, Stop and Retry on the start page; Playwright e2e | R2.1, R2.4, R2.5 | `t-agent-picker`, `t-model-backend`, `t-launch-backend` |
| `t-review-pickers` | One picker per Review action | R3 | `t-agent-picker`, `t-model-backend`, Review tab |

Key acceptance checks: pickers start on `defaultAgent`, fall back to the first agent, and change independently; an empty PATH gives `installed: false` and a clear missing-command error; with the fake ACP agent, `configOptions`, the older `models` field and config `models` are each read in turn; the second models call within a day reads the cache; a refused model fails the run with no prompt sent; submit while a listener is registered starts nothing; a second launch for one draft gets 409; a crash sets failed with stderr lines; a record left running at start becomes failed; e2e submits with the fake agent and a picked model, answers one question, and reaches ready-for-review.

### Open questions

- Confirm the Claude Code ACP adapter's current npm package and binary before `t-claude-builtin`.
- Which built-ins report models today (Codex, Cursor's `agent acp`, the Claude Code adapter); any that don't get a ready-made config fallback.
- Probe cost: once a day per agent, or only when the dropdown opens.
- Remember the last pick per action in the browser?
- After the interview the launched session ends, so later page comments still need someone to run the open skill. A "Revise with agent" button would close that gap.
- Out of scope: other ACP session options (thinking level, speed), mapping one model name across agents, detecting which agent opened Specter.

---

## 7. Follow the repo's agent rules

**State:** open in PR #9 (branch `claude/repo-rules`). Independent of the folder move and the rename.

Specter finds the agent rule files already in the repo (AGENTS.md, CLAUDE.md, Cursor rules, Kiro steering) and tells every task run and plan draft to read and follow them. It lists the files and when each applies; it never copies their text. No separate Specter rules file: a product rule in `AGENTS.md` does that job.

### Requirements

- **R1 Find the rule files.** At the root: `AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md`, `.claude/CLAUDE.md`, `.cursorrules`, `.cursor/rules/*.md(c)`, `.kiro/steering/*.md` (R1.1). Nested `AGENTS.md` and `CLAUDE.md` apply to their folder (R1.2). Skip gitignored files and `node_modules`, `.git`, `dist`, `.plans/.specter`, `.specter`, except a root `CLAUDE.local.md` (R1.3). Front matter gives when a file applies: always, for matching globs, or on request with its one-line description (R1.4). No or bad front matter means always, never a failure (R1.5). Stable order: root files in R1.1 order, then folder files by path (R1.6).
- **R2 Every task run follows them.** A Repo rules section lists each path and when it applies and tells the agent to read and follow the ones that apply (R2.1), never copying text (R2.2). It says the plan decides what to build and the rules decide how; on conflict follow the plan and name it in the summary; don't stop to ask even if a rule says to; `SPECTER_RESULT` stays last (R2.3). No files, no section (R2.4). Past 25 files, list 25 and say how many more and that `specter rules` lists them all (R2.5). A discovery failure runs the task without the section and logs the error to the transcript (R2.6).
- **R3 Plans fit them.** The plan skill runs `specter rules` before reading code and reads the files that apply (R3.1), writes design, tasks and acceptance criteria that use the repo's own test, lint and build commands (R3.2), and asks about a conflict in the interview, or at `delegate` decides and records it in `design.md` (R3.3).
- **R4 See and switch off.** `specter rules [--json]` prints each file and when it applies (R4.1). `"repoRules": false` in config leaves the section out, and `specter rules` says rules are off (R4.2).

### Design

- One discovery function feeds both the task prompt and `specter rules`; the skill calls the command, so plan drafts and runs see the same list. Listing instead of copying closes the gap where each agent loads only its own file, keeps prompts small and never goes stale. An on-request rule's description is kept, capped at 120 characters.
- `src/rules/index.ts` (new): `RuleFile { path, source: agents | claude | cursor | kiro, applies: always | folder | globs | on-request, folder?, globs?, description? }`. `findRepoRules(root)` uses `git ls-files --cached --others --exclude-standard -z`; outside git it walks to depth 6. A small front matter reader for `alwaysApply`, `globs`, `description`, `inclusion`, `fileMatchPattern` (no YAML dependency). Cursor `alwaysApply: true` → always, `globs` → globs, description only → on request; Kiro `inclusion: always` (default) → always, `fileMatch` → globs, `manual` → on request.
- `src/acp/prompt.ts`: `buildTaskPrompt(plan, taskId, { rules })` adds `rulesSection(rules)` after Design. Exported so the Review tab and start-page launch can reuse it. Example:

  ```markdown
  ## Repo rules

  This repository has agent rules. Read the ones that apply to this task and follow them. You may have loaded some already.

  - AGENTS.md (always)
  - packages/web/AGENTS.md (files under packages/web/)
  - .cursor/rules/testing.mdc (files matching **/*.test.ts)
  - .kiro/steering/api.md (when relevant: REST API conventions)

  The plan says what to build; these rules say how (style, tests, commands, commits). If a rule conflicts with the plan, follow the plan and name the conflict in your summary. Nobody is watching this run, so don't stop to ask even if a rule says to. The SPECTER_RESULT line still goes last.
  ```

- `src/acp/run.ts`: `runPlanTask` loads config, then `findRepoRules` unless `repoRules` is false, catching errors. `SpecterConfig` gains `repoRules?: boolean`, and `mergeConfigs` must copy it. The transcript's start entry already holds the prompt.
- `src/cli/commands.ts`: `specter rules [--json]`, one line per file; with none, "No agent rule files found in <root>." and exit 0.
- Skill: a new first step in make-plan's "2. First draft", and a spec-writing line that acceptance uses the repo's commands (lands on `make-plan` or `specter-plan`, whichever exists).

### Tasks

1. **`t-rules-discover`**: `src/rules/index.ts`, `repoRules` in config and `mergeConfigs`; `test/rules.test.ts` with temp repos, with and without git. Covers R1, R4.2 (config). Done when each source is found and nested files report their folder; ignored files and `node_modules` are skipped while a root `CLAUDE.local.md` is kept; bad front matter gives always; order is stable; tests, lint and typecheck pass.
2. **`t-rules-prompt`**: `rulesSection` and `runPlanTask` loading. Covers R2, R4.2 (prompt). Depends on 1. Done when the section lists paths only; it's absent with no files and with `repoRules: false`; past 25 it names the count; a discovery error leaves the run going; a mock-agent run's start prompt lists the repo's `AGENTS.md`.
3. **`t-rules-cli-skill`**: the `rules` command, skill steps, docs in `docs/agents.md`, `docs/cli.md`, README. Covers R3, R4.1. Depends on 1. Done when both outputs work, the empty case exits 0, and the skill runs `specter rules` before reading code.

Tasks 2 and 3 can run side by side.

### Open questions

- Also find `.github/copilot-instructions.md`, `GEMINI.md` and Windsurf rules? Each is one line in the source list.
- Rules kept elsewhere (for example `docs/CONVENTIONS.md`) are left to a pointer line in `AGENTS.md`. Is that enough?

---

## 8. Review card after each task run

**State:** being built on its own branch. Shares `src/review/diff.ts`, `src/review/risk.ts`, `reviewRisk` and the `humanReview` shape with the Review tab.

After every task attempt the plan page shows a small card on that task: what changed, which files deserve a human look and why, the agent's notes for the reviewer, and an **Undo** that puts back only what that attempt changed. Specter saves a git snapshot of the working tree before and after each attempt without touching the branch, the index or any file, whether or not the agent commits. Risk flags come from Specter's rules, not the agent.

### Requirements

- **R1 Checkpoint every attempt.** Snapshot the working tree (tracked files and untracked ones git doesn't ignore) when an attempt starts, without changing branch, index or files (R1.1); snapshot again when it ends, whatever the outcome, and record HEAD at both points (R1.2). Keep snapshots under `refs/specter/` so git doesn't collect them, and leave Specter's state folder out (R1.3). Not a git repo or a git failure: run the task as today and show no review with the reason (R1.4). Keep the three newest attempts per task (R1.5).
- **R2 What changed and what is risky.** List changed files with lines added and removed (R2.1). Flag by path and by lines, with the Review tab's rules and categories (R2.2). Flag deleted test files, newly skipped tests, and test files that lost more assertion lines than they gained (R2.3). Apply `reviewRisk` config (R2.4). No changes → "No files changed" (R2.5).
- **R3 The agent's notes.** The task prompt asks for `reviewFocus` (up to three places with file, optional line, why), `deviations` (where it departed from `design.md`) and `testsAdded` on the `SPECTER_RESULT` line (R3.1). A missing or malformed field is ignored and the outcome judged from `status` alone (R3.2). `testsAdded` with no test file changed is flagged as a mismatch (R3.3).
- **R4 The card.** Files changed, lines, a risk label, flagged files with category and reason, and the agent's focus, deviations and tests (R4.1). **Needs a look** when anything is flagged, tests look weaker, a mismatch is flagged or the agent listed deviations; **Low risk** otherwise; never approved (R4.2). Opening a file shows its diff for that attempt (R4.3). Live updates without reload (R4.4). Shows the newest attempt and names its number when there were several (R4.5). Usable at 420 px; long lines scroll inside the diff box (R4.6).
- **R5 Undo one task.** After confirm, restore every file that attempt changed to its before snapshot, delete files it added, and leave everything else alone (R5.1). If any of those files changed since the attempt ended, undo nothing and list them (R5.2). Disabled while a run of the plan is running (R5.3). First save an undo snapshot so the undo can be reversed, then set the task to pending, mark the card Undone, and set a done plan back to in progress (R5.4). If the attempt made commits, say so before confirm, leave them in place and restore files as uncommitted changes (R5.5). Never switch branches, rewrite history or change the index (R5.6).

### Design

- **Hook point.** The runner's `loop` in `src/runner/index.ts` calls `execute`, then writes the outcome. A snapshot goes before `execute`, another after, then a review record built from the two. There is no git code in `src/` today, so `src/git` is new. A git failure only means no card.
- **Modules.** `src/git/index.ts` (git via `execFile` with a timeout: `isRepo`, `snapshot`, `head`, `diff`, `numstat`, `restore`, `deleteRefs`); `src/review/diff.ts` (`parseUnifiedDiff` → `FileChange[]`, shared with the Review tab); `src/review/risk.ts` (`flagRisk(changes, rules)`); `src/acp/result.ts` (`ReportedResult` gains optional `reviewFocus`, `deviations`, `testsAdded`); `src/acp/prompt.ts` (asks for the fields with one example line); `src/runner/review.ts` (`buildTaskReview`); `Runner.undo(slug, taskId, attempt)`; `planState.taskReview(root, slug, taskId, attempt)` → `task-reviews/<taskId>/<attempt>.json` next to transcripts; `web/src/plan/ReviewCard.svelte` rendered by `TaskList.svelte`.
- **Snapshots without touching the repo.** (1) Copy the real index (`git rev-parse --git-path index`) to a temp file in the state folder so git reuses its stat cache. (2) With `GIT_INDEX_FILE` set to it, `git add -A -- . ':(exclude)<state folder>'` (tracked plus untracked, respecting `.gitignore`). (3) `git write-tree`, then `git commit-tree <tree> -p HEAD -m "specter <slug> <task> attempt <n> before"` with `GIT_AUTHOR_*` and `GIT_COMMITTER_*` set to Specter, so repos with no identity work. (4) `git update-ref refs/specter/<slug>/<taskId>/<attempt>/before <commit>` and delete the temp index. The after snapshot is the same with `after`. Files already dirty before the attempt only count if it changed them further. Hand edits made while a task runs show up in its card; the card's help text says so.
- **Result line.** Old lines keep working; the new fields are optional and parsed leniently (a wrong-typed field is dropped, never the whole line; `reviewFocus` keeps three entries; strings are cut at 300 characters):

  ```
  SPECTER_RESULT {"status":"success","summary":"Added the theme toggle","reviewFocus":[{"file":"src/theme.ts","line":42,"why":"new fallback when storage is blocked"}],"deviations":["Kept the setting in localStorage, not the server, as the API has no user settings yet"],"testsAdded":["test/theme.test.ts"]}
  ```

- **Record.** `{ taskId, attempt, runId, agent, outcome, createdAt, git: { before, after, headBefore, headAfter, commits } | { unavailable: "<reason>" }, files: [{ path, oldPath?, status, added, removed, binary? }], totals, humanReview: { level, flags, weakenedTests, focus, deviations, testsAdded, mismatch? }, undo?: { at, snapshot, restored } }`. Counts only; diffs are computed from the refs on demand. `RunTask` gains a short `review` summary so the existing `run` SSE event updates the card.
- **Undo.** Refuse with 409 if a run is running or the snapshots were pruned. For each changed file compare disk (`git hash-object`) with the after snapshot (`git rev-parse <after>:<path>`); any difference stops the undo and returns the list. Save an `undo` snapshot ref. Restore with `git restore --source=<before> --worktree -- <paths>` (leaves the index; git 2.23+, older git writes `git show <before>:<path>`); delete added files; a rename is a delete plus a restore. Then set progress to pending, a done plan to in progress, write `undo` and send the run event. Commits stay; the confirm dialog says so and names dependent tasks that ran after.
- **Endpoints.** `GET /api/plans/:slug/tasks/:taskId/reviews/:attempt`; `GET …/diff?file=<path>` (capped at 200 KB; the path must be in the record); `POST …/undo` (updated record, or 409 with the changed files).
- **UI.** A collapsed line under each task's actions: label (Needs a look in the warning colour, Low risk muted), files and +/− lines, flag count. Expanded: flags, weakened tests, the agent's focus, deviations and tests (marked as the agent's words), the full file list with diffs in a scrolling box, and Undo with a confirm step. Failed attempts get a card too, with Undo beside Retry. A non-git repo shows one muted line.

### Tasks

1. **`t-risk-rules`**: `src/review/diff.ts`, `src/review/risk.ts`, test file detection, weakened-test checks, `reviewRisk` in `SpecterConfig`. Covers R2.2–R2.4. Depends on nothing (fills only what the Review tab's `r-core` left out if that came first). Done when the migration, `package.json` and `.skip` fixture is flagged in all three; a test losing three `expect(` and gaining one is weaker; `reviewRisk` can turn money off and add a path rule; new, deleted, renamed and binary files parse.
2. **`t-checkpoints`**: `src/git/index.ts`, snapshots around `execute`, refs on `RunTask`, pruning to three; the mock ACP agent writes files from a `MOCK_ACP_WRITE` JSON map; a `tempGitRepo()` helper. Covers R1. Depends on nothing. Done when branch, index and status are unchanged apart from the agent's files; an untracked file is in the after snapshot and an ignored file and the state folder are not; a file dirty before and untouched doesn't show; a non-git folder runs as today with review unavailable; a fourth attempt deletes the first attempt's refs.
3. **`t-review-record`**: result fields and prompt, `src/runner/review.ts`, `planState.taskReview`, the `RunTask` summary, the two GET endpoints. Covers R2.1, R2.5, R3, R4.2. Depends on 1 and 2. Done when an old-style result line still succeeds; a malformed `reviewFocus` is dropped; `testsAdded` with no test change flags a mismatch; a deviation alone gives Needs a look; the diff endpoint 404s for a path not in the record.
4. **`t-undo`**: `restore`, `Runner.undo`, the POST endpoint. Covers R5.1, R5.2, R5.4–R5.6, server side of R5.3. Depends on 3. Done when undoing task A keeps task B's other changes; task B editing one of A's files gives 409 and no change; added files go, deleted files return, HEAD and index are unchanged; an agent commit stays and its files return as uncommitted changes; undo during a run gives 409.
5. **`t-review-card-ui`**: `ReviewCard.svelte`, API helpers in `web/src/lib/runApi.ts`, label and summary logic in `web/src/lib/runs.ts`. Covers R4, R5.3. Depends on 4. Done when helpers are unit tested in `test/run-ui.test.ts`; the card updates live; Undo is disabled during a run and the confirm names dependents and commits; no horizontal scroll at 420 px.
6. **`t-e2e-docs`**: Playwright against the mock agent, `docs/agents.md` result-line section, `docs/review-card.md`, README line. Depends on 5. Done when the mock agent writes a migration, the card reads Needs a look with a schema flag, the diff opens, and Undo removes the file and sets the task pending; e2e passes on all three OSes; one real run with Claude Code or Cursor shows whether the agent fills the new fields.

Tasks 1 and 2 can run in either order.

### Open questions

- Three attempts per task is a guess; snapshots of big untracked files add up in `.git`.
- Pause a run after a card reads Needs a look (with item 9's pause)? Off by default seems right.
- Warn about hand edits made mid-run (would need the watcher)?
- A forced "undo anyway" that overwrites later changes is left out.

---

## 9. Optional tasks and pause points

**State:** planned, build on go; branch from current `main`.

Plans get two task flags. `optional` lets a task fail without stopping the run or the plan. `humanReview` makes the run wait after that task until someone clicks **Approve** on the plan page.

### Requirements

- **R1 Flags in the plan format.** Two optional booleans on each task, `optional` and `humanReview`, false when missing (R1.1); a non-boolean is a validation error naming task and field (R1.2); a required task depending on an optional one is a warning (R1.3); the plan skill says when to set each, and never to mark a bug plan's failing test or regression check optional (R1.4).
- **R2 Optional tasks don't block.** An optional task that fails, crashes or reports no result is marked Skipped with its error kept, and the run goes on (R2.1). Cancel still fails it (R2.2); a restart while it ran still reports it failed and pauses the run (R2.3). A task whose optional dependency was skipped lists it in the prompt as skipped, not done (R2.4). The plan is Done when every non-optional task has succeeded or been skipped (R2.5). The page shows "Skipped (failed)" with the error and a Retry that starts a new run of it (R2.6).
- **R3 Pause for review.** A `humanReview` task that succeeds sets the run to Waiting, records the task, and starts nothing more (R3.1). The plan page shows the task with Approve and Cancel (R3.2). Approve records the time and continues, ending Done if nothing remains (R3.3). A `humanReview` task that fails, or is optional and skipped, doesn't wait (R3.4). A restart keeps the run waiting (R3.5). Retry or Resume on a waiting run is refused with a message to approve or cancel first (R3.6). A new run cancels a waiting one with "replaced by a new run" (R3.7).
- **R4 Flags on the page.** "Optional" and "Review" tags in the task list and flowchart (R4.1); "Approved" and the time on approved tasks (R4.2).

### Design

- **Format.** `schema/plan.v1.schema.json` gains both booleans (the schema has `additionalProperties: false`, so older local builds reject them; nothing is released yet). `PlanTask` gains `optional?` and `humanReview?`. `src/plan/validate.ts` adds the R1.3 warning naming both task IDs.
- **Runner (`src/runner/index.ts`).** `RunStatus` gains `waiting`; `RunRecord` gains `waitingOn?`; `RunTask` gains `approvedAt?` and `skippedAfterFailure?`. In `loop`, after `execute`, read the task's flags: a failed optional task with the run still running becomes `skipped` with its error; a succeeded `humanReview` task sets the run to `waiting` and ends the loop like a pause does. New `approve(slug, runId)`: refuses unless waiting, sets `approvedAt`, clears `waitingOn`, calls `continueRun`. `stoppedRun` refuses retry and resume on a waiting run; `startRun` cancels a waiting run like a paused one; `cancel` clears `waitingOn`. `start()` only touches runs left `running`, so waiting survives a restart. `markPlanDoneIfComplete` ignores optional tasks.
- **Progress (`src/store/progress.ts`).** `TaskProgress` gains `approvedAt?` and `skippedAfterFailure?`. The flag is needed because a manual Skip keeps the old error today (`setTaskProgress` merges), so an error alone can't tell the two apart. Manual Skip clears it.
- **Prompt.** `buildTaskPrompt` gains a set of skipped task IDs, which `runPlanTask` passes; they go under "Skipped (optional, not done)" instead of "Already done".
- **Server.** `POST /api/plans/:slug/runs/:runId/approve`, one more case in the existing action route. The `run` SSE event already carries the whole record.
- **Plan page.** `RunAction` gains `approve` (`web/src/lib/runApi.ts`); `QueueBar.svelte` shows "Waiting for your review" with the task title, Approve as primary next to Cancel, no Resume; `PlanPage.svelte` `showQueue` includes `waiting`; `TaskList.svelte` and `graph/TaskNode.svelte` show the tags, "Skipped (failed)" and "Approved"; `taskControls` in `web/src/lib/runs.ts` gives a Retry that starts a new run (`retry: 'new'`).
- **Skill and docs.** `optional` for nice-to-haves the plan is complete without (extra docs, polish, a second example); `humanReview` on risky tasks later tasks build on (schema or migration, auth or permissions, public API). Two rows in `docs/plan-format.md`; run queue paragraph and endpoint table in `docs/agents.md`.

### Tasks

| Task | Covers | Depends on | Done when |
|---|---|---|---|
| `t-task-flags`: schema, types, R1.3 warning, plan-format doc, skill guidance | R1 | none | `test/plan/validate.test.ts` covers both flags, a non-boolean flag (error) and a required task on an optional one (warning); lint and typecheck pass |
| `t-runner-optional`: skip on failure, `skippedAfterFailure`, plan Done without optional tasks, skipped deps in the prompt | R2.1–R2.5 | `t-task-flags` | `test/runner.test.ts` with the mock agent's failure scenario shows the run going past an optional task and cancel still failing it; `test/acp/units.test.ts` checks the skipped list |
| `t-runner-review-pause`: Waiting, `approve` and its endpoint, refusals, replacement, restart | R3.1, R3.3–R3.7 | `t-runner-optional` | Tests cover wait, approve, approve on the last task, retry refused, a new run replacing a waiting one, a restart keeping it waiting |
| `t-plan-page-flags`: tags, Waiting with Approve, Skipped (failed) with Retry, Approved time | R2.6, R3.2, R4 | `t-runner-review-pause` | `test/run-ui.test.ts` covers `taskControls`; `test/e2e/runs.spec.ts` covers an optional failure the run gets past and a review pause approved from the page |

The two runner tasks both change `loop`, so they run in order. Fits with: item 8 (the queue bar shows the waiting task's card above Approve once both land); item 6 (both change `PlanPage.svelte` and the run controls; whichever lands second rebases); item 4 (also edits the schema); item 3 (`docs/agents.md` names `.plans/`).

### Open questions

1. Should a task that depends on a failed optional task still run? This plan says yes, with the R1.3 warning. The alternative is to skip it too.
2. Should optional tasks be ticked by default when picking tasks to run? This plan keeps them ticked.
3. Name: `humanReview` or `pauseAfter`?
4. How to tell someone a run is waiting when the plan page isn't open is left for later.

---

## 10. Correctness properties

**State:** planned, build on go. The skill task waits for the command rename.

A plan's `design.md` can carry an optional **Correctness properties** section. Each property is a "for any input" rule that names the EARS criteria it proves, and a property test task checks it on generated inputs. The validator warns when a property names no criteria, so every property traces back to a requirement and forward to a task. Mostly skill and docs text, plus a small parser, three warnings and one prompt paragraph.

### Requirements

- **R1 Write properties in the design.** In a `## Correctness properties` section, each list item starting with a bold `P<n>` is a property (R1.1); `Validates:` followed by IDs records what it proves (R1.2); no section means validation exactly as today (R1.3); IDs in fenced code are ignored (R1.4); bug plans may validate `E` and `U` items (R1.5).
- **R2 Check them.** Warn when a property names no criteria, with the fix (R2.1); when it names an undefined ID (R2.2); when two share an ID, with both lines (R2.3). A task may list a property ID in `requirements` (R2.4). Warn when no task tests a property (R2.5). Every property problem is a warning, never an error (R2.6).
- **R3 The skill writes them.** Write the section for changes that transform, parse, store or compute data or enforce business rules (R3.1); leave it out for UI layout, config, docs or glue (R3.2); each property is a "For any …" statement ending in `Validates:` (R3.3); add a property test task that lists the IDs, depends on the tasks that build the code, and checks each property on at least 100 generated inputs (R3.4); with no property testing library in the repo, name the usual one and treat adding it as an interview question at `all` and `key` involvement (R3.5); bug plans prefer properties for `E` items (the fix holds) and `U` items (nothing else changed) (R3.6).
- **R4 Runs report honestly.** A task that lists property IDs gets a "Properties this task tests" prompt section with each property's text and criteria (R4.1), and is told not to weaken a property to make it pass and to put the smallest failing input in the summary (R4.2).
- **R5 Docs and example.** Document the section, IDs, `Validates:` and the warnings in `docs/plan-format.md` (R5.1); add a property and its test task to the dark-mode example, which validates with no property warnings (R5.2).

### Design

```markdown
## Correctness properties

- **P1** Theme resolution: For any saved choice and any OS theme, the effective theme is the saved choice, or the OS theme when the choice is System. Validates: R1.1, R2.2
- **P2** Round trip: For any choice, saving it and reading it back gives the same choice. Validates: R2.1
```

- The heading match ignores case; the section ends at the next `#` or `##`. A property is one list item; indented lines belong to it. Text before the first colon is an optional short name. `Validates:` may be bold and a following word `Requirements` is skipped, so Kiro-style lines parse; IDs must be Specter's (`R1.2`, `E1`, `U2`), and a bare `1.2` counts as unknown. Stories (`R1`) are accepted, but the skill asks for criteria.
- **Code.** `src/plan/types.ts` (`CorrectnessProperty { id, name?, text, validates, line }`; `PlanModel.properties`, `propertyIds`); `src/plan/markdown.ts` (`parseProperties(designMd)` on the existing `proseLines`, so fenced code is skipped); `src/plan/load.ts` (call it when `design.md` exists); `src/plan/validate.ts` (task references accept `requirementIds` or `propertyIds`; an unknown `P` ID's error points at `design.md`; the three warnings; `ok` unchanged); `src/acp/prompt.ts` (the R4 section); `web/src/plan/TaskList.svelte` (a `P1` chip links to Design); the plan skill; `docs/plan-format.md`; `examples/feature-dark-mode`.
- **Warning text.**
  - `warning: design.md › P2: names no criteria. End it with "Validates: R1.2" (the IDs it proves).`
  - `warning: design.md › P3: "R9.1" is not defined in requirements.md. Use an existing ID.`
  - `warning: plan.json › tasks: no task tests property P1. Add "P1" to a task's requirements.`
- **Skill guidance.** When: parsing and formatting, data transforms, storage and sync, calculations, state machines, permissions and validation rules; skip for layout, copy, config and glue. Kinds: round trip, invariants, idempotence, agreement with a simple model, error cases. Test task: one per group of related properties, ID like `t-prop-theme`, after the tasks that build the code, acceptance "each listed property passes on at least 100 generated inputs". Library: use the repo's; otherwise fast-check (TypeScript and JavaScript), Hypothesis (Python), proptest (Rust), jqwik (Java), gopter or `testing/quick` (Go); at `delegate` the agent decides and records it in `design.md`.

### Tasks

1. **`t-property-format`**: type, parser, loading, `P` references, the three warnings, tests in `test/plan/validate.test.ts`, docs, and P1, P2 and `t-prop-theme` in the dark-mode example. Covers R1, R2, R5. Depends on nothing. Done when a plan with no section gives the same issues as today; each warning appears once on a fixture that breaks it; the example validates with no property warnings; tests, lint and typecheck pass.
2. **`t-property-prompt`**: the prompt section and failure rule; `P` chips open Design. Covers R4 and the chip part of R2.4. Depends on 1. Done when a prompt test shows the section only for a task that lists P1, and the chip opens Design.
3. **`t-property-skill`**: the rule in the plan skill, one line in the open skill, a README sentence. Covers R3. Depends on 1 and the command rename. Done when the skill covers when, how, the test task, libraries and bug plans; install tests pass; a dry run on a small parsing feature gives a plan with no property warnings.

Tasks 2 and 3 can run side by side. Fits with: item 2 (skill text lands in whichever folder exists); item 3 (docs say "the plans folder"); item 9 (property test tasks could be marked optional); item 4 (properties stay per plan, so slices carry their own).

### Open questions

- Optional by default? Kiro marks property tests optional so core work comes first. Suggested: the same once item 9 ships, with bug plans keeping them required.
- Warning or error for an unknown ID? Warnings keep a typo from breaking the page; an error would match how task references behave today.
- A properties panel on the plan page (Kiro shows each property's requirement and task on hover) could be a later item.
- Kiro's public pages show no `design.md` template, so the `Validates:` syntax is Specter's own, tolerant of the likely Kiro form.

Sources: Kiro docs, [Correctness](https://kiro.dev/docs/specs/correctness/) and [Specs](https://kiro.dev/docs/specs/); Kiro blog, [Does your code match your spec?](https://kiro.dev/blog/property-based-testing/) (2025-11-17).

---

## Background research: what needs human review

Gathered 2026-12-21 for items 1 and 8. Figures are claims from the named sources, not checked by us.

**Core finding.** People can't read everything agents write. Teams route human attention by risk and review the smallest artifact that carries intent (plan, schema, tests) rather than every line.

**Review closely:** the plan before code, above all data model and schema choices (Specter's interview and Approve already cover this); tests (do they test the criteria, did any get weaker, skipped or deleted); high-risk diffs (auth and permissions, money, data deletion, schema and migrations, public APIs, new or upgraded dependencies, CI config, secrets); moderate drift between the diff and the stated intent; design judgments; the final merge of the exact commit that was checked; and understanding (a short walkthrough per finished plan spreads knowledge).

**Let automation carry:** style, formatting, naming and boilerplate (lint, types, formatter); low-risk changes in well-tested areas once tests and an AI review pass.

**AI reviewers.** The best on GitHub's ReviewBench finds about 26% of answer-key issues: a first filter, never an approver. They under-index on security and correctness and over-index on best practice and design compared with human reviewers (ARCTIC paper). Noise is the top complaint. So: prompt for correctness, security and performance only, with file and line, capped count, no style.

**Useful signals (ARCTIC: intent, drift, spotlight).** Intent: why the change was made; for Specter it comes free from the plan. Drift: compare a diff summary to the intent on five steps. Spotlight: rank the few regions most worth a human look.

**Other checks that don't trust the agent:** the harness runs the tests itself (a verify command); mutation testing; property tests and other independent oracles (item 10); cross-model review; provenance (who approved which commit).

**Where results could land on GitHub later:** a commit status (works with a normal `gh` login, tied to one commit, can be a required check); check runs with a full report (need a GitHub App, or a GitHub Actions job); Claude Code Action or Codex Action in CI.

**Rules other reviewers already read:** Cursor Bugbot (`.cursor/BUGBOT.md`), Claude Code Review (`REVIEW.md`, `CLAUDE.md`), Codex review (`## Code Review Rules` in `AGENTS.md`), Copilot review (`.github/copilot-instructions.md`, `.github/instructions/*.instructions.md`, `AGENTS.md`). Parked idea: Specter keeps one rule set and syncs it into whichever of these the repo uses, editing only its own marked block.

**Decision for the Review tab's first version:** list the repo's open PRs, send a standalone review prompt for the chosen one, keep results in Specter with page comments like plans, command `/specter-review`. Bugbot sync, an Actions check and shared rule files are later options.

**Sources read:** Pragmatic Engineer, "What is happening with code reviews?"; arXiv 2607.29516, "From Code Review to Code Critique: Intent, Drift, and Spotlight for AI-Generated Diffs at Scale"; "six verification layers for agent-written pull requests"; "A Survey of Development Workflows in the Coding Agent Era"; Kiro docs; Claude Code, Codex, GitHub Copilot and Cursor Bugbot docs.
