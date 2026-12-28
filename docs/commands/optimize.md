# /nxtg-forge:optimize

> Analyze your codebase across seven dimensions -- large files, type safety, dead code, dependencies, duplication, debug prints, and TODO debt -- then optionally apply safe fixes.

| | |
|---|---|
| **Level** | L1 Vibe Coder |
| **Category** | Quality & Testing |
| **Syntax** | `/nxtg-forge:optimize [--scope performance|bundle|deps|code-quality|types] [--fix] [--report]` |

---

## What It Does

`/nxtg-forge:optimize` is the codebase health scanner. It examines seven dimensions of code quality: large files that need refactoring (over 300 lines), places where the type check is switched off (`as any` in TypeScript, `type: ignore` in Python, `unsafe` in Rust and the like), dead code (public names never used elsewhere), dependency health (outdated, unused, and vulnerable packages), code duplication (repeated patterns across files), debug prints in production code, and TODO/FIXME/HACK technical debt markers.

When the Task tool is available, the command spawns three parallel agents -- a detective for code quality, a performance agent for dependencies, and another detective for dead code. The results are merged into a single optimization report with a 0-100 score and five prioritized recommendations.

The `--fix` flag enables safe automated fixes, but never without approval. It runs the full analysis first, presents a fix plan showing exactly which files will change and how, then waits for explicit confirmation before any Edit or Write operation. Safe auto-fixes include removing unused imports, replacing `console.log` with structured logger calls, and removing clearly dead code.

## Syntax & Options

```
/nxtg-forge:optimize [--scope performance|bundle|deps|code-quality|types] [--fix] [--report]
```

| Option | Description |
|--------|------------|
| `--scope <area>` | Focus analysis on one area: `performance`, `bundle`, `deps`, `code-quality`, or `types` |
| `--fix` | Run analysis, present fix plan, and apply safe optimizations after approval |
| `--report` | Generate and save the optimization report to a file |

## When to Use It

- **After a sprint of feature work**: Accumulated technical debt shows up in rising `as any` counts, growing TODO lists, and stale dependencies. Run optimize to quantify and prioritize.
- **Before a refactoring session**: Get the data on which files are largest, which exports are unused, and where duplication exists.
- **Dependency maintenance**: Use `--scope deps` to focus on outdated and unused packages.

For a broader project assessment that includes testing gaps, documentation, and security, use `/nxtg-forge:gap-analysis`. For deployment readiness that includes build and test validation, use `/nxtg-forge:deploy --validate-only`.

## Examples

### Example 1: Full Optimization Report

```
/nxtg-forge:optimize
```

```
NXTG-Forge Optimization Report
=================================

CODE SIZE
  Total source files: 34
  Total lines: 4,821
  Large files (>300 lines): 2
    src/services/data-processor.ts: 412 lines - consider splitting
    src/components/Dashboard.tsx: 387 lines - consider splitting

TYPE SAFETY
  TypeScript, as any: 7
    src/utils/parser.ts:23 - JSON parse result
    src/api/client.ts:89 - Response typing
  TypeScript, as unknown: 2

CODE QUALITY
  Debug prints left behind: 12
  TODO/FIXME/HACK: 8
  Unused public names: 3

DEPENDENCIES
  Total: 42
  Outdated: 6
  Unused: 2
  Vulnerabilities: 0

OPTIMIZATION SCORE: 72/100
  NEEDS WORK

TOP RECOMMENDATIONS
  1. [HIGH] Refactor data-processor.ts (412 lines) into focused modules
  2. [HIGH] Replace 7 'as any' casts with proper type definitions
  3. [MEDIUM] Remove 12 console.log statements from production code
  4. [MEDIUM] Update 6 outdated dependencies
  5. [LOW] Remove 3 unused exports (dead code)
```

### Example 2: Fix Mode

```
/nxtg-forge:optimize --fix
```

Runs the full analysis, then presents:

```
OPTIMIZATION FIX PLAN
  Files to modify:
    - src/utils/parser.ts -- remove 3 console.log statements
    - src/api/client.ts -- remove 2 console.log statements

  Safe auto-fixes: Remove console.log (5 instances)
  Manual review needed: 'as any' casts (7 instances)

Proceed with fixes? (yes / modify / cancel)
```

## Power Use Cases

Run `/nxtg-forge:optimize --scope types` before a TypeScript strict-mode migration to catalog every `as any` cast that needs fixing. The report gives you the exact file and line for each one.

Use parallel agent execution for large codebases. When the Task tool is available, the three-agent split (code quality + dependency health + dead code) processes the analysis concurrently.

## Combines With

| Feature | Synergy |
|---------|---------|
| **/nxtg-forge:gap-analysis** | Gap analysis is breadth; optimize is depth on code quality specifically |
| **/nxtg-forge:test** | Run tests after applying optimizations to verify nothing broke |
| **/nxtg-forge:status** | Status shows the health score; optimize shows what is dragging it down |
| **refactor agent** | For complex refactoring beyond simple fixes, assign the refactor agent |
| **performance agent** | For runtime performance profiling beyond static analysis |

## Level Progression

| Level | What You Get |
|-------|-------------|
| **L1 Vibe Coder** | Full seven-dimension analysis with optimization score and recommendations |

## Tips & Gotchas

- The `--fix` flag always shows a plan and waits for confirmation. It never writes files without your approval.
- The check for unused public names looks whether another file of the project uses the name. It may flag symbols that are used by external consumers -- review before removing.
- The numbers for size, types, prints and TODO comments come from one script. It reads TypeScript, JavaScript, Python, Rust and Go, wherever the files are, and names the files that it did not look at.
- Prints in test files are not counted. A command-line program prints on purpose, so not every print is a leftover.
- The 0-100 optimization score is separate from the health score in `/nxtg-forge:status`. They measure different things.

---

*See also: [gap-analysis](../commands/gap-analysis.md) | [status](../commands/status.md) | [test](../commands/test.md)*
