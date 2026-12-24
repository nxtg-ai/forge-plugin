# Agents Reference

> 33 autonomous AI specialists. Each one encodes deep domain expertise — security patterns, architecture principles, testing strategies, growth playbooks — so you get senior-level output without senior-level effort.

---

## How Agents Work

Agents are autonomous specialists that Claude Code delegates to when it recognizes a task matches an agent's expertise. You don't need to invoke them directly — Claude reads your prompt, picks the right agent, and routes your request.

But you *can* invoke them directly through commands like `/nxtg-forge:feature` (which orchestrates Planner → Builder → Testing → Guardian) or through the [/nxtg-forge:agent-assign](../commands/agent-assign.md) command.

```mermaid
graph TD
    subgraph "Core Workflow"
        P[Planner] -->|plan| B[Builder]
        B -->|code| T[Testing]
        T -->|tests| G[Guardian]
        O[Orchestrator] -.->|coordinates| P & B & T & G
    end
    subgraph "Domain Specialists"
        SEC[Security] & PERF[Performance] & API[API] & DB[Database] & UI[UI]
    end
    subgraph "Governance"
        DET[Detective] & COMP[Compliance] & RS[Release Sentinel] & CRUC[Crucible]
    end
    G -.->|spawns| SEC & T
    DET -.->|spawns| SEC & T & PERF
```

