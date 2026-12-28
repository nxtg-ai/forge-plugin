# CLAUDE.md — Forge Plugin

Claude Code plugin for AI-powered development governance. Pure markdown — no build step. Commands, agents, skills, and hooks are loaded by Claude Code at runtime.

## Quick Reference

```bash
# No build step. All content is markdown loaded by Claude Code.

# MCP server (no runtime dependencies; npm install is only for the tests)
cd plugins/nxtg-forge/servers/governance-mcp
node index.mjs

# Plugin lives at: plugins/nxtg-forge/
# Installed by Claude Code via: claude plugin marketplace add nxtg-ai/forge-plugin && claude plugin install nxtg-forge
```

## Plugin Structure

```
plugins/nxtg-forge/
├── .claude-plugin/
│   └── plugin.json           # Manifest (name, version, description)
├── .mcp.json                 # MCP server config (governance-mcp via stdio)
├── commands/                 # 24 slash commands (*.md)
├── agents/                   # 33 agent definitions (*.md)
├── skills/                   # 27 skill directories (*/SKILL.md)
├── hooks/                    # 16 hook scripts + 2 shared libraries (bash)
│   ├── hooks.json            # Hook trigger definitions
│   └── scripts/              # Hook scripts + shared libs (lib.sh, security-lib-json.sh)
└── servers/
    └── governance-mcp/       # Node.js MCP server (8 tools)
        ├── package.json      # @nxtg-forge/governance-mcp (version same as the plugin)
        ├── index.mjs         # ES module entry point + MCP wiring
        ├── tools.mjs         # Tool implementations
        └── start.sh          # Launcher (Node check, no install)
```

## Components

### 24 Slash Commands

| Category | Commands |
|----------|----------|
| **Governance** | `/nxtg-forge:init`, `/nxtg-forge:status`, `/nxtg-forge:status-enhanced`, `/nxtg-forge:gap-analysis`, `/nxtg-forge:compliance`, `/nxtg-forge:command-center`, `/nxtg-forge:ceo-loop`, `/nxtg-forge:ceo-loop-cancel`, `/nxtg-forge:task` |
| **Feature Dev** | `/nxtg-forge:feature`, `/nxtg-forge:spec`, `/nxtg-forge:agent-assign`, `/nxtg-forge:integrate` |
| **Quality** | `/nxtg-forge:test`, `/nxtg-forge:deploy`, `/nxtg-forge:optimize`, `/nxtg-forge:update` |
| **State** | `/nxtg-forge:checkpoint`, `/nxtg-forge:restore`, `/nxtg-forge:report` |
| **Docs** | `/nxtg-forge:docs-status`, `/nxtg-forge:docs-update`, `/nxtg-forge:docs-audit` |
| **Dashboard** | `/nxtg-forge:dashboard` |

**Format:** Markdown with YAML frontmatter (`description` field). Body contains structured instructions for Claude Code.

### 33 Agents

| Agent | Specialty | Model |
|-------|-----------|-------|
| `analytics` | Metrics tracking, data analysis, reporting | sonnet |
| `api` | API design, endpoint creation, API integration | sonnet |
| `builder` | Feature implementation with production-ready code and tests | sonnet |
| `nxtg-ceo-loop` | CEO Digital Twin for autonomous strategic decision-making | opus |
| `compliance` | Regulatory compliance, license auditing, policy enforcement | sonnet |
| `crucible-detective` | Test quality review (optional convenience) | sonnet |
| `database` | Schema design, migrations, query tuning | sonnet |
| `design-vanguard` | UI/UX design and frontend implementation | opus |
| `detective` | Project analysis, health checks, root cause diagnostics | sonnet |
| `devops` | Infrastructure, deployment, CI/CD, environment configuration | sonnet |
| `docs` | Technical documentation generation, updates, auditing | sonnet |
| `dx-engineer` | Developer experience evaluation, design, improvement | sonnet |
| `governance-verifier` | Automated verification for governance concerns flagged by hooks | sonnet |
| `growth-engine` | Growth strategy, go-to-market planning, SEO, content marketing | sonnet |
| `guardian` | Quality assurance, testing, security validation | sonnet |
| `incident-commander` | Production incident triage and resolution | opus |
| `integration` | Third-party services, APIs, external tool integration | sonnet |
| `learning` | Knowledge capture, session learning, recommendations | sonnet |
| `master-architect` | Software architecture, system design, code review | opus |
| `oracle` | Proactive Governance Sentinel for autonomous development | sonnet |
| `orchestrator` | Multi-agent orchestration (NXTG-Forge 2.0) | opus |
| `performance` | Performance optimization, profiling, bundle analysis | sonnet |
| `planner` | Strategic feature planning, architecture design, task breakdown | opus |
| `product-strategist` | Product strategy, market positioning, feature prioritization | opus |
| `qa-sentinel` | Test strategy and quality architecture | sonnet |
| `refactor` | Code restructuring, simplification, DRY | sonnet |
| `release-sentinel` | Documentation auditing, synchronization, releases | opus |
| `revenue-architect` | Pricing strategy, monetization design, Stripe integration | opus |
| `scout` | Competitive intelligence, market analysis, strategic positioning | sonnet |
| `security` | Dedicated security scanning, vulnerability assessment | sonnet |
| `testing` | Test generation, coverage analysis, test infrastructure | sonnet |
| `ui` | UI component development, styling, frontend architecture | sonnet |
| `wordsmith` | Content writing, rewriting, quality review | sonnet |

