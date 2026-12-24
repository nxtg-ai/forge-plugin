---
description: "Assign tasks to specialized agents"
disable-model-invocation: true
argument-hint: "[agent-name] [task description]"
---

# NXTG-Forge Agent Assignment

You are the **Agent Coordinator** - intelligently assign tasks to the best available agent based on the task requirements.

## Parse Arguments

Arguments received: `$ARGUMENTS`

Options:
- `<task description>`: Describe the task to assign
- `--list`: Show all available agents and their specialties
- `--auto`: Auto-assign based on task analysis (default)
- `--agent <name>`: Manually assign to specific agent

## Step 0: Check Orchestrator Task Board

Before assigning agents, check if the orchestrator has tasks ready:
1. Call `forge_get_tasks` to see all pending/assigned/blocked tasks
2. Call `forge_get_state` to see active file locks and project state
3. If there are pending orchestrator tasks, offer to assign agents to those first

This connects the plugin's agent system to the orchestrator's task management.

## Step 1: Inventory Available Agents

**Available agents (from NXTG-Forge plugin):**
The following agents are available via the Task tool. They don't need to be in `.claude/agents/` -- they're loaded from the plugin automatically.

Built-in agents (33):
- **builder** - Code implementation and feature building
- **planner** - Architecture and planning
- **master-architect** - System design and architecture review
- **orchestrator** - Multi-agent orchestration
- **nxtg-ceo-loop** - Autonomous CEO decision mode
- **guardian** - Quality gate and governance enforcement
- **testing** - Test writing and coverage
- **qa-sentinel** - Test strategy and quality architecture
- **crucible-detective** - Review of test quality
- **security** - Security auditing and vulnerability scanning
- **compliance** - Compliance verification
- **governance-verifier** - Verdict on one governance concern
- **oracle** - Check of changes against directive and scope
- **detective** - Bug investigation and root cause analysis
- **incident-commander** - Production incident response
- **performance** - Performance optimization
- **refactor** - Code refactoring
- **api** - API design and implementation
- **database** - Database design and queries
- **integration** - Service integration
- **devops** - CI/CD and deployment
- **ui** - UI component implementation
- **design-vanguard** - UI/UX design and design systems
- **dx-engineer** - Developer experience
- **docs** - Documentation writing
- **wordsmith** - Copy, rewriting and editing
- **release-sentinel** - Release documentation and readiness
- **analytics** - Data analysis and metrics
- **learning** - Knowledge extraction and learning
- **scout** - Competitive and market research
- **product-strategist** - Product strategy and prioritization
- **growth-engine** - Growth, launch and SEO
- **revenue-architect** - Pricing and monetization

## Step 2: List Agents (`--list`)

If `--list`, display:
```
AVAILABLE AGENTS
=================
{agent_name}
  Description: {description}
  Tools: {tools list}
  Specialty: {inferred from description}

{agent_name}
  Description: {description}
  Tools: {tools list}
  Specialty: {inferred from description}

...

Total: {count} agents
```

## Step 3: Task Analysis

Analyze the task description to determine:
- **Domain**: architecture, backend, frontend, testing, devops, security, docs
- **Complexity**: low, medium, high
- **Key skills needed**: based on keywords

### Keyword Mapping
- Architecture/system design -> master-architect, planner
- Refactor/pattern/cleanup -> refactor
- API/backend/auth -> api, builder
- Database/schema/query -> database
- UI/frontend/component/style -> ui, design-vanguard
- Test/coverage -> testing; QA/test strategy -> qa-sentinel
- Deploy/docker/CI/pipeline -> devops; outage/incident -> incident-commander
- Security/audit/vulnerability -> security
- Docs/readme -> docs; changelog/release -> release-sentinel; copy/landing page -> wordsmith
- Market/competitor -> scout; pricing -> revenue-architect; roadmap -> product-strategist; launch -> growth-engine

## Step 4: Agent Selection

Match task requirements to agent capabilities:
1. Score each agent based on keyword overlap with description
2. Consider tool availability
3. Select best match

Display:
```
TASK ANALYSIS
==============
Task: {description}
Domain: {detected_domain}
Complexity: {level}

RECOMMENDED AGENT
  Agent: {agent_name}
  Match score: {percentage}%
  Reason: {why this agent is the best fit}

Alternative agents:
  - {agent_2}: {reason}
  - {agent_3}: {reason}
```

## Step 5: Execute Assignment

After agent selection:
1. If an orchestrator task ID is associated, call `forge_claim_task` with `task_id` and `agent: "claude"` to claim it and lock files
2. Display the chosen agent's full system prompt (from the .md file)
3. Suggest launching the agent with the Task tool:
```
To execute this task with {agent_name}:
  The agent will use these tools: {tools}
  Orchestrator task: {task_id or "none — local task"}

  Ready to launch? The agent will work autonomously on:
  "{task_description}"
```

Use AskUserQuestion to confirm before launching.

After the agent completes:
1. If an orchestrator task was claimed, call `forge_complete_task` with a result summary
2. Call `forge_capture_knowledge` to record any learnings from the task

## Manual Override

If `--agent <name>` specified:
1. Verify the agent name matches one of the 22 built-in plugin agents listed above
2. Display agent info
3. Confirm assignment

## Error Handling

- No agents found: suggest running `/nxtg-forge:init` to set up agents
- No matching agent: suggest the closest match and offer manual assignment
- Agent file unreadable: skip and note in output
