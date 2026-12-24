// Every tool says the same about the tests of a project. Rust and Python keep tests in files whose name does not say
// so, most often beside the code: getCodeMetrics gave "0 test files" next to its own count of test cases, and
// getGovernanceScore said there were no tests.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as tools from '../tools.mjs';
import * as status from '../../../scripts/status-report.mjs';

const { getCodeMetrics, getGovernanceScore, getHealthScore, NOT_MEASURED } = tools;

const dirs = [];
afterEach(() => { vi.unstubAllEnvs(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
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

// No package.json, Cargo.toml, pyproject.toml or go.mod: Forge does not know the language, so it cannot say "0 tests".
describe('a project whose language Forge does not know', () => {
  const NAMES_THE_WAY_OUT = /package\.json, Cargo\.toml, pyproject\.toml or go\.mod.*add the one your project uses/;
  const UNKNOWN = [
    ['Java with tests', { 'pom.xml': '<project/>', 'src/main/java/A.java': 'class A {}\n', 'src/test/java/ATest.java': 'class ATest { @Test void a() {} }\n' }],
    ['Python with only a requirements.txt', { 'requirements.txt': 'x\n', 'a.py': 'def a(): pass\n', 'test_a.py': CASES }],
    ['TypeScript without a package.json', { 'a.ts': '1;\n', 'a.test.ts': JS }],
    ['only text', { 'README.md': '# d\n' }],
    ['a manifest two folders down', { 'README.md': '# d\n', 'packages/a/package.json': '{}', 'packages/a/a.test.js': JS }],
    ['a manifest in a dependency folder', { 'README.md': '# d\n', 'node_modules/package.json': '{}' }],
  ];

  it.each(UNKNOWN)('%s: tests are not measured in every tool, and it says what to do', (_, files) => {
    const root = project(files);
    const m = getCodeMetrics(root);
    for (const f of ['sourceFiles', 'testFiles', 'testCaseCount', 'testFileRatio', 'totalLines']) {
      expect(m[f], f).toBe(null);
      expect(m.notMeasured[f], f).toMatch(NAMES_THE_WAY_OUT);
    }
    for (const r of [getHealthScore(root), getGovernanceScore(root)]) {
      expect(coverage(r)).toMatchObject({ status: NOT_MEASURED, points: null });
      expect(coverage(r).note).toMatch(NAMES_THE_WAY_OUT);
    }
  });

  it('does not count against either score', () => {
    const files = { 'README.md': '# d\n', 'CLAUDE.md': '# d\n', '.claude/governance.json': '{}', 'A.java': 'class A {}\n' };
    const root = project(files);
    const h = getHealthScore(root);
    expect(h.pointsPossible).toBe(80);
    expect(h.score).toBe(Math.round((h.pointsEarned / 80) * 100));
    // all but Type Safety (10): 60 of the 70 points that could be earned without the test check, as a share of 90
    expect(getGovernanceScore(root)).toMatchObject({ score: 77, grade: 'C', maxScore: 90 });
  });

  it('one manifest, here or one folder down, and the tests are counted', () => {
    for (const files of [{ 'pyproject.toml': PY, 'test_a.py': CASES }, { 'app/pyproject.toml': PY, 'app/test_a.py': CASES }]) {
      const root = project(files);
      expect(getCodeMetrics(root)).toMatchObject({ testFiles: 1, testCaseCount: 2 });
      expect(coverage(getHealthScore(root)).status).not.toBe(NOT_MEASURED);
      expect(coverage(getGovernanceScore(root)).status).not.toBe(NOT_MEASURED);
    }
  });

  it('/nxtg-forge:status and the dashboard say it too, and it is no finding', async () => {
    const root = project({ 'pom.xml': '<project/>', 'A.java': 'class A {}\n' });
    const state = mkdtempSync(join(tmpdir(), 'agree-state-'));
    dirs.push(state);
    vi.stubEnv('FORGE_STATUS_STATE_DIR', state);
    const d = await status.gather(root, { tools, orchestrator: { state: 'connected', line: 'x' } });
    expect(status.findings(d).filter((f) => /test/i.test(JSON.stringify(f)))).toEqual([]);
    const out = status.render(d);
    expect(out).toContain('## Tests: files not measured, cases not measured');
    expect(out).toMatch(NAMES_THE_WAY_OUT);
    vi.stubEnv('TMPDIR', state);
    const html = readFileSync((await tools.generateDashboard(root)).path, 'utf8');
    expect(html).toContain(`mt-1">${NOT_MEASURED}</div>`);
    expect(html).not.toContain('null%');
  });
});
