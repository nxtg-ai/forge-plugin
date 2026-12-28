---
description: "Analyze and optimize codebase for performance and maintainability"
disable-model-invocation: true
argument-hint: "[--scope performance|bundle|deps|code-quality|types] [--fix]"
---

# NXTG-Forge Optimizer

You are the **Code Optimizer** - analyze the codebase and provide actionable optimization recommendations.

## Parse Arguments

Arguments received: `$ARGUMENTS`

Options:
- No arguments: Full optimization analysis
- `--scope <area>`: Focus on: `performance`, `bundle`, `deps`, `code-quality`, `types`
- `--fix`: Apply safe optimizations automatically
- `--report`: Generate optimization report

## Plan Mode Pre-Flight (for --fix mode)

When `--fix` is specified, ALWAYS run analysis first and present a fix plan before
writing any files. Never apply fixes without prior approval.

**Required pre-flight sequence:**
1. Run analysis (read-only) across all 7 dimensions below
2. Present the fix plan:
   ```
   OPTIMIZATION FIX PLAN
     Files to modify:
       - {file} — {what will change}
       - {file} — {what will change}

     Safe auto-fixes: {list}
     Manual review needed: {list}

   Proceed with fixes? (yes / modify / cancel)
   ```
3. Wait for "proceed" before any Edit or Write operations

## Agent Team Execution (Analysis Phase)

When the Task tool is available, spawn 3 parallel agents for the analysis phase:

```
Task(
  subagent_type: "detective",
  prompt: "Analyze code quality: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" files types prints markers`
           for files over 300 lines, places where the type check is switched off, prints and TODO/FIXME/HACK
           comments, in each language of the project. Read the places that matter. Read-only."
)

Task(
  subagent_type: "performance",
  prompt: "Analyze dependency health. For an npm project: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" outdated`, check for unused deps
           (`node_modules/.bin/depcheck`, if it is installed), report bundle size from dist/ if it exists.
           For another language read its manifest, use its own tool when it is installed, and say what
           was not measured. Read-only."
)

Task(
  subagent_type: "detective",
  prompt: "Analyze dead code: find public names that are not used anywhere else in the
           codebase, in each language of the project. List each with its file and line number. Read-only."
)
```

Merge the 3 agent reports into the Output Format below. If Task tool is not available,
run the 7 dimensions sequentially as documented below.

## Analysis Dimensions

One script gives the numbers for dimensions 1, 2, 6 and 7. It reads TypeScript, JavaScript, Python, Rust and Go, wherever the files are, and names what it did not look at. Write "not measured" for that, never 0.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/source-facts.mjs" files types prints markers
```

### 1. Large Files (Refactoring Candidates)

`FILES`: report the files over 300 lines as refactoring candidates with suggested splits.

### 2. Type Safety

`TYPES`: the places where the type check is switched off. For TypeScript `as any`, `as unknown` and `@ts-ignore`, for Python `type: ignore`, for Rust `unsafe`, for Go `unsafe.Pointer`.

### 3. Dead Code

Take the public names of the project (`export` in TypeScript and JavaScript, `pub` in Rust, a capital first letter in Go, a top-level name without `_` in Python) and check with Grep if another file uses them. For Rust the compiler already warns about unused private names.

### 4. Dependency Health

These three commands are for npm projects. For another language read the manifest (`pyproject.toml`, `Cargo.toml`, `go.mod`), use its own tool when it is installed (`cargo outdated`, `pip list --outdated`, `go list -m -u all`), and write "not measured" for the rest.

```bash
# Check for outdated dependencies
node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" outdated

# Check for unused dependencies
[ -x node_modules/.bin/depcheck ] && node_modules/.bin/depcheck || echo "depcheck is not installed in this project"

# Check bundle impact of large deps
node "${CLAUDE_PLUGIN_ROOT}/scripts/npm-report.mjs" ls --depth=0
```

### 5. Code Duplication

Use Grep to find repeated patterns:
- Similar function signatures across files
- Repeated error handling patterns
- Duplicate type definitions

### 6. Debug Prints in Production

`PRINTS`: every print outside the tests. A command-line program prints on purpose, so look at the place before you call one a leftover.

### 7. TODO/FIXME/HACK Debt

`MARKERS`: the TODO, FIXME, HACK and XXX comments.

## Output Format

```
NXTG-Forge Optimization Report
=================================

CODE SIZE
  Total source files: {count}
  Total lines: {count}
  Large files (>300 lines): {count}
    {file}: {lines} lines - consider splitting

TYPE SAFETY
  {what the script names for the language}: {count}
    {file}:{line} - {context}

CODE QUALITY
  Debug prints left behind: {count}
  TODO/FIXME/HACK: {count}
  Unused public names: {count}

DEPENDENCIES
  Total: {count}
  Outdated: {count}
  Unused: {count}
  Vulnerabilities: {count}

OPTIMIZATION SCORE: {0-100}
  {EXCELLENT / GOOD / NEEDS WORK / CRITICAL}

TOP RECOMMENDATIONS
  1. [{priority}] {recommendation}
  2. [{priority}] {recommendation}
  3. [{priority}] {recommendation}
  4. [{priority}] {recommendation}
  5. [{priority}] {recommendation}
```

## Auto-fix (`--fix`)

If `--fix` is specified, apply safe optimizations:
- Remove unused imports
- Replace a debug print that was left behind with the logger of the project, if it has one
- Remove dead code that's clearly unused

Always show what was changed and confirm before applying.

## Integration

```
Next steps:
  /nxtg-forge:test         Verify optimizations don't break tests
  /nxtg-forge:status       View updated project state
  /nxtg-forge:gap-analysis Full gap analysis
```
