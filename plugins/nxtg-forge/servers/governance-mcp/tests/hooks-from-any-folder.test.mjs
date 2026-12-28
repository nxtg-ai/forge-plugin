// Every line of hooks.json does its work from a plugin folder with any name. Claude Code hands the line to a shell with
// CLAUDE_PLUGIN_ROOT in the environment, and goes on when a hook does not start. So the lines run here in the same way,
// and what counts is the result: a guard denies, the task gate holds, and nothing differs from a folder with a plain name.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const NAMES = ['First Last', 'two  spaces', "O'Brien", 'a (b) & [c]', 'x$HOME y', 'x`touch RAN`y', 'say "hi"', 'one;touch RAN'];
const LINES = Object.entries(JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks)
  .flatMap(([event, groups]) => groups.flatMap((g) => g.hooks.map((h) => ({ event, matcher: g.matcher ?? '', command: h.command }))));
const script = (l) => /scripts\/([\w-]+)\.sh/.exec(l.command)[1];

let tmp;
beforeAll(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'any-folder-'))); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** A copy of the plugin in a folder with this name, and a project with an enforced task that is not done. */
function place(name, i) {
  const plugin = join(tmp, `at${i}`, name, 'nxtg-forge'), root = join(tmp, `project${i}`), home = join(tmp, `home${i}`);
  cpSync(PLUGIN, plugin, { recursive: true, filter: (f) => !/[\\/](node_modules|tests|__tests__|coverage)$/.test(f) });
  mkdirSync(join(root, 'tests'), { recursive: true }); mkdirSync(home);
  writeFileSync(join(root, 'tests', 'a.test.js'), 'x\n');
  for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x']]) expect(spawnSync('git', a, { cwd: root }).status).toBe(0);
  const env = { PATH: process.env.PATH, HOME: home, FORGE_TASK_STATE_DIR: join(home, 'state'), CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: root };
  const start = (line, input) => {
    const r = spawnSync('/bin/sh', ['-c', line.command], { cwd: root, env, input: JSON.stringify({ session_id: 's', cwd: root, hook_event_name: line.event, ...input }), encoding: 'utf8', timeout: 60000 });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  const begin = () => expect(spawnSync(process.execPath, [join(plugin, 'scripts', 'forge-task.mjs'), 'cli', 'begin', '--test-cmd', 'false'], { cwd: root, env, encoding: 'utf8' })).toMatchObject({ status: 0 });
  return { root, start, begin };
}

/** What each guard must deny, per tool. */
const code = (tool, text) => tool === 'Write' ? { file_path: 'src/a.js', content: text } : tool === 'Edit' ? { file_path: 'src/a.js', old_string: 'a', new_string: text } : { notebook_path: 'a.ipynb', new_source: text };
const DENIED = {
  'security-command-guard': () => ({ command: 'chmod 777 src' }),
  'security-secret-shield': (tool) => (tool === 'NotebookEdit' ? { notebook_path: '/p/.ssh/a.ipynb', new_source: 'x' } : { file_path: '/p/.env' }),
  'security-injection-guard': (tool) => code(tool, 'const x = eval(input);'),
  'security-sql-guard': (tool) => code(tool, 'const q = "SELECT * FROM users WHERE id = " + id;'),
};
const guards = LINES.filter((l) => script(l) in DENIED);
const taskLine = (mode) => LINES.find((l) => l.command.endsWith(`task-enforce.sh" ${mode}`));

it('hooks.json has the lines that this test is about', () => {
  expect(guards.map((l) => `${script(l)} ${l.matcher}`).sort()).toEqual([
    'security-command-guard Bash|PowerShell',
    ...['Edit', 'NotebookEdit', 'Write'].map((t) => `security-injection-guard ${t}`),
    ...['Edit', 'NotebookEdit', 'Read|Grep', 'Write'].map((t) => `security-secret-shield ${t}`),
    ...['Edit', 'NotebookEdit', 'Write'].map((t) => `security-sql-guard ${t}`),
  ]);
  for (const mode of ['guard', 'auto', 'gate']) expect(taskLine(mode), mode).toBeTruthy();
});

describe.each(NAMES.map((n, i) => [n, i]))('from a folder named %j', (name, i) => {
  let here;
  beforeAll(() => { here = place(name, i); }, 60000);

  it('every line starts, and an ordinary call is not denied', () => {
    for (const l of LINES) {
      const tool = l.matcher.split('|')[0];
      const r = here.start(l, { tool_name: tool, tool_input: tool.startsWith('Bash') ? { command: 'ls' } : tool === 'NotebookEdit' ? { notebook_path: join(here.root, 'a.ipynb'), new_source: 'a = 1' } : { file_path: join(here.root, 'a.js'), content: 'a\n' }, prompt: 'hello' });
      expect(r, `${l.event} ${l.matcher}: ${l.command}`).toMatchObject({ status: 0 });
      expect(r.err).not.toMatch(/No such file|not found|cannot open/i);
    }
    expect(spawnSync('git', ['status', '--porcelain'], { cwd: here.root, encoding: 'utf8' }).stdout).not.toContain('RAN');
  });

  it.each(guards.map((l) => [script(l), l.matcher, l]))('%s denies %s', (s, tool, l) => {
    const r = here.start(l, { tool_name: tool, tool_input: DENIED[s](tool) });
    expect(r).toMatchObject({ status: 2, err: expect.stringContaining('SECURITY BLOCK') });
  });

  it('an enforced task: the guard refuses an edit of a test, and the gate holds', () => {
    here.begin();
    const g = here.start(taskLine('guard'), { tool_name: 'Edit', tool_input: { file_path: join(here.root, 'tests/a.test.js'), old_string: 'x', new_string: 'y' } });
    expect(g.status === 2 || /"permissionDecision":\s*"deny"/.test(g.out), JSON.stringify(g)).toBe(true);
    expect(JSON.parse(here.start(taskLine('gate'), { stop_hook_active: false }).out)).toMatchObject({ decision: 'block' });
  });
});
