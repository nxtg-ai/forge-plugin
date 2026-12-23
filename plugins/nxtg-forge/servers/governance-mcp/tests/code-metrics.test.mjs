import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCodeMetrics } from '../tools.mjs';
import { setupFixture, teardownFixture, getFixturePath } from './setup.mjs';

beforeAll(setupFixture);
afterAll(teardownFixture);

describe('getCodeMetrics', () => {
  it('detects node project type and counts source files', () => {
    const root = getFixturePath();
    const result = getCodeMetrics(root);

    // Fixture has package.json so should be "node"
    expect(result.projectType).toBe('node');

    // Fixture has src/app.ts and src/utils.ts (2 source files)
    // tests/app.test.ts is a test file and should not count as source
    expect(result.sourceFiles).toBeGreaterThanOrEqual(2);

    // Should find at least the one test file
    expect(result.testFiles).toBeGreaterThanOrEqual(1);
  });

  it('dependency counts match what is declared in package.json', () => {
    const root = getFixturePath();
    const result = getCodeMetrics(root);

    // Fixture package.json: dependencies = { express, zod } → 2
    expect(result.dependencies).toBe(2);

    // devDependencies = { vitest, typescript } → 2
    expect(result.devDependencies).toBe(2);
  });
});

describe('getCodeMetrics largeFiles', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-large-files-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is empty when the project has no source files', () => {
    writeFileSync(join(dir, 'README.md'), '# readme\n');
    expect(getCodeMetrics(dir).largeFiles).toEqual([]);
  });

  it('logs no run() failure when the project has no source files', () => {
    writeFileSync(join(dir, 'README.md'), '# readme\n');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      getCodeMetrics(dir);
      const largeFilesFailures = errors.mock.calls.filter((c) => String(c[1] ?? '').includes('-exec wc -l'));
      expect(largeFilesFailures).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it('lists a source file when one exists', () => {
    writeFileSync(join(dir, 'main.js'), 'const a = 1;\n'.repeat(5));
    const result = getCodeMetrics(dir).largeFiles;
    expect(result).toHaveLength(1);
    expect(result[0]).toMatch(/^5 \.\/main\.js$/);
  });

  it('includes .mjs, .cjs, .mts, and .cts files in largeFiles', () => {
    writeFileSync(join(dir, 'big.mjs'), 'const a = 1;\n'.repeat(600));
    writeFileSync(join(dir, 'mod.cjs'), 'const b = 1;\n'.repeat(550));
    writeFileSync(join(dir, 'mod.mts'), 'const c = 1;\n'.repeat(520));
    writeFileSync(join(dir, 'mod.cts'), 'const d = 1;\n'.repeat(510));
    const result = getCodeMetrics(dir).largeFiles;
    expect(result.some((line) => line.endsWith('./big.mjs'))).toBe(true);
    expect(result.some((line) => line.endsWith('./mod.cjs'))).toBe(true);
    expect(result.some((line) => line.endsWith('./mod.mts'))).toBe(true);
    expect(result.some((line) => line.endsWith('./mod.cts'))).toBe(true);
  });
});

describe('getCodeMetrics testCaseCount', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-test-cases-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('counts it.each and test.each tagged-template declarations', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'tagged-each', version: '1.0.0' }));
    writeFileSync(
      join(dir, 'a.test.js'),
      [
        'it.each`',
        '  a    | b',
        '  ${1} | ${2}',
        '`("adds $a", ({ a }) => {});',
        '',
        'test.each`',
        '  a    | b',
        '  ${1} | ${2}',
        '`("adds $a", ({ a }) => {});',
        '',
      ].join('\n'),
    );
    expect(getCodeMetrics(dir).testCaseCount).toBe(2);
  });

  it('counts declarations with chained modifiers such as it.skip.each', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'chained', version: '1.0.0' }));
    writeFileSync(
      join(dir, 'a.test.js'),
      [
        'it.skip.each([[1]])("a %i", () => {});',
        'test.only.each([[1]])("b %i", () => {});',
        'it.concurrent.each([[1]])("c %i", () => {});',
        'test("plain", () => {});',
        'test.skip.each`',
        '  a',
        '  ${1}',
        '`("d $a", () => {});',
        'item("not a test", () => {});',
        'testing("not a test either", () => {});',
        '',
      ].join('\n'),
    );
    expect(getCodeMetrics(dir).testCaseCount).toBe(5);
  });

  it('counts Vitest skipIf, runIf, fails and sequential declarations', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'vitest-modifiers', version: '1.0.0' }));
    writeFileSync(
      join(dir, 'a.test.js'),
      [
        'it("a", () => {});',
        'it.skipIf(true)("b", () => {});',
        'test.runIf(true)("c", () => {});',
        'test.fails("d", () => {});',
        'it.sequential("e", () => {});',
        '',
      ].join('\n'),
    );
    expect(getCodeMetrics(dir).testCaseCount).toBe(5);
  });

  it('counts test files whose names contain a space', () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'spaced-name', version: '1.0.0' }));
    writeFileSync(
      join(dir, 'my file.test.js'),
      ["test('first', () => {});", "test('second', () => {});", ''].join('\n'),
    );
    expect(getCodeMetrics(dir).testCaseCount).toBe(2);
  });
});
