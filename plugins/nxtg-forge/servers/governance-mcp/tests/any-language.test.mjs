// The commands and the test tool work for a project in any of the languages that Forge reads, not only for TypeScript.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_SECONDS, cargoResults, getTestResults, goResults, whichCmd } from '../tools.mjs';
import { analyze, publicNames, scan } from '../../../scripts/gap-report.mjs';
import { projectTests } from '../../../scripts/project-tests.mjs';
import { sourceFacts } from '../../../scripts/source-facts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), PLUGIN = join(HERE, '..', '..', '..');
const recorded = (n) => readFileSync(join(HERE, 'fixtures', 'results', n), 'utf8');
let tmp, path;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'forge-lang-')); path = process.env.PATH; });
afterEach(() => { process.env.PATH = path; rmSync(tmp, { recursive: true, force: true }); });
const project = (files) => { for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(tmp, p)), { recursive: true }); writeFileSync(join(tmp, p), text); } return tmp; };
const names = (path, text) => { project({ [path]: text }); return publicNames(scan(tmp).source).map((n) => `${n.name}${n.documented ? '' : ' -'}`); };

describe('public names and their comments', () => {
  it('Python: a docstring after a head of one or more lines', () => {
    expect(names('a.py', [
      'def one(a: dict[str, int], b="x: y"):', '    """Doc."""',
      'async def two(', '    a,', '    b,  # a remark: with a colon', ') -> None:', '', "    r'''Doc.'''",
      'def three(): return 1', 'class Four:', '    x = 1', '    def method(self):', '        pass',
      'def _private():', '    pass', 'def five():', '    # a remark', '    return "no doc"', '',
    ].join('\n'))).toEqual(['one', 'two', 'three -', 'Four -', 'five -']);
  });
  it('TypeScript and JavaScript: a comment with two stars, also above a decorator', () => {
    expect(names('a.ts', [
      '/** Doc. */', 'export function one() {}', '/**', ' * Doc.', ' */', '@decorator({ a: 1 })', 'export default class Two {}',
      '/* no doc */', 'export const three = 1;', '// no doc', 'export interface Four {}', 'export abstract class Five {}', 'export type Six = 1;', 'function own() {}', 'export { own };',
    ].join('\n'))).toEqual(['one', 'Two', 'three -', 'Four -', 'Five -', 'Six -']);
  });
  it('Rust: a comment above the attributes, no private items, no test module', () => {
    expect(names('a.rs', [
      '/// Doc.', '#[derive(Debug)]', 'pub struct One;', '/// Doc.', '#[command(', '    name = "x",', ')]', 'pub fn two() {}',
      '#[derive(Debug)]', 'pub enum Three {}', '// no doc', 'pub const fn four() {}', 'pub(crate) fn hidden() {}', 'impl One {', '    /** Doc. */', '    pub async fn five(&self) {}', '}', 'pub mod six;',
      '#[cfg(test)]', 'mod tests {', '    pub fn helper() {}', '}',
    ].join('\n'))).toEqual(['One', 'two', 'Three -', 'four -', 'five']);
  });
  it('Go: a comment right above, no method of a private type', () => {
    expect(names('a.go', [
      'package a', '// One does.', 'func One() {}', '', '// far away', '', 'func Two() {}', '// Three is.', '//go:noinline', 'func (s *Server) Three() {}',
      'func (s *myServer) Four() {}', 'func (Server) Five() {}', 'type Six struct{}', 'func seven() {}', '/* Eight is. */', 'var Eight = 1',
    ].join('\n'))).toEqual(['One', 'Two -', 'Three', 'Five -', 'Six -', 'Eight']);
  });
});

