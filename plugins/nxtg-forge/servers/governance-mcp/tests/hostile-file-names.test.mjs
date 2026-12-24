// File names are data, never shell text. getCodeMetrics runs find/grep/wc pipelines over a project's files, so a
// file name with a quote, `$(...)`, backticks, `;`, `|`, a leading dash or a newline must not run a command, must
// not be split into several arguments, and must not reach grep or wc as an option.
//
// The check is on what the tools receive, not only on the counts: grep and wc are wrapped by scripts that log
// every argument, and each file argument must be one intact project path that starts with "./".
// A path that contains a newline is skipped by every find (it cannot travel through a line-based pipeline intact).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, chmodSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools.mjs');
const which = (cmd) => spawnSync('bash', ['-c', `command -v ${cmd}`], { encoding: 'utf8' }).stdout.trim();

// Each canary name would create a file called CANARY_* if any part of the name were run as a command.
const HOSTILE = [
  'my file',
  "it's",
  'say "hi"',
  '$(touch CANARY_DOLLAR)',
  '`touch CANARY_BACKTICK`',
  'a; touch CANARY_SEMI; ',
  'a | touch CANARY_PIPE ',
  'a && touch CANARY_AMP && ',
  '-rf',
  '*',
  'back\\slash',
];
const NEWLINE = ['new\nline', 'opt\n--lines', 'cmd\ntouch CANARY_NEWLINE\n'];

