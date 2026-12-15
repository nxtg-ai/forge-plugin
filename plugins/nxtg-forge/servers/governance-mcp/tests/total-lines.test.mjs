// getCodeMetrics().totalLines is the number of source lines, or null when it was not measured.
// It is never wc's raw text ("1801 total", "5 ./a.js") and never the string "unknown".
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, realpathSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getCodeMetrics } from '../tools.mjs';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools.mjs');
const which = (cmd) => spawnSync('bash', ['-c', `command -v ${cmd}`], { encoding: 'utf8' }).stdout.trim();

let tmp;
beforeAll(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'forge-total-lines-'))); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function project(name, files) {
  const root = join(tmp, name);
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"p","version":"1.0.0"}');
  for (const [file, lines] of Object.entries(files)) {
    writeFileSync(join(root, 'src', file), Array.from({ length: lines }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n');
  }
  return root;
}

describe('getCodeMetrics totalLines', () => {
  it('is the number of lines across two source files', () => {
    const m = getCodeMetrics(project('two', { 'a.js': 3, 'b.js': 4 }));
    expect(typeof m.totalLines).toBe('number');
    expect(m.totalLines).toBe(7);
    expect(m.notMeasured.totalLines).toBeUndefined();
  });

  it('is a number for a single source file, where wc prints the file name instead of "total"', () => {
    const m = getCodeMetrics(project('one', { 'a.js': 5 }));
    expect(typeof m.totalLines).toBe('number');
    expect(m.totalLines).toBe(5);
  });

  it('is 0, a number, for a project with no source files', () => {
    const m = getCodeMetrics(project('none', {}));
    expect(m.totalLines).toBe(0);
    expect(typeof m.totalLines).toBe('number');
    expect(m.notMeasured.totalLines).toBeUndefined();
  });

  it('is a number for more than 500 source files, where head closes the pipe early', () => {
    const files = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`f${i}.js`, 1]));
    const m = getCodeMetrics(project('many', files));
    expect(typeof m.totalLines).toBe('number');
    expect(m.notMeasured.totalLines).toBeUndefined();
  });

  it('counts a source file with a space in its name', () => {
    const m = getCodeMetrics(project('space', { 'a.js': 2, 'my source.js': 3 }));
    expect(m.totalLines).toBe(5);
    expect(m.notMeasured.totalLines).toBeUndefined();
  });

  it('counts a source file with an apostrophe in its name', () => {
    const m = getCodeMetrics(project('apostrophe', { "it's.mjs": 3, 'b.js': 4 }));
    expect(m.totalLines).toBe(7);
    expect(m.notMeasured.totalLines).toBeUndefined();
  });

  it('is null, not 0, with the reason in notMeasured, when find fails and prints nothing', () => {
    const root = project('find-fails', { 'a.js': 3 });
    const bin = mkdtempSync(join(tmp, 'bin-'));
    for (const t of ['head', 'sed', 'tr', 'xargs', 'wc', 'tail', 'grep', 'sort']) { const p = which(t); if (p) symlinkSync(p, join(bin, t)); }
    writeFileSync(join(bin, 'find'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(bin, 'find'), 0o755);
    const script = `const t = await import(${JSON.stringify(pathToFileURL(TOOLS).href)});
      console.log(JSON.stringify(t.getCodeMetrics(${JSON.stringify(root)})));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8', env: { PATH: bin, HOME: tmp, FORGE_TEST_MODE: '1' }, timeout: 60000,
    });
    expect(r.status, r.stderr).toBe(0);
    const m = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(m.totalLines).toBe(null);
    expect(m.notMeasured.totalLines).toMatch(/wc failed/);
  });

  it('is null, not a string, with the reason in notMeasured, for an empty project directory', () => {
    const empty = join(tmp, 'empty');
    mkdirSync(empty);
    const m = getCodeMetrics(empty);
    expect(m.totalLines).toBe(null);
    expect(m.notMeasured.totalLines).toBe('the project directory is empty');
  });

  it('is null, not "unknown", with the reason in notMeasured, when wc is missing', () => {
    const root = project('no-wc', { 'a.js': 3 });
    const bin = mkdtempSync(join(tmp, 'bin-'));
    for (const t of ['find', 'head', 'sed', 'tr', 'xargs', 'tail', 'grep', 'sort']) { const p = which(t); if (p) symlinkSync(p, join(bin, t)); }
    const script = `const t = await import(${JSON.stringify(pathToFileURL(TOOLS).href)});
      console.log(JSON.stringify(t.getCodeMetrics(${JSON.stringify(root)})));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8', env: { PATH: bin, HOME: tmp, FORGE_TEST_MODE: '1' }, timeout: 60000,
    });
    expect(r.status, r.stderr).toBe(0);
    const m = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(m.totalLines).toBe(null);
    expect(m.notMeasured.totalLines).toBe('wc not available');
  });
});
