# specter CLI

Every command accepts `--json` (machine-readable output) and `--root <dir>` (repo root; by default the nearest folder with `.plans` or `.git`). A `<plan>` is a slug (`dark-mode`) or a folder (`.plans/dark-mode`).

| Command                                                                     | What it does                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `specter new [--description <text>]`                                        | Create a plan draft and print the start page URL. If a draft was submitted from the page's **Make plan** button and no agent has picked it up, returns that draft instead. Starts the server if needed.                                        |
| `specter wait <draftId> [--timeout <s>]`                                    | Block until the start page is submitted, then print the answers.                                                                                                                                                                               |
| `specter ask <plan> --question <text> [--option <text>]... [--timeout <s>]` | Show a question card (up to 4 suggested answers) and block until it's answered, skipped or the interview is finished. Running the same command again after a timeout re-attaches to the open question; an answer given in between is not lost. |
| `specter inbox <plan\|--all> [--peek]`                                      | Print unread comments and mark them read (`--peek` leaves them unread). Each comment is returned once.                                                                                                                                         |
| `specter list`                                                              | List plans: type, status, task progress, title.                                                                                                                                                                                                |
| `specter open [<plan>] [--print-url]`                                       | Open the Plans page or one plan in the default browser, or just print the URL.                                                                                                                                                                 |
| `specter validate <plan>`                                                   | Check a plan; errors name the file, field and task ID.                                                                                                                                                                                         |
| `specter serve [--port <n>]`                                                | Run the server in the foreground. Other commands start it in the background automatically.                                                                                                                                                     |
| `specter stop`                                                              | Stop this repo's server.                                                                                                                                                                                                                       |

`--timeout` defaults to 100 seconds, under the usual 2-minute limit on an agent's tool call.

## Exit codes

| Code | Meaning                                                                         |
| ---- | ------------------------------------------------------------------------------- |
| 0    | OK                                                                              |
| 1    | Failed, or problems found (e.g. validation errors)                              |
| 2    | Usage error                                                                     |
| 3    | `wait` / `ask` timed out with nothing to return yet: run the same command again |

## Where state lives

- `.plans/.specter/` (gitignored): `drafts/<draftId>.json`, and per plan under `plans/<slug>/`: `questions.json`, `inbox.jsonl`, `inbox-read.json`, `progress.json`, `runs/`, `transcripts/`. Every write is atomic (temp file, then rename); read-modify-write updates take a lock.
- `~/.specter/servers/<hash>.json`: the running server for each repo (port, process ID, version). `SPECTER_HOME` overrides `~/.specter`.

## Browser launching

`open` on macOS, `xdg-open` on Linux, `cmd.exe /c start` on Windows (with `rundll32` as a fallback). Under WSL: `wslview` if installed, otherwise `cmd.exe /c start` or `explorer.exe`. Localhost is used first; if Windows can't reach it, the WSL VM's IP address is used and the reason is printed.
