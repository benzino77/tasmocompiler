---
name: commit-plan
description: Plan a coherent sequence of commits for the current uncommitted changes, grouping related implementation, tests, dependencies and documentation into self-contained outcomes.
---

# Commit plan

Inspect the current uncommitted changes and propose an ordered commit
sequence. Invoking this skill requests a plan; it does not authorize
staging, committing, rewriting history or pushing.

## Inspect

- Read applicable repository instructions and recent commit messages to
  understand project conventions.
- Inspect staged, unstaged and untracked files, including their contents.
  Distinguish these changes from commits already present on the branch.
- Identify the purpose, dependencies and validation requirements of each
  logical change. Use conversation context where available, but ground
  the plan in the actual diff.
- Preserve existing staging and working-tree contents.

## Group changes

Aim for each commit to introduce a complete, understandable outcome that
can be reviewed and validated at that point in the sequence.

- Keep implementation, corresponding tests and directly related
  documentation together.
- Keep dependency manifests and their matching lockfile changes together.
- Include configuration, assets, renames and Docker changes wherever
  the introduced behavior requires them.
- Separate unrelated outcomes even when they touch the same file.
  Identify the required hunk splits.
- Prefer fewer coherent commits over artificial fragmentation. Do not
  impose a fixed number of commits or split solely by file type.
- Order commits so each cumulative state installs, builds and passes
  its relevant checks. Avoid intermediate commits that knowingly break
  the application or depend on changes introduced only later.
- If a clean split requires reconstructing intermediate manifest,
  lockfile or source content, explain that preparation explicitly.
- Use a separate documentation commit for independent material such as
  a consolidated roadmap or work report; keep instructions needed to
  use a feature with that feature.
- Flag temporary files, generated artifacts, secrets or unrelated changes
  that should be excluded. Do not discard or modify them.

If changes are too tightly coupled to split safely, propose one commit
and explain why.

## Present the plan

Start with the number of proposed commits and the organizing rationale.

For each commit, provide:

1. A proposed subject following the repository's commit conventions.
2. The complete outcome it introduces and why these changes belong together.
3. Its files or specific hunks, including any shared-file splits.
4. Dependencies on earlier commits and any preparation needed.
5. Relevant validation, distinguishing checks already performed from
   checks still required for that intermediate commit.

Cover all current changes. Explicitly list anything excluded or deferred.
Do not invent validation results: tests on the final working tree do not
establish that every proposed intermediate commit passes.

Finish after presenting the plan. Execute it only when the user requests
that next step. Before execution, recheck the diff and revise the plan
if the changes have materially changed.
