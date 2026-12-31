---
description: "Begin, inspect, relax or end an enforced Forge task: a test-file write guard plus a Stop gate on the project's own test command"
disable-model-invocation: true
argument-hint: "begin [--mode implement|tests] [--test-cmd \"<command>\"] | status | tests | implement | abort | allow | disallow"
allowed-tools: Bash(node:*)
---

# NXTG-Forge Enforced Task

The user ran this command, and the step below has already run. Its output is the result:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/forge-task.mjs" cli $ARGUMENTS`

Report that output to the user in one or two lines. Do not run `forge-task.mjs` yourself: while a task is active only the user begins, relaxes or ends it. The guard refuses a Bash command that names the engine's begin, mode or abort subcommands, or the task-state directory, in plain text. It is a text check, so it does not stop a glob, a variable, a link or a script that reaches the state.

## What an enforced task does

While a task is active in this project:

- **Write guard (PreToolUse).** Edits to a test file that existed when the task began, and to test-runner config (`conftest.py`, `pytest.ini`, `jest.config.*`, and similar), are refused, with the file and the reason. New test files are allowed. In `tests` mode nothing is refused.
- **Stop gate (Stop).** Stopping is blocked until the test command recorded at `begin` passes, with the baseline tests and the test command unchanged. Exit 0 is no pass when the output of the command says that no test ran, or that all were skipped: Forge reads this for unittest, pytest, cargo test, go test, `node --test`, Vitest, Jest and Mocha. Alternatively, it ends when `.claude/forge-conflict-report.json` shows that a test contradicts the spec, and every cited line checks out against the files. After the configured number of blocked stops (default 5), the task ends as **unearned**, which means not done. Claude Code itself ends a turn after eight blocked stops in a row without a tool call, so more than 8 holds Claude no longer within one turn.
- **Where it holds.** For the whole project, wherever Claude is: a subfolder, a repository inside it, a git worktree of it, or a folder that is gone.
- **What it does not check:** that the tests cover the new behaviour. It checks only that the project's own tests pass without being weakened. When the output of the command gives no count of tests, the exit code decides, and the verdict is `exit 0` and not `passed`. `go test` does not say when every test of a package was skipped, and `node --test` counts a test file without a test as one that passed. The other way round, a script of your own beside a runner that finds nothing, as in `node own.js && node --test`, is blocked: give the command that counts with `--test-cmd`.

## Subcommands

| Subcommand | Effect |
|---|---|
| `begin [--mode implement\|tests] [--test-cmd "<cmd>"] [--max-blocks N] [--timeout S]` | Records the test files, the test command and the base commit. It refuses to begin when no test command can be found. |
| `status` | Shows the task's mode, test command, blocked-stop count and verdict. |
| `tests` | Lets the agent change tests. Use it when the task is to write or fix tests. |
| `implement` | Back to implementation. The tests as they are now become the new baseline. |
| `abort` | Ends the task without a check. The verdict is `aborted`. |
| `allow` | Says yes to this project's `.claude/forge-enforce.json`: shows the command it runs, and lets it begin tasks by itself (see below). |
| `disallow` | Takes that yes back. |

## Starting a task automatically

To begin a task automatically on the next prompt whenever none is active, set `FORGE_ENFORCE=implement` in the environment before you start Claude Code, or put this in `.claude/forge-enforce.json`:

```json
{ "autoBegin": "implement", "testCommand": "npm test", "testGlobs": ["tests/**"], "maxStopBlocks": 5 }
```

The file is part of the project, and a project can come from someone else, so the file alone starts nothing. Run `/nxtg-forge:task allow` once in the project: it shows the exact command and records your yes outside the project. When the file or the command changes, Forge asks again. This also holds when `FORGE_ENFORCE` is set and the project has such a file.

Every field is optional. `testGlobs` replaces the default test-file globs. `testCommand` overrides detection, which checks in this order: npm, cargo, go, pytest, unittest, make. For Python it takes pytest when the project has a setting for it, or when tests are plain functions and pytest is installed: in the `.venv` of the project, or for `python3` when there is no `.venv`. Else it takes unittest, and names the folders with tests that have no `__init__.py`, because unittest does not look there by itself. A unittest command that you give runs as it is; when it leaves folders with tests out, Forge names them and the command for all tests, at the start and at the end of the task. It says there too when tests that are plain functions do not run, for example because pytest is not installed.
