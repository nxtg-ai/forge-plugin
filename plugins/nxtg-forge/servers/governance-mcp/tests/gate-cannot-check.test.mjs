// The gate and the guard of an enforced task never allow because they could not check: a file they cannot read, a
// state that is damaged, a node that dies. And nobody is held for ever by that.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as engine from '../../../scripts/forge-task.mjs';

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const root0 = process.getuid?.() === 0; // root reads every file
const GB3 = 3 * 2 ** 30;
let tmp, state;
beforeEach(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'gate-check-'))); state = join(tmp, 'state'); });
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  spawnSync('chmod', ['-R', 'u+rwX', tmp]);
  rmSync(tmp, { recursive: true, force: true });
});

const write = (root, rel, body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
// Dated a little later than now: a file time can be some milliseconds behind the clock.
const report = (root, body) => { const f = join(root, '.claude/forge-conflict-report.json'); write(root, '.claude/forge-conflict-report.json', JSON.stringify(body)); utimesSync(f, new Date(Date.now() + 5000), new Date(Date.now() + 5000)); };
const huge = (root, rel) => { if (!existsSync(join(root, rel))) write(root, rel, ''); truncateSync(join(root, rel), GB3); };
function project(name = 'p') {
  const root = join(tmp, name);
  write(root, 'tests/a.test.js', 'x\n'); write(root, 'a.js', 'a\n');
  for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x']]) expect(spawnSync('git', a, { cwd: root }).status).toBe(0);
  return root;
}
// A program folder whose `node` does what `body` says; everything else is the machine's own.
function fakeNode(body) {
  const bin = join(tmp, 'bin'); mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'node'), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, 'node'), 0o755);
  return `${bin}:${process.env.PATH}`;
}
function hooks(root, { plugin = PLUGIN, PATH = process.env.PATH, ...more } = {}) {
  const env = { PATH, HOME: tmp, FORGE_TASK_STATE_DIR: state, ...more };
  const hook = (mode, input) => spawnSync('bash', [join(plugin, 'hooks', 'scripts', 'task-enforce.sh'), mode], { cwd: root, input: JSON.stringify({ cwd: root, ...input }), encoding: 'utf8', env, timeout: 60000 });
  const cli = (...a) => { const at = typeof a.at(-1) === 'object' ? a.pop().cwd : root; return spawnSync(process.execPath, [join(plugin, 'scripts', 'forge-task.mjs'), 'cli', ...a], { cwd: at, encoding: 'utf8', env }); };
  return {
    cli, auto: () => hook('auto', { prompt: 'go' }),
    begin: (...a) => expect(cli('begin', '--test-cmd', 'false', ...a)).toMatchObject({ status: 0 }),
    guard: (file, { cwd = root, root: base = root } = {}) => hook('guard', { cwd, tool_name: 'Edit', tool_input: { file_path: join(base, file) } }),
    gate: (extra = {}) => {
      const r = hook('gate', { hook_event_name: 'Stop', stop_hook_active: false, ...extra });
      expect(r.status, r.stderr).toBe(0); // any other exit but 2 lets Claude stop
      const j = r.stdout ? JSON.parse(r.stdout) : {};
      return { blocked: j.decision === 'block', text: j.reason ?? j.systemMessage ?? '' };
    },
  };
}
const stateFile = () => join(state, readdirSync(state).find((f) => f.endsWith('.json')));
const again = { stop_hook_active: true };

