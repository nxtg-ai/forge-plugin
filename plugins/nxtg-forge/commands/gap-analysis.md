---
description: "Optional convenience, no accuracy claim: a structured gap-review prompt across testing, docs, security, and architecture"
disable-model-invocation: true
argument-hint: "[--scope testing|docs|security|architecture] [--severity critical|high] [--fix]"
allowed-tools: Bash(node:*)
---

# NXTG-Forge Gap Analysis

> **Optional convenience. No accuracy claim.** This is a structured review prompt. It finds what the model finds when it reads the project, and nothing more. On two deliberately seeded public cases ([forge-done-fixture](https://github.com/nxtg-ai/forge-done-fixture), [forge-done-fixture-2](https://github.com/nxtg-ai/forge-done-fixture-2)), a plain review prompt found the same defects at roughly a third to a quarter of this command's cost (fixtures 1 and 2, 24 runs). A clean report is not evidence that nothing is wrong.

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
- Call `forge_check_drift` — compare current work against project vision (SPEC.md)
- Call `forge_get_knowledge` — check existing knowledge base for previously identified patterns

Merge orchestrator findings with local analysis below. If the orchestrator (`forge` binary) is not available, fall back to the plugin's always-available `forge_get_governance_health` for the 0-100 health score, then proceed with local analysis (drift detection will be unavailable).

## Analysis Execution

Use Claude's native tools to perform real analysis. Launch parallel agents where possible for speed.

### Scope

Do not stop to ask before the review: the computed block is already the full five-dimension result, and your review only adds to it. With `--scope <area>`, review only that area.

### Agent Team Execution

When the Task tool is available, spawn all 5 dimension agents simultaneously
for ~5x faster analysis vs sequential:

```
Task(
  subagent_type: "testing",
  prompt: "Analyze test coverage: count source files vs test files in src/,
           list untested source files, calculate coverage %. Read-only."
)

Task(
  subagent_type: "docs",
  prompt: "Analyze documentation: check README.md, CHANGELOG.md, JSDoc on exports,
           API docs. List gaps. Read-only."
)

Task(
  subagent_type: "security",
  prompt: "Analyze security: check hardcoded secrets, eval/exec usage, .env in git,
           run `node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" audit`. Report by severity. Read-only."
)

Task(
  subagent_type: "detective",
  prompt: "Analyze architecture quality: large files (>300 lines), circular deps, 'as any' casts,
           missing error handling, TODO/FIXME/HACK comments. Report findings. Read-only."
)

Task(
  subagent_type: "performance",
  prompt: "Analyze performance: bundle size, node_modules size, dep count, console.log
           in production code, outdated deps (`node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" outdated`). Read-only."
)
```

Aggregate all 5 reports into the Summary Report below. If Task tool is not available,
run each dimension sequentially as documented below.

### Dimension 1: Test Coverage

**Gather data:**
```bash
# Count source files
find src -name "*.ts" -not -name "*.test.ts" -not -name "*.spec.ts" -not -path "*/__tests__/*" -not -path "*/node_modules/*" | sort

# Count test files
find src -name "*.test.ts" -o -name "*.spec.ts" | sort

# Map source files to test files
# For each source file, check if a corresponding test exists
```

**Analysis:** Use Glob and Grep to:
1. List all source files in `src/`
2. For each source file, check if `__tests__/{name}.test.ts` exists
3. Identify source files WITHOUT test coverage
4. Calculate coverage percentage: (files with tests / total source files) * 100

**Report format:**
```
TEST COVERAGE GAPS
  Source files: {total}
  Files with tests: {tested}
  Files without tests: {untested}
  File coverage: {percentage}%

  Untested files (prioritized by size/importance):
    src/services/vision-service.ts (NO TEST)
    src/services/command-service.ts (NO TEST)
    src/adapters/interface.ts (NO TEST)
    ...

  Recommendations:
    1. Add tests for {most critical untested file}
    2. Target {percentage}% file coverage this sprint
```

### Dimension 2: Documentation

**Gather data:**
- Check for README.md in project root
- Check for docs/ directory content
- Check for JSDoc/TSDoc in exported functions
- Check for CHANGELOG.md
- Check for API documentation

**Analysis:** Use Grep to:
1. Count exported functions/classes without JSDoc: `export (function|class|const|interface)` without preceding `/**`
2. Check if key files have documentation headers
3. Identify missing docs

**Report format:**
```
DOCUMENTATION GAPS
  README.md: {EXISTS/MISSING}
  CHANGELOG.md: {EXISTS/MISSING}
  API docs: {EXISTS/MISSING}
  Architecture docs: {EXISTS/MISSING}

  Undocumented exports:
    {file}:{line} - export {name} (no JSDoc)
    ...

  Recommendations:
    1. {most impactful doc to add}
```

### Dimension 3: Security

**Gather data:**
```bash
# Check for hardcoded secrets
grep -rn "password\s*=" src/ --include="*.ts" 2>/dev/null
grep -rn "api_key\s*=" src/ --include="*.ts" 2>/dev/null
grep -rn "secret\s*=" src/ --include="*.ts" 2>/dev/null

# Check for dangerous patterns
grep -rn "eval(" src/ --include="*.ts" 2>/dev/null
grep -rn "innerHTML" src/ --include="*.ts" --include="*.tsx" 2>/dev/null

# Check dependency vulnerabilities
node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" audit

# Check for .env files committed
git ls-files | grep -i "\.env"
```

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
# Find large files
find src -name "*.ts" -not -path "*/node_modules/*" -exec wc -l {} + | sort -rn | head -20

# Find files with too many imports (coupling indicator)
grep -c "^import" src/**/*.ts 2>/dev/null | sort -t: -k2 -rn | head -10

# Check for 'as any' casts
grep -rn "as any" src/ --include="*.ts" | wc -l

# Check for console.log in production code
grep -rn "console\.log" src/ --include="*.ts" --include="*.tsx" | grep -v test | grep -v __tests__ | wc -l
```

**Report format:**
```
ARCHITECTURE GAPS
  Large files (>300 lines): {count}
    {file}: {lines} lines
    ...

  Type safety issues:
    'as any' casts: {count}

  Code quality:
    console.log in production: {count}
    TODO/FIXME/HACK comments: {count}

  Coupling indicators:
    Files with >10 imports: {count}
    ...

  Recommendations:
    1. Refactor {largest file} into smaller modules
    2. Replace {count} 'as any' casts with proper types
```

### Dimension 5: Performance

**Gather data:**
```bash
# Check bundle size if dist exists
du -sh dist/ 2>/dev/null

# Check node_modules size
du -sh node_modules/ 2>/dev/null

# Count dependencies
jq '.dependencies | length' package.json 2>/dev/null
jq '.devDependencies | length' package.json 2>/dev/null
```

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
