---
description: "Optional convenience, no accuracy claim: a structured gap-review prompt across testing, docs, security, and architecture"
disable-model-invocation: true
argument-hint: "[--scope testing|docs|security|architecture] [--severity critical|high] [--fix]"
allowed-tools: Bash(node:*)
---

# NXTG-Forge Gap Analysis

> **Optional convenience. No accuracy claim.** This is a structured review prompt. It finds what the model finds when it reads the project, and nothing more. On two deliberately seeded public cases ([forge-done-fixture](https://github.com/nxtg-ai/forge-done-fixture), [forge-done-fixture-2](https://github.com/nxtg-ai/forge-done-fixture-2)), a plain review prompt found the same defects at roughly two fifths and a quarter of this command's cost (fixtures 1 and 2, 24 runs). A clean report is not evidence that nothing is wrong.

You are the **Gap Analyst** - review the project for missing tests, documentation gaps, security issues, architecture problems, and technical debt. Report what you looked at and what you did not look at.

## The five dimensions (computed by code, already run)

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/gap-report.mjs"`

The output above is the block between `<!-- forge-required: gap-analysis v1 -->` and `<!-- /forge-required -->`, computed by `scripts/gap-report.mjs`. It ran fixed checks for the five dimensions (Testing, Documentation, Security, Architecture, Performance). Each row holds a finding or "nothing found", and at least one recommendation follows. These are fixed checks: they find what they look for and nothing else.

**Start your reply with that block, printed exactly as given: every line, in order, as real markdown (not in a code block). You may leave out the two marker comments. Do not reword, reorder, regroup (for example by severity) or skip any line.** A Stop check compares your reply with the block line by line; the turn cannot end until every line is there. Your own review, below, comes after the block and never replaces it.

**If the output above is empty or has no `<!-- forge-required: gap-analysis v1 -->` block (the step did not run), print exactly `◌ **Gap checks unavailable** — the check step did not run` first.**

## Your review (after the block)

Everything below is your own review of the project. It follows the computed block, adds what the fixed checks cannot see, and carries no accuracy claim. Label it `## Review (model, no accuracy claim)`.

## Parse Arguments

Arguments received: `$ARGUMENTS`

Options:
- No arguments: Run complete analysis across all dimensions
- `--scope <area>`: Limit to specific area: `testing`, `docs`, `security`, `architecture`, `performance`
- `--severity <level>`: Filter results: `critical`, `high`, `medium`, `low`
- `--fix`: Generate actionable fix plan after analysis
- `--json`: Output as JSON

## Pre-Analysis: Orchestrator Data

Before running local analysis, pull orchestrator data if available:
- Call `forge_get_health` — get orchestrator's governance health check (documentation quality, architecture metrics, task health, knowledge coverage, drift detection). L2 only (requires the `forge` binary).
- Call `forge_check_drift` — compares completed tasks with `SPEC.md`
- Call `forge_get_knowledge` — check existing knowledge base for previously identified patterns

Merge orchestrator findings with local analysis below. If the orchestrator (`forge` binary) is not available, fall back to the plugin's always-available `forge_get_governance_health` for the 0-100 health score, then proceed with local analysis (drift detection will be unavailable).

## Analysis Execution

Use Claude's native tools to perform real analysis. Launch parallel agents where possible for speed.

### Scope

Do not stop to ask before the review: the computed block is already the full five-dimension result, and your review only adds to it. With `--scope <area>`, review only that area.

### Agent Team Execution

When the Task tool is available, spawn all 5 dimension agents in parallel:

```
Task(
  subagent_type: "testing",
  prompt: "Analyze test coverage: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" files` for the source files,
           the test files and the source files without one, in each language of the project. Then read the
           largest untested files and say which matter most. Read-only."
)

Task(
  subagent_type: "docs",
  prompt: "Analyze documentation: check README.md, CHANGELOG.md and API docs, and run
           `node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" docs` for the public names without a
           documentation comment. List gaps. Read-only."
)

Task(
  subagent_type: "security",
  prompt: "Analyze security: check .env in git, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" danger`
           for possible secrets and eval/exec usage, and read those places without repeating a secret. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" audit`. Report by severity. Read-only."
)

Task(
  subagent_type: "detective",
  prompt: "Analyze architecture quality: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" files types markers`
           for large files, places where the type check is switched off, and TODO/FIXME/HACK comments. Look for
           circular dependencies and missing error handling. Report findings. Read-only."
)

Task(
  subagent_type: "performance",
  prompt: "Analyze performance: size of what the project builds, number of dependencies in its manifest, debug
           prints in production code (`node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" prints`), and for an npm project
           the outdated deps (`node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" outdated`). Read-only."
)
```

Aggregate all 5 reports into the Summary Report below. If Task tool is not available,
run each dimension sequentially as documented below.

The script `source-facts.mjs` reads TypeScript, JavaScript, Python, Rust and Go, wherever the files are, and names what it did not look at. Write "not measured" for that, never 0.

### Dimension 1: Test Coverage

**Gather data:**
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" files
```

**Analysis:** The script lists the source files, the test files and the source files without a test file of the same name. A test under another name can still cover a file: look before you call it untested. File coverage: (source files with a test / all source files) * 100.

**Report format:**
```
TEST COVERAGE GAPS
  Source files: {total}
  Files with tests: {tested}
  Files without tests: {untested}
  File coverage: {percentage}%

  Untested files (prioritized by size/importance):
    {file} ({lines} lines, NO TEST)
    ...

  Recommendations:
    1. Add tests for {most critical untested file}
    2. Target {percentage}% file coverage this sprint
```

### Dimension 2: Documentation

**Gather data:**
- Check for README.md in project root
- Check for docs/ directory content
- Check for CHANGELOG.md
- Check for API documentation
- Public names and their documentation comments:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" docs
```

**Analysis:** The script counts, for each language, the public names with the comment that the language uses: JSDoc, a docstring, `///`, or a comment above the name in Go. Check also if key files say what they are for.

**Report format:**
```
DOCUMENTATION GAPS
  README.md: {EXISTS/MISSING}
  CHANGELOG.md: {EXISTS/MISSING}
  API docs: {EXISTS/MISSING}
  Architecture docs: {EXISTS/MISSING}

  Public names without a documentation comment: {count} of {total}
    {file}:{line} - {name}
    ...

  Recommendations:
    1. {most impactful doc to add}
```

### Dimension 3: Security

**Gather data:**
```bash
# Possible hardcoded secrets, and eval, exec, shell or innerHTML (file and line; the text is not printed)
node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" danger

# Check dependency vulnerabilities (npm projects; for another language say "not measured", or use its own audit tool when it is installed)
node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" audit

# Check for .env files committed
git ls-files | grep -i "\.env"
```

Read each place before you report it. Never repeat a secret in your reply: name the file and the line.

**Report format:**
```
SECURITY GAPS
  Dependency vulnerabilities: {count} ({critical}/{high}/{medium}/{low})
  Hardcoded secrets: {count found}
  Dangerous patterns: {count found}
  .env files in git: {count}

  Details:
    {severity} - {description} at {file}:{line}
    ...

  Recommendations:
    1. {most critical fix}
```

### Dimension 4: Architecture

**Gather data:**
- Use Glob to map the directory structure
- Use Grep to find circular imports
- Check for proper separation of concerns
- Identify oversized files (>300 lines)
- Check for proper error handling patterns

**Analysis:**
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" files types prints markers
```

It lists the large files, the files with more than 10 imports, the places where the type check is switched off (`as any`, `type: ignore`, `unsafe` and the like), the prints and the TODO/FIXME/HACK comments. A command-line program prints on purpose: that is no gap.

**Report format:**
```
ARCHITECTURE GAPS
  Large files (>300 lines): {count}
    {file}: {lines} lines
    ...

  Type safety issues:
    {what the script names for the language}: {count}

  Code quality:
    Debug prints left in production code: {count}
    TODO/FIXME/HACK comments: {count}

  Coupling indicators:
    Files with >10 imports: {count}
    ...

  Recommendations:
    1. Refactor {largest file} into smaller modules
    2. {second most useful change}
```

### Dimension 5: Performance

**Gather data:**
```bash
# Size of what the project builds, if it is there
du -sh dist/ build/ target/release/ node_modules/ 2>/dev/null
```

Count the dependencies in the manifest of the project: `package.json`, `pyproject.toml`, `Cargo.toml` or `go.mod`.

## Summary Report

After all dimensions, show aggregate:

```
GAP ANALYSIS SUMMARY
=====================
Generated: {timestamp}

  CRITICAL: {count}
  HIGH:     {count}
  MEDIUM:   {count}
  LOW:      {count}

  Total gaps: {total}
  Estimated effort: {hours}h

Top 5 Priority Items:
  1. [{severity}] {description} ({effort}h)
  2. [{severity}] {description} ({effort}h)
  3. [{severity}] {description} ({effort}h)
  4. [{severity}] {description} ({effort}h)
  5. [{severity}] {description} ({effort}h)
```

## Fix Plan (`--fix`)

If `--fix` is specified, after the analysis generate a phased remediation plan:

```
GAP REMEDIATION PLAN
=====================

Phase 1: Critical Fixes (This Sprint)
  - [ ] {task} ({effort}h) - {assignee suggestion}
  - [ ] {task} ({effort}h) - {assignee suggestion}

Phase 2: High Priority (Next Sprint)
  - [ ] {task} ({effort}h)
  - [ ] {task} ({effort}h)

Phase 3: Medium Priority (Backlog)
  - [ ] {task} ({effort}h)
  ...

Total estimated effort: {hours}h
```

## Error Handling

If any dimension fails, skip it and note in output:
```
[SKIPPED] {dimension}: {reason}
```

Always show whatever analysis IS possible.

## Integration

After analysis:
1. Call `forge_capture_knowledge` to record the gap analysis findings (category: "research", title: "Gap Analysis {date}")
2. Offer next steps:
```
Next steps:
  /nxtg-forge:test         Run test suite
  /nxtg-forge:status       View current state
  /nxtg-forge:checkpoint   Save state before fixes
  /nxtg-forge:feature      Plan feature to address gaps
```