describe('the gate blocks when it cannot read a file of the project', () => {
  const CASES = [
    ['a test file of 3 GB', (r) => huge(r, 'tests/a.test.js'), /tests\/a\.test\.js: could not be read: larger than 2 GB/],
    ['a test file without read permission', (r) => chmodSync(join(r, 'tests/a.test.js'), 0), /tests\/a\.test\.js: could not be read: EACCES/, true],
    ['a new test file of 3 GB', (r) => huge(r, 'tests/b.test.js'), /tests\/b\.test\.js: new, and could not be read/],
    ['a new test file without read permission', (r) => { write(r, 'tests/b.test.js', 'z'); chmodSync(join(r, 'tests/b.test.js'), 0); }, /tests\/b\.test\.js: new, and could not be read/, true],
    ['new test-runner config of 3 GB', (r) => huge(r, 'vitest.config.js'), /new test-runner config/],
    ['a conflict report of 3 GB', (r) => huge(r, '.claude/forge-conflict-report.json'), /`false` failed/],
    ['a package.json of 3 GB', (r) => huge(r, 'package.json'), /package\.json scripts.*added/],
    ['a pyproject.toml of 3 GB', (r) => huge(r, 'pyproject.toml'), /could not be compared/],
  ];
  it.each(CASES)('%s', (_, change, text, needsUser) => {
    if (needsUser && root0) return;
    const root = project(), h = hooks(root);
    h.begin(); change(root);
    const g = h.gate();
    expect(g.blocked).toBe(true);
    expect(g.text).toMatch(text);
  });

  it('such a stop is counted, so the task ends after the usual number of blocks', () => {
    const root = project(), h = hooks(root);
    h.begin('--max-blocks', '1'); huge(root, 'tests/a.test.js');
    expect(h.gate().blocked).toBe(true);
    expect(h.gate()).toMatchObject({ blocked: false, text: expect.stringContaining('NOT DONE') });
    expect(h.cli('status').stdout).toContain('ended (unearned)');
  });

  it.skipIf(root0)('begin and auto: no task begins, and the text says so', () => {
    const root = project(), h = hooks(root);
    chmodSync(join(root, 'tests/a.test.js'), 0);
    const b = h.cli('begin', '--test-cmd', 'false');
    expect(b.status).not.toBe(0);
    expect(b.stderr).toContain('tests/a.test.js could not be read (EACCES)');
    expect(h.cli('status').stdout).toContain('No Forge task');
    const a = hooks(root, { FORGE_ENFORCE: 'implement' });
    write(root, 'Makefile', 'test:\n\tfalse\n');
    expect(a.auto().stdout).toMatch(/no task began: tests\/a\.test\.js could not be read \(EACCES\)/);
    expect(h.cli('status').stdout).toContain('No Forge task');
  });

  it('auto: a forge-enforce.json that cannot be read is named, and nothing in it counts', () => {
    const root = project(), h = hooks(root);
    huge(root, '.claude/forge-enforce.json');
    expect(JSON.parse(h.auto().stdout).systemMessage).toContain('.claude/forge-enforce.json that cannot be read (larger than');
    expect(h.cli('allow')).toMatchObject({ status: 15, stderr: expect.stringContaining('cannot be read') });
    expect(h.cli('status').stdout).toContain('No Forge task');
  });
});

it('auto with a node that does not start, and begin that fails: the text says that no task began', () => {
  const root = project();
  expect(hooks(root, { PATH: fakeNode('exit 9'), FORGE_ENFORCE: 'implement' }).auto()).toMatchObject({ status: 0, stdout: expect.stringContaining('no task began: the check stopped with exit 9') });
  huge(root, 'tests/a.test.js');
  expect(hooks(root).cli('begin', '--test-cmd', 'false').stderr).toContain('no task began: tests/a.test.js could not be read');
});

it('begin with a package.json that cannot be read: no task begins, because a change of it could not be seen', () => {
  const root = project(), h = hooks(root);
  huge(root, 'package.json');
  expect(h.cli('begin', '--test-cmd', 'true').stderr).toContain('no task began: package.json could not be read');
  write(root, 'package.json', '{ not json');
  h.begin(); write(root, 'package.json', '{ not json either');
  expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining('package.json scripts') });
});

it.skipIf(root0)('the yes of the user that cannot be read is not a yes taken back: blocked, and the command is not run', () => {
  const root = project(), h = hooks(root);
  write(root, '.claude/forge-enforce.json', JSON.stringify({ autoBegin: 'implement', testCommand: `touch ${join(tmp, 'ran')}` }));
  expect(h.cli('allow').status).toBe(0); h.auto();
  expect(h.cli('status').stdout).toContain('active');
  chmodSync(join(state, readdirSync(state).find((f) => f.endsWith('.allow'))), 0);
  expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining('cannot be read') });
  expect(h.gate(again)).toMatchObject({ blocked: false, text: expect.stringContaining('NOT CHECKED') });
  expect(existsSync(join(tmp, 'ran'))).toBe(false);
  expect(h.cli('status').stdout).toContain('active');
});

