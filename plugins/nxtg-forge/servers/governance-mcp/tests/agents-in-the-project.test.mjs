// The agents of Forge work in the user's project: a run can be dropped in one step and takes nothing of the user with it,
// and agents that work at the same time do not write over each other's files.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'), SCRIPT = join(PLUGIN, 'scripts', 'run-undo.mjs');
let tmp, n = 0;
beforeAll(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'in-project-'))); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** A project with work that is committed, staged, unsaved and new. */
function project({ git = true } = {}) {
  const top = join(tmp, `p ${n++}`); mkdirSync(top);
  const at = (f) => join(top, f), put = (f, t) => { mkdirSync(dirname(at(f)), { recursive: true }); writeFileSync(at(f), t); };
  const g = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: top, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout; };
  put('src/a.js', 'one\r\ntwo\n'); put('src/b.js', 'b\n'); put('run.sh', '#!/bin/sh\n'); chmodSync(at('run.sh'), 0o755); put('.gitignore', 'dist/\n.env\n'); put('.env', 'A=1\n'); put('dist/old.js', 'old\n'); symlinkSync('src/a.js', at('link'));
  if (git) { g('init', '-q'); g('add', '.'); g('commit', '-qm', 'x'); }
  put('src/b.js', 'b, not saved in git\n'); put('new of mine.txt', 'mine\n'); put('staged.js', 'staged\n'); mkdirSync(at('empty/inner'), { recursive: true });
  if (git) g('add', 'staged.js');
  /** Every file, folder and link with content and rights, and what git says. */
  const sum = () => {
    const out = [], walk = (d) => { for (const e of readdirSync(join(top, d)).sort()) { const f = d ? `${d}/${e}` : e, s = lstatSync(at(f)); if (f === '.git') continue; out.push(`${f} ${(s.mode & 0o7777).toString(8)} ${s.isSymbolicLink() ? readlinkSync(at(f)) : s.isFile() ? createHash('sha256').update(readFileSync(at(f))).digest('hex') : ''}`); if (s.isDirectory()) walk(f); } };
    walk(''); return [...out, git ? g('status', '--porcelain') + g('ls-files', '-s') : ''].join('\n');
  };
  const run = (...a) => { const r = spawnSync(process.execPath, [SCRIPT, ...a], { cwd: top, encoding: 'utf8', timeout: 60000 }); expect(r.stderr).toBe(''); return { rc: r.status, out: r.stdout }; };
  const begin = () => /^RUN (\w+): a picture of \d+ files is kept \([\d.]+ MB/.exec(run('begin').out)[1];
  return { top, at, put, g, sum, run, begin };
}

