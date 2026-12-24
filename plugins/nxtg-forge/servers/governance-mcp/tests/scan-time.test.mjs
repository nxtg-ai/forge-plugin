// The time of a scan grows with the size of a file, not with its square: the open project may come from someone else,
// and one file must not keep the server busy. What takes too long is "not measured", never clean.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getSecurityScan, pythonTypeSafety } from '../tools.mjs';
import { npmOnCopy } from '../project-npm.mjs';
import * as gap from '../../../scripts/gap-report.mjs';

let root;
const put = (file, body) => writeFileSync(join(root, file), body);
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'time-')); put('package.json', '{}'); });
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
const within5s = (fn) => {
  const t = performance.now();
  const result = fn();
  expect(performance.now() - t).toBeLessThan(5000);
  return result;
};
const LINE = 'let password = "abc12345";\n';
const passwords = () => getSecurityScan(root).findings.filter((f) => f.label === 'Hardcoded password');

describe('the secret scan', () => {
  it('one long line with a carriage return in the value: found, in time', () => {
    put('a.js', `const password = "${"='".repeat(60000)}\r";\n`);
    expect(within5s(passwords)).toMatchObject([{ count: 1, sample: './a.js:1: password = "***"' }]);
  });

  it('a carriage return in the file name does not hide what is in the file', () => {
    put('a\rb.js', LINE);
    expect(passwords()).toMatchObject([{ count: 1 }]);
  });

  it('many findings in one Rust file: the file is read once', () => {
    put('a.rs', LINE.repeat(16000));
    expect(within5s(passwords)).toMatchObject([{ count: 16000 }]);
  });

  it('many test modules in one Rust file: only the code outside them counts', () => {
    put('a.rs', `#[cfg(test)]\nmod a {\n  ${LINE}}\n`.repeat(5000) + LINE);
    expect(within5s(passwords)).toMatchObject([{ count: 1, sample: './a.rs:20001: password = "***"' }]);
  });

  it('time is up: what is found so far is reported, and the scan is not measured', () => {
    put('a.js', LINE.repeat(100));
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    const s = getSecurityScan(root);
    const [found] = s.findings.filter((f) => f.label === 'Hardcoded password');
    expect(found.count).toBeGreaterThan(0);
    expect(found.count).toBeLessThan(100);
    expect(s.notMeasured.join('\n')).toContain('hardcoded password scan: it failed or took over 15 s');
  });
});

it('a pyproject.toml line with a bracket and 100,000 spaces: read in time, the strict section still counts', () => {
  const text = `[${' '.repeat(100000)}\n[tool.mypy]\nstrict = true\n`;
  const t = performance.now();
  expect(pythonTypeSafety(text)).toEqual({ points: 10, status: 'pass', note: 'mypy (strict)' });
  expect(performance.now() - t).toBeLessThan(1000);
});

it('an .npmrc with many empty lines: the registry in it is still seen, in time', () => {
  put('.npmrc', `${'\n'.repeat(200000)}a=b\n  registry=https://example.com/\n`);
  expect(within5s(() => npmOnCopy(root, ['audit'])).reason).toContain('names its own registry');
});

describe('the gap report', () => {
  const report = () => within5s(() => { const s = gap.scan(root); return { deps: s.deps, text: gap.render(gap.analyze(s)) }; });

  it.each([
    ['a Python definition', 'a.py', `def f():${':#'.repeat(100000)}\rx\n  """doc"""\n`],
    ['child_process', 'a.js', `${'child_process '.repeat(70000)}\n`],
  ])('%s on one long line, in time', (_, file, body) => { put(file, body); expect(report().text).toContain('Security'); });

  it('a list of dependencies that never ends, in time', () => {
    rmSync(join(root, 'package.json')); put('pyproject.toml', 'dependencies = [\n'.repeat(61000));
    expect(report().deps).toBe(0);
    put('pyproject.toml', '[project]\ndependencies = [\n  "a>=1",\n  "b",\n]\n');
    expect(report().deps).toBe(2);
  });

  it('exec() counts after child_process on the same line, not before it', () => {
    put('a.js', 'exec(1); require("child_process");\n');
    expect(report().text).not.toContain('eval/exec/shell call(s)');
    put('a.js', 'require("child_process").exec(1);\n');
    expect(report().text).toContain('1 eval/exec/shell call(s), first `a.js:1`');
  });
});
