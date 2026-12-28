# /nxtg-forge:feature

> Design, plan, and implement a new feature end-to-end with structured specs, parallel agent teams, and quality gates.

| | |
|---|---|
| **Level** | L1 Vibe Coder |
| **Category** | Feature Development |
| **Syntax** | `/nxtg-forge:feature [feature name or description]` |

---

## The Pipeline

```mermaid
graph LR
    A["/nxtg-forge:feature 'add auth'"] --> B["Phase A: Planner"]
    B -->|approved spec| C["Phase B: Builder"]
    B -->|approved spec| D["Phase B: Testing"]
    C & D -->|code + tests| E["Phase C: Guardian"]
    E -->|all gates pass| F[Done]
    style C fill:#4a9,color:#fff
    style D fill:#4a9,color:#fff
```

## What It Does

`/nxtg-forge:feature` is the full-lifecycle feature builder. It takes a feature idea from description through codebase analysis, spec generation, implementation, testing, and validation -- all in one command. The intelligence behind it is a three-phase agent pipeline: Phase A locks interface contracts via the planner agent, Phase B spawns builder and testing agents in parallel to write code and tests simultaneously, and Phase C runs a guardian agent quality gate to catch type errors, test failures, and security issues before you commit.

Before writing a single line, the command analyzes your existing codebase: directory structure, existing patterns, test conventions, and available dependencies. This means the generated spec accounts for how your project actually works, not how a generic project might work. The spec is saved to `.claude/plans/` so you can review, modify, or revisit it later.

Without this command, planning a feature means mentally mapping the codebase, writing a spec document by hand, implementing sequentially (code first, tests after), and hoping you catch integration issues. `/nxtg-forge:feature` parallelizes the build-and-test phase, enforces quality gates, and records the implementation as knowledge in the orchestrator for future reference.

## Orchestrator Task (Step 4.2)

When the orchestrator tools are available in the session (the companion plugin and the `forge` binary are installed), the command tracks the feature as one orchestrator task. After you approve the plan, it creates the task with `forge_create_task` (or, on an orchestrator without that tool, with the plugin's `feature-task.sh` helper, which runs `forge plan --generate --spec` on a one-feature file) and claims it as `claude` with `forge_claim_task`. At the end it completes the task with `forge_complete_task` and a result summary, then shows it with `forge_get_tasks`. If the work did not finish, it leaves the task claimed and prints `Task <id> left claimed: <reason>`.

When the project has a `.forge/` directory, a Stop check enforces this: the turn cannot end until the task was created, claimed and completed (or reported as left claimed), or the command printed `No task created: <reason>` because no work was needed.

## Syntax & Options

```
/nxtg-forge:feature [feature name or description]
```

| Option | Description |
|--------|------------|
| `feature name` | A short name or description of what to build. If omitted, the command asks interactively. |

## When to Use It

- **Adding a new capability**: Describe what you want ("user authentication with JWT") and let Forge analyze the codebase, plan the implementation, and build it with tests.
- **Rapid prototyping**: Even for small features, the structured spec and parallel test generation save time over ad-hoc implementation.

For generating just the spec without implementation, use `/nxtg-forge:spec` instead. For assigning a task to a specific agent without the full pipeline, use `/nxtg-forge:agent-assign`.

## Examples

### Example 1: Feature from Description

```
/nxtg-forge:feature "rate limiting middleware for the API"
```

Forge analyzes the codebase, finds existing middleware patterns, and generates a spec:

```
FEATURE SPEC: rate-limiting-middleware
==============================

Files to Create:
  - src/middleware/rate-limiter.ts - Token bucket rate limiter
  - src/middleware/__tests__/rate-limiter.test.ts - Unit tests

Files to Modify:
  - src/app.ts - Register middleware

Implementation Steps:
  1. Define RateLimitConfig interface
  2. Implement token bucket algorithm
  3. Create Express middleware wrapper
  4. Add tests for burst, sustained, and edge cases
  5. Wire into app.ts

Estimated Complexity: MEDIUM
```

After you approve, parallel agents build the code and tests simultaneously.

### Example 2: Interactive Feature Discovery

```
/nxtg-forge:feature
```

Without arguments, the command asks what you want to build and what scope to target (small/medium/large), then proceeds with the same pipeline.

## Power Use Cases

Use `/nxtg-forge:spec "feature name"` to create and refine a spec first. `/nxtg-forge:feature` does not look for existing specs in `.claude/plans/`; it writes its own, so pass the refined requirements in its arguments.

For large features, the parallel agent pipeline (Phase B) can cut implementation time significantly. The builder agent writes source files while the testing agent writes test files -- they never conflict because the spec defines file boundaries upfront in Phase A.

## Combines With

| Feature | Synergy |
|---------|---------|
| **/nxtg-forge:spec** | Generate a spec first, refine it, then hand off to feature for implementation |
| **/nxtg-forge:test** | Run after feature completion to verify the full test suite still passes |
| **/nxtg-forge:checkpoint** | Save state before starting a feature so you can roll back if needed |
| **/nxtg-forge:agent-assign** | Use for simpler tasks that do not need the full three-phase pipeline |
| **guardian agent** | Phase C quality gate runs automatically; you can also invoke the guardian manually |

## Level Progression

| Level | What You Get |
|-------|-------------|
| **L1 Vibe Coder** | Full feature pipeline with spec, implementation, tests, and validation |
| **L2 Pro Builder** | The feature is tracked as one orchestrator task (created, claimed and completed, enforced by a Stop check) and recorded via `forge_capture_knowledge` |

## Tips & Gotchas

- The spec is saved to `.claude/plans/{feature-slug}-spec.md`. Re-running the command writes a new spec; it does not read an edited one.
- **Drop a whole run in one step:** `/nxtg-forge:restore last-run`. The command keeps a picture of your files before it writes the first one. If it cannot (the project is not in git, for example), it says so before the run. [What the undo does and does not do](restore.md#drop-what-the-last-feature-run-made).
- **The agents work in your project folder**, on your latest commit and your unsaved changes. They do not commit.
- **Agents that work at the same time:** the spec gives each its own files. If two of them still pick the same one, Claude Code refuses to write over a file that changed since the agent read it, an edit of one place keeps what others changed, and Forge refuses to write a whole file that another agent of the session wrote. What stays open: a file written by a shell command (`sed -i`, `>`), and the main session, which Forge does not check. There the last one wins. The price: an agent that comes later in the same session changes a file of another one with an edit, and cannot write it anew, also when it has read it.
- Phase B (parallel build + test) requires the Task tool. If it is unavailable, the command falls back to sequential inline implementation.
- The quality gate in Phase C runs your project's type check, if it has one, its tests, and a security check. If it finds issues, they are addressed before the feature is marked complete.
- Governance state in `.claude/governance.json` is updated with the new workstream when that file exists.

---

*See also: [/nxtg-forge:spec](spec.md) | [/nxtg-forge:agent-assign](agent-assign.md) | [/nxtg-forge:test](test.md)*

*Agents in the pipeline: [Planner](../agents/planner.md) (Phase A) | [Builder](../agents/builder.md) + [Testing](../agents/testing.md) (Phase B, parallel) | [Guardian](../agents/guardian.md) (Phase C)*
