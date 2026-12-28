---
description: "Activate forge command center with orchestrator"
disable-model-invocation: true
---

# NXTG-Forge Command Center

You are activating the **NXTG-Forge Command Center** - the canonical 4-option menu that provides intelligent project orchestration.

## Pre-flight Check

Before showing the menu, quickly verify forge is set up:
1. Check that `.claude/governance.json` or `.forge/governance.json` exists (Read tool). Either one means Forge is set up: `/nxtg-forge:init` writes the first, `forge init` the second.
2. Check NXTG-Forge plugin is loaded (commands are available -- if this command is running, the plugin is active)
3. Check git is initialized (`git rev-parse --is-inside-work-tree`)
4. Check orchestrator connection: call `forge_get_state` — if it returns data, the Rust orchestrator is connected. Show "Orchestrator: CONNECTED (v{version})" or "Orchestrator: NOT CONNECTED (run `forge mcp` to enable)"

If neither governance.json exists, suggest: "Run `/nxtg-forge:init` first to set up NXTG-Forge."

## Display Command Center

Present this menu to the user:

```
NXTG-FORGE COMMAND CENTER
===========================

What shall we accomplish today?

  1. Continue / Resume
     Pick up where we left off - restore context, show pending work

  2. Review & Plan Features
     Design and plan new work, create feature specs

  3. Soundboard
     Discuss strategy, get recommendations, explore options

  4. Health Check
     Review code quality, test coverage, security, and project metrics

Enter choice (1-4) or describe what you need:
```

Use `AskUserQuestion` to get the user's choice with these 4 options.

## Handle Each Option

### Option 1: Continue / Resume

Gather and display context from BOTH local state and orchestrator:
1. Read `.claude/governance.json` for current directive and workstreams
2. Run `git log --oneline -10` for recent activity
3. Run `git status --porcelain` for uncommitted work
4. Check `.claude/checkpoints/` for saved states
5. Read any TODO items from governance sentinel log
6. Call `forge_get_tasks` to get orchestrator task board (pending, in-progress, blocked)
7. Call `forge_get_plan` to get master plan and current phase
8. Call `forge_check_drift` to compare completed tasks with `SPEC.md`

Present:
```
CONTEXT RESTORED
=================
Branch: {branch}
Last commit: {hash} {message} ({time})
Uncommitted: {count} files

Current directive: {directive}
Active workstreams: {count}

ORCHESTRATOR TASK BOARD
  Pending:     {list of pending tasks from forge_get_tasks}
  In Progress: {list of in-progress tasks}
  Blocked:     {list of blocked tasks}
  Drift:       {aligned / drifting / not measured (`vision_alignment` is null) — from forge_check_drift}

Pending work:
  - {task from governance}
  - {task from orchestrator}
  - {uncommitted changes description}

What would you like to work on?
```

### Option 2: Review & Plan Features

1. Ask user what feature they want to plan (using AskUserQuestion)
2. Call `forge_get_plan` to see existing master plan and task decomposition
3. Call `forge_get_tasks` to see current task board and what's already planned
4. Analyze current codebase structure for context
5. Generate a feature spec with:
   - Requirements
   - Files to create/modify
   - Test plan
   - Estimated complexity
6. Create `.claude/plans/` directory if it doesn't exist: `mkdir -p .claude/plans`
7. Save spec to `.claude/plans/{feature-name}.md`
8. Call `forge_capture_knowledge` to record the feature decision (category: "decisions")
9. Ask if user wants to start implementation

### Option 3: Soundboard

Enter open discussion mode:
1. Gather project context (git status, governance, recent activity)
2. Present current state summary
3. Ask what the user wants to discuss
4. Provide strategic recommendations based on:
   - Current codebase state
   - Test coverage gaps
   - Architecture patterns
   - Technical debt indicators

### Option 4: Health Check

Run comprehensive health analysis:
1. Execute `/nxtg-forge:gap-analysis` logic
2. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/project-tests.mjs"`: it names the test command and the type check of this project. Run the tests for test status
3. Run the type check for type safety
4. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" audit` for security
5. Analyze code quality metrics

If a tool is not installed, or there is no type check, say so. Do not fetch it with `npx`, which asks the registry that the project names.

Present dashboard:
```
PROJECT HEALTH DASHBOARD
=========================
Tests:     {pass}/{total} ({pct}%)
Types:     {OK or errors}
Security:  {vulns} vulnerabilities
Coverage:  {file_pct}% file coverage
Quality:   {as_any_count} type casts, {console_count} console.logs

Overall: {HEALTHY / NEEDS ATTENTION / CRITICAL}

Recommendations:
  1. {top recommendation}
  2. {second recommendation}
  3. {third recommendation}
```

## Natural Language Handling

If the user types free text instead of 1-4, map to the closest option:
- "Let's keep going" / "continue" / "resume" -> Option 1
- "plan" / "feature" / "design" / "build" -> Option 2
- "discuss" / "think" / "advice" / "strategy" -> Option 3
- "health" / "quality" / "metrics" / "how are we doing" -> Option 4

## After Completion

After handling any option, offer to return to the command center:
```
Return to command center? (/nxtg-forge:command-center)
```
