// What the agents, their pages and the commands say about tools is true: an agent that is told to use a Forge tool
// has it in its `tools` list, under the name that Claude Code gives it (plugin, server, tool).
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../../../../', import.meta.url));
const PLUGIN = join(REPO, 'plugins/nxtg-forge');
const read = (...p) => readFileSync(join(...p), 'utf8');
const named = (text) => [...new Set(text.match(/\bforge_[a-z]+(_[a-z]+)*\b/g) ?? [])];
const GOVERNANCE = 'mcp__plugin_nxtg-forge_governance-mcp__';
const ORCHESTRATOR = 'mcp__plugin_nxtg-forge-orchestrator_orchestrator-mcp__';
const ours = named(read(PLUGIN, 'servers/governance-mcp/index.mjs'));
const full = (tool) => (ours.includes(tool) ? GOVERNANCE : ORCHESTRATOR) + tool;

const agents = readdirSync(join(PLUGIN, 'agents')).filter((f) => f.endsWith('.md')).map((f) => {
  const text = read(PLUGIN, 'agents', f);
  return { page: f, name: /^name: *(.*)$/m.exec(text)[1].trim(), tools: /^tools: *(.*)$/m.exec(text)[1].split(/, */), text };
});

it('the prefixes are the names of the plugins and of their servers', () => {
  for (const [plugin, server, prefix] of [['nxtg-forge', 'governance-mcp', GOVERNANCE], ['nxtg-forge-orchestrator', 'orchestrator-mcp', ORCHESTRATOR]]) {
    expect(JSON.parse(read(REPO, 'plugins', plugin, '.claude-plugin/plugin.json')).name).toBe(plugin);
    expect(Object.keys(JSON.parse(read(REPO, 'plugins', plugin, '.mcp.json')).mcpServers)).toContain(server);
    expect(prefix).toBe(`mcp__plugin_${plugin}_${server}__`);
  }
});

describe.each(agents.map((a) => [a.name, a]))('%s', (_, a) => {
  it('has every Forge tool that its text names, and no other', () => {
    const body = a.text.replace(/^tools: .*$/m, '');
    expect(a.tools.filter((t) => t.startsWith('mcp__')).sort()).toEqual(named(body).map(full).sort());
  });

  it('its page in the docs names only tools that it has', () => {
    const page = join(REPO, 'docs/agents', a.page);
    if (existsSync(page)) expect(named(readFileSync(page, 'utf8')).map(full).filter((t) => !a.tools.includes(t))).toEqual([]);
  });
});

it('agent-assign lists every agent once, and every number of agents in it is right', () => {
  const text = read(PLUGIN, 'commands/agent-assign.md');
  const list = [...text.matchAll(/^- \*\*([a-z-]+)\*\* - /gm)].map((m) => m[1]);
  expect(list.sort()).toEqual(agents.map((a) => a.name).sort());
  const numbers = [/agents \((\d+)\)/g, /\b(\d+) [a-z -]*agents\b/g].flatMap((re) => [...text.matchAll(re)].map((m) => Number(m[1])));
  expect(numbers).toEqual([agents.length, agents.length]);
});

it('no agent, command or skill sends a user to our own machines or house rules', () => {
  for (const dir of ['agents', 'commands', 'skills']) {
    for (const f of readdirSync(join(PLUGIN, dir), { recursive: true }).filter((p) => p.endsWith('.md'))) expect(read(PLUGIN, dir, f), join(dir, f)).not.toMatch(/ASIF|~\/projects\//);
  }
});

it('a command allows Forge tools under names that exist', () => {
  for (const f of readdirSync(join(PLUGIN, 'commands'))) {
    for (const tool of read(PLUGIN, 'commands', f).match(/\bmcp__\w[\w-]*/g) ?? []) {
      expect([GOVERNANCE, ORCHESTRATOR].some((p) => tool.startsWith(p) && full(tool.slice(p.length)) === tool), `${basename(f)}: ${tool}`).toBe(true);
    }
  }
});

it('report asks gh for fields that gh has, and does not hide its error', () => {
  const line = /^gh pr list .*$/m.exec(read(PLUGIN, 'commands/report.md'))[0];
  // The fields of `gh pr list --json` that a report can use (gh 2.x). There is none named "checks".
  const FIELDS = ['number', 'title', 'state', 'url', 'isDraft', 'mergeable', 'reviewDecision', 'statusCheckRollup'];
  expect(/--json (\S+)/.exec(line)[1].split(',').filter((x) => !FIELDS.includes(x))).toEqual([]);
  expect(line).not.toContain('/dev/null');
});
