// /nxtg-forge:update runs scripts/update-plugin.mjs. A stand-in `claude` keeps the list of installed plugins in a
// file, so the tests see which commands ran and what is installed after them.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', 'update-plugin.mjs');
let tmp;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'update-')); });
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const f = process.env.FAKE_STATE; const s = JSON.parse(fs.readFileSync(f, 'utf8'));
const a = process.argv.slice(3); const has = (x) => a.includes(x); const scope = a[a.indexOf('--scope') + 1];
if (has('--json')) { console.log(JSON.stringify(has('marketplace') ? s.markets : s.plugins)); process.exit(0); }
s.ran.push(a.join(' ')); const end = (c, m) => { fs.writeFileSync(f, JSON.stringify(s)); console.log(m || 'ok'); process.exit(c); };
if (s.fail && a.join(' ').startsWith(s.fail)) end(1, 'x it did not work');
const at = (id) => s.plugins.findIndex((p) => p.id === id && p.scope === scope);
if (a[0] === 'marketplace') {
  if (a[1] === 'add') s.markets.push({ name: 'nxtg-forge', repo: a[2], installLocation: s.dir });
  if (a[1] === 'remove') s.markets = s.markets.filter((m) => m.name !== a[2]);
} else if (a[0] === 'install') s.plugins.push({ id: a[1], version: '3.14.16', scope, enabled: true });
else if (at(a[1]) < 0) end(1, 'x Plugin not found');
else if (a[0] === 'update') s.plugins[at(a[1])].version = '3.14.16';
else if (a[0] === 'uninstall') s.plugins.splice(at(a[1]), 1);
else if (a[0] === 'disable') s.plugins[at(a[1])].enabled = false;
end(0);
`;
function run(state, ...args) {
  const file = join(tmp, 'state.json'); const bin = join(tmp, 'bin'); const dir = join(tmp, 'market');
  mkdirSync(bin, { recursive: true }); mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
  writeFileSync(join(dir, '.claude-plugin', 'marketplace.json'), '{"plugins":[{"name":"nxtg-forge","version":"3.14.16"}]}');
  writeFileSync(join(bin, 'claude'), FAKE); chmodSync(join(bin, 'claude'), 0o755);
  writeFileSync(file, JSON.stringify({ ran: [], dir, ...state }));
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_STATE: file } });
  return { ...JSON.parse(readFileSync(file, 'utf8')), out: r.stdout, code: r.status };
}
const REPO = 'nxtg-ai/forge-plugin';
const now = (dir) => [{ name: 'nxtg-forge', repo: REPO, installLocation: dir }];
const before = [{ name: 'forge', repo: REPO }];
const plugin = (id, scope = 'user', over = {}) => ({ id, version: '3.5.1', scope, enabled: true, ...over });
const ids = (r) => r.plugins.map((p) => `${p.id} ${p.version} ${p.scope}${p.enabled ? '' : ' off'}`);

describe('update-plugin.mjs', () => {
  it('updates both plugins, each in its scope', () => {
    const r = run({ markets: now(join(tmp, 'market')), plugins: [plugin('nxtg-forge@nxtg-forge'), plugin('nxtg-forge-orchestrator@nxtg-forge', 'local')] });
    expect(r.code).toBe(0);
    expect(r.ran).toEqual(['marketplace update nxtg-forge', 'update nxtg-forge@nxtg-forge --scope user', 'update nxtg-forge-orchestrator@nxtg-forge --scope local']);
    expect(r.out).toContain('available=3.14.16');
    expect(r.out).toContain('now=nxtg-forge@nxtg-forge 3.14.16 scope=user');
  });

  it.each(['forge@forge', 'nxtg-forge@forge'])('moves %s to the present name, in every scope, the new one first', (id) => {
    const r = run({ markets: before, plugins: [plugin(id), plugin(id, 'local', { enabled: false }), plugin('other@else')] });
    expect(r.code).toBe(0);
    expect(ids(r)).toEqual(['other@else 3.5.1 user', 'nxtg-forge@nxtg-forge 3.14.16 user', 'nxtg-forge@nxtg-forge 3.14.16 local off']);
    expect(r.ran.indexOf('install nxtg-forge@nxtg-forge --scope user')).toBeLessThan(r.ran.indexOf(`uninstall ${id} --scope user`));
    expect(r.markets.map((m) => m.name)).toEqual(['nxtg-forge']);
    expect(r.out).toContain(`moved=${id} -> nxtg-forge@nxtg-forge scope=user`);
  });

  it('removes an old copy that sits beside the present one', () => {
    const r = run({ markets: [...before, ...now(join(tmp, 'market'))], plugins: [plugin('nxtg-forge@nxtg-forge'), plugin('forge@forge')] });
    expect(ids(r)).toEqual(['nxtg-forge@nxtg-forge 3.14.16 user']);
  });

  it('keeps the old one when the new one cannot be installed', () => {
    const r = run({ fail: 'install', markets: before, plugins: [plugin('forge@forge')] });
    expect(r.code).toBe(1);
    expect(ids(r)).toEqual(['forge@forge 3.5.1 user']);
    expect(r.markets.map((m) => m.name)).toContain('forge');
    expect(r.out).toContain('failed=install nxtg-forge@nxtg-forge: x it did not work');
  });

  it('--check changes no plugin and names the old one', () => {
    const r = run({ markets: before, plugins: [plugin('forge@forge')] }, '--check');
    expect([r.code, r.ran]).toEqual([0, []]);
    expect(r.out).toContain('old-name=forge@forge');
  });

  it('leaves a plugin named forge from another repository alone', () => {
    const r = run({ markets: [{ name: 'forge', repo: 'someone/forge' }], plugins: [plugin('forge@forge')] });
    expect([r.code, r.ran, r.out]).toEqual([1, [], 'installed=none\n']);
  });

  it('the command runs the script, and no doc names an update that finds nothing', () => {
    const root = join(dirname(SCRIPT), '..', '..', '..');
    const command = readFileSync(join(root, 'plugins/nxtg-forge/commands/update.md'), 'utf8');
    expect(command).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/update-plugin.mjs"');
    for (const f of ['README.md', 'docs/commands/update.md', 'plugins/nxtg-forge/commands/update.md']) {
      const text = readFileSync(join(root, f), 'utf8');
      expect(text, f).toContain('claude plugin uninstall forge@forge');
      expect(text, f).not.toMatch(/claude plugin update forge\b/);
    }
    expect(existsSync(SCRIPT)).toBe(true);
  });
});