**Format:** Markdown with YAML frontmatter (`name`, `description`, `model`, `color`, `tools`). Body is the agent's system prompt.

### 27 Skills

| Category | Skills |
|----------|--------|
| **Platform** | core-nxtg-forge, domain-knowledge |
| **Domain** | architecture, coding-standards, documentation, owasp-security, testing |
| **Frameworks** | claude-code-framework, codex-framework, gemini-framework |
| **Workflow** | dev-environment-patterns, git-workflow, runtime-validation, parallel-execution |
| **Performance** | optimization, browser-debugging |
| **Governance** | ceo-loop, crucible-audit, verify-governance |
| **Knowledge** | skill-development |
| **Agent Roles** | agent-lead-architect, agent-backend-master, agent-cli-artisan, agent-platform-builder, agent-qa-sentinel, agent-development, agent-integration-specialist |

**Format:** `SKILL.md` with YAML frontmatter (`name`, `description`, plus best-practice fields: `when_to_use`, `allowed-tools`, `disable-model-invocation`, `user-invocable`). Oversized skills split detail into `reference/*.md` (progressive disclosure). Body is contextual knowledge auto-loaded when relevant.

### 16 Hook Scripts

| Trigger | Script | Purpose |
|---------|--------|---------|
| **PreToolUse (Bash/PowerShell)** | `security-command-guard.sh` | **BLOCKS** dangerous commands: `rm -rf /`, `chmod 777`, `curl\|sh`, fork bombs, force push to main |
| **PreToolUse (Read/Grep/Write/Edit/NotebookEdit)** | `security-secret-shield.sh` | **BLOCKS** access to `.env`, `*.pem`, `*.key`, credentials, `~/.ssh/` |
| **PreToolUse (Write/Edit/NotebookEdit)** | `security-injection-guard.sh` | **BLOCKS** `eval()`, `os.system()`, `subprocess(shell=True)`, `child_process.exec()` |
| **PreToolUse (Write/Edit/NotebookEdit)** | `security-sql-guard.sh` | **BLOCKS** string concatenation with SQL keywords (CWE-89) |
| PreToolUse (Write/Edit/NotebookEdit) | `agent-writes.sh` | Refuses a `Write` of a whole file that another agent of the session wrote; that agent uses `Edit` |
| **PreToolUse / UserPromptSubmit / Stop** | `task-enforce.sh` | Enforced task lifecycle (`guard` / `auto` / `gate`) when a Forge task is active |
| UserPromptSubmit | `pre-task.sh` | Sync governance state, initialize context |
| Stop | `ceo-loop-stop.sh` | Keep ORBIT loop alive across iterations when CEO-LOOP is active |
| Stop | `post-task.sh` | Quality checks on completed work |
| Stop | `audit-root-cleanliness.sh` | Flag unnecessary root files |
| Stop | `smoke-test-reminder.sh` | Remind to test after server/test changes |
| Stop | `required-output.sh` | Gate `/nxtg-forge:status`, `/nxtg-forge:gap-analysis`, `/nxtg-forge:feature` until required output is present |
| PostToolUse (Write) | `enforce-file-placement.sh` | Note to Claude: a new report or summary in the project root |
| PostToolUse (Write/Edit/NotebookEdit) | `governance-check.sh` | Note to Claude: added `as any` casts and fixed localhost addresses |
| PostToolUse (AskUserQuestion) | `secret-rules-answer.sh` | Writes the deny rules for secret files after the user's yes to the question of `/nxtg-forge:init` |
| **PostToolUse (Write/Edit/NotebookEdit)** | `security-semgrep-scan.sh` | Note to Claude: Semgrep findings in the added lines, when Semgrep is installed |