describe('source-facts.mjs', () => {
  it('counts each language, wherever its files are', () => {
    project({
      'app/main.py': '# type: ignore\nx: Any = 1\nprint(1)\ndef f():\n    """Doc."""\n', 'tests/test_main.py': 'print(1)\n',
      'crates/a/src/lib.rs': 'use std::io;\npub fn g() { unsafe { x() } }\n#[cfg(test)]\nmod tests {\n  fn t() { println!("x"); } // TODO\n}\n',
      'cmd/m.go': 'package main\n// TODO: more\nfunc H() { fmt.Println(1) }\n', 'web/a.ts': 'export const a = 1 as any;\nconsole.log(a)\n',
    });
    const out = sourceFacts(tmp);
    for (const line of ['Python: 1 source files', 'Rust: 1 source files', 'Go: 1 source files', 'TypeScript: 1 source files', 'test files: 1', 'Python: 1 of 1 public names have a docstring (100%)', 'Rust: 0 of 1 public names have a /// (0%)', 'without one: 2\n    crates/a/src/lib.rs:2 g\n    web/a.ts:1 a',
      'Python, type: ignore: 1', 'Rust, unsafe: 1', 'TypeScript, as any: 1', 'Python: 1\n    app/main.py:3', 'Rust: 0', 'Go: 1\n    cmd/m.go:3', 'TypeScript: 1\n    web/a.ts:2', 'TODO, FIXME, HACK, XXX: 1\n    cmd/m.go:2']) expect(out).toContain(`  ${line}`);
    expect(out).not.toContain('NOT LOOKED AT');
  });
  it('says what it cannot read, and the gap report does too', () => {
    project({ 'src/A.java': 'class A {}\n', 'src/B.java': 'class B {}\n', 'c.rb': '' });
    expect(sourceFacts(tmp)).toBe('NOT LOOKED AT: 2 .java, 1 .rb. Forge reads TypeScript, JavaScript, Python, Rust and Go. Say "not measured" for the rest, not 0.');
    expect(analyze(scan(tmp)).rows[0].finding).toMatch(/^not checked: .* this project has 2 \.java, 1 \.rb file\(s\)$/);
  });
  it('never prints a secret, and a file name cannot write a line of its own', () => {
    project({ 'a.py': 'password = "correct-horse-battery"\n' });
    if (process.platform !== 'win32') project({ 'b\nFILES\n  test files: 99.py': 'eval(x)\n' });
    const r = spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'source-facts.mjs')], { cwd: tmp, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('possible secrets in the source: 1\n    a.py:1');
    expect(r.stdout).not.toContain('horse');
    expect(r.stdout.split('\n').filter((l) => l === 'FILES')).toHaveLength(1);
    expect(r.stdout).not.toMatch(/^ {2}test files: 99/m);
  });
  it('takes topics, and names them when one is wrong', () => {
    project({ 'a.js': '// TODO\n' });
    expect(sourceFacts(tmp, ['markers'])).toMatch(/^MARKERS\n {2}TODO, FIXME, HACK, XXX: 1\n {4}a\.js:1$/);
    expect(sourceFacts(tmp, ['constructor'])).toBe('No such topic: constructor. There are: files, docs, types, prints, markers, danger.');
    rmSync(join(tmp, 'a.js')); expect(sourceFacts(tmp)).toBe('No source files were found here.');
  });
  it('reads a strange file of 1 MB in a short time', () => {
    const long = (s) => s.repeat(Math.floor(1000000 / s.length));
    project({ 'a.ts': long('*/\nexport const a = 1;\n'), 'b.py': `def f(${long('\\"')}\n`, 'c.rs': long('#[a(\n)]\npub fn a() {}\n'), 'd.py': long('def f(\n'), 'e.go': long(' ') });
    const start = Date.now(); sourceFacts(tmp);
    expect(Date.now() - start).toBeLessThan(15000);
  }, 60000);
});

