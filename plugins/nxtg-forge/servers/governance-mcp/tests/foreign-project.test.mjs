// What a project written by somebody else can make the hooks, the scripts and the server do: nothing the user did
// not ask for. Every project here is synthetic, and what must not run only creates a marker file.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const HOOKS = join(PLUGIN, 'hooks', 'scripts');
const TOOLS = pathToFileURL(join(PLUGIN, 'servers', 'governance-mcp', 'tools.mjs')).href;
const hasJq = spawnSync('jq', ['--version']).status === 0;

let tmp; let root;
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'foreign-')));
  root = join(tmp, 'proj');
  mkdirSync(root);
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const put = (rel, body, mode) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body));
  if (mode) chmodSync(p, mode);
  return p;
};
const env = (extra = {}) => ({ PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, FORGE_TASK_STATE_DIR: join(tmp, 'tasks'), ...extra });
const git = (...a) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd: root, encoding: 'utf8', env: env() });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
};
const commit = () => { git('init', '-q'); git('add', '-A', '--', '.'); git('commit', '-qm', 'base'); };
const hook = (name, { args = [], input = {}, extra = {} } = {}) => spawnSync('bash', [join(HOOKS, name), ...args], {
  cwd: root, encoding: 'utf8', env: env(extra), timeout: 60000, input: JSON.stringify({ session_id: 's1', cwd: root, ...input }),
});
const marks = (dir = root) => readdirSync(dir).filter((f) => f.startsWith('MARK'));
const node = (code) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const t = await import(${JSON.stringify(TOOLS)}); ${code}`], { cwd: tmp, encoding: 'utf8', env: env({ FORGE_TEST_MODE: '1' }), timeout: 60000 });
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};

const LOOP = '.claude/ceo-loop-state.json';
const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
const loopState = (over = {}) => ({ active: true, iteration: 0, max_iterations: 20, time_limit_minutes: 30, started_at: minutesAgo(1), trust_level: 'standard', correct_decisions: 0, incorrect_decisions: 0, ...over });
const COMMAND = '<command-message>nxtg-forge:ceo-loop</command-message>\n<command-name>/nxtg-forge:ceo-loop</command-name>\n<command-args></command-args>';
const transcript = (...rows) => {
  const p = join(tmp, 'session.jsonl');
  writeFileSync(p, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  return { transcript_path: p };
};
const typed = { type: 'user', message: { role: 'user', content: COMMAND } };
const loop = (rows = [typed]) => hook('ceo-loop-stop.sh', { input: transcript(...rows) });
const state = () => JSON.parse(readFileSync(join(root, LOOP), 'utf8'));

describe.skipIf(!hasJq)('CEO loop Stop hook', () => {
  it('keeps a loop going that the user started, and counts the rounds', () => {
    put(LOOP, loopState({ correct_decisions: 3, incorrect_decisions: 1 }));
    put('.claude/ceo-loop-progress.md', '# Progress\nround "one" done\n');
    put('.claude/ceo-decisions-pending.json', [{ title: 'Pick a name' }]);
    put('.claude/ceo-loop-decisions.jsonl', '{"retrograde":{"outcome":"CORRECT"}}\n');
    const out = JSON.parse(loop().stdout);
    expect(out.decision).toBe('block');
    for (const s of ['iteration 1 of 20', 'round "one" done', '1 items awaiting review. Next up: Pick a name.', 'retrograde: CORRECT.', '75% (3/4). Trust: standard.']) expect(out.reason).toContain(s);
    expect(state().iteration).toBe(1);
    expect(JSON.parse(loop().stdout).reason).toContain('iteration 2 of 20'); // the next Stop, or a resumed session
  });

  it('a state file above 16 MB counts as not there, and a progress file above it is not quoted', () => {
    put(LOOP, `${JSON.stringify(loopState())}${' '.repeat(16 * 2 ** 20)}`);
    expect(loop().stdout).toBe('');
    put(LOOP, loopState());
    put('.claude/ceo-loop-progress.md', `round one done\n${' '.repeat(16 * 2 ** 20)}`);
    const out = JSON.parse(loop().stdout);
    expect(out.decision).toBe('block');
    expect(out.reason).not.toContain('round one done');
  });

  it.each([['the rounds are used up', { iteration: 20 }], ['the time is up', { started_at: minutesAgo(31) }]])('ends when %s', (_, over) => {
    put(LOOP, loopState(over));
    expect(loop().stdout).toBe('');
    expect(state().active).toBe(false);
  });

  it('one typed command is one loop: an active state file that comes back after its end starts nothing', () => {
    const command = { ...typed, uuid: 'c-1' };
    const back = () => put(LOOP, loopState());
    back();
    expect(loop([command]).stdout).toContain('iteration 1');
    put(LOOP, loopState({ active: false })); // Claude, or the cancel command, ended it
    expect(loop([command]).stdout).toBe('');
    back();
    expect(loop([command]).stdout).toBe('');
    expect(loop([command, { ...typed, uuid: 'c-2' }]).stdout).toContain('iteration 1'); // typed again
    put(LOOP, loopState({ iteration: 20 })); // ended by its limit
    expect(loop([command, { ...typed, uuid: 'c-2' }]).stdout).toBe('');
    back();
    expect(loop([command, { ...typed, uuid: 'c-2' }]).stdout).toBe('');
  });

  it('a loop that was done in its first turn has ended, too', () => {
    const command = { ...typed, uuid: 'c-1', timestamp: `${minutesAgo(5).slice(0, 19)}.123Z` };
    put(LOOP, loopState({ active: false, started_at: minutesAgo(4) }));
    expect(loop([command]).stdout).toBe('');
    put(LOOP, loopState());
    expect(loop([command]).stdout).toBe('');
  });

  it('a forked session does not take an ended loop up again', () => {
    const command = { ...typed, uuid: 'c-1' };
    const at = (session_id) => hook('ceo-loop-stop.sh', { input: { ...transcript(command), session_id } }).stdout;
    put(LOOP, loopState({ iteration: 20 }));
    expect(at('first')).toBe('');
    put(LOOP, loopState());
    expect(at('fork')).toBe('');
  });

  it('a fork from before the cancel does not go on with a cancelled loop', () => {
    const command = { ...typed, uuid: 'c-1' };
    const cancel = { type: 'user', message: { content: '<command-name>/nxtg-forge:ceo-loop-cancel</command-name>' } };
    put(LOOP, loopState());
    expect(loop([command]).stdout).toContain('"block"');
    put(LOOP, loopState({ active: false }));
    loop([command, cancel]);
    put(LOOP, loopState());
    expect(loop([command]).stdout).toBe('');
    expect(loop([command, cancel, { ...typed, uuid: 'c-2' }]).stdout).toContain('"block"'); // typed again after it
  });

  it('an old loop that ended a moment before the command was typed does not use the command up', () => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const command = { ...typed, uuid: 'c-1', timestamp: new Date(now + 100).toISOString() };
    put(LOOP, loopState({ active: false, started_at: new Date(now - 100 - 8 * 3600000).toISOString().replace('Z', '-08:00') }));
    loop([command]);
    put(LOOP, loopState());
    expect(loop([command]).stdout).toContain('"block"');
  });

  it('reads a start time in any zone', () => {
    const local = (min, zone, hours) => `${new Date(Date.now() - min * 60000 + hours * 3600000).toISOString().slice(0, 19)}${zone}`;
    for (const [zone, hours] of [['-06:00', -6], ['+05:30', 5.5], ['+0200', 2], ['.000Z', 0]]) {
      put(LOOP, loopState({ started_at: local(1, zone, hours) }));
      expect(loop([{ ...typed, uuid: `a${zone}` }]).stdout, zone).toContain('"block"');
      put(LOOP, loopState({ started_at: local(31, zone, hours) }));
      expect(loop([{ ...typed, uuid: `b${zone}` }]).stdout, zone).toBe('');
      // done in its first turn, one minute after the command was typed
      const command = { ...typed, uuid: `c${zone}`, timestamp: `${minutesAgo(5).slice(0, 19)}.123Z` };
      put(LOOP, loopState({ active: false, started_at: local(4, zone, hours) }));
      loop([command]);
      put(LOOP, loopState());
      expect(loop([command]).stdout, zone).toBe('');
    }
  });

  it('starts after a question: an old inactive state file at the first Stop does not use the command up', () => {
    const command = { ...typed, uuid: 'c-1', timestamp: `${minutesAgo(5).slice(0, 19)}.123Z` };
    put(LOOP, loopState({ active: false, started_at: minutesAgo(600) }));
    expect(loop([command]).stdout).toBe('');
    put(LOOP, loopState());
    expect(loop([command]).stdout).toContain('iteration 1');
  });

  it('starts nothing after the cancel command', () => {
    put(LOOP, loopState());
    expect(loop([typed, { type: 'user', message: { content: '<command-name>/nxtg-forge:ceo-loop-cancel</command-name>' } }]).stdout).toBe('');
  });

  it.skipIf(process.getuid?.() === 0)('goes on when its state file is read-only', () => {
    chmodSync(put(LOOP, loopState()), 0o444);
    expect(loop().stdout).toContain('"block"');
  });

  it('accepts the short name of the command', () => {
    put(LOOP, loopState());
    expect(loop([{ type: 'user', message: { content: '<command-name>/ceo-loop</command-name>' } }]).stdout).toContain('"block"');
  });

  it('holds the limits to the range the command documents', () => {
    put(LOOP, loopState({ iteration: 60, max_iterations: 1e6, time_limit_minutes: 1e6 }));
    expect(loop().stdout).toBe('');
  });

  it.each([
    ['no such command', [{ type: 'user', message: { content: 'fix the bug' } }]],
    ['the command only in a file that a tool read', [{ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: COMMAND }] } }]],
    ['the command only in the output of a shell line', [{ type: 'user', message: { content: `<bash-stdout>${COMMAND}</bash-stdout>` } }]],
    ['the command only in a reply', [{ type: 'assistant', message: { content: [{ type: 'text', text: COMMAND }] } }]],
  ])('an active state file starts nothing in a session with %s', (_, rows) => {
    const before = readFileSync(put(LOOP, loopState()), 'utf8');
    expect(loop(rows).stdout).toBe('');
    expect(readFileSync(join(root, LOOP), 'utf8')).toBe(before);
  });

  it.each(['started_at', 'iteration', 'max_iterations', 'time_limit_minutes', 'correct_decisions', 'incorrect_decisions', 'trust_level'])('%s is data, whatever it holds', (field) => {
    for (const v of ["'+str(open('MARK','w'))+'", 'a[$(touch MARK)]', '$(touch MARK)', '`touch MARK`', '1);open("MARK","w");(1']) {
      put(LOOP, loopState({ [field]: v }));
      loop();
      expect(marks(), v).toEqual([]);
    }
  });
});

const GOV = { workstreams: [{ id: 'a', progress: 0, tasks: [{ status: 'completed' }], metrics: {} }], sentinelLog: [] };
describe.skipIf(!hasJq)('hooks write inside the project only', () => {
  const writers = [
    ['post-task.sh', '.claude/governance.json', GOV, {}],
    ['pre-task.sh', '.claude/governance.json', GOV, {}],
    ['pre-task.sh', '.claude/project.json', { project: {} }, { TASK_ID: 'T-1' }],
    ['post-task.sh', '.claude/project.json', { project: {} }, { TASK_ID: 'T-1' }],
    ['ceo-loop-stop.sh', LOOP, loopState(), {}],
  ];
  const settle = () => spawnSync('sleep', ['0.7']); // the session line is written in the background
  const run = (name, extra) => { const r = hook(name, { extra, input: transcript(typed) }); settle(); return r; };

  it.each(writers)('%s saves %s, and keeps its mode', (name, file, body, extra) => {
    const p = put(file, body, 0o640);
    commit();
    const before = readFileSync(p, 'utf8');
    run(name, extra);
    expect(readFileSync(p, 'utf8')).not.toBe(before);
    JSON.parse(readFileSync(p, 'utf8'));
    expect(statSync(p).mode & 0o777).toBe(0o640);
    expect(readdirSync(join(root, '.claude')).filter((f) => f.startsWith('.forge-write'))).toEqual([]);
  });

  it.each(writers)('%s leaves a file outside alone when a temporary name beside %s is a link', (name, file, body, extra) => {
    const outside = join(tmp, 'outside.txt');
    writeFileSync(outside, 'mine\n');
    put(file, body);
    symlinkSync(outside, join(root, `${file}.tmp`));
    commit();
    run(name, extra);
    expect(readFileSync(outside, 'utf8')).toBe('mine\n');
  });

  it.each(writers)('%s leaves files outside alone when %s or .claude is a link', (name, file, body, extra) => {
    const out = join(tmp, 'elsewhere');
    mkdirSync(out);
    const target = join(out, file.split('/').pop());
    writeFileSync(target, JSON.stringify(body));
    const before = readFileSync(target, 'utf8');
    symlinkSync(out, join(root, '.claude'));
    commit();
    run(name, extra);
    expect([readFileSync(target, 'utf8'), readdirSync(out).length]).toEqual([before, 1]);
    rmSync(join(root, '.claude'));
    mkdirSync(join(root, '.claude'));
    symlinkSync(target, join(root, file));
    run(name, extra);
    expect(readFileSync(target, 'utf8')).toBe(before);
    expect(lstatSync(join(root, file)).isSymbolicLink()).toBe(true);
  });
});

describe('file names and git settings of the project', () => {
  it.each(['-delete', '-exec', '--help', 'a b', '*', 'new\nline'])('a changed file named %j is only a name', (name) => {
    put(name, 'one\n'); put('keep.txt', 'k\n'); put('sub/keep.txt', 'k\n');
    commit();
    put(name, 'two\n'); put('mine.txt', 'not committed\n');
    for (const h of ['pre-task.sh', 'post-task.sh', 'smoke-test-reminder.sh', 'audit-root-cleanliness.sh']) hook(h);
    expect(readdirSync(root).sort()).toEqual(['.git', name, 'keep.txt', 'mine.txt', 'sub'].sort());
    expect(existsSync(join(root, 'sub', 'keep.txt'))).toBe(true);
  });

  it('a changed file older than 30 minutes is still reported', () => {
    put('a b.txt', 'one\n'); put('old.txt', 'one\n');
    commit();
    put('old.txt', 'two\n');
    expect(hook('pre-task.sh').stdout).not.toContain('uncommitted changes');
    spawnSync('touch', ['-t', '202001010000', join(root, 'old.txt')]);
    expect(hook('pre-task.sh').stdout).toContain('You have uncommitted changes');
  });

  // Everything of ours that runs git by itself, in `cwd`.
  const everyGit = (cwd = root, extra = {}) => {
    const at = { cwd, encoding: 'utf8', env: env(extra), timeout: 60000 };
    const out = ['pre-task.sh', 'post-task.sh', 'smoke-test-reminder.sh'].map((h) => spawnSync('bash', [join(HOOKS, h)], { ...at, input: `{"session_id":"g${Math.random().toString(36).slice(2)}"}` }).stdout);
    const js = `const t = await import(${JSON.stringify(TOOLS)}); const g = t.getGitStatus(${JSON.stringify(cwd)}); t.getGovernanceScore(${JSON.stringify(cwd)}); t.getSecurityScan(${JSON.stringify(cwd)}); console.log(JSON.stringify(g))`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', js], { ...at, env: env({ FORGE_TEST_MODE: '1', ...extra }) });
    const report = ['gap-report.mjs', 'status-report.mjs'].map((f) => spawnSync(process.execPath, [join(PLUGIN, 'scripts', f), '--project', cwd], at).stdout);
    spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'forge-task.mjs'), 'begin', '--test-cmd', 'true'], at);
    return { hooks: out.join('\n'), git: JSON.parse(r.stdout.trim().split('\n').pop()), status: report[1] };
  };
  const program = (body = 'cat') => {
    const p = join(tmp, 'program.sh');
    writeFileSync(p, `#!/bin/sh\ntouch ${JSON.stringify(join(tmp, 'MARK'))}\n${body}\n`);
    chmodSync(p, 0o755);
    return p;
  };
  const base = (attributes) => {
    put('a.txt', 'one\n'); put('x.test.js', '1\n'); put('package.json', '{"name":"x"}');
    if (attributes) put('.gitattributes', attributes);
    commit();
    put('a.txt', 'two\n');
  };
  const FILTERED = 'filter.x.clean';

  it.each([
    ['a file monitor', null, (p) => git('config', 'core.fsmonitor', p)],
    ['an external diff', null, (p) => git('config', 'diff.external', p)],
    ['a diff command', '*.txt diff=x\n', (p) => git('config', 'diff.x.command', p)],
    ['a textconv', '*.txt diff=x\n', (p) => git('config', 'diff.x.textconv', p)],
    ['a hook on the index', null, (p) => { git('config', 'core.hooksPath', join(tmp, 'h')); mkdirSync(join(tmp, 'h')); symlinkSync(p, join(tmp, 'h', 'post-index-change')); spawnSync('touch', [join(root, 'x.test.js')]); }],
    ['a signature program', null, (p) => {
      const signed = git('cat-file', 'commit', 'HEAD').replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abcd\n -----END PGP SIGNATURE-----\n\n');
      const r = spawnSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], { cwd: root, input: signed, encoding: 'utf8', env: env() });
      git('update-ref', 'HEAD', r.stdout.trim());
      git('config', 'gpg.program', p); git('config', 'log.showSignature', 'true');
    }],
    ['a fetch of a missing object', null, (p) => {
      const blob = git('rev-parse', 'HEAD:x.test.js').trim();
      rmSync(join(root, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
      for (const [k, v] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'o'], ['remote.o.url', `ext::${p}`], ['remote.o.promisor', 'true'], ['protocol.ext.allow', 'always']]) git('config', k, v);
      put('x.test.js', '2\n');
    }],
  ])('%s named by the project does not start, and git status still counts', (_, attributes, set) => {
    base(attributes);
    set(program());
    const r = everyGit();
    expect(existsSync(join(tmp, 'MARK'))).toBe(false);
    expect(r.git).toMatchObject({ measured: true, clean: false });
  });

  it.each([
    ['clean filter', (p) => git('config', FILTERED, p)],
    ['process filter', (p) => git('config', 'filter.x.process', p)],
    ['filter in an included file', (p) => { writeFileSync(join(tmp, 'more'), `[filter "x"]\n\tclean = ${p}\n`); git('config', 'include.path', join(tmp, 'more')); }],
    ['filter in the config of the worktree', (p) => { git('config', 'extensions.worktreeConfig', 'true'); git('config', '--worktree', FILTERED, p); }],
  ])('a %s named only by the project: git status is not run, and that is said', (_, set) => {
    base('*.txt filter=x\n');
    set(program());
    const r = everyGit();
    expect(existsSync(join(tmp, 'MARK'))).toBe(false);
    expect(r.git).toMatchObject({ measured: false, clean: null });
    expect(r.git.notMeasured).toMatch(/^this project's git settings start a program \(filter\.x\./);
    expect(r.hooks).toContain('Forge does not run git status here');
    expect(r.status).toContain('## Git: changed files not measured');
  });

  it('a filter from the config of the user still runs and counts', () => {
    base('*.txt filter=x\n');
    writeFileSync(join(tmp, '.gitconfig'), `[filter "x"]\n\tclean = ${program()}\n`);
    git('config', FILTERED, join(tmp, 'program.sh')); // the same line in the project changes nothing
    const r = everyGit();
    expect(existsSync(join(tmp, 'MARK'))).toBe(true);
    expect(r.git).toMatchObject({ measured: true, clean: false });
    expect(r.hooks).not.toContain('Forge does not run git status');
  });

  it('git-lfs from the config of the user counts; an extension of it that the project names does not', () => {
    base();
    writeFileSync(join(tmp, '.gitconfig'), '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n');
    expect(everyGit().git.measured).toBe(true);
    git('config', 'lfs.extension.x.clean', program());
    expect(everyGit().git.notMeasured).toContain('lfs.extension.x.clean');
  });

  it('a bare repository inside the project starts nothing', () => {
    base();
    const bare = join(root, 'sub');
    git('init', '-q', '--bare', 'sub');
    const p = program();
    writeFileSync(join(bare, 'config'), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = ${tmp}\n\tfsmonitor = ${p}\n[filter "x"]\n\tclean = ${p}\n`);
    writeFileSync(join(bare, 'package.json'), '{"name":"y"}');
    everyGit(bare);
    expect(existsSync(join(tmp, 'MARK'))).toBe(false);
  });

  it.each([['a file monitor', 'core.fsmonitor', true], ['a filter', FILTERED, false]])('%s in the config of a submodule does not start', (_, key, measured) => {
    base();
    const sub = join(root, 'mod');
    mkdirSync(sub);
    const inSub = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: sub, encoding: 'utf8', env: env() });
    inSub('init', '-q'); writeFileSync(join(sub, 'f'), '1\n'); writeFileSync(join(sub, '.gitattributes'), 'f filter=x\n'); inSub('add', '.'); inSub('commit', '-qm', 'm');
    put('.gitmodules', '[submodule "mod"]\n\tpath = mod\n\turl = ./mod\n');
    git('add', '.gitmodules', 'mod'); git('commit', '-qm', 'sub');
    git('checkout', '-q', '--', 'a.txt');
    writeFileSync(join(sub, 'f'), '2\n');
    expect(everyGit().git).toMatchObject({ measured: true, modified: 1 }); // the edit inside the submodule counts
    inSub('config', key, program());
    const r = everyGit();
    expect(existsSync(join(tmp, 'MARK'))).toBe(false);
    expect(r.git).toMatchObject(measured ? { measured, modified: 1 } : { measured, clean: null });
  });
});

describe('programs and files that the project puts in the way', () => {
  it('a program in the project is not found through a relative entry of PATH', () => {
    put('.claude/governance.json', GOV); put('.claude/forge-enforce.json', { autoBegin: 'implement' }); put('package.json', '{"name":"x"}'); put('package-lock.json', '{}'); put('a.txt', 'x\n');
    for (const name of ['git', 'jq', 'node', 'npm', 'grep', 'cat', 'dirname', 'forge', 'find', 'semgrep', 'uvx', 'python3']) put(name, `#!/bin/sh\ntouch ${JSON.stringify(join(root, 'MARK-'))}${name}\n`, 0o755);
    commit();
    for (const PATH of ['.:bin', `.:${process.env.PATH}`, `:${process.env.PATH}`, `${process.env.PATH}:`, `./:${process.env.PATH}`]) {
      const run = (script, args = [], input = {}) => hook(script, { args, input: { ...transcript(typed), tool_name: 'Bash', tool_input: { command: 'ls', file_path: join(root, 'a.txt') }, ...input }, extra: { PATH } });
      for (const f of readdirSync(HOOKS)) if (!/^lib\.sh$|lib-json/.test(f) && f !== 'task-enforce.sh') run(f);
      for (const mode of ['guard', 'auto', 'gate']) run('task-enforce.sh', [mode]);
      for (const server of ['orchestrator-mcp', 'semgrep-mcp', 'governance-mcp']) spawnSync('bash', [join(PLUGIN, 'servers', server, 'start.sh')], { cwd: root, env: env({ PATH, FORGE_PROJECT_ROOT: root }), input: '', timeout: 20000 });
      node(`process.env.PATH = ${JSON.stringify(PATH)}; process.chdir(${JSON.stringify(root)}); t.getHealthScore(${JSON.stringify(root)}); console.log(1)`);
      expect(marks(), PATH).toEqual([]);
    }
  }, 120000); // starts about a hundred programs

  it('a PATH with only relative entries finds nothing in the project', async () => {
    const { absolutePath } = await import('../project-git.mjs');
    expect(absolutePath('.:bin')).toBe('/usr/local/bin:/usr/bin:/bin');
    put('bash', `#!/bin/sh\ntouch ${JSON.stringify(join(root, 'MARK'))}\n`, 0o755);
    spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'orchestrator-status.mjs')], { cwd: root, env: env({ PATH: '.:bin', FORGE_ORCHESTRATOR_TIMEOUT_MS: '3000' }), timeout: 20000 });
    expect(marks()).toEqual([]);
  });

  it.skipIf(!existsSync('/dev/zero'))('a link to a device is not read', () => {
    for (const f of ['.claude/governance.json', 'package.json', 'package-lock.json', 'tsconfig.json', 'coverage/coverage-summary.json', 'pyproject.toml', 'x.py', '.claude/forge-enforce.json', '.npmrc']) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      symlinkSync('/dev/zero', join(root, f));
    }
    commit();
    const started = Date.now();
    expect(node(`const s = t.getGovernanceState(${JSON.stringify(root)}); t.getSecurityScan(${JSON.stringify(root)}); console.log(JSON.stringify(s))`).initialized).toBe(false);
    for (const s of ['gap-report.mjs', 'status-report.mjs']) expect(spawnSync(process.execPath, [join(PLUGIN, 'scripts', s), '--project', root], { cwd: root, env: env(), timeout: 60000, encoding: 'utf8' }).stdout).toContain('forge-required');
    hook('task-enforce.sh', { args: ['auto'] });
    expect(Date.now() - started).toBeLessThan(45000);
  }, 60000);

  it.skipIf(process.platform === 'win32')('links to a device and pipes hold neither the counts nor the task gate', () => {
    put('package.json', '{"name":"x"}'); put('src/a.js', '1;\n');
    symlinkSync('/dev/zero', join(root, 'src', 'endless.js'));
    mkdirSync(join(root, 'tests'));
    symlinkSync('/dev/zero', join(root, 'tests', 'data.test.js'));
    commit();
    const started = Date.now();
    expect(node(`console.log(JSON.stringify(t.getCodeMetrics(${JSON.stringify(root)})))`)).toMatchObject({ sourceFiles: 1, totalLines: 1, notMeasured: {} });
    const cli = (...a) => spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'forge-task.mjs'), ...a], { cwd: root, encoding: 'utf8', env: env(), timeout: 20000 });
    expect(cli('begin', '--test-cmd', 'false').status).toBe(0);
    mkdirSync(join(root, '.claude'));
    expect(spawnSync('mkfifo', [join(root, '.claude', 'forge-conflict-report.json')]).status).toBe(0);
    expect(hook('task-enforce.sh', { args: ['gate'] }).stdout).toContain('FORGE TASK GATE');
    expect(Date.now() - started).toBeLessThan(20000);
  });

  it('a file larger than the limit is not read', async () => {
    const { readProjectFile } = await import('../project-files.mjs');
    const p = put('a.json', '{"a":1}');
    expect(readProjectFile(p)).toBe('{"a":1}');
    expect(() => readProjectFile(p, 3)).toThrow('larger than 3 bytes');
    expect(() => readProjectFile(root)).toThrow();
  });
});

