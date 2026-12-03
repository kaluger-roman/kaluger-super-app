Follow the [shared skill rules](../../../../docs/codex-workflow.md#выполнение-навыков) when running this procedure.

## Feature identity and local setup

Resolve the exact `specs/<NNN-name>/` folder from explicit input or `SPECIFY_FEATURE`.
`feature_slug` is `NNN-name`; `branch` is the actual Git branch (usually
`codex/NNN-name` or the already assigned branch). Never use the branch including
`codex/` as a specs path. A detached HEAD or an ambiguous numeric prefix is not a
feature identity. Set `SPECIFY_FEATURE=<feature_slug>` for every helper when the
branch differs. Return `branch`, `feature_slug` and `spec_path` separately.
Use the artifact language already established in the spec; communicate with the user in Russian.

## User Input

```text
$ARGUMENTS
```

You **MUST** consider the user input before proceeding (if not empty).

## Outline

1. Run `.specify/scripts/bash/check-prerequisites.sh --json --require-tasks --include-tasks` from repo root and parse FEATURE_DIR and AVAILABLE_DOCS list. All paths must be absolute. For single quotes in args like "I'm Groot", use escape syntax: e.g 'I'\''m Groot' (or double-quote if possible: "I'm Groot").
1. From the executed script, extract the path to **tasks**.
1. Get the Git remote by running:

```bash
git config --get remote.origin.url
```

> [!CAUTION]
> ONLY PROCEED TO NEXT STEPS IF THE REMOTE IS A GITHUB URL

1. For each task in the list, use `gh` through the `create-issue` skill to create a deduplicated issue in the repository that is representative of the Git remote.

> [!CAUTION]
> UNDER NO CIRCUMSTANCES EVER CREATE ISSUES IN REPOSITORIES THAT DO NOT MATCH THE REMOTE URL

## Idempotent conversion and completion

Explicit conversion authorizes filing selected tasks; `--draft` prepares local bodies only.
Default to incomplete actionable tasks, preserving a requested subset/granularity. Read
spec/plan, preserve task IDs as deduplication keys, and search all issue states before writes.
Use Russian title/body with feature slug, task IDs, relevant files, acceptance/verification
criteria and dependencies; do not invent bug reproduction for a planning task.

Create dependency-ordered issues, then link known prerequisite issue numbers. Maintain a
task-ID → issue-URL mapping in `tasks.md` without checking implementation boxes. Score
new issues using `$score-issues`. On partial failure preserve successful mappings and
unpublished bodies for an idempotent retry. Return created/existing/skipped/failed items;
do not implement, close or assign issues as part of conversion.
