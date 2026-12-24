// Every tool says the same about the tests of a project. Rust and Python keep tests in files whose name does not say
// so, most often beside the code: getCodeMetrics gave "0 test files" next to its own count of test cases, and
// getGovernanceScore said there were no tests.
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getCodeMetrics, getGovernanceScore, getHealthScore } from '../tools.mjs';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'agree-'));
  dirs.push(root);
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), body); }
  for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x']]) expect(spawnSync('git', a, { cwd: root }).status).toBe(0);
  return root;
}
const coverage = (r) => r.checks.find((c) => c.name === 'Test Coverage');

const CARGO = '[package]\nname = "d"\nversion = "0.1.0"\n';
const INLINE = 'pub fn a() {}\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn x() {}\n    #[tokio::test(flavor = "multi_thread")]\n    async fn y() {}\n}\n';
const PY = '[project]\nname = "d"\n';
const CASES = 'class T:\n    def test_a(self): pass\n    async def test_b(self): pass\n';
const JS = "it('a', () => {});\n";

// [project, files, test files, test cases, source files]
const KINDS = [
  ['Rust, tests beside the code', { 'Cargo.toml': CARGO, 'src/lib.rs': INLINE, 'src/b.rs': 'pub fn b() {}\n' }, 1, 2, 2],
  ['Rust, beside the code and in tests/', { 'Cargo.toml': CARGO, 'src/lib.rs': INLINE, 'tests/it.rs': '#[test]\nfn z() {}\n' }, 2, 3, 1],
  ['Python, tests.py', { 'pyproject.toml': PY, 'shop/models.py': 'def a(): pass\n', 'shop/tests.py': CASES }, 1, 2, 1],
  ['Python, cases in a file with any name', { 'pyproject.toml': PY, 'a.py': 'def a(): pass\n', 'tests/checks.py': CASES }, 1, 2, 2],
  ['Python, test_*.py', { 'pyproject.toml': PY, 'a.py': 'def a(): pass\n', 'tests/test_a.py': CASES }, 1, 2, 1],
  ['Go', { 'go.mod': 'module d\n', 'a.go': 'package d\n', 'a_test.go': 'package d\nfunc TestA(t *testing.T) {}\n' }, 1, 1, 1],
  ['JavaScript', { 'package.json': '{}', 'src/a.js': '1;\n', 'src/a.test.js': JS }, 1, 1, 1],
  ['React', { 'package.json': '{}', 'src/a.tsx': '1;\n', 'src/a.test.tsx': JS, 'vite.config.ts': '1;\n' }, 1, 1, 1],
  ['Cypress', { 'package.json': '{}', 'src/a.js': '1;\n', 'cypress/a.cy.js': JS }, 1, 1, 1],
];

describe('one answer about the tests of a project', () => {
  it.each(KINDS)('%s', (_, files, testFiles, testCaseCount, sourceFiles) => {
    const root = project(files);
    expect(getCodeMetrics(root)).toMatchObject({ testFiles, testCaseCount, sourceFiles, notMeasured: {} });
    expect(coverage(getHealthScore(root)).note).toContain(`${testCaseCount} tests across ${sourceFiles} files`);
    expect(coverage(getGovernanceScore(root)).note).toContain(`${testFiles} test files / ${sourceFiles} source files`);
  });

  it.each([
    ['Rust', { 'Cargo.toml': CARGO, 'src/lib.rs': 'pub fn a() {}\n#[cfg(test)]\nmod helpers {}\n' }],
    ['Python', { 'pyproject.toml': PY, 'a.py': 'x = "def test_"\ndef latest_test(): pass\n' }],
    ['JavaScript', { 'package.json': '{}', 'a.js': JS }],
  ])('%s without a test: none in every tool', (_, files) => {
    const root = project(files);
    expect(getCodeMetrics(root)).toMatchObject({ testFiles: 0, testCaseCount: 0 });
    expect(coverage(getHealthScore(root))).toMatchObject({ points: 0, note: 'No tests found' });
    expect(coverage(getGovernanceScore(root))).toMatchObject({ points: 0, note: 'No tests in committed tree' });
  });

  it('test files in a build or dependency folder count nowhere', () => {
    const root = project({ 'Cargo.toml': CARGO, 'src/lib.rs': 'pub fn a() {}\n', 'vendor/x/src/lib.rs': INLINE, 'target/y.rs': INLINE });
    expect(getCodeMetrics(root)).toMatchObject({ testFiles: 0, sourceFiles: 1 });
    expect(coverage(getGovernanceScore(root)).note).toBe('No tests in committed tree');
  });
});
