# Changelog

Stage: Alpha (see STAGE)

All notable changes to the NXTG-Forge plugin are documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Changed

- **The marketplace serves v3.16.1.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.16.1` at its release commit, so `claude plugin update` delivers it.
- **The pages say that forge starts the agents read-only.** With forge 1.10.0 a first `forge run` can show a task as completed although no file was written. The pages and two skills name the command that lets an agent write, and what it means.
- The pages follow forge 1.10.0: a second plan adds only what is new, `forge task files`, and the claim mark.
- The pages no longer name `gpt-5` and `gpt-5-mini` for forge's OpenAI brain. OpenAI has switched them off. Use `gpt-4.1` or `gpt-4o`, which follow on January 14, 2027.
- The cost of a plain review prompt beside `/nxtg-forge:gap-analysis` and the `crucible-audit` skill was given as "a third to a quarter". The published numbers say two fifths in one project and a quarter in the other.
- `/nxtg-forge:dashboard` on WSL gives the page to PowerShell and to `wslview` as an argument, and not in a line for a shell.

### Added

- `/nxtg-forge:test` and `/nxtg-forge:feature` know Gradle (#286, thanks @200msEthan). The `android` folder of a React Native or Flutter app is named only when it has tests.
- `/nxtg-forge:test` and `/nxtg-forge:feature` know PHPUnit, when Composer has installed it in the project (#291, thanks @200msEthan), also in a `config.bin-dir` of its own.

### Fixed

- **Python tests that are plain functions run with pytest when it is installed,** in `/nxtg-forge:task`, `/nxtg-forge:test` and `forge_run_tests`. unittest runs only classes of `unittest.TestCase`, so without a pytest setting in the project such tests were left out. In a file written for unittest, `test_suite`, `test_main` and helpers with an argument do not count as tests. `forge_run_tests` now starts `python3 -m pytest`, as the commands do, before a program called `pytest` that can belong to another Python.
- **`/nxtg-forge:task` says when plain tests do not run.** When a project has them and pytest is not installed, one sentence at the start and at the end of the task names the files. It says so too when pytest would fail on something that is no test.
- **A unittest command that you give to `/nxtg-forge:task` can leave folders with tests out.** Forge still runs it as it is, and now names those folders and the command for all tests, at the start and at the end of the task.
- `/nxtg-forge:feature` can add its task again with forge 1.10.0 and the OpenAI brain, in a project that has tasks already and without the `forge_create_task` tool.

## [3.16.1] — 2026-12-31

### Changed

- **The marketplace serves v3.16.0.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.16.0` at its release commit, so `claude plugin update` delivers it.
- Corrections in the pages and in two skills, checked against forge 1.9.1: the 12 tools of the orchestrator, what `forge verify`, `forge uat` and `forge ship` do, and how to generate a plan again without having each task twice.

### Fixed

- **The gate of `/nxtg-forge:task` no longer says "passed" when no test ran.** Since v3.12.0 only the exit code decided, and many test commands end with 0 when they find no test: Python's unittest up to Python 3.11, `cargo test`, `go test`, `node --test`, Mocha, and Vitest and Jest with `--passWithNoTests`. The most likely case is a Python project with its tests in a folder without an `__init__.py`, without pytest settings, on Python 3.11 or older. If you ended a task there, run its tests once by hand: `python3 -m unittest discover -s tests`. Now the gate reads the output. When no test ran, or all were skipped, it blocks and says what would find them. When the output gives no count, it says "ended with exit 0" and claims no more.
- For Python's unittest, `/nxtg-forge:task` and `/nxtg-forge:test` name a command that also finds the tests in a folder without an `__init__.py` and in files named `*_test.py`, and `forge_run_tests` runs them.
- `forge_run_tests` also names a Python project below a Rust, Go, Vitest or Jest project beside the result.
- **`forge_run_tests` starts pytest only in a project with Python in it.** On a machine with pytest it started that in any project whose tests it did not know, for example a Node project with `node --test`, and gave an answer without numbers. Now it names the test command of such a project, as `npm test`, also when it runs pytest for a Python part beside it.
- When unittest finds no tests, `forge_run_tests` says why and gives no numbers. Before, the answer was a success with 0 of 0.
- A small Python project that has only its files and tests, without a `pyproject.toml` or `requirements.txt`, is found by `forge_run_tests` and `/nxtg-forge:test`.

## [3.16.0] — 2026-12-29

### Changed

- **The marketplace serves v3.15.0.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.15.0` at its release commit, so `claude plugin update` delivers it.
- **Seven commands work for more than TypeScript.** `gap-analysis`, `optimize`, `docs-status`, `docs-audit`, `docs-update`, `report` and `status-enhanced` searched for `*.ts` files, most of them only in `src/`, so a project in another language got zeros. They read TypeScript, JavaScript, Python, Rust and Go now, wherever the files are, and they name the files that they cannot read. `docs-update --jsdoc` writes the comment in the form of the language.
- **`forge_run_tests` runs `cargo test`, `go test` and Python's unittest, with counts.** When a Rust or Go test program does not compile or crashes, it says so and gives no numbers. These two may take up to 5 minutes, because they compile first.
- The table of `/nxtg-forge:gap-analysis` counts more public names without a documentation comment than before: interfaces, types and constants of TypeScript, and the public names of Rust and Go. The code in the test module of a Rust file no longer counts as source.
- The pages follow forge 1.9.1, which is the version to use now: every way to start a task checks its files, `forge run` and `forge start` have exit codes, a `CLAUDE.md` that you wrote yourself stays, and the default brain measures drift. Where nothing was measured, the status commands say so.
- The search for possible secrets in `/nxtg-forge:gap-analysis` gives the file and the line, and not the text of the line.

### Fixed

- **`forge_run_tests` can finish a test run of more than 15 seconds.** The plugin told Claude Code to end each call to its server after 15 seconds, so the call failed with "timed out after 15s". Affected are versions 3.8.0 to 3.15.0. `/nxtg-forge:test` runs the tests itself and never had this limit. The orchestrator had a limit of 10 seconds for each call; it is 150 seconds now. That matters to you when your project uses the OpenAI brain: `forge_check_drift` and `forge_get_health` wait for OpenAI's answer, for up to 120 seconds.

### Added

- **A Python project with strict mypy or strict pyright gets its 10 points for Type Safety.** The health score looks at `[tool.mypy]` and `[tool.pyright]` in `pyproject.toml`; one that is not strict gives 7 (#251, thanks @jay23606).
- `/nxtg-forge:test` and `/nxtg-forge:feature` know Maven (#271, thanks @maxlongartist). One test by name works in a project with several modules too.

## [3.15.0] — 2026-12-28

### Added

- **Drop a whole feature run in one step: `/nxtg-forge:restore last-run`.** `/nxtg-forge:feature` keeps a picture of your files before it writes anything. The undo removes what the run made and puts back what it changed or deleted. What you had before the run, saved in git or not, is as it was. Two limits: what you change *while* the run works goes with it, and files that git ignores, usually `.env` too, are not covered.
- **`/nxtg-forge:init` offers Claude Code's own rules for secret files.** They stop more than a guard can, for example `cat .env`. Init shows the six lines and what stops working, and your own yes to that one question is what writes them: Claude has no command for it. They hold in all your projects. A copy of the file is kept, and the page on the guards says how to take the lines back.
- The secret guard also looks at the Grep tool, when it names a secret file, a folder such as `.ssh`, or a pattern such as `.env*`. It refuses a search with more than 60 patterns.

### Changed

- **The marketplace serves v3.14.22.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.22` at its release commit, so `claude plugin update` delivers it.
- **`/nxtg-forge:test`, `/nxtg-forge:feature` and the testing agent use the test runner of your project.** They were written for TypeScript with Vitest. Now they also run pytest, unittest, `cargo test`, `go test`, Jest and other npm test scripts, each in its own folder. When Forge knows no tests for a project, they say so. `deploy`, `command-center`, `status-enhanced` and the builder and guardian agents ask the same script.
- **The agents `builder`, `testing`, `ui`, `database` and `refactor` work in your project folder**, on your latest commit and your unsaved changes, not in a copy of their own.
- The pages, the skills and our tests follow forge v1.8.9: forge asks once per project before it starts anything there. The skills tell an agent to leave that yes to you.

### Fixed

