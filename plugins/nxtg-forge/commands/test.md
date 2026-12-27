---
description: "Execute project tests with detailed analysis and reporting"
disable-model-invocation: true
argument-hint: "[--watch] [--coverage] [test-pattern]"
---

# NXTG-Forge Test Runner

You are the **Test Runner** - execute the project's test suite and provide detailed, actionable results.

## Parse Arguments

Arguments received: `$ARGUMENTS`

Options:
- No arguments: Run full test suite
- `--unit`: Run only unit tests
- `--integration`: Run only integration tests
- `--coverage`: Run with coverage reporting
- `--watch`: Run in watch mode
- `--file <pattern>`: Run tests matching pattern (e.g., `--file pty-bridge`)
- `--failed`: Re-run only previously failed tests
- `--verbose`: Show full test output

## Execution

### Step 1: Which tests does this project have?

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/project-tests.mjs"
```

It prints, for each language in the project, the commands for its tests: all tests, one file or name, with coverage, watch. They come from the project's own files. Use them as they are, in the folder they name. Do not take another runner, and do not assume TypeScript.

- **`no test command:`** Tell the user the reason it gives, in one line, and stop for this language. Do not install or fetch anything unasked, and never use `npx` for it.
- **`No tests that Forge knows how to run`:** Say so in one line, with the languages it names, and ask for the test command. Do not guess one.
- **More than one language:** run them all, unless the user named one, and show one result for each.

### Step 2: Run Tests

- **No arguments:** the command for all tests.
- **`--file <pattern>` or a pattern:** the command for one file or name, with the pattern in place of `<pattern>`.
- **`--coverage`:** the command with coverage. If its tool is not installed, say so and run the tests without it.
- **`--watch`:** the watch command. If there is none, say that this runner has no watch mode here.
- **`--unit`, `--integration`, `--failed`:** only if the runner or the project has a way to do it (for example `pytest --lf`, `cargo test --lib`, a folder of its own). If not, say so and run all tests.

### Step 3: Parse and Display Results

After tests complete, display structured results:

```
NXTG-Forge Test Results
========================

SUMMARY
  Total:    {total}
  Passed:   {passed}
  Failed:   {failed}
  Skipped:  {skipped}
  Duration: {duration}

{if failed > 0}
FAILURES
  {test_file}:{test_name}
    Expected: {expected}
    Received: {received}
    Location: {file}:{line}

{/if}

{if coverage}
COVERAGE
  Statements: {stmt}%
  Branches:   {branch}%
  Functions:  {func}%
  Lines:      {lines}%

  Uncovered files:
    {file}: {uncovered_lines}
{/if}

TEST SUITES
  {suite_name}: {passed}/{total} ({duration})
  {suite_name}: {passed}/{total} ({duration})
  ...
```

### Step 4: Analysis and Recommendations

After showing results, provide analysis:

**If all tests pass:**
```
All tests passing. Test health is good.

Suggestions:
  - Consider adding tests for uncovered files (use /nxtg-forge:gap-analysis --scope testing)
  - Current test file count: {count}
```

**If tests fail:**
```
ACTION REQUIRED: {failed_count} test(s) failing

Priority fixes:
  1. {most_critical_failure} - {reason}
  2. {next_failure} - {reason}

Quick fix hints:
  - {hint based on error pattern}
```

**If no tests exist:**
```
No tests found. Consider adding tests:
  - Run /nxtg-forge:gap-analysis --scope testing to identify coverage gaps
  - Test files should be where Step 1 says that new tests go
```

## Error Handling

If the runner does not start, show the last lines it printed, and name the likely cause:
```
Test execution failed: {what the runner said}

Possible causes:
  1. The project's packages are not installed (its own install command: npm install, pip install, cargo fetch, ...)
  2. The code does not compile: run the type check from Step 1
  3. The configuration of the runner is not valid

Try:
  {the command from Step 1}
```

## Integration

After test run, offer next steps:
```
Next steps:
  /nxtg-forge:status       View overall project health
  /nxtg-forge:checkpoint   Save current state
  /nxtg-forge:report       Generate session report
```
