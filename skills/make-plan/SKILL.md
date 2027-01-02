---
name: make-plan
description: Plan a feature or bug fix with the user on the Specter plan page. Use when the user types /make-plan (any text after it is the description), or asks to plan, spec or design a change before building it.
argument-hint: '[what to plan]'
allowed-tools: Bash(specter:*)
---

# /make-plan

You write a spec-driven plan (**Requirements → Design → Tasks** for features, **Bug analysis → Fix design → Tasks** for bugs) in `.plans/<slug>/`, and refine it with the user through a short interview on the Specter plan page. The page updates live as you edit the files. Run every `specter` command from the repo root.

## Every turn

Before anything else, run `specter inbox --all`. Comments the user typed on the page appear there (unless a prompt hook already added them to the message). Act on each one: edit the plan, or answer it in chat.

## 1. Start page

1. Run `specter new --description "<text after /make-plan>"` (leave out `--description` if there was none). It prints the start page URL and a draft ID. If it says the draft was already submitted, skip to step 3.
2. Open the URL in your own built-in browser if you have one (a browser or preview pane inside your app that you can point at a URL). Otherwise, and always in a terminal agent such as the Claude Code CLI, run `specter open --draft <draftId>`: it opens the default browser (and handles WSL). Don't fetch the page yourself; the user fills it in. Say one line with the URL: "Fill in the start page, then click Start Plan: <url>"
3. Run `specter wait <draftId>`. Exit code 3 means it timed out with no answer yet: run the same command again, silently, until it returns (exit 0). It prints the type (feature or bugfix), the title, the requirements, the user's **involvement** (`all`, `key` or `delegate`) and the question limit N.
4. The requirements may be an issue key or link instead of text. Look it up with the tools you have (for example `gh issue view <n>`, or an issue-tracker MCP server). If you can't, ask the user to paste it in chat.

## 2. Requirements first

