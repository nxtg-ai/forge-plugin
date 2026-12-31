// counts.json: the numbers each release carries (.github/scripts/counts.mjs), and the check that reads them
// (.github/scripts/check-description-counts.py). A copy of the repository's own files is changed one way at a
// time, so every case runs the real scripts.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_TOOLS } from './lib/checks.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const PARTS = ['.github/scripts', 'README.md', 'CLAUDE.md', 'FORGE-DIFFERENTIATORS.md', 'UAT-GUIDE.md', 'docs', 'plugins/nxtg-forge'];
const PLUGIN_JSON = 'plugins/nxtg-forge/.claude-plugin/plugin.json';
const SERVER = 'plugins/nxtg-forge/servers/governance-mcp/index.mjs';

let copy;
beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), 'forge-counts-'));
  for (const p of PARTS) {
    cpSync(join(REPO, p), join(copy, p), { recursive: true, filter: (f) => !/[\\/](node_modules|coverage|tests)$/.test(f) });
  }
});
afterEach(() => rmSync(copy, { recursive: true, force: true }));

const read = (p) => readFileSync(join(copy, p), 'utf8');
const change = (p, from, to) => {
  expect(read(p), `${p} contains ${from}`).toContain(from);
  writeFileSync(join(copy, p), read(p).replace(from, to));
};
const counts = () => {
  const r = spawnSync(process.execPath, [join(copy, '.github/scripts/counts.mjs')], { encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout);
};
const check = (...more) => spawnSync('python3', [join(copy, '.github/scripts/check-description-counts.py'), ...more], { encoding: 'utf8' });

describe('counts.json', () => {
  it('has the agreed shape, the plugin version, and a measured whole number for each of the seven counts', () => {
    const c = counts();
    expect(Object.keys(c)).toEqual(['schema', 'product', 'version', 'counts']);
    expect(c).toMatchObject({ schema: 'nxtg-forge-counts.v1', product: 'forge-plugin', version: JSON.parse(read(PLUGIN_JSON)).version });
    expect(Object.keys(c.counts)).toEqual(['agents', 'commands', 'skills', 'hook_scripts', 'hook_registrations', 'blocking_guards', 'mcp_tools']);
    for (const [name, n] of Object.entries(c.counts)) expect(Number.isInteger(n) && n > 0, name).toBe(true);
    expect(c.counts.mcp_tools).toBe(NODE_TOOLS.length);
  });

  it('follows the tree: one agent more is one more', () => {
    const before = counts().counts.agents;
    writeFileSync(join(copy, 'plugins/nxtg-forge/agents/extra.md'), '---\nname: extra\n---\n');
    expect(counts().counts.agents).toBe(before + 1);
  });

  it('leaves out what it cannot measure, and still gives the rest', () => {
    writeFileSync(join(copy, SERVER), 'process.exit(1);\n');
    rmSync(join(copy, 'plugins/nxtg-forge/hooks/hooks.json'));
    expect(Object.keys(counts().counts)).toEqual(['agents', 'commands', 'skills']);
  });
});

describe('the count check', () => {
  it('passes on the repository as it is', () => {
    const r = check();
    expect(r.stdout + r.stderr).toMatch(/description-counts: 0 red over \d+ counts checked/);
    expect(r.status).toBe(0);
  });

  it('the description on GitHub: right is green, one wrong number is red, and a text without a count is not a pass', () => {
    const c = counts().counts, said = (agents) => `Plugin: ${agents} agents, ${c.commands} commands, ${c.skills} skills, ${c.hook_registrations} hook registrations.`;
    expect(check('--github', said(c.agents))).toMatchObject({ status: 0, stdout: expect.stringContaining('0 red over 4 counts') });
    expect(check('--github', said(c.agents + 1))).toMatchObject({ status: 1, stdout: expect.stringContaining(`GitHub says ${c.agents + 1} for agents; the right number is ${c.agents}`) });
    expect(check('--github', '')).toMatchObject({ status: 1, stdout: expect.stringContaining('nothing was compared') });
  });

  it('a wrong number in the README turns it red, and the line names the wrong and the right one', () => {
    const n = counts().counts.commands;
    change('README.md', `| Slash commands | ${n} |`, `| Slash commands | ${n - 1} |`);
    const r = check();
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(new RegExp(`RED {2}README\\.md:\\d+ says ${n - 1} for commands; the right number is ${n}\\n`));
    expect(r.stdout).toContain('description-counts: 1 red');
  });

  it('a wrong number in the docs or the plugin description turns it red too', () => {
    const { skills, hook_registrations: regs } = counts().counts;
    change('docs/LEVELS.md', `${regs} hook registrations`, `${regs + 1} hook registrations`);
    change(PLUGIN_JSON, `${skills} skills`, `${skills + 1} skills`);
    const r = check();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain(`says ${regs + 1} for hook_registrations; the right number is ${regs}`);
    expect(r.stdout).toContain(`plugin.json description says ${skills + 1} for skills; the right number is ${skills}`);
  });

  it('a stated number that could not be measured is red, not skipped', () => {
    writeFileSync(join(copy, SERVER), 'process.exit(1);\n');
    const r = check();
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/README\.md:\d+ says \d+ for mcp_tools, which counts\.mjs could not measure/);
  });
});
