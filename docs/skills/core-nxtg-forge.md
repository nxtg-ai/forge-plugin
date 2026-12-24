# Core NXTG-Forge

> The reference for the Forge platform itself -- the `forge` commands, the slash commands, the state in `.forge/`, the MCP servers, the agents, and the hooks -- so that Claude works from what exists instead of guessing.

| | |
|---|---|
| **Level** | L1 Vibe Coder |
| **Category** | Core |

---

## What It Provides

This skill is the map of NXTG-Forge. It lists the real subcommands of the `forge` program, all 24 `/nxtg-forge:*` commands, the fields of `.forge/state.json`, the tools of the two Forge MCP servers, the 33 agents, and the hooks. It also says what does not exist: there is no `forge checkpoint` or `forge restore`, for example, because those are slash commands.

Without this skill, Claude tends to guess from names. It would look for state in `.claude/`, type a `forge` subcommand that was never built, or expect every `forge_*` tool to come from the same server.

## When It Activates

- When you work inside a project that uses Forge, or on Forge itself
- When you ask what a `forge` command or a `/nxtg-forge:*` command does
- When you ask how state, checkpoints or drift work, or which MCP tool to call
- When you want to know which agent fits a task

Skills load automatically based on context. The user does not invoke them -- they activate when relevant.

## The Knowledge Inside

### State Lives in `.forge/`

The orchestrator keeps the project's state in `.forge/state.json`: the tools it found, the task counts, the active file locks, the brain, and the current phase. That file is a cache that is quick to read. The full history is in `.forge/events.jsonl`, where entries are only ever added. The `forge` program writes both; `forge sync` brings the cache back in line with the task files. `.claude/` holds the settings of Claude Code and the files of the plugin, such as `.claude/governance.json`, and not the orchestrator's state.

### Checkpoints Are Slash Commands

`/nxtg-forge:checkpoint` writes down the commit, the branch and the governance state in `.claude/checkpoints/`. `/nxtg-forge:restore` shows what would change, puts the governance state back when you agree, and names the git commands for the code; it does not run them. Both come with the plugin and work without the `forge` program.

### Two MCP Servers, Two Health Tools

The plugin's own server is always there when Node.js is. The orchestrator's server needs the `forge` program. Both name their tools `forge_*`, and each has a health tool of its own: `forge_get_governance_health` in the plugin, `forge_get_health` in the orchestrator. The skill says which tool belongs to which server.

### Agents and Role Skills Are Different Things

The 33 agents, such as `planner` or `guardian`, can be started. The role skills, such as `agent-lead-architect` or `agent-backend-master`, are knowledge that Claude loads; they cannot be started.

## How to Leverage It

Ask about Forge in plain words. To pick up work after a break, start with the state and not with the memory of a chat.

### Example: Picking Up After a Break

```
User: "Continue where we left off on the authentication feature"

What happens: The skill points Claude to the recorded state: `forge status --events`
or /nxtg-forge:status, then .forge/state.json, then forge_check_drift to see
whether the work still follows the plan, and the list of checkpoints in case
something has to be brought back. Then the open task goes on.
```

Without the orchestrator, there is no `.forge/state.json`. Then `/nxtg-forge:status`, git and the checkpoints are the sources.

## Related Skills

| Skill | Relationship |
|-------|-------------|
| **architecture** | Code-structure guidance for the projects Forge manages |
| **testing** | Testing methodology behind the quality signals Forge reports |
| **claude-code-framework** | Platform capabilities that NXTG-Forge builds upon |

## Tips

- Save a checkpoint before a risky change, with a name that says what comes next.
- If `forge_get_tasks` returns nothing, check that the `forge` program is installed before you take the task board for empty.

---

*See also: [claude-code-framework](claude-code-framework.md) | [architecture](architecture.md)*
