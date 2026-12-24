// A Rust project has no tsconfig.json, and needs none: its compiler checks every type. The Type Safety
// check looked for a TypeScript config only, so every Cargo project scored 0 of 10 with "no type config".
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, renameSync, writeFileSync, rmSync, symlinkSync } from 'fs';
import { dirname, join } from 'path';
import { tmpdir } from 'os';
import { execFileSync } from 'child_process';
import { getGovernanceScore, getHealthScore } from '../tools.mjs';

const CARGO = '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n';
const LIB = 'pub fn add(a: u32, b: u32) -> u32 { a + b }\n';
const PKG = '{"name":"demo","version":"0.1.0"}\n';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'rust-types-'));
  dirs.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  return root;
}

// Both scores: the live one behind forge_get_governance_health, and the committed-tree one.
const typeSafety = (root) => [getHealthScore(root), getGovernanceScore(root)].map((r) => {
  const { points, note } = r.checks.find((c) => c.name === 'Type Safety');
  return { points, note };
});
const both = (points, note) => [{ points, note }, { points, note }];
const RUST = both(10, 'Rust, checked by its compiler');

describe('the committed-tree score', () => {
  const points = (root, name) => getGovernanceScore(root).checks.find((c) => c.name === name).points;

  it('a project folder that is gone gets a score, not an exception', () => {
    expect(points(join(tmpdir(), 'rust-types-gone'), 'README')).toBe(0);
  });

  it('a repository folder whose name ends in a space keeps its points', () => {
    const root = `${project({ 'README.md': '# demo\n', 'Cargo.toml': CARGO })} `;
    renameSync(root.slice(0, -1), root);
    dirs.push(root);
    expect([points(root, 'README'), points(root, 'Type Safety')]).toEqual([10, 10]);
  });

  it('a folder that is a repository of its own is not part of the commit', () => {
    const root = project({ 'notes.txt': 'n\n' });
    renameSync(project({ 'README.md': '# demo\n', 'Cargo.toml': CARGO }), join(root, 'app'));
    expect([points(root, 'README'), points(root, 'Type Safety')]).toEqual([0, 0]);
  });

  it('a secret and an eval() in the commit are found', () => {
    expect(points(project({ 'a.js': 'const k = "AKIA' + 'ABCDEFGHIJKLMNOP";\n', 'b.js': 'ev' + 'al("1");\n' }), 'Security')).toBe(5);
    expect(points(project({ 'a.js': '1;\n' }), 'Security')).toBe(15);
  });
});

describe('Type Safety on a Go project', () => {
  it('counts a Go module as typed, in both scores', () => {
    const GOMOD = 'module demo\n\ngo 1.22\n';
    const GO = 'package demo\n\nfunc Add(a, b int) int { return a + b }\n';
    expect(typeSafety(project({ 'go.mod': GOMOD, 'add.go': GO }))).toEqual(both(10, 'Go, checked by its compiler'));
  });

  it('keeps the score of a package.json, Cargo.toml or pyproject.toml beside its go.mod', () => {
    const GOMOD = 'module demo\n\ngo 1.22\n';
    const GO = 'package demo\n\nfunc Add(a, b int) int { return a + b }\n';
    expect(typeSafety(project({ 'package.json': PKG, 'go.mod': GOMOD, 'add.go': GO }))).toEqual(both(0, 'no type config'));
    expect(typeSafety(project({ 'pyproject.toml': '[project]\nname = "demo"\n', 'go.mod': GOMOD, 'add.go': GO }))).toEqual(both(0, 'no type config'));
    expect(typeSafety(project({ 'Cargo.toml': CARGO, 'go.mod': GOMOD, 'add.go': GO, 'src/lib.rs': LIB }))).toEqual(RUST);
  });
});

describe('Type Safety on a Python project', () => {
  const PY = (config) => `[project]\nname = "demo"\nversion = "0.1.0"\n\n${config}`;
  const ADD = 'def add(a: int, b: int) -> int:\n    return a + b\n';

  it('scores a strict mypy or pyright config, 7 without the strict setting, 0 with neither', () => {
    expect(typeSafety(project({ 'pyproject.toml': PY('[tool.mypy]\nstrict = true\n'), 'add.py': ADD }))).toEqual(both(10, 'mypy (strict)'));
    expect(typeSafety(project({ 'pyproject.toml': PY('[tool.pyright]\ntypeCheckingMode = "strict"\n'), 'add.py': ADD }))).toEqual(both(10, 'pyright (strict)'));
    expect(typeSafety(project({ 'pyproject.toml': PY('[tool.mypy]\nwarn_unused_ignores = true\n'), 'add.py': ADD }))).toEqual(both(7, 'mypy (not strict)'));
    expect(typeSafety(project({ 'pyproject.toml': PY('[tool.pyright]\ntypeCheckingMode = "basic"\n'), 'add.py': ADD }))).toEqual(both(7, 'pyright (not strict)'));
    expect(typeSafety(project({ 'pyproject.toml': PY('[tool.black]\nline-length = 100\n'), 'add.py': ADD }))).toEqual(both(0, 'no type config'));
  });
});

describe('Type Safety on a Rust project', () => {
  it('counts a Cargo project as typed', () => {
    expect(typeSafety(project({ 'Cargo.toml': CARGO, 'src/lib.rs': LIB }))).toEqual(RUST);
  });

  it('counts a Cargo project one folder down', () => {
    expect(typeSafety(project({ 'README.md': '# demo\n', 'app/Cargo.toml': CARGO, 'app/src/lib.rs': LIB }))).toEqual(RUST);
  });

  it('counts it when the folder name has a space', () => {
    expect(typeSafety(project({ 'my crate/Cargo.toml': CARGO, 'my crate/src/lib.rs': LIB }))).toEqual(RUST);
  });

  it.skipIf(process.platform === 'win32')('counts it when the project folder is reached through a symlink', () => {
    const link = `${project({ 'app/Cargo.toml': CARGO, 'app/src/lib.rs': LIB })}-link`;
    symlinkSync(link.replace(/-link$/, ''), link);
    dirs.push(link);
    expect(typeSafety(link)).toEqual(RUST);
  });

  it('does not count a JavaScript project that has a Cargo.toml beside its package.json', () => {
    expect(typeSafety(project({ 'package.json': PKG, 'Cargo.toml': CARGO, 'index.js': '1;\n' }))).toEqual(both(0, 'no type config'));
    expect(typeSafety(project({ 'package.json': '', 'Cargo.toml': CARGO, 'index.js': '1;\n' }))).toEqual(both(0, 'no type config'));
  });

  it('still scores a tsconfig.json first, and a project with no config 0', () => {
    expect(typeSafety(project({ 'Cargo.toml': CARGO, 'tsconfig.json': '{"compilerOptions":{}}' }))).toEqual(both(7, 'TypeScript (not strict)'));
    expect(typeSafety(project({ 'package.json': PKG, 'index.js': '1;\n' }))).toEqual(both(0, 'no type config'));
  });
});
