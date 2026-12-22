# Review card after each task run

When a task attempt ends, the plan page shows a small card on that task: what changed, which files deserve a human look and why, the agent's own notes for the reviewer, and an **Undo** that puts back only what that attempt changed. The card says **Needs a look** or **Low risk**; it never says approved. It sits behind the task's **Review** toggle, which opens by itself when a task finishes while the page is open; reviews that were already there when the page loaded stay closed.

## Snapshots

Before and after each attempt Specter saves a snapshot of the working tree (tracked files and untracked files git doesn't ignore). A snapshot is a commit built from a private copy of the index and kept under a ref:

```
refs/specter/<plan>/<taskId>/<attempt>/before
refs/specter/<plan>/<taskId>/<attempt>/after
refs/specter/<plan>/<taskId>/<attempt>/undo     (only after an undo)
```

Your branch, your index and your files are never touched, and it works whether or not the agent commits. Specter's own state folder (`.plans/.specter/`) is left out. Snapshots of the three newest attempts of each task are kept; older refs are deleted. To drop them all: `git for-each-ref --format='%(refname)' refs/specter/ | xargs -n1 git update-ref -d`.

Outside a git repository, or if git fails, tasks run as before and the task shows why there is no card.

The snapshots see the whole working tree, so edits you make by hand while a task runs show up on that task's card.

## What gets flagged

Flags come from Specter's own rules, matched on paths and on added or removed lines, never from what the agent says. The same rules (`src/review/risk.ts`) are meant for the Review tab.

| Category              | Paths                                                                      | Added or removed lines                                                   |
| --------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Auth and permissions  | `auth`, `session`, `permission`, `middleware` in the path                  | password, jwt, role, authorize, access/refresh token                     |
| Money                 | `billing`, `payment`, `invoice`, `checkout`                                | price, amount, currency, refund                                          |
| Data deletion         |                                                                            | `DELETE FROM`, `DROP TABLE`, `TRUNCATE`, `rm -rf`, `.delete(`, `unlink(` |
| Schema and migrations | `migrations/`, `*.sql`, `*.prisma`, `schema/`                              | `ALTER TABLE`, `CREATE TABLE`                                            |
| Public APIs           | `openapi*`, `swagger*`, `routes/`, `index.ts` exports                      | `app.get(`, `router.post(` and the like                                  |
| New dependencies      | `package.json`, lock files, `requirements*.txt`, `go.mod`, `Cargo.toml`, … |                                                                          |
| CI and secrets        | `.github/workflows/`, `.env*`, `*.pem`, `Dockerfile`                       | secret, API_KEY, private key                                             |

Line rules skip test files, whose fixtures mention passwords and prices all the time. Tests are also checked on their own: a deleted test file, a newly skipped test (`.skip`, `xit`, `it.todo`, `@pytest.mark.skip`, …) or a test file that lost more assertions than it gained is flagged as **Weaker tests**.

### Your own rules

Add `reviewRisk` to `~/.specter/config.json` or `.plans/specter.config.json`. Patterns are case-insensitive regular expressions. With both `paths` and `lines`, the line must be in a matching file.

```json
{
  "reviewRisk": {
    "off": ["money"],
    "rules": [
      {
        "category": "infra",
        "label": "Infrastructure",
        "paths": ["^terraform/"],
        "reason": "infrastructure change"
      }
    ]
  }
}
```

## The agent's notes

The task prompt asks the agent for three optional fields on its `SPECTER_RESULT` line (see [agents.md](agents.md#result-rule)): `reviewFocus`, `deviations` and `testsAdded`. They are shown on the card as the agent's own words. If the agent lists tests but no test file changed, the card flags the mismatch. Any listed deviation makes the card **Needs a look**.

## Undo

**Undo this task** writes every file the attempt changed back as it was before the attempt and deletes the files it added. Then the task is pending again, and a done plan goes back to in progress.

- If any of those files changed after the attempt (by you or a later task), nothing is undone and the card lists the files.
- Undo waits while a run of the plan is going.
- Commits the agent made stay where they are; their files come back as uncommitted changes. Undo never switches branches, rewrites history or changes the index.
- Files are written back the way `git checkout` writes them, so line endings follow your git settings (`core.autocrlf`, `.gitattributes`).
- Before it writes anything, Undo saves an `undo` snapshot, so you can reverse it: `git restore --source=refs/specter/<plan>/<taskId>/<attempt>/undo --worktree -- <files>`.

## API

| Endpoint                                                         | Does                                                      |
| ---------------------------------------------------------------- | --------------------------------------------------------- |
| `GET /api/plans/:slug/tasks/:taskId/reviews/:attempt`            | The attempt's review record                               |
| `GET /api/plans/:slug/tasks/:taskId/reviews/:attempt/diff?file=` | One file's diff (only files in the record, cut at 200 KB) |
| `POST /api/plans/:slug/tasks/:taskId/reviews/:attempt/undo`      | Undo the attempt; 409 with the files that changed since   |

Records live in `.plans/.specter/plans/<slug>/task-reviews/<taskId>/<attempt>.json`. The run record and `progress.json` carry a short summary of the latest attempt's card, so the page updates live.
