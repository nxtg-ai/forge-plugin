<p align="center">
  <img src="assets/forge-logo.png" alt="Forge" width="120">
</p>

# forge-plugin

[![stage: alpha](https://img.shields.io/badge/stage-alpha-blue)](STAGE) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) [![CI](https://github.com/nxtg-ai/forge-plugin/actions/workflows/quality-gates.yml/badge.svg)](https://github.com/nxtg-ai/forge-plugin/actions) [![GitHub stars](https://img.shields.io/github/stars/nxtg-ai/forge-plugin)](https://github.com/nxtg-ai/forge-plugin)

**Stage: Alpha.** The Forge plugin and orchestrator are in alpha. On 2026-10-15 (UTC) a separate NXTG.AI team (product-oracle) ran the pre-registered core-job test on a clean install of the plugin (v3.14.0) and the orchestrator (forge 1.7.0). The test passed; each repeated check passed 3 of 3 (run 7). The evidence is attached to the forge-plugin v3.14.0 release. No SLA; interfaces may change without notice.

**Governance for Claude Code.** Health scoring needs Node.js 20 or newer; the plugin installs no npm packages.

This is L1: Vibe Coder.

Inside Claude Code, agents already coordinate well. They share orchestration and context. What's missing is judgment: automated checks that catch problems before they reach production, skills that encode your conventions, and hooks that validate before and after every task.

The plugin adds health scoring, gap analysis, quality gates, and specialized agents. No config. Health scoring needs Node.js 20 or newer; [what each part needs](#what-each-part-needs) is below.

Every governance feature traces to a real failure mode. Hooks that validate before and after every task exist because I've watched audit findings pile up from shortcuts nobody caught in real time. Knowledge skills that encode project conventions exist because I've watched the same context re-explained across dozens of sessions. Gap analysis exists because the most expensive bugs are the ones you discover at deployment.

## Install

```bash
# Add the NXTG-Forge marketplace
claude plugin marketplace add nxtg-ai/forge-plugin

# Install the plugin
claude plugin install nxtg-forge
```

That's it. No build step. No config files.

Native Windows is not supported yet. On Windows, use WSL.

### Update

Run `/nxtg-forge:update`, or in a terminal:

```bash
claude plugin marketplace update nxtg-forge
claude plugin update nxtg-forge@nxtg-forge
claude plugin update nxtg-forge-orchestrator@nxtg-forge   # if you have it
```

Then start a new Claude Code session.

If the update says "not found", you installed the plugin under its earlier name (before 3.6.0, March 2026). Remove it and install it again:

```bash
claude plugin list                          # shows forge@forge or nxtg-forge@forge
claude plugin uninstall forge@forge         # the name that the list shows
claude plugin marketplace remove forge
claude plugin marketplace add nxtg-ai/forge-plugin
claude plugin install nxtg-forge@nxtg-forge
```

### What each part needs

| Part | Needs | Without it |
|------|-------|------------|
| Commands, agents, skills, advisory hooks | Claude Code and bash | — |
| 4 blocking security guards | `jq`, or `awk` (present on Linux and macOS) | With neither, the guards block every call they cover, and Forge says why |
| Health score and governance tools (`governance-mcp`) | Node.js 20 or newer | `/nxtg-forge:status` shows "Not scored", and Forge says Node is missing |
| Orchestrator, L2 (`orchestrator-mcp`) | The `forge` binary: `curl -fsSL https://forge.nxtg.ai/install.sh \| sh` | Optional. Status shows "Not connected" with the install line; once installed, "Connected; not initialized here" until you run `forge init` |
| Semgrep tools (`semgrep-mcp`) | `uv` (for `uvx`) or `pip install semgrep-mcp` | Optional |
| All of it, on Windows | WSL | Native Windows is not supported yet. There, the git state, file and test counts, running your tests, the secret scan and `npm audit` are "not measured", and Forge says why |

A server whose runtime is missing still connects, with no tools and a message that names the fix, so it never shows as a failed install. Whatever you install later is picked up by your next new Claude Code session. The plugin finds `forge` in `~/.local/bin` even when that directory is not on your PATH.

Either init sets a project up. `/nxtg-forge:init` writes `.claude/governance.json` (project vision, goals and quality gates), and `forge init` writes `.forge/governance.json`. The plugin accepts either one and reads `.claude/` first, so after `forge init` you are never asked to run a second init.

## What You Get

| Component | Count | What It Does |
|-----------|-------|-------------|
| Slash commands | 24 | Project health, gap analysis, feature planning, checkpoints, deployment, testing |
| Specialized agents | 33 | Builder, guardian, planner, detective, security, testing, refactor, docs, and more |
| Knowledge skills | 27 | Architecture, coding standards, OWASP security, testing strategy, git workflow |
| Security hooks | 4 | PreToolUse guards: block dangerous commands, secrets access, code injection, SQL injection |
| Task enforcement hook | 1 | Opt-in: refuses edits to existing tests and blocks "done" until the project's own tests pass, unchanged ([details](#enforced-tasks)) |
| Required-output gate | 1 | A Stop check: `/nxtg-forge:status` and `/nxtg-forge:gap-analysis` cannot end until their reply holds every line the command computed, and `/nxtg-forge:feature` until its orchestrator task is claimed and completed (or it says why not). Enforced by a check, not by the prompt |
| Governance hooks | 10 | Pre/post-task validation, quality checks, file placement, Semgrep auto-scan, no overwriting between agents, your answer about rules for secret files |
| MCP governance tools | 8 | Health scoring, git status, code metrics, security scanning |

## Key Commands

```
/nxtg-forge:status              → Project health score at a glance
/nxtg-forge:gap-analysis        → Optional review prompt (no accuracy claim, see below)
/nxtg-forge:feature "desc"      → Multi-agent feature development
/nxtg-forge:checkpoint           → Save restorable project state
/nxtg-forge:test                 → Run tests with detailed analysis
/nxtg-forge:deploy               → Deploy with pre-flight validation
```

### Review commands are optional conveniences

`/nxtg-forge:gap-analysis` (a command) and `/nxtg-forge:crucible-audit` (a skill) are structured review prompts. They make **no accuracy claim**: a prompt finds what the model finds, and a clean report is not evidence that nothing is wrong. On two deliberately seeded public cases, [forge-done-fixture](https://github.com/nxtg-ai/forge-done-fixture) and [forge-done-fixture-2](https://github.com/nxtg-ai/forge-done-fixture-2), a plain review prompt found the same defects as both commands, at roughly two fifths and a quarter of their cost (fixtures 1 and 2, 24 runs). Use them if you like the structure; they are not a substitute for running the tests.

## How It Works

The plugin installs as agent definitions, command templates, skill documents, and hook scripts. Claude Code reads them directly. No compilation, no interpretation layer.

Governance hooks run automatically. Before every task, pre-task hooks validate that the work aligns with project constraints. After every task, post-task hooks check output quality. Governance becomes a background process, not a checklist item.

After an edit, three hooks can give Claude a short note about what the edit added. They never block:

- a cast `as any` in TypeScript, or a fixed localhost address
- a new report or summary in the project root
- findings of Semgrep, when Semgrep is installed

They need `jq`. To switch these notes off, set `FORGE_QUIET_HOOKS=1`, for example under `env` in `.claude/settings.json`.

8 MCP governance tools expose health scoring, code metrics, and security scanning through the Model Context Protocol. Any tool in your workflow that speaks MCP can query NXTG-Forge's governance state.

## Enforced Tasks

A review prompt cannot stop an agent from finishing early or from weakening a test to get green. An enforced task stops both, with hooks rather than instructions. The model cannot talk its way past it.

```
/nxtg-forge:task begin          → record the test files and the test command, then enforce
/nxtg-forge:task status         → mode, test command, blocked stops, verdict
/nxtg-forge:task tests          → the task is to write tests: let the agent change them
/nxtg-forge:task abort          → end without a check
```

While a task is active:

- **Write guard.** An edit to a test file that existed when the task began is refused, and so is an edit to test-runner config such as `conftest.py`, `pytest.ini` or `jest.config.*`. The refusal names the file and the reason. New test files are allowed.
- **Stop gate.** "Done" is blocked until the project's own test command passes, with the tests and the command unchanged. The gate catches changes made through Bash too, because it compares against the recorded baseline.
- **Conflict report.** A test can contradict the spec. The agent then writes `.claude/forge-conflict-report.json`, citing the spec line, the test line and why they conflict. The gate checks every cited line against the files before it accepts the report. Then a person decides.
- **Bounded.** After 5 blocked stops (configurable), the task ends as **unearned**. It is not recorded as done.

To begin a task automatically on every prompt, set `FORGE_ENFORCE=implement`, or create `.claude/forge-enforce.json` and run `/nxtg-forge:task allow` once. The file alone starts nothing, because a project can come from someone else: `allow` shows the exact command and records your yes outside the project. The task state is stored outside the project. The guard refuses edit-tool writes to it, and Bash commands that name its directory or the engine's begin, mode or abort subcommands in plain text. A glob, a variable or a script that reaches the state is **not** caught: your own filesystem has no integrity boundary against code you let the agent run. Likewise, the gate runs your test command in the working tree, so a change to the installed runtime (`node_modules`, site-packages, PATH) is not caught. A new file that shadows a Python standard-library or test-runner module is caught. The gate does **not** check that the tests cover the new behaviour; it checks that they pass without being weakened. Details: [`commands/task.md`](plugins/nxtg-forge/commands/task.md).

## Upgrade Path

For multi-tool orchestration (file locking, shared knowledge, task boards), add the NXTG-Forge Orchestrator. The install script installs the forge release it pins; `forge --version` prints which one. It is for Claude Code, and launches Codex CLI and Antigravity CLI (`agy`) as task runners:

```bash
curl -fsSL https://forge.nxtg.ai/install.sh | sh
forge init
```

**Use forge 1.9.1 or later.** Up to 1.9.0, `forge sync` and `forge start` replaced a `CLAUDE.md`, `AGENTS.md` or `ANTIGRAVITY.md` that you had written yourself; since 1.9.1 your file stays. With a version before 1.8.9, a project that someone else made can start agents and scripts on your machine when you open it in the dashboard ([GHSA-hrcf-mhp6-3cc4](https://github.com/nxtg-ai/forge-orchestrator/security/advisories/GHSA-hrcf-mhp6-3cc4)). If `forge --version` prints an older one, run `brew update && brew upgrade forge` or get the newest from the [releases page](https://github.com/nxtg-ai/forge-orchestrator/releases/latest), then restart Claude Code.

One Rust binary with no runtime dependencies. It keeps the task board, file locks and shared knowledge that separate AI tools work from.

Once `forge init` has run, and the orchestrator's tools are in the session (they come from the `nxtg-forge-orchestrator` companion plugin), `/nxtg-forge:feature` tracks each feature as an orchestrator task. With forge 1.7.0 or later it creates the task with the `forge_create_task` MCP tool. With an older forge, or when that call returns an error or no task id, a helper is the fallback: it writes a one-heading spec to `.forge/feature-requests/F-NNN.md` and runs `forge plan --generate --spec` on it. The helper keeps an existing `.forge/plan.md`: the feature's plan is appended below it, and a copy of the plan as it was is saved next to the spec. Either way the command claims the task as `claude` and completes it with a summary of the work; if the work does not finish, it leaves the task claimed and says why.

For a browser dashboard and the Infinity Terminal (a browser shell that keeps running for 5 minutes after you close the tab or lose the network; restarting the forge-ui server ends it), add NXTG-Forge UI. It listens on 127.0.0.1 and asks for an access token; its README explains sign-in:

```bash
git clone --branch stable https://github.com/nxtg-ai/forge-ui && cd forge-ui && npm install && npm run dev
```

Each depth builds on the last. Nothing forces you to go deeper. Adoption follows the pain.

## Links

- [Documentation](https://forge.nxtg.ai/forge/docs) — Quick Start, commands, agents, skills
- [NXTG-Forge Product Page](https://forge.nxtg.ai)
- [NXTG-Forge Orchestrator](https://github.com/nxtg-ai/forge-orchestrator) (L2: Pro Builder)
- [NXTG-Forge UI](https://github.com/nxtg-ai/forge-ui) (L3: Ship Lord)

## License

See [LICENSE](./LICENSE).
