---
name: Domain Knowledge
description: >-
  NXTG-Forge product domain knowledge — the mission, core concepts (project
  spec, agent orchestration, state, Clean Architecture, drift/gap analysis, MCP),
  the real `forge` CLI surface, and the 3-repo workspace layout. Use when
  onboarding to what NXTG-Forge IS and why, when a spec/task/agent-orchestration
  question needs product framing, or before describing forge CLI/state behavior
  (avoids repeating retired Python-prototype commands).
when_to_use: >-
  Onboarding to the NXTG-Forge product/vision; explaining the specification →
  plan → run → verify → ship lifecycle; mapping the specialized agent roles;
  clarifying where state lives (.forge/state.json) and which `forge` subcommands
  actually exist; any "what is NXTG-Forge / how does forge work at a concept
  level" question.
disable-model-invocation: true
allowed-tools: Read, Grep, Glob
---

# NXTG-Forge Domain Knowledge

## What NXTG-Forge is

A **self-deploying AI development infrastructure** for Claude Code. Not just a
code generator — an intelligent scaffolding + orchestration system that reads a
project's specification, plans tasks, dispatches specialized agents, and tracks
state across the development lifecycle.

**Mission:** "From specification to production in minutes, not days."

It bridges idea → implementation by: (1) turning a natural-language spec into a
task plan, (2) orchestrating specialized agents, (3) persisting state for
recovery, (4) surfacing quality gaps, (5) integrating natively with Claude Code.

**Problem it solves:** static templates don't adapt; ordinary scaffolds have no
context memory, no orchestration, no state, and no quality signal. NXTG-Forge
adds AI-native intelligence to all four.

## The 3-repo workspace (real, not a monorepo)

```
forge-ui/            React 19 + Vite dashboard (:5050)
forge-orchestrator/  Rust CLI + MCP server — binary: `forge`
forge-plugin/        Claude Code plugin (commands/agents/skills/hooks) — this repo
```

Integration is **MCP-only**; there are no cross-repo code imports.

## Core concepts (at a glance)

1. **Project Specification** — natural-language build description. `forge plan
   --generate` reads `SPEC.md` (or `PRD.md`/`REQUIREMENTS.md`/`README.md`).
2. **Agent Orchestration** — work split across specialized roles (Lead
   Architect, Backend Master, CLI Artisan, Platform Builder, Integration
   Specialist, QA Sentinel), each backed by an `agent-*` sibling skill.
3. **State Management** — persisted to **`.forge/state.json`** with an
   append-only audit log at **`.forge/events.jsonl`**.
4. **Clean Architecture** — Domain → Application → Infrastructure → Interface,
   dependencies pointing inward only.
5. **Drift / Gap Analysis** — health + gap signals via MCP tools
   (`forge_get_health`, `forge_check_drift`, `forge_get_governance_health`).
6. **MCP Integration** — plugin registers governance-mcp (Node) +
   orchestrator-mcp (Rust); semgrep-mcp optional.

Full detail: [reference/concepts.md](reference/concepts.md).

## The real `forge` CLI surface

Verbs in the shipped Rust binary, forge 1.10.0 (`forge --help` lists them):

```
init · plan · task · status · run · start · sync · mcp · dashboard · doctor · pod · verify · uat · ship · allow · config · uninstall
```

Worked lifecycle:

```bash
forge init --name my-app # scaffold + create .forge/state.json
# author SPEC.md
forge plan --generate    # spec → task plan
forge run                # agents execute planned tasks; read-only until the user lets them write
forge verify             # make V-xxx tasks that check the finished build tasks
forge run                # execute them
forge doctor             # health verdict: quality gates, release debt, drift
forge ship --dry-run     # preview: suggested SemVer bump + CHANGELOG entry
```

`forge run`, `forge start` and `forge dashboard` ask once per project before they start anything there (`dashboard --watch`
starts nothing). When forge says that a project is not allowed, show that to the user. Never run `forge allow` yourself: that
yes is the user's.

**The agents start read-only.** Until the user changes it, forge starts Claude Code, Codex and `agy` with the permissions `safe`:
they cannot write files or run commands, and a task can still end as completed, with no file (forge 1.10.0). Before a first
`forge run` or `forge start`, tell the user this and the command, `forge config claude.permissions yolo` (also `codex.`, `gemini.`).
**Do not run it yourself**: it lets that agent write and run commands without asking, so the yes is the user's. After a run, look
whether the files are there.

Full workflows: [reference/workflows.md](reference/workflows.md).

## Gotchas

- **Retired Python-prototype commands.** Older docs (and prior versions of this
  skill) show `forge spec generate`, `forge generate`, `forge recovery`, `forge
  health`, `forge gap-analysis`, `forge checkpoint`. **None exist in the shipped
  binary.** Use the real verbs above; look in `forge --help`
  before quoting any `forge` subcommand.
- **State path is `.forge/state.json`, NOT `.claude/state.json`.** The
  orchestrator's `StateManager` (`src/core/state.rs`) owns `.forge/`. `.claude/`
  holds Claude Code assets (governance.json, skills, hooks) — a different store.
- **Health/gap is an MCP surface, not a CLI verb.** There is no `forge
  gap-analysis`. Gap and drift signals arrive through MCP tools; the closest CLI
  verb is `forge doctor`.
- **`forge ship` needs a `CHANGELOG.md` to fully land.** If none exists it only
  prints the changelog instead of appending it (`src/cli/ship.rs`). Version-bump
  suggestion is derived from `.forge/events.jsonl`, so an empty event log yields
  a weak suggestion.
- **Concept role ≠ literal agent file name.** "Backend Master" the concept maps
  to the `agent-backend-master` skill / `builder`-family agent — don't quote the
  prose label as an invocable agent id.
- **Overlaps with `core-nxtg-forge`.** That sibling skill covers platform
  internals (agent system, governance, plugin architecture). This skill is the
  product/vision + concept layer. Route implementation-internals questions
  there; keep this one conceptual.

## Additional resources

- [reference/concepts.md](reference/concepts.md) — the six core concepts in
  depth, with the concept→sibling-skill agent map and state shapes.
- [reference/workflows.md](reference/workflows.md) — real-verb workflows
  (init/plan/run/verify/uat/ship) + the retired-command note.
- [reference/architecture-and-glossary.md](reference/architecture-and-glossary.md)
  — component map, workspace + per-project layout, value proposition, use cases,
  roadmap, glossary, and the living lessons-learned log.
