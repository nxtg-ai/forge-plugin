// A command that the server starts has ended, with everything it started, when its time is up and when the server is
// gone. And the secret scan stays out of the folders whose lines it drops.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getHealthScore, getSecurityScan, run } from '../tools.mjs';

const TOOLS = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'tools.mjs')).href;
let tmp, path;
beforeEach(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'tied-'))); path = process.env.PATH; });
afterEach(() => { process.env.PATH = path; for (const p of pids()) try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } rmSync(tmp, { recursive: true, force: true }); });

const put = (rel, body) => { mkdirSync(dirname(join(tmp, rel)), { recursive: true }); writeFileSync(join(tmp, rel), body); };
const pids = () => (existsSync(join(tmp, 'pids')) ? readFileSync(join(tmp, 'pids'), 'utf8').split('\n').filter(Boolean).map(Number) : []);
const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
async function until(ok, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end;) { if (ok()) return true; await new Promise((r) => setTimeout(r, 50)); } return ok(); }
// A grep that does not come to an end, and notes itself.
function slowGrep() {
  put('bin/grep', `#!/bin/sh\necho $$ >> "${tmp}/pids"\nexec sleep 60\n`);
  chmodSync(join(tmp, 'bin/grep'), 0o755);
  return `${join(tmp, 'bin')}:${path}`;
}

describe('a command and everything it started', () => {
  it('ends when its time is up', async () => {
    process.env.PATH = slowGrep();
    expect(run('grep x . | cat', { cwd: tmp, timeout: 1000 })).toBe(null);
    expect(pids()).toHaveLength(1);
    expect(await until(() => !pids().some(alive))).toBe(true);
  });

  it.each(['SIGTERM', 'SIGKILL'])('ends when the server is stopped with %s in the middle of a scan', async (signal) => {
    put('p/package.json', '{}'); put('p/a.js', '1;\n');
    const server = spawn(process.execPath, ['--input-type=module', '-e', `(await import(${JSON.stringify(TOOLS)})).getSecurityScan(${JSON.stringify(join(tmp, 'p'))})`], { env: { ...process.env, PATH: slowGrep(), FORGE_TEST_MODE: '1' }, stdio: 'ignore' });
    const gone = new Promise((r) => server.on('exit', r));
    expect(await until(() => pids().some(alive))).toBe(true);
    server.kill(signal); await gone;
    expect(await until(() => !pids().some(alive))).toBe(true);
  }, 20000);

  it('gives the output, or null when it fails, as before', () => {
    expect(run('printf "a\\nb\\n"')).toBe('a\nb');
    expect(run('echo a; exit 3')).toBe(null);
    expect(run('no-such-program-here')).toBe(null);
    expect(run('echo $0', { shell: '/bin/bash' })).toBe('/bin/bash');
    expect(run('pwd', { cwd: tmp })).toBe(tmp);
    expect(run('cat')).toBe(''); // no input, and no wait for one
  });

  it('works on a machine without sleep', () => {
    put('bin/x', ''); process.env.PATH = join(tmp, 'bin');
    expect(run('i=0; while [ $i -lt 20000 ]; do i=$((i + 1)); done; echo $i')).toBe('20000');
  });

  it('a quick command does not wait for its watcher', () => {
    const t = Date.now();
    for (let i = 0; i < 5; i++) run('true');
    expect(Date.now() - t).toBeLessThan(4000);
  });
});

describe('the secret scan', () => {
  const EVAL = 'eval("1");\n';
  it('gives no file in a dependency or build folder to grep', () => {
    put('p/package.json', '{}'); put('p/src/a.js', EVAL); put('p/.claude/hooks/h.js', EVAL);
    for (const d of ['node_modules/x', 'dist', 'packages/a/node_modules/y', 'packages/a/dist', 'build', 'target', '.venv/lib']) put(`p/${d}/z.js`, EVAL);
    put('bin/grep', `#!/bin/sh\nfor a in "$@"; do echo "$a" >> "${tmp}/seen"; done\nPATH="${path}"\nexec grep "$@"\n`);
    chmodSync(join(tmp, 'bin/grep'), 0o755);
    process.env.PATH = `${join(tmp, 'bin')}:${path}`;
    const { findings } = getSecurityScan(join(tmp, 'p'));
    const seen = new Set(readFileSync(join(tmp, 'seen'), 'utf8').split('\n').filter((l) => l.startsWith('.')));
    expect([...seen].sort()).toEqual(['./.claude/hooks/h.js', './src/a.js']);
    expect(findings).toEqual([{ severity: 'high', category: 'injection', label: 'eval() usage', count: 2 }]);
  });

  it('a scan that does not come to its end is not measured, never clean', () => {
    put('p/package.json', '{}'); put('p/a.js', EVAL);
    // the first try of the pattern works, then grep is killed
    put('bin/grep', `#!/bin/sh\ncase "$1" in -q*) PATH="${path}" exec grep "$@" ;; esac\nkill -9 $$\n`);
    chmodSync(join(tmp, 'bin/grep'), 0o755);
    process.env.PATH = `${join(tmp, 'bin')}:${path}`;
    const s = getSecurityScan(join(tmp, 'p'));
    expect(s.findings).toEqual([]);
    expect(s.notMeasured).toEqual(expect.arrayContaining([expect.stringMatching(/^eval\(\) scan: .+/), expect.stringMatching(/^hardcoded password scan: .+/)]));
    const security = getHealthScore(join(tmp, 'p')).checks.find((c) => c.name === 'Security');
    expect(security).toMatchObject({ status: 'not measured', points: null });
  });

  it('a project with one file is scanned as well', () => {
    put('p/package.json', '{}'); put('p/a.js', `${EVAL}${EVAL}`);
    expect(getSecurityScan(join(tmp, 'p')).findings).toMatchObject([{ label: 'eval() usage', count: 2 }]);
  });
});
