// The scan for hardcoded passwords, API keys and secrets finds them. From v3.1.2 to v3.14.17 it found none: a quote in
// the pattern ended the shell's own quoting, grep stopped with an error, and the scan read as clean.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { generateDashboard, getGovernanceScore, getHealthScore, getSecurityScan } from '../tools.mjs';

let root, path;
const put = (rel, body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
beforeEach(() => { path = process.env.PATH; root = mkdtempSync(join(tmpdir(), 'secret-')); put('package.json', '{}'); });
afterEach(() => { process.env.PATH = path; rmSync(root, { recursive: true, force: true }); });
const secrets = () => getSecurityScan(root).findings.filter((f) => f.category === 'secrets');
const VALUE = 'hunter2hunter2';

describe('each kind is found', () => {
  it.each([
    ['Hardcoded password', 'a.js', "const password = 'x';"],
    ['Hardcoded password', 'a.py', `DB_PASSWORD="${VALUE}"`],
    ['Hardcoded password', 'a.ts', `const password: string = "${VALUE}";`],
    ['Hardcoded password', 'a.ts', `connect({ user: "a", password: "${VALUE}" })`],
    ['Hardcoded password', 'a.go', `password := "${VALUE}"`],
    ['Hardcoded password', 'a.js', `const password = "it's";`],
    ['Hardcoded API key', 'a.py', 'api_key = "x"'],
    ['Hardcoded API key', 'a.tsx', `const apiKey = '${VALUE}';`],
    ['Hardcoded API key', 'a.rs', `const API_KEY: &str = "${VALUE}";`],
    ['Hardcoded secret', 'a.ts', "let secret = 'x';"],
    ['Hardcoded secret', 'a.py', `SECRET_KEY = b"${VALUE}"`],
    ['Hardcoded secret', 'a.py', `aws_secret_access_key = "${VALUE}"`],
    ['Hardcoded password', 'a.go', `password := \`${VALUE}\``],
    ['Hardcoded password', 'a.rs', `const PASSWORD: &str = r#"${VALUE}"#;`],
    ['Hardcoded secret', 'src/distance/a.mjs', `const x = { "clientSecret": "${VALUE}" };`],
  ])('%s in %s: %s', (label, file, line) => {
    put(file, `// first line\n${line}\n`);
    const found = secrets();
    expect(found).toMatchObject([{ label, severity: 'high', count: 1 }]);
    expect(found[0].sample.startsWith(`./${file}:2: `)).toBe(true);
  });

  it('counts every one, also two in one line', () => {
    put('a.js', `password = "${VALUE}"; password = "${VALUE}";\n`); put('b.js', `password = "${VALUE}";\n`);
    expect(secrets()).toMatchObject([{ count: 3 }]);
  });
});

it('the value is in no answer, only the place', async () => {
  put('a.js', `const password = "${VALUE}";\nconst apiKey = "${VALUE}"; const secret = '${VALUE}';\n`);
  const said = JSON.stringify([getSecurityScan(root), getHealthScore(root)]);
  expect(said).toContain('./a.js:1: password = ');
  expect(said).not.toContain(VALUE);
  const { path: page } = await generateDashboard(root);
  expect(spawnSync('grep', ['-c', VALUE, page], { encoding: 'utf8' }).stdout.trim()).toBe('0');
  rmSync(page, { force: true });
});

it('it costs 5 points, and the note says why', () => {
  put('a.js', '1;\n');
  const at = () => getHealthScore(root).checks.find((c) => c.name === 'Security');
  expect(at()).toMatchObject({ points: 15 });
  put('a.js', `const password = "${VALUE}";\n`);
  expect(at()).toMatchObject({ points: 10, note: 'hardcoded secrets' });
});

it.each([
  ['a comparison', 'if (password === "hunter2") {}'], ['an empty value', 'password = "";'], ['the environment', 'password = process.env.PASSWORD;'],
  ['a template', 'password = "${PASSWORD}";'], ['a placeholder', 'password = "your-password-here"; secret = "<secret>"; api_key = "changeme";'],
  ['an example', 'api_key = "sk-example-0001"'], ['a field name', 'type = "password"; const password = "password";'],
  ['a label', '{ password: "Passwort", secret: "Required", apiKey: "Enter your API key 1" }'], ['a label in a variable', 'const labelPassword = "Password:";'], ['a built value', 'password = `${a}-${b}`;'], ['a type', 'interface A { password: "string" }'],
])('%s is not a secret', (_, line) => {
  put('a.ts', `${line}\n`);
  expect(secrets()).toEqual([]);
});

it.each(['a.test.ts', 'tests/helper.ts', 'src/__tests__/x.js', 'test_a.py', 'fixtures/a.js', 'node_modules/a/i.js', 'dist/a.js', '.venv/a.py'])('%s does not count', (file) => {
  put(file, `password = "${VALUE}"\n`);
  expect(secrets()).toEqual([]);
});

it('Rust: the test module at the end of a file does not count, the code before it does', () => {
  put('a.rs', `#[cfg(test)]\nmod tests {\n  const PASSWORD: &str = "${VALUE}";\n}\n`);
  expect(secrets()).toEqual([]);
  const line = `const PASSWORD: &str = "${VALUE}";`;
  for (const body of [`${line}\n#[cfg(test)]\nmod tests {}\n`, `#[cfg(test)] mod tests {}\n${line}\n`, `#[cfg(test)]\nmod tests;\n${line}\n`, `#[cfg(test)]\n#[allow(dead_code)]\nmod tests {\n    ${line}\n}\n${line}\n`]) {
    put('a.rs', body);
    expect(secrets(), body).toMatchObject([{ count: 1 }]);
  }
});

it('a grep that cannot use the pattern: not measured, never clean', () => {
  put('a.js', `const password = "${VALUE}";\n`);
  put('bin/grep', '#!/bin/sh\nexit 2\n'); chmodSync(join(root, 'bin/grep'), 0o755);
  process.env.PATH = `${join(root, 'bin')}:${path}`;
  const s = getSecurityScan(root);
  expect(s.findings).toEqual([]);
  for (const kind of ['hardcoded password', 'hardcoded api key', 'hardcoded secret', 'eval()']) expect(s.notMeasured.join('\n')).toContain(`${kind} scan: it failed`);
});

it('many placeholders in one file do not hide a secret in another', () => {
  put('tests/a.js', 'password = "changeme";\n'.repeat(20000)); put('src/config.js', `password = "${VALUE}";\n`);
  expect(secrets()).toMatchObject([{ count: 1, sample: './src/config.js:1: password = "***"' }]);
});

it.skipIf(process.getuid?.() === 0)('a file that cannot be read: what is found is reported, and the scan is not measured', () => {
  put('a.js', `password = "${VALUE}";\n`); put('b.js', '1;\n'); chmodSync(join(root, 'b.js'), 0);
  const s = getSecurityScan(root);
  expect(s.findings).toMatchObject([{ label: 'Hardcoded password', count: 1 }]);
  expect(s.notMeasured.join('\n')).toMatch(/hardcoded password scan: grep: .*b\.js: Permission denied/);
  expect(s.notMeasured.join('\n')).toMatch(/eval\(\) scan: grep: /);
});

it('a value that is also the name of the file is masked there as well', () => {
  put(`${VALUE}.js`, `password = "${VALUE}";\n`);
  expect(JSON.stringify(getSecurityScan(root))).not.toContain(VALUE);
});

describe('the other patterns', () => {
  const evals = () => getSecurityScan(root).findings.filter((f) => f.category === 'injection');
  it('eval() is found, and a name that ends in eval is not', () => {
    put('a.js', 'retrieval(1); my_eval(2); $eval(3);\n');
    expect(evals()).toEqual([]);
    put('b.js', 'eval("1");\nx = eval ("2");\nglobalThis.eval("3");\n');
    expect(evals()).toMatchObject([{ count: 3 }]);
  });

  // The committed-tree score has patterns of its own. Written in two halves, so that no scanner takes them for real ones.
  it.each([['sk_' + 'live_'], ['AK' + 'IA' + 'B'.repeat(16)], ['gh' + 'p_' + 'a'.repeat(36)], ['xo' + 'xb-'], ['AI' + 'za' + 'a'.repeat(35)]])('committed tree: a key that begins with %.5s', (key) => {
    put('a.js', `use("${key}");\n`);
    for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x']]) expect(spawnSync('git', a, { cwd: root }).status).toBe(0);
    expect(getGovernanceScore(root).checks.find((c) => c.name === 'Security').note).toBe('hardcoded secrets');
  });
});
