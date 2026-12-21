# Smoke tests with real agents

Task 11 of the v1 plan: `/make-plan` and `/open-plan` with real agents, each in its own built-in browser where it has one and in the default browser, on every OS. This page has the checklist to run and the results so far.

## Checklist (one run per agent and OS)

Use a real repo, a fresh agent session and an installed `specter` (release binary, or `npm link` from source; note which).

1. `specter --version` prints the version and commit.
2. `specter install-skills --<agent>` lists the skills (and hook) it wrote; running it again reports `unchanged`.
3. In the agent, `/make-plan <one-line idea>`:
   - the start page opens (record **how**: built-in browser, default browser via `specter open`, or only a printed link) with the idea in Requirements;
   - Start Plan → the agent's `specter wait` returns, and the Design and Tasks tabs fill in as it writes;
   - at least two questions answered on the page, each followed by visible plan edits and a new question; one answered in chat instead;
   - one question left past the 100-second timeout: the agent re-runs `specter ask` and the card stays;
   - Skip, then Finish early;
   - status reaches Ready for review; Approve works.
4. With no question open, add a comment on a requirement, then send the agent any message: the comment reaches it (through the hook, or because the skill ran `specter inbox`).
5. `git status` in the repo shows only `.plans/<slug>/`, nothing under `.plans/.specter/`.
6. `/open-plan` opens the Plans page; `/open-plan <slug>` opens the plan.
7. Optional: approve a plan and run one task with this agent from the plan page.

## Results

| Agent       | macOS   | Linux     | Windows | WSL (NAT) | WSL (mirrored) |
| ----------- | ------- | --------- | ------- | --------- | -------------- |
| Claude Code | not run | partial ¹ | not run | not run   | not run        |
| Cursor      | not run | not run   | not run | not run   | not run        |
| Codex       | not run | not run   | not run | not run   | not run        |

"Not run" means nobody has tried that combination yet; each needs the agent installed and signed in on that OS. Every OS is covered by CI for everything short of a real agent: unit tests on Linux, macOS and Windows, the Playwright end-to-end tests (a scripted fake agent driving the CLI and a mock ACP agent), and, in the release dry run, smoke and install tests of all five binaries.

¹ **Claude Code on Linux, 2026-12-21** (Claude Code 2.1.353, Specter built from source at `claude/task-11-smoke-docs`, a scratch git repo, no browser available):

- Claude Code couldn't sign in inside that container, so `/make-plan` wasn't typed into a live session. Instead each step of the skill was run by hand exactly as written: `specter new --description …`, `specter wait` (exit 3 on timeout, then the answers once the start form was submitted through the page's API), writing the plan, `specter validate`, `specter ask` (timed out with exit 3, answered while no `ask` was running, then the identical command returned the answer), Finish early, approval, `specter list`, `specter open --print-url`. **Pass.**
- The installed `UserPromptSubmit` hook, run the way Claude Code runs it (JSON on stdin, repo as the working folder), printed an unread comment once and nothing the second time; it exits 0 silently outside a repo and in a repo with no plans. Claude Code adds a `UserPromptSubmit` hook's output to the prompt. **Pass** for the hook; not yet seen inside a live session.
- Claude Code loads both skills: through the Claude Code ACP adapter (`@agentclientprotocol/claude-agent-acp` 0.118.1, which runs Claude Code with the same `~/.claude`), the session listed `make-plan` and `open-plan` as user commands, with the argument hints `[what to plan]` and `[plan]`. **Pass.**
- `specter open` found no browser in the container and printed the URL instead, as designed.
- Found and fixed: the state folder `.plans/.specter/` showed up as untracked in the user's repo; Specter now writes a `.gitignore` there. The skills now pre-approve `specter` commands in Claude Code (`allowed-tools: Bash(specter:*)`) and say that a terminal agent opens pages with `specter open`.
- Run agent: the new built-in `claude` agent started the adapter and opened an ACP session; the task then stopped with "Authentication required" (no login in the container) and was reported as `crashed` with that message. A signed-in run is still to be tried.

## How each agent opens a URL

| Agent                  | How                                                                                                                                                 | Confirmed |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Claude Code (terminal) | No built-in browser: the skill runs `specter open`, which uses `open` (macOS), `xdg-open` (Linux), `start` (Windows) or `wslview` / `cmd.exe` (WSL) | yes       |
| Claude Code (desktop)  | Unknown whether the skill uses the app's preview pane; `specter open` is the fallback                                                               | no        |
| Cursor                 | Expected: Cursor's built-in browser                                                                                                                 | no        |
| Codex                  | Expected: the default browser via `specter open`                                                                                                    | no        |

Update the skills if an agent turns out to need a different instruction.