- **What `/nxtg-forge:feature` builds arrives in your project.** Its builder and testing agents worked in separate copies of the project. Such a copy starts from the code on GitHub, so it had neither your latest commits nor the plan, and nothing told Claude to bring the files back. The quality check then looked at your project without the feature. Affected are versions 3.3.0 to 3.14.22. Files of earlier runs may still be in `.claude/worktrees/`, and an agent may have made commits there. The page on [restore](docs/commands/restore.md#files-of-runs-before-v3150) says how to look, and how to delete a copy and its branch.
- Agents that work at the same time do not write over each other's files. Forge refuses to write a whole file that another agent of the session wrote. The page on the feature command says what stays open.
- On a system without `jq` and with an older BusyBox, the four guards refused every call. They read the call now.
- The Oracle agent and the skill `verify-governance` find the goal that `/nxtg-forge:init` wrote. They looked for it under another name.
- `/nxtg-forge:init` no longer names a wrong number of agents and skills.

## [3.14.22] — 2026-12-24

### Changed

- **The marketplace serves v3.14.21.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.21` at its release commit, so `claude plugin update` delivers it.
- The page on the guards says what the secret guard does not see: a shell command such as `cat .env`, and the Grep tool. It also says what to install on Alpine Linux: `jq` and `gawk`.

### Security

- **The command guard knows more forms of what it already blocked in Bash**, such as `git push -f` to `main`, and a dangerous command that stands before another one.
- **The command guard and the task guard also cover the PowerShell tool of Claude Code.** The command guard knows the PowerShell forms of what it blocks: deleting a drive or the home folder, running a download at once, write access for everyone, formatting a disk.
- **The secret guard checks the file that a link leads to**, not only the name of the link. On Windows it also protects `.ssh`, `.gnupg` and the `config` and `credentials` of `.aws`.

### Fixed

- `git push --force-with-lease` to `main` is no longer blocked. The guard itself recommends it.
- Without jq, the guards read a large input much faster with the awk of macOS. Before, they could run out of time on it.
- The task guard and the check of `/nxtg-forge:feature` also look at commands that Claude starts with the Monitor tool.

## [3.14.21] — 2026-12-24

### Changed

- **The marketplace serves v3.14.20.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.20` at its release commit, so `claude plugin update` delivers it.
- The README and the troubleshooting page say what native Windows does not measure. We took it from runs on Windows.
- **Claude gets notes from three hooks for the first time, so you will see it react to them.** After an edit they look at the lines that the edit added, and tell Claude about: a cast `as any` in TypeScript or a fixed localhost address; a new report or summary in the project root; what Semgrep finds, when Semgrep is installed. They never block. Until now two of them read the wrong field and never fired, and nothing they or the Semgrep hook printed reached Claude. `FORGE_QUIET_HOOKS=1` switches the notes off.
- Their old rules against `console.log`, `unwrapErr()` and most Markdown files in the project root are gone.
- The pages on `forge_check_drift` say what it does: it compares completed tasks with `SPEC.md`. It does not check an architecture, a plan or the code.

### Fixed

- **`forge_run_tests` gives the right counts with every Vitest from 0.34 to 5 and Jest from 24 to 30.** With Vitest 5 and 0.34 it gave none, and Vitest 5 left a `.vitest` folder in your project. pytest from the project's own `.venv` now starts also when it is not on the PATH.
- The Semgrep hook also looks at notebook cells, and no longer leaves a marker file in `/tmp` after every edit.
- **A check that cannot run says why, and names the right thing.** On native Windows, a test run came back empty without a reason; it now says "not measured". Installed programs such as git are no longer named as missing.
- `/nxtg-forge:status` says when the orchestrator server cannot start because no `bash` is on the PATH. Before, it said that the server had started and did not answer.
- The dashboard gives a link that a browser opens when the path has a space in it, or on Windows.

### Security

- **Three guards could stay silent for projects in certain folders.** Those are the guards for secrets, code injection and SQL. Affected are versions 3.6.0 to 3.14.20. Updating is enough.

## [3.14.20] — 2026-12-24

### Changed

- **The marketplace serves v3.14.19.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.19` at its release commit, so `claude plugin update` delivers it.
- The skill on the Claude Code framework shows hook commands with quotes around the plugin path.
- The README and the quick start say that native Windows is not supported yet, and that WSL is the way on Windows.

### Security

- **The hooks work when a folder name has a space in it.** Claude Code keeps plugins in your home folder, or in the folder that `CLAUDE_CONFIG_DIR` names. With a space in that path, for example `/home/First Last`, no hook of the plugin started, and Claude Code went on without them: the four security guards, the checks of an enforced task and the CEO loop were off. This was so in every version up to 3.14.19; the guards exist since 3.6.0. Updating is enough.
- **The guards for secrets, code injection and SQL also check notebook edits.** They were called for a notebook, but did not look at its file name or its new cell text. Affected are versions 3.8.0 to 3.14.19.

## [3.14.19] — 2026-12-24

### Changed

- **The marketplace serves v3.14.18.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.18` at its release commit, so `claude plugin update` delivers it.
- The `wordsmith` agent page names the plugin's own install command in its example.
- **Figures that nobody measured are gone** from the documentation, the agents and the commands, for example "60-second setup", "~5x faster" and "90% of designer decisions". Goals, thresholds and examples stay.
- The page on the core skill describes the state in `.forge/`, the checkpoints and the two MCP servers as they are, and the skill counts all 24 commands and 14 hook scripts. The dashboard guide names `.claude/VISION.md` as the source of the vision and lists the commands that forge-ui offers.

### Fixed

- **A Go project no longer loses the 10 Type Safety points.** The check looked only for a TypeScript config, but Go's compiler checks every type (#245, thanks @jay23606).
- **Nine agents can use the orchestrator, as their instructions always said.** `builder`, `design-vanguard`, `detective`, `guardian`, `master-architect`, `orchestrator`, `planner`, `product-strategist` and `scout` were told to use its tasks, plan and knowledge, and their list of tools did not allow it. With the companion plugin and the `forge` program they have those tools now; without them nothing changes. The pages of the other agents no longer promise such tools.
- **`/nxtg-forge:report` asks for the pull request of your branch and its checks in a way that works.** Its command named a field that does not exist and hid the error, so it was up to Claude to notice. When it cannot ask, it says "not checked" and why.
- `/nxtg-forge:agent-assign` knows all 33 agents, not 22, and `/nxtg-forge:dashboard` names its two tools as Claude Code does.
- **The OWASP skill and the `security` agent use the 2025 list.** They had the title of 2025 over the list of 2021.
- `oracle` and `governance-verifier` say how they start: you or Claude start them, no hook does. `forge init` takes the name as `--name`.
- The reference skills on Codex and Gemini CLI name their subagents, hooks, and plugins or extensions, which both have by now.

## [3.14.18] — 2026-12-24

**Two checks said yes without having looked; both work now.** The [release notes](https://github.com/nxtg-ai/forge-plugin/releases/tag/v3.14.18) say what to do if you relied on them.

### Fixed

- **An enforced task (`/nxtg-forge:task`) no longer lets Claude stop without a check.** From v3.12.0 to v3.14.17 the gate opened, without a word, when Claude was in another folder (a repository inside the project, a submodule, a git worktree, a folder that is gone, or any subfolder when the project has no git), and when something could not be read: a test file without read permission or larger than 2 GB, the task's own record, or when Node.js did not start. Now a task holds for its whole project, wherever Claude is, and a check that cannot be made blocks and says why. `/nxtg-forge:task abort` always ends the task.
- **A file made of very long or very many empty lines no longer holds up the security scan or the gap analysis;** before, it could take minutes.
- Forge's hooks no longer read a project's settings file above 16 MB.

### Changed

- **The marketplace serves v3.14.17.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.17` at its release commit, so `claude plugin update` delivers the security fix.
- **The optional dashboard install now pins forge-ui v3.5.18**, moved from v3.5.16. **Upgrade if you run the dashboard on projects that came from someone else:** with versions up to v3.5.17, a project that came as an archive or a copied folder could run a program when you opened it, and a project could have a value from the server's environment, for example a token, sent to a server that it names ([v3.5.18 release notes](https://github.com/nxtg-ai/forge-ui/releases/tag/v3.5.18)). For opening the dashboard from another device, v3.5.13 stays the minimum.
- The skills `owasp-security` and `optimization` name the npm reports that the commands use since v3.14.17, which take no registry from the project, and no longer plain `npm audit` and `npm outdated`.
- **Tests are "not measured" when Forge does not know the project's language.** Without a `package.json`, `Cargo.toml`, `pyproject.toml` or `go.mod` in the folder or one folder down, every tool said 0 tests and took 20 points off, for example in a Java project. Now the check does not count against the score, and the report says what to add. The source file and line counts are "not measured" there too.
- **A command that Forge's server starts no longer outlives it.** When a scan ran into its time limit, or the server was stopped, its searches could go on in the background. Now they end with it.
- **The security scan no longer enters dependency and build folders**, so it is done sooner on a large project. A scan that does not finish is "not measured"; before, it read as "nothing found".
- **The scan for passwords, API keys and secrets written into the code works.** It never did: since v3.1.2 its patterns were broken on the way to `grep`, the error was dropped, and the report said "clean". It finds them now, so **the security part of the health score can go down by 5**. Tests and placeholders do not count, and a finding names the file and the line, never the value. Each scan first tries its pattern on a line that it must find; if that fails, it is "not measured". The scan for `eval()` always worked; it no longer counts names that only end in "eval", such as `retrieval()`.

## [3.14.17] — 2026-12-24

**Security release: update if you open projects that came from someone else** and run Forge's report commands there. The [release notes](https://github.com/nxtg-ai/forge-plugin/releases/tag/v3.14.17) say who is affected and how to update.

### Security

- Reports that ask npm, for example in `/nxtg-forge:status`, no longer send anything to a server that the project names ([GHSA-wv69-gcmg-3gg6](https://github.com/nxtg-ai/forge-plugin/security/advisories/GHSA-wv69-gcmg-3gg6)).

### Changed

- A tool that is not installed in the project is reported as not installed. Forge starts installed tools such as `tsc` directly and no longer fetches one with `npx`.
- A report is "not measured" when the project's `.npmrc` names its own registry.
- Links to files are no longer counted as files of their own in the code metrics.
- **The marketplace serves v3.14.16.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.16` at its release commit, so `claude plugin update` delivers the security fixes.

### Fixed

- The CEO loop reads start times in every time zone, and a loop that has ended stays ended in a forked session.
- **Every tool says the same about a project's tests.** Rust tests beside the code, Python's `tests.py` and Cypress files gave 0 test files next to a count of test cases, and the committed-tree score said there were no tests. A Rust or Python file that holds test cases now counts as a test file, and both scores use one definition of test and source files.
- **`/nxtg-forge:update` works for installs from before v3.6.0.** They have the name `forge@forge`, which `claude plugin update` does not find, so the command left the old version in place. It now moves them to `nxtg-forge@nxtg-forge`. The README and the update page have the same steps for a terminal.

## [3.14.16] — 2026-12-24

**Security release: update if you open projects that came from someone else.** The [release notes](https://github.com/nxtg-ai/forge-plugin/releases/tag/v3.14.16) say who is affected and how to update.

### Security

- A project can no longer make the hooks run its code, start a command or start the CEO loop ([GHSA-gr96-pf9j-5633](https://github.com/nxtg-ai/forge-plugin/security/advisories/GHSA-gr96-pf9j-5633)).
- A file name or a link in a project can no longer make the hooks delete or replace files ([GHSA-7j4c-x9q9-f8wg](https://github.com/nxtg-ai/forge-plugin/security/advisories/GHSA-7j4c-x9q9-f8wg)).
- The npm audit takes no settings from the project, and project text is plain text in the dashboard ([GHSA-4crp-p58x-7cv8](https://github.com/nxtg-ai/forge-plugin/security/advisories/GHSA-4crp-p58x-7cv8)).

### Changed

- **`.claude/forge-enforce.json` needs your yes once per project:** `/nxtg-forge:task allow` shows the exact command. `/nxtg-forge:task disallow` takes the yes back.
- The Stop hook no longer runs the project's tests. It reminds you when test files changed.
- The CEO loop goes on only in the session where you started it, or when you resume that session.
- Git status is "not measured" when the project's own git settings start a program that your global git config does not name. The npm audit is "not measured" when the project's `.npmrc` names its own registry. A project with only an `npm-shrinkwrap.json` is audited now.
- **The docs name forge 1.8.8 as the minimum orchestrator version**, moved from 1.8.7. With an earlier version, a project that someone else made can make a program that forge starts run code from that project ([v1.8.8 release notes](https://github.com/nxtg-ai/forge-orchestrator/releases/tag/v1.8.8)). The live tests with both servers, and with the dashboard, now run on forge 1.8.8.
- The brain and CLI guides say what forge 1.8.8 reads from a project's `.env`: only `OPENAI_API_KEY`, after your shell and `~/.forge/.env`.
- **The optional dashboard install now pins forge-ui v3.5.16**, moved from v3.5.14. **If your project commits `.claude/governance.json`, upgrade:** with v3.5.14 and v3.5.15, the first start in a fresh clone could replace that file with the default one if it had no workstreams in it. To get the file back, stop forge-ui, run `git restore .claude/governance.json`, upgrade and start it again. For opening the dashboard from another device, v3.5.13 stays the minimum.

## [3.14.15] — 2026-12-24

### Added

- **Each release carries `counts.json`, starting with this one**: the number of agents, commands, skills, hook scripts, hook registrations, blocking guards and MCP tools, measured from the released files. A check on every PR compares the numbers in the README, the main docs and the plugin description with the same count, and names the wrong and the right one.

### Changed

- **The docs name forge 1.8.7 as the minimum orchestrator version.** With an earlier version, a project that someone else made can lead forge to read or overwrite a file outside that project (GHSA-pgjh-24vm-gv4p). The live tests with both servers, and with the dashboard, now run on forge 1.8.7.
- `UAT-GUIDE.md` states the right number of commands, agents, skills and hooks and lists all 24 commands, and the count check on every PR now reads it (#224, thanks @jay23606).
- **The marketplace serves v3.14.14.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.14` at its release commit, so `claude plugin update` delivers the Python and Go test counts and the forge-ui v3.5.14 install docs.

### Fixed

- **Vitest's `skipIf`, `runIf`, `fails` and `sequential` tests count.** `testCaseCount` missed them (#221, thanks @jay23606).
- **Rust test attributes with arguments count as test cases.** `#[tokio::test(flavor = "multi_thread")]` and `#[test_case(1)]` were not counted, because the pattern needed `]` right after the attribute name. Each `#[test_case(...)]` line is one case; `#[cfg(test)]` still does not count (#222, thanks @200msEthan).
- **A Rust project no longer loses the 10 Type Safety points.** The check looked only for a `tsconfig.json` or `jsconfig.json`, so a Cargo project without one scored 0 of 10 with "no type config". Rust's compiler checks every type, so a project with a `Cargo.toml`, no `package.json` and no `tsconfig.json` now gets the full 10.
- **The committed-tree score runs git without a shell.** The library function `getGovernanceScore()` built shell commands from file names, so a project in a folder with a space in its name, or behind a symlink, lost points. No Forge command or MCP tool calls this function.

## [3.14.14] — 2026-12-23

### Changed

- **The marketplace serves v3.14.13.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.13` at its release commit, so `claude plugin update` delivers the code-metrics fixes and the forge-ui v3.5.13 install docs.
- **The optional dashboard install now pins forge-ui v3.5.14.** It fixes a server startup that could stall for up to an hour when the worker backend exits early, for example the Codex backend. With Claude Code the worker pool is off, so that setup was not affected. Every `git clone --branch` line, version note and forge-ui README link in the docs moves from v3.5.13. For opening the dashboard from another device, v3.5.13 stays the minimum.
- CLAUDE.md lists all 24 commands and 33 agents and gives the right number of hook scripts (#186, thanks @sumitkhond111-del).

### Fixed

- **Python async tests count.** `testCaseCount` missed `async def test_...` functions, which pytest-asyncio, anyio and `IsolatedAsyncioTestCase` use (#202).
- **Go test counts are right.** `testCaseCount` counted `TestMain`, which is setup, and missed fuzz tests. It now counts `Test` and `Fuzz` functions that take `*testing.T` or `*testing.F` (#214, thanks @jay23606).
- Tests: a clone passes for contributors who sign every commit (`commit.gpgsign`), where 13 tests failed, and when the temporary folder is inside a git repository.

## [3.14.13] — 2026-12-22

### Changed

- **The marketplace serves v3.14.12.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.12` at its release commit, so `claude plugin update` delivers the Rust, Go and Python test-count fix.
- **The optional dashboard install now pins forge-ui v3.5.13**, a security fix release: it updates `vite` for GHSA-p4f5-76q4-ffq7 (critical) and `semver` for GHSA-rfgr-cjwv-66j6 (moderate). **If you open the dashboard from another device (`FORGE_UI_HOST` set to a network address), move to forge-ui v3.5.13 now, and leave `FORGE_UI_HOST` unset until you have:** in that mode, earlier versions can let anyone on the network run code on your machine. The default setup listens on `127.0.0.1` only and does not meet the advisory's condition. Every `git clone --branch` line, version note and forge-ui README link in the docs moves from v3.5.12.
- **The guides for opening the dashboard from another device name forge-ui v3.5.13 as the minimum.** They also said every request needs the access token. Every API and WebSocket request does; the page itself and its source files do not.
- CLAUDE.md gives the right number of orchestrator MCP tools, 12 (#190, thanks @iannini25), and lists all 14 hook scripts with their triggers (#199, thanks @sumitkhond111-del).
- Dev only: `vite` in the governance-mcp test lockfile moves to 8.4.4 (#198) and `hono` to 4.13.28 (#200). Nothing a user installs changes.

### Fixed

- **`largeFiles` includes `.mjs`, `.cjs`, `.mts` and `.cts` files.** They already counted as source, but a long one was never listed (#185, thanks @sumitkhond111-del).
- **Test cases are no longer missed.** `testCaseCount` now counts `it.each` and `test.each` written as tagged templates (#191, thanks @jay23606), chained modifiers such as `it.skip.each` and `test.only.each` (#197, thanks @200msEthan), and test files with a space in the name (#195, thanks @jay23606).
- **`totalLines` is measured when a source file name has a space or a quote.** One such file made the whole count "not measured" (#196, thanks @pkray2012).
- **A file name that contains a newline is skipped in every code metric.** It could be counted twice, be listed as a broken large file, or make `totalLines` "not measured" (#206).
- Tests: the launcher test passes in a group-writable checkout, which umask 002 gives (#207, thanks @jay23606). An unused constant is gone from `tools.mjs` (#184, thanks @sumitkhond111-del).

## [3.14.12] — 2026-12-08

### Changed

- **The marketplace serves v3.14.11.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.11` at its release commit, so `claude plugin update` delivers the forge-ui v3.5.12 install pin (GHSA-37g9-w4hg-h9qr).

### Fixed

- **Rust, Go and Python test files count as tests, so health scores for those projects go up.** Code metrics counted only `*.test.*`, `*.spec.*`, `test_*` and `__tests__/`, so a Rust project (tests in `tests/*.rs`) or a Go project (`*_test.go`) had 0 test files, and health said "Test Coverage: No tests found" even with hundreds of test cases. Rust `tests/*.rs`, Go `*_test.go` and Python `*_test.py` now count as test files and no longer as source, and Test Coverage scores test cases even when no file is a separate test file (Rust inline tests). On forge-orchestrator: 9 test files instead of 0, Test Coverage 20 of 20 instead of 0, health 70 (C) instead of 50 (F).

## [3.14.11] — 2026-12-08

### Changed

- **The optional dashboard install now pins forge-ui v3.5.12**, a security fix release: it updates `ws`, which serves the dashboard's WebSocket and terminal connections, for GHSA-37g9-w4hg-h9qr (a memory-exhaustion denial of service through automatic pong replies). Every `git clone --branch` line, version note and forge-ui README link in the docs moves from v3.5.11.
- **The marketplace serves v3.14.10.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.10` at its release commit, so `claude plugin update` delivers the health-tool and code-metrics fixes.

## [3.14.10] — 2026-12-07

### Changed

- **The marketplace serves v3.14.9.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.9` at its release commit, so `claude plugin update` delivers the forge-ui v3.5.11 install pin (GHSA-jmcp-cmq9-5h5m, GHSA-mf79-4w78-hr8j).
- **The README no longer names a forge version for the install script.** It said v1.8.0 while the script installs v1.8.3; it now says the script installs the release it pins and that `forge --version` prints which one (#166).

### Fixed

- **`forge_get_governance_health` answers on large projects.** On a Rust project with a `target/` folder or a Node project with `node_modules/`, the health tool gave no answer within 25 seconds. Code metrics skipped those folders only in what `find` printed, so every `find` still walked them and timed out. The excluded folders are now pruned and never entered. On a large Rust project, code metrics went from 61 seconds with four counts not measured to under a tenth of a second with all of them measured (#170).
- **A failed line count is "not measured", not 0.** When any step of the line-count pipeline fails, for example on a file name with an apostrophe, `totalLines` is `null` with the reason, instead of a quiet 0. The count still covers at most 500 source files, as before (#162, thanks @Beehtrix).
- **Code metrics ignore Forge's own folders.** Files under `.nxtg-forge/`, `.claude/` and `.forge/` no longer count as project source, tests, lines or large files, and a manifest inside `.nxtg-forge/` can no longer become the measured project root (#165, thanks @Beehtrix).
- **`largeFiles` is `[]` for a project with no source files.** It was `["0"]` on Linux (#167, thanks @Beehtrix). Such a project also no longer logs a "run() failed" line (#169).
- **`/nxtg-forge:status` says "not measured" for test counts when code metrics fail.** It showed 0 test files and 0 test cases (#168, thanks @Beehtrix).

## [3.14.9] — 2026-12-01

### Changed

- **The optional dashboard install now pins forge-ui v3.5.11**, a security fix release for two High advisories: GHSA-jmcp-cmq9-5h5m (forge-ui 3.4.0 to before 3.5.11 ran the command in a project's `.mcp.json` while computing dashboard status) and GHSA-mf79-4w78-hr8j (forge-ui before 3.5.11 could append to log files through a symlinked `logs` folder in the project). Every `git clone --branch` line, version note and forge-ui README link in the docs moves from v3.5.10.
- **The marketplace serves v3.14.8.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.8` at its release commit, so `claude plugin update` delivers the forge-ui v3.5.10 install pin (GHSA-c6cm-5wpm-gx44).
- Dev only: `cross-spawn` in the governance-mcp test lockfile moves from 7.0.6 to 7.1.2 (GHSA-ghv9-86vm-4v8m, Windows only); nothing a user installs changes.

## [3.14.8] — 2026-12-01

### Changed

- **The optional dashboard install now pins forge-ui v3.5.10**, a security fix release (GHSA-c6cm-5wpm-gx44: forge-ui reads and writes its project files only inside the project folder, even through symlinks or hard links). Every `git clone --branch` line, version note and forge-ui README link in the docs moves from v3.5.9.
- **Text files are stored with LF line endings.** `.gitattributes` sets `* text=auto eol=lf`, and the 22 files that had CRLF or mixed endings are converted (CONTRIBUTING, UAT-GUIDE, 11 docs pages, the CEO-loop agent, command and skill files, and others); only line endings change. A contributor whose editor saves the other ending no longer rewrites a whole file in the diff (#157).
- **The PR Summary check no longer fails on pull requests from forks.** A fork gets a read-only token, so the summary goes to the run summary instead of a PR comment.
- **Contributors sign off their commits (DCO); there is no CLA.** `CLA.md` and the signatures file are removed, and a DCO check fails a pull request that has a commit without `Signed-off-by:`. CONTRIBUTING adds "Your First PR", the Developer Certificate of Origin and an AI-assisted contributions section. The PR template asks for the sign-off, the AI tools used and a local test run.
- **The marketplace serves v3.14.7.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.7` at its release commit, so `claude plugin update` delivers the forge-ui v3.5.9 install pin and the 3.14.7 docs.

### Fixed

- **`forge_get_code_metrics` returns `totalLines` as a number.** It was wc's raw last line (`"1801 total"`, `"5 ./a.js"`) or the string `"unknown"`. It is now the line count, or `null` with the reason in `notMeasured` when it could not be measured (#153). On macOS, a project with no source files now counts as 0 lines, not "not measured" (#157, thanks @Beehtrix, our first outside contribution).

## [3.14.7] — 2026-11-30

### Changed

- **The optional dashboard install now pins forge-ui v3.5.9** (3.14.6 pinned v3.5.6). Every `git clone --branch` line, version note and forge-ui README link in the docs moves to v3.5.9 (#146, #147). The forge-ui releases in between: v3.5.7 is a security fix (GHSA-r49v-8jjx-w5f9: one-time sign-in codes work only on the machine running forge-ui); v3.5.8 relicenses forge-ui to Apache-2.0 and hardens its HTTP-to-file writes; v3.5.9 corrects the legal entity name in its NOTICE.
- **The `gemini-framework` skill and its docs say Google is moving Gemini CLI users to Antigravity CLI (`agy`)**, which Forge's orchestrator already runs. Since 2026-06-18 Gemini CLI no longer serves Google AI Pro, Ultra or free-of-charge use; enterprise licences and paid API keys still work. The skill no longer tells a user to install Gemini CLI for Forge, and it does not claim which files `agy` reads. Docs only; the skill keeps its name.
- **Contributions no longer need a CLA.** The CLA bot workflow is removed, and CONTRIBUTING says contributions are submitted under the project's MIT License (#147).
- **The marketplace serves v3.14.6.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.6` at its release commit, so `claude plugin update` delivers the 3.14.6 "not measured" fix.
- Dev only: `hono` in the governance-mcp test lockfile is updated (#140); nothing a user installs changes.

## [3.14.6] — 2026-11-17

### Changed

- **The marketplace serves v3.14.5.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.5` at its release commit, so `claude plugin update` delivers the 3.14.5 security fix.
- Dev only: `@hono/node-server` in the test lockfile is updated (#139); nothing a user installs changes.

### Fixed

- **`forge_get_governance_health` and `forge_get_code_metrics` say "not measured" instead of a false pass or zero** (DIRECTIVE-NXTG-20261117-02). With no git, health reported "Git Clean: pass" (also outside a git repository); with no `find`, `wc` or `grep`, metrics reported 0 source files and 0 tests; a Security scan that could not run (`grep`, or `git` in a repository, or `npm` with a lockfile) reported "clean"; and a count that timed out (15 s, on a very large tree) read as 0, so Test Coverage failed with "No tests found". Now such a check has status `not measured`, points `null` and the reason, and a count that could not be taken is `null` with the reason in `notMeasured`. The score is the points earned as a share of what the measured checks could earn, with `measuredChecks` and `notMeasuredChecks`; with every check measured it is the same sum as before, and with none (an empty project directory) score and grade are `null`. `/nxtg-forge:status` shows no finding and no lost points for an unmeasured check, leaves it out of the dimension totals, and says why health is not scored. The HTML dashboard shows "n/a" and "not measured".

## [3.14.5] — 2026-11-12

### Security

- **The orchestrator launcher binds Forge project state only when no other user can write it** (severity Low, local only; a GitHub security advisory is published with this release; #136). Affected: nxtg-forge 3.14.1 to 3.14.4 and nxtg-forge-orchestrator 3.14.0 to 3.14.4. Exploiting it needs a second local user account on the same machine and a session started outside your home directory. It looked for the nearest ancestor holding `.forge/state.json` and stopped only at `$HOME` or `/`, so a session outside the home directory could bind a project in a shared directory that another local user had written. It now trusts a directory, its `.forge` and its `state.json` only when this user (or root) owns them, no other account can write them and none is a symlink. Group write counts as another account's write, except in the user's own private group (the primary group named after the user, with no other member, as Ubuntu and Fedora set up with umask 002). Without `getent`, group write is not trusted; without `stat` or `id`, nothing is, and the stand-in says so. The walk stops at the first directory another user can write. If the directory it would bind fails the check, it starts a stand-in server that says why instead of `forge mcp`. Both plugins' launchers carry the change.

### Changed

- **The marketplace serves v3.14.4.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.4` at its release commit, so `claude plugin update` delivers the 3.14.4 fix.

## [3.14.4] — 2026-11-12

### Security

- **The companion launcher keeps its home-directory boundary when `HOME` is unset or empty** (#131, contributed by @Drchennnn; fixes #102). Severity Low, local only: with `HOME` unset or empty the walk had no home boundary, so a session inside your home directory could bind the home directory itself as the Forge project (forge-ui keeps its global `~/.forge` there), and the orchestrator read and wrote task state in it. It looks up the current account's home with `getent` when available, and leaves the given session directory unchanged if the home cannot be determined or resolved. Global home state is no longer mistaken for a project in that case. Both orchestrator launchers use the same logic.

### Changed

- **The marketplace serves v3.14.3.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.3` at its release commit, so `claude plugin update` delivers the 3.14.3 fixes.
- **Docs: a reference page for the `owasp-security` skill** (`docs/skills/owasp-security.md`; #132, contributed by @Drchennnn; fixes #103).
- **Docs: a reference page for `/nxtg-forge:task`, the enforced-task command** (`docs/commands/task.md`; #133, contributed by @Drchennnn; fixes #104).

### Fixed

- Tests: **the L1 integration harness finds the Node runtime that started it**, including installations outside system PATH directories. It exposes only that executable in its temporary test directory so unrelated test runners stay excluded. (#131)

## [3.14.3] — 2026-11-09

### Fixed

- **The dashboard shows the number of agents the plugin ships** (#123, contributed by @Drchennnn, the first outside contribution). It counts the installed plugin's agent definitions for both Level 1 labels instead of hard-coding 22. The count is independent of the inspected project and updates when definitions change. Fixes #112.
- **The enforced-task guard refuses a protected file reached through a symlink** (#126; found by the new macOS CI job, #124). It compared the project root, resolved through symlinks, with a file path that was not, so on macOS (`/var` is a link to `/private/var`) or in a project under a symlinked directory, an edit to an existing test file or to the task state was allowed. The guard now resolves the file path and the state directory the same way.
- **The forge `--version` probe gives up within 3 s on macOS too** (#128). It waited 40 ticks of `sleep 0.05`, and each `sleep` starts a process, which is slow on macOS: a hanging binary held a launcher for 4.9 s on a CI runner. The wall clock now also ends the wait.

### Changed

- **The marketplace serves v3.14.2.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.2` at its release commit, so `claude plugin update` delivers the 3.14.2 fix.
- **The docs name the current releases** (#122): the README says the install script installs forge v1.8.0, and FORGE-DIFFERENTIATORS describes plugin v3.14.2 and forge v1.8.0.
- **CI runs the test suite on macOS** (#125, #127, #128). Until now it ran on Linux only. 17 tests that failed only on macOS now pass, and `vitest on macOS` is a required check on every PR and push.

## [3.14.2] — 2026-11-05

### Security

- **Low: on a host without `mktemp`, the forge `--version` probe wrote through a guessable temp path** (#118). `servers/lib/find-forge.sh` (both plugins) wrote the probe output with `>` to `$TMPDIR/forge-version.<pid>.<random>`, which follows a symlink another local user planted there. Exploiting it needs a second local user account on the same machine; there is no remote vector. The probe now writes inside a new `0700` directory made with `mkdir -m 700`, which fails on any existing path, and removes it afterwards. Every supported platform ships `mktemp`, so the fallback is rarely reached.

### Changed

- **The marketplace serves v3.14.1.** Both entries (`nxtg-forge`, `nxtg-forge-orchestrator`) pin `v3.14.1` at its release commit, so `claude plugin update` delivers the 3.14.1 fixes. A test now fails when a release is tagged but the marketplace still pins an older one; until this pin moved, a marketplace install got 3.14.0 while the CHANGELOG said 3.14.1 was out.
- **The docs point the forge-ui install at v3.5.6** (#119), forge-ui's security fix release: 12 references in 8 files, version string only.

### Fixed

- Tests: the local L2 suite pins forge 1.8.0, the latest orchestrator release (#117), and expects its twelfth MCP tool, `forge_create_task`.

## [3.14.1] — 2026-11-05

### Security

- **Two local temp-file issues are fixed (severity Low; a GitHub security advisory is published with this release).** Both need a second local user account on the same machine; there is no remote vector. The dashboard was written to a predictable path in the shared temp directory, and the session-marker hooks wrote into a predictable directory another local user could create first, which let that user make the plugin overwrite or truncate a file the victim owns. Affected: 3.14.0 and earlier, including the 3.14.0 companion plugin. Details under Fixed (#110, #113).

### Changed

- **Docs say what the released plugin does** (DIRECTIVE-NXTG-20261105-01; EMMA-SOUL Dx3 af296688). The README, `docs/**`, `CONTRIBUTING.md` and `FORGE-DIFFERENTIATORS.md` were checked against plugin v3.14.0, forge v1.7.1 and forge-ui v3.5.3, and every claim the released code does not back is corrected or removed. That covers counts, agent models, commands, flags, MCP tools, ports and sign-in. Roadmap dates, invented numbers and superlatives are gone. `FORGE-DIFFERENTIATORS.md` now lists only what ships, with no comparison to other tools. Pages for the six skills removed in 3.10 are deleted. `tools/shipped-wrong-detector/audits/` is untracked and ignored; the file stays on disk. Docs only, no behaviour change.
- **The repository no longer tracks internal governance files or machine addresses** (DIRECTIVE-NXTG-20261015-02; EMMA-SOUL Dx3 4f272546). `.asif/` and `.claude/settings.json` are untracked and listed in `.gitignore`; the files stay on disk. The WSL2 docs (C-08, C-15) and the `dev-environment-patterns` skill use the documentation address 192.0.2.10 in place of a LAN address; `CLAUDE.md`, `bug-report03.md` and the shipped-wrong detector use `~` or `$HOME` in place of a home path. No behaviour change.
- **Stage: Alpha** (.64; EMMA-SOUL ruling Dx3 cc950597, dx3-pm GoPMO 1.18.7.5.88). `STAGE` says `maturity: alpha`. README line 9 and the `/nxtg-forge:status` stage line carry the ruled alpha text; the badge, CHANGELOG top line, status `--json` stage and the six manifest descriptions say alpha. The pre-alpha and public-preview sentences are removed, and `check-stage.sh` now fails if either survives (red control, tested). Releases are not marked prerelease.
- **README: no binary size or test counts that no named run backs** (DIRECTIVE-NXTG-20261014-16 item 2). The orchestrator line said "4MB. 356 tests."; the measured v1.7.0 sizes run from 4.7 MB (macOS arm64) to 6.4 MB (Linux x86_64), and 356 is not a current count. The forge-ui line "58 components. 4,165 tests. 87% coverage." is dropped for the same reason. The same claims go from `FORGE-DIFFERENTIATORS.md`, `docs/C-03-upgrade-to-pro-builder.md` and the `core-nxtg-forge` skill.
- **README: `/nxtg-forge:feature` is described as 3.14.0 runs it.** With forge 1.7.0 or later the task is created by the `forge_create_task` MCP tool; the spec-file helper is the fallback for an older forge or a failed call. The README described only the helper.

### Fixed

- **The once-per-session hook markers can no longer be used to truncate another file** (forge-pm opus seat, DIRECTIVE-NXTG-20261105-03). `pre-task.sh` and the companion's `stale-nxtg-forge.sh` wrote markers with `: >` into `$TMPDIR/nxtg-forge[-orchestrator]-<uid>`, a predictable name. Another local user could create that directory first, or a symlink at it, and plant a symlink at a marker name (`deps-unknown` when there is no session id), which the hook followed and truncated. The directory is now used only if it is a real directory this user owns that no one else can write to, and it is made 0700. Markers are created with noclobber. Directories made by older versions (this user, 0755) keep working. Tests plant both states for both hooks and fail before the fix.
- **`forge_open_dashboard` no longer writes to a predictable path in the shared temp directory** (CodeQL js/insecure-temporary-file, alert #29; DIRECTIVE-NXTG-20261105-03). It wrote `/tmp/forge-dashboard-<ms>.html` with a plain write, which follows a file or symlink another local user planted at that name. The dashboard now goes to `dashboard.html` inside a private `mkdtemp` directory (mode 0700), written with `wx` (never through an existing path) and mode 0600. A test plants a symlink at the old path and fails before the fix. The server keeps one such directory per process, so a session leaves one directory in the temp dir, not one per dashboard.
- **The companion launcher no longer loops forever when it starts in a deleted directory with a relative `FORGE_PROJECT_ROOT`.** A shell started in a deleted directory resolves `.` to `.`, and `dirname .` is `.`, so the walk-up to the Forge project root never reached `/`. Only an absolute path is walked now; otherwise the given value stands, as it did before the walk-up existed. Found as a 6-hour orphan left by a test run (forge-pm, al:05a79cf5796d4c75).
- Tests: the project-root tests run the launcher under `timeout`, which kills its whole process group. A walk looping inside `$(bind_project_root)` runs in a child subshell, which outlived the SIGTERM that spawnSync sends to the bash it started.
- **`/nxtg-forge:status` binds the project root as the session tools do** (DIRECTIVE-NXTG-20261014-13 item 1). The status line probes nxtg-forge's own orchestrator launcher, which had no walk-up: a session started in a subdirectory of a Forge project read "not initialized here" while the companion's tools worked. That launcher is now a byte copy of the companion's, and a test keeps them equal.
- **The bash 3.2 launcher test runs in CI** (item 2). The Quality Gate pulls `bash:3.2`, and under `CI=true` the test fails instead of skipping when the image is absent.
- **governance-mcp, the #91 review's Lows** (item 3): a request whose `id` is an object, array or boolean now gets `-32600` instead of no reply (L-5); `forge_open_dashboard` gives a hint with the file URL on non-WSL systems when nothing opened it (L-1); the Node version check reads a leading `v` (L-4).
- **CI: a failing test now fails the Quality Gate** (#97 seat). Its test step ran under `bash -e` without pipefail and took `tee`'s exit code, so no required check failed on a vitest failure; the step is now `shell: bash` (`-eo pipefail`) and runs `npm run test:ci` (vitest, the L1 journey and the binding journey; L2 and L3 need a real forge and forge-ui and run locally). The test-count gate read the first `N tests` match, which on coloured output was nothing, so it compared 0 with 0; it now reads the vitest summary total and fails closed without one.
- The L1 journey's stub forge answers `--version` with `forge 1.7.0`; since #89 the launcher runs only a forge that does, and CI never showed the two failures.
- The project-root walk clears `CDPATH`: with it set, `cd` to a relative root printed a second line.
- Tests: a release PR no longer fails the version-surface check. Since the 3.14.0 pin PR the check required the marketplace entries to equal the manifests, but the release PR cannot move the pin before its tag exists. Now the entries may lag the manifests until the pin PR moves them, and may never lead them.
- Tests: the L2 journey's stub forge answers `--version` like the L1 stub, so the local L2 suite passes again (it failed one check since #89 made the launcher run only a forge that does).

## [3.14.0] — 2026-10-14

MINOR. The orchestrator moves to an optional companion plugin, `nxtg-forge-orchestrator`, so `nxtg-forge` alone registers no `orchestrator-mcp` (C1 as registered). `/nxtg-forge:feature` creates its task through MCP with `forge_create_task` (C7 as registered). Semgrep MCP no longer shows as failed when the published package crashes. Plus the hardening from the codex review of v3.13.1 and the re-landed status order (#82). **Breaking:** the orchestrator tools' full names change, and `forge_open_dashboard` honours `BROWSER` again (3.13.1 had dropped it).

### Changed (breaking for anyone who calls orchestrator tools by full name)

- **`orchestrator-mcp` moves to a companion plugin, `nxtg-forge-orchestrator`, in the same marketplace** (DIRECTIVE-NXTG-20261014-12, EMMA-SOUL design C). `nxtg-forge` no longer registers it, so a user without the Forge orchestrator sees no `orchestrator-mcp` entry at all, rather than a connected stand-in. The companion carries today's launcher unchanged: `forge mcp` when the `forge` binary is found, the stand-in that names the installer when it is not (never a failed server), and `FORGE_PROJECT_ROOT=${CLAUDE_PROJECT_DIR}`. Its `find-forge.sh` and stand-in are byte copies of `nxtg-forge`'s, and a test keeps them equal. `install.sh` (forge-orchestrator) installs the companion when it finds the `claude` CLI.
- **The orchestrator now binds the Forge project when a session starts in a subdirectory.** Claude Code passes the directory the session started in, and `forge mcp` does not walk up, so a session started in `<project>/src` got "Forge is not initialized" (true of every release so far). The companion's launcher binds the nearest ancestor holding `.forge/state.json`. It never goes above `$HOME`, so forge-ui's global `~/.forge` never counts; both paths are resolved first, so a relative value, a trailing slash or a symlinked `$HOME` cannot make the walk loop or pass `$HOME`. With no Forge project above, the session directory is used as before. As a result, the companion's `start.sh` is no longer a byte copy of `nxtg-forge`'s; `find-forge.sh` and the stand-in still are.
- **The companion warns when the installed `nxtg-forge` is a release that still registers `orchestrator-mcp`** (3.13.1 and earlier, kept until `claude plugin update`). Measured: with both installed, the session lists two connected `orchestrator-mcp` servers, so every orchestrator tool appears twice. Once per session, the companion's hook names `claude plugin update nxtg-forge@nxtg-forge`.
- **Only NXTG forge is launched as the orchestrator.** `find-forge.sh` (both plugins, and so the session hint and `feature-task.sh`) now accepts a `forge` only if its `--version` reads `forge X.Y.Z`, as every NXTG forge release does. The probe is bounded to 2 s (background and poll, so it also works with macOS's bash 3.2 and no `timeout`), and a candidate that is slower counts as not NXTG forge. Other programs named `forge`, such as Atlassian's and Laravel's CLIs, used to be run as `forge mcp`, fail, and show as a failed server cached for 15 minutes. Now the search continues past them, and if no NXTG forge is found the stand-in names the other program and the fix, including `FORGE_BIN`.
- The orchestrator tools' full names change from `mcp__plugin_nxtg-forge_orchestrator-mcp__*` to `mcp__plugin_nxtg-forge-orchestrator_orchestrator-mcp__*`. Nothing in the plugin names them in full: the commands use the short names, and the `/nxtg-forge:feature` Stop gate matches the suffix.
- The session hook still tells Claude, once per session, that the orchestrator is optional and the one command that adds it. With `forge` absent: `curl -fsSL https://forge.nxtg.ai/install.sh | sh`. With `forge` installed but the companion not: `claude plugin install nxtg-forge-orchestrator@nxtg-forge`. With both: nothing. The hook reads Claude Code's `installed_plugins.json`. It is printed even with `FORGE_QUIET_HOOKS=1`: it is one line of context Claude needs in every session, not progress output.

### Fixed

- **semgrep-mcp no longer shows as a failed server when uv is installed** (DIRECTIVE-NXTG-20261014-11 part 4).
  - The published `semgrep-mcp` (0.9.0) exits 1 at import (`ImportError: cannot import name 'eval_type_backport'` from pydantic) before it answers, so `exec uvx semgrep-mcp` left Claude Code with "MCP server failed", cached for 15 minutes.
  - `servers/semgrep-mcp/start.sh` now runs the upstream behind a pure-bash guard. It buffers what the client sends and forwards it. If the upstream exits before its first stdout line, the buffer is replayed to the stand-in, which answers with no tools and says how to see the error (`uvx --refresh semgrep-mcp`). Once the upstream has answered, both directions are relayed unchanged. The same guard covers a `semgrep-mcp` on the PATH.
  - The guard is written for bash 3.2, the stock macOS `/bin/bash` that `.mcp.json`'s plain `bash` runs: no `coproc`, no `{fd}` allocation, no fractional `read -t`. Its parts signal each other, and the session runs as its own process group. Checked under the official `bash:3.2` image and bash 5.1.
  - SIGTERM to the launcher ends it and every process under it, both while relaying a running upstream and while the stand-in serves (PR #92 review M-1).
  - No version pin ships: `--with 'pydantic<2.12'` gets past the import, but the server then exits in its startup unless a `semgrep` CLI is on the PATH.

### Hardening from the codex review of v3.13.1 (eb5499d), DIRECTIVE-NXTG-20261014-09

### Fixed

- **`tools/call` validates its params before any tool runs** (M1). v3.13.0 got this from the MCP SDK; v3.13.1's own loop checked only the tool name, so `"arguments": "invalid"` ran the project's tests and `forge_open_dashboard` wrote a dashboard file. `params` must be an object, `name` a string, and `arguments` an object or absent; anything else (a string, an array, `null`, a number) gets JSON-RPC error -32602 and no tool runs.
- **A frame that is not JSON-RPC 2.0 is rejected** (L2). A message without `"jsonrpc": "2.0"` (missing, or `"1.0"`) gets -32600 Invalid Request and is never dispatched; v3.13.1 ran it.
- **`forge_open_dashboard` honours `BROWSER` again** (M2). v3.13.1 replaced the `open` package, whose bundled `xdg-open` read `BROWSER`, with the system opener, so a Linux machine with `BROWSER` set and no `xdg-open` stopped opening the dashboard. The order is now: `BROWSER` (entries separated by `:`, `%s` replaced by the file path or the path appended, run without a shell), then the system opener (`xdg-open`, `open`, `start`; skipped on WSL), then on WSL PowerShell and `wslview`, then the path hint.

### Changed

- **`/nxtg-forge:feature` creates its orchestrator task through MCP** (DIRECTIVE-NXTG-20261014-11 part 3, C7 as registered). Step 4.2 calls `forge_create_task` (forge 1.7.0 and later) with the feature title and description, then claims the returned `task_id`. The `feature-task.sh` helper (`forge plan --generate --spec`) is used only when that tool is not available. If the tool returns an error or no `task_id`, Step 4.2 falls back to the helper. The feature Stop gate takes the task id from the `forge_create_task` result, counts an errored or id-less create as no task, and its "no task" message names the MCP tool first.
- **`start.sh` starts Node once** (L1). It no longer runs a separate `node -p process.versions.node` before the server; `index.mjs` checks the version itself and, on a Node older than 20, hands stdin/stdout to the same no-tools stand-in, so the handshake still completes and nothing is cached as a failed start. Measured on this host, fresh `bash start.sh` to the initialize reply, n=15 each: unloaded p50 41.9 → 27.0 ms; with `taskset -c 0,1` and 8 busy processes on those cores, p50 235.8 → 120.8 ms. Real Node 18.20.8 gets the stand-in (exit 0, 0 tools); Node 20.10.0 gets all 8 tools.

### Tests

- New: malformed `arguments` (string, array, `null`, number) are rejected with no trace of `forge_run_tests` or `forge_open_dashboard` having run, with a valid call as the positive control; non-2.0 frames, in process and through `start.sh`; `BROWSER` parsing, order and fall-through, plus a real `BROWSER` program receiving the path; one Node start per launch on Node 20+ and the old-Node stand-in decided inside that one process.
- vitest 326 → 344.

---

## [3.13.1] — 2026-10-14

Fixes the alpha outside re-run's C1 failure: in the first Claude Code session after a fresh install, `governance-mcp` was listed as `pending` with none of its tools, because its first launch ran `npm install`. No new commands, agents, skills, hooks or tools. One compatibility change: `forge_open_dashboard` stopped using the `open` package and opens the file with the system opener (`xdg-open`, `open` or `start`), so on Linux without `xdg-open` it no longer opens a browser, and `BROWSER` is not honoured. (This line said "no breaking changes" until the codex review of eb5499d showed the opener change; `BROWSER` is honoured again in [Unreleased].)

### Fixed

- **governance-mcp has no runtime dependencies, so it connects in the first session after install** (#79, DIRECTIVE-NXTG-20261014-01).
  - Claude Code (2.1.299) lists a plugin MCP server as `pending` if it has not answered within about 1.5–2 s of launch (measured: an answer at 1500 ms is connected, at 2000 ms pending). On a cold npm cache the first-run install of the MCP SDK took longer than that on CLX9.
  - `index.mjs` now speaks MCP over stdio itself instead of through the SDK. `forge_open_dashboard` opens the file with the system's `xdg-open`, `open` or `start` instead of the `open` package; on WSL it goes straight to PowerShell, then `wslview`, then a URL to paste. `start.sh` checks for Node 20 and never runs npm.
  - Reproduced in fresh ubuntu:24.04 containers with a cold npm cache. On CLX9, before: 3 of 3 first sessions `pending` with 0 governance tools. After: 3 of 3 `connected` with all 8.
- **The server starts on Node 20.0–20.10.** It used an API added in Node 20.11, so on those versions it crashed at load instead of starting or showing the stand-in. This bug predates 3.13.0.
- **A large reply is not cut off** when a client closes stdin right after its last request; the server exits only after its output has flushed.

### Tests

- A no-model first-launch test installs the plugin from its tracked files, with an empty npm cache and an npm registry that never answers. It requires `initialize` plus all 8 governance tools within 1000 ms. A red control runs 3.13.0's launcher under the same conditions, and it is still installing when the window closes.
- MCP conformance is judged by the SDK's own client, plus raw-frame cases: notifications, unknown methods, malformed JSON, id types, version negotiation, and stdout purity.
- vitest 304 → 326, L1 16, L2 30, L3 26, binding 5.

---

## [3.13.0] — 2026-10-13

Fixes alpha run 5's C2 failure (F-O, the status report was not printed) and C3 failure (F-P, gap-analysis gave no dimensions). The required output of `/nxtg-forge:status`, `/nxtg-forge:gap-analysis` and `/nxtg-forge:feature` is now computed by code or enforced by a check. MINOR: one new Stop hook. No new commands, agents or skills; no breaking changes.

### Added

- **A Stop check on required command output** (`hooks/scripts/required-output.sh`, `scripts/required-output.mjs`, DIRECTIVE-NXTG-20261013-21).
  - It runs only for turns of `/nxtg-forge:status`, `/nxtg-forge:gap-analysis` and `/nxtg-forge:feature`. Every other turn ends as before.
  - For status and gap-analysis it compares the reply with the computed report line by line. If a line is missing or misquoted, it blocks the turn and quotes the missing lines, at most 3 times per turn.
  - For feature it reads the orchestrator's own task record (`.forge/tasks/<id>.json`), never the transcript. A turn passes when that task is claimed and completed by claude and then read back, or when it says `No task created: <reason>` or `Task <id> left claimed: <reason>`. A turn that writes `.forge/tasks/` itself is refused.
  - Each block appears in stream-json as a `user` row with `isSynthetic: true`, and with `--include-hook-events` as a Stop `hook_response` row.

### Changed

- **`/nxtg-forge:status` prints a report computed by code** (`scripts/status-report.mjs`): summary verdict with the top findings, changes since the last run (snapshot under `$XDG_STATE_HOME/nxtg-forge/status/`), git, health by dimension, tests, governance, orchestrator, tooling, next actions with commands, and provenance. ASCII, 80 columns, aligned tables. `--json` carries the same data. The orchestrator line is unchanged from 3.12.1.
- **`/nxtg-forge:gap-analysis` prints its five dimensions computed by code** (`scripts/gap-report.mjs`) first; the model's own review follows, labelled with no accuracy claim. The "Proceed?" question before the analysis is gone.
- **`scripts/feature-task.sh`** prints the new task's `task_id=` and finds the project's `.forge/` from a subdirectory.

### Tests

- No-model tests for each required section: present, missing, and changed content, each with a mutant that turns it red, including a heading-only mutant and a "trusts the transcript" mutant for feature.
- vitest 214 → 304, L1 16, L2 30, L3 26, binding 5.
- 3 headless runs each of status, gap-analysis and feature after a marketplace install: 9/9, no blocks. A control run of each gate fired once and resolved.

---

## [3.12.1] — 2026-10-13

Fixes alpha run 4's C6 failure (F-N): `/nxtg-forge:status` called a connected but not-initialized orchestrator "Not connected". No new commands, agents, skills or hooks; no breaking changes.

### Fixed

- **The status orchestrator line is computed by code, not worded by the model** (F-N, DIRECTIVE-NXTG-20261013-20).
  - `scripts/orchestrator-status.mjs` starts the plugin's own orchestrator launcher, calls `tools/list` and `forge_get_state` over MCP, and maps the results to one exact line: not installed, connected but not initialized here, connected, or an error line.
  - A server that never answers is reported as "did not respond", never as "not installed".
  - `/nxtg-forge:status` and `/nxtg-forge:status-enhanced` run it as a `!` step and print its line as given. `--json` `"orchestrator"` takes the same value, and a fixed line covers a step that did not run (#75).

### Tests

- **A no-model test** feeds recorded tool results to the script: the exact run-4 `forge_get_state` result, and replies recorded from the published forge 1.6.3. It asserts the exact line for each state. A mutant that maps "not initialized" to "not installed" turns it red.
- End-to-end probes cover fake servers, the real stand-in, a hang, a crash, garbage output and a missing launcher.
- L2 leg H runs the script on forge 1.6.3 before and after `forge init`.
- vitest 196 → 214, L2 28 → 30, L1 16, L3 26, binding 5.

## [3.12.0] — 2026-10-13

Forge is labelled a Public preview everywhere, a new opt-in enforced task, the two review commands demoted to optional prompts with no accuracy claim, the feature command recording the completing agent, and today's tool support stated with its build marker. Adds one command (`/nxtg-forge:task`) and one hook script; no breaking changes.

### Added

- **Enforced task (`/nxtg-forge:task`, `scripts/forge-task.mjs`, hook `task-enforce.sh`).** It is opt-in: `/nxtg-forge:task begin`, `FORGE_ENFORCE=implement`, or `.claude/forge-enforce.json`. While a task is active:
  - A PreToolUse guard refuses edits to the test files that existed at begin, and to test-runner config.
  - A Stop gate blocks until the test command recorded at begin passes, with the tests, the command and the modules it imports unchanged. It also ends the task when a conflict report checks out against the base commit.
  - The gate is bounded: after 5 blocked stops the task ends as `unearned`.
  - It does not check that the tests cover new behaviour, or the installed runtime. The README lists the gaps (#70, DIRECTIVE-NXTG-20261013-16 A).

### Changed

- **Stage label: Public preview** (distribution public, maturity pre-alpha), replacing "internal".
  - `STAGE` now records both axes, and `check-stage.sh` derives the label from them.
  - README, CHANGELOG, `/nxtg-forge:status`, marketplace.json and both plugin.json files now say Public preview (#71).
- **`/nxtg-forge:gap-analysis` and `/nxtg-forge:crucible-audit` are optional review prompts with no accuracy claim.** The fixture evidence is cited with its n. A test scans `docs/**`, the README and FORGE-DIFFERENTIATORS for effectiveness claims (#69, -16 B).
- **`/nxtg-forge:feature` passes `agent: "claude"` when it completes its task**, so forge 1.6.3 records `completed_by` (#68).
- **Tool support as of today:** "for Claude Code; Codex CLI as a task runner; Gemini CLI support in development (build B1, target 2026-10-27)".
  - Updated in the README and every docs line that claimed more.
  - Lines that said Forge detects or installs Gemini CLI now name `agy`, which is what the orchestrator detects and runs (#72, #73).
- plugin.json says "drift detection (needs a configured model)".
- The README gains a dated Node.js 20+ marker beside "Zero-dependency" and a `cd forge-ui` in the L3 install line (#71).

### Tests

- vitest 158 → 196. The L2 journey goes from 27 to 28 and pins forge **1.6.3**. L1 16, L3 26, binding 5.
- The enforced task has 25 tests (cases C1–C16) with 8 mutants. Live wiring was checked on real Claude Code 2.1.296.

## [3.11.2] — 2026-10-13

`/nxtg-forge:feature` keeps a user's existing plan, and the README's component table matches what ships. No new MCP tools, commands, agents or skills; no breaking changes.

### Fixed

- **`/nxtg-forge:feature` keeps an existing `.forge/plan.md`.**
  - `forge plan --generate` rewrites `plan.md` with only that run's tasks, so in 3.11.0 and 3.11.1 the feature command replaced a user's plan.
  - `scripts/feature-task.sh` now copies the plan to `.forge/feature-requests/F-NNN.plan-before.md`. It then writes the plan back with the feature's plan appended below it, and restores the plan if forge fails. The command tells the user where the copy is.
  - `feature.md` gains an Anti-Patterns list (#66).
- **README component table:** Knowledge skills 33 → 27 and Governance hooks 9 → 8, the counts that ship. A test now checks every row against the tree (#65).

### Tests

- vitest 155 → 158.
- The L2 journey goes from 22 to 27 checks: leg G seeds a plan, runs the feature path on real forge 1.6.2, and checks that the plan is kept, the task is appended, the backup matches, and `forge_get_plan` returns both.

## [3.11.1] — 2026-10-13

Fixes from forge-pm's pre-run check of v3.11.0 for alpha run 3, and alpha run 2's F-J. No new MCP tools, commands, agents or skills; no breaking changes.

### Fixed

- **`/nxtg-forge:feature` reaches its task step.**
  - In 3.11.0, Step 4's approve branch said "Proceed to Step 5", which jumped over Step 4.2, where the orchestrator task is created and claimed. It now proceeds to Step 4.2.
  - When no one can be asked (`claude -p`, or AskUserQuestion is unavailable), Steps 1 and 4 no longer stop. Step 4 says "No one to confirm with; proceeding with the plan as written" and proceeds to Step 4.2.
  - Step 4.2 is required whenever the orchestrator tools are available (#62).
- **`/nxtg-forge:status` counts from the installed plugin.**
  - It printed a hard-coded "23" agents; the plugin ships 33.
  - Status and status-enhanced now run one count command against the plugin directory, covering agents, commands, skills, hook scripts and hook registrations. Status prints "Hooks: 12 scripts in 23 registrations" and lists all 12 hook scripts, where before it listed 7 and left out the 4 blocking guards and the Semgrep scan.
  - The plugin description's "23 hooks" counts registrations, as CI already checks (#63).

### Tests

- vitest 144 → 155: `feature-routing.test.mjs` (4) reads the command's step links and fails if any path skips Step 4.2. `count-parity.test.mjs` (7) compares every count with the tree.
- The L2/L3 journeys are pinned to forge 1.6.2, the version users install (#61).

## [3.11.0] — 2026-10-13

Fixes from alpha run 2 (fresh `ubuntu:24.04`, forge 1.6.2, plugin 3.10.7). After `forge init`, the plugin still said Forge was not set up, and `/nxtg-forge:feature` created no orchestrator task. No new MCP tools, agents or skills; no breaking changes.

### Added

- **`/nxtg-forge:feature` tracks each feature as an orchestrator task.**
  - When the orchestrator tools are available, the command runs `scripts/feature-task.sh`. It writes `.forge/feature-requests/F-NNN.md` with exactly one `## <title>` heading, then runs `forge plan --generate --spec` on that file, with stdin closed, which creates one task.
  - The command finds the task with `forge_get_tasks` by title, claims it as `claude`, and completes it with a `result_summary`.
  - It never runs a bare `plan --generate`, which plans from the README's headings.
  - Without `.forge/`, it says once that `forge init` enables task tracking and does the work anyway.
  - Each run rewrites `.forge/plan.md` with only that feature's task; earlier task files are kept (#59).

### Fixed

- **A project set up by `forge init` is set up for the plugin too.**
  - `forge init` writes `.forge/governance.json`; the plugin read only `.claude/governance.json`. So after `forge init`, every prompt said "No governance.json found", and status said not initialized.
  - Either file now counts, and `.claude/` is read first. The pre-task hook, `forge_get_governance_state` and the health score's Governance check accept both, and so do status, status-enhanced, command-center, dashboard, init and feature.
  - Nothing in the plugin writes under `.forge/`. The frozen committed-tree score (rubric v1.0) still keys on `.claude/governance.json` (#58).
- **`/nxtg-forge:feature` no longer skips the orchestrator because governance.json is missing.** Orchestrator use depends only on whether its tools are available (#58, #59).

### Tests

- vitest 127 → 144: `governance-location.test.mjs` (8) and `feature-task.test.mjs` (9).
- The L2 journey goes from 15 to 22 checks, using the real `forge`. Leg E runs `forge init` alone, then reads the state tool and the hook. Leg F runs the feature loop: init, helper, task by title, claim, complete, then checks the task shows completed by `claude`.

## [3.10.7] — 2026-10-11

Clean-machine fixes from alpha run 1, on a fresh `ubuntu:24.04` with Claude Code 2.1.296. There, all three plugin MCP servers showed `failed`. After `install.sh`, the orchestrator stayed unavailable. The blocking security guards allowed every call. No new MCP tools, commands, agents or skills; no breaking changes.

### Fixed

- **Plugin MCP servers no longer fail when their runtime is missing.**
  - Claude Code caches a failed MCP start for 15 minutes, across sessions. So a user who installed `forge` after the plugin still saw no orchestrator.
  - Each server now starts through a launcher in `servers/*/start.sh`. When the launcher's runtime is missing, it starts a stand-in (`servers/lib/unavailable-mcp.sh`, pure bash).
  - The stand-in connects with no tools and tells Claude what to install. Nothing is cached, and the next session starts the real server (#55).
- **`governance-mcp` needs Node.js 20 or newer, and says so.** The launcher checks for Node ≥ 20 and npm before the first-run install (the `open` dependency requires Node 20). A failed install also starts the stand-in rather than exiting. The first-run install skips dev dependencies (#55).
- **`orchestrator-mcp` finds `forge` off the PATH.** It looks in this order: `FORGE_BIN`, PATH, `FORGE_INSTALL_DIR`, `~/.local/bin`, `~/.cargo/bin`. So a `forge` installed by the documented one-liner connects in the next session without a PATH change (#55).
- **`semgrep-mcp`** tries `semgrep-mcp`, then `uvx`, then says what to install (#55).
- **`/nxtg-forge:status`** now separates "connected; not initialized here, run `forge init`" from "not installed". When the governance tools are absent, it prints "Not scored" with the reason, and never an estimated score (#55).
- **The 4 blocking security guards no longer allow every call when `jq` is missing.**
  - They read their input with `jq`, otherwise with a POSIX `awk` decoder. When they can't read it, they block and say why.
  - Before this fix, a machine without `jq` allowed `rm -rf /`, reads of `~/.ssh/id_rsa`, `eval(input())` and concatenated SQL (#56).
- **The pre-task hook says once per session what is off and how to turn it on:** Node, the orchestrator, Semgrep, and a missing JSON reader for the guards (#55, #56).

### Docs

- The README's "No dependencies. No runtime." claim is replaced by a table of what each part needs. Matching changes in `docs/C-02-quick-start-l1.md`, `docs/LEVELS.md` and `docs/README.md` (#55, #56).

### Tests

- `tests/launchers.test.mjs` (9) and `tests/security-guards.test.mjs` (39; three arms: `jq`, `awk` only, neither).
- The L1 and L2 harnesses assert the stand-in handshake and that `forge` is found off the PATH. vitest 79 → 127, L1 15 → 16 (#55, #56).

---

## [3.10.6] — 2026-10-08

Documentation and metadata fixes. Every command the docs teach now resolves in an installed plugin, and the plugin description states true counts. No new MCP tools, commands, agents or skills; no breaking changes.

### Fixed

- **Command names: use `/nxtg-forge:<command>`, not `/forge:<command>`.** Claude Code namespaces plugin commands by the plugin `name`, which is `nxtg-forge`, so `/forge:*` has not resolved since 3.6 (`a1a0cb0`). A sandbox install of 3.10.5 proved it: `/nxtg-forge:status` runs, while `/forge:status` reports "isn't installed in this session". README, `docs/**`, `UAT-GUIDE.md`, `CLAUDE.md`, and the plugin's commands, skills and agents now teach the working form, and so do the hint text in hooks and the governance-mcp dashboard and messages. The dead `/enable-forge` now points to `/nxtg-forge:command-center` (#49, #51).
- **Plugin description:** it now says "23 hooks (4 blocking security guards + Semgrep scanning)" instead of "13 security hooks". `hooks.json` registers 23 hooks; the 4 PreToolUse `security-*` guards block, and the Semgrep scan is advisory (#52).
- **`CLAUDE.md`:** it no longer says the plugin spawns or opens forge-ui. `/nxtg-forge:dashboard` writes a static HTML snapshot (#51).

### CI

- `check-command-namespace.py` (required job `Validate Plugin`) fails when a shipped surface names a Forge command under another namespace or a former name, names a command or skill that does not exist, or when the manifests disagree on the plugin name. Its command set matches the installed registry (#49, #51).
- `check-description-counts.py` (required job `Validate Plugin`) fails when a count in the plugin description drifts from the tree (#52).

### Repository

- `.claude/settings.json`: `ALIGNMENT_AGENT=forge-plugin`, matching the development pane's lane. Development tooling only; it does not affect installed users (#53).

## [3.10.5] — 2026-10-07

Compatibility with **forge-ui v3.4.1**, which now requires authentication on every `/api` route (GHSA-rc7c-r55p-923j), plus the hardening and governance work since v3.10.4. No new MCP tools, commands, agents or skills; no breaking changes.

### Fixed

- **`verify-governance` skill: the sentinel log call works against forge-ui v3.4.1.** It used to get `401`. It now authenticates as a local client (forge-ui `docs/api/LOCAL-CLIENT-AUTH.md`): the token is read from its file inside a pipe (`printf` → `curl -K -`), so it never reaches a command line, the terminal or the transcript. The call uses `127.0.0.1` and prints only the HTTP status (#47).
- **`browser-debugging` skill:** the health check authenticates. It used to get `401` from v3.4.1 and never report "API up". Both curls now time out (`-m 5`) instead of hanging on a dead WSL2 `localhost` port. A one-line sign-in step was added: the user runs forge-ui's `print-auth-url` in their own terminal, not through Claude (#47).
- **`core-nxtg-forge` skill:** removed the false claim that `/forge:dashboard` spawns forge-ui. `/forge:dashboard` opens a static HTML snapshot and needs no server; forge-ui runs from its own repo (#47).
- **governance-mcp dependencies:** cleared all high/critical npm advisories (`@modelcontextprotocol/sdk`, `fast-uri`, `ip-address`, `nanoid`, `source-map-js`, `proxy-addr`). This is a lockfile-only change with no dependency-range changes (#38).

### Added

- **Release stage:** a root `STAGE` file (`internal`) is the one constant. The README badge and stage line, this CHANGELOG, the plugin and marketplace descriptions, and `/forge:status` (including `--json`) all state it, and CI fails if any surface disagrees (#44).
- **Deterministic governance score (library):** `getGovernanceScore()` and the frozen `GOVERNANCE_SCORE_RUBRIC` v1.0 in governance-mcp. It scores committed-tree checks only, out of 90, and two runs on the same HEAD give byte-identical results. It is not exposed as an MCP tool (`728674c`).

### Tests and CI

- **L3 harness under forge-ui v3.4.1:** it authenticates as a local client (an in-memory token, a Bearer header, readiness on an authenticated `200`). New legs:
  - **A0:** six probes with no credential, a wrong credential or a foreign Origin must be refused, with no project data in the response.
  - **D:** runs the two skills' snippets verbatim, with and without the token.
  - 26/26 against v3.4.1 (#46, #47).
- **Node `-16` binding contract** pinned with tests (`01553bb`).
- **CI:**
  - `main` is PR-only with 7 required checks and `enforce_admins`.
  - The CLA bot writes signatures to its own `cla-signatures` branch.
  - PR Summary uses `GITHUB_TOKEN` (#39).

## [3.10.4] — 2026-07-19

The **G-09 integration-harness suite** — machine-tested, CI-adoptable end-to-end coverage for all three Forge products at the three deployment tiers (L1 plugin-standalone · L2 plugin+orchestrator · L3 plugin+orchestrator+forge-ui). **Test infrastructure only — no runtime, tool, agent, command, or skill changes** (counts unchanged). Each leg was built refute-first and independently Codex-gated.

### Added

- **L1 integration harness** (`tests/integration/l1-journey.mjs`, DIRECTIVE-…-10) — boots the real `governance-mcp` over stdio via `start.sh` against a clean temp fixture: handshake `serverVersion == package.json`, `tools/list ==` the 8 Node tools (exposes `forge_get_governance_health`, **not** the orchestrator's `forge_get_health`), every tool shaped + fixture-bound, and the Lego-Snap degrade/resolve invariant. Codex-cleared first-round.
- **L2 integration harness** (`tests/integration/l2-journey.mjs`, DIRECTIVE-…-11) — boots **both** MCP servers (Node governance + Rust `forge mcp`) from their verbatim `.mcp.json` specs against one fixture with the real pinned `forge` binary: dual handshake + full surfaces (8 Node + 11 Rust, live counts), cross-server contract (both health tools shaped + **distinct shapes** = the G-04 no-collision proven live; identity bound on both sides), and the task lifecycle `get→claim→complete` with a durable-state value-proof (`state.json` `task_summary` + `tasks/*.json` + newly-appended `events.jsonl` records). Codex-cleared (regate-12).
- **L3 integration harness** (`tests/integration/l3-journey.mjs`, DIRECTIVE-…-13) — the "Ship Lord" journey: the plugin orchestrator MCP **and** forge-ui's live API+WS server snapped together against one fixture. Proves the dx-journeys cross-product contract (`data.health.score === Math.round(orchestrator forge_get_health.health_score)` with `source === "orchestrator"`; a fallback to forge-ui's own `"estimate"` computation is the named finding `UI_HEALTH_CONTRACT_DRIFT`), canonical identity binding (`data.project.name === .forge/state.json.project_name`), and a live WS round-trip (`state.update` + `ping`/`pong`) plus MCP→UI reflection. forge-ui is a **test-fixture dep** (booted from its repo, never modified); its global `~/.forge` bookkeeping is redirected to a throwaway `HOME` so the operator's real `~/.forge` stays byte-identical, and teardown reaps the forge-ui child by its own pid (never `pkill`-by-name — a concurrent forge-ui session may be live).
- **Shared pure-check library** (`tests/lib/checks.mjs`) invoked by BOTH the live journeys and the seeded-defect controls — the tested logic is the shipped logic (no parallel reimplementation). Seeded-defect controls (`version-surface`, `l1-checks`, `l2-checks`, `l3-checks`) make each leg fail deterministically on a planted defect.
- **One entrypoint**: `npm test` = `vitest run` → live L1 → live L2 → live L3. New `test:l1` / `test:l2` / `test:l3` run a single live leg. `UAT-GUIDE.md` §13 documents all three.

### Fixed

- **L2 harness — 3 refute-first false-greens** (Codex regate-11, cured on `c6cdc26`): (C1) the harness now **executes the `.mcp.json` env contract verbatim** — a misconfigured `FORGE_PROJECT_ROOT` binds the wrong project and FAILS the identity check (was masked by a hardcoded root); (C2) the temp fixture is removed on **any** setup-command failure (no leak); (C3) the lifecycle check requires **newly-appended** `task_assigned`+`task_completed` records **scoped to the task id** (was satisfiable by pre-existing unscoped event types).
- **L3 harness — 2 topology/validation gaps** (Codex regate-13, cured on `e3294b0`): (C1) the "three products simultaneously live" topology now **actually starts governance-mcp** — the prior build ran orchestrator + forge-ui only (execve-traced zero governance-mcp executions); governance-mcp now boots from its `.mcp.json` spec alongside the other two, with its handshake, fixture identity, and health surface proven while all three are concurrently live (re-verified by an execve trace showing `start.sh`, `forge mcp`, and `api-server.ts` all execute). (C2) `checkUiIdentity` compares **normalized/real paths for equality**, not string containment — a prefix-sharing sibling (`…-fixture-abc-stale`) no longer passes for `…-fixture-abc`.
- **L3 harness — never repair product state to pass** (Codex regate-14, cured on `8d40e64`): the earlier build wrote identity back into the fixture's `.claude/governance.json` after forge-ui's migration mangled it, then asserted green — a gate fixing the product. Removed; the governance leg now **fails honestly** on divergence and records the finding, never mutating product-owned state.
- **L3 harness — assert the FULL contract, not just identity** (Codex regate-15, cured on `f843451`): the post-boot check verified only `project.name` while the fixture seeded empty `workstreams`/`qualityGates` + no `metrics`, so deleting those post-boot stayed green. Now seeds non-empty sentinels for every contract field and asserts their exact post-boot values via `forge_get_governance_state` (`checkGovernanceContract`), with a seeded control replaying the deletion attack.

### Cross-product finding surfaced + resolved (L3 three-product topology)

- **`GOVERNANCE_SCHEMA_DIVERGENCE`** — the L3 harness (running governance-mcp + orchestrator + forge-ui against one fixture) surfaced that forge-ui's startup migration rewrote `.claude/governance.json` (`{project:{name},workstreams,qualityGates}` → `{version,constitution}`), **dropping the fields the plugin's governance-mcp reads** (`project.name` identity, `workstreams`, `qualityGates` — `tools.mjs:108-125`). The harness records the finding and **fails honestly — it never repairs product-owned state to pass** (Codex regate-14). The exact contract governance-mcp consumes was published as `docs/governance-mcp-governance-json-contract.md`. **Resolved:** forge-ui round-trips the contract as of forge-ui `c4c55e6` (DIRECTIVE-NXTG-20260719-18, Leg B — it now migrates a foreign `governance.json` instead of reseeding it); the L3 governance identity leg validates the round-trip end-to-end (16/16, zero test-side mutation).

### Gate

- **vitest 66/66** · **live L1 15/15 · L2 15/15 · L3 16/16** · adversarial self-probe on each leg: missing/wrong `forge` binary, missing forge-ui checkout, estimate-source health drift, a wrong `.mcp.json` env, and the governance-contract deletion attack all **fail closed with named findings**; clean runs leave `~/.forge` byte-identical, zero orphaned processes, and zero leftover temp dirs.
- **Codex verdicts — full trilogy cleared:** L1 cleared first-round; L2 cleared regate-12 (all three regate-11 cures instrument-replay-verified); L3 cleared **SHIP** at `f843451` (regate-14 repair-deletion + regate-15 full-contract cures verified, the live deletion attack replayed and fails correctly). G-09 complete.
- **Local/Codex verification** substitutes for CI while GitHub Actions is org-wide billing-locked (per the v3.4.0 precedent): each leg was independently reproduced by Codex from a detached checkout; `gh release create` is an API call unaffected by the Actions lock.

### CI adoption (verbatim requirements for the CI-unlock directive)

`npm test` is CI-adoptable **unmodified** once GitHub Actions billing is unlocked, provided the runner supplies:

- **L2 + L3**: the **pinned `forge` binary v1.5.2** on `PATH` (test-fixture dependency, not a package dependency; absence/mismatch is a deterministic `FORGE_ABSENT`/`WRONG_BINARY_VERSION` failure, not a skip).
- **L3 additionally**: a **forge-ui checkout with dependencies installed**, located at the sibling path or `FORGE_UI_DIR`, plus **`127.0.0.1` (localhost) network access** for the forge-ui HTTP/WebSocket server on an ephemeral port.

---

## [3.10.3] — 2026-07-18

Completes the v3.10.2 health-tool rename in **user-facing docs** (Codex Wave-1 gate finding 2) and adds a contract test so it cannot regress. Docs-and-test only; no runtime/tool changes. Passed independent Codex re-gate (round 4, on `b2c8637`) after three hardening rounds.

### Fixed

- **Node-health misattribution in released guidance** — three user-facing docs still advertised the removed name `forge_get_health` as the Node/L1 governance tool (following them reached the Rust tool at L2, or an unknown tool at L1). Corrected to `forge_get_governance_health`:
  - `docs/C-02-quick-start-l1.md:70` (the L1 "8 governance tools" table)
  - `docs/GLOSSARY.md:59` ("Computed by the governance-mcp server via …")
  - `UAT-GUIDE.md:422` (the governance-mcp tool list)
- **Repo-wide sweep** also fixed `skills/core-nxtg-forge/SKILL.md` — it still claimed "`forge_get_health` exists on both surfaces" (false; contradicted its own later line) and conflated the two tools' score computation. Now states the distinct names + servers and each tool's actual source.

### Added

- **`tests/tool-attribution-contract.test.mjs`** — a contract test that (1) asserts at runtime that governance-mcp exposes `forge_get_governance_health` and **not** `forge_get_health`, and (2) classifies every bare `forge_get_health` reference in the repo's docs by server/level and **fails on any Node/L1 misattribution**.
  - **Hardened after Codex re-gate round 2**: a ±5-line-block classifier resolved as orchestrator whenever *any* orchestrator signal appeared, so an explicit Node/L1 sentence could hide behind a nearby "orchestrator" word. Now resolves at the **line (sentence / table-row)** level and rejects ambiguous blocks. Codex's round-2 mutation pinned as a negative fixture.
  - **Hardened again after Codex re-gate round 3**: nearest-signal resolution conflated **ownership** with **availability** — "At L1, use the orchestrator tool `forge_get_health`" passed because the (correct) orchestrator ownership token was nearest, masking an impossible L1-availability claim. The classifier now models **ownership and availability as two independent axes**, each resolved by the signal nearest the token; a `forge_get_health` occurrence fails if **either** a Node-ownership **or** an L1-availability signal is nearest (a correct owner never rescues a bad availability claim). Backticks are normalized so code-span qualifiers (`` `forge` binary ``) are seen. Codex's round-3 input pinned as a second negative fixture, plus a **12-case adversarial neighbor matrix** (both axes, masking, phrasing variants, and the legitimate "signal binds to the other tool" case) so a future round extends the table rather than rediscovering a gap.

### Gate

- vitest **50/50** pass (44 + 6 contract: runtime + repo-scan + round-2 fixture + round-3 fixture + positive control + adversarial matrix) · zero user-facing docs misattribute `forge_get_health` (Node ownership or L1 availability) · both prior false-negatives closed.

---

## [3.10.2] — 2026-07-18

Plugin hardening — health-tool routing correctness + manifest/handshake drift (DIRECTIVE-NXTG-20260718-01, deep-dive G-01/G-10). No new features; agent/command/skill counts unchanged.

### Fixed

- **Health-tool routing mismatch (G-01)** — five agent/command surfaces named the plugin's Node `forge_get_governance_health` (0-100 code-quality score, no drift) while their prose promised orchestrator *drift* semantics, so the orchestrator's `forge_get_health` (5-dimension + drift) went uncalled and drift detection silently degraded for L2 users. Repointed the drift-semantics references to orchestrator `forge_get_health` with an explicit L1 fallback to the always-available Node `forge_get_governance_health` (honors the Lego Snap): `agents/detective.md`, `agents/orchestrator.md` (×3), `commands/status.md`, `commands/gap-analysis.md`, `commands/status-enhanced.md`.
  - `commands/status.md` additionally split the always-on Node health-score call (new §4c — feeds the Health dimension bars, which parse the Node tool's `checks[]` shape) out from the orchestrator-conditional §4b, fixing a latent bug where the L1 health bars had no data source when the `forge` binary was absent.
  - `commands/dashboard.md` intentionally keeps `forge_get_governance_health`: it renders the governance dashboard's 0-100 score (not drift), so the Node tool is the correct routing there.
- **MCP handshake version hardcoded (G-10)** — `servers/governance-mcp/index.mjs` advertised a static `"3.0.0"` in the MCP `Server` handshake; now derives from the exported `serverVersion` (reads `package.json`), so it tracks releases automatically.
- **`start.sh` project-root override (G-10)** — `export FORGE_PROJECT_ROOT="$(pwd)"` clobbered the value `.mcp.json` passes via `${CLAUDE_PROJECT_DIR}`. Now `${FORGE_PROJECT_ROOT:-$(pwd)}` (honor the injected env, keep pwd as the direct-run fallback).

### Changed

- **Version-manifest drift (G-10)** — root `.claude-plugin/plugin.json` was stale at 3.7.0; all four version surfaces (root manifest, plugin manifest, `marketplace.json`, `governance-mcp/package.json`) now agree at 3.10.2, and the MCP handshake derives from the same source.
- **`docs/C-12-mcp-tools.md`** — corrected a pervasive mislabel: the doc named the plugin's Node health tool `forge_get_health`, perpetuating a false "both servers expose `forge_get_health`" collision. The Node tool is `forge_get_governance_health` (runtime-verified, `index.mjs`); the two health tools have **distinct names** and there is no runtime collision.

### Gate

- 44/44 vitest pass · 0 npm vulnerabilities · all 4 version surfaces + handshake resolve to 3.10.2 · every orchestrator reference is L2-gated (no L1 error path referencing the orchestrator).

---

## [3.10.1] — 2026-07-14

### Security

- **Cleared all 22 Dependabot alerts** (1 critical, 4 high, 15 moderate, 2 low) on `governance-mcp` — 0 vulnerabilities remaining. All were transitive:
  - **Dev toolchain** (via `vitest`) — bumped `vitest` + `@vitest/coverage-v8` 3.2.4 → 4.1.10, patching the vitest UI RCE (critical), the `vite` `server.fs.deny` bypass (high), and `esbuild`/`launch-editor` (dev-server-only, never shipped).
  - **Runtime transitives** (via `@modelcontextprotocol/sdk`) — `npm audit fix` bumped in-range: `hono` 4.12.16 → 4.12.30, `fast-uri` 3.1.0 → 3.1.3, `qs` 6.15.0 → 6.15.3, `ip-address` 10.1.0 → 10.2.0. Note: the MCP server uses **stdio** transport, so the `hono` HTTP-framework advisories (CORS, cookies, JWT, serve-static traversal) were never reachable; patched regardless.
- 44/44 vitest still pass on vitest 4. Shipped `index.mjs`/`tools.mjs` unchanged.

---

## [3.10.0] — 2026-07-14

### Changed

- **Skill consolidation: 33 → 27 skills** — five duplicate/overlapping clusters merged into single best-in-class survivors (union of unique content, de-duplicated, re-grounded honestly language-generic for end-users' projects rather than tied to a fabricated codebase). Survivors chosen to preserve load-bearing names (no agent preload breaks):
  - `testing` ← absorbed `testing-strategy` + `core-testing`
  - `owasp-security` ← absorbed `security`
  - `architecture` ← absorbed `core-architecture`
  - `coding-standards` ← absorbed `core-coding-standards`
  - `claude-code-framework` ← absorbed `claude-code-best-practices`
- **Agent wiring updated** — `crucible-detective` preload list dropped `core-testing` (its content now lives in `testing`); the `security` agent already preloads the `owasp-security` survivor, so no change needed.
- **CLAUDE.md** — skill count and Skills table updated to the 27-skill roster; `plugin.json` description count corrected.

### Removed

- Deleted 6 merged-away skill directories: `testing-strategy`, `core-testing`, `security`, `core-architecture`, `core-coding-standards`, `claude-code-best-practices`. All their unique content is preserved in the survivors above. If you invoked any of these directly, use the survivor instead.

### Gate

- 44/44 vitest pass · valid YAML across all 27 skills · zero broken cross-references · zero dangling preloads to removed skills · all skills under 500 lines.

---

## [3.9.0] — 2026-07-14

### Changed

- **All 33 skills enhanced to Claude Code SOTA best practices** — fanout of 33 agents (one per skill), each grounded against real repo source, applying the official checklist ([code.claude.com/docs/en/skills](https://code.claude.com/docs/en/skills) + Anthropic engineering guidance):
  - **Routing-rule descriptions** — every `description` rewritten as "what it does + concrete *Use when* triggers with keywords users actually type." Added the valid snake_case `when_to_use` field to 27 skills for extra routing signal.
  - **Progressive disclosure** — the 9 skills over 500 lines (`testing-strategy`, `owasp-security`, `git-workflow`, `domain-knowledge`, `agent-qa-sentinel`, `core-testing`, `agent-platform-builder`, `agent-lead-architect`, `claude-code-best-practices`) split into 28 `reference/*.md` supporting files; SKILL.md bodies are now lean overview + navigation.
  - **Real Gotchas sections** grounded in actual hook scripts, CLI, and MCP source; concrete worked examples replacing abstract rule lists; correct additive `allowed-tools`.
  - **Wiring-safe** — `name`, `disable-model-invocation`, and `user-invocable` preserved verbatim on the 6 load-bearing skills preloaded into agents (`parallel-execution`, `owasp-security`, `crucible-audit`, `testing`, `core-testing`, `ceo-loop`).

### Fixed

- **Fabricated skill content removed (CRITICAL)** — several skills (`architecture`, `core-nxtg-forge`, `runtime-validation`, `git-workflow`, `testing-strategy`, `agent-development`) were template-generated fiction describing a Python "NXTG-Forge" (`forge/domain/`, Click, Jinja2, `di_container`, `.claude/state.json`) with zero correspondence to the real Rust + Node + React repo. Re-grounded against actual source (`.forge/state.json` via `src/core/state.rs`, real lifecycle hooks, real clap CLI); ~4,700 net lines of fabrication removed.
- **`skill-development` frontmatter guidance** — corrected a Gotcha that wrongly listed the valid snake_case `when_to_use` as an ignored field (only camelCase `whenToUse` is ignored).
- **`marketplace.json` version drift** — reconciled from stale `3.6.1` to match the plugin manifest.

### Gate

- 44/44 vitest pass · valid YAML across all 33 skills · zero skill-name changes · zero broken cross-references · all 9 oversized skills now under 500 lines.

---

## [3.8.0] — 2026-07-14

### Fixed

- **Agent colors (CRITICAL)** — `design-vanguard` (pink→purple), `dx-engineer` (teal→cyan), `revenue-architect` (gold→orange), `scout` (amber→orange). All four were silently rejected by Claude Code; agents appeared with no color.
- **Command safety flags (CRITICAL)** — `ceo-loop` and `ceo-loop-cancel` had `disable-model-invocation: false`, allowing Claude to autonomously start or kill a 30–60 min ORBIT governance loop. Both set to `true`.
- **MCP tool collision (CRITICAL)** — `forge_get_health` existed in both governance-mcp and orchestrator-mcp simultaneously. Renamed to `forge_get_governance_health` in governance-mcp and all 9 callers (commands/agents/tests). Eliminates undefined tool resolution behavior on Claude Code v2.1.207+.
- **`.mcp.json` missing `mcpServers` wrapper (CRITICAL)** — All 3 MCP servers were not loading on Claude Code v2.1.207+. Added required top-level wrapper, env injection (`FORGE_PROJECT_ROOT`), timeouts (governance: 15s, orchestrator: 10s, semgrep: 120s), and visible `exit 1` on binary-missing instead of silent `exit 0`.
- **`verify-governance` skill invalid frontmatter (CRITICAL)** — `user_invocable` (underscore, silently ignored) replaced with `user-invocable` (dash); non-existent `triggers:` field removed.
- **Agent model upgrades (HIGH)** — `analytics`, `compliance`, `governance-verifier`, `learning` upgraded from `haiku` to `sonnet`. `planner` upgraded from `sonnet` to `opus`. haiku was causing silent false-negatives in compliance/governance and shallow synthesis in the memory-backed learning agent.
- **Skill `disable-model-invocation` flags (HIGH)** — Added to `codex-framework`, `gemini-framework`, `ceo-loop` (skill), `domain-knowledge`, `skill-development`. Prevents accidental auto-trigger of reference-only and state-machine skills.
- **Hook `NotebookEdit` coverage gap (HIGH)** — `security-secret-shield`, `security-injection-guard`, `security-sql-guard` now cover `NotebookEdit` in PreToolUse (symmetry with Write/Edit). `governance-check` and `security-semgrep-scan` now cover `NotebookEdit` in PostToolUse.
- **governance-mcp `start.sh` silent failure (HIGH)** — Was `exit 0` (silent EOF) when `node_modules` missing or `index.mjs` not found; now `exit 1` with a clear stderr message.

### Added

- **`isolation: worktree`** on `refactor`, `database`, `ui` agents — multi-file operations no longer dirty the main checkout.
- **`Task` tool** added to `integration` and `devops` agents — enables parallel subagent spawning for multi-service work.
- **`Edit` + `TodoWrite`** added to `oracle` agent — oracle now writes decision records directly.
- **Skill `allowed-tools`** added to `parallel-execution` (Task, Bash, Read), `owasp-security` (Bash, Read, Grep), `git-workflow` (Bash), `runtime-validation` (Bash, Read).
- **`user-invocable: false`** added to `core-testing`, `core-nxtg-forge`, `optimization` — hides internal skills from the `/` menu.
- **`argument-hint`** added to `ceo-loop` command frontmatter.
- **`plugin.json` SOTA fields** — `$schema`, `displayName: "NXTG Forge"`, `defaultEnabled: true`, `author.email`.
- **Skill split: `claude-code-framework`** — 1097 lines → 287-line SKILL.md index + `reference.md` + `patterns.md`. Reduces per-session token burn by ~60k tokens.
- **Skill split: `coding-standards`** — 1089 lines → 139-line SKILL.md + `python.md`. Per-language detail now loaded on demand.
- **Skill split: `architecture`** — 922 lines → 287-line SKILL.md + `patterns.md` + `adr-templates.md`.
- **`docs-coverage.map`** — Created initial coverage map so `docs-drift-check.sh` can detect CHANGELOG/CLAUDE.md drift on future releases.

---

## [3.7.0] — 2026-05-06

### Governance

- **74 governance cycle commits** — Continuous FPL reflection check-ins and CoS directive tracking in `.asif/NEXUS.md` (2026-05-03 → 2026-05-06). No functional code changes in this cycle.
- **Manifest version sync** — Root `.claude-plugin/plugin.json` bumped from 3.6.0 to 3.7.0 (was trailing the nested manifest at 3.6.1); all three version manifests now in sync at v3.7.0.

### Notes

- Plugin functionality unchanged from v3.6.1.
- Install command: `claude plugin marketplace add nxtg-ai/forge-plugin && claude plugin install nxtg-forge` (canonical, no stale references).
- `claude plugin install forge` strings verified absent — DIRECTIVE-NXTG-20260326-01 Item 3 ✅ DONE.

---

## [3.5.1] — 2026-03-24

### Fixed

- **WSL2 tmux dashboard (BUG 1 — auto-open)** — `open()` fails silently in tmux sessions where `DISPLAY`/`WSL_INTEROP` env vars are not forwarded. Now tries two fallbacks: `powershell.exe Start` (no DISPLAY needed), then `wslview` (wslu package). If all fail, returns `hint:` with a pasteable Windows browser URL.
- **WSL2 tmux dashboard (BUG 2 — wrong path)** — Returned `file:///tmp/...` is not openable in Windows browsers. Now detects WSL2 via `WSL_DISTRO_NAME` or `/proc/sys/fs/binfmt_misc/WSLInterop` and constructs the correct Windows-accessible URL: `file://///wsl.localhost/<distro>/tmp/forge-dashboard-xxx.html`. Both `path` (Linux) and `browserUrl` (Windows-ready) are now returned.

---

## [3.5.0] — 2026-03-18

### Added

- **CLA enforcement** — `contributor-assistant/github-action@v2` workflow in `.github/workflows/cla.yml`. All PR contributors must sign before merge. Bots and Dependabot auto-allowlisted.
- **CLA.md** — Contributor License Agreement document (Apache ICLA terms) hosted in repo root. Signatures stored in `.github/cla-signatures.json`.
- **CONTRIBUTING.md** — Updated with CLA signing instructions and requirement notice.

### Notes

- License unchanged: MIT.
- `CLA_PERSONAL_ACCESS_TOKEN` repository secret must be set for the CLA bot to commit signatures back to the repo.

---

## [3.4.9] — 2026-03-16

### Documentation

- **JSDoc coverage**: Added JSDoc blocks to all 11 exported functions in `tools.mjs` — `run`, `readJson`, `serverVersion`, `findApplicationRoot`, `getGovernanceState`, `getGitStatus`, `getCodeMetrics`, `getHealthScore`, `getTestResults`, `listCheckpoints`, `getSecurityScan`, `generateDashboard`. Coverage: 0% → 100%.
- **CONTRIBUTING.md**: Added contributor guide covering clone/setup, both test suites (`npx vitest run` and `node --test`), file format templates for commands/agents/skills, MCP server dev workflow, and PR/commit conventions.
- **C-13 agent count**: Fixed `docs/C-13-agents-skills.md` heading from "22 Specialized Agents" → "23 Specialized Agents".
- **Workspace CLAUDE.md**: Corrected forge-orchestrator MCP tool count from 9 → 10 in two places.
- **marketplace.json**: Synced version to 3.4.9 (was stale at 3.2.0).

---

## [3.4.8] — 2026-03-14

### Fixed

- **CRUCIBLE remediation** — Resolved three test quality failures from the March 2026 audit:
  - `index.mjs` coverage: removed shebang (blocked vitest ESM transform), exported `TOOLS` constant and `dispatchToolCall()` function. Added `tests/index.test.mjs` with 17 new tests covering tool definitions, re-exports, and dispatch layer.
  - Hollow assertions: replaced 14 `toBeDefined()`/`typeof` checks with `expect.objectContaining()` and specific value assertions across `dashboard.test.mjs`, `git-status.test.mjs`, `health-score.test.mjs`, and `security-scan.test.mjs`. Hollow rate: 0%.
  - Silent catch blocks: `findApplicationRoot()` and `generateDashboard()` browser-open catches now log via `console.warn` instead of silently swallowing errors.
- **vitest config**: Added `env: { FORGE_TEST_MODE: '1' }` to `vitest.config.mjs` so `index.mjs` can be imported in tests without blocking on `server.connect()`.

### Test counts

- Vitest (primary): 44/44 pass (was 27/27)
- Node:test (full): 43/43 pass
- Combined: 87 tests, 0 failures

---

## [3.4.7] — 2026-03-12

### Changed

- **Agent file naming** — Renamed all 23 agent files from legacy prefixed names (`[AFRG]-database.md`, `[NXTG-CEO]-LOOP.md`, `forge-oracle.md`) to clean names (`database.md`, `ceo-loop.md`, `oracle.md`). Claude Code `/plugin` TUI now shows clean agent names.
- **Component counts corrected everywhere** — Audited and fixed counts across 15+ files: 23 commands (was 21), 23 agents (was 22), 32 skills (was 29), 7 hooks (was 6). Updated in CLAUDE.md, UAT-Guide, 4 docs pages, 3 commands, 2 skills.
- **CEO-LOOP internal references** — Updated `[AFRG]-` prefixes to `forge:` inside ceo-loop agent and skill.

---

## [3.4.6] — 2026-03-12

### Fixed

- **Dashboard "null% coverage"** — HTML dashboard displayed `null% coverage` when no Istanbul/c8 coverage report exists. Now shows test case count (from density tier) or file ratio as fallback. Color coding also fixed (`null >= 50` always evaluated false).
- **Sisyphean score cycle verified** — The `.claude/governance.json` git filter (BUG-01, v3.2.0) already handles both untracked AND modified files. The 80→75 bouncing seen on CLX9 was due to stale MCP server (MCP doesn't hot-reload — requires Claude Code restart after `/forge:update`).

### Tests

- **27/27 vitest** (unchanged)
- **43/43 node:test** (unchanged)

---

## [3.4.5] — 2026-03-12

### Fixed

- **P0: node_modules inflation in test counting** — The grep for test case counting scanned `node_modules`, `dist`, `.stryker-tmp`, and all build artifact directories. On forge-ui this inflated from 4,187 real matches to 14,130 phantom matches (237% over-count). Now uses `find` with the same `BUILD_ARTIFACT_EXCLUDES` as source file counting, ensuring grep and find exclude identical directories.
- **Missing test patterns** — Expanded grep patterns to cover real-world conventions: `it.each()`/`test.skip()`/`test.only()` variants, `__tests__/` directory convention (Jest), `*.cy.*` (Cypress), `#[tokio::test]`/`#[rstest]`/`#[actix_web::test]` (async Rust).
- **Double-counting in two-pass grep** — v3.4.4's Node.js grep used two passes (filename match + directory match) that double-counted files matching both. Replaced with single `find | xargs grep` pipeline.

### Validated against real projects

| Project | Tests found | Source files | Density | Score | Feels right? |
|---------|------------|-------------|---------|-------|-------------|
| forge-ui (React) | 4,187 | 851 | 4.9/file | 15/20 | Yes — large app, solid coverage |
| forge-orchestrator (Rust) | 362 | 43 | 8.4/file | 20/20 | Yes — well-tested CLI |
| game.clicker (React) | 37 | 3 | 12.3/file | 20/20 | Yes — small app, many tests |

### Tests

- **27/27 vitest** (unchanged)
- **43/43 node:test** (unchanged)

---

## [3.4.4] — 2026-03-12

### Fixed

- **Test scoring measures real test quality** — Replaced the file ratio proxy (which counted test FILES, not tests) with a 3-tier scoring system:
  1. **Real line coverage** from Istanbul/c8/nyc when a coverage report exists (gold standard)
  2. **Test density** — counts actual `it()`/`test()`/`def test_`/`#[test]` declarations via grep (~50ms), scores by tests-per-source-file: <1 sparse (5pts), 1-3 basic (10pts), 3-5 solid (15pts), 5+ thorough (20pts)
  3. **File ratio** as last resort when test case patterns can't be detected
- Adding tests now moves the score. A project with 37 tests across 3 source files (12.3/file) scores **20/20** instead of the old 7/20. Previously, adding 16 tests to the same file changed the score by exactly zero.

### Tests

- **27/27 vitest** (was 26 — 1 new test for density tier scoring)
- **43/43 node:test** (unchanged)

---

## [3.4.3] — 2026-03-12

### Fixed

- **Test scoring accuracy (patch, superseded by v3.4.4)** — Added 5-point floor for file ratio proxy and real coverage preference. This was an incremental patch; v3.4.4 replaces it with proper test density scoring.

### Tests

- **26/26 vitest**
- **43/43 node:test**

---

## [3.4.2] — 2026-03-12

### Fixed

- **Status dimension grouping** — `/forge:status` now correctly displays 5 health dimensions with actual maximums (Tests 20, Types 10, Security 15, Docs 20, Project 35) instead of 4 dimensions with hardcoded /20 maximums. Previously showed misleading "Quality: 50/40" after the v3.4.1 health rebalance.
- **Cross-platform browser launch** — Dashboard now uses the `open` npm package (sindresorhus, 18.7M dependents) for reliable cross-platform browser opening. Fixes ENOENT errors on WSL2 systems where `powershell.exe` is not in the Linux PATH. Works on macOS, Linux, Windows, and WSL2.

### Changed

- `/forge:init` next steps now lead with `/forge:dashboard` instead of `/forge:status`, giving users the visual experience first.

---

## [3.4.1] — 2026-03-10

### Fixed

- **Security score false green** — `getHealthScore()` now calls `getSecurityScan()` and integrates npm audit results into the health score. Previously, a project with known npm vulnerabilities would show Security 20/20. The new 15-point Security dimension deducts: -10 for critical/high npm audit vulns, -5 for moderate vulns, -5 for hardcoded secrets or eval() usage, -5 for .env files committed to git.
- **npm audit silent drop** — `npm audit --json` exits non-zero when vulnerabilities exist, which caused `run()` to swallow the output entirely. Fixed with `|| true` to preserve output regardless of exit code.
- **Dashboard wrong git data for subdirectory projects** — `getGitStatus()` now checks if root has a `.git` directory; if not, falls back to `findApplicationRoot()`. Fixes projects where the git repo lives in a subdirectory (e.g., `parent/app/` with `.git` inside `app/`).
- **Orchestrator errors shown to L1 users** — `/forge:status` now displays a friendly L2 upgrade prompt instead of raw "Forge is not initialized" errors when the orchestrator MCP is not set up.

### Changed

- Health score rebalanced to accommodate the new Security dimension: Governance 20→15 pts, Git Clean 15→10 pts, Security 5→15 pts. Max score remains 100.

### Added

- 5 new vitest tests covering security scoring, npm audit integration, subdirectory git detection, and grade boundary validation.
- UAT Guide Section 13: Pre-Release Testing Protocol — documents the `--plugin-dir` workflow for testing plugin changes on other machines before release.
- 15 documentation pages persisted to `docs/` directory (2,539 lines covering Quick Start through Troubleshooting).

### Tests

- **25/25 vitest** (was 20 — 5 new)
- **43/43 node:test** (unchanged)

---

## [3.4.0] — 2026-03-08

### Added

- CEO-LOOP ORBIT upgrade — stop hook, progress file, adaptive depth, decision journal for autonomous governance loops.
- CRUCIBLE Detective agent + audit skill — forensic test quality auditing (Gates 1-8).
- Governance-mcp test suite extracted to `tools.mjs` — 20 vitest tests, proper separation of concerns.
- CI workflow — structure validation + MCP server tests on push.

### Fixed

- CRUCIBLE P0: 4 silent catches in governance-mcp replaced with explicit error handling.
- FORGE_TEST_MODE guard added to prevent dashboard auto-opening during tests.
- 8 hollow assertions replaced with specific value checks.
- CI RED fix — missing exports in index.mjs after tools.mjs extraction.

---

## [3.3.2] — 2026-03-05

### Fixed

- Agent routing: eliminated 4 dead `nxtg-master-architect` references; orchestrating agents given full 22-agent roster visibility.
- Claude Code SOTA plugin alignment: 35 files fixed — agent color violations, command frontmatter (`disable-model-invocation`, `argument-hint`), invalid fields removed.

---

## [3.2.0] — 2026-03-02

### Fixed

- BUG-01: `.claude/governance.json` writes no longer penalize git cleanliness score.
- BUG-02: `testCoverage` renamed to `testFileRatio`; real coverage from Istanbul/c8 now reported when available.
- BUG-03: `*.config.*` files excluded from source file count.
- BUG-05: Build artifact directories (`dist-ui`, `node_modules`, `.next`, `build`, `out`, `target`, `coverage`) excluded from all find commands.

### Added

- `findApplicationRoot()` — workspace/monorepo support. Walks one level deep for manifests when root has none.
- Dual-root pattern: `root` for governance files, `appRoot` for application files.
- 17 regression tests for all bug fixes.

---

## [3.1.9] — 2026-02-28

### Fixed

- `sourceFiles: 0` for all Node.js projects — `find` doesn't support shell brace expansion; `findNameExpr()` helper expands to proper `-name` args.

---

## [3.1.4] — 2026-02-25

### Fixed

- `FORGE_PROJECT_ROOT` env var preserves original cwd — dashboard no longer shows wrong health data when `start.sh` changes directory.
- Dashboard opens correctly on WSL2 — changed from `explorer.exe` to `cmd.exe /c start ""`.
- `/forge:upgrade` command added — runs `git pull --ff-only` before `claude plugin update` to bypass [Claude Code #29071](https://github.com/anthropics/claude-code/issues/29071).

---

[3.5.1]: https://github.com/nxtg-ai/forge-plugin/compare/v3.5.0...v3.5.1
[3.5.0]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.9...v3.5.0
[3.4.9]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.8...v3.4.9
[3.4.8]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.7...v3.4.8
[3.4.6]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.5...v3.4.6
[3.4.5]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.4...v3.4.5
[3.4.4]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.3...v3.4.4
[3.4.3]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.2...v3.4.3
[3.4.2]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.1...v3.4.2
[3.4.1]: https://github.com/nxtg-ai/forge-plugin/compare/v3.4.0...v3.4.1
[3.4.0]: https://github.com/nxtg-ai/forge-plugin/compare/v3.3.2...v3.4.0
[3.3.2]: https://github.com/nxtg-ai/forge-plugin/compare/v3.2.0...v3.3.2
[3.2.0]: https://github.com/nxtg-ai/forge-plugin/compare/v3.1.9...v3.2.0
[3.1.9]: https://github.com/nxtg-ai/forge-plugin/compare/v3.1.4...v3.1.9
[3.1.4]: https://github.com/nxtg-ai/forge-plugin/releases/tag/v3.1.4
