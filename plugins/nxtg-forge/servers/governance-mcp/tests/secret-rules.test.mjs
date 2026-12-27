// Claude Code's own rules for secret files: what the script writes into the user's settings, and above all when it writes nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, userIsThere } from '../../../scripts/secret-rules.mjs';

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
let tmp, n = 0;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'rules-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
/** A home with these settings (undefined: none). */
const home = (text) => {
  const h = join(tmp, `h${n++}`), dir = join(h, '.claude'), file = join(dir, 'settings.json'); mkdirSync(h);
  if (text !== undefined) { mkdirSync(dir); writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text, null, 2) + '\n'); }
  const run = (what, env = {}) => { const r = spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'secret-rules.mjs'), what], { input: '', encoding: 'utf8', timeout: 20000, env: { PATH: process.env.PATH, HOME: h, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', ...env } }); expect(r.stderr).toBe(''); return { rc: r.status, out: r.stdout }; };
  return { h, dir, file, run, text: () => readFileSync(file, 'utf8'), data: () => JSON.parse(readFileSync(file, 'utf8')) };
};
const pasted = (out) => { for (const r of RULES) expect(out).toContain(`"${r}"`); };

describe('add', () => {
  it('only adds to permissions.deny, keeps the rest, the copy and the rights of the file', () => {
    const before = { z: 1, model: 'x', env: { A: 'ä "q" \\ é' }, permissions: { allow: ['Bash(ls)'], deny: ['WebFetch', RULES[0]], ask: [] }, hooks: { Stop: [] } };
    const t = home(before); chmodSync(t.file, 0o640);
    const text = t.text(), r = t.run('add');
    expect(r.rc).toBe(0); expect(r.out).toContain('/permissions');
    expect(t.data()).toEqual({ ...before, permissions: { ...before.permissions, deny: ['WebFetch', ...RULES] } });
    expect(Object.keys(t.data())).toEqual(Object.keys(before));
    expect(statSync(t.file).mode & 0o777).toBe(0o640);
    expect(readFileSync(`${t.file}.before-forge-rules`, 'utf8')).toBe(text);
    expect(readdirSync(t.dir).sort()).toEqual(['settings.json', 'settings.json.before-forge-rules']);
  });
  it('the second time it changes nothing', () => {
    const t = home({}); t.run('add'); const text = t.text(), copy = readFileSync(`${t.file}.before-forge-rules`, 'utf8');
    expect(t.run('add')).toMatchObject({ rc: 0, out: expect.stringContaining('Nothing was changed') });
    expect(t.text()).toBe(text); expect(readFileSync(`${t.file}.before-forge-rules`, 'utf8')).toBe(copy);
  });
  it('no settings yet: a new file that only the user can read', () => {
    const t = home(); expect(t.run('add').rc).toBe(0);
    expect(t.data()).toEqual({ permissions: { deny: RULES } }); expect(statSync(t.file).mode & 0o777).toBe(0o600);
  });
  it('keeps tabs and Windows line ends, and follows CLAUDE_CONFIG_DIR', () => {
    const t = home('{\r\n\t"model": "x"\r\n}'), other = join(t.h, 'other'); mkdirSync(other); writeFileSync(join(other, 'settings.json'), '{}');
    t.run('add'); expect(t.text()).toMatch(/^\{\r\n\t"model": "x",\r\n\t"permissions": \{\r\n\t\t"deny": \[/); expect(t.text().replaceAll('\r\n', '')).not.toContain('\n');
    t.run('add', { CLAUDE_CONFIG_DIR: other }); expect(JSON.parse(readFileSync(join(other, 'settings.json'), 'utf8')).permissions.deny).toEqual(RULES);
  });
});

describe('it writes nothing, and prints the lines', () => {
  it.each([
    ['not JSON', '{ "a": 1, }'], ['a comment', '{ /* mine */ "a": 1 }'], ['empty', ''], ['a list', '[]'], ['permissions is no object', '{"permissions":[]}'], ['deny is no list', '{"permissions":{"deny":"x"}}'], ['deny holds something else', '{"permissions":{"deny":[1]}}'],
    ['a name that stands twice', '{"env":{"A":"1"},"env":{"B":"2"}}'], ['a number it would write differently', '{"a":1.0}'], ['a byte order mark', '\ufeff{}'],
  ])('%s', (_, text) => {
    const t = home(text), r = t.run('add');
    expect(r.rc).toBe(4); expect(r.out).toMatch(/^NOT CHANGED/); pasted(r.out);
    expect(t.text()).toBe(text); expect(readdirSync(t.dir)).toEqual(['settings.json']);
  });
  it.each([['a link', symlinkSync], ['a hard link', linkSync]])('%s', (_, link) => {
    const t = home('{}'), real = join(t.h, 'real.json'); writeFileSync(real, '{}'); rmSync(t.file); link(real, t.file);
    expect(t.run('add').rc).toBe(4); expect(readFileSync(real, 'utf8')).toBe('{}'); expect(readdirSync(t.dir)).toEqual(['settings.json']);
  });
  it('a copy that is a link to somewhere else', () => {
    const t = home('{}'), real = join(t.h, 'real'); writeFileSync(real, 'mine'); symlinkSync(real, `${t.file}.before-forge-rules`);
    expect(t.run('add').rc).toBe(4); expect(readFileSync(real, 'utf8')).toBe('mine'); expect(t.text()).toBe('{}');
  });
  it.skipIf(process.getuid?.() === 0)('a folder it may not write to', () => {
    const t = home('{}'); chmodSync(t.dir, 0o500);
    const r = t.run('add'); chmodSync(t.dir, 0o700);
    expect(r.rc).toBe(4); pasted(r.out); expect(t.text()).toBe('{}');
  });
  it('nobody is there to say yes: claude -p, the SDK, CI, a shell without a terminal', () => {
    for (const env of [{ CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' }, { CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' }, { CLAUDE_CODE_ENTRYPOINT: 'new-thing' }, { CLAUDE_CODE_ENTRYPOINT: '' }, { CI: 'true' }, { CLAUDECODE: '', CLAUDE_CODE_ENTRYPOINT: '' }]) {
      const t = home('{}'), r = t.run('add', env); expect(r.rc, JSON.stringify(env)).toBe(3); pasted(r.out); expect(t.text()).toBe('{}');
    }
    expect(userIsThere({}, true)).toBe(true); expect(userIsThere({}, false)).toBe(false); expect(userIsThere({ CI: '1' }, true)).toBe(false);
  });
});

describe('show and remove', () => {
  it('show writes nothing and says what the user has to know before the question', () => {
    const t = home(), r = t.run('show');
    expect(existsSync(t.dir)).toBe(false); pasted(r.out);
    for (const s of ['EVERY project', 'Two things stop working', 'can no longer edit a .env', 'ls -la .env', 'grep -r', 'To take them back', '/permissions', 'STATE: 0 of 6 there.']) expect(r.out).toContain(s);
    t.run('add'); expect(t.run('show').out).toContain('all there already');
    expect(home('{ no').run('show').out).toContain('cannot write there');
  });
  it('remove takes out what add put there, and leaves a line that the user had before', () => {
    const before = { permissions: { deny: ['WebFetch', RULES[3]] } }, t = home(before); t.run('add');
    expect(t.run('remove').rc).toBe(0); expect(t.data()).toEqual(before);
    expect(t.run('remove').out).toContain('Nothing was changed'); expect(lstatSync(t.file).isFile()).toBe(true);
    expect(home().run('remove').out).toContain('Nothing was changed');
  });
  it.each([['with settings from before', { model: 'x', permissions: { deny: [RULES[3]] } }, [RULES[3]]], ['with no settings before', undefined, []]])('remove still knows its own lines after a second add, %s', (_, before, stays) => {
    const t = home(before); t.run('add');
    const less = JSON.parse(t.text()); less.permissions.deny = less.permissions.deny.filter((r) => r !== RULES[1]); writeFileSync(t.file, JSON.stringify(less, null, 2));
    const r = t.run('add'); expect(r.out).toContain(`${t.file}.before-forge-rules-2`); expect(JSON.parse(readFileSync(`${t.file}.before-forge-rules-2`, 'utf8'))).toEqual(less);
    expect(t.run('remove').rc).toBe(0); expect(JSON.parse(t.text()).permissions.deny).toEqual(stays);
  });

  it('init asks first, takes only a yes, and leaves the writing to the script', () => {
    const init = readFileSync(join(PLUGIN, 'commands', 'init.md'), 'utf8'), step = init.slice(init.indexOf('### Step 6'), init.indexOf('### Step 7'));
    expect(step.indexOf('secret-rules.mjs" show')).toBeLessThan(step.indexOf('AskUserQuestion')); expect(step.indexOf('AskUserQuestion')).toBeLessThan(step.indexOf('secret-rules.mjs" add'));
    expect(step).toContain('Never edit the settings yourself'); expect(step).toContain('claude -p');
    const page = readFileSync(join(PLUGIN, 'skills', 'owasp-security', 'reference', 'forge-controls.md'), 'utf8'); for (const r of RULES) expect(page).toContain(`\`${r}\``);
  });
});

describe('the secret guard and the Grep tool', () => {
  const grep = (tool_input) => spawnSync('/bin/bash', [join(PLUGIN, 'hooks', 'scripts', 'security-secret-shield.sh')], { input: JSON.stringify({ cwd: tmp, tool_name: 'Grep', tool_input: { pattern: 'SECRET.*', ...tool_input } }), encoding: 'utf8', timeout: 10000, cwd: tmp, env: { PATH: process.env.PATH, HOME: '/nonexistent', CLAUDE_PROJECT_DIR: tmp } }).status;
  it.each([[{ path: '/p/.env' }], [{ path: '.env' }], [{ path: '/h/me/.ssh' }], [{ path: '/h/me/.ssh/' }], [{ path: '/h/me/.aws' }], [{ path: '/h/me/.gnupg' }], [{ path: 'C:\\Users\\me\\.ssh' }], [{ path: 'link' }], [{ glob: '.env' }], [{ glob: '.env*' }], [{ glob: '**/.env' }], [{ glob: '*.env' }], [{ glob: '*.pem' }], [{ glob: '*.{pem,crt}' }], [{ glob: '*.{ts,env}' }], [{ glob: '*.ts,*.key' }], [{ glob: '*.ts .env.local' }], [{ glob: '**/.ssh/**' }], [{ glob: 'id_rsa*' }], [{ path: '/p/src', glob: '.env.production' }]])('denies %j', (i) => {
    if (i.path === 'link') { writeFileSync(join(tmp, '.env'), 'x'); symlinkSync('.env', join(tmp, 'link')); }
    expect(grep(i)).toBe(2);
  });
  it.each([[{}], [{ path: '/p' }], [{ path: '/p/src', glob: '*.ts' }], [{ glob: '**/*.{ts,tsx}' }], [{ glob: '!.env' }], [{ glob: '*.js !.env !**/*.pem' }], [{ glob: '.env.example' }], [{ glob: '*' }], [{ glob: '**/*' }], [{ glob: '{src,env}/**' }], [{ glob: '*.md' }], [{ glob: '$(touch RAN) `touch RAN`;touch RAN' }], [{ path: '/p/README.md' }]])('allows %j', (i) => { expect(grep(i)).toBe(0); expect(existsSync(join(tmp, 'RAN'))).toBe(false); });
});
