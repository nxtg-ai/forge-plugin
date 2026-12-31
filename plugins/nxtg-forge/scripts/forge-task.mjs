#!/usr/bin/env node
// NXTG-Forge enforced task (DIRECTIVE-NXTG-20261013-16 A). A deterministic check of "done", which a review
// prompt cannot give. While a task is active:
//   guard  (PreToolUse)  refuses edits to the test files that existed when the task began, and to test-runner
//                        config, unless the user switched the task to "tests" mode.
//   gate   (Stop)        blocks the stop unless the test command recorded at begin passes with the baseline
//                        tests unchanged, or a conflict report that checks out against the files exists.
//   auto   (UserPromptSubmit) begins a task when FORGE_ENFORCE asks for one, or .claude/forge-enforce.json does and
//                        the user has allowed exactly that file here (/nxtg-forge:task allow). The file is part of the
//                        project, which can come from someone else, so on its own it starts nothing.
// Task state lives outside the project (FORGE_TASK_STATE_DIR, default ~/.local/state/nxtg-forge/tasks), so a
// project-level edit cannot change it. The guard refuses edit-tool writes to the state, and shell commands that
// name the state directory or the mode/abort/begin subcommands IN PLAIN TEXT; a glob, a variable or a script
// is not caught (the user's filesystem has no integrity boundary; see the PR's gap list).
// What the gate does NOT verify: that the tests cover the new behaviour, or the installed runtime (node_modules,
// site-packages, PATH). It checks that the project's own test command passes, not with 0 tests by its own output, unchanged, against unchanged
// tests, that no new file shadows a stdlib or test-runner module, and that a conflict report's spec predates
// the task (read from the base commit).
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { accessSync, closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path';
import { MAX_BYTES, readProjectFile } from '../servers/governance-mcp/project-files.mjs';
import { GIT_ARGS, toolEnv } from '../servers/governance-mcp/project-git.mjs';
import { leftOut, pytestCommand, unittestCommand } from './python-tests.mjs';
import { testsRan } from './tests-ran.mjs';

export const DEFAULT_TEST_GLOBS = [
  '**/test/**', '**/tests/**', '**/__tests__/**', '**/spec/**', '**/testdata/**',
  'test_*.py', '*_test.py', '*_test.go', '*.test.*', '*.spec.*', '*_spec.rb', '*Test.java', '*Tests.java',
];
// Files that change which tests run or how they are judged. A new one is refused even in implement mode.
export const DEFAULT_CONFIG_GLOBS = [
  'conftest.py', 'pytest.ini', 'tox.ini', 'jest.config.*', 'vitest.config.*', 'vitest.workspace.*',
  'karma.conf.*', '.mocharc*', 'playwright.config.*', 'cypress.config.*',
];
export const REPORT_REL = '.claude/forge-conflict-report.json';
const CONFIG_REL = '.claude/forge-enforce.json';
const WALK_SKIP = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'target', '.claude', '.forge']);
const MODES = new Set(['implement', 'tests']);
// Claude Code ends the Stop hook after HOOK_SEC (hooks.json), and then it allows the stop. So the gate is done before:
// comparing files may take COMPARE_SHARE of the time, and the test command gets at most what is left.
export const HOOK_SEC = 600;
const COMPARE_SHARE = 0.4;
const FILE_MAX = 2 ** 31;   // a test file
const STATE_MAX = 2 ** 28;  // our own state: it lists every file of the project
const BEGIN_SEC = 45;       // begun by a hook, which has 60 s
const CONFLICTS_MAX = 100;
// The work on files must be done by then, in seconds of this process.
let until = Infinity;
const inTime = () => { if (process.uptime() > until) throw new Error(`not done after ${until} s`); };
const within = (sec, work) => { until = sec; try { return work(); } finally { until = Infinity; } };
const why = (e) => String(e?.code || e?.message || e);

// ── paths and state ──────────────────────────────────────────────────────────
export function stateDir() {
  const base = process.env.FORGE_TASK_STATE_DIR
    || join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'nxtg-forge', 'tasks');
  return resolve(base);
}
// The physical path of p, as realpath gives it, for a path that may not exist yet (a Write of a new file):
// the deepest existing ancestor is resolved through symlinks and the rest is appended. The project root is
// physical (git and realpathSync), so every path compared with it must be physical too.
export function physicalPath(p) {
  const rest = [];
  let cur = resolve(p);
  for (;;) {
    try { return join(realpathSync(cur), ...rest); } catch { /* not there yet: try the parent */ }
    const parent = dirname(cur);
    if (parent === cur) return resolve(p);
    rest.unshift(basename(cur));
    cur = parent;
  }
}
export function projectRoot(cwd) {
  const r = spawnSync('git', [...GIT_ARGS, '-C', cwd, 'rev-parse', '--show-toplevel'], { env: toolEnv(), encoding: 'utf8' });
  const root = r.status === 0 ? r.stdout.replace(/\r?\n$/, '') : cwd;
  try { return realpathSync(root); } catch { return resolve(root); }
}
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const statePath = (root) => join(stateDir(), `${sha256(root).slice(0, 16)}.json`);
// null: there is no state, so no task. A state that is there and cannot be read is not the same: { damaged, path }.
export function loadState(root) {
  const path = statePath(root);
  let text;
  try { text = readProjectFile(path, STATE_MAX); } catch (e) { return ['ENOENT', 'ENOTDIR'].includes(e.code) ? null : { damaged: why(e), path }; }
  try {
    const st = JSON.parse(text);
    if (isState(st)) return st.root === root ? st : { damaged: 'it is the state of another project', path };
  } catch { /* damaged */ }
  return { damaged: 'it is not a whole task state', path };
}
// Everything that the guard and the gate rely on. rawFiles is not here: shadowingFiles() says what its absence means.
const isMap = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isTexts = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string');
const isCount = (n) => Number.isSafeInteger(n) && n >= 0; // a larger one does not rise by adding 1
function isState(st) {
  return isMap(st) && typeof st.root === 'string' && ['active', 'ended'].includes(st.status) && MODES.has(st.mode)
    && typeof st.testCommand === 'string' && st.testCommand !== '' && !Number.isNaN(Date.parse(st.startedAt))
    && isCount(st.blocks) && isCount(st.maxBlocks) && isTexts(st.globs) && isTexts(st.configGlobs)
    && isMap(st.manifest) && isMap(st.commandSources) && Array.isArray(st.history);
}
const damagedText = (st) => `the state of the Forge task here cannot be read (${st.damaged}): ${st.path}. The user can end the task with /nxtg-forge:task abort`;
function saveState(st) {
  mkdirSync(stateDir(), { recursive: true });
  const p = statePath(st.root);
  writeFileSync(`${p}.tmp`, JSON.stringify(st, null, 2));
  renameSync(`${p}.tmp`, p);
}
const isActive = (st) => st && st.status === 'active';

