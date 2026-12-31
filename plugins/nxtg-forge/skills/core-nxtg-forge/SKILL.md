---
name: Core NXTG-Forge
description: >
  Ground truth for the NXTG-Forge platform — the real forge CLI subcommands, the /nxtg-forge:*
  slash commands, the .forge/state.json + events.jsonl model, both MCP servers (Rust
  orchestrator + Node governance), the agent roster, and the security hooks. Use when working
  inside or on NXTG-Forge (the forge-plugin, forge-orchestrator, or forge-ui repos), when a
  user asks "what does forge <x> do", how state/checkpoints/drift work, which MCP tool to call,
  which agent to invoke, or when a task references `forge init/plan/run/status`, `/nxtg-forge:...`,
  `.forge/`, governance health, or the two forge MCP servers.
when_to_use: >
  Triggers: "forge init / plan / run / status / start / verify / ship", "/nxtg-forge:...",
  ".forge/state.json", "forge_get_state / forge_check_drift / forge_get_health",
  "governance-mcp vs orchestrator-mcp", "which forge agent", "how do checkpoints work",
  "forge governance score", "NXTG-Forge architecture".
user-invocable: false
allowed-tools: Read, Grep, Glob, Bash(forge *), Bash(git *)
---

# NXTG-Forge — Platform Ground Truth

NXTG-Forge is a governance-native AI development system with three independent repos wired only
through MCP (no shared code). This skill is the authoritative map; verify against source before
asserting behavior, because earlier docs invented CLI that never shipped (see Gotchas).

| Repo | What it is | Integration |
|------|-----------|-------------|
| `forge-orchestrator` | Rust binary `forge` (CLI + stdio MCP server) | orchestrator-mcp (Rust) |
| `forge-plugin` | Pure-markdown Claude Code plugin — commands, agents, skills, hooks + a Node MCP server | governance-mcp (Node) |
| `forge-ui` | Vite 7 + React 19 dashboard on :5050; sign-in required since v3.4.1 | runs from its own repo (`npm run dev`), not spawned by the plugin. `/nxtg-forge:dashboard` is a separate static HTML snapshot that needs no server |

## The `forge` CLI (forge-orchestrator binary)

These are the ONLY real subcommands of forge 1.10.0 (`forge --help` lists them):

```bash
forge init [--name N]  # Initialize .forge/, detect AI tools on PATH, write state.json
forge plan             # Show the plan
forge plan --generate  # Generate the plan and its tasks from SPEC.md; a second time adds what is new (up to 1.9.1: every task again)
forge status [--events N]  # Task board / project state (zero-context-friendly recovery view)
forge allow [--remove] # The user's yes to a project, before forge starts anything there (see below)
forge run              # Execute planned tasks headlessly (read-only agents, see below). Exit code 0 no error, 1 failed, 3 left to somebody else
forge start            # Run all tasks, claimed and completed automatically
forge task files <TASK> [FILE...]  # Name the files a task works on; without files: show them (1.10.0)
forge verify           # Make V-xxx tasks that check the finished build tasks; it checks nothing itself
forge uat [finding]    # Record/inspect UAT findings
forge sync             # Sync state with disk, update forge's task list in CLAUDE.md, AGENTS.md, ANTIGRAVITY.md
forge sync --give-back <TASK>    # Free a task that an agent claimed through MCP and will not finish
forge mcp              # Start the stdio MCP server (JSON-RPC 2.0). No subcommands.
forge dashboard        # Launch the TUI (ratatui) dashboard; --watch only shows, it starts nothing
forge doctor           # Health verdict: quality, release debt, drift, in one exit code
forge pod <verb>       # tmux pods of several agents (Unix)
forge ship [--auto] [--dry-run]  # Changelog entry, suggested version bump, archive and clean up the tasks
forge config <key> [value]       # Read/write config
forge uninstall [--force]
```

**A project has to be allowed (forge 1.8.9 and later).** A project carries its own tasks, settings and test script, so
`forge run`, `forge start` and `forge dashboard` ask once per project before they start anything there. Without a terminal
forge cannot ask, and starts no task and no check. A project made with `forge init` in 1.8.9 or later is allowed from the start.
**When forge says that a project is not allowed, show that to the user and stop. Never run `forge allow` yourself**, and do
not answer the question for them: the yes is the user's, after they have looked at the project.

**The agents start read-only.** Until the user changes it, forge starts Claude Code, Codex and `agy` with the permissions `safe`:
they cannot write files or run commands, and a task can still end as completed, with no file (forge 1.10.0). Before a first
`forge run` or `forge start`, tell the user this and the command, `forge config claude.permissions yolo` (also `codex.`, `gemini.`).
**Do not run it yourself**: it lets that agent write and run commands without asking, so the yes is the user's. After a run, look
whether the files are there.

There is **no** `forge checkpoint`, `forge restore`, `forge recovery`, `forge feature`,
`forge health`, `forge gap-analysis`, `forge quality`, `forge generate`, or `forge spec`
binary subcommand. Those verbs exist only as `/nxtg-forge:*` slash commands (below).

