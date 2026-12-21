---
name: open-plan
description: Open the Specter plans page, or one plan, in the browser. Use when the user types /open-plan (optionally followed by a plan slug or folder such as .plans/dark-mode), or asks to see, review or open a plan.
argument-hint: '[plan]'
allowed-tools: Bash(specter:*)
---

# /open-plan

Run every `specter` command from the repo root.

## Every turn

Before anything else, run `specter inbox --all`. Comments the user typed on the plan page appear there (unless a prompt hook already added them to the message). Act on each one: edit the plan files in `.plans/<slug>/` (then run `specter validate <slug>`), or answer it in chat.

## Open the page

- `/open-plan` with nothing after it: run `specter open --print-url` for the **Plans** page (every plan in the repo).
- `/open-plan <plan>` (a slug like `dark-mode` or a folder like `.plans/dark-mode`): run `specter open <plan> --print-url`.

Open the printed URL in your own built-in browser if you have one (a browser or preview pane inside your app). If you don't, as in a terminal agent such as the Claude Code CLI, run the same command without `--print-url`: it opens the default browser (and handles WSL). Show the URL in one line in case the user wants to open it elsewhere.

If the plan doesn't exist, run `specter list` and show the plans that do.

## Editing a plan

When the user asks for changes (in chat or through page comments), edit the plan files, keep task IDs stable, update `updatedAt` in `plan.json`, and run `specter validate <slug>` until it passes. The page updates by itself. The plan format and writing rules are in the make-plan skill; the same rules apply here.
