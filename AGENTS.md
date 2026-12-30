# Working on Kaluger Super App

A Russian tutor management app with a React SPA (`frontend/`), Express API
(`backend/`) and static Next.js site (`landing/`). Each package has its own lockfile.
The root package provides development tooling. Respond in Russian. Use English for
code comments, Russian for UI and error messages, and the existing language for specs.

## Start here

1. **Identify the expected result.** Keep ordinary audits and `--draft`/`--report` output local.
   Implementation normally starts with a draft PR. Follow any delivery limits in the request.
2. **Check the checkout and base.** Inspect `git status --short --branch` and preserve
   unrelated changes. Reuse an assigned worktree or task branch. For new implementation
   from `main`, create a `codex/<short-task>` worktree under `.worktrees/` from fresh
   `origin/main`. Never nest worktrees. Name a detached branch before publishing.
   For PR delivery use `node scripts/start-task-pr.mjs --title ...` at task start.
   Use `--closes N` only for an issue the task resolves in full.
3. **Read the rules for the affected area.** Follow the package instructions for
   [frontend](frontend/AGENTS.md), [backend](backend/AGENTS.md) or [landing](landing/AGENTS.md)
   and the conventions they identify. Use the [documentation map](docs/README.md)
   and [skill catalog](docs/skills.md) to find the required procedure. Verify infrastructure
   examples from dated specs and reports against current configuration and user intent.
