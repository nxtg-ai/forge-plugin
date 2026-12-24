// The guards leave test files alone. What counts is where a file really lies in the project, not where the project lies.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'hooks', 'scripts');
const INPUT = {
  'secret-shield': (f) => ({ tool_name: 'Read', tool_input: { file_path: f } }),
  'injection-guard': (f) => ({ tool_name: 'Write', tool_input: { file_path: f, content: 'const x = eval(input);' } }),
  'sql-guard': (f) => ({ tool_name: 'Write', tool_input: { file_path: f, content: 'const q = "SELECT * FROM users WHERE id = " + id;' } }),
};
const FILE = { 'secret-shield': '.env', 'injection-guard': 'a.js', 'sql-guard': 'a.js' };
const OWN = { 'secret-shield': ['test', 'tests', '__tests__', 'fixtures', 'testdata'], 'injection-guard': ['test', 'tests', '__tests__', 'fixtures'], 'sql-guard': ['test', 'tests', '__tests__', 'fixtures', 'migrations', 'seeds'] };
const ABOVE = ['test', 'tests', '__tests__', 'fixtures', 'testdata', 'migrations', 'seeds', 'my.test.app', 'x.spec.d', 'a [b] * c/tests'];
/** The exit code of a guard: 2 denies. */
const run = (guard, file, { project = '', cwd = project, from = '/' } = {}) => spawnSync('bash', [join(HOOKS, `security-${guard}.sh`)], {
  input: JSON.stringify({ session_id: 's', ...(cwd ? { cwd } : {}), hook_event_name: 'PreToolUse', ...INPUT[guard](file) }), encoding: 'utf8', timeout: 10000, cwd: from,
  env: { PATH: process.env.PATH, HOME: '/nonexistent', ...(project ? { CLAUDE_PROJECT_DIR: project } : {}) },
}).status;

let tmp;
beforeAll(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'guards-'))); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const folder = (...p) => { const d = join(tmp, ...p); mkdirSync(d, { recursive: true }); return d; };

describe.each(Object.keys(INPUT))('%s', (guard) => {
  const name = FILE[guard];

  it.each(ABOVE)('a project below %s is guarded, and its own test folders are left alone', (above) => {
    const project = folder('above', above, 'app');
    for (const f of [name, `src/${name}`]) {
      expect(run(guard, `${project}/${f}`, { project }), f).toBe(2);
      expect(run(guard, `${project}/${f}`, { project: '', cwd: project }), `${f}, the folder from the input`).toBe(2);
      expect(run(guard, `${project}/${f}`, { project: `${project}/` }), `${f}, a slash at the end`).toBe(2);
    }
    // Once with folders that are there, once with folders that the call would make.
    for (const d of OWN[guard]) for (const f of [`${d}/${name}`, `src/${d}/deep/${name}`]) {
      expect(run(guard, `${project}/${f}`, { project }), f).toBe(0);
      mkdirSync(dirname(join(project, f)), { recursive: true });
      expect(run(guard, `${project}/${f}`, { project }), `${f}, there`).toBe(0);
    }
  });

  it('a file outside the project is no test file, whatever its folder', () => {
    const project = folder('one', 'app');
    for (const f of [`${folder('one', 'tests', 'other')}/${name}`, `${folder('one', 'app-two', 'tests')}/${name}`, `C:/w/tests/${name}`]) expect(run(guard, f, { project }), f).toBe(2);
  });

  it('a path that goes back with ".." is no test file', () => {
    const project = folder('back', 'app'); folder('back', 'app', 'tests');
    for (const f of [`${project}/tests/../${name}`, `x/tests/../../${name}`, `../tests/${name}`]) expect(run(guard, f, { project }), f).toBe(2);
  });

  it('a link in a test folder does not open what lies elsewhere', () => {
    const project = folder('links', guard, 'app'), away = folder('links', guard, 'away');
    folder('links', guard, 'app', 'tests'); writeFileSync(join(project, name), 'x\n');
    symlinkSync(away, join(project, 'tests', 'x'));
    symlinkSync(project, join(project, 'tests', 'up'));
    symlinkSync(join(project, name), join(project, 'tests', name));
    symlinkSync(join(tmp, 'nowhere'), join(project, 'tests', 'gone'));
    for (const f of [`tests/x/${name}`, `tests/x/new/${name}`, `tests/up/${name}`, `tests/${name}`, `tests/gone/${name}`]) expect(run(guard, `${project}/${f}`, { project }), f).toBe(2);
  });

  it('a project folder that is reached through a link', () => {
    // The link stands in a folder named tests, so a guard that does not follow it leaves the whole project alone.
    const real = folder('real', guard, 'app'), link = join(folder('real', guard, 'tests'), 'link'); symlinkSync(real, link);
    for (const [project, at] of [[link, link], [link, real], [real, link], [`/${real}`, real], [real, `/${real}`]]) {
      expect(run(guard, `${at}/${name}`, { project })).toBe(2);
      expect(run(guard, `${at}/tests/${name}`, { project })).toBe(0);
    }
  });

  it('a relative path is looked up from where Claude is', () => {
    const project = folder('rel', 'app'), sub = folder('rel', 'app', 'src');
    expect(run(guard, `src/tests/${name}`, { project })).toBe(0);
    expect(run(guard, `x/tests/${name}`, { project, cwd: sub })).toBe(0);
    expect(run(guard, `x/tests/${name}`, { project, cwd: folder('rel', 'other') })).toBe(2);
    expect(run(guard, `tests/${name}`, { project })).toBe(2); // denied before, too
  });

  it('a folder whose name ends in a line break is not the one without it', () => {
    const project = folder('break', 'app\n'), other = folder('break', 'app');
    expect(run(guard, `${other}/tests/${name}`, { project })).toBe(2);
    expect(run(guard, `${project}/tests/${name}`, { project })).toBe(0);
  });

  it('without a project folder there is no exception', () => {
    expect(run(guard, `${tmp}/missing/tests/${name}`, { project: join(tmp, 'missing') })).toBe(2);
    expect(run(guard, `${folder('none', 'tests')}/${name}`)).toBe(2);
    expect(run(guard, `/tests/${name}`, { project: '/' })).toBe(2);
  });
});

it.each(['injection-guard', 'sql-guard'])('%s: a test by its own name, not by the name of a folder', (guard) => {
  const project = folder('names', guard, 'app');
  for (const f of ['src/a.test.js', 'src/a.spec.ts']) expect(run(guard, `${project}/${f}`, { project }), f).toBe(0);
  for (const f of ['src/a__tests__b.js', 'src/x__tests__y/a.js']) expect(run(guard, `${project}/${f}`, { project }), f).toBe(2);
  // A link with the name of a test, given as a relative path while the hook starts elsewhere.
  writeFileSync(join(project, 'a.js'), 'x'); symlinkSync(join(project, 'a.js'), join(project, 'l.test.js'));
  for (const f of ['l.test.js', `${project}/l.test.js`]) expect(run(guard, f, { project }), f).toBe(2);
  for (const f of ['my.test.app/a.js', 'x.spec.d/a.js', 'C:\\my.test.app\\a.js']) expect(run(guard, f.startsWith('C') ? f : `${project}/${f}`, { project }), f).toBe(2);
});
