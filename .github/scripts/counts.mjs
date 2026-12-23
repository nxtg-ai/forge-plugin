#!/usr/bin/env node
// Counts what the plugin ships and prints it as counts.json. This is the one place that counts: the checks
// (check-description-counts.py, tests/count-parity.test.mjs) read from here, and each GitHub release carries
// the output as an asset, so the website never types a number by hand.
//
//   node .github/scripts/counts.mjs [root]      root defaults to this repository
//
// Every value is measured. One that cannot be measured is left out: never guessed, never 0.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const attempt = (f) => { try { return f(); } catch { return undefined; } };

/** The tools the governance server answers to tools/list, from the running server and not from its source. */
function serverTools(plugin) {
  const server = join(plugin, 'servers', 'governance-mcp', 'index.mjs');
  const env = { ...process.env, FORGE_PROJECT_ROOT: plugin };
  delete env.FORGE_TEST_MODE; // the tests set it, and it keeps the server from starting
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'counts', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ].map((m) => `${JSON.stringify(m)}\n`).join('');
  const r = spawnSync(process.execPath, [server], { input, env, encoding: 'utf8', timeout: 20000 });
  const reply = r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
  return reply.result.tools.map((t) => t.name);
}

/** One entry per hook command in hooks.json: its event and its script's file name. */
export function hookRegistrations(root = REPO) {
  const { hooks } = JSON.parse(readFileSync(join(root, 'plugins', 'nxtg-forge', 'hooks', 'hooks.json'), 'utf8'));
  return Object.entries(hooks).flatMap(([event, groups]) => groups.flatMap((g) => (g.hooks ?? [])
    .map((h) => ({ event, script: h.command.match(/scripts\/([\w.-]+\.sh)/)?.[1] ?? h.command }))));
}

export function measure(root = REPO) {
  const plugin = join(root, 'plugins', 'nxtg-forge');
  const markdown = (dir) => attempt(() => readdirSync(join(plugin, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md')).length);
  const regs = attempt(() => hookRegistrations(root));
  const scripts = (list) => list && new Set(list.map((r) => r.script)).size;
  const measured = {
    agents: markdown('agents'),
    commands: markdown('commands'),
    skills: attempt(() => readdirSync(join(plugin, 'skills')).filter((d) => existsSync(join(plugin, 'skills', d, 'SKILL.md'))).length),
    hook_scripts: scripts(regs),
    hook_registrations: regs?.length,
    // The security-* scripts that run before a tool call can refuse it.
    blocking_guards: scripts(regs?.filter((r) => r.event === 'PreToolUse' && r.script.startsWith('security-'))),
    mcp_tools: attempt(() => serverTools(plugin).length),
  };
  return {
    schema: 'nxtg-forge-counts.v1',
    product: 'forge-plugin',
    version: JSON.parse(readFileSync(join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')).version,
    counts: Object.fromEntries(Object.entries(measured).filter(([, n]) => Number.isInteger(n) && n > 0)),
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify(measure(process.argv[2] ? resolve(process.argv[2]) : REPO), null, 2));
}