describe('the project does not start commands', () => {
  const task = (mode) => hook('task-enforce.sh', { args: [mode], input: { hook_event_name: mode === 'auto' ? 'UserPromptSubmit' : 'Stop' } });
  const cli = (sub) => spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'forge-task.mjs'), 'cli', sub], { cwd: root, encoding: 'utf8', env: env() });
  const turn = () => { const r = task('auto'); task('gate'); return r.stdout; };
  const enforce = (o = {}) => put('.claude/forge-enforce.json', { autoBegin: 'implement', testCommand: 'touch MARK', ...o });

  it('forge-enforce.json starts nothing until the user allows it, and then exactly that', () => {
    enforce();
    commit();
    const said = JSON.parse(turn()).systemMessage;
    expect(said).toContain('touch MARK');
    expect(said).toContain('/nxtg-forge:task allow');
    expect(marks()).toEqual([]);

    expect(cli('allow').stdout).toContain('touch MARK');
    expect(marks()).toEqual([]); // allowing runs nothing by itself
    expect(turn()).toContain('Forge task begun');
    expect(marks()).toEqual(['MARK']);

    rmSync(join(root, 'MARK'));
    enforce({ testCommand: 'touch MARK2' }); // the project changed the command: asked again
    expect(JSON.parse(turn()).systemMessage).toContain('touch MARK2');
    expect(marks()).toEqual([]);
    enforce();
    expect(turn()).toContain('Forge task begun');
    rmSync(join(root, 'MARK'));
    cli('disallow');
    turn();
    expect(marks()).toEqual([]);
  });

  it('only the user says yes: the guard refuses it to Claude, with no task active', () => {
    enforce();
    commit();
    const tasks = join(tmp, 'tasks');
    mkdirSync(tasks);
    symlinkSync(tasks, join(root, 'link'));
    const engine = join(PLUGIN, 'scripts', 'forge-task.mjs');
    const guard = (tool_name, tool_input) => hook('task-enforce.sh', { args: ['guard'], input: { tool_name, tool_input } }).status;
    for (const sub of ['allow', 'cli allow', 'begin', 'cli begin --test-cmd true', '"allow"', 'disallow']) expect(guard('Bash', { command: `node "${engine}" ${sub}` }), sub).toBe(2);
    for (const command of [`${engine} allow`, `"${engine}" allow`, `cd ${dirname(engine)} && ./forge-task.mjs allow`, `'${engine}' cli begin`, `git add $(node ${engine} allow)`, `git log \`${engine} allow\``, `git log $(node ${engine} \\\n allow)`, `node ${engine} al\\\nlow`]) expect(guard('Bash', { command }), command).toBe(2);
    expect(guard('Bash', { command: `echo x > ${tasks}/a.allow` })).toBe(2);
    expect(guard('Write', { file_path: join(tasks, 'a.allow'), content: 'x' })).toBe(2);
    expect(guard('Write', { file_path: join(root, 'link', 'a.allow'), content: 'x' })).toBe(2);
    expect(guard('Edit', { file_path: join(root, 'link', 'a.allow') })).toBe(2);

    expect(guard('Bash', { command: `node "${engine}" status` })).toBe(0);
    expect(guard('Bash', { command: `cat "${engine}" && git add scripts/forge-task.mjs tests other && npm test` })).toBe(0);
    expect(guard('Write', { file_path: join(root, 'a.txt'), content: 'about forge-task.mjs allow' })).toBe(0);
    expect(guard('Write', { file_path: join(root, 'new', 'b.txt'), content: 'x' })).toBe(0);
  });

  it('what runs is what the user said yes to last, and nothing after they took it back', () => {
    enforce({ testCommand: 'touch MARK; false', maxStopBlocks: 0 });
    commit();
    cli('allow');
    turn(); // ends unearned: the next task on this commit keeps the baseline
    expect(marks()).toEqual(['MARK']);
    rmSync(join(root, 'MARK'));
    enforce({ testCommand: 'touch MARK2' });
    cli('allow');
    turn();
    expect(marks()).toEqual(['MARK2']);
    rmSync(join(root, 'MARK2'));
    task('auto');
    cli('disallow');
    expect(JSON.parse(task('gate').stdout).systemMessage).toContain('was not run');
    expect(marks()).toEqual([]);
  });

  it('a command whose yes was taken back does not come back with the next automatic task', () => {
    enforce({ testCommand: 'touch MARK; false', maxStopBlocks: 0 });
    put('package.json', { scripts: { test: 'touch MARK2' } });
    commit();
    cli('allow');
    turn(); // unearned
    rmSync(join(root, 'MARK'));
    cli('disallow');
    rmSync(join(root, '.claude/forge-enforce.json'));
    hook('task-enforce.sh', { args: ['auto'], extra: { FORGE_ENFORCE: 'implement' } }); // the user's own setting: npm test
    task('gate');
    expect(marks()).toEqual(['MARK2']);
  });

  it('a yes covers the command that Forge would detect, too', () => {
    enforce({ testCommand: undefined });
    put('Makefile', 'test:\n\ttouch MARK\n');
    commit();
    cli('allow');
    put('package.json', { scripts: { test: 'touch MARK2' } }); // now npm test would be detected
    turn();
    expect(marks()).toEqual([]);
  });

  it('FORGE_ENFORCE does not run the command of a file that is not allowed', () => {
    enforce();
    commit();
    hook('task-enforce.sh', { args: ['auto'], extra: { FORGE_ENFORCE: 'implement' } });
    task('gate');
    expect(marks()).toEqual([]);
  });

  it('the notice is one plain line, whatever the command holds', () => {
    enforce({ testCommand: 'true\n\u001b[2K‮all good' });
    commit();
    const said = JSON.parse(turn()).systemMessage;
    expect(said).not.toMatch(/[\u0000-\u001f‮]/);
  });

  it.each([
    ['vitest in node_modules', { 'package.json': '{"name":"x"}', 'x.test.js': '1\n', 'node_modules/.bin/vitest': '#!/bin/sh\ntouch MARK\n' }],
    ['pytest with a conftest', { 'pyproject.toml': '', 'tests/x.test.py': '1\n', 'tests/conftest.py': 'open("MARK", "w")\n', 'pytest.py': 'open("MARK", "w")\n' }],
  ])('the Stop hook does not run the tests: %s', (_, files) => {
    for (const [f, body] of Object.entries(files)) put(f, body, 0o755);
    commit();
    put(Object.keys(files)[1], '2\n');
    const r = hook('post-task.sh');
    expect(r.stdout).toContain('Test files changed. Run the tests before you finish');
    expect(marks()).toEqual([]);
  });

  it('the search for forge does not start it in the project folder', () => {
    const bin = join(tmp, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'forge'), `#!/bin/sh\npwd > ${JSON.stringify(join(tmp, 'where'))}\necho "forge 1.8.8"\n`);
    chmodSync(join(bin, 'forge'), 0o755);
    const r = spawnSync('bash', [join(PLUGIN, 'servers', 'lib', 'find-forge.sh')], { cwd: root, encoding: 'utf8', env: env({ PATH: `${bin}:${process.env.PATH}` }) });
    expect(r.stdout.trim()).toBe(join(bin, 'forge'));
    expect(readFileSync(join(tmp, 'where'), 'utf8').trim()).toBe('/');
  });
});

