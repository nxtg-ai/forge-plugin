// Claude Code's own rules for secret files: what the script writes into the user's settings, and above all when it writes nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NO, QUESTION, RULES, YES, remove } from '../../../scripts/secret-rules.mjs';

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
let tmp, n = 0;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'rules-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
/** A home with these settings (undefined: none). */
const home = (text) => {
  const h = join(tmp, `h${n++}`), dir = join(h, '.claude'), file = join(dir, 'settings.json'); mkdirSync(h);
  if (text !== undefined) { mkdirSync(dir); writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text, null, 2) + '\n'); }
  const surface = { PATH: process.env.PATH, HOME: h, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli' };
  const run = (what, env = {}) => { const r = spawnSync(process.execPath, [join(PLUGIN, 'scripts', 'secret-rules.mjs'), what], { input: '', encoding: 'utf8', timeout: 20000, env: { ...surface, ...env } }); expect(r.stderr).toBe(''); return { rc: r.status, out: r.stdout }; };
  // The way it goes in Claude Code: the user has answered, and the hook gets this.
  const answer = (change = {}, env = {}) => {
    const questions = [{ question: QUESTION, header: 'Secret files', multiSelect: false, options: [{ label: NO, description: '' }, { label: YES, description: '' }] }];
    const input = { hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: { questions }, tool_response: { questions, answers: { [QUESTION]: YES } }, ...change };
    const r = spawnSync('/bin/bash', [join(PLUGIN, 'hooks', 'scripts', 'secret-rules-answer.sh')], { input: JSON.stringify(input), encoding: 'utf8', timeout: 20000, env: { ...surface, ...env } });
    expect(r).toMatchObject({ status: 0, stderr: '' });
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
  };
  return { h, dir, file, run, answer, text: () => readFileSync(file, 'utf8'), data: () => JSON.parse(readFileSync(file, 'utf8')) };
};
const pasted = (out) => { for (const r of RULES) expect(out).toContain(`"${r}"`); };

