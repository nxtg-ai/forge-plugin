// .github/scripts/check-dco.sh, the DCO sign-off check run on every pull request (.github/workflows/dco.yml).
// DIRECTIVE-NXTG-20261130-04 (emma-soul ruling Dx3 2753bfad): a commit without a "Signed-off-by:" line for its
// author fails the PR. Each case builds a throwaway git repo and runs the script on <base>..HEAD.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '.github', 'scripts', 'check-dco.sh');
let repo, base, n;
const git = (args, env = {}) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
const who = (name, email) => ({ GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
function commit(message, { name = 'Ada Dev', email = 'ada@example.com', signoff = false } = {}) {
  writeFileSync(join(repo, `f${++n}.txt`), String(n));
  git(['add', '-A']);
  git(['commit', '-q', ...(signoff ? ['-s'] : []), '-m', message], who(name, email));
}
const check = () => spawnSync('bash', [SCRIPT, base, 'HEAD'], { cwd: repo, encoding: 'utf8', timeout: 30000 });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'check-dco-')); n = 0;
  git(['init', '-q', '-b', 'main']);
  commit('base', { signoff: true });
  base = git(['rev-parse', 'HEAD']);
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('check-dco: every commit needs a sign-off for its author', () => {
  it('passes when every commit is signed off with git commit -s', () => {
    commit('feat: one', { signoff: true });
    commit('fix: two', { signoff: true });
    const r = check();
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/dco: 0 of 2 commits unsigned/);
  });

  it('fails a PR with one unsigned commit, names it, and says how to fix it', () => {
    commit('feat: signed', { signoff: true });
    commit('fix: unsigned');
    const r = check();
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^FAIL .*fix: unsigned/m);
    expect(r.stdout).toMatch(/dco: 1 of 2 commits unsigned/);
    expect(r.stdout).toMatch(/git rebase --signoff/);
  });

  it('fails a sign-off for someone other than the author', () => {
    commit('feat: borrowed sign-off\n\nSigned-off-by: Someone Else <else@example.com>');
    expect(check().status).toBe(1);
  });

  it('accepts a sign-off whose email differs from the author email only in case', () => {
    commit('feat: case\n\nSigned-off-by: Ada Dev <Ada@Example.com>');
    expect(check().status).toBe(0);
  });

  it('fails "Signed-off-by" text that is not at the start of a line', () => {
    commit('feat: quoted\n\nSee "Signed-off-by: Ada Dev <ada@example.com>" in the docs.');
    expect(check().status).toBe(1);
  });

  it('skips bot authors such as Dependabot and merge commits', () => {
    commit('chore(deps): bump x', { name: 'dependabot[bot]', email: '49699333+dependabot[bot]@users.noreply.github.com' });
    git(['checkout', '-q', '-b', 'side']);
    commit('feat: side', { signoff: true });
    git(['checkout', '-q', 'main']);
    commit('feat: main', { signoff: true });
    git(['merge', '-q', '--no-ff', '-m', 'Merge branch side', 'side'], who('Ada Dev', 'ada@example.com'));
    const r = check();
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/^SKIP .*bot author/m);
    expect(r.stdout).not.toMatch(/Merge branch side/);
    expect(r.stdout).toMatch(/dco: 0 of 2 commits unsigned/);
  });
});