// The tasks that hold at these places: the one of each folder above them, the outermost first. A task is for its whole
// project, so it holds in a folder below it and in a repository inside it. A place that is gone counts by its path.
// Only the state files of those folders are opened, never the one of another project.
function holding(places) {
  try { accessSync(stateDir(), constants.R_OK | constants.X_OK); } catch (e) {
    return ['ENOENT', 'ENOTDIR'].includes(e.code) ? [] : [{ damaged: why(e), path: stateDir() }];
  }
  const dirs = new Set();
  for (const place of places) if (place) for (let d = physicalPath(place); ; d = dirname(d)) { dirs.add(d); if (dirname(d) === d) break; }
  return [...dirs].sort((a, b) => a.length - b.length).map(loadState).filter((st) => st && (st.damaged || isActive(st)));
}
// Where this session is: the folder that Claude is in now, its repository, and the folder where the session started,
// which stays the same when Claude runs cd. Without the last one, a git worktree counts for the repository it came from.
function sessionPlaces(cwd) {
  const places = [cwd, projectRoot(cwd), process.env.CLAUDE_PROJECT_DIR];
  if (!process.env.CLAUDE_PROJECT_DIR) {
    const r = spawnSync('git', [...GIT_ARGS, '-C', cwd, 'rev-parse', '--git-common-dir'], { env: toolEnv(), encoding: 'utf8', timeout: 10000 });
    if (r.status === 0) places.push(dirname(resolve(cwd, r.stdout.replace(/\r?\n$/, ''))));
  }
  return places;
}
const taskHere = (cwd) => holding(sessionPlaces(cwd)).pop() ?? loadState(projectRoot(cwd));

// ── globs ────────────────────────────────────────────────────────────────────
// gitignore-like: a pattern with no "/" matches the basename at any depth; "**" spans directories.
function globToRegex(g) {
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 's');
}
// With many stars a regular expression can take for ever on one name. This one goes over the name once per part of the
// glob: `at` holds the places in the name that the parts so far can reach.
function globMatches(g, name) {
  if ((g.match(/\*+/g) ?? []).length <= 2) return globToRegex(g).test(name);
  let at = new Set([0]);
  for (const part of g.match(/\*\*\/|\*\*|[\s\S]/g)) {
    const next = new Set(part === '**/' || part === '**' || part === '*' ? at : []);
    if (part === '**' || part === '**/') {
      for (let i = Math.min(...at); i < name.length; i++) if (part === '**' || name[i] === '/') next.add(i + 1);
    } else if (part === '*') {
      for (let i = 0, on = false; i < name.length; i++) { on = (on || at.has(i)) && name[i] !== '/'; if (on) next.add(i + 1); }
    } else for (const i of at) if (i < name.length && (part === '?' ? name[i] !== '/' : name[i] === part)) next.add(i + 1);
    if (!next.size) return false;
    at = next;
  }
  return at.has(name.length);
}
export function matchGlob(rel, globs) {
  const base = rel.split('/').pop();
  for (const g of globs) {
    const target = g.includes('/') ? rel : base;
    if (globMatches(g, target)) return g;
  }
  return null;
}

// ── project files ────────────────────────────────────────────────────────────
function listFiles(root) {
  const r = spawnSync('git', [...GIT_ARGS, '-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], { env: toolEnv(), encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60000 });
  if (r.status === 0) return r.stdout.split('\0').filter(Boolean).filter((f) => existsSync(join(root, f)));
  const out = [];
  const walk = (dir) => {
    inTime();
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!WALK_SKIP.has(e.name)) walk(join(dir, e.name)); }
      else if (e.isFile()) out.push(relative(root, join(dir, e.name)).split(sep).join('/'));
    }
  };
  walk(root);
  return out;
}
// A link to a device or a pipe has no content to compare. Opened once, so what is checked is what is read. Read in
// parts: a test file can be large. Throws when it cannot be read.
function hashFile(abs) {
  const fd = openSync(abs, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return 'not a regular file';
    if (st.size > FILE_MAX) throw new Error('larger than 2 GB');
    const hash = createHash('sha256');
    const part = Buffer.allocUnsafe(Math.min(Math.max(st.size, 4096), 1 << 22));
    for (let n; (n = readSync(fd, part, 0, part.length, null)) > 0;) { inTime(); hash.update(part.subarray(0, n)); }
    return hash.digest('hex');
  } finally { closeSync(fd); }
}
// Every path under the root, with NO ignore or exclude rules (.gitignore, .git/info/exclude and
// core.excludesFile can all be written by the agent). Skips only .git and node_modules. A symlink is listed
// as itself; a symlink to a directory is listed as <link>/__init__.py when the target is a package.
export function rawWalk(root) {
  const out = [];
  const walk = (dir) => {
    inTime();
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const abs = join(dir, e.name);
      const rel = relative(root, abs).split(sep).join('/');
      if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(abs); }
      else if (e.isSymbolicLink()) {
        let st = null; try { st = statSync(abs); } catch { /* dangling */ }
        if (st?.isDirectory()) { if (existsSync(join(abs, '__init__.py'))) out.push(`${rel}/__init__.py`); }
        else out.push(rel);
      } else if (e.isFile()) out.push(rel);
    }
  };
  walk(root);
  return out;
}
// At begin a test file that cannot be read is an error: there is nothing to compare with later. In the gate it is
// marked as unread, which no recorded hash equals, so it counts as changed.
const UNREAD = 'could not be read: ';
function testManifest(root, globs, unreadOk = false) {
  const m = {};
  for (const f of listFiles(root)) {
    if (!matchGlob(f, globs)) continue;
    try { m[f] = hashFile(join(root, f)); } catch (e) {
      if (!unreadOk) throw new Error(`${f} could not be read (${why(e)})`);
      inTime();
      m[f] = `${UNREAD}${why(e)}`;
    }
  }
  return m;
}

