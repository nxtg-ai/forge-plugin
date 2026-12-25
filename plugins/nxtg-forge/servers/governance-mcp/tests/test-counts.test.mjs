// forge_run_tests gives the counts of the runner itself. vitest and jest write them to a file, because what they print
// differs: vitest 5 prints only a path and leaves the result in the project, and a test can print a line of its own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTestResults } from '../tools.mjs';

const MODULES = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules');
let tmp;
beforeEach(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'counts-'))); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });
const put = (rel, body) => { const f = join(tmp, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); chmodSync(f, 0o755); return f; };
const stub = (runner, body) => { put('package.json', '{}'); return put(`node_modules/.bin/${runner}`, `#!/bin/sh\nfor a; do case "$a" in --outputFile=*) out="\${a#*=}" ;; esac; done\n${body}\n`); };

it('the real vitest: its counts, also when a test fails and prints JSON of its own', () => {
  symlinkSync(MODULES, join(tmp, 'node_modules'));
  put('package.json', '{"type":"module"}');
  put('a.test.js', `import { expect, it } from 'vitest';
it('one', () => {}); it('two', () => {}); it.skip('later', () => {});
it('bad', () => { console.log('{"numPassedTests":99}'); expect(1).toBe(2); });\n`);
  vi.stubEnv('FORGE_TEST_MODE', undefined);
  expect(getTestResults(tmp)).toMatchObject({ runner: 'vitest', parsed: { numPassed: 2, numFailed: 1, numTotal: 4, success: false } });
  expect(readdirSync(tmp).sort()).toEqual(['a.test.js', 'node_modules', 'package.json']);
});

describe.each(['vitest', 'jest'])('%s', (runner) => {
  it('a runner that prints only a path, as vitest 5 does', () => {
    stub(runner, `echo '{"numPassedTests":3,"numFailedTests":0,"numTotalTests":3,"success":true}' > "$out"; echo "JSON report written to $out"`);
    expect(getTestResults(tmp)).toMatchObject({ runner, parsed: { numPassed: 3, numFailed: 0, numTotal: 3, success: true } });
  });

  it('a skipped test is not a passed one, whatever the sum says (vitest 0 and 1)', () => {
    stub(runner, `echo '{"numPassedTests":2,"numFailedTests":0,"numTotalTests":2,"success":true,"testResults":[{"assertionResults":[{"status":"passed"},{"status":"skipped"}]}]}' > "$out"`);
    expect(getTestResults(tmp).parsed).toEqual({ numPassed: 1, numFailed: 0, numTotal: 2, success: true });
  });

  it('no result: not measured, with the reason and what the runner said', () => {
    stub(runner, 'echo "config is broken" >&2; exit 3');
    expect(getTestResults(tmp)).toEqual({ runner, raw: 'config is broken', parsed: null, notMeasured: `${runner} wrote no result (exit 3)` });
  });

  it('leaves no file of ours behind', () => {
    const own = join(tmp, 'tmp'); mkdirSync(own); vi.stubEnv('TMPDIR', own);
    stub(runner, 'echo "{}" > "$out"');
    getTestResults(tmp);
    expect(readdirSync(own)).toEqual([]);
  });
});

it('pytest of the project is started from its own environment, not by name', () => {
  put('.venv/bin/pytest', '#!/bin/sh\necho "2 passed in 0.01s"\n');
  mkdirSync(join(tmp, 'empty')); vi.stubEnv('PATH', `${join(tmp, 'empty')}:/usr/bin:/bin`);
  // More than once: the shell of macOS put a line of its own behind the output now and then.
  for (let i = 0; i < 25; i++) expect(getTestResults(tmp)).toEqual({ runner: 'pytest', raw: '2 passed in 0.01s', parsed: null });
  expect(existsSync('/bin/sh')).toBe(true);
});