describe('a node that dies', () => {
  const DEAD = [['is killed', 'kill -9 $$'], ['runs out of memory', 'exit 134'], ['does not start', 'exit 1']];
  it.each(DEAD)('%s: the gate blocks and the guard refuses', (_, body) => {
    const root = project(); hooks(root).begin();
    const h = hooks(root, { PATH: fakeNode(body) });
    expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringMatching(/the check stopped with exit \d+/) });
    expect(h.guard('a.js')).toMatchObject({ status: 2, stderr: expect.stringContaining('Refused') });
  });

  it('killed while the tests run: blocked', () => {
    const root = project();
    expect(hooks(root).cli('begin', '--test-cmd', 'kill -9 $PPID').status).toBe(0);
    expect(hooks(root).gate()).toMatchObject({ blocked: true });
  });

  it('nobody is held for ever: the next stop of the same turn is allowed, and says that nothing was checked', () => {
    const root = project(); hooks(root).begin();
    const h = hooks(root, { PATH: fakeNode('exit 1') });
    expect(h.gate(again)).toMatchObject({ blocked: false, text: expect.stringContaining('NOT CHECKED') });
    expect(h.gate().blocked).toBe(true); // the task is still active: the next turn is checked again
  });

  it('a project without a task is not touched by the task of another one', () => {
    hooks(project('one')).begin();
    const other = hooks(project('two'), { PATH: fakeNode('exit 1') });
    expect(other.gate()).toEqual({ blocked: false, text: '' });
    expect(other.guard('a.js').status).toBe(0);
  });

  it('but there too the state folder stays closed', () => {
    hooks(project('one')).begin();
    const other = hooks(project('two'), { PATH: fakeNode('exit 1') });
    expect(other.guard(`../state/x.json`).status).toBe(2);
  });
});