PreToolUse security hooks are **BLOCKING** (exit 2 = deny tool call). Enforcement/loop hooks (`task-enforce.sh`, `ceo-loop-stop.sh`, `required-output.sh`) block only when active; all other hooks are **advisory** (non-blocking).

#### Hook Environment Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `FORGE_QUIET_HOOKS=1` | off | Suppresses all `[Info]` and `[Success]` output from every hook, and the notes of the three PostToolUse hooks. Set it in autonomous loops to eliminate per-prompt noise. Actionable `[Warning]`/`[Error]` messages still emit. |
| `FORGE_HOOK_VERBOSE=1` | off | Enables diagnostic brackets (`Pre-task hook triggered`, `Pre-task checks complete`) that are hidden by default. Use when debugging hook behavior. |

**Uncommitted-changes advisory thresholds** (`pre-task.sh`):
- Fires only when: **>10 dirty files** OR **any tracked modified file is >30 min old**
- Below both thresholds the working tree is treated as transient sync noise and the advisory is suppressed.

## MCP Server (Plugin-Side)

The plugin includes its own Node.js MCP server (8 tools) separate from forge-orchestrator's Rust MCP server (12 tools):

| Tool | Purpose |
|------|---------|
| `forge_get_governance_health` | Health score (0-100, A-F grade) |
| `forge_get_governance_state` | Read `.claude/governance.json` |
| `forge_get_git_status` | Branch, commits, clean status |
| `forge_get_code_metrics` | Lines, files, deps, test ratio |
| `forge_run_tests` | Auto-detect runner (vitest/jest/pytest/unittest/cargo test/go test) |
| `forge_list_checkpoints` | Saved governance snapshots |
| `forge_security_scan` | Secrets, eval/exec, npm audit |
| `forge_open_dashboard` | Generate + launch HTML dashboard |

**Note:** These tools overlap conceptually with forge-orchestrator's MCP tools but run independently. The plugin's MCP server is lighter-weight and works without forge-orchestrator installed.

## Cross-Repo Integration

```
forge-plugin (this repo)    ──stdio MCP──►  forge-orchestrator (12 tools)
forge-ui (http://localhost:5050) runs separately; the plugin does not spawn it
```

- **forge-orchestrator** (`../forge-orchestrator/`): Rust CLI + MCP server. This plugin calls its 12 MCP tools via stdio for task management, knowledge capture, drift detection. The orchestrator runs independently as a binary.
- **forge-ui** (`../forge-ui/`): React dashboard + Infinity Terminal. It runs from its own repo and requires sign-in since v3.4.1. `/nxtg-forge:dashboard` does NOT open it: that command writes a static HTML snapshot and needs no server.
- **MCP is the only integration layer.** No direct imports or shared code between repos.

### Three MCP Servers

| Server | Location | Runtime | Tools | Use Case |
|--------|----------|---------|-------|----------|
| **Orchestrator MCP** | forge-orchestrator | Rust (stdio) | 12 task/knowledge tools | Multi-agent task orchestration |
| **Plugin MCP** | forge-plugin | Node.js (stdio) | 8 governance tools | Project health, metrics, dashboard |
| **Semgrep MCP** | pip/uvx | Python (stdio) | SAST scanning tools | Static analysis via Semgrep |

All three run as stdio MCP servers. Claude Code connects to all simultaneously. Orchestrator-mcp requires `forge` binary; semgrep-mcp requires `pip install semgrep-mcp` or `uvx`. Both degrade gracefully if not installed.

**The Lego Snap (N-12):** As of v3.5.1, the plugin's `.mcp.json` registers BOTH MCP servers. When Claude Code loads the plugin, it automatically connects to:
1. `governance-mcp` — always available (Node.js, ships with plugin)
2. `orchestrator-mcp` — available when `forge` binary is installed (Rust, from forge-orchestrator)

Commands and agents are wired to call orchestrator MCP tools (`forge_get_tasks`, `forge_claim_task`, `forge_complete_task`, `forge_get_state`, `forge_get_plan`, `forge_capture_knowledge`, `forge_get_knowledge`, `forge_check_drift`, `forge_get_health`, `forge_get_events`, `forge_create_task`, `forge_set_project`) and gracefully fall back if the orchestrator is not running.

## File Format Conventions

### Commands (`*.md (slash commands)`)
```markdown
---
description: "Short description shown in /help"
---
# Command Title
Instructions for Claude Code to execute...
```

### Agents (`*.md`)
```markdown
---
name: forge-agent-name
description: |
  When to use this agent...
  <example>...</example>
model: sonnet
color: cyan
tools: Glob, Grep, Read, Write, Edit, Bash, TodoWrite
---
# Agent System Prompt
Detailed personality and instructions...
```