describe('dropping a whole run in one step', () => {
  it('everything the run made, changed, deleted or staged goes; everything from before is as it was', () => {
    const p = project(), before = p.sum(), id = p.begin(); expect(p.sum()).toBe(before);
    p.put('src/a.js', 'all new\n'); p.put('src/b.js', 'over the unsaved work\n'); rmSync(p.at('new of mine.txt')); p.put('lib/deep/c.js', 'c\n'); p.put('src/a.test.js', 't\n'); chmodSync(p.at('run.sh'), 0o644);
    rmSync(p.at('link')); p.put('link/in', 'a folder now\n'); rmSync(p.at('empty'), { recursive: true }); rmSync(p.at('staged.js')); p.g('add', '-A');
    const end = p.run('end', id).out; for (const f of ['src/a.js', 'src/b.js', 'lib/deep/c.js', 'new of mine.txt', 'run.sh', 'link']) expect(end).toContain(`  ${f}\n`);
    const shown = p.run('show').out; expect(shown).toContain('lib/deep/c.js'); expect(existsSync(p.at('lib/deep/c.js'))).toBe(true);
    const r = p.run('undo'); expect(r.rc).toBe(0); expect(r.out).toContain('are as they were before the run'); expect(p.sum()).toBe(before);
    const away = /A copy of what was dropped: (.*)/.exec(r.out)[1]; expect(dirname(away)).toBe(p.at('.git/forge-undo')); expect(readFileSync(join(away, 'lib/deep/c.js'), 'utf8')).toBe('c\n');
    expect(p.run('undo')).toMatchObject({ rc: 3, out: expect.stringContaining('no run to undo') }); expect(p.sum()).toBe(before);
  });
  it('from a folder inside the project it is the same', () => {
    const p = project(), before = p.sum(), id = p.begin(); p.put('src/a.js', 'x'); p.put('other.js', 'x'); p.run('end', id);
    const r = spawnSync(process.execPath, [SCRIPT, 'undo'], { cwd: p.at('src'), encoding: 'utf8' }); expect(r.status).toBe(0); expect(p.sum()).toBe(before);
  });
  it('what the user changed after the run stays, and is named', () => {
    const p = project(), id = p.begin(); p.put('src/a.js', 'run\n'); p.put('made.js', 'run\n'); p.put('dir/made.js', 'run\n'); p.run('end', id);
    p.put('made.js', 'run\nand me\n'); p.put('later.js', 'me\n'); p.put('dir/mine.js', 'me\n');
    const { out } = p.run('undo'); expect(out).toMatch(/left as they are:\n {2}made\.js\n/);
    expect(readFileSync(p.at('made.js'), 'utf8')).toBe('run\nand me\n'); expect(readFileSync(p.at('later.js'), 'utf8')).toBe('me\n'); expect(readFileSync(p.at('src/a.js'), 'utf8')).toBe('one\r\ntwo\n'); expect(readdirSync(p.at('dir'))).toEqual(['mine.js']);
  });
  it('a file does not come back over something of the user', () => {
    const p = project(), id = p.begin(); rmSync(p.at('src/b.js')); p.put('src/b.js/x', 'run'); p.run('end', id); p.put('src/b.js/mine', 'me');
    const { rc, out } = p.run('undo'); expect(rc).toBe(0); expect(out).toMatch(/left as they are:\n {2}src\/b\.js/); expect(readFileSync(p.at('src/b.js/mine'), 'utf8')).toBe('me');
  });
  it('a run that never ended: it asks first, and --all puts all of it back', () => {
    const p = project(), before = p.sum(); p.begin(); p.put('src/a.js', 'half'); const half = p.sum();
    expect(p.run('undo')).toMatchObject({ rc: 3, out: expect.stringMatching(/never came to its end[\s\S]*src\/a\.js[\s\S]*undo --all/) }); expect(p.sum()).toBe(half);
    p.run('undo', '--all'); expect(p.sum()).toBe(before);
  });
  it('names what git ignores and a commit of the run, and leaves both', () => {
    const p = project(), id = p.begin(); p.put('made.js', 'x'); p.put('src/dist/x.js', 'built'); p.g('add', 'made.js'); p.g('commit', '-qm', 'by the run'); p.run('end', id);
    const { out } = p.run('undo'); expect(out).toMatch(/git ignores them[\s\S]*src\/dist\//); expect(out).toContain('new commits since the run began'); expect(existsSync(p.at('src/dist/x.js'))).toBe(true); expect(existsSync(p.at('made.js'))).toBe(false); expect(p.g('log', '--oneline').trim().split('\n')).toHaveLength(2);
  });
  it('a link is kept as a link, and nothing outside the project is read or written through one', () => {
    const p = project(), out = join(tmp, `out${n}`); mkdirSync(out); writeFileSync(join(out, 'a.js'), 'outside\n'); const before = p.sum(), id = p.begin();
    renameSync(p.at('src'), p.at('away')); symlinkSync(out, p.at('src')); p.run('end', id); expect(p.run('undo').rc).toBe(0);
    expect(readFileSync(join(out, 'a.js'), 'utf8')).toBe('outside\n'); expect(readdirSync(out)).toEqual(['a.js']); expect(p.sum()).toBe(before);
  });
  it('a picture that came with a foreign project does nothing outside it', () => {
    for (const bad of ['../evil', '.git/hooks/post-checkout', 'a/../../evil', '/tmp/evil-forge', 'x/.GIT/config']) {
      const p = project(), id = p.begin(), f = join(p.top, '.git/forge-undo/before.json'), d = JSON.parse(readFileSync(f, 'utf8')); p.run('end', id);
      d.files[bad] = { sha: Object.values(d.files).find((v) => v.sha).sha, mode: 0o755 }; writeFileSync(f, JSON.stringify(d));
      const before = p.sum(); expect(p.run('undo'), bad).toMatchObject({ rc: 3, out: expect.stringContaining('damaged') }); expect(p.sum()).toBe(before); expect(existsSync(join(p.top, bad))).toBe(false);
    }
  });
  it.each([
    ['the picture is a link to a folder outside', (store, out) => { renameSync(store, join(out, 'store')); symlinkSync(join(out, 'store'), store); }],
    ['its files are', (store, out) => { renameSync(join(store, 'files'), join(out, 'files')); symlinkSync(join(out, 'files'), join(store, 'files')); }],
    ['one of its files is', (store, out) => { const f = join(store, 'files', readdirSync(join(store, 'files'))[0]); for (const x of readdirSync(join(store, 'files'))) { rmSync(join(store, 'files', x)); symlinkSync(join(out, 'secret'), join(store, 'files', x)); } expect(lstatSync(f).isSymbolicLink()).toBe(true); }],
  ])('a foreign project where %s: nothing is read there, written there or changed', (_, plant) => {
    const p = project(), out = join(tmp, `foreign${n}`); mkdirSync(out); writeFileSync(join(out, 'secret'), 'not for the project\n');
    const id = p.begin(); p.put('src/a.js', 'x\n'); p.put('made.js', 'x\n'); p.run('end', id); plant(p.at('.git/forge-undo'), out);
    const before = p.sum(), list = () => spawnSync('find', [out], { encoding: 'utf8' }).stdout, was = list(); expect(p.run('undo')).toMatchObject({ rc: 3, out: expect.stringContaining('damaged') });
    expect(p.sum()).toBe(before); expect(list()).toBe(was);
  });
  it('a foreign project that brings a link for the copy of what goes: the copy does not go there', () => {
    const p = project(), out = join(tmp, `foreign${n}`), before = p.sum(), id = p.begin(); mkdirSync(join(out, 'src'), { recursive: true }); p.put('src/a.js', 'x\n'); p.put('src/made.js', 'x\n'); p.run('end', id);
    symlinkSync(out, p.at('.git/forge-undo/undone')); mkdirSync(p.at('.git/forge-undo/undone-1')); symlinkSync(join(out, 'src'), p.at('.git/forge-undo/undone-1/src'));
    expect(p.run('undo').rc).toBe(0); expect(p.sum()).toBe(before); expect(readdirSync(join(out, 'src'))).toEqual([]); expect(readdirSync(out)).toEqual(['src']);
  });
  it('starts no program that the project names', () => {
    const p = project(), ran = join(tmp, 'RAN'); for (const [k, v] of [['filter.x.clean', `touch '${ran}'`], ['core.fsmonitor', `touch '${ran}'`]]) p.g('config', k, v); p.put('.gitattributes', '* filter=x\n');
    mkdirSync(p.at('.git/hooks'), { recursive: true }); writeFileSync(p.at('.git/hooks/post-index-change'), `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 }); rmSync(ran, { force: true });
    const id = p.begin(); p.put('src/a.js', 'x'); p.run('end', id); p.run('undo'); expect(existsSync(ran)).toBe(false); expect(readFileSync(p.at('src/a.js'), 'utf8')).toBe('one\r\ntwo\n');
  });
  it('the picture is for the user alone, git does not see it, and only the last run is kept', () => {
    const p = project(), first = p.begin(), store = p.at('.git/forge-undo'); expect(statSync(store).mode & 0o777).toBe(0o700);
    for (const f of ['before.json', ...readdirSync(join(store, 'files')).map((x) => `files/${x}`)]) expect(statSync(join(store, f)).mode & 0o077).toBe(0);
    expect(p.g('status', '--porcelain')).not.toContain('forge'); p.begin(); expect(p.run('end', first)).toMatchObject({ rc: 3, out: expect.stringContaining('no picture') });
  });
  it('a project without git, or with nothing committed', () => {
    const p = project({ git: false }), r = p.run('begin'); expect(r.rc).toBe(3); expect(r.out).toContain('not in git'); expect(r.out).not.toContain('RUN');
    p.g('init', '-q'); const before = p.sum(), id = p.begin(); p.put('src/a.js', 'x'); p.g('add', '.'); p.run('end', id); expect(p.run('undo').rc).toBe(0); expect(p.sum()).toBe(before); expect(p.g('ls-files')).toBe('');
  });
  it('the picture goes after 7 days', () => {
    const p = project(), store = p.at('.git/forge-undo'), hook = () => spawnSync('/bin/bash', [join(PLUGIN, 'hooks', 'scripts', 'pre-task.sh')], { cwd: p.top, input: '{}', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmp, CLAUDE_PROJECT_DIR: p.top } });
    p.begin(); const age = (days) => { const t = Date.now() / 1000 - days * 86400; utimesSync(store, t, t); };
    age(6); expect(hook().status).toBe(0); expect(existsSync(store)).toBe(true); age(8); expect(hook().status).toBe(0); expect(existsSync(store)).toBe(false); expect(existsSync(p.at('src/a.js'))).toBe(true);
  });
});

describe('agents that work at the same time', () => {
  const env = () => ({ PATH: process.env.PATH, HOME: tmp, FORGE_WRITES_STATE_DIR: join(tmp, 'writes') });
  const call = (agent, tool, file, session = 's1') => spawnSync('/bin/bash', [join(PLUGIN, 'hooks', 'scripts', 'agent-writes.sh')], { input: JSON.stringify({ session_id: session, cwd: tmp, ...(agent ? { agent_id: agent, agent_type: 'x' } : {}), tool_name: tool, tool_input: { [tool === 'NotebookEdit' ? 'notebook_path' : 'file_path']: file, content: '"agent_id": "zz"' } }), encoding: 'utf8', env: env() });
  it('the second agent may not write a whole file of the first one; an edit, its own files and other sessions are free', () => {
    const f = join(tmp, "it's a $(file).js"); expect(call('a', 'Write', f).status).toBe(0); writeFileSync(f, 'a');
    const no = call('b', 'Write', f); expect(no.status).toBe(2); expect(no.stderr).toContain('change it with Edit');
    expect(call('a', 'Write', f).status).toBe(0); expect(call('b', 'Write', join(tmp, 'b.js')).status).toBe(0); expect(call('b', 'Write', f, 's2').status).toBe(0); expect(call(null, 'Write', f).status).toBe(0);
    expect(call('b', 'Edit', f).status).toBe(0); expect(call('a', 'Write', f).status).toBe(2); expect(call('b', 'Write', f).status).toBe(0);
  });
  it('a notebook, and a path that is given from the project folder', () => {
    expect(call('a', 'NotebookEdit', join(tmp, 'n.ipynb')).status).toBe(0); writeFileSync(join(tmp, 'n.ipynb'), '{}'); expect(call('b', 'Write', 'n.ipynb').status).toBe(2);
  });
  it('a mark without a file does not hold for ever', () => {
    const f = join(tmp, 'never.js'); call('a', 'Write', f); expect(call('b', 'Write', f).status).toBe(2);
    const dir = join(tmp, 'writes', 's1'), old = Date.now() / 1000 - 300; for (const m of readdirSync(dir)) utimesSync(join(dir, m), old, old); expect(call('b', 'Write', f).status).toBe(0); expect(call('a', 'Write', f).status).toBe(2);
  });
  it('of many that create the same file at the same moment, one gets it', () => {
    const one = JSON.stringify({ session_id: 's3', cwd: tmp, tool_name: 'Write', tool_input: { file_path: join(tmp, 'race.js') } });
    const r = spawnSync('/bin/bash', ['-c', 'for i in $(seq 12); do (printf "%s" "$IN" | sed "s/{/{\\"agent_id\\":\\"a$i\\",/" | bash "$HOOK" 2>/dev/null; echo $?) & done; wait'], { encoding: 'utf8', env: { ...env(), IN: one, HOOK: join(PLUGIN, 'hooks', 'scripts', 'agent-writes.sh') } });
    expect(r.stdout.trim().split('\n').sort()).toEqual(['0', ...Array(11).fill('2')]);
  });
});

describe('the texts', () => {
  const text = (...f) => readFileSync(join(PLUGIN, ...f), 'utf8');
  it('no agent of Forge works in a copy of its own', () => { for (const f of readdirSync(join(PLUGIN, 'agents'))) expect(text('agents', f), f).not.toMatch(/^isolation:/m); });
  it('the feature command takes the picture before it writes, says when it cannot, and ends the run', () => {
    const t = text('commands', 'feature.md'), begin = t.indexOf('run-undo.mjs" begin'); expect(begin).toBeGreaterThan(0); expect(begin).toBeLessThan(t.indexOf('## Step 3: Generate')); expect(begin).toBeLessThan(t.indexOf('mkdir -p .claude/plans'));
    expect(t.slice(begin, t.indexOf('## Step 3: Generate'))).toContain('tell the user that now'); expect(t.indexOf('run-undo.mjs" end <id>', t.indexOf('## Step 6'))).toBeGreaterThan(0); expect(t).toContain('/nxtg-forge:restore last-run');
    expect(t.match(/\{the whole text of the spec\}/g)).toHaveLength(2); // the file may not be there
    const r = text('commands', 'restore.md'); expect(r).toContain('run-undo.mjs" undo'); expect(r).toContain('disable-model-invocation: true'); expect(r).toContain('Never use `git reset`');
  });
  it('no page promises a branch of its own', () => {
    for (const f of ['agents/builder.md', 'agents/testing.md', 'GLOSSARY.md', 'commands/feature.md']) expect(readFileSync(join(PLUGIN, '..', '..', 'docs', f), 'utf8'), f).not.toMatch(/uses worktree isolation|trivially discardable|separate branch|separate git worktree/);
  });
});