describe('a task holds for its project wherever Claude is', () => {
  const git = (cwd, ...a) => expect(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', ...a], { cwd, encoding: 'utf8' }), a.join(' ')).toMatchObject({ status: 0 });
  // [where Claude is, how it comes there, without git]
  const PLACES = [
    ['a subfolder', (r) => join(r, 'tests')],
    ['a subfolder of a project without git', (r) => join(r, 'tests'), true],
    ['a repository inside the project', (r) => { mkdirSync(join(r, 'sub')); git(join(r, 'sub'), 'init', '-q'); return join(r, 'sub'); }],
    ['a submodule', (r) => { git(r, 'submodule', '--quiet', 'add', project('lib'), 'lib'); return join(r, 'lib'); }],
    ['a git worktree beside it', (r) => { git(r, 'worktree', 'add', '-q', join(tmp, 'wt')); return join(tmp, 'wt'); }],
    ['a folder that is gone', (r) => join(r, 'gone', 'deeper')],
  ];
  it.each(PLACES)('%s: the gate blocks, the guard keeps the test file, abort finds the task', (_, go, noGit) => {
    const root = project();
    if (noGit) rmSync(join(root, '.git'), { recursive: true });
    const h = hooks(root); h.begin();
    const place = go(root);
    expect(h.gate({ cwd: place })).toMatchObject({ blocked: true, text: expect.stringContaining(root) });
    expect(h.guard('tests/a.test.js', { cwd: place })).toMatchObject({ status: 2, stderr: expect.stringContaining('it is a test file') });
    expect(h.guard('a.js', { cwd: place }).status).toBe(0);
    const dead = hooks(root, { PATH: fakeNode('exit 1') });
    expect(dead.gate({ cwd: place }).blocked).toBe(true);
    if (existsSync(place)) expect(h.cli('abort', { cwd: place })).toMatchObject({ status: 0, stdout: expect.stringContaining(root) });
  });

  it('a folder outside the project, in a session that started in it', () => {
    const root = project(), other = project('other'); hooks(root).begin();
    for (const PATH of [process.env.PATH, fakeNode('exit 1')]) {
      expect(hooks(root, { CLAUDE_PROJECT_DIR: root, PATH }).gate({ cwd: other }).blocked).toBe(true);
      expect(hooks(other, { CLAUDE_PROJECT_DIR: other, PATH }).gate()).toEqual({ blocked: false, text: '' });
    }
    expect(hooks(other, { CLAUDE_PROJECT_DIR: other }).guard('tests/a.test.js', { root }).status).toBe(2); // the guard goes by the file
  });

  it('a project beside it, also one whose name only begins the same, stays free', () => {
    hooks(project('app')).begin();
    for (const name of ['app2', 'ap']) for (const PATH of [process.env.PATH, fakeNode('exit 1')]) {
      const h = hooks(existsSync(join(tmp, name)) ? join(tmp, name) : project(name), { PATH });
      expect(h.gate()).toEqual({ blocked: false, text: '' });
      expect(h.guard('tests/a.test.js').status).toBe(0);
    }
  });

  it('a repository inside it with a task of its own: both hold', () => {
    const outer = project(), inner = join(outer, 'inner');
    write(inner, 'tests/b.test.js', 'x'); git(inner, 'init', '-q'); git(inner, 'add', '-A'); git(inner, 'commit', '-qm', 'x');
    const h = hooks(inner);
    expect(hooks(outer).cli('begin', '--test-cmd', 'ls | grep -q ^ok$').status).toBe(0);
    expect(h.cli('begin', '--test-cmd', 'ls | grep -q ^ok$').status).toBe(0);
    const both = h.gate();
    expect(both.blocked).toBe(true);
    expect(both.text.match(/FORGE TASK GATE/g)).toHaveLength(2);
    expect(h.guard('tests/b.test.js').status).toBe(2);
    expect(h.guard('../tests/a.test.js').status).toBe(2);
    write(inner, 'ok', ''); // the inner task passes and ends, the outer one still holds
    expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining(`Its project: ${outer}\n`) });
    expect(hooks(outer).cli('status').stdout).toContain('active');
    write(outer, 'ok', '');
    expect(h.gate()).toMatchObject({ blocked: false, text: expect.stringContaining('Task ended: exit 0.') });
  });

  it('auto begins no second task in a subfolder without git', () => {
    const root = project(); rmSync(join(root, '.git'), { recursive: true });
    write(root, 'tests/Makefile', 'test:\n\tfalse\n'); hooks(root).begin();
    expect(hooks(join(root, 'tests'), { FORGE_ENFORCE: 'implement' }).auto().stdout).toBe('');
    expect(readdirSync(state).filter((f) => f.endsWith('.json'))).toHaveLength(1);
  });

  it.each([['trailing space '], ['trailing newline\n'], ['quote" $(touch hit) back\\slash'], ['ünï']])('a folder with the name %j', (name) => {
    const h = hooks(project(name)); h.begin();
    expect(h.gate().blocked).toBe(true);
    expect(h.guard('tests/a.test.js').status).toBe(2);
    expect(hooks(project(name === 'ünï' ? 'x' : 'ünï')).gate()).toEqual({ blocked: false, text: '' });
  });

  // On Windows a path in the shell looks different from the one in node, so the shell must not decide by a path.
  it('the shell passes over a call only when every state is whole and ended; else it asks the engine', () => {
    const root = project(); hooks(root).begin(); hooks(root).cli('abort');
    const asked = join(tmp, 'asked'), h = hooks(project('b'), { PATH: fakeNode(`touch ${asked}; exec ${process.execPath} "$@"`) });
    h.gate(); h.guard('a.js');
    expect(existsSync(asked)).toBe(false);
    const f = stateFile(), text = readFileSync(f, 'utf8'), st = JSON.parse(text);
    for (const change of [JSON.stringify({ ...st, status: 'active' }, null, 2), text.slice(0, -2), text.trimEnd().slice(0, -1), '']) {
      writeFileSync(f, change); rmSync(asked, { force: true }); h.gate();
      expect(existsSync(asked), change.slice(-40)).toBe(true);
    }
  });

  it('with a node that cannot answer, a root in the way of Windows is never taken for another project', () => {
    hooks(project()).begin();
    writeFileSync(stateFile(), readFileSync(stateFile(), 'utf8').replace(/"root": ".*"/, '"root": "C:\\\\Users\\\\me\\\\p"'));
    expect(hooks(project('b'), { PATH: fakeNode('exit 1') }).gate().blocked).toBe(true);
  });
});