## `/nxtg-forge:*` Slash Commands (forge-plugin, 24 total)

Loaded by Claude Code from `commands/*.md`. Invoke as `/nxtg-forge:<name>`. Each is a markdown
prompt with `disable-model-invocation: true` (won't auto-fire; user must type it).

| Group | Commands |
|-------|----------|
| Governance | `/nxtg-forge:init` `/nxtg-forge:status` `/nxtg-forge:status-enhanced` `/nxtg-forge:gap-analysis` `/nxtg-forge:compliance` `/nxtg-forge:command-center` |
| Feature dev | `/nxtg-forge:feature` `/nxtg-forge:spec` `/nxtg-forge:agent-assign` `/nxtg-forge:integrate` |
| Quality | `/nxtg-forge:test` `/nxtg-forge:deploy` `/nxtg-forge:optimize` `/nxtg-forge:update` |
| State | `/nxtg-forge:checkpoint` `/nxtg-forge:restore` `/nxtg-forge:report` |
| Docs | `/nxtg-forge:docs-status` `/nxtg-forge:docs-update` `/nxtg-forge:docs-audit` |
| Loop | `/nxtg-forge:ceo-loop` `/nxtg-forge:ceo-loop-cancel` |
| Enforced task | `/nxtg-forge:task` |
| Dashboard | `/nxtg-forge:dashboard` |

`/nxtg-forge:checkpoint` args: `[save|restore|list] [name]`. `/nxtg-forge:status` args: `[--json] [--verbose]`.

## State Model — `.forge/state.json`

State lives in **`.forge/`** (NOT `.claude/`). Written/read by `StateManager`
(`forge-orchestrator/src/core/state.rs`). Real `ForgeState` fields:

```jsonc
{
  "version": "…",                 // schema version
  "project_name": "my-app",
  "created_at": "…", "updated_at": "…",  // updated_at bumps on every write
  "tools": [ { "name": "claude", "agent_type": "…", "version": "…",
              "path": "/usr/…", "available": true } ],  // AI CLIs found on PATH
  "brain": { "provider": "rule-based", "model": null },  // or "openai" + model
  "task_summary": { … },          // cached counts by status
  "active_locks": { "<taskId>": { … } },  // files that a running task names; every way to start a
                                           // task checks them. A task that names none runs without the check
  "agent_auth": {}, "agent_permissions": {},  // "subscription"|"api" / "safe"|"yolo"
  "git": {}, "scheduler": {},
  "dashboard_mode": "piped",      // or "pty" (Stargate)
  "current_phase": "build"        // "build"|"verify"|"complete", optional
}
```

`state.json` is a **fast-read cache**; the append-only **`.forge/events.jsonl`** is the audit
trail of truth (`src/core/event.rs`). `forge sync` reconciles the cache from task files on disk.

## MCP Servers — Two of them, both prefix tools `forge_*`

Claude Code connects to both simultaneously (`.mcp.json`). They overlap conceptually but run
independently. **Do not assume a `forge_*` tool comes from one server.** The health tools are the
classic trap: the two servers each expose a health tool with a **different name** —
`forge_get_health` (orchestrator, Rust, L2) and `forge_get_governance_health` (governance-mcp,
Node, always available). The Node server has no tool by that name.

**orchestrator-mcp** (Rust, from `forge` binary — degrades gracefully if `forge` not installed):
`forge_get_tasks`, `forge_claim_task`, `forge_complete_task`, `forge_create_task`, `forge_get_state`,
`forge_get_plan`, `forge_get_events`, `forge_capture_knowledge`, `forge_get_knowledge`,
`forge_check_drift`, `forge_get_health`, `forge_set_project`.

**governance-mcp** (Node, ships with the plugin — always available, `servers/governance-mcp/index.mjs`):
`forge_get_governance_health`, `forge_get_governance_state`, `forge_get_git_status`,
`forge_get_code_metrics`, `forge_run_tests`, `forge_list_checkpoints`, `forge_security_scan`,
`forge_open_dashboard`.

Checkpoints and drift are the recovery backbone: `forge_check_drift` (orchestrator) detects
divergence from plan; `forge_list_checkpoints` (governance) enumerates saved snapshots.

## Agents (forge-plugin, 33 in `agents/*.md`)

Two distinct sets — do not conflate them:

- **Plugin agents** (`agents/*.md`, invoked via the Task tool / auto-delegation): `planner`,
  `builder`, `guardian`, `security`, `testing`, `performance`, `orchestrator` (opus), `detective`,
  `refactor`, `devops`, `api`, `database`, `ui`, `docs`, `analytics`, `compliance`, `integration`,
  `learning`, `release-sentinel` (opus), `governance-verifier`, `oracle`, `ceo-loop` (opus),
  `crucible-detective`, plus strategy/growth roles (`product-strategist`, `revenue-architect`,
  `growth-engine`, `scout`, `master-architect`, `design-vanguard`, `wordsmith`,
  `incident-commander`, `dx-engineer`, `qa-sentinel`). Most are `sonnet`; orchestrators are `opus`.
- **Agent-role knowledge skills** (`skills/agent-*`): `agent-lead-architect`, `agent-backend-master`,
  `agent-cli-artisan`, `agent-platform-builder`, `agent-integration-specialist`, `agent-qa-sentinel`,
  `agent-development`. These are the "Lead Architect / Backend Master / …" personas — expertise
  loaded into context, NOT spawnable agents.

## Hooks (16 scripts, `hooks/scripts/`, wired in `hooks.json`)

- **PreToolUse security guards are BLOCKING** (exit 2 = deny): `security-command-guard`,
  `security-secret-shield`, `security-injection-guard`, `security-sql-guard`.
- **Blocking only while they have something to hold:** `task-enforce` (an enforced task is active), `ceo-loop-stop`
  (the CEO loop is running) and `required-output` (a report command still lacks required lines).
- Everything else is **advisory / non-blocking**: `pre-task` (UserPromptSubmit),
  `post-task`/`audit-root-cleanliness`/`smoke-test-reminder` (Stop),
  `enforce-file-placement`/`governance-check`/`security-semgrep-scan` (PostToolUse).
- `FORGE_QUIET_HOOKS=1` silences `[Info]`/`[Success]` and the notes of the three PostToolUse hooks; `FORGE_HOOK_VERBOSE=1` adds diagnostics.

## Governance Health

Two health tools, different servers: the orchestrator's `forge_get_health` returns a 0–100 score
across five governance dimensions incl. drift (see `forge-orchestrator/src/core/governance.rs`);
the plugin's `forge_get_governance_health` (Node, always available) returns its own 0–100 score +
A–F grade from git status, tests, code metrics, docs, and security (see
`servers/governance-mcp/tools.mjs` `getHealthScore`). Read the score, don't guess it — both are
deterministic.

## Worked example — resuming after an interruption ("zero-context recovery")

```text
Goal: pick up work after a cold start, no transcript.
1. forge status --events 20        # (or /nxtg-forge:status) → phase, task board, recent events
2. read .forge/state.json          # current_phase, task_summary, active_locks
3. forge_check_drift  (MCP)         # has reality diverged from the plan?
4. forge_list_checkpoints (MCP)     # newest snapshot to restore from if drifted
5. resume the in-progress task; update state via forge run / forge sync
```

The single source of truth is `.forge/state.json` + `.forge/events.jsonl` — read them first,
never reconstruct project state from memory.

## Gotchas

- **State path is `.forge/state.json`, not `.claude/state.json`.** Older docs (and the previous
  version of this skill) said `.claude/` — wrong. `.claude/` holds Claude Code config; `.forge/`
  holds orchestration state.
- **`forge checkpoint`/`restore`/`recovery`/`feature`/`health`/`gap-analysis`/`quality`/`generate`
  are NOT binary subcommands.** They only exist as `/nxtg-forge:*` slash commands (or MCP tools). Typing
  `forge checkpoint` at a shell fails. Use `/nxtg-forge:checkpoint` or `forge_list_checkpoints`.
- **Two MCP servers, both use the `forge_*` prefix, and both expose a health tool**
  (`forge_get_health` on Rust, `forge_get_governance_health` on Node). Name-matching a tool to a
  server is unreliable — orchestrator tools need the `forge` binary; governance tools always work.
- **orchestrator-mcp degrades silently if `forge` isn't on PATH.** If `forge_get_tasks` returns
  nothing, confirm the binary is installed before assuming an empty task board.
- **Plugin agents (`planner`, `builder`, …) ≠ agent-role skills (`agent-lead-architect`, …).**
  The "6 role" model in prose maps to the `skills/agent-*` personas, not to spawnable agents.
- **Few hooks may block:** the four security guards, and `task-enforce`, `ceo-loop-stop` and
  `required-output` while they are active. The others are advisory by design: never make them exit 2,
  because that wedges every prompt.
- **Brain provider matters.** `"rule-based"` is a free deterministic heuristic; `"openai"` needs an
  API key and a `model`. `forge plan`/`run` quality depends on which is configured in `brain`.
- **`updated_at` bumping is not evidence of correct state.** It only means a write happened; verify
  `task_summary`/`current_phase` reflect reality via `forge sync` before trusting the cache.

## Additional resources

- Repo-level maps: `forge-plugin/CLAUDE.md`, workspace `NXTG-Forge/CLAUDE.md`.
- CLI source: `forge-orchestrator/src/main.rs`, `src/cli/`, `src/core/{state,event,task,governance}.rs`.
- MCP source: `forge-orchestrator/src/mcp/tools.rs` (Rust), `forge-plugin/.../servers/governance-mcp/index.mjs` (Node).
- Agent role expertise: the `agent-lead-architect`, `agent-backend-master`, `agent-cli-artisan`,
  `agent-platform-builder`, `agent-integration-specialist`, `agent-qa-sentinel` skills.