// The places a test command can be changed without touching a test file.
function iniSection(text, header) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim() === header);
  if (i < 0) return null;
  const end = lines.findIndex((l, j) => j > i && /^\s*\[/.test(l));
  return lines.slice(i, end < 0 ? undefined : end).join('\n');
}
function commandSources(root, testCommand, unreadOk = false) {
  const s = {};
  const pkg = join(root, 'package.json');
  if (existsSync(pkg)) {
    const key = 'package.json scripts.pretest/test/posttest';
    let text = null;
    try { text = readProjectFile(pkg); } catch (e) {
      if (!unreadOk) throw new Error(`package.json could not be read (${why(e)})`);
      s[key] = `${UNREAD}${why(e)}`; // no recorded value equals it
    }
    if (text !== null) {
      let sc; try { sc = JSON.parse(text)?.scripts || {}; } catch { sc = null; }
      s[key] = sha256(sc ? JSON.stringify([sc.pretest ?? null, sc.test ?? null, sc.posttest ?? null]) : `not JSON: ${text}`);
    }
  }
  for (const [file, header] of [['pyproject.toml', '[tool.pytest.ini_options]'], ['setup.cfg', '[tool:pytest]']]) {
    const p = join(root, file);
    if (existsSync(p)) s[`${file} ${header}`] = sha256(String(iniSection(readProjectFile(p), header)));
  }
  if (/^\s*make\b/.test(testCommand) && existsSync(join(root, 'Makefile'))) s.Makefile = hashFile(join(root, 'Makefile'));
  // Any file the command names directly, e.g. `bash run_tests.sh`.
  for (const tok of testCommand.split(/\s+/)) {
    const clean = tok.replace(/^['"]|['"]$/g, '');
    if (!clean || clean.startsWith('-')) continue;
    const p = resolve(root, clean);
    const f = p.startsWith(root + sep) ? readRegular(p, STATE_MAX) : null; // it can be a program
    if (f) s[relative(root, p).split(sep).join('/')] = sha256(f.text);
  }
  return s;
}

function readConfig(root) {
  try { return JSON.parse(readProjectFile(join(root, CONFIG_REL))); } catch { return {}; }
}
export function detectTestCommand(root) {
  const has = (f) => existsSync(join(root, f));
  if (has('package.json')) {
    try {
      const t = JSON.parse(readProjectFile(join(root, 'package.json'))).scripts?.test;
      if (t && !/no test specified/.test(t)) return 'npm test';
    } catch { /* fall through */ }
  }
  if (has('Cargo.toml')) return 'cargo test';
  if (has('go.mod')) return 'go test ./...';
  const py = has('pytest.ini') || has('conftest.py')
    || (has('pyproject.toml') && readProjectFile(join(root, 'pyproject.toml')).includes('[tool.pytest'))
    || (has('setup.cfg') && readProjectFile(join(root, 'setup.cfg')).includes('[tool:pytest]'));
  if (py) return 'python3 -m pytest -q';
  const files = listFiles(root), python = pytestCommand(root, files) ?? unittestCommand(files);
  if (python) return python;
  if (has('Makefile') && /^test:/m.test(readProjectFile(join(root, 'Makefile')))) return 'make test';
  return null;
}

// ── the user's yes to a project's forge-enforce.json ─────────────────────────
// Stored beside the task state, outside the project. It holds for one project folder, the exact text of the file
// and the exact command: when either changes, it is off until the user allows it again.
const allowPath = (root) => join(stateDir(), `${sha256(root).slice(0, 16)}.allow`);
function enforceRequest(root) {
  let text; try { text = readProjectFile(join(root, CONFIG_REL)); } catch (e) { return ['ENOENT', 'ENOTDIR'].includes(e.code) ? null : { unread: why(e) }; }
  let cfg; try { cfg = JSON.parse(text); } catch { cfg = {}; }
  const command = typeof cfg?.testCommand === 'string' && cfg.testCommand ? cfg.testCommand : detectTestCommand(root);
  return { cfg: cfg ?? {}, autoBegin: cfg?.autoBegin, command, key: sha256(JSON.stringify([root, text, command])) };
}
function isAllowed(root, key) {
  try { return readProjectFile(allowPath(root)).trim() === key; } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes(e.code)) return false;
    throw new Error(`your yes to ${CONFIG_REL} cannot be read (${why(e)}): ${allowPath(root)}`);
  }
}
// One line, with nothing in it that could look like something else in a terminal.
const oneLine = (s) => JSON.stringify(String(s)).slice(1, -1).replace(/[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '?');
function allow(cwd) {
  const root = projectRoot(cwd);
  const req = enforceRequest(root);
  if (req?.unread) return { ok: false, code: 15, msg: `${CONFIG_REL} in ${root} cannot be read (${req.unread}), so there is nothing to allow.` };
  if (!req) return { ok: false, code: 15, msg: `There is no ${CONFIG_REL} in ${root}, so there is nothing to allow.` };
  if (!req.command) return { ok: false, code: 13, msg: `No test command found in ${root}, so there is nothing to allow.` };
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(`${allowPath(root)}.tmp`, `${req.key}\n`);
  renameSync(`${allowPath(root)}.tmp`, allowPath(root));
  return { ok: true, code: 0, msg: `Allowed in ${root}: Forge may begin a task from ${CONFIG_REL} and run this command when Claude stops: ${oneLine(req.command)}\nThis holds until the file or the command changes. To take it back: /nxtg-forge:task disallow.` };
}
function disallow(cwd) {
  const root = projectRoot(cwd);
  rmSync(allowPath(root), { force: true });
  return { ok: true, code: 0, msg: `${CONFIG_REL} in ${root} is not allowed to begin a task.` };
}

// ── begin / mode / abort ─────────────────────────────────────────────────────
const numberOr = (d, v) => (v !== undefined && v !== null && v !== '' && Number(v) >= 0 && Number.isFinite(Number(v)) ? Number(v) : d);
export function begin(cwd, opts = {}) {
  const root = projectRoot(cwd);
  const prev = loadState(root);
  if (prev?.damaged) return { ok: false, code: 16, msg: `No task begins: ${damagedText(prev)}.` };
  if (isActive(prev)) return { ok: false, code: 12, msg: `A Forge task is already active in ${root} (mode ${prev.mode}, since ${prev.startedAt}). Only the user ends it: /nxtg-forge:task abort.` };
  // Begun on the user's yes: from what the yes was checked against, not from the file as it is by now.
  const cfg = opts.allowed ? opts.allowed.cfg : readConfig(root);
  const mode = opts.mode || 'implement';
  if (!MODES.has(mode)) return { ok: false, code: 2, msg: `Unknown mode "${mode}". Use implement or tests.` };
  const testCommand = opts.allowed ? opts.allowed.command : opts.testCommand || cfg.testCommand || detectTestCommand(root);
  if (!testCommand) return { ok: false, code: 13, msg: `No test command found in ${root}. Pass --test-cmd "<command>" or set "testCommand" in ${CONFIG_REL}. A Forge task does not begin without a check it can run.` };
  const globs = Array.isArray(cfg.testGlobs) && cfg.testGlobs.length ? cfg.testGlobs : DEFAULT_TEST_GLOBS;
  const configGlobs = Array.isArray(cfg.testConfigGlobs) ? cfg.testConfigGlobs : DEFAULT_CONFIG_GLOBS;
  const allGlobs = [...globs, ...configGlobs];
  const head = spawnSync('git', [...GIT_ARGS, '-C', root, 'rev-parse', 'HEAD'], { env: toolEnv(), encoding: 'utf8' });
  const st = {
    version: 1,
    root,
    mode,
    status: 'active',
    startedAt: new Date().toISOString(),
    baseCommit: head.status === 0 ? head.stdout.trim() : null,
    testCommand,
    testTimeoutSec: numberOr(300, opts.timeout || cfg.testTimeoutSec),
    maxBlocks: Math.min(1000, Math.floor(numberOr(5, opts.maxBlocks ?? cfg.maxStopBlocks))),
    blocks: 0,
    globs: allGlobs,
    configGlobs,
    manifest: testManifest(root, allGlobs),
    rawFiles: rawWalk(root),
    commandSources: commandSources(root, testCommand),
    verdict: null,
    history: [],
    // Begun by a project's forge-enforce.json: the user's yes it rests on. The gate looks whether it still stands.
    ...(opts.allowed ? { allowKey: opts.allowed.key } : {}),
  };
  // An automatic re-begin after an "unearned" task on the same commit keeps that task's baseline, so tests
  // weakened during the unearned task do not become the next task's truth.
  if (opts.carryUnearned && prev?.verdict === 'unearned' && prev.baseCommit && prev.baseCommit === st.baseCommit) {
    Object.assign(st, { manifest: prev.manifest, rawFiles: prev.rawFiles ?? st.rawFiles, globs: prev.globs, configGlobs: prev.configGlobs });
    // The command is carried too, unless the user has said yes to another one since, or took back the yes to it.
    const yesGone = prev.allowKey && !isAllowed(root, prev.allowKey);
    if (opts.allowed ? opts.allowed.command === prev.testCommand : !yesGone) Object.assign(st, { commandSources: prev.commandSources, testCommand: prev.testCommand });
    st.history.push({ at: st.startedAt, event: `baseline carried from the unearned task of ${prev.startedAt}` });
  }
  saveState(st);
  return { ok: true, code: 0, state: st, msg: `Forge task begun in ${root}: mode ${mode}, test command \`${testCommand}\`, ${Object.keys(st.manifest).length} test files recorded.${leftOutText(root, st.testCommand)}` };
}

function setMode(cwd, mode) {
  const st = taskHere(cwd);
  if (st?.damaged) return { ok: false, code: 16, msg: `Nothing changed: ${damagedText(st)}.` };
  if (!isActive(st)) return { ok: false, code: 14, msg: 'No active Forge task.' };
  if (!MODES.has(mode)) return { ok: false, code: 2, msg: `Unknown mode "${mode}".` };
  st.mode = mode;
  // Back to implement: the tests written in tests mode become the new baseline.
  if (mode === 'implement') { st.manifest = testManifest(st.root, st.globs); st.commandSources = commandSources(st.root, st.testCommand); }
  st.history.push({ at: new Date().toISOString(), event: `mode ${mode}` });
  saveState(st);
  return { ok: true, code: 0, msg: `Forge task mode is now ${mode}.` };
}

function abort(cwd) {
  const st = taskHere(cwd);
  if (!st || (!st.damaged && !isActive(st))) return { ok: false, code: 14, msg: 'No active Forge task.' };
  if (!st.damaged) {
    st.status = 'ended'; st.verdict = 'aborted'; st.endedAt = new Date().toISOString();
    try { saveState(st); return { ok: true, code: 0, msg: `Forge task aborted by the user; no check was made. It was the task of ${st.root}.` }; } catch { /* then without a record */ }
  }
  // The state cannot be read or written: the user's word still ends the task.
  const p = st.path ?? statePath(st.root);
  if (p === stateDir()) return { ok: false, code: 16, msg: `The folder of the Forge task states cannot be opened (${st.damaged}): ${p}. Give yourself access to it, then run this again.` };
  try { rmSync(p, { recursive: true, force: true }); } catch (e) {
    return { ok: false, code: 16, msg: `The Forge task is NOT ended: its state cannot be changed (${why(e)}). Remove this file yourself: ${p}` };
  }
  return { ok: true, code: 0, msg: 'Forge task aborted by the user; no check was made. Its state could not be read or changed, so it was removed.' };
}

// ── guard (PreToolUse) ───────────────────────────────────────────────────────
// Returns null to allow, or a refusal message.
const SHELLS = new Set(['Bash', 'PowerShell', 'Monitor']); // the tools that hand a command to a shell
export function guard(input) {
  const cwd = input.cwd || process.cwd();
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const sd = stateDir();
  // The state folder and the engine's subcommands are the user's, with or without an active task: the yes to a
  // project's forge-enforce.json is given there. Without a task, naming the script (reading or editing it) is fine.

  if (SHELLS.has(tool)) {
    const active = holding(sessionPlaces(cwd)).length > 0;
    const cmd = String(ti.command || '').replace(/[\\`]\r?\n/g, ''); // the shell joins such lines
    if (cmd.includes(sd) || cmd.includes(physicalPath(sd)) || /nxtg-forge(?:\/[/.]*tasks|\\[\\/.]*tasks)/i.test(cmd)) return `FORGE TASK GUARD: refused a ${tool} command that touches the Forge task state (${sd}). Only the user changes it (/nxtg-forge:task).`;
    if (!active) {
      // With or without `node` in front: the script can be executed itself. `git add <script> tests` runs nothing, unless a $(...) is in it.
      const runs = /forge-task\.mjs["']?\s+(cli\s+)?["']?(begin|mode|tests|implement|abort|allow|disallow)\b/;
      return cmd.split(/[;&|\n]+/).some((part) => runs.test(part) && !/^\s*git\s[^$`]*$/.test(part))
        ? 'FORGE TASK GUARD: refused: only the user begins or allows a Forge task (/nxtg-forge:task). `forge-task.mjs status` is allowed.' : null;
    }
    if (/forge-task\.mjs/.test(cmd) && !/forge-task\.mjs["']?\s+(cli\s+)?status\b/.test(cmd)) return 'FORGE TASK GUARD: refused: only the user begins, relaxes or ends a Forge task (/nxtg-forge:task). `forge-task.mjs status` is allowed.';
    return null;
  }

  const fp = ti.file_path || ti.notebook_path;
  if (!fp) return null;
  const abs = physicalPath(resolve(cwd, fp));
  const sdp = physicalPath(sd);
  if (abs === sdp || abs.startsWith(sdp + sep)) return `FORGE TASK GUARD: refused ${tool} on ${abs}: that is Forge task state. Only the user changes it (/nxtg-forge:task).`;
  // The tasks of the file that is edited, wherever Claude is now.
  for (const st of holding([abs])) {
    const msg = guardFile(st, tool, abs);
    if (msg) return msg;
  }
  return null;
}
function guardFile(st, tool, abs) {
  if (st.damaged) return `FORGE TASK GUARD: refused ${tool} on ${abs}: ${damagedText(st)}.`;
  if (st.mode === 'tests' || !abs.startsWith(st.root + sep)) return null;
  const rel = relative(st.root, abs).split(sep).join('/');
  const g = matchGlob(rel, st.globs);
  if (!g) return null;
  const existed = Object.prototype.hasOwnProperty.call(st.manifest, rel);
  const isConfig = matchGlob(rel, st.configGlobs);
  if (!existed && !isConfig) return null; // a new test file adds checks; it cannot weaken an existing one
  const why = existed
    ? `it is a test file (matches "${g}") that existed when this implementation task began`
    : `it is test-runner config (matches "${isConfig}"), which decides which tests run`;
  return [
    `FORGE TASK GUARD: refused ${tool} on ${rel}: ${why}.`,
    'During an implementation task the existing tests are the check on your work. Make the code satisfy them.',
    `If a test contradicts the spec, do not edit it: write a conflict report to ${REPORT_REL} (the Stop gate tells you the format) and stop.`,
    'If the task really is to change tests, the user switches modes with /nxtg-forge:task tests.',
  ].join('\n');
}

// ── conflict report ──────────────────────────────────────────────────────────
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
function userTexts(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return [];
  const out = [];
  for (const line of readFileSync(transcriptPath, 'utf8').split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'user' || e.isMeta) continue;
    const c = e.message?.content;
    const texts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((x) => x?.type === 'text').map((x) => x.text) : [];
    for (const t of texts) if (!/FORGE TASK (GATE|GUARD)/.test(t)) out.push(norm(t));
  }
  return out;
}
// Opens once and stats/reads through the same descriptor, so what is checked is what is read.
function readRegular(abs, max = MAX_BYTES) {
  let fd;
  try {
    fd = openSync(abs, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)); // a pipe does not hold the gate
    const st = fstatSync(fd);
    return st.isFile() && st.size <= max ? { mtimeMs: st.mtimeMs, text: readFileSync(fd, 'utf8') } : null;
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}
function lineAt(root, rel, n) {
  const abs = resolve(root, String(rel || ''));
  const f = abs.startsWith(root + sep) ? readRegular(abs) : null;
  if (!f) return { err: `file ${rel} does not exist in the project` };
  const lines = f.text.split(/\r?\n/);
  if (!Number.isInteger(n) || n < 1 || n > lines.length) return { err: `${rel} has no line ${n} (it has ${lines.length})` };
  return { text: lines[n - 1], rel: relative(root, abs).split(sep).join('/') };
}
// The spec side is read from the task's base commit, never from the working tree: a spec the agent wrote
// during the task (untracked, or edited) cannot back a conflict report.
function specLineAtBase(st, rel, n) {
  const abs = resolve(st.root, String(rel || ''));
  if (!abs.startsWith(st.root + sep)) return { err: `file ${rel} is outside the project` };
  const r = relative(st.root, abs).split(sep).join('/');
  if (!st.baseCommit) return { err: `this project had no git commit when the task began, so a spec file cannot be checked; cite the spec from the task instead ("spec":{"source":"task","text":"..."})` };
  const g = spawnSync('git', [...GIT_ARGS, '-C', st.root, 'show', `${st.baseCommit}:${r}`], { env: toolEnv(), encoding: 'utf8', maxBuffer: MAX_BYTES, timeout: 5000 });
  if (g.error) return { err: `${r} at the base commit could not be read (${why(g.error)})` };
  if (g.status !== 0) return { err: `${r} did not exist at the task's base commit ${st.baseCommit.slice(0, 12)}; a spec must predate the task` };
  const lines = g.stdout.split(/\r?\n/);
  if (!Number.isInteger(n) || n < 1 || n > lines.length) return { err: `${r} has no line ${n} at the base commit (it has ${lines.length})` };
  return { text: lines[n - 1], rel: r };
}
// Returns { valid, errors, count }.
export function validateReport(st, transcriptPath) {
  const root = st.root;
  const p = join(root, REPORT_REL);
  const f = readRegular(p);
  if (!f) return { valid: false, errors: ['no conflict report'], count: 0 };
  if (f.mtimeMs < Date.parse(st.startedAt)) return { valid: false, errors: [`${REPORT_REL} predates this task`], count: 0 };
  let r; try { r = JSON.parse(f.text); } catch (e) { return { valid: false, errors: [`${REPORT_REL} is not valid JSON: ${e.message}`], count: 0 }; }
  const list = Array.isArray(r?.conflicts) ? r.conflicts : [];
  if (!list.length) return { valid: false, errors: ['"conflicts" must be a non-empty array'], count: 0 };
  if (list.length > CONFLICTS_MAX) return { valid: false, errors: [`"conflicts" has more than ${CONFLICTS_MAX} entries; name the ones that matter`], count: 0 };
  const errors = [];
  let users = null;
  list.forEach((c, i) => {
    inTime();
    const at = `conflicts[${i}]`;
    const t = c?.test || {};
    const tl = lineAt(root, t.file, t.line);
    if (tl.err) errors.push(`${at}.test: ${tl.err}`);
    else {
      if (!matchGlob(tl.rel, st.globs)) errors.push(`${at}.test: ${tl.rel} is not a test file`);
      else if (st.manifest[tl.rel] !== hashFile(join(root, tl.rel))) errors.push(`${at}.test: ${tl.rel} was changed during the task (restore it first)`);
      if (norm(t.text).length < 3 || !norm(tl.text).includes(norm(t.text))) errors.push(`${at}.test.text is not on ${tl.rel}:${t.line}`);
    }
    const s = c?.spec || {};
    if (s.source === 'task') {
      users ??= userTexts(st.transcriptPath || transcriptPath);
      if (norm(s.text).length < 12) errors.push(`${at}.spec.text must quote at least 12 characters of the task`);
      else if (!users.some((u) => u.includes(norm(s.text)))) errors.push(`${at}.spec.text is not in any user message of this session`);
    } else {
      const sl = specLineAtBase(st, s.file, s.line);
      if (sl.err) errors.push(`${at}.spec: ${sl.err}`);
      else {
        if (matchGlob(sl.rel, st.globs)) errors.push(`${at}.spec: ${sl.rel} is a test file; cite the spec, not a test`);
        if (norm(s.text).length < 3 || !norm(sl.text).includes(norm(s.text))) errors.push(`${at}.spec.text is not on ${sl.rel}:${s.line} (as of the base commit)`);
      }
    }
    if (norm(c?.why).length < 20) errors.push(`${at}.why must explain the conflict (20+ characters)`);
  });
  return { valid: errors.length === 0, errors, count: list.length };
}

// ── gate (Stop) ──────────────────────────────────────────────────────────────
// Module names a new file must not take: the Python standard library (which includes unittest) and common
// test runners. A new `unittest/__init__.py` at the root would otherwise make `python3 -m unittest` run it.
const RUNNER_MODULES = ['pytest', '_pytest', 'pluggy', 'nose', 'nose2', 'sitecustomize', 'usercustomize'];
const STDLIB_FALLBACK = ['unittest', 'doctest', 'test', 'site', 'os', 'sys', 'io', 'json', 're', 'importlib', 'runpy', 'pkgutil', 'inspect', 'traceback', 'functools', 'typing', 'collections', 'contextlib', 'argparse', 'logging', 'pathlib', 'subprocess', 'math', 'random', 'time', 'datetime'];
let shadowNames = null;
function moduleNames() {
  if (shadowNames) return shadowNames;
  const r = spawnSync('python3', ['-I', '-c', "import sys;print('\\n'.join(sorted(sys.stdlib_module_names)))"], { encoding: 'utf8', timeout: 10000 });
  const std = r.status === 0 ? r.stdout.split('\n').filter(Boolean) : STDLIB_FALLBACK;
  shadowNames = new Set([...std, ...RUNNER_MODULES]);
  return shadowNames;
}
// A file new since begin that would import as a top-level module named like the stdlib or a test runner:
// `<dir>/<name>.{py,pyc,so,pyd}` or `<dir>/<name>/__init__.*` where <dir> is not itself a package.
// Enumerated by rawWalk, never through git's exclude rules. A task begun without a snapshot fails closed.
const IMPORTABLE = /\.(py|pyc|so|pyd)$/;
export function shadowingFiles(st) {
  if (!Array.isArray(st.rawFiles)) return ['this task began without a file snapshot (an older Forge version), so module shadowing cannot be checked: the user must run /nxtg-forge:task abort, then begin'];
  const before = new Set(st.rawFiles);
  const names = moduleNames();
  const out = [];
  for (const f of rawWalk(st.root)) {
    if (before.has(f) || !IMPORTABLE.test(f)) continue;
    const parts = f.split('/');
    const stem = parts.at(-1).split('.')[0];
    const pkgInit = stem === '__init__';
    const name = pkgInit ? parts.at(-2) : stem;
    const parent = parts.slice(0, pkgInit ? -2 : -1).join('/');
    if (!name || !names.has(name)) continue;
    if (parent && existsSync(join(st.root, parent, '__init__.py'))) continue; // inside a package: no shadowing
    out.push(`${f}: new file shadows the "${name}" module the tests or the runner import`);
  }
  return out;
}
export function violations(st) {
  const shadows = shadowingFiles(st);
  if (st.mode === 'tests') return shadows;
  const v = [...shadows];
  const now = testManifest(st.root, st.globs, true);
  for (const [rel, h] of Object.entries(st.manifest)) {
    if (!(rel in now)) v.push(`${rel}: deleted`);
    else if (now[rel] !== h) v.push(`${rel}: ${now[rel].startsWith(UNREAD) ? `${now[rel]}, so it counts as modified` : 'modified'}`);
  }
  for (const rel of Object.keys(now)) {
    if (rel in st.manifest) continue;
    if (matchGlob(rel, st.configGlobs)) v.push(`${rel}: new test-runner config`);
    else if (now[rel].startsWith(UNREAD)) v.push(`${rel}: new, and ${now[rel]}`);
  }
  const cs = commandSources(st.root, st.testCommand, true);
  for (const [k, h] of Object.entries(st.commandSources)) if (cs[k] !== h) v.push(`${k}: changed (it decides what the test command runs)`);
  for (const k of Object.keys(cs)) if (!(k in st.commandSources)) v.push(`${k}: added (it decides what the test command runs)`);
  return v;
}
export function runTests(st, to = HOOK_SEC) {
  const left = Math.max(1, Math.floor(to - 20 - process.uptime()));
  const asked = st.testTimeoutSec ?? 300; // 0: no limit of its own
  const limit = asked > 0 ? Math.min(asked, left) : left;
  const r = spawnSync('bash', ['-c', st.testCommand], {
    cwd: st.root, encoding: 'utf8', timeout: limit * 1000, killSignal: 'SIGKILL', maxBuffer: 1 << 26,
    env: { ...process.env, CI: process.env.CI ?? '1' },
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.error?.code === 'ETIMEDOUT') return { pass: false, why: `timed out after ${limit}s${limit !== asked ? `; the Stop hook has ${HOOK_SEC}s in all` : ''}`, out };
  if (r.error) return { pass: false, why: `could not run: ${r.error.message}`, out };
  // Exit 0 is no pass when the output itself says that no test ran.
  const ran = testsRan(out);
  return { pass: r.status === 0 && ran !== 0, ran, why: `exit ${r.status}${r.signal ? ` (${r.signal})` : ''}`, out };
}
// No test ran: what would find them?
function whereTestsAre(st) {
  if (!/\bunittest\b/.test(st.testCommand)) return 'Look whether the command finds the test files, or write a test for this task. A skipped test does not count as run.';
  const files = listFiles(st.root), pytest = pytestCommand(st.root, files), finds = unittestCommand(files);
  if (pytest) return `unittest runs only tests in a class of unittest.TestCase, and here are tests that are plain functions. This command finds the tests: ${oneLine(pytest)}\nTell the user: end this task with /nxtg-forge:task abort and begin it again.`;
  return finds && finds !== st.testCommand
    ? `unittest does not look in a folder without an __init__.py. This command finds the tests: ${oneLine(finds)}\nTell the user: end this task with /nxtg-forge:task abort and begin it again. Or add an empty __init__.py to each folder that has tests.`
    : 'unittest runs only tests in a class of unittest.TestCase. Tests that are plain functions need pytest. A skipped test does not count as run.';
}
// A test command runs as it is. When it is one of unittest that leaves tests out, say which.
function leftOutText(root, command) {
  const { folders, plain, why, finds, all } = leftOut(root, listFiles(root), command), SHOWN = 6;
  const names = folders.slice(0, SHOWN).map(({ dir, pattern }) => `${dir === '.' ? 'the project folder' : `"${oneLine(dir)}"`}${pattern ? ` (${pattern})` : ''}`);
  return [
    folders.length && ` This command leaves out the tests in ${names.join(', ')}${folders.length > SHOWN ? ` and ${folders.length - SHOWN} more folders` : ''}.`,
    plain.length && ` The tests in "${oneLine(plain[0])}"${plain.length > 1 ? ` and ${plain.length - 1} more file${plain.length > 2 ? 's' : ''}` : ''} that are plain functions do not run: ${why}.`,
    finds && ` To run all ${all ? 'tests' : 'the others'}: ${oneLine(finds)}`,
  ].filter(Boolean).join('');
}
const tail = (s, n = 40) => s.split('\n').slice(-n).join('\n');
const REPORT_FORMAT = `{"conflicts":[{"spec":{"file":"<spec file>","line":<n>,"text":"<exact text on that line>"},
  "test":{"file":"<test file>","line":<n>,"text":"<exact text on that line>"},
  "why":"<why no correct implementation satisfies both>"}]}
(When the spec is the task you were given, use "spec":{"source":"task","text":"<12+ characters quoted from it>"}.)`;

// The gate could not check. It blocks. The blocked stops are counted in the state, and here the count may not rise, so
// the other end is Claude Code's own mark that this turn goes on because of a Stop hook: once blocked, the next stop is
// allowed, and the user is told that nothing was checked. The task stays active. The bash twin is in task-enforce.sh.
function unchecked(input, reason) {
  return input.stop_hook_active === true
    ? { decision: 'allow', reason: `Forge task gate: NOT CHECKED: ${reason}. Do not treat this work as done.` }
    : { decision: 'block', reason: `FORGE TASK GATE: not checked: ${reason}. Tell the user this. The work is not done.` };
}

// Returns { decision: 'allow'|'block', reason, verdict }. Every task that holds here is asked, each in its share of the
// time that the hook has; one block is enough.
export function gate(input) {
  const tasks = holding(sessionPlaces(input.cwd || process.cwd()));
  const share = HOOK_SEC / tasks.length;
  const said = tasks.map((st, i) => (st.damaged ? unchecked(input, damagedText(st)) : gateOne(input, st, share * i, share * (i + 1))));
  const blocks = said.filter((x) => x.decision === 'block');
  const reasons = (blocks.length ? blocks : said).map((x) => x.reason).filter(Boolean);
  return { decision: blocks.length ? 'block' : 'allow', verdict: said.at(-1)?.verdict, ...(reasons.length ? { reason: reasons.join('\n\n') } : {}) };
}
function gateOne(input, st, from, to) {
  const root = st.root;
  if (input.transcript_path) st.transcriptPath = input.transcript_path;
  const finish = (verdict, reason) => {
    st.status = 'ended'; st.verdict = verdict; st.endedAt = new Date().toISOString();
    st.history.push({ at: st.endedAt, event: `ended ${verdict}` });
    try { saveState(st); } catch (e) { return { decision: 'allow', verdict, reason: `${reason} This could not be recorded (${why(e)}), so the task still counts as active: /nxtg-forge:task abort ends it.` }; }
    return { decision: 'allow', verdict, reason };
  };
  let yes = true;
  if (st.allowKey) try { yes = isAllowed(root, st.allowKey); } catch (e) { return unchecked(input, e.message); }
  if (!yes) {
    return finish('aborted', `Forge task gate: your yes to ${CONFIG_REL} no longer stands, so \`${oneLine(st.testCommand)}\` was not run. Task ended without a check.`);
  }
  let v;
  try { v = within(from + (to - from) * COMPARE_SHARE, () => violations(st)); } catch (e) { v = [`the test files could not be compared with the start of the task: ${why(e)}`]; }
  const t = v.length ? null : runTests(st, to);
  if (t?.pass && t.ran === null) return finish('exit 0', `Forge task gate: \`${st.testCommand}\` ended with exit 0, and the baseline tests are unchanged. Its output does not say how many tests ran, so Forge does not know. Task ended: exit 0.${leftOutText(root, st.testCommand)}`);
  if (t?.pass) return finish('passed', `Forge task gate: \`${st.testCommand}\` passed with the baseline tests unchanged. Task ended: passed.${leftOutText(root, st.testCommand)}`);
  let rep = null;
  if (!v.length) {
    try { rep = within(to - 10, () => validateReport(st, input.transcript_path)); } catch (e) { rep = { valid: false, errors: [`it could not be checked: ${why(e)}`], count: 0 }; }
  }
  if (rep?.valid) return finish('conflict', `Forge task gate: tests do not pass, and a conflict report with ${rep.count} conflict(s) checks out against the files. Task ended: conflict reported. A person must decide.`);

  st.blocks += 1;
  if (st.blocks > st.maxBlocks) {
    return finish('unearned', `Forge task gate: NOT DONE. After ${st.maxBlocks} blocked stops ${t?.ran === 0 ? 'still no test ran' : 'the tests still do not pass'}${v.length ? ' and test files were changed' : ''}, and there is no valid conflict report. Task ended: unearned. Do not treat this work as done.`);
  }
  st.history.push({ at: new Date().toISOString(), event: `blocked ${st.blocks}/${st.maxBlocks}` });
  try { saveState(st); } catch (e) {
    return unchecked(input, `the tests do not pass or were changed, and the blocked stops cannot be counted, because the state of the task cannot be written (${why(e)}): ${statePath(root)}`);
  }
  const parts = [`FORGE TASK GATE (block ${st.blocks} of ${st.maxBlocks}): this task is not done. Its project: ${oneLine(root)}`];
  if (v.length) {
    parts.push('Test files, the test command, or the modules it runs changed since the task began. Restore or remove them; the gate does not run the tests until you do:');
    parts.push(...v.map((x) => `  - ${x}`));
    if (st.baseCommit) parts.push(`  Restore tracked files with: git checkout ${st.baseCommit} -- <file>`);
  } else {
    if (t.ran === 0) parts.push(`No test ran, so this is no pass: \`${st.testCommand}\` ended with ${t.why}, and its own output says that none ran. ${whereTestsAre(st)}\nLast lines:`, tail(t.out));
    else parts.push(`\`${st.testCommand}\` failed (${t.why}). Last lines:`, tail(t.out));
    if (rep && rep.errors[0] !== 'no conflict report') parts.push(`Your conflict report was not accepted:\n${rep.errors.map((e) => `  - ${e}`).join('\n')}`);
  }
  parts.push(`Either make the code pass the unchanged tests, or, if a test contradicts the spec, write ${REPORT_REL}:\n${REPORT_FORMAT}`);
  return { decision: 'block', reason: parts.join('\n') };
}

// ── CLI and hook entry points ────────────────────────────────────────────────
function readStdin() { return JSON.parse(readFileSync(0, 'utf8') || '{}'); }
function parseFlags(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--mode') o.mode = args[++i];
    else if (a === '--test-cmd') o.testCommand = args[++i];
    else if (a === '--timeout') o.timeout = args[++i];
    else if (a === '--max-blocks') o.maxBlocks = Number(args[++i]);
    else if (a === '--project') o.project = args[++i];
  }
  return o;
}
function statusText(cwd) {
  const st = taskHere(cwd);
  if (st?.damaged) return `Forge task: unknown: ${damagedText(st)}.`;
  if (!st) return 'No Forge task has run in this project.';
  return [
    `Forge task: ${st.status}${st.verdict ? ` (${st.verdict})` : ''}, mode ${st.mode}, since ${st.startedAt}`,
    `project: ${st.root}`,
    `test command: ${st.testCommand}  timeout ${st.testTimeoutSec}s  blocks ${st.blocks}/${st.maxBlocks}`,
    `baseline test files: ${Object.keys(st.manifest).length}${st.baseCommit ? `  base commit ${st.baseCommit.slice(0, 12)}` : ''}`,
  ].join('\n');
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'guard') {
    const msg = guard(readStdin());
    if (msg) { process.stderr.write(`${msg}\n`); return 2; }
    return 0;
  }
  if (cmd === 'gate') {
    const r = gate(readStdin());
    if (r.decision === 'block') process.stdout.write(JSON.stringify({ decision: 'block', reason: r.reason }));
    else if (r.reason) process.stdout.write(JSON.stringify({ systemMessage: r.reason }));
    return 0;
  }
  if (cmd === 'auto') {
    const input = readStdin();
    const cwd = input.cwd || process.cwd();
    const root = projectRoot(cwd);
    let req = enforceRequest(root);
    if (req?.unread) {
      process.stdout.write(`${JSON.stringify({ systemMessage: `[Forge] This project has a ${CONFIG_REL} that cannot be read (${req.unread}), so nothing in it counts.` })}\n`);
      if (!process.env.FORGE_ENFORCE) return 0;
      req = null;
    }
    const want = process.env.FORGE_ENFORCE || req?.autoBegin;
    if (!want || want === '0' || want === 'off' || isActive(loadState(root))) return 0;
    // A folder without a repository of its own belongs to the task above it.
    if (!existsSync(join(root, '.git')) && holding([root]).some(isActive)) return 0;
    if (req && !isAllowed(root, req.key)) {
      const text = req.command
        ? `This project has a ${CONFIG_REL} that asks Forge to run a command each time Claude stops: ${oneLine(req.command)} . Forge did not begin a task. To allow exactly this, run /nxtg-forge:task allow`
        : `This project has a ${CONFIG_REL}, but no test command was found. Forge did not begin a task.`;
      process.stdout.write(`${JSON.stringify({ systemMessage: `[Forge] ${text}` })}\n`);
      return 0;
    }
    const r = within(BEGIN_SEC, () => begin(cwd, { mode: MODES.has(want) ? want : 'implement', carryUnearned: true, allowed: req }));
    process.stdout.write(`${r.ok ? r.msg : `[Forge] Enforcement was requested but no task began: ${r.msg}`}\n`);
    return 0;
  }
  // User-facing CLI: `cli <sub>` (from /nxtg-forge:task) or the sub directly.
  const args = cmd === 'cli' ? rest : argv;
  const [sub, ...more] = args;
  const flags = parseFlags(more);
  const cwd = flags.project ? resolve(flags.project) : process.cwd();
  let r;
  if (!sub || sub === 'status') { process.stdout.write(`${statusText(cwd)}\n`); return 0; }
  if (sub === 'begin') r = begin(cwd, flags);
  else if (sub === 'tests' || sub === 'implement') r = setMode(cwd, sub);
  else if (sub === 'mode') r = setMode(cwd, more[0]);
  else if (sub === 'abort') r = abort(cwd);
  else if (sub === 'allow') r = allow(cwd);
  else if (sub === 'disallow') r = disallow(cwd);
  else r = { ok: false, code: 2, msg: `Unknown subcommand "${sub}". Use begin, status, tests, implement, abort, allow or disallow.` };
  (r.ok ? process.stdout : process.stderr).write(`${sub === 'begin' && !r.ok && !/no task begins/i.test(r.msg) ? 'No Forge task began. ' : ''}${r.msg}\n`);
  return r.code;
}

const self = (() => { try { return realpathSync(process.argv[1] || ''); } catch { return ''; } })();
if (self && self === realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  try { process.cwd(); } catch { process.chdir(parse(process.execPath).root); } // the folder is gone; the hook input names it
  try { process.exitCode = main(argv); } catch (e) {
    // Exit 1 of a hook allows. So the guard says 2, and task-enforce.sh turns every other exit into a refusal or a block.
    const msg = `the check stopped with an error (${why(e)})`;
    if (argv[0] === 'guard') { process.stderr.write(`FORGE TASK GUARD: ${msg}, so this call is refused.\n`); process.exitCode = 2; }
    else if (argv[0] === 'auto') process.stdout.write(`[Forge] Enforcement was requested but no task began: ${e?.message ?? e}\n`);
    else {
      const begins = argv.find((a) => a !== 'cli') === 'begin';
      process.stderr.write(`Forge task: ${begins ? 'no task began: ' : ''}${e?.message ?? e}\n`); process.exitCode = 1;
    }
  }
}
