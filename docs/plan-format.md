# Plan folder format (v1)

Each plan is one folder under `.plans/`. The folder name is the plan's `id`.

```
.plans/<slug>/
  plan.json          type, title, status, interview progress, tasks
  requirements.md    feature plans only
  bugfix.md          bug plans only
  design.md          both: design (features) or fix design (bugs); written after the interview
```

Run `specter validate .plans/<slug>` to check a plan. Errors name the file, the field or heading, and the task ID. Examples: [`examples/feature-dark-mode`](../examples/feature-dark-mode) and [`examples/bug-login-crash`](../examples/bug-login-crash).

## plan.json

Schema: [`schema/plan.v1.schema.json`](../schema/plan.v1.schema.json).

| Field                    | Type                                                                       | Notes                                                                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                | `1`                                                                        | Required.                                                                                                                                                           |
| `id`                     | string                                                                     | Required. Must equal the folder name. `^[a-z0-9][a-z0-9-]*$`.                                                                                                       |
| `type`                   | `feature` \| `bugfix`                                                      | Required. Decides which markdown files are needed.                                                                                                                  |
| `title`                  | string                                                                     | Required.                                                                                                                                                           |
| `overview`               | string                                                                     | Two or three sentences that sum up the plan. It opens each task's prompt; the page shows the design's summary instead.                                              |
| `status`                 | `draft` \| `interviewing` \| `ready-for-review` \| `in-progress` \| `done` | Required. Tasks can run from `ready-for-review` on; there is no approval step. `approved`, from older plans, is still accepted and treated like `ready-for-review`. |
| `interview`              | `{ asked, total }`                                                         | Required. `total` is the question limit from the start page (0–20), an upper bound: the interview can end with `asked` below it.                                    |
| `tasks`                  | array                                                                      | Required. See below.                                                                                                                                                |
| `createdAt`, `updatedAt` | ISO 8601 string                                                            | Optional.                                                                                                                                                           |
| `draftId`                | string                                                                     | The start-page draft (`d_…`) the plan came from. The start page uses it to show the plan.                                                                           |
| `kind`, `parentId`       | —                                                                          | Reserved for projects. `kind: "project"` is rejected in v1.                                                                                                         |

Each task:

| Field                  | Notes                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `id`                   | Unique, matches `^t-[a-z0-9-]+$`, e.g. `t-add-toggle`. Keep IDs stable: run progress is keyed by task ID. |
| `title`, `description` | What to do.                                                                                               |
| `dependsOn`            | IDs of tasks that must finish first. Targets must exist; no cycles.                                       |
| `requirements`         | IDs this task covers. Must exist in `requirements.md` (`R1`, `R1.2`) or `bugfix.md` (`C1`, `E1`, `U1`).   |
| `acceptance`           | Checks that must pass for the task to count as done.                                                      |

## requirements.md (features)

One `##` heading per user story, IDs `R1`, `R2`, …; acceptance criteria are list items with bold IDs `R<n>.<m>`, written in EARS form (each must contain `SHALL`).

```markdown
# Requirements

## R1: Switch theme from Settings

**User story:** As a <role>, I want <goal>, so that <benefit>.

### Acceptance criteria

- **R1.1** WHEN <event> THE SYSTEM SHALL <response>.
- **R1.2** WHILE <state> THE SYSTEM SHALL <response>.
```

EARS patterns: `WHEN <event>`, `WHILE <state>`, `IF <unwanted condition> THEN`, `WHERE <feature is included>`, or none (ubiquitous), followed by `THE SYSTEM SHALL <response>`.

## bugfix.md (bugs)

Section headings and item templates follow Kiro's bugfix specs. Specter adds bold IDs so tasks can reference items: `C` for current, `E` for expected, `U` for unchanged.

```markdown
# Bug analysis

## Current Behavior (Defect)

- **C1** WHEN <condition> THEN the system <incorrect behavior>

## Expected Behavior (Correct)

- **E1** WHEN <condition> THEN the system SHALL <correct behavior>

## Unchanged Behavior (Regression Prevention)

- **U1** WHEN <condition> THEN the system SHALL CONTINUE TO <existing behavior>

## Reproduction

1. Steps, inputs, logs. Where it was seen (OS, browser, version, branch).
```

All four sections are required, and each behavior section needs at least one item. Bug plans start with a failing regression test task and end with a task that checks every `U` item.

## design.md

The design and the tasks are written after the interview. While `status` is `draft` or `interviewing`, `design.md` may be missing and `tasks` may be empty, and requirements with no task aren't reported. From `ready-for-review` on, a missing `design.md` is an error and uncovered requirements are warnings, as before.

Markdown, in this order:

1. A `# Design` (or `# Fix design`) title, then a **summary** of 2 to 5 sentences with no heading: what changes and how.
2. `## Risks` and `## Assumptions`, each with 1 to 3 bullets, or the line "Nothing worth noting".
3. The detail. For features: an architecture diagram, then data flow, components, interfaces and error handling. For bugs: the root cause, a diagram of the broken path, and the fix. Each `##` heading says what will be done ("Fall back to the OS theme when settings can't be read"), and each section opens with a complete sentence that explains it.

Diagrams are ` ```mermaid ` blocks. Each of these is a warning, never an error, so older plans still open: no diagram; no summary, or one outside 2 to 5 sentences; a missing `## Risks` or `## Assumptions`, one that isn't right after the summary, one with more than 3 bullets, or one with no bullets and no "Nothing worth noting".

## Notes

- IDs inside fenced code blocks are ignored.
- Warnings (missing diagram, a requirement no task covers) don't make a plan invalid.
- Runtime state (drafts, progress, transcripts) lives in `.plans/.specter/`, which is gitignored.