describe('a damaged state', () => {
  const DAMAGE = [
    ['cut off', (f) => writeFileSync(f, readFileSync(f, 'utf8').slice(0, 40))],
    ['empty', (f) => writeFileSync(f, '')],
    ['not a state', (f) => writeFileSync(f, '{"a":1}')],
    ['cut off after it says ended', (f) => writeFileSync(f, readFileSync(f, 'utf8').replace('"active"', '"ended"').split('\n').slice(0, 6).join('\n'))],
    ['a pipe', (f) => { rmSync(f); expect(spawnSync('mkfifo', [f]).status).toBe(0); }],
    ['with a count that cannot rise', (f) => { const st = JSON.parse(readFileSync(f, 'utf8')); writeFileSync(f, JSON.stringify({ ...st, blocks: 2 ** 53, maxBlocks: 2 ** 53 }, null, 2)); }],
    ...['maxBlocks', 'blocks', 'manifest', 'globs', 'testCommand', 'commandSources', 'mode'].map((k) => [`without ${k}`, (f) => { const st = JSON.parse(readFileSync(f, 'utf8')); delete st[k]; writeFileSync(f, JSON.stringify(st, null, 2)); }]),
    ['of another project', (f) => { const st = JSON.parse(readFileSync(f, 'utf8')); writeFileSync(f, JSON.stringify({ ...st, root: join(tmp, 'two') }, null, 2)); }],
    ['a folder', (f) => { rmSync(f); mkdirSync(f); writeFileSync(join(f, 'x'), 'x'); }],
    ['without read permission', (f) => chmodSync(f, 0), true],
  ];
  it.each(DAMAGE)('%s: blocks and refuses here, not in another project, and abort ends it', (_, damage, needsUser) => {
    if (needsUser && root0) return;
    const root = project('one'), h = hooks(root);
    h.begin(); damage(stateFile());
    expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining('/nxtg-forge:task abort') });
    expect(h.gate(again)).toMatchObject({ blocked: false, text: expect.stringContaining('NOT CHECKED') });
    expect(h.guard('a.js').status).toBe(2);
    expect(h.cli('begin', '--test-cmd', 'true').status).not.toBe(0); // no new baseline over a task that may be active
    expect(h.cli('status').stdout).toContain('cannot be read');

    const other = hooks(project('two'));
    expect(other.gate()).toEqual({ blocked: false, text: '' });
    expect(other.guard('a.js').status).toBe(0);

    expect(h.cli('abort')).toMatchObject({ status: 0, stdout: expect.stringContaining('no check was made') });
    expect(h.gate()).toEqual({ blocked: false, text: '' });
    expect(h.guard('a.js').status).toBe(0);
    h.begin();
  });

  it('a pipe in the place of another state does not hold this project', () => {
    const root = project(), h = hooks(root);
    mkdirSync(state); expect(spawnSync('mkfifo', [join(state, '0123456789abcdef.json')]).status).toBe(0);
    const t = Date.now();
    expect(h.gate()).toEqual({ blocked: false, text: '' });
    expect(h.guard('a.js').status).toBe(0);
    expect(Date.now() - t).toBeLessThan(10000);
  });

  it('auto does not carry on from an ended state that is not whole', () => {
    const root = project(), h = hooks(root, { FORGE_ENFORCE: 'implement' });
    write(root, 'Makefile', 'test:\n\tfalse\n');
    h.begin('--max-blocks', '0'); expect(h.gate().text).toContain('NOT DONE');
    const st = JSON.parse(readFileSync(stateFile(), 'utf8')); delete st.manifest; writeFileSync(stateFile(), JSON.stringify(st, null, 2));
    expect(h.auto().stdout).toMatch(/no task began: .*not a whole task state/);
    expect(h.gate()).toEqual({ blocked: false, text: '' });
  });

  it.skipIf(root0)('a state that cannot be written: blocked once per turn, and abort says which file to remove', () => {
    const root = project(), h = hooks(root);
    h.begin(); chmodSync(state, 0o500);
    expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining('cannot be written') });
    expect(h.gate(again)).toMatchObject({ blocked: false, text: expect.stringContaining('NOT CHECKED') });
    const a = h.cli('abort');
    expect(a).toMatchObject({ status: 16, stderr: expect.stringContaining(stateFile()) });
  });

  it.skipIf(root0)('a state folder that cannot be opened blocks, once per turn', () => {
    const root = project(), h = hooks(root);
    h.begin(); chmodSync(state, 0);
    expect(h.gate().blocked).toBe(true);
    expect(h.gate(again).blocked).toBe(false);
  });
});