1. Run `specter rules`. It lists the repo's agent rule files (AGENTS.md, CLAUDE.md, Cursor rules, Kiro steering) and when each applies. Read the ones that apply to this change, if you haven't already, and follow them in the plan: the design and tasks should fit them. If the user's request conflicts with a rule, ask about it in the interview (with involvement `delegate`, decide and record the choice in `design.md`).
2. Take a quick look at the parts of the repo the change touches: enough to ask good questions. Read more deeply during and after the interview.
3. Pick a short slug (`dark-mode`, `login-crash`) and write the requirements in `.plans/<slug>/`. Don't write a design or tasks yet: the user's answers shape them, so they come after the interview.
   - `plan.json`: `version: 1`, `id` = slug, `draftId` (the draft ID from step 1, so the start page shows the plan), `type`, `title` (the user's title), a two-or-three-sentence `overview`, `status: "interviewing"`, `interview: { "asked": 0, "total": N }`, `createdAt`/`updatedAt`, and `"tasks": []`.
   - Features: `requirements.md`. Bugs: `bugfix.md`.
4. Run `specter validate <slug>` and fix every error before going on. While `status` is `"interviewing"`, a plan without `design.md` or tasks is valid.
5. **No interview** (N is 0, or involvement is `delegate` and nothing blocks you): go straight to step 4 of the next section and write the design and tasks now.

## 3. Interview (up to N questions)

Involvement decides what you ask about:

- **all:** the user wants to make every design decision. Ask about each choice that has real alternatives (behavior, UX, data, interfaces, error handling, trade-offs).
- **key:** the user wants the decisions that shape the work: scope, architecture, UX and anything costly to change later. Decide the details yourself and record them in `design.md`.
- **delegate:** make the decisions yourself and record them in `design.md`. Ask only when you're blocked by something you can't find out from the repo, such as a business rule. Often this means no questions.

N is an upper bound and a guideline, not a target. Stop as soon as no remaining question would change the plan in a way the user cares about, at their involvement level. Don't go past N unless the user asks for more.

**Work silently during the interview.** The page is where the user is looking; text in your chat thread competes with it. Between the first question and the end of the interview, write nothing in chat except:

- one line when the interview starts ("Questions are on the page: <url>"),
- one line when it ends (see below),
- an error you can't fix yourself,
- something the page can't show, such as an image, a diagram or a side-by-side comparison of options.

When you put something in chat for a question, say so in the question itself, for example "Which layout? (Both are sketched in the chat.)". Don't narrate what you're reading, summarize answers back, or announce the next question; just edit the plan and ask it. Re-running `specter ask` after exit code 3 is also silent.

Ask one question at a time:

```
specter ask <slug> --question "<question>" --option "<answer 1>" --option "<answer 2>" [--option ...]
```

- Give 2–4 suggested answers that are real, distinct choices. The user can also type their own.
- Exit code 3 means no answer yet: run **the identical command** again. It re-attaches to the same card, so no answer is lost.
- **Answer:** update the requirements (or bug analysis) to reflect it, and keep any design decision it settles in mind for the design. Increase `interview.asked` by one, update `updatedAt`, run `specter validate <slug>` and fix errors. Only then choose the next question, based on this answer and the updated plan.
- **Skipped:** ask a different question on another topic, or stop if nothing important is left. It doesn't count toward N.
- **Finished:** stop the interview.
- If the user answers in chat instead, treat it exactly like an answer from the page.

Questions come before any design exists, so a question about a design choice describes the options in the question itself rather than pointing at a drafted design.

Good questions target the biggest remaining gap or risk: scope boundaries, behavior at edge cases, error handling, data and migrations, who the user is, how "done" is measured. Don't ask what the code already tells you. Don't ask two things at once.

When the interview ends (nothing important left, N answered, or Finished, and also when there was no interview):

1. Read whatever more of the repo the design needs.
2. Write `design.md` and the `tasks` in `plan.json`, once, from the requirements and the answers. With involvement `key` or `delegate`, record the details you decided in `design.md`.
3. Set `status` to `"ready-for-review"` and update `updatedAt`. Run `specter validate <slug>` and fix every error: from here on `design.md` and tasks are required.
4. Tell the user the plan is ready: they can comment on the page, keep refining in chat, or tick tasks on the page and click **Run**. The page's Design and Tasks tabs light up now.

## Spec-writing rules

- **Requirements (features):** one `## R<n>: <title>` per user story, with `**User story:** As a …, I want …, so that ….` and acceptance criteria as list items `- **R<n>.<m>** WHEN <event> THE SYSTEM SHALL <response>.` (EARS: `WHEN`, `WHILE`, `IF … THEN`, `WHERE`, or plain `THE SYSTEM SHALL`). Every criterion must be testable.
- **Bug analysis (bugs):** in `bugfix.md`, the sections `## Current Behavior (Defect)` (`- **C1** WHEN … THEN the system …`), `## Expected Behavior (Correct)` (`- **E1** WHEN … THEN the system SHALL …`), `## Unchanged Behavior (Regression Prevention)` (`- **U1** WHEN … THEN the system SHALL CONTINUE TO …`) and `## Reproduction`.
- **Design:** `design.md` opens, under its `# Design` (or `# Fix design`) title, with a summary of 2 to 5 sentences and no heading, like a very short pull request description: what changes and how. Then `## Risks` and `## Assumptions`, each with 1 to 3 bullets, or the line "Nothing worth noting". After those, a ` ```mermaid ` diagram (architecture for features; the broken path for bugs) and the detail. For features, cover data flow, components, interfaces and error handling; for bugs, the root cause and the fix. These are topics to cover, not headings to copy. Name real files. `specter validate` warns when the summary, Risks or Assumptions is missing or too long.
- **Design writing:** every `##` heading says what will be done, starting with a verb. Every section opens with at least one complete sentence that explains it and gives context, before any list, diagram or code. Write for a person reading it cold, not as notes to yourself.

  Instead of:

  > **Existing browser tooltips**
  > About 100 title= attributes end up on real elements, some through IconButton and Button. All of them move to the new style, in two ways:

  Write:

  > **Convert existing browser tooltips to the new style**
  > There are currently about 100 elements that get simple browser tooltips. These are mostly on IconButton and Button elements. Here's how they'll be moved to the new style:

- **Tasks** (in `plan.json`): IDs like `t-add-toggle`, kept stable once written (progress is keyed by ID). Each has `title`, `description`, `dependsOn`, `requirements` (the IDs it covers) and `acceptance` (checks that prove it's done). Every requirement should be covered by a task. Write acceptance checks with the test, lint and build commands the repo's rules name. Each task's run is told to follow the repo's rules too.
- **Task size:** each task must fit in one fresh agent session of about 300k tokens of context: reading the plan and the relevant code, writing code and tests, and fixing failures. Split anything bigger.
- **Bug plans:** the first task writes a failing regression test that reproduces the defect; the last task checks every `U` item still holds.
- Full format reference: run `specter validate` for exact error messages naming the file, field and task.
