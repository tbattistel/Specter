# Working on Specter

Instructions for anyone, person or coding agent, who works on this repo. For setup and commands, see [Developing Specter](README.md#developing-specter).

## Where the task list lives

The task list is the [issues in `tbattistel/Specter`](https://github.com/tbattistel/Specter/issues). They are the one place for plans and tasks. Don't use a GitHub project board for them.

- **Epics are issues** with the `epic` label. An epic is a big initiative, such as "Redesign the planning page and interview". It holds the goal, requirements, design and open questions. To see them all, filter the issues by the `epic` label.
- **Tasks are sub-issues of an epic.** A task is one piece of work that ends in one pull request. Open the epic to see its tasks and its progress.
- **Releases are milestones**, such as `v0.2.0`. Every epic has one. Tasks follow their epic.

Group new work under an existing epic if one fits. Otherwise create a new epic.

Don't keep TODO lists in Markdown files or in code comments. `.plans/specter-v1.md` is the history of the first version, not a task list.

Where things stand is on the issue itself:

- **Done** means closed. An open issue is still to do.
- **In progress** means assigned. Assign a task when you start it, and unassign it if you stop and nobody is continuing.
- **Order:** finish an earlier milestone before a later one. Within a milestone, start with work that nothing under **Blocked by** is holding up.
- **Labels:** `bug`, `needs-decision` (someone has to choose before work starts) and `on-hold` (don't start it).

### How things reach Done

- **A merged pull request closes its tasks.** Write `Closes #<task>` in the pull request's description, once for each issue it finishes. When it merges to `main`, GitHub closes each of those issues. This works the same for tasks (sub-issues) and epics.
- **Closing the tasks doesn't close the epic.** Close the epic yourself once its last task is closed.

## Working on a task

1. Read the task, its comments and its parent epic. Check that nothing under **Blocked by** is still open.
2. Assign the task to yourself (or to the person you're working for).
3. Work on a branch. Put `Closes #<task>` in the pull request's description, so that merging it to `main` closes the task.
4. When the work is complete, comment on the task. Always do this, even if it's short. Say:
   - what changed, with a link to the pull request
   - what you found out that the next person needs to know
   - what you assumed or decided, and why
   - what you left out or couldn't check
5. **A task isn't done until it's merged to `main` or to a release branch, such as `release-v0.2.0`.** Until then the issue stays open, even if the code is finished and the tests pass.
6. After the merge, check that the task is closed. GitHub only closes it by itself for merges to `main`, so after a merge to a release branch, close it yourself. When an epic's last task is closed, close the epic.

Keep the issues up to date as you go, not at the end:

- If the scope changes, edit the task so it describes the real work, and say why in a comment.
- If you find more work, add a task for it to the right epic. Don't grow the one you're on.
- If you stop partway, comment with where you got to. Unassign the task if nobody is continuing.
- If a task is no longer needed, close it as not planned with a comment that says why.

## Writing a task

Look for an existing task first. Then pick the epic it belongs to.

- **Title:** start with a verb and say what will be different, such as "Collapse the requirements once they're written". Don't use codes or file names.
- **Size:** it must fit in one agent session of about 300k tokens of context, including reading, tests and fixes. Split anything bigger.
- **Body:** someone with only the issue and the repo must be able to do it. Use these headings, and leave out the ones that don't apply:

```markdown
## What

What is wrong or missing today, and what should happen instead.

## Where

The files, functions or docs involved.

## Assumptions and open questions

Anything you assumed, and anything still to be decided.

## Done when

- A result someone can check.
- Merged to `main` or a release branch.

## Blocked by

- #<issue>
```

The repo is public, so never put secrets, tokens or personal details in an issue.

## Commands

These need the [GitHub CLI](https://cli.github.com), signed in.

```bash
# See the epics, then one epic's tasks
gh issue list --label epic
gh api repos/tbattistel/Specter/issues/<epic>/sub_issues --paginate \
  --jq '.[] | "#\(.number) \(.state) \(.title)"'
gh issue view <task> --comments

# Add a task to an epic. The second command needs the task's ID, not its number.
gh issue create --title "<title>" --body-file <file>
id=$(gh api repos/tbattistel/Specter/issues/<task> --jq .id)
gh api -X POST repos/tbattistel/Specter/issues/<epic>/sub_issues -F sub_issue_id="$id"

# Add an epic to a release
gh issue create --title "<title>" --body-file <file> --label epic --milestone v0.2.0

# Start a task
gh issue edit <task> --add-assignee @me

# Record what you found
gh issue comment <task> --body-file <file>
```