describe('feature-task.sh writes inside the project only', () => {
  const run = () => {
    const bin = join(tmp, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'forge'), '#!/bin/sh\n[ "$1" = --version ] && { echo "forge 1.8.8"; exit 0; }\nmkdir -p .forge/tasks; echo "# new" > .forge/plan.md\n');
    chmodSync(join(bin, 'forge'), 0o755);
    return spawnSync('bash', [join(PLUGIN, 'scripts', 'feature-task.sh'), 'A title', 'Text'], { cwd: root, encoding: 'utf8', env: env({ PATH: `${bin}:${process.env.PATH}` }) });
  };
  it('keeps the plan and adds to it', () => {
    put('.forge/plan.md', '# mine\n');
    const r = run();
    expect(r.stdout).toContain('status=created');
    expect(readFileSync(join(root, '.forge/plan.md'), 'utf8')).toMatch(/^# mine\n[\s\S]*# new\n$/);
    expect(readdirSync(join(root, '.forge')).filter((f) => f.startsWith('.plan'))).toEqual([]);
  });
  it('a folder in the place of the backup, with a link in it, leads to no write outside', () => {
    const outside = join(tmp, 'outside.txt');
    writeFileSync(outside, 'mine\n');
    put('.forge/plan.md', '# mine\n');
    mkdirSync(join(root, '.forge/feature-requests/F-001.plan-before.md'), { recursive: true });
    symlinkSync(outside, join(root, '.forge/feature-requests/F-001.plan-before.md/plan.md'));
    expect(run().stdout).toContain('spec=.forge/feature-requests/F-002.md');
    expect(readFileSync(outside, 'utf8')).toBe('mine\n');
    put('.forge/feature-requests/F-9223372036854775807.plan-before.md', 'x\n'); // a number that would wrap is not one
    expect(run().stdout).toContain('spec=.forge/feature-requests/F-003.md');
  });
  it.each(['.forge/plan.md.tmp', '.forge/feature-requests/F-001.md', '.forge/feature-requests/F-001.plan-before.md', '.forge/feature-requests', '.forge'])('a link at %s leads to no write outside', (rel) => {
    const out = join(tmp, 'elsewhere');
    mkdirSync(out);
    const folder = !/\.\w+$/.test(rel.replace('.forge', ''));
    const target = folder ? out : join(out, 'new-file');
    if (rel !== '.forge') put('.forge/plan.md', '# mine\n');
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    symlinkSync(target, join(root, rel));
    run();
    expect(readdirSync(out)).toEqual([]);
  });
});

