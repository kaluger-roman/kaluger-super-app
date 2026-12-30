---
name: score-issues
description: "Score or rescore Kaluger Super App GitHub issues using the existing 0–100 criticality rubric and P0–P4 labels."
---

# score-issues

`[N ...] [--all] [--draft]` — default all open issues without a score; explicit numbers rescore.

Read and follow the [complete procedure](references/workflow.md).
Independent issue-priority scorers use `model: "gpt-6.2-sol"`, `fork_turns: "none"` and `reasoning_effort: "medium"`.
