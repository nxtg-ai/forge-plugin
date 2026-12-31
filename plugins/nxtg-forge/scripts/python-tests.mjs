// Where are the Python tests of a project, and which command runs them? unittest looks for test*.py and goes only into
// folders with an __init__.py, so `python3 -m unittest` finds nothing in a tests/ folder without one. And it runs only
// classes of unittest.TestCase: a test that is a plain function needs pytest.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import { readProjectFile } from '../servers/governance-mcp/project-files.mjs';
import { absolutePath } from '../servers/governance-mcp/project-git.mjs';

export const PROJECT_FILES = new Set(['package.json', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'composer.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'pytest.ini', 'tox.ini', 'Gemfile']);
const isTest = (f) => /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(f);

/** The Python tests, and which of them are this project's own: not in a folder with a project file of its own, not test data. */
export function pythonTests(files) {
  const own = files.filter((f) => f.includes('/') && PROJECT_FILES.has(basename(f))).map((f) => `${dirname(f)}/`);
  return files.filter(isTest).map((file) => ({ file, ours: !/(^|\/)(__tests__|fixtures?|testdata|examples?|vendor)\//.test(file) && !own.some((o) => file.startsWith(o)) }));
}

/** The folders from which unittest finds the tests, each with its pattern. */
export function unittestPlaces(files) {
  const all = new Set(files), places = new Map();
  for (const { file, ours } of pythonTests(files)) {
    let dir = dirname(file);
    while (dir !== '.' && all.has(`${dir}/__init__.py`)) dir = dirname(dir);
    const pattern = basename(file).startsWith('test') ? 'test*.py' : '*_test.py';
    if (ours || dir === '.') places.set(`${dir}\n${pattern}`, { dir, pattern });
  }
  return [...places.keys()].sort().map((k) => places.get(k));
}

const SAFE = /^[\p{L}\p{N}_.@][\p{L}\p{N}_.@+/ -]*$/u;
const quoted = (dir) => (dir.includes(' ') ? `'${dir}'` : dir);

/**
 * The command that finds them all, or null. It goes to a shell, and a project can come from someone else, so a folder
 * name with anything but letters, digits, spaces and a few signs gives no command.
 */
export function unittestCommand(files, python = 'python3', more = '') {
  const places = unittestPlaces(files);
  if (!places.length || !places.every(({ dir }) => SAFE.test(dir))) return null;
  return places.map(({ dir, pattern }) => {
    const from = dir === '.' ? '' : ` -s ${quoted(dir)}`, named = pattern === 'test*.py' ? '' : ` -p '${pattern}'`;
    return `${python} -m unittest${from || named ? ` discover${from}${named}` : ''}${more}`;
  }).join(more ? '; ' : ' && ');
}

// What unittest leaves out: a function outside a class, and a class Test... without a parent. What it runs: a class with one.
const PLAIN_CLASS = /^class[ \t]{1,9}Test\w{0,200}[ \t]{0,9}(?:\([ \t]{0,9}(?:object)?[ \t]{0,9}\))?[ \t]{0,9}:/m;
const FUNCTIONS = /^(?:async[ \t]{1,9})?def[ \t]{1,9}(test\w{0,200})[ \t]{0,9}\(/gm;
const CASES = /^class[ \t]{1,9}(?=[^\n:]{0,400}(?:Test|Case))\w{1,200}[ \t]{0,9}\((?![ \t]{0,9}(?:object)?[ \t]{0,9}\))/m;
const RUNS = /\bunittest\.(?:main|TestSuite|TestLoader|defaultTestLoader|makeSuite)\b/;
const IMPORTS_PYTEST = /^[ \t]{0,99}(?:import|from)[ \t]{1,9}pytest\b/m;
/** Has the function whose ( ends at `at` an argument without a default? One that is too long to read counts as yes. */
function needsArgument(text, at) {
  const head = text.slice(at, at + 500).replace(/#.*|'[^'\n]*'|"[^"\n]*"/g, (s) => (s[0] === '#' ? '' : 'x'));
  let depth = 0, part = '';
  const needs = () => /^[^*/]/.test(part.trim()) && !part.includes('=');
  for (const c of head) {
    if (depth === 0 && (c === ',' || c === ')')) { if (needs()) return true; if (c === ')') return false; part = ''; continue; }
    if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
    if (depth === 0 || c !== '=') part += c;
  }
  return true;
}
/**
 * One test file: does it have tests that need pytest (plain), or classes of unittest (cases)? In a file written for
 * unittest, test_suite and test_main start or collect the others, and a function with an argument is a helper: they are
 * no tests. pytest would run them all the same, and fail on the one named in `fails`.
 */
function look(root, all, file) {
  let text = ''; try { text = readProjectFile(join(root, file)); } catch { /* then nothing is known of it */ }
  const names = [...text.matchAll(FUNCTIONS)], cases = CASES.test(text);
  let dir = dirname(file), conftest = all.has('conftest.py');
  for (; dir !== '.'; dir = dirname(dir)) conftest ||= all.has(`${dir}/conftest.py`);
  if (!(cases || RUNS.test(text)) || conftest || IMPORTS_PYTEST.test(text)) return { file, cases, plain: names.length > 0 || PLAIN_CLASS.test(text), fails: null };
  const helpers = new Set(names.filter((m) => m[1] === 'test_main' || needsArgument(text, m.index + m[0].length)));
  const tests = names.filter((m) => m[1] !== 'test_suite' && !helpers.has(m));
  return { file, cases, plain: PLAIN_CLASS.test(text) || tests.length > 0, fails: [...helpers][0]?.[1] ?? null };
}
const ownTests = (files) => pythonTests(files).filter((t) => t.ours || dirname(t.file) === '.').map((t) => t.file);
/** The name that Python gives a test file: two files with one name cannot be in one run of pytest as it is set by default. */
function moduleOf(all, file) {
  let dir = dirname(file);
  while (dir !== '.' && all.has(`${dir}/__init__.py`)) dir = dirname(dir);
  return dir === '.' ? file : file.slice(dir.length + 1);
}

/**
 * The python that can run pytest here, or null. The .venv of the project decides when there is one, by its files. Else
 * python3 is asked, and not a program called pytest on the PATH, which can belong to another Python. Nothing of the
 * project runs: its folder is not on the path of the question.
 */
const asked = new Map();
export function pytestPython(root) {
  if (existsSync(join(root, '.venv', 'bin', 'python'))) return existsSync(join(root, '.venv', 'bin', 'pytest')) ? '.venv/bin/python' : null;
  const PATH = absolutePath(process.env.PATH);
  if (!asked.has(PATH)) {
    const { PYTHONPATH, ...env } = process.env;
    asked.set(PATH, spawnSync('python3', ['-c', 'import sys; sys.path = [p for p in sys.path if p]; import pytest'], { cwd: root, env: { ...env, PATH }, stdio: 'ignore', timeout: 10000 }).status === 0);
  }
  return asked.get(PATH) ? 'python3' : null;
}

/** What pytest needs beside -q to run the project's own tests and no others, or null when a name could break the command. */
export function pytestArgs(files) {
  const all = new Set(files), own = ownTests(files), names = own.map((f) => moduleOf(all, f));
  const others = [...new Set(pythonTests(files).map((t) => t.file).filter((f) => !own.includes(f)).map(dirname))].sort();
  const top = others.filter((d) => !others.some((o) => d.startsWith(`${o}/`)));
  if (!top.every((d) => SAFE.test(d))) return null;
  return [...(new Set(names).size < names.length ? ['--import-mode=importlib'] : []), ...top.map((d) => `--ignore=${d}`)];
}

/**
 * The tests that unittest leaves out, by file, and the pytest command for all tests. Without a command `why` says why:
 * pytest is not there, or it would fail where unittest does not.
 */
export function pytestChoice(root, files) {
  const all = new Set(files), tests = ownTests(files).map((f) => look(root, all, f)), plain = tests.filter((t) => t.plain).map((t) => t.file);
  if (!plain.length) return { tests, plain, command: null };
  const no = (why) => ({ tests, plain, command: null, why });
  const python = pytestPython(root), args = pytestArgs(files), fails = tests.find((t) => t.fails);
  if (!python) return no('they need pytest, and it is not installed');
  if (!args) return no('they need pytest, and a folder name here cannot go into its command');
  // Files with one name in two folders: unittest runs each folder by itself, as such a project may need.
  if (args.includes('--import-mode=importlib') && tests.some((t) => t.cases)) return no('they need pytest, and it can stop at two test files of the same name');
  if (fails) return no(`they need pytest, and it would also run ${fails.fails} in ${JSON.stringify(fails.file).replace(/[^\x20-\x7e\p{L}\p{N}]/gu, '?')}, which is no test`);
  return { tests, plain, command: [`${python} -m pytest -q`, ...args.map((a) => (a.includes(' ') ? `'${a}'` : a))].join(' ') };
}
export const pytestCommand = (root, files) => pytestChoice(root, files).command;

/** The words of a command, and && or ; as they stand. null: the shell does more with it than Forge can read. */
function words(command) {
  const out = [];
  let rest = command.trim(), m;
  while (rest) {
    if (!(m = /^(?:&&|;)|^(?:'[^']*'|"[^"$`\\]*"|[^\s'"$`\\|&;<>()*?[\]{}~#!])+/.exec(rest))) return null;
    out.push(/^(?:&&|;)$/.test(m[0]) ? { op: true } : { text: m[0].replace(/'([^']*)'|"([^"]*)"/g, '$1$2') });
    rest = rest.slice(m[0].length).trimStart();
  }
  return out;
}
/** Where one unittest command looks: { dir, pattern }, or null when it names its tests or is another command. */
function looksIn(w) {
  let i = 0;
  while (/^[A-Za-z_]\w*=/.test(w[i] ?? '')) i++;
  if (!/^python[\d.]*$/.test(posix.basename(w[i++] ?? ''))) return null;
  while (/^-[BbEIOPqsSu]+$/.test(w[i] ?? '')) i++;
  if (w[i++] !== '-m' || w[i++] !== 'unittest') return null;
  const discover = w[i] === 'discover', place = {}, names = ['dir', 'pattern', 'top'];
  if (discover) i++;
  for (; i < w.length; i++) {
    const [, option, value] = /^(--[a-z-]+)=(.*)$/.exec(w[i]) ?? [null, w[i], undefined];
    const name = { '-s': 'dir', '--start-directory': 'dir', '-p': 'pattern', '--pattern': 'pattern', '-t': 'top', '--top-level-directory': 'top' }[option];
    if (/^(-[vqfcb]+|--(verbose|quiet|failfast|catch|buffer|locals))$/.test(w[i])) continue;
    if (!discover || (!name && option.startsWith('-'))) return null;
    if (name) { place[name] = value ?? w[++i]; if (place[name] === undefined) return null; }
    else { const next = names.find((n) => !(n in place)); if (!next) return null; place[next] = w[i]; }
  }
  const dir = posix.normalize(place.dir || '.').replace(/(.)\/$/, '$1');
  return /^(\/|\.\.(\/|$))/.test(dir) || /[[\]]|(\*.*){5}/.test(place.pattern ?? '') ? null : { dir, pattern: place.pattern };
}

/**
 * What a unittest command leaves out: folders with tests, and files with tests that need pytest (`plain`, and `why` they
 * do not run). `finds` is the command for all tests, or for all but the plain ones when pytest cannot run them. Empty also
 * when the command names its tests, or when Forge cannot read it, for example a script.
 */
export function leftOut(root, files, command) {
  const none = { folders: [], plain: [], finds: null };
  if (!/\bunittest\b/.test(command)) return none;
  const said = words(command), parts = [[]];
  for (const w of said ?? []) { if (w.op) parts.push([]); else parts.at(-1).push(w.text); }
  const looks = parts.filter((p) => p.length).map(looksIn), all = new Set(files);
  if (!said || !looks.length || looks.includes(null) || looks.some(({ dir }) => dir !== '.' && !files.some((f) => f.startsWith(`${dir}/`)))) return none;
  const runs = ({ dir, pattern = 'test*.py' }, file) => {
    if (dir !== '.' && !file.startsWith(`${dir}/`)) return false;
    for (let d = dirname(file); d !== dir && d !== '.'; d = dirname(d)) if (!all.has(`${d}/__init__.py`)) return false;
    return new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.')}$`).test(basename(file));
  };
  const choice = pytestChoice(root, files), finds = choice.command;
  const tests = choice.tests.map((t) => ({ dir: dirname(t.file), late: !basename(t.file).startsWith('test'), plain: t.plain && !t.cases, run: looks.some((l) => runs(l, t.file)) }))
    .filter((t) => finds || !t.plain).map((t) => ({ ...t, run: t.run && !t.plain })); // without pytest there is no command for the plain ones
  const chosen = looks.some((l) => l.pattern); // a pattern given by hand: then only a folder of which nothing runs
  const folders = new Map();
  for (const { dir, late } of tests.filter((t) => !t.run)) {
    if (!tests.some((t) => t.run && t.dir === dir && (chosen || t.late === late))) folders.set(`${dir}\n${late}`, { dir, pattern: late ? '*_test.py' : null });
  }
  const named = [...folders.values()].map((f) => f.dir), plain = choice.plain.filter((f) => !finds || !named.includes(dirname(f)));
  if (!folders.size && !plain.length) return none;
  return { folders: [...folders.keys()].sort().map((k) => folders.get(k)), plain, why: choice.why ?? 'unittest does not run them', finds: finds ?? (folders.size ? unittestCommand(files) : null), all: Boolean(finds) || !plain.length };
}