describe('add', () => {
  it('only adds to permissions.deny, keeps the rest, the copy and the rights of the file', () => {
    const before = { z: 1, model: 'x', env: { A: 'ä "q" \\ é' }, permissions: { allow: ['Bash(ls)'], deny: ['WebFetch', RULES[0]], ask: [] }, hooks: { Stop: [] } };
    const t = home(before); chmodSync(t.file, 0o640);
    const text = t.text(), said = t.answer();
    expect(said).toContain('Added to'); expect(said).toContain('/permissions');
    expect(t.data()).toEqual({ ...before, permissions: { ...before.permissions, deny: ['WebFetch', ...RULES] } });
    expect(Object.keys(t.data())).toEqual(Object.keys(before));
    expect(statSync(t.file).mode & 0o777).toBe(0o640);
    expect(readFileSync(`${t.file}.before-forge-rules`, 'utf8')).toBe(text);
    expect(readdirSync(t.dir).sort()).toEqual(['settings.json', 'settings.json.before-forge-rules']);
  });
  it('the second time it changes nothing', () => {
    const t = home({}); t.answer(); const text = t.text(), copy = readFileSync(`${t.file}.before-forge-rules`, 'utf8');
    expect(t.answer()).toContain('Nothing was changed');
    expect(t.text()).toBe(text); expect(readFileSync(`${t.file}.before-forge-rules`, 'utf8')).toBe(copy);
  });
  it('no settings yet: a new file that only the user can read', () => {
    const t = home(); expect(t.answer()).toContain('Added to');
    expect(t.data()).toEqual({ permissions: { deny: RULES } }); expect(statSync(t.file).mode & 0o777).toBe(0o600);
  });
  it('keeps tabs and Windows line ends, and follows CLAUDE_CONFIG_DIR', () => {
    const t = home('{\r\n\t"model": "x"\r\n}'), other = join(t.h, 'other'); mkdirSync(other); writeFileSync(join(other, 'settings.json'), '{}');
    t.answer(); expect(t.text()).toMatch(/^\{\r\n\t"model": "x",\r\n\t"permissions": \{\r\n\t\t"deny": \[/); expect(t.text().replaceAll('\r\n', '')).not.toContain('\n');
    t.answer({}, { CLAUDE_CONFIG_DIR: other }); expect(JSON.parse(readFileSync(join(other, 'settings.json'), 'utf8')).permissions.deny).toEqual(RULES);
  });
});

describe('it writes nothing, and prints the lines', () => {
  it.each([
    ['not JSON', '{ "a": 1, }'], ['a comment', '{ /* mine */ "a": 1 }'], ['empty', ''], ['a list', '[]'], ['permissions is no object', '{"permissions":[]}'], ['deny is no list', '{"permissions":{"deny":"x"}}'], ['deny holds something else', '{"permissions":{"deny":[1]}}'],
    ['a name that stands twice', '{"env":{"A":"1"},"env":{"B":"2"}}'], ['a number it would write differently', '{"a":1.0}'], ['a byte order mark', '\ufeff{}'],
    ['a byte that is not UTF-8', Buffer.from('{"model":"x\xff"}', 'latin1')], ['line ends of a very old Mac', '{\r"model": "x"\r}\r'], ['nested very deep', '{"x":' + '['.repeat(100000) + '0' + ']'.repeat(100000) + '}'],
    ['so large that the lines would make it too large', JSON.stringify({ x: 'a'.repeat(4 * 1024 * 1024 - 20) })],
  ])('%s', (_, text) => {
    const t = home('{}'); writeFileSync(t.file, text); const said = t.answer();
    expect(said).toContain('NOT CHANGED'); pasted(said);
    expect(readFileSync(t.file).equals(Buffer.from(text))).toBe(true); expect(readdirSync(t.dir)).toEqual(['settings.json']);
  });
  it.each([['a link', symlinkSync], ['a hard link', linkSync]])('%s', (_, link) => {
    const t = home('{}'), real = join(t.h, 'real.json'); writeFileSync(real, '{}'); rmSync(t.file); link(real, t.file);
    expect(t.answer()).toContain('NOT CHANGED'); expect(readFileSync(real, 'utf8')).toBe('{}'); expect(readdirSync(t.dir)).toEqual(['settings.json']);
  });
  it('a copy that is a link to somewhere else', () => {
    const t = home('{}'), real = join(t.h, 'real'); writeFileSync(real, 'mine'); symlinkSync(real, `${t.file}.before-forge-rules`);
    expect(t.answer()).toContain('NOT CHANGED'); expect(readFileSync(real, 'utf8')).toBe('mine'); expect(t.text()).toBe('{}');
  });
  it('a copy that is a link to nowhere', () => {
    const t = home('{}'), copy = `${t.file}.before-forge-rules`; symlinkSync('missing.json', copy); expect(t.answer()).toContain('NOT CHANGED'); expect(t.text()).toBe('{}'); expect(lstatSync(copy).isSymbolicLink()).toBe(true);
  });
  it.skipIf(process.getuid?.() === 0)('a folder it may not write to', () => {
    const t = home('{}'); chmodSync(t.dir, 0o500);
    const said = t.answer(); chmodSync(t.dir, 0o700);
    expect(said).toContain('NOT CHANGED'); pasted(said); expect(t.text()).toBe('{}');
  });
  it('nobody is there to answer: claude -p, the SDK, CI, an unknown surface', () => {
    for (const env of [{ CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' }, { CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' }, { CLAUDE_CODE_ENTRYPOINT: 'new-thing' }, { CLAUDE_CODE_ENTRYPOINT: '' }, { CI: 'true' }]) {
      const t = home('{}'), said = t.answer({}, env); pasted(said); expect(said, JSON.stringify(env)).toContain('NOT CHANGED'); expect(t.text()).toBe('{}');
    }
  });
  const ask = (q) => ({ tool_input: { questions: [].concat(q) } }), ours = { question: QUESTION, multiSelect: false, options: [{ label: NO }, { label: YES }] }, says = (a) => ({ tool_response: { answers: a } });
  it.each([
    ['the answer is no', says({ [QUESTION]: NO })], ['the answer is in words of their own', says({ [QUESTION]: 'yes' })], ['no answer', says({})], ['no result', { tool_response: undefined }], ['a yes to another question', says({ 'Add these six lines to your Claude Code settings?': YES })],
    ['the question in other words', { ...ask({ ...ours, question: `${QUESTION} OK?` }), ...says({ [`${QUESTION} OK?`]: YES }) }], ['only a yes to choose', ask({ ...ours, options: [{ label: YES }, { label: 'Yes, all' }] })], ['more than one question', ask([ours, { ...ours, question: 'And?' }])], ['more than one choice allowed', ask({ ...ours, multiSelect: true })],
    ['before the question is answered', { hook_event_name: 'PreToolUse' }], ['another tool', { tool_name: 'Bash' }],
  ])('and says nothing when %s', (_, change) => { const t = home('{}'); expect(t.answer(change)).toBe(''); expect(t.text()).toBe('{}'); expect(readdirSync(t.dir)).toEqual(['settings.json']); });
  it('Claude has no command that writes: add and remove are for a terminal of the user', () => {
    for (const env of [{}, { CLAUDECODE: '', CLAUDE_CODE_ENTRYPOINT: '' }]) {
      const t = home('{}'), r = t.run('add', env); expect(r.rc).toBe(3); pasted(r.out); expect(t.text()).toBe('{}');
      t.answer(); const text = t.text(); expect(t.run('remove', env)).toMatchObject({ rc: 3, out: expect.stringContaining('/permissions') }); expect(t.text()).toBe(text);
    }
  });
});

describe('show and remove', () => {
  it('show writes nothing and says what the user has to know before the question', () => {
    const t = home(), r = t.run('show');
    expect(existsSync(t.dir)).toBe(false); pasted(r.out);
    for (const s of ['EVERY project', 'Two things stop working', 'can no longer edit a .env', 'ls -la .env', 'grep -r', 'To take them back', '/permissions', 'STATE: 0 of 6 there.', `QUESTION: ${QUESTION}`, `OPTION: ${NO}\nOPTION: ${YES}`]) expect(r.out).toContain(s);
    t.answer(); const all = t.run('show').out; expect(all).toContain('all there already'); expect(all).not.toContain('QUESTION');
    const no = home('{ no').run('show').out; expect(no).toContain('cannot write there'); expect(no).not.toContain('QUESTION');
    expect(home({ permissions: { deny: [RULES[0]] } }).run('show').out).toContain('stays yours');
  });
  it('remove takes out what add put there, and leaves a line that the user had before', () => {
    const before = { permissions: { deny: ['WebFetch', RULES[3]] } }, t = home(before); t.answer();
    expect(remove(t.file).removed).toHaveLength(5); expect(t.data()).toEqual(before);
    expect(() => remove(t.file)).toThrow('which lines were yours'); expect(t.data()).toEqual(before); expect(lstatSync(t.file).isFile()).toBe(true); expect(remove(home().file).removed).toEqual([]);
  });
  it('a line that the user adds after a remove is theirs', () => {
    const t = home({}); t.answer(); remove(t.file); writeFileSync(t.file, JSON.stringify({ permissions: { deny: [RULES[0], 'WebFetch'] } })); const own = t.text();
    expect(() => remove(t.file)).toThrow('which lines were yours'); expect(t.text()).toBe(own); t.answer(); expect(remove(t.file).removed).toHaveLength(5); expect(t.data().permissions.deny).toEqual([RULES[0], 'WebFetch']);
  });
  it('keeps the access list and the attributes of the file', () => {
    const t = home({}), py = (code) => spawnSync('python3', ['-c', `import os,sys\n${code}`, t.file], { encoding: 'utf8' }), get = () => py("print(os.getxattr(sys.argv[1], 'user.forge').decode())").stdout;
    if (py("os.setxattr(sys.argv[1], 'user.forge', b'keep')").status !== 0) return; // not on this system
    t.answer(); expect(get()).toBe('keep\n'); remove(t.file); expect(get()).toBe('keep\n');
  });
  it('remove takes nothing when it cannot know which lines the user had before', () => {
    const own = home({ permissions: { deny: [RULES[0], 'WebFetch'] } }), text = own.text(); expect(() => remove(own.file)).toThrow('which lines were yours'); expect(own.text()).toBe(text);
    const t = home({}); t.answer(); const now = t.text(); writeFileSync(`${t.file}.before-forge-rules`, '{ no'); expect(() => remove(t.file)).toThrow('cannot be used'); expect(t.text()).toBe(now);
  });
  it.each([['with settings from before', { model: 'x', permissions: { deny: [RULES[3]] } }, [RULES[3]]], ['with no settings before', undefined, []]])('remove still knows its own lines after a second add, %s', (_, before, stays) => {
    const t = home(before); t.answer();
    const less = JSON.parse(t.text()); less.permissions.deny = less.permissions.deny.filter((r) => r !== RULES[1]); writeFileSync(t.file, JSON.stringify(less, null, 2));
    expect(t.answer()).toContain(`${t.file}.before-forge-rules-2`); expect(JSON.parse(readFileSync(`${t.file}.before-forge-rules-2`, 'utf8'))).toEqual(less);
    remove(t.file); expect(t.data().permissions.deny).toEqual(stays);
  });

  it('init shows the lines, then asks, and names no command that writes', () => {
    const init = readFileSync(join(PLUGIN, 'commands', 'init.md'), 'utf8'), step = init.slice(init.indexOf('### Step 6'), init.indexOf('### Step 7'));
    expect(step.indexOf('secret-rules.mjs" show')).toBeGreaterThan(0); expect(step.indexOf('secret-rules.mjs" show')).toBeLessThan(step.indexOf('AskUserQuestion')); expect(step).not.toMatch(/secret-rules\.mjs" (add|answered)/);
    expect(step).toContain('Never edit the settings yourself'); expect(step).toContain('claude -p');
    const page = readFileSync(join(PLUGIN, 'skills', 'owasp-security', 'reference', 'forge-controls.md'), 'utf8'); for (const r of RULES) expect(page).toContain(`\`${r}\``);
  });
});

describe('the secret guard and the Grep tool', () => {
  const grep = (tool_input) => spawnSync('/bin/bash', [join(PLUGIN, 'hooks', 'scripts', 'security-secret-shield.sh')], { input: JSON.stringify({ cwd: tmp, tool_name: 'Grep', tool_input: { pattern: 'SECRET.*', ...tool_input } }), encoding: 'utf8', timeout: 10000, cwd: tmp, env: { PATH: process.env.PATH, HOME: '/nonexistent', CLAUDE_PROJECT_DIR: tmp } }).status;
  it.each([[{ path: '/p/.env' }], [{ path: '.env' }], [{ path: '/h/me/.ssh' }], [{ path: '/h/me/.ssh/' }], [{ path: '/h/me/.aws' }], [{ path: '/h/me/.gnupg' }], [{ path: 'C:\\Users\\me\\.ssh' }], [{ path: 'link' }], [{ glob: '.env' }], [{ glob: '.env*' }], [{ glob: '**/.env' }], [{ glob: '*.env' }], [{ glob: '*.pem' }], [{ glob: '*.{pem,crt}' }], [{ glob: '*.{ts,env}' }], [{ glob: '*.ts,*.key' }], [{ glob: '*.ts .env.local' }], [{ glob: '**/.ssh/**' }], [{ glob: 'id_rsa*' }], [{ glob: '.[e]nv' }], [{ glob: '.en?' }], [{ glob: '.e[a-z]v' }], [{ glob: '*.pe[m]' }], [{ glob: '**/.[s]sh/*' }], [{ glob: '**/.s?h/*' }], [{ glob: '*.{js,{pem,key}}' }], [{ glob: '{.e,x}{nv,y}' }], [{ path: '/p/src', glob: '.env.production' }]])('denies %j', (i) => {
    if (i.path === 'link') { writeFileSync(join(tmp, '.env'), 'x'); symlinkSync('.env', join(tmp, 'link')); }
    expect(grep(i)).toBe(2);
  });
  it.each([[{}], [{ path: '/p' }], [{ path: '/p/src', glob: '*.ts' }], [{ glob: '**/*.{ts,tsx}' }], [{ glob: '!.env' }], [{ glob: '*.js !.env !**/*.pem' }], [{ glob: '*.ts,!*.pem' }], [{ glob: '*.[jt]s' }], [{ glob: '*.??' }], [{ glob: '*.p?p' }], [{ glob: '*.{c,h}{,pp}' }], [{ glob: '[!.]*.ts' }], [{ glob: '{' }], [{ glob: ',' }], [{ glob: Array.from({ length: 60 }, (_, i) => `f${i}.ts`).join(' ') }], [{ glob: '.env.example' }], [{ glob: '*' }], [{ glob: '**/*' }], [{ glob: '{src,env}/**' }], [{ glob: '*.md' }], [{ glob: '$(touch RAN) `touch RAN`;touch RAN' }], [{ path: '/p/README.md' }]])('allows %j', (i) => { expect(grep(i)).toBe(0); expect(existsSync(join(tmp, 'RAN'))).toBe(false); });
  it.each([['one more', Array.from({ length: 61 }, (_, i) => `f${i}.ts`).join(' ')], ['names', Array.from({ length: 1000 }, (_, i) => `f${i}.ts`).join(' ') + ' .env'], ['names in one bracket', `{${Array.from({ length: 5000 }, (_, i) => `a${i}`)},.env}`], ['brackets', '{a,b}'.repeat(20)], ['commas', 'a,'.repeat(3000) + '.env']])('refuses more patterns than it can look at in its time: %s', (_, glob) => {
    const t = Date.now(); expect(grep({ glob })).toBe(2); expect(Date.now() - t).toBeLessThan(5000);
  });
});
