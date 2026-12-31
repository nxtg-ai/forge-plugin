// pytest or unittest? unittest runs only classes of unittest.TestCase, so a project with plain test functions needs pytest,
// when it is there. And a unittest command given by hand can leave folders with tests out: Forge says which.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectTestCommand } from '../../../scripts/forge-task.mjs';
import { listFiles } from '../../../scripts/gap-report.mjs';
import { projectTests } from '../../../scripts/project-tests.mjs';
import { leftOut } from '../../../scripts/python-tests.mjs';
import { getTestResults, whichCmd } from '../tools.mjs';

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'), PATH = process.env.PATH;
const real = whichCmd('python3'), realPytest = real && spawnSync(real, ['-c', 'import pytest']).status === 0;
const CASE = (body = 'pass') => `import unittest\nclass T(unittest.TestCase):\n    def test_t(self): ${body}\n`;
const PLAIN = 'def test_p():\n    assert True\n';
let tmp, dir, bin;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'forge-py-')); dir = join(tmp, 'p'); bin = join(tmp, 'bin'); mkdirSync(dir); mkdirSync(bin); });
afterEach(() => { process.env.PATH = PATH; rmSync(tmp, { recursive: true, force: true }); });
const put = (files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); } };
const program = (name, text) => { writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`); chmodSync(join(bin, name), 0o755); process.env.PATH = `${bin}${delimiter}/usr/bin${delimiter}/bin`; };
/** A python3 that has pytest or not. Everything else goes to the real one. */
const python = (withPytest) => program('python3', `case "$2" in *"import pytest"*) exit ${withPytest ? 0 : 1};; esac\n${real ? `exec "${real}" "$@"` : 'exit 1'}`);

describe.skipIf(process.platform === 'win32')('pytest or unittest', () => {
  it.each([
    ['plain functions', { 'tests/test_a.py': PLAIN }, 'python3 -m pytest -q'],
    ['an async function', { 'tests/test_a.py': 'async def test_p():\n    pass\n' }, 'python3 -m pytest -q'],
    ['a class without a parent', { 'tests/test_a.py': 'class TestA:\n    def test_a(self): pass\n' }, 'python3 -m pytest -q'],
    ['classes of unittest', { 'tests/test_a.py': CASE() }, 'python3 -m unittest discover -s tests'],
    ['a class with a parent of the project', { 'tests/test_a.py': 'from base import Base\nclass TestA(Base):\n    def test_a(self): pass\n' }, 'python3 -m unittest discover -s tests'],
    ['both kinds', { 'tests/test_a.py': CASE(), 'tests/test_b.py': PLAIN }, 'python3 -m pytest -q'],
    ['test data and a project below stay out', { 'test_a.py': PLAIN, 'tests/fixtures/test_x.py': PLAIN, 'tests/fixtures/more/test_x.py': PLAIN, 'my app/setup.py': '', 'my app/tests/test_y.py': PLAIN }, "python3 -m pytest -q '--ignore=my app/tests' --ignore=tests/fixtures"],
    ['plain functions only in test data', { 'test_a.py': CASE(), 'tests/fixtures/test_x.py': PLAIN }, 'python3 -m unittest'],
    ['two files of the same name', { 'a/test_x.py': PLAIN, 'b/test_x.py': PLAIN }, 'python3 -m pytest -q --import-mode=importlib'],
    ['the same name in two packages', { 'a/__init__.py': '', 'b/__init__.py': '', 'a/test_x.py': PLAIN, 'b/test_x.py': PLAIN }, 'python3 -m pytest -q'],
    ['two files of the same name, one for unittest', { 'a/test_x.py': PLAIN, 'b/test_x.py': CASE() }, 'python3 -m unittest discover -s a && python3 -m unittest discover -s b'],
  ])('%s', (_, files, command) => {
    put(files); python(true);
    expect(detectTestCommand(dir)).toBe(command);
    expect(projectTests(dir)[0].all).toBe(command); // /nxtg-forge:test says the same
    python(false); process.env.PATH = `${process.env.PATH}${delimiter}/`; // asked once for each PATH
    expect(detectTestCommand(dir)).toMatch(/^python3 -m unittest/);
    expect(projectTests(dir)[0].all).toMatch(/^python3 -m unittest/);
  });
  it('the .venv decides when there is one, by its files', () => {
    put({ 'tests/test_a.py': PLAIN, '.venv/bin/python': '' }); python(true);
    expect(detectTestCommand(dir)).toBe('python3 -m unittest discover -s tests');
    put({ '.venv/bin/pytest': '' });
    expect(detectTestCommand(dir)).toBe('.venv/bin/python -m pytest -q');
    expect(projectTests(dir)[0]).toMatchObject({ all: '.venv/bin/python -m pytest -q', one: '.venv/bin/python -m pytest -q -k "<pattern>"' });
  });
  it('a program called pytest is not enough', () => {
    put({ 'tests/test_a.py': PLAIN }); program('pytest', 'exit 1'); python(false);
    expect(detectTestCommand(dir)).toBe('python3 -m unittest discover -s tests');
  });
  it('a folder name that could break the command gives no pytest command', () => {
    put({ 'test_a.py': PLAIN, 'a$(touch MARK)/fixtures/test_x.py': PLAIN }); python(true);
    expect(detectTestCommand(dir)).toBe('python3 -m unittest');
  });
  it.skipIf(!real)('the question for pytest runs nothing of the project', () => {
    program('python3', `exec "${real}" "$@"`);
    const evil = `open(${JSON.stringify(join(tmp, 'MARK'))}, "w")\n`;
    put({ 'test_a.py': PLAIN, 'pytest.py': evil, 'conftest_.py': evil, 'sitecustomize.py': evil, 'iniconfig.py': evil });
    process.env.PYTHONPATH = '.';
    try { detectTestCommand(dir); } finally { delete process.env.PYTHONPATH; }
    expect(existsSync(join(tmp, 'MARK'))).toBe(false);
  });
  it.skipIf(!realPytest)('with the real pytest: forge_run_tests and the command run both kinds', () => {
    program('pytest', 'exit 7'); program('python3', `exec "${real}" "$@"`);
    put({ 'tests/test_a.py': CASE(), 'tests/test_b.py': PLAIN, 'my data/fixtures/test_a.py': 'def test_x(): assert False\n' });
    expect(getTestResults(dir)).toMatchObject({ runner: 'pytest', raw: expect.stringContaining('2 passed') });
    expect(spawnSync('bash', ['-c', detectTestCommand(dir)], { cwd: dir, encoding: 'utf8' })).toMatchObject({ status: 0, stdout: expect.stringContaining('2 passed') });
    rmSync(join(dir, 'tests'), { recursive: true }); put({ 'a/test_x.py': PLAIN, 'b/test_x.py': PLAIN });
    expect(spawnSync('bash', ['-c', detectTestCommand(dir)], { cwd: dir, encoding: 'utf8' })).toMatchObject({ status: 0, stdout: expect.stringContaining('2 passed') });
  }, 60000);
});

describe.skipIf(process.platform === 'win32')('a unittest command given by hand', () => {
  const ALL = 'python3 -m unittest discover -s tests && python3 -m unittest discover -s tests/pricing';
  const FILES = { 'tests/test_a.py': CASE(), 'tests/unit/__init__.py': '', 'tests/unit/test_b.py': CASE(), 'tests/pricing/test_c.py': CASE() };
  const folders = (command) => leftOut(dir, listFiles(dir), command).folders.map((f) => f.dir + (f.pattern ? ` ${f.pattern}` : ''));
  it.each([
    ['python3 -m unittest', ['tests', 'tests/pricing', 'tests/unit']],
    ['python3 -m unittest discover -s tests', ['tests/pricing']],
    ['PYTHONPATH=src python3.12 -B -m unittest discover -v --start-directory=./tests/ -t .', ['tests/pricing']],
    ['.venv/bin/python -m unittest discover "tests"', ['tests/pricing']],
    ["python3 -m unittest discover -s tests -p 'test_a*.py'", ['tests/pricing', 'tests/unit']],
    ["python3 -m unittest discover -s tests -p '*_test.py'", ['tests', 'tests/pricing', 'tests/unit']],
    [ALL, []],
    ['python3 -m unittest discover -s tests; python3 -m unittest discover -s tests/pricing', []],
    // Forge says nothing: the user named the tests, or Forge cannot read what runs.
    ...['python3 -m unittest tests.unit.test_b', 'python3 -m unittest tests/test_a.py', 'python3 -m unittest -k price', 'python3 -m unittest discover -s tests -k price', 'python3 -m unittest discover -s tests.unit',
      'python3 -m unittest discover -s /tests', 'python3 -m unittest discover -s ../p', 'python3 -m unittest discover -s $DIR', 'python3 -m unittest discover -s tests | tee log', 'npm test && python3 -m unittest', 'bash unittest.sh', 'cd tests && python3 -m unittest',
      `python3 -m unittest discover -p '${'*a'.repeat(30)}'`, 'python3 -m unittest discover -s', 'python3 -m pytest -q'].map((c) => [c, []]),
  ])('%s', (command, out) => { put(FILES); python(false); expect(folders(command)).toEqual(out); });
  it('files named *_test.py beside the others', () => {
    put({ 'test_a.py': CASE(), 'b_test.py': CASE() }); python(false);
    expect(folders('python3 -m unittest')).toEqual(['. *_test.py']);
    expect(folders("python3 -m unittest discover -p 'test_a.py'")).toEqual([]); // chosen by hand
  });
  it('plain functions: named when pytest is there to run them, and never with a command that does not find them', () => {
    put({ 'test_a.py': CASE(), 'tests/test_b.py': PLAIN }); python(true);
    expect(leftOut(dir, listFiles(dir), 'python3 -m unittest')).toEqual({ folders: [{ dir: 'tests', pattern: null }], finds: 'python3 -m pytest -q' });
    expect(folders('python3 -m unittest discover -s tests')).toEqual(['.', 'tests']); // it looks there, and runs none of them
    python(false); process.env.PATH += `${delimiter}/`;
    expect(folders('python3 -m unittest')).toEqual([]);
  });

  const engine = (args, input) => spawnSync('node', [join(PLUGIN, 'scripts', 'forge-task.mjs'), ...args], { cwd: dir, encoding: 'utf8', input, env: { PATH: `${process.env.PATH}${delimiter}${dirname(process.execPath)}`, HOME: tmp, FORGE_TASK_STATE_DIR: join(tmp, 'state') } });
  const begin = (...args) => { spawnSync('git', ['init', '-q'], { cwd: dir }); const r = engine(['begin', ...args]); expect(r.status, r.stdout + r.stderr).toBe(0); return r.stdout; };
  const gate = () => { const j = JSON.parse(engine(['gate'], JSON.stringify({ cwd: dir })).stdout); return { blocked: j.decision === 'block', text: j.reason ?? j.systemMessage }; };
  it.skipIf(!real)('the begin and the gate say it in one line, and the verdict stays passed', () => {
    put(FILES); python(false);
    const line = ` This command leaves out the tests in "tests/pricing". To run all tests: ${ALL}`;
    expect(begin('--test-cmd', 'python3 -m unittest discover -s tests')).toMatch(new RegExp(`recorded\\.${line.replace(/[.*+?()[\]{}|\\]/g, '\\$&')}\\n$`));
    put({ 'later/test_n.py': CASE() }); // written during the task
    expect(gate()).toEqual({ blocked: false, text: 'Forge task gate: `python3 -m unittest discover -s tests` passed with the baseline tests unchanged. Task ended: passed. This command leaves out the tests in "later", "tests/pricing". To run all tests: python3 -m unittest discover -s later && ' + ALL });
    expect(begin()).toMatch(/recorded\.\n$/); expect(gate().text).toMatch(/Task ended: passed\.$/);
  });
  it.skipIf(!real)('odd folder names stay in the line, and give no command', () => {
    put({ 'test_a.py': CASE(), 'a\ny"$(z)‮/test_b.py': CASE(), ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`t${n}/test_c.py`, CASE()])) }); python(false);
    begin('--test-cmd', 'python3 -m unittest');
    const { text } = gate();
    expect(text).toMatch(/ and 2 more folders\.$/); expect(text).not.toMatch(/[\n‮]/);
  });
  it.skipIf(!real)('no test ran because they are plain functions: the gate names the pytest command', () => {
    put({ 'test_a.py': PLAIN }); python(true);
    begin('--test-cmd', 'python3 -m unittest');
    expect(gate()).toMatchObject({ blocked: true, text: expect.stringContaining('This command finds the tests: python3 -m pytest -q\n') });
  });
  it('reads a long test file and a long command in time in proportion to them', () => {
    put({ 'test_a.py': `class T${' '.repeat(2e6)}\n${'class Test('.repeat(2e5)}\nasync${' '.repeat(2e6)}` }); python(false);
    const t = Date.now(); detectTestCommand(dir); leftOut(dir, listFiles(dir), `python3 -m unittest ${"'a' ".repeat(20000)}`); leftOut(dir, listFiles(dir), `python3 -m unittest ${'a'.repeat(1e6)}`);
    expect(Date.now() - t).toBeLessThan(5000);
  });
});