describe('the time limit of the Stop hook', () => {
  it('the engine and hooks.json name the same limit', () => {
    const all = Object.values(JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks.Stop).flatMap((e) => e.hooks);
    expect(all.find((x) => x.command.endsWith('task-enforce.sh" gate')).timeout).toBe(engine.HOOK_SEC);
  });

  it('a test command gets at most what is left of it, whatever the task asks for', () => {
    vi.spyOn(process, 'uptime').mockReturnValue(engine.HOOK_SEC - 21);
    const r = engine.runTests({ root: tmp, testCommand: 'sleep 20', testTimeoutSec: 3600 });
    expect(r).toMatchObject({ pass: false, why: expect.stringContaining('timed out after 1s; the Stop hook has 600s') });
  }, 15000);

  it('files that take too long to compare block', () => {
    vi.stubEnv('FORGE_TASK_STATE_DIR', state);
    const root = project(); hooks(root).begin();
    vi.spyOn(process, 'uptime').mockReturnValue(300);
    expect(engine.gate({ cwd: root })).toMatchObject({ decision: 'block', reason: expect.stringContaining('not done after 240 s') });
  });

  it('a time limit below a second and none at all stay as they were', () => {
    expect(engine.runTests({ root: tmp, testCommand: 'sleep 0.8', testTimeoutSec: 0.2 })).toMatchObject({ pass: false, why: 'timed out after 0.2s' });
    vi.spyOn(process, 'uptime').mockReturnValue(engine.HOOK_SEC - 21);
    expect(engine.runTests({ root: tmp, testCommand: 'sleep 20', testTimeoutSec: 0 }).why).toContain('timed out after 1s; the Stop hook has 600s');
  }, 15000);

  it('a glob with many stars is answered at once, and as before', () => {
    const t = Date.now();
    expect(engine.matchGlob(`${'a'.repeat(200)}.txt`, [`${'a*'.repeat(30)}b`])).toBe(null);
    expect(Date.now() - t).toBeLessThan(1000);
    for (const [glob, yes, no] of [['**/a*/*b*/**', ['a/b/c', 'x/a1/2b3/c/d'], ['a/c/d', 'a/b']], ['*a*b*', ['xaybz', 'ab', 'dir/ab'], ['ba']], ['**/t/**/*.js', ['t/a.js', 'x/t/y/z/a.js'], ['t/a.ts', 'xt/a.js']], ['a?*b*c', ['axbc', 'axxbbc'], ['abc']]]) {
      for (const n of yes) expect(engine.matchGlob(n, [glob]), `${glob} ${n}`).toBe(glob);
      for (const n of no) expect(engine.matchGlob(n, [glob]), `${glob} ${n}`).toBe(null);
    }
    expect(engine.matchGlob('tests/a\nb.js', ['**/tests/**'])).toBe('**/tests/**');
  });

  it('a report with very many conflicts is not worked through', () => {
    const root = project(), h = hooks(root);
    h.begin();
    report(root, ({ conflicts: Array(101).fill({ test: { file: 'tests/a.test.js', line: 1, text: 'x' } }) }));
    expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining('more than 100 entries') });
  });

  it('a report that is not checked in time does not count, and the gate still answers', () => {
    vi.stubEnv('FORGE_TASK_STATE_DIR', state);
    const root = project(), ran = join(tmp, 'ran');
    expect(hooks(root).cli('begin', '--test-cmd', `touch ${ran} && false`).status).toBe(0);
    report(root, ({ conflicts: [{}] }));
    vi.spyOn(process, 'uptime').mockImplementation(() => (existsSync(ran) ? engine.HOOK_SEC - 5 : 1));
    expect(engine.gate({ cwd: root })).toMatchObject({ decision: 'block', reason: expect.stringContaining('could not be checked: not done after 590 s') });
  });

  it('a time limit or a block count that is no number falls back to the default', () => {
    const root = project(), h = hooks(root);
    h.begin('--timeout', 'soon', '--max-blocks', 'some');
    expect(h.cli('status').stdout).toContain('timeout 300s  blocks 0/5');
    expect(h.gate().blocked).toBe(true);
  });
});