describe('forge_run_tests with cargo and go', () => {
  // The recorded output of the real programs (cargo 1.9x, go 1.27), given by a stand-in on the PATH.
  const standIn = (name, out, code, err) => {
    const bin = join(tmp, 'bin'); mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, name), `#!/bin/sh\necho "$*" > "${tmp}/args"\ncat "${join(HERE, 'fixtures', 'results', out)}"\n${err ? `cat "${join(HERE, 'fixtures', 'results', err)}" >&2\n` : ''}exit ${code}\n`);
    chmodSync(join(bin, name), 0o755); process.env.PATH = `${bin}${delimiter}/usr/bin${delimiter}/bin`;
  };
  it.skipIf(process.platform === 'win32').each([
    ['cargo test', 'Cargo.toml', 'cargo', 'cargo-good.txt', 0, { numPassed: 4, numFailed: 0, numTotal: 5, success: true }, 'test --no-fail-fast'],
    ['go test', 'go.mod', 'go', 'go-good.jsonl', 0, { numPassed: 1, numFailed: 0, numTotal: 2, success: true }, 'test -json ./...'],
    ['go test', 'go.mod', 'go', 'go-fail.jsonl', 1, { numPassed: 2, numFailed: 1, numTotal: 4, success: false }, 'test -json ./...'],
  ])('%s: %s, %s %s', (runner, manifest, program, out, code, parsed, args) => {
    project({ [manifest]: '' }); standIn(program, out, code);
    expect(getTestResults(tmp)).toMatchObject({ runner, parsed });
    expect(readFileSync(join(tmp, 'args'), 'utf8').trim()).toBe(args);
  });
  it.skipIf(process.platform === 'win32').each([
    ['a Rust test program that crashed', 'Cargo.toml', 'cargo', 'cargo-crash.txt', 101, 'cargo-crash-stderr.txt', 'cargo test ended with exit 101, and not every test program gave a result'],
    ['a Go package that does not compile', 'go.mod', 'go', 'go-build.jsonl', 1, null, 'go test ended with exit 1, and not every test program gave a result'],
  ])('no numbers for %s', (_, manifest, program, out, code, err, notMeasured) => {
    project({ [manifest]: '' }); standIn(program, out, code, err);
    expect(getTestResults(tmp)).toMatchObject({ parsed: null, notMeasured });
  });
  it.skipIf(process.platform === 'win32')('says when the program is not there, and keeps pytest for a Python package with a part in Rust', () => {
    project({ 'Cargo.toml': '' }); process.env.PATH = join(tmp, 'none');
    expect(getTestResults(tmp)).toEqual({ runner: 'cargo test', raw: null, parsed: null, notMeasured: 'cargo is not on the PATH' });
    project({ 'pyproject.toml': '', '.venv/bin/pytest': '#!/bin/sh\necho 2 passed\n' }); chmodSync(join(tmp, '.venv/bin/pytest'), 0o755); process.env.PATH = path;
    expect(getTestResults(tmp).runner).toBe('pytest');
  });
  it.skipIf(process.platform === 'win32')('Rust test programs with their own harness give no count: it says so', () => {
    project({ 'Cargo.toml': '' });
    standIn('cargo', 'cargo-good.txt', 0, 'cargo-crash-stderr.txt'); // 4 programs named, 3 results
    expect(getTestResults(tmp)).toMatchObject({ parsed: { numPassed: 4, numTotal: 5, success: true }, message: 'not every test program gave a count, so these numbers leave some tests out' });
    writeFileSync(join(tmp, 'bin', 'cargo'), '#!/bin/sh\necho all fine\necho "     Running tests/own.rs (target/debug/deps/own-1)" >&2\n');
    expect(getTestResults(tmp)).toMatchObject({ parsed: null, notMeasured: 'cargo test ended with exit 0, but its test programs gave no count' });
  });
  describe.skipIf(process.platform === 'win32')('a machine that has pytest', () => {
    const js = (o) => JSON.stringify(o), T = 'def test_a(): pass\n';
    beforeEach(() => {
      mkdirSync(join(tmp, 'bin')); mkdirSync(join(tmp, 'p')); process.env.PATH = `${join(tmp, 'bin')}${delimiter}/usr/bin${delimiter}/bin`;
      writeFileSync(join(tmp, 'bin', 'pytest'), '#!/bin/sh\necho 1 passed\n'); chmodSync(join(tmp, 'bin', 'pytest'), 0o755);
      python3('*"import pytest"*) exit 1;;'); // the python3 of this machine can have a real pytest, and that one would run
    });
    const python3 = (cases) => { writeFileSync(join(tmp, 'bin', 'python3'), `#!/bin/sh\ncase "$*" in ${cases} esac\nexec /usr/bin/python3 "$@"\n`); chmodSync(join(tmp, 'bin', 'python3'), 0o755); };
    const run = (files) => { project(Object.fromEntries(Object.entries({ README: '', ...files }).map(([f, t]) => [`p/${f}`, t]))); return getTestResults(join(tmp, 'p')); };
    it.each([
      ['only two files', { 'calc.py': '', 'test_calc.py': T }],
      ['tests in a folder, beside a Makefile', { 'calc.py': '', 'tests/calc_test.py': T, Makefile: 'test:\n\ttrue\n' }],
      ['a project file', { 'requirements.txt': '' }],
      ['a Python project further down', { 'main.rb': '', 'py/setup.py': '', 'py/tests/test_x.py': T }],
      ['below a package.json without a test script', { 'package.json': js({ scripts: { lint: 'true' }, devDependencies: { prettier: '3' } }), 'backend/pyproject.toml': '', 'backend/tests/test_b.py': T }],
      ['below, with a setting for pytest and test names of its own', { 'main.rb': '', 'backend/pytest.ini': '', 'backend/check_b.py': T }],
      ['a pyproject.toml that cannot be read', { 'pyproject.toml/x': '' }],
    ])('runs it for Python: %s', (_, files) => expect(run(files)).toEqual({ runner: 'pytest', raw: '1 passed', parsed: null }));
    it.each([
      ['in the same folder', { 'requirements.txt': '' }, 'npm test'],
      ['further down', { 'backend/requirements.txt': '', 'backend/tests/test_b.py': T, 'tool/go.mod': '' }, 'npm test; go test ./... in the folder "tool"'],
    ])('runs it for Python beside a Node test script, %s, and names what it did not run', (_, files, other) => {
      expect(run({ 'package.json': js({ scripts: { test: 'node --test' } }), ...files })).toEqual({ runner: 'pytest', raw: '1 passed', parsed: null, message: `The other tests of this project run with: ${other}.` });
      rmSync(join(tmp, 'bin', 'pytest')); if (whichCmd('pytest')) return;
      const { runner, message } = getTestResults(join(tmp, 'p')); // without pytest both are named
      expect(runner).toBeNull(); expect(message).toMatch(/run with: npm test; /); expect(message).toMatch(/python3 -m (pytest -q|unittest)/);
    });
    it('the pytest of python3 goes before a program called pytest', () => {
      python3('*"import pytest"*) exit 0;; "-m pytest --tb=short -q") echo 2 passed; exit 0;;');
      expect(run({ 'calc.py': '', 'test_calc.py': T })).toEqual({ runner: 'pytest', raw: '2 passed', parsed: null });
    });
    it('runs it for Python below, and says that Vitest is not installed', () => {
      expect(run({ 'package.json': js({ devDependencies: { vitest: '4' } }), 'backend/setup.py': '', 'backend/test_b.py': T })).toMatchObject({ runner: 'pytest', message: expect.stringMatching(/^vitest is in package\.json but not installed\./) });
    });
    it.each([
      ['a requirements.txt of the documentation', { 'package.json': js({ scripts: { test: 'node --test' } }), 'docs/requirements.txt': 'mkdocs\n' }, ' that gives counts. The tests of this project run with: npm test.'],
      ['a folder with a line break in its name', { 'main.rb': '', 'x/a\nb\u2028/go.mod': '' }, ' that gives counts. The tests of this project run with: go test ./... in the folder "x/a\\nb\\u2028".'],
      ['a Node test script', { 'package.json': js({ scripts: { test: 'node --test' } }) }, ' that gives counts. The tests of this project run with: npm test.'],
      ['a Node test script and one Python helper', { 'package.json': js({ scripts: { test: 'node --test' } }), 'tools/test_x.py': T }, ' that gives counts. The tests of this project run with: npm test.'],
      ['Vitest that is not installed', { 'package.json': js({ scripts: { test: 'vitest' }, devDependencies: { vitest: '4' } }), 'tools/test_x.py': T }, ". vitest is in package.json but not installed. Install the project's packages first. Do not fetch it with npx."],
      ['Maven', { 'pom.xml': '<project/>', 'tools/test_x.py': T }, ' that gives counts. The tests of this project run with: mvn test.'],
      ['Ruby with Python among its test data', { 'main.rb': '', 'spec/fixtures/test_x.py': T }, ''],
    ])('does not run it for %s', (_, files, message) => expect(run(files)).toEqual({ runner: null, message: `No test runner detected${message}` }));
    it('/nxtg-forge:test finds the small project too, and keeps a Python project further down in its folder', () => {
      run({ 'calc.py': '', 'test_calc.py': T });
      expect(projectTests(join(tmp, 'p'))).toMatchObject([{ folder: '.', language: 'Python' }]);
      rmSync(join(tmp, 'p'), { recursive: true }); run({ 'main.rb': '', 'py/setup.py': '', 'py/tests/test_x.py': T });
      expect(projectTests(join(tmp, 'p'))).toMatchObject([{ folder: 'py', language: 'Python' }]);
    });
  });
  it.skipIf(process.platform === 'win32').each([
    ['cargo test', { 'Cargo.toml': '' }, 'cargo', 'cargo-good.txt'],
    ['go test', { 'go.mod': '' }, 'go', 'go-good.jsonl'],
  ])('%s: a Python project below is named beside the result', (runner, files, program, out) => {
    project({ ...files, 'py/setup.py': '', 'py/tests/test_x.py': '' }); standIn(program, out, 0);
    expect(getTestResults(tmp)).toMatchObject({ runner, parsed: { success: true }, message: expect.stringMatching(/^The other tests of this project run with: python3 -m unittest discover -s tests in the folder "py"\.$/) });
    process.env.PATH = join(tmp, 'none');
    expect(getTestResults(tmp)).toMatchObject({ runner, notMeasured: `${program} is not on the PATH`, message: expect.stringContaining('in the folder "py"') });
  });
  it.skipIf(process.platform === 'win32').each(['vitest', 'jest'])('%s: a Python project below is named beside the result, and a workspace is not', (runner) => {
    project({ 'package.json': '{}', 'web/package.json': '{"scripts":{"test":"x"}}', [`node_modules/.bin/${runner}`]: `#!/bin/sh\nfor a; do case "$a" in --outputFile=*) echo '{"numPassedTests":1,"numFailedTests":0,"numTotalTests":1,"success":true}' > "\${a#*=}" ;; esac; done\n` });
    chmodSync(join(tmp, 'node_modules/.bin', runner), 0o755);
    expect(getTestResults(tmp)).not.toHaveProperty('message');
    project({ 'py/pyproject.toml': '[tool.pytest.ini_options]\n' });
    expect(getTestResults(tmp)).toMatchObject({ runner, parsed: { numPassed: 1 }, message: expect.stringMatching(/^The other tests of this project run with: python3 -m pytest -q in the folder "py"\./) });
  });
  it.skipIf(process.platform === 'win32')('a Python project without pytest: the answer says what is missing', () => {
    project({ 'pytest.ini': '' }); process.env.PATH = join(tmp, 'none');
    expect(getTestResults(tmp)).toEqual({ runner: null, message: 'No test runner detected that gives counts. The tests of this project run with: python3 -m pytest -q. pytest is neither in the .venv of the project nor on the PATH.' });
  });
  const python = whichCmd('python3');
  it.skipIf(process.platform === 'win32' || !python)('runs unittest for a Python project without pytest, and counts tests, not their parts', () => {
    const bin = join(tmp, 'bin'); mkdirSync(bin); writeFileSync(join(bin, 'python3'), `#!/bin/sh\ncase "$2" in *"import pytest"*) exit 1;; esac\nexec "${python}" "$@"\n`); chmodSync(join(bin, 'python3'), 0o755);
    process.env.PATH = `${bin}${delimiter}/usr/bin${delimiter}/bin`;
    if (whichCmd('pytest')) return; // then pytest runs these tests, as before
    const body = (...tests) => `import unittest\nclass T(unittest.TestCase):\n${tests.map((t) => `    ${t}\n`).join('')}`;
    project({ 'setup.py': '', 'test_a.py': body('def test_one(self): print("Ran 99 tests")', '@unittest.skip("later")', 'def test_two(self): pass', '@unittest.expectedFailure', 'def test_three(self): self.fail()') });
    expect(getTestResults(tmp)).toMatchObject({ runner: 'unittest', parsed: { numPassed: 2, numFailed: 0, numTotal: 3, success: true } });
    expect(projectTests(tmp)[0].all).toBe('python3 -m unittest'); // /nxtg-forge:test says the same
    project({ 'test_b.py': body('def test_parts(self):', '    for n in (1, 2, 3):', '        with self.subTest(n): self.fail()', 'def test_good(self): pass'), 'test_c.py': body('@classmethod', 'def setUpClass(cls): raise ValueError()', 'def test_never(self): pass') });
    expect(getTestResults(tmp).parsed).toEqual({ numPassed: 3, numFailed: 2, numTotal: 6, success: false });
    project({ 'test_d.py': 'import os\nos._exit(0)\n' });
    expect(getTestResults(tmp)).toMatchObject({ parsed: null, notMeasured: 'unittest wrote no result (exit 0)' });
    for (const f of ['test_a.py', 'test_b.py', 'test_c.py', 'test_d.py']) rmSync(join(tmp, f));
    project({ 'test_e.py': '' });
    expect(getTestResults(tmp)).toMatchObject({ runner: 'unittest', parsed: null, notMeasured: expect.stringMatching(/^unittest found no tests\. /) });
    // unittest alone does not look in a folder without an __init__.py, nor at a name like x_test.py.
    rmSync(join(tmp, 'test_e.py')); rmSync(join(tmp, 'setup.py')); project({ 'calc.py': 'N = 1\n', 'tests/test_f.py': `from calc import N\n${body('def test_f(self): self.assertEqual(N, 1)')}`, 'more tests/deep/g_test.py': body('def test_g(self): self.fail()') });
    expect(getTestResults(tmp)).toMatchObject({ runner: 'unittest', parsed: { numPassed: 1, numFailed: 1, numTotal: 2, success: false } });
    const { all, one } = projectTests(tmp)[0], shell = (c) => spawnSync('bash', ['-c', c], { cwd: tmp, encoding: 'utf8', env: process.env });
    expect(all).toBe("python3 -m unittest discover -s 'more tests/deep' -p '*_test.py' && python3 -m unittest discover -s tests");
    expect(shell(all.replace('&&', ';')).stderr.match(/Ran 1 test/g)).toHaveLength(2); // the command that /nxtg-forge:test names finds them
    expect(shell(one.replaceAll('<pattern>', 'test_f')).stderr).toMatch(/Ran 0 tests[^]*Ran 1 test/);
  }, 30000);
  it.skipIf(process.platform === 'win32' || !python).each([
    ['folders without an __init__.py, all names different', 'tests/test_a.py', 'my checks/test_b.py'], // refused by Python 3.10 in one process
    ['files of the same name', 'a/tests/test_main.py', 'b/tests/test_main.py'], // refused by every Python in one process
  ])('unittest counts two folders: %s', (_, one, two) => {
    const bin = join(tmp, 'bin'); mkdirSync(bin); writeFileSync(join(bin, 'python3'), `#!/bin/sh\ncase "$2" in *"import pytest"*) exit 1;; esac\nexec "${python}" "$@"\n`); chmodSync(join(bin, 'python3'), 0o755);
    process.env.PATH = `${bin}${delimiter}/usr/bin${delimiter}/bin`;
    if (whichCmd('pytest')) return;
    const body = (name, what) => `import unittest\nclass T(unittest.TestCase):\n    def ${name}(self): ${what}\n`;
    project({ [one]: body('test_one', 'pass'), [two]: body('test_two', 'pass') });
    expect(getTestResults(tmp)).toMatchObject({ runner: 'unittest', parsed: { numPassed: 2, numFailed: 0, numTotal: 2, success: true } });
    project({ [one]: body('test_one', 'self.fail()') });
    expect(getTestResults(tmp).parsed).toEqual({ numPassed: 1, numFailed: 1, numTotal: 2, success: false });
    project({ [one]: 'def test_one(): pass\n' }); // for pytest: the numbers leave it out, and the answer says so
    expect(getTestResults(tmp)).toMatchObject({ parsed: { numPassed: 1, numTotal: 1 }, message: expect.stringContaining(`unittest found no tests in the folder "${dirname(one)}". `) });
    project({ [two]: 'import os\nos._exit(0)\n' }); // no number of the first folder stands for the second
    expect(getTestResults(tmp)).toMatchObject({ parsed: null, notMeasured: 'unittest wrote no result (exit 0)' });
  });
  it('a test that prints a result line does not change the numbers of go', () => {
    expect(goResults('{"Action":"output","Package":"a","Test":"T","Output":"{\\"Action\\":\\"pass\\",\\"Test\\":\\"X\\"}\\n"}\n{"Action":"pass","Package":"a","Test":"T"}\n{"Action":"pass","Package":"a","Test":"T/part"}\n')).toMatchObject({ numPassed: 1, numTotal: 1 });
    expect(cargoResults(recorded('cargo-crash.txt'), recorded('cargo-crash-stderr.txt')).unknown).toBe(true);
  });
});

