// A gate that says "passed" when no test ran is worth nothing. Many runners end with exit 0 then; their own output says it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unittestCommand } from '../../../scripts/python-tests.mjs';
import { testsRan } from '../../../scripts/tests-ran.mjs';
import { whichCmd } from '../tools.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), PLUGIN = join(HERE, '..', '..', '..');
const RECORDED = JSON.parse(readFileSync(join(HERE, 'fixtures', 'tests-ran.json'), 'utf8')); // from the real tools, 2026-12-29
let tmp;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'forge-ran-')); });
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('testsRan', () => {
  it.each(RECORDED.map((r) => [r.name, r]))('%s', (_, { output, ran }) => {
    expect(testsRan(output)).toBe(ran);
    expect(testsRan(output.replaceAll('\n', '\r\n'))).toBe(ran);
  });
  const zero = RECORDED.find((r) => r.name === 'cargo test, no test').output;
  it.each([
    ['nothing', '', null],
    ['a tool that it does not know', 'all fine\n', null],
    ['a Rust test program with its own harness', `${zero}     Running tests/own.rs (target/debug/deps/own-1)\nall fine\n`, null],
    ['another tool in the same command', `${zero}\n  3 passed (2.1s)\n`, 1],
    ['a second test program that has tests', `${zero}test result: ok. 2 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out\n`, 2],
    ['one test of unittest with two skipped parts', 'Ran 1 test in 0.000s\n\nOK (skipped=2)\n', 1],
    ['Jest, only skipped', 'Tests:       2 skipped, 2 total\n', 0],
    ['Jest, one passed', 'Tests:       1 skipped, 10 passed, 11 total\n', 10],
  ])('%s', (_, output, ran) => expect(testsRan(output)).toBe(ran));
  it('takes time in proportion to the output', () => {
    const t = Date.now(); testsRan(`${'1 a, '.repeat(90)}\n`.repeat(20000)); testsRan('9'.repeat(5e6)); testsRan(' '.repeat(5e6));
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe('unittestCommand', () => {
  it.each([
    [['test_a.py', 'tests/__init__.py', 'tests/test_b.py'], 'python3 -m unittest'],
    [['tests/test_b.py', 'tests/unit/__init__.py', 'tests/unit/test_c.py'], 'python3 -m unittest discover -s tests'],
    [['calc_test.py'], "python3 -m unittest discover -p '*_test.py'"],
    [['tests/fixtures/test_x.py', 'backend/setup.py', 'backend/tests/test_y.py'], null],
    [['prüfung/test_a.py'], 'python3 -m unittest discover -s prüfung'],
    [['a.py'], null],
  ])('%j', (files, command) => expect(unittestCommand(files)).toBe(command));
  it.each(["a'b", 'a"b', 'a$(touch MARK)', 'a`touch MARK`', 'a;touch MARK', 'a\ntouch MARK', 'a&b', '-x', 'a\\b', 'a\u2028b', 'a|b', 'a*'])('a folder with the name %j never reaches a shell', (dir) => {
    expect(unittestCommand([`${dir}/test_a.py`])).toBeNull();
    expect(unittestCommand([`${dir}/test_a.py`, 'tests/test_b.py'])).toBeNull();
  });
});

describe.skipIf(process.platform === 'win32')('the gate of a task', () => {
  const put = (files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(tmp, 'p', f)), { recursive: true }); writeFileSync(join(tmp, 'p', f), text); } };
  const engine = (args, input) => spawnSync('node', [join(PLUGIN, 'scripts', 'forge-task.mjs'), ...args], { cwd: join(tmp, 'p'), encoding: 'utf8', input, env: { PATH: process.env.PATH, HOME: tmp, FORGE_TASK_STATE_DIR: join(tmp, 'state') } });
  const begin = (...args) => { spawnSync('git', ['init', '-q'], { cwd: join(tmp, 'p') }); const r = engine(['begin', ...args]); expect(r.status, r.stdout + r.stderr).toBe(0); return r.stdout; };
  const gate = () => { const j = JSON.parse(engine(['gate'], JSON.stringify({ cwd: join(tmp, 'p') })).stdout); return { blocked: j.decision === 'block', text: j.reason ?? j.systemMessage }; };
  const TEST = 'import unittest\nfrom calc import add\nclass T(unittest.TestCase):\n    def test_add(self): self.assertEqual(add(1, 2), 3)\n';

  it.each(RECORDED.filter((r) => r.ran === 0).map((r) => [r.name, r]))('no pass with exit 0: %s', (_, { output }) => {
    put({ 'said.txt': output }); begin('--test-cmd', 'cat said.txt');
    const g = gate();
    expect(g.blocked).toBe(true);
    expect(g.text).toContain('No test ran, so this is no pass: `cat said.txt` ended with exit 0');
  });
  it('a command that does not say how many tests ran: the exit code decides, and the text claims no more', () => {
    put({ a: '' }); begin('--test-cmd', 'echo fine');
    const g = gate();
    expect(g).toMatchObject({ blocked: false, text: expect.stringContaining('ended with exit 0') });
    expect(g.text).not.toMatch(/passed/);
    expect(engine(['status']).stdout).toContain('ended (exit 0)');
  });
  it('after the last blocked stop it says that still no test ran', () => {
    put({ 'said.txt': 'Ran 0 tests in 0.000s\n\nOK\n' }); begin('--test-cmd', 'cat said.txt', '--max-blocks', '1');
    expect(gate().blocked).toBe(true);
    expect(gate()).toMatchObject({ blocked: false, text: expect.stringMatching(/NOT DONE\. After 1 blocked stops still no test ran/) });
  });
  it.skipIf(!whichCmd('python3'))('unittest, on every Python: the detected command finds tests/ without an __init__.py, and the short one is no pass', () => {
    put({ 'calc.py': 'def add(a, b): return 0\n', 'tests/test_calc.py': TEST });
    expect(begin()).toContain('test command `python3 -m unittest discover -s tests`');
    expect(gate()).toMatchObject({ blocked: true, text: expect.stringContaining('AssertionError: 0 != 3') });
    put({ 'calc.py': 'def add(a, b): return a + b\n' });
    expect(gate()).toMatchObject({ blocked: false, text: expect.stringContaining('Task ended: passed') });
    begin('--test-cmd', 'python3 -m unittest');
    const g = gate();
    expect(g).toMatchObject({ blocked: true, text: expect.stringContaining('This command finds the tests: python3 -m unittest discover -s tests\n') });
    put({ 'tests/__init__.py': '' }); // the other way that the text names
    expect(gate()).toMatchObject({ blocked: false, text: expect.stringContaining('Task ended: passed') });
  });
});