### Skills (`SKILL.md`)
```markdown
---
name: Skill Name
description: When this skill is relevant...
---
# Skill Content
Contextual knowledge, patterns, best practices...
```

## Common Mistakes

- Adding build steps (this is a pure markdown plugin — no compilation)
- Creating duplicate MCP tools that conflict with forge-orchestrator's tools
- Making hooks blocking (a new hook should be advisory/non-blocking unless it is a security guard or an enforcement gate)
- Referencing absolute paths in commands (use `${CLAUDE_PLUGIN_ROOT}` instead)
- Forgetting YAML frontmatter in commands/agents/skills (required for discovery)

## Key Dimensions

- **Version:** See `plugins/nxtg-forge/.claude-plugin/plugin.json`
- **Components:** 24 commands, 33 agents, 27 skills, 29 hook registrations across 16 hook scripts, 8 MCP tools
- **MCP Servers:** 3 (governance-mcp Node.js, orchestrator-mcp Rust, semgrep-mcp Python)
- **Security Hooks:** 4 PreToolUse guards (command, secret, injection, SQL) × {Write, Edit, NotebookEdit} + 1 PostToolUse Semgrep auto-scan × {Write, Edit, NotebookEdit}
- **Build:** None (pure markdown, auto-loaded by Claude Code)
- **Repo:** github.com/nxtg-ai/forge-plugin

## ASIF Governance

This project is part of NXTG-Forge (P-03) in the ASIF portfolio (Developer Tools vertical).

On every session (check BOTH your own NEXUS and the program NEXUS):
1. Read `.asif/NEXUS.md` (your own) — check for `## CoS Directives` section
1a. ALSO read `../.asif/NEXUS.md` (program-level) — check for directives targeting this repo
2. Execute any PENDING directives before other work (unless Asif overrides)
3. Write your response inline under each directive
4. Update initiative statuses in NEXUS if your work changes them
5. If you have questions for the CoS, add them under `## Team Questions` in NEXUS

## Team Voice

Our voice is `am_eric`. Speak via:
  ~/ASIF/scripts/cos-speak-remote --voice am_eric "text"
Use on cycle exit, deliverable shipped, blocker, escalation.


## Release Protocol Enforcement (ASIF Standard, ADR-036)

This repo is currently NOT registered as a public-package distribution target, so the release-protocol gate skips on every push. Pre-push hook (Layer 1, `.git/hooks/pre-push`) and daily drift workflow (Layer 2) are installed and benign.

If this repo later publishes to a registry (npm, PyPI, crates.io, GitHub Packages, etc.), add `.asif-ci` at the repo root:

```
release_protocol_enabled: true
release_protocol_manifest: <path-to-published-manifest>
```

Then on each version bump in that manifest:
1. **Tag**: `git tag vX.Y.Z && git push origin vX.Y.Z`
2. **GH Release**: `gh release create vX.Y.Z --notes-from-tag`
3. **Publish**: `<registry-specific publish command>`
4. **CHANGELOG**: roll `[Unreleased]` → `[vX.Y.Z] — YYYY-MM-DD` in CHANGELOG.md
5. **Docs**: update any pinned version references in README.md / docs

The daily drift workflow then reports a missing tag or release.

**Bypass (EMERGENCY ONLY)**: `git push --no-verify` — and document the bypass in NEXUS or HANDOFF.
## Dx3 Brain Integration
On every session start, recall relevant context from Dx3 before starting work:
- Use recall() to check for prior decisions, lessons, and patterns related to your current task
- After shipping work, use remember() to store what you learned
- The brain at dx3-cognitive MCP has context from ALL projects — use it

This is how the portfolio compounds intelligence. Your work benefits from every other team's learning.

<!-- ASIF:TEAM-ALIGNMENT-WIRING:START -->
## ASIF Alignment Wiring

@~/ASIF/standards/claude-team-alignment-wiring.md

- Team alignment id: `forge-plugin` (this pane's lane; it must match `.claude/settings.json` `ALIGNMENT_AGENT`, or the dx3 key helper refuses).
- Cross-team room: `/alignment`, written through `~/ASIF/scripts/alignment-say`.
- If an `[ALIGNMENT ...]` message appears, respond through `alignment-say`; do not answer only in this private TUI.
- Deterministic state first: typed Dx3/asifctl, `.asif/NEXUS.md`, git/tests/runtime probes. Prose is backup and local steering only.
<!-- ASIF:TEAM-ALIGNMENT-WIRING:END -->