it('Claude Code waits longer for a tool call than the longest test run may take', () => {
  const { timeout } = JSON.parse(readFileSync(join(PLUGIN, '.mcp.json'), 'utf8')).mcpServers['governance-mcp'];
  expect(timeout).toBeGreaterThanOrEqual((Math.max(...Object.values(RUN_SECONDS)) + 15) * 1000);
});

it('Claude Code waits longer for the orchestrator than its one request to OpenAI may take', () => {
  // forge_check_drift and forge_get_health ask OpenAI once when the project uses that brain; forge gives the request 120 s.
  const { timeout } = JSON.parse(readFileSync(join(PLUGIN, '..', 'nxtg-forge-orchestrator', '.mcp.json'), 'utf8')).mcpServers['orchestrator-mcp'];
  expect(timeout).toBeGreaterThan(120 * 1000);
});

it('one Maven test by name works in a project with modules', () => {
  project({ 'pom.xml': '<project><modules><module>a</module></modules></project>' });
  expect(projectTests(tmp)[0].one).toMatch(/^mvn test -Dtest="<pattern>" -Dsurefire\.failIfNoSpecifiedTests=false {3}\(/);
  project({ 'pom.xml': '<project/>' });
  expect(projectTests(tmp)[0].one).toBe('mvn test -Dtest="<pattern>"');
});

it('no command searches only TypeScript files or only src/', () => {
  const bad = readdirSync(join(PLUGIN, 'commands')).flatMap((f) => readFileSync(join(PLUGIN, 'commands', f), 'utf8').split('\n')
    .filter((l) => /--include="\*\.tsx?"|find src\b|\bsrc\/\*\*|grep .* src\//.test(l)).map((l) => `${f}: ${l}`));
  expect(bad).toEqual([]);
});