4. **Verify and deliver.** Run affected checks, review the final diff and report observed
   results and gaps. For PR delivery, update the changelog, commit and push the verified
   task branch, then follow CI for that revision. See the [Git workflow](docs/codex-workflow.md#задача-и-git).

## Development and checks

- Develop, build and test on this Mac with the checkout's own dependencies, Prisma
  client, Docker databases and ports. Never symlink `node_modules`. Production operations,
  including SSH, restores and deployments, require an explicit request. Keep production
  data out of tests and preserve recovery copies during development cleanup.
  [Asus production runbook](docs/ops/asus-production.md)
- Prepare a checkout with `bash scripts/setup-local.sh`. With Docker Desktop running,
  use `bash scripts/dev-stack.sh up`, then `run-backend` and `run-frontend` in separate
  terminals. The `ports` command prints the checkout URLs. [Dev stack](docs/dev-stack.md)
- Add regression tests for fixes and behavior tests for new logic. For frontend/backend
  code, use `npm run check` while iterating and `npm run check -- --full` before the
  final commit. This runs the full suites of the affected packages. For focused tests
  use `npm --prefix frontend test -- <path>` or `bash scripts/dev-stack.sh test-backend`.
  During related review fixes, run the affected tests together and use
  `npm run check -- --static-only --reuse-static` for successful identical static checks.
- Check changed tooling with `npm run test:scripts` and landing changes with that
  package's lint, tests and build. Run affected [Playwright scenarios](frontend/e2e/README.md)
  via `scripts/dev-stack.sh e2e` with `run-backend-e2e`. For [manual QA](docs/qa-docker.md)
  use `bash scripts/qa-stack.sh up` and its disposable credentials. Documentation-only
  changes need checks relevant to the instructions being edited.

## Implementation and review

- Follow existing architecture and use named exports, arrow functions, `type` /
  `import type` and public barrel imports in app code. Do not use `any`. Add dependencies
  or abstractions only when needed. Next.js routes and configuration follow their own conventions.
- Small fixes can proceed directly. For substantial work maintain
  `specs/<id>-<name>/{spec,plan,tasks}.md`. Follow the selected skill's complete
  procedure, state and resume rules. Keep generated technology context in its managed block.
- `auto-feature` pauses for approval after the spec and applicable mockups.
  `auto-bug-fix` pauses after diagnosis. An approval applies while its artifact is current.
  Use the explicit Codex model and reasoning effort assigned to each role in the
  [role map](docs/subagents.md). Code review has eight independent roles and a High-effort
  scorer per unique finding after deduplication.
  Explicitly set `fork_turns: "none"` for each worker and use fresh reviewers every
  round. Pass paths to the shared review snapshot and approved requirements.
  Use the review-context/report scripts and record per-phase usage as described
  in the [role map](docs/subagents.md).
  Check the diff for correctness, access control, regressions, migrations, tests and conventions.
- For [changes to existing tests](docs/codex-workflow.md#изменения-существующих-тестов),
  verify the old and new expectations against an independent requirement or contract.
  Preserve regression coverage. A failing test or the current output alone cannot justify
  updating an expectation or regenerating a snapshot.

## Git and external actions

- Every PR with a nonempty diff against its base requires a substantive committed entry
  in `CHANGELOG.md`, including documentation-only PRs. Only an empty draft is exempt.
  Keep review/QA fixes in the worktree until the final commit. Use the
  [guarded PR commands](docs/codex-workflow.md#автоматическая-проверка-changelog)
  for create/ready. Root `npm ci` installs the pre-commit hook. Do not bypass hooks,
  weaken tests to pass checks or change global Git configuration.
- Fix CI failures caused by the task. If the same failure is confirmed on the PR base,
  record the evidence and follow the [CI workflow](docs/codex-workflow.md#сбои-ci).
  The PR description covers behavior, checks and limitations. Verify every `Closes #N`
  at delivery and keep secrets and local paths out of the PR.
- For confirmed unrelated findings, use [the issue workflow](docs/codex-workflow.md#поиск-проблем-и-issues)
  and report the links and scores. In issue mode, `bug-hunt` and `improve-hunt` add new
  evidence to matching open issues automatically. Other comments and messages require
  explicit authorization. Local-only modes keep findings local.
- Generating or publishing product news, marking a PR ready, merging, pushing to
  `main`, force-pushing and deploying require explicit instructions. Tooling and
  documentation changes need no product news or database writes.

<!-- SPECIFY:GENERATED:START -->
## Spec Kit feature context

Project: 047-news-feed. Last updated: 2026-12-30.
Source: `specs/047-news-feed/plan.md` (`047-news-feed`). This generated planning context supplements
human instructions outside this block; it does not change their authority.

### Active Technologies

- TypeScript 4.9, Node.js 20.19.5 + React 19, Effector 23, Material UI 7, Emotion 11, существующий WebRTC и браузерные Document Picture-in-Picture, Video Picture-in-Picture и Media Session API (045-call-pip-controls)
- TypeScript 4.9 (SPA), TypeScript 5.9 (API), Node.js 20.19.5 + React 19, React Router 7, Effector 23, Material UI 7, Express 4, Prisma 6, node-cron 4, web-push 3 (047-news-feed)
- PostgreSQL и постоянный каталог вложений NEWS_VIDEO_DIR (047-news-feed)

### Project Structure

```text
backend/
frontend/
landing/
scripts/
```

### Commands

- `bash scripts/dev-stack.sh ports` — current checkout URLs and ports
- `bash scripts/dev-stack.sh test-backend [jest args]`
- `npm --prefix frontend test -- [path]`
- `npm run check` — changed frontend/backend checks

### Code Style

Follow AGENTS.md and the applicable docs/conventions/ file; feature plans do not override project rules.

### Recent Changes

- 047-news-feed: Added TypeScript 4.9 (SPA), TypeScript 5.9 (API), Node.js 20.19.5 + React 19, React Router 7, Effector 23, Material UI 7, Express 4, Prisma 6, node-cron 4, web-push 3; PostgreSQL и постоянный каталог вложений NEWS_VIDEO_DIR
- 045-call-pip-controls: Added TypeScript 4.9, Node.js 20.19.5 + React 19, Effector 23, Material UI 7, Emotion 11, существующий WebRTC и браузерные Document Picture-in-Picture, Video Picture-in-Picture и Media Session API
<!-- SPECIFY:GENERATED:END -->
