# Project collaboration

For substantial implementation, migration or investigation work, use
subagents when independent tasks or independent verification would improve
the result. Handle small edits directly.

Use the project role definitions in `.codex/agents/`. If the available
delegation tool cannot select a named role, read its definition and include
the instructions in the subagent's task.

## Coordination

The main agent owns task decomposition, integration, plan updates and Git
operations. Delegate clear, bounded tasks with expected outputs and relevant
context. Use the roles needed for the task; they need not all run at once.

Assign file ownership before concurrent edits. One agent at a time owns
dependency manifests and lockfiles. Coordinate changes to shared files,
build output, Docker resources and test environments.

Subagents report concise findings, changed files, validation results,
remaining risks and blockers. Keep detailed logs outside the repository
unless they are useful maintained project artifacts.

For multi-step migrations, preserve validated intermediate snapshots when
useful for creating coherent commits later. Keep manifests and lockfiles
paired, and distinguish intermediate checks from final-tree checks.

## Project context and verification

Read `docs/plan.md` for current scope, completed work and deferred decisions.
Use `docs/DEVELOPMENT.md` for setup and verification commands, together with
the repository's Node configuration.
Do not expand into later stages without authorization.

Select checks appropriate to the change. Distinguish simulated PlatformIO
checks from real firmware compilation, and emulated ARM checks from native
hardware testing.

The main agent reviews delegated results before declaring completion.
Create commits or publish artifacts only within the user's authorization.
Use `commit-plan` when asked to propose the commit sequence.