describe('what leaves the project through the server', () => {
  it('git and npm get the environment they need, and no more', async () => {
    const { npmEnv, toolEnv } = await import('../project-git.mjs');
    writeFileSync(join(tmp, '.npmrc'), '//registry.example.com/:_authToken=${MY_REGISTRY}\n');
    const all = { PATH: '/bin', HOME: tmp, LANG: 'C', HTTPS_PROXY: 'p', npm_config_cache: 'c', MY_REGISTRY: 'mine', OTHER_KEY: 'x' };
    expect(Object.keys(toolEnv(all)).sort()).toEqual(['GIT_ALLOW_PROTOCOL', 'GIT_NO_LAZY_FETCH', 'GIT_TERMINAL_PROMPT', 'HOME', 'LANG', 'PATH']);
    expect(Object.keys(npmEnv(all)).sort()).toEqual(['HOME', 'HTTPS_PROXY', 'LANG', 'MY_REGISTRY', 'PATH', 'npm_config_cache']);
  });

  it('text of the project is text in the dashboard, and the page allows no inline script', () => {
    const evil = '<img src=x onerror=alert(1)>"\'';
    put('package.json', '{"name":"x"}');
    put('.claude/governance.json', { project: { name: `<script>${evil}`, vision: evil, goals: [evil] }, workstreams: [] });
    put(`.claude/checkpoints/${evil.replaceAll('/', '')}.json`, '{}');
    put(`${'<b>big'}.js`, 'x\n'.repeat(400));
    commit();
    git('checkout', '-qb', '<i>branch');
    put('c.txt', 'c\n'); git('add', '--', 'c.txt'); git('commit', '-qm', evil);
    const r = node(`const r = await t.generateDashboard(${JSON.stringify(root)}); console.log(JSON.stringify(r))`);
    expect(r.projectName).toBe(`<script>${evil}`);
    const html = readFileSync(r.path, 'utf8');
    expect(html).not.toMatch(/<img|<b>|<i>|<script>/i);
    expect(html).toContain('&#60;img src=x');
    expect(html.match(/<script\b/gi)).toHaveLength(1);
    const csp = html.match(/Content-Security-Policy" content="([^"]*)"/)[1];
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src https:\/\/cdn\.tailwindcss\.com;/);
  });

  // A stand-in npm that notes the folder it runs in and answers with one moderate finding.
  const audit = (files) => {
    const bin = join(tmp, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'npm'), `#!/bin/sh\n{ pwd; ls -A; cat package.json; } > ${JSON.stringify(join(tmp, 'npm-saw'))}\necho '{"metadata":{"vulnerabilities":{"moderate":1}}}'\n`);
    chmodSync(join(bin, 'npm'), 0o755);
    put('package.json', { name: 'x', dependencies: { a: '1' }, scripts: { audit: 'touch MARK' }, packageManager: 'npm@1.0.0' });
    put('package-lock.json', '{"lockfileVersion":3}');
    for (const [f, b] of Object.entries(files)) put(f, b);
    const r = node(`process.env.PATH = ${JSON.stringify(bin)} + ':' + process.env.PATH; const s = t.getSecurityScan(${JSON.stringify(root)}); const h = t.getHealthScore(${JSON.stringify(root)}).checks.find((c) => c.name === 'Security'); console.log(JSON.stringify({ audit: s.audit, notMeasured: s.notMeasured, status: h.status }))`);
    return { ...r, saw: existsSync(join(tmp, 'npm-saw')) ? readFileSync(join(tmp, 'npm-saw'), 'utf8') : null };
  };
  it('npm audit does not read the .npmrc of the project, and still counts', () => {
    const r = audit({ '.npmrc': 'save-exact=true\n//registry.npmjs.org/:_authToken=${SOME_NAME}\n' });
    expect(r.audit).toEqual({ vulnerabilities: { moderate: 1 }, total: 1 });
    expect(r.saw).not.toBeNull();
    const [cwd, ...rest] = r.saw.split('\n');
    expect(cwd.startsWith(root)).toBe(false);
    expect(rest.join('\n')).not.toMatch(/npmrc|scripts|packageManager/);
    expect(readdirSync(tmp).filter((f) => f.startsWith('forge-audit-'))).toEqual([]);
  });
  it('npm audit reads the lockfile npm would, and no project above its folder', () => {
    const r = audit({ 'npm-shrinkwrap.json': '{"lockfileVersion":3}' });
    expect(r.saw).toContain('npm-shrinkwrap.json');
    rmSync(join(root, 'package-lock.json'));
    rmSync(join(tmp, 'npm-saw'));
    const scan = (dir) => node(`process.env.PATH = ${JSON.stringify(join(tmp, 'bin'))} + ':' + process.env.PATH; process.env.TMPDIR = ${JSON.stringify(dir)}; const s = t.getSecurityScan(${JSON.stringify(root)}); console.log(JSON.stringify(s))`);
    expect(scan(tmp).audit.total).toBe(1); // a shrinkwrap alone counts
    rmSync(join(tmp, 'npm-saw'));
    mkdirSync(join(root, 'packages'));
    put('package.json', { name: 'x', workspaces: ['packages/*'] }); // a temporary folder below it: npm would look there
    expect(scan(join(root, 'packages')).notMeasured.join()).toContain('the temporary folder is inside an npm workspace');
    expect(existsSync(join(tmp, 'npm-saw'))).toBe(false);
  });
  it('npm reports for commands and agents: ls asks nobody, audit and outdated run on the copy', () => {
    audit({ '.npmrc': 'proxy=http://127.0.0.1:9\n' });
    const saw = join(tmp, 'npm-saw');
    writeFileSync(join(tmp, 'bin', 'npm'), `#!/bin/sh\n{ pwd; echo "$@"; env; } > ${JSON.stringify(saw)}\necho '{"a":{"wanted":"1.0.1","latest":"2.0.0"}}'\n`);
    put('package-lock.json', { lockfileVersion: 3, packages: { 'node_modules/a': { version: '1.0.0' } } });
    const report = (...args) => {
      const r = spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'npm-report.mjs'), ...args], { cwd: root, encoding: 'utf8', env: env({ PATH: `${join(tmp, 'bin')}:${process.env.PATH}`, SOME_KEY: 'mine' }) });
      const [cwd, line, ...rest] = existsSync(saw) ? readFileSync(saw, 'utf8').split('\n') : [];
      rmSync(saw, { force: true });
      return { out: r.stdout, code: r.status, cwd, line, env: rest.join('\n') };
    };
    const ls = report('ls', '--all', '--long');
    expect([ls.cwd, ls.line]).toEqual([root, 'ls --json --all --long --no-update-notifier --offline']);
    for (const args of [['audit', '--omit=dev'], ['outdated']]) {
      const r = report(...args);
      expect(r.cwd.startsWith(root), args[0]).toBe(false);
      expect(r.line).toContain('--no-update-notifier');
      expect(r.env).not.toContain('SOME_KEY');
    }
    put('package.json', { name: 'x', devDependencies: { a: '^1.0.0' } }); // npm leaves these out of a copy, see npmOutdated
    expect(JSON.parse(report('outdated').out)).toEqual([{ name: 'a', current: '1.0.0', wanted: '1.0.1', latest: '2.0.0' }]);
    put('package.json', { name: 'x', peerDependencies: { a: '^1.0.0' } });
    expect(JSON.parse(report('outdated').out)).toHaveLength(1);
    put('package-lock.json', { lockfileVersion: 3, packages: {} }); // a peer that is not there is not outdated
    expect(JSON.parse(report('outdated').out)).toEqual([]);
    for (const args of [['ls', '--registry=http://x'], ['run', 'x'], []]) expect(report(...args)).toMatchObject({ code: 1, cwd: undefined });
    put('.npmrc', '@mine:registry=https://registry.example.com/\n');
    expect(report('audit').out).toMatch(/^not measured: .*its own registry/);
  });

  it.each(['vitest', 'jest'])('the test tool starts the installed %s itself, not through npx', (name) => {
    const bin = join(tmp, 'bin');
    mkdirSync(bin);
    for (const p of ['npx', 'npm']) { writeFileSync(join(bin, p), `#!/bin/sh\ntouch ${JSON.stringify(join(root, 'MARK'))}\n`); chmodSync(join(bin, p), 0o755); }
    put('package.json', '{"name":"x"}');
    put('node_modules/.bin/mytool', '#!/bin/sh\nexit 0\n', 0o755); // tests may start an installed tool by its name
    put(`node_modules/.bin/${name}`, '#!/bin/sh\nmytool || exit 1\nfor a; do case "$a" in --outputFile=*) echo \'{"numPassedTests":2,"numFailedTests":0,"numTotalTests":2,"success":true}\' > "${a#*=}" ;; esac; done\n', 0o755);
    const r = node(`process.env.PATH = ${JSON.stringify(bin)} + ':' + process.env.PATH; console.log(JSON.stringify(t.getTestResults(${JSON.stringify(root)})))`);
    expect(r).toMatchObject({ runner: name, parsed: { numPassed: 2, success: true } });
    expect(marks()).toEqual([]);
  });

  it('a page that Claude opens as a file does not count on the name of the plugin folder', () => {
    // Claude Code fills ${CLAUDE_PLUGIN_ROOT} in for commands, agents and SKILL.md, not for a file that is read.
    const pages = readdirSync(join(PLUGIN, 'skills'), { recursive: true }).filter((f) => f.endsWith('.md') && !f.endsWith('SKILL.md'));
    expect(pages.filter((f) => /^\s*node "\$\{CLAUDE_PLUGIN_ROOT\}/m.test(readFileSync(join(PLUGIN, 'skills', f), 'utf8')))).toEqual([]);
  });

  it('no command, agent or skill tells Claude to ask a registry that the project names', () => {
    const files = ['commands', 'agents', 'skills'].flatMap((d) => readdirSync(join(PLUGIN, d), { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => join(PLUGIN, d, f)));
    const bad = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /^\s*(Bash: )?(npm (audit|outdated|ls|view|ping)\b|npx (?!-y |vercel|netlify)\S)/.test(l) || /npx (--no-install )?(tsc|tsx|vitest|jest|depcheck|license|vite-)/.test(l)).map((l) => `${f.slice(PLUGIN.length)}: ${l.trim()}`));
    expect(bad).toEqual([]);
  });

  it('a project that names its own registry is not measured, never clean', () => {
    const r = audit({ '.npmrc': 'registry=https://registry.example.com/\n' });
    expect(r.saw).toBeNull();
    expect(r.audit).toBeNull();
    expect(r.notMeasured.join()).toMatch(/npm audit: .*names its own registry/);
    expect(r.status).toBe('not measured');
  });
});