Every agent runs at **L1** (plugin only). Nine of them can do more at L2 (orchestrator): see [What Agents Gain at Each Level](#what-agents-gain-at-each-level).

---

## Agent Selection Guide

**"I want to build something"**
→ [Planner](planner.md) designs it, [Builder](builder.md) implements it, [Guardian](guardian.md) validates it

**"Something is broken"**
→ Is production down RIGHT NOW? → [Incident Commander](incident-commander.md) (triage, rollback, coordination)
→ Need to understand why something failed? → [Detective](detective.md) (root cause analysis, health diagnosis)
→ Tests are failing? → [Testing](testing.md) (flaky test diagnosis, coverage gaps)

**"Is my code good?"**
→ [Guardian](guardian.md) for pre-commit quality gates, [Security](security.md) for deep vulnerability audits, [Crucible Detective](crucible-detective.md) for test quality forensics

**"I need to launch this product"**
→ [Product Strategist](product-strategist.md) for positioning, [Growth Engine](growth-engine.md) for distribution, [Wordsmith](wordsmith.md) for copy

**"Make it faster / cleaner / better"**
→ [Performance](performance.md) for speed, [Refactor](refactor.md) for structure, [Master Architect](master-architect.md) for design

---

## Which Quality Agent Do I Use?

The most common confusion: Detective, Guardian, Security, and Compliance all touch "quality." Here's when to use each:

| Agent | Depth | Use When | What It Finds |
|-------|-------|----------|---------------|
| [Detective](detective.md) | Broad (5 dimensions) | Start of session, "what's the health of this project?" | Overview: test gaps, stale docs, architecture smells, security surface |
| [Guardian](guardian.md) | Medium (tests + types + lint + security) | Before committing or pushing code | Pre-ship gate: test failures, type errors, lint violations, basic security |
| [Security](security.md) | Deep (OWASP-focused) | Before a release, after auth changes, during security audits | Deep: CVEs, hardcoded secrets, auth flow weaknesses, injection vectors |
| [Compliance](compliance.md) | Focused (legal/regulatory) | Before release, after adding dependencies | Legal: license conflicts, GDPR violations, WCAG accessibility gaps |
| [Crucible Detective](crucible-detective.md) | Forensic (test quality only) | When tests pass but software doesn't work | Fraud: hollow assertions, coverage gaming, mock proliferation |

**The relationship:** Guardian spawns Security and Testing as parallel subagents during quality gates. Detective spawns Testing, Security, Docs, and Performance for health checks. They're a hierarchy, not competitors.

**Quick rule:** Daily work → Guardian. Pre-release → Security + Compliance. Project health → Detective. Test fraud suspicion → Crucible.

---

## All 33 Agents by Category

### Core Workflow

The engine that drives feature development. Plan → Build → Test → Ship.

| Agent | Model | One-Liner |
|-------|-------|-----------|
| [Planner](planner.md) | Opus | Decomposes features into architecture + task breakdown with dependencies and estimates |
| [Builder](builder.md) | Sonnet | Implements complete, tested code from plans with type safety |
| [Guardian](guardian.md) | Sonnet | Runs quality gates — tests, security, lint — before code ships |
| [Orchestrator](orchestrator.md) | Opus | The conductor. Coordinates all agents through the 4-option command center |

### Domain Specialists

Deep expertise in specific engineering domains. Each one knows the patterns, anti-patterns, and best practices of its field.

| Agent | Model | One-Liner |
|-------|-------|-----------|
| [Security](security.md) | Sonnet | OWASP Top 10, secrets detection, dependency scanning, CSP, auth review |
| [Testing](testing.md) | Sonnet | Test generation, coverage analysis, flaky test diagnosis, test infrastructure |
| [Performance](performance.md) | Sonnet | Profiling, bundle analysis, render optimization, memory leak detection |
| [API](api.md) | Sonnet | REST/GraphQL design, validation, middleware, OpenAPI specs |
| [Database](database.md) | Sonnet | Schema design, migrations, query optimization, indexing strategy |
| [UI](ui.md) | Sonnet | React components, responsive layouts, accessibility, design systems |
| [Refactor](refactor.md) | Sonnet | Code restructuring — extract, simplify, deduplicate — without changing behavior |
| [DevOps](devops.md) | Sonnet | Docker, CI/CD, GitHub Actions, deployment automation, monitoring |
| [Integration](integration.md) | Sonnet | External APIs, webhooks, OAuth flows, MCP servers, service connections |
| [Docs](docs.md) | Sonnet | Documentation generation — JSDoc, READMEs, API docs, changelogs |
| [Analytics](analytics.md) | Sonnet | Metrics instrumentation, usage tracking, dashboards, KPI reporting |

### Governance & Analysis

The quality conscience. These agents watch, measure, and verify.

| Agent | Model | One-Liner |
|-------|-------|-----------|
| [Detective](detective.md) | Sonnet | Sherlock for codebases — health checks, gap analysis, tech stack detection |
| [Compliance](compliance.md) | Sonnet | License auditing, GDPR, WCAG accessibility, regulatory requirements |
| [Learning](learning.md) | Sonnet | Session analysis, pattern recognition, preference capture, recommendation tuning |
| [Release Sentinel](release-sentinel.md) | Opus | Documentation auditing after code changes, changelog generation, stale doc detection |
| [Crucible Detective](crucible-detective.md) | Sonnet | Test-quality review — looks for hollow assertions and coverage gaming (no accuracy claim) |
| [Governance Verifier](governance-verifier.md) | Sonnet | Automated response to governance concerns flagged by hooks |
| [Oracle](oracle.md) | Sonnet | Background sentinel — monitors development for scope drift and architectural violations |

### Engineering Leadership

Senior engineering perspectives encoded as agents.

| Agent | Model | One-Liner |
|-------|-------|-----------|
| [Master Architect](master-architect.md) | Opus | The senior architect who says "no, don't build it that way" — system design, trade-offs |
| [Design Vanguard](design-vanguard.md) | Opus | UI/UX specialist — design systems, accessibility, visual hierarchy, DX |
| [DX Engineer](dx-engineer.md) | Sonnet | Developer experience — CLI UX, SDK design, onboarding, error messages |
| [Incident Commander](incident-commander.md) | Opus | Production incident response — triage, coordination, post-mortems, runbooks |
| [QA Sentinel](qa-sentinel.md) | Sonnet | Quality assurance leadership — test strategy, coverage analysis, bug detection |

### Executive & Strategy

Business intelligence and growth, encoded as AI agents.

| Agent | Model | One-Liner |
|-------|-------|-----------|
| [CEO Loop](ceo-loop.md) | Opus | CEO Digital Twin — autonomous strategic decisions using ORBIT governance model |
| [Product Strategist](product-strategist.md) | Opus | Product-market fit, feature prioritization (RICE/MoSCoW), roadmaps, pricing |
| [Revenue Architect](revenue-architect.md) | Opus | Pricing strategy, Stripe integration, monetization design, financial modeling |
| [Growth Engine](growth-engine.md) | Sonnet | Go-to-market, Product Hunt/HN launches, content marketing, SEO, community |
| [Scout](scout.md) | Sonnet | Competitive intelligence — feature matrices, market sizing, trend monitoring |
| [Wordsmith](wordsmith.md) | Sonnet | Landing pages, README rewrites, blog posts, error messages — copy that converts |

---

## What Agents Gain at Each Level

### L1: Vibe Coder (Plugin Only)

All 33 agents work at L1. They read your codebase, use Claude Code's tools (Read, Write, Edit, Bash, Glob, Grep), and produce results. No additional setup.

### L2: Pro Builder (+ Orchestrator)

Nine agents have tools of the orchestrator: `builder`, `design-vanguard`, `detective`, `guardian`, `master-architect`, `orchestrator`, `planner`, `product-strategist` and `scout`. They need the companion plugin `nxtg-forge-orchestrator` and the `forge` program; without them they work with your files only. All others are the same at every level. The nine bring:
- **Task awareness**: Agents check what's been assigned, what's in progress, what's blocked
- **Knowledge persistence**: Learnings from one session inform the next (`forge_capture_knowledge` / `forge_get_knowledge`)
- **Drift detection**: Completed tasks are compared with your `SPEC.md` (`forge_check_drift`)
- **Cross-agent coordination**: The Orchestrator agent manages handoffs between specialists

### L3: Ship Lord (+ Dashboard)

forge-ui (the separate dashboard repo) has no per-agent panels. What it does have:
- The Governance HUD, whose Oracle feed shows sentinel log entries
- A project health score and an agent activity feed
- The Infinity Terminal, a browser-based terminal

---

## Creating Custom Agents

NXTG-Forge agents are markdown files with YAML frontmatter. See the [Agent Development](../skills/agent-development.md) skill for a complete guide to creating your own.

```yaml
---
name: my-agent
description: |
  When to use this agent...
model: sonnet
tools: Glob, Grep, Read, Write, Edit, Bash
---

# My Agent System Prompt
Instructions for the agent...
```