it('a plugin folder with a space in its path: the gate checks and the guard refuses', () => {
  const plugin = join(tmp, 'my plugins', 'forge');
  for (const d of ['hooks', 'scripts', 'servers/lib']) cpSync(join(PLUGIN, d), join(plugin, d), { recursive: true });
  for (const f of readdirSync(join(PLUGIN, 'servers/governance-mcp')).filter((x) => x.endsWith('.mjs') || x === 'package.json')) cpSync(join(PLUGIN, 'servers/governance-mcp', f), join(plugin, 'servers/governance-mcp', f));
  const h = hooks(project(), { plugin });
  h.begin();
  expect(h.cli('status').stdout).toContain('active');
  expect(h.gate()).toMatchObject({ blocked: true, text: expect.stringContaining('`false` failed') });
  expect(h.guard('tests/a.test.js')).toMatchObject({ status: 2, stderr: expect.stringContaining('it is a test file') });
});

describe('required output: a check that fails says so', () => {
  const run = (PATH, extra = {}) => {
    const transcript = join(tmp, 't.jsonl');
    writeFileSync(transcript, `${JSON.stringify({ type: 'user', promptId: 'p', message: { content: '<command-name>/nxtg-forge:status</command-name>' } })}\n`);
    const r = spawnSync('bash', [join(PLUGIN, 'hooks', 'scripts', 'required-output.sh')], { cwd: tmp, input: JSON.stringify({ cwd: tmp, transcript_path: transcript, ...extra }), encoding: 'utf8', env: { PATH, HOME: tmp }, timeout: 60000 });
    expect(r.status).toBe(0);
    return JSON.parse(r.stdout);
  };
  it('node dies, or the check throws: the turn ends and the user is told', () => {
    expect(run(fakeNode('kill -9 $$')).systemMessage).toContain('Not checked');
    expect(run(process.env.PATH, { cwd: 5 }).systemMessage).toContain('Not checked');
  });
  it('control: the same turn without a fault is blocked', () => {
    expect(run(process.env.PATH).decision).toBe('block');
  });
});

describe('project_file() in lib.sh: what a hook may read of the project', () => {
  const lib = (root, code) => spawnSync('bash', ['-c', `source "${join(PLUGIN, 'hooks', 'scripts', 'lib.sh')}"; ${code}`], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmp }, timeout: 20000 });
  const config = (pad) => `{"hooks":{"enabled":false}}${' '.repeat(pad)}`;
  it('regular, readable and at most 16 MB', () => {
    const root = project();
    write(root, 'small', 'x'); write(root, 'limit', Buffer.alloc(16 * 2 ** 20)); write(root, 'large', Buffer.alloc(16 * 2 ** 20 + 1));
    spawnSync('mkfifo', [join(root, 'pipe')]);
    const r = lib(root, 'for f in small limit large pipe tests none; do project_file "$f" && echo "$f"; done');
    expect(r.stdout).toBe('small\nlimit\n');
  });
  it('a config above the limit does not switch hooks off, one below it does', () => {
    const root = project();
    write(root, '.claude/config.json', config(0));
    expect(lib(root, 'project_file "$CONFIG_FILE" && echo read').stdout).toBe('read\n');
    write(root, '.claude/config.json', config(16 * 2 ** 20));
    expect(lib(root, 'hooks_enabled').stdout).toBe('true\n');
  });
  it.each(['pre-task.sh', 'post-task.sh'])('%s is done at once beside state files of 3 GB', (hook) => {
    const root = project();
    for (const f of ['config.json', 'project.json', 'governance.json', 'config/doc-mapping.json']) huge(root, `.claude/${f}`);
    const t = Date.now();
    const r = spawnSync('bash', [join(PLUGIN, 'hooks', 'scripts', hook)], { cwd: root, input: '{}', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmp, TASK_ID: 't1' }, timeout: 60000 });
    expect(r.status).toBe(0);
    expect(Date.now() - t).toBeLessThan(10000);
  });
});