let tmp;
beforeAll(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'forge-hostile-names-'))); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// Builds a project from { fileName: content }, runs getCodeMetrics in a child whose PATH has logging wrappers
// for grep and wc in front, and returns the metrics, every wrapped call's arguments, and any canary files.
function measure(name, files) {
  const base = join(tmp, name);
  const root = join(base, 'proj');
  const bin = join(base, 'bin');
  const log = join(base, 'args.log');
  mkdirSync(root, { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(root, 'package.json'), '{"name":"hostile","version":"1.0.0"}');
  for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content);
  for (const tool of ['grep', 'wc']) {
    const real = which(tool);
    expect(real, `${tool} on PATH`).toMatch(/^\//);
    writeFileSync(join(bin, tool), `#!/bin/bash\n{ printf 'CALL ${tool}\\0'; printf '%s\\0' "$@"; } >> "$FORGE_ARGLOG"\nexec ${real} "$@"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const script = `const t = await import(${JSON.stringify(pathToFileURL(TOOLS).href)});
    console.log(JSON.stringify(t.getCodeMetrics(${JSON.stringify(root)})));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8', cwd: base, timeout: 60000,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FORGE_ARGLOG: log, FORGE_TEST_MODE: '1' },
  });
  expect(r.status, r.stderr).toBe(0);
  const metrics = JSON.parse(r.stdout.trim().split('\n').pop());
  const calls = [];
  if (existsSync(log)) {
    for (const token of readFileSync(log, 'utf8').split('\0')) {
      if (token === 'CALL grep' || token === 'CALL wc') calls.push({ tool: token.slice(5), args: [] });
      else if (token !== '' && calls.length) calls[calls.length - 1].args.push(token);
    }
  }
  // grep is called as `grep -E <pattern> <files...>`; wc as `wc -l [--] <files...>`.
  const fileArgs = (tool) => calls.filter((c) => c.tool === tool).flatMap((c) => {
    const rest = tool === 'grep' ? c.args.slice(2) : c.args.slice(1);
    return rest[0] === '--' ? rest.slice(1) : rest;
  });
  const canaries = [base, root].flatMap((d) => readdirSync(d).filter((f) => f.startsWith('CANARY')));
  return { metrics, calls, grepFiles: fileArgs('grep'), wcFiles: fileArgs('wc'), canaries };
}

const TEST_BODY = "test('a', () => {});\ntest('b', () => {});\n"; // 2 test cases, 2 lines

describe('hostile file names in getCodeMetrics', () => {
  it('test files: nothing runs, every name reaches grep as one intact argument, and the count is exact', () => {
    const files = Object.fromEntries([...HOSTILE, ...NEWLINE].map((n) => [`${n}.test.js`, TEST_BODY]));
    const { metrics, grepFiles, canaries } = measure('tests', files);
    const intact = new Set(HOSTILE.map((n) => `./${n}.test.js`));

    expect(canaries).toEqual([]);
    expect(grepFiles.length).toBeGreaterThan(0);
    expect(grepFiles.filter((a) => !intact.has(a))).toEqual([]);
    expect(new Set(grepFiles)).toEqual(intact);
    // Two test cases in each file whose name has no newline; a name with a newline is skipped, not double-counted.
    expect(metrics.testCaseCount).toBe(HOSTILE.length * 2);
    expect(metrics.testFiles).toBe(HOSTILE.length);
    expect(metrics.notMeasured.testCaseCount).toBeUndefined();
  });

  it('large files: every entry is "<lines> ./<intact name>", with no entry for a name that has a newline', () => {
    // The names with a newline are the longest files, so they would head the list if find reported them.
    const files = Object.fromEntries([
      ...HOSTILE.map((n) => [`${n}.js`, 'export const a = 1;\n'.repeat(3)]),
      ...NEWLINE.map((n) => [`${n}.js`, 'export const a = 1;\n'.repeat(9)]),
    ]);
    const { metrics, canaries } = measure('large', files);
    const intact = new Set(HOSTILE.map((n) => `./${n}.js`));

    expect(canaries).toEqual([]);
    expect(metrics.largeFiles.length).toBeGreaterThan(0);
    for (const line of metrics.largeFiles) {
      const m = /^(\d+) (\.\/.*)$/.exec(line);
      expect(m, line).not.toBe(null);
      expect(m[1], line).toBe('3');
      expect(intact.has(m[2]), line).toBe(true);
    }
  });

  it('total lines: a name with a newline is skipped, never split into an option or another path', () => {
    const { metrics, wcFiles, canaries } = measure('lines', {
      'plain.js': 'export const a = 1;\nexport const b = 2;\n',
      'new\nline.js': 'export const c = 3;\n'.repeat(3),
      'opt\n--lines.js': 'export const d = 4;\n'.repeat(5),
    });

    expect(canaries).toEqual([]);
    expect(wcFiles.length).toBeGreaterThan(0);
    expect(wcFiles.filter((a) => a !== './plain.js')).toEqual([]);
    expect(metrics.totalLines).toBe(2);
    expect(metrics.notMeasured.totalLines).toBeUndefined();
    expect(metrics.sourceFiles).toBe(1);
  });
});

describe('hostile file names in getGovernanceScore', () => {
  it('no tracked file or folder name runs a command', () => {
    const base = join(tmp, 'score');
    const root = join(base, 'proj');
    const app = join(root, '$(touch CANARY_FOLDER)');
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, 'package.json'), '{"name":"hostile","version":"1.0.0"}');
    writeFileSync(join(app, 'README.md'), '# hostile\n');
    for (const n of HOSTILE) writeFileSync(join(root, `${n}.js`), 'export const a = 1;\n'.repeat(600));
    const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    git('init', '-q');
    git('add', '.');
    expect(git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture').status).toBe(0);
    const script = `const t = await import(${JSON.stringify(pathToFileURL(TOOLS).href)});
      console.log(JSON.stringify(t.getGovernanceScore(${JSON.stringify(root)})));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8', cwd: base, timeout: 60000, env: { ...process.env, FORGE_TEST_MODE: '1' },
    });
    expect(r.status, r.stderr).toBe(0);
    expect([base, root].flatMap((d) => readdirSync(d).filter((f) => f.startsWith('CANARY')))).toEqual([]);
    const { checks } = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(checks.find((c) => c.name === 'README').points).toBe(10);
    // git quotes the names that hold a quote or a backslash, and the score skips those two; every other name is read.
    expect(checks.find((c) => c.name === 'File Size').note).toBe(`${HOSTILE.length - 2} committed files over 500 lines`);
  });
});
