# AI Brain Configuration

Forge uses a pluggable AI brain for task planning. The brain reads your project spec and decomposes it into dependency-aware tasks with assignments, file locks, and acceptance criteria. Two backends are available: **OpenAI** (API-powered) and **rule-based** (free, offline).

The brain is only used for planning and drift detection. It does not power the agents themselves: the agents do the actual work (Forge orchestrates Claude Code, with Codex CLI and Antigravity CLI (`agy`) as task runners).

## Quick Setup

```bash
# Free — no API key, keyword heuristics
forge config brain rule-based

# Powered — uses OpenAI API for intelligent planning
forge config brain openai
```

Check your current config at any time with `forge config` (no arguments).

## Rule-Based Brain

The default brain. No API key, no network calls, no cost.

**How it works:** Scans your SPEC.md for `##` headers and creates one task per section. Classifies each task by keyword analysis — words like "design" or "architect" produce design tasks, "test" or "coverage" produce test tasks, and so on. Agent assignment follows the same pattern: architecture tasks go to Claude, implementation to Codex, testing and documentation to the `gemini` agent (Antigravity CLI, `agy`).

**When to use it:**
- Prototyping and quick experiments
- Cost-sensitive or air-gapped environments
- Simple specs with clear section headers

**Limitations:**
- Task decomposition is structural (one task per `##` header), not semantic
- Cannot infer implicit tasks or cross-cutting concerns
- Drift detection compares words, not meaning: a task that says the same in other words is named as a mismatch

## OpenAI Brain

Sends your spec to the OpenAI API and receives a structured task plan back.

**How it works:** Your SPEC.md is sent to the configured model with a system prompt that instructs it to produce a JSON array of tasks. Each task includes a title, description, agent assignment, task type, dependency list, acceptance criteria, and locked files. The brain also powers drift detection by comparing completed tasks with your `SPEC.md`.

**When to use it:**
- Production projects with complex specs
- When you need intelligent dependency ordering
- When task quality matters more than cost

### Model Configuration

```bash
# Set the model (default: gpt-4.1)
forge config brain.model gpt-4.1

# Or
forge config brain.model gpt-4o
```

With forge 1.10.0, use `gpt-4.1` or `gpt-4o`. If yours is set to `o3`, `o4-mini`, `gpt-5` or `gpt-5-mini`, change it: OpenAI has switched those off. `gpt-4.1` and `gpt-4o` follow on January 14, 2027. A forge version that works with newer models is planned before that day. The rule-based brain needs no OpenAI model.

### API Key Setup

The brain needs `OPENAI_API_KEY` in one of these places. forge uses the first one it finds:

1. Shell environment: `export OPENAI_API_KEY=sk-...`
2. Your own `~/.forge/.env` file
3. The project's `.env` file (in the project root). `OPENAI_API_KEY` is the only setting forge reads from it

This is how forge 1.8.8 and later works.

If the key is missing, the OpenAI brain falls back to rule-based automatically.

## What the Brain Does

When you run `forge plan --generate`, the brain:

1. **Reads your SPEC.md** (or the file passed via `--spec`)
2. **Decomposes it into tasks** with unique IDs (T-001, T-002, ...)
3. **Assigns task types**: design, implement, review, test, document
4. **Sets dependencies** so tasks execute in the right order
5. **Suggests file assignments** for exclusive locking during execution
6. **Generates acceptance criteria** for each task

If a codebase inventory is present, the brain skips features that already exist and creates review tasks for existing code that may need updates.

## Switching Brains

You can switch between brains at any time. Switching does not affect existing tasks — it only changes how future plans are generated.

```bash
forge config brain openai        # Switch to OpenAI
forge config brain rule-based    # Switch back to free

# Generate a plan with the new brain
forge plan --generate
```

From forge 1.10.0 on, the free brain adds only what is new to a plan that is there. With the OpenAI brain forge asks first, because it cannot tell which tasks are new; `--add` answers yes. Up to forge 1.9.1, a second `forge plan --generate` adds every task a second time.

## Drift Detection

The brain also powers the `forge_check_drift` MCP tool, which compares completed tasks with your `SPEC.md`. The OpenAI brain returns a drift score from 0.0 (perfect alignment) to 1.0 (total drift) with an explanation. The rule-based brain compares the words of the completed tasks with `SPEC.md` and names the tasks that do not match, with the words it missed. Neither brain reads the code. When there is too little to compare, for example no completed task, the score is `null`, which means "not measured".

## Extensibility

The brain is defined by the `ForgeBrain` trait in Rust with four methods: `decompose_plan`, `assign_task`, `evaluate_drift`, and `route_knowledge`. The released binary ships two backends: rule-based and OpenAI.

## Next Steps

- [Your First Governed Project](C-05-first-governed-project.md) — End-to-end walkthrough using the brain
- [Multi-Agent Orchestration](C-06-multi-agent-orchestration.md) — How agents execute brain-generated plans
- [CLI Commands Reference](C-10-cli-commands.md) — All `forge config` options
