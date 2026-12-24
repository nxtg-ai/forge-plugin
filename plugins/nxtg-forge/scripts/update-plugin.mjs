#!/usr/bin/env node
// Updates the installed Forge plugins, for /nxtg-forge:update. It asks Claude Code what is installed and acts on
// exactly those names and scopes. Installs from before v3.6.0 have an earlier name (forge@forge, or
// nxtg-forge@forge), which `claude plugin update` does not find any more: those are moved to
// nxtg-forge@nxtg-forge, the new one installed first and the old one removed after that has worked.
//
//   node update-plugin.mjs [--check]      --check changes nothing but the local copy of the marketplace list
//
// Prints key=value lines; exit 0 when everything asked for was done, 1 when something failed.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'nxtg-ai/forge-plugin';
const NAME = 'nxtg-forge';
const PLUGINS = [`${NAME}@${NAME}`, `nxtg-forge-orchestrator@${NAME}`];

function claude(args, cwd) {
  const r = spawnSync('claude', ['plugin', ...args], { cwd: cwd || undefined, encoding: 'utf8', timeout: 180000 });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  return { ok: r.status === 0, out: r.stdout ?? '', last: r.error ? r.error.message : text.split('\n').pop() };
}
function list(args) {
  const r = claude([...args, '--json']);
  try { const v = JSON.parse(r.out); if (Array.isArray(v)) return v; } catch { /* reported below */ }
  throw new Error(`claude plugin ${args.join(' ')} --json gave no list: ${r.last}`);
}

// What is installed from our repository: `current` has the present names, `old` has an earlier one.
export function sort(plugins, marketplaces) {
  const ours = new Set(marketplaces.filter((m) => String(m.repo ?? m.url ?? '').toLowerCase().replace(/^https:\/\/github\.com\/|\.git$/g, '') === REPO).map((m) => m.name));
  const mine = plugins.filter((p) => ours.has(String(p.id).split('@').pop()));
  return { current: mine.filter((p) => PLUGINS.includes(p.id)), old: mine.filter((p) => !PLUGINS.includes(p.id)), oldNames: [...ours].filter((n) => n !== NAME), known: ours.has(NAME) };
}

function main(argv) {
  const say = (k, v) => process.stdout.write(`${k}=${v}\n`);
  let failed = false;
  const step = (label, args, cwd) => {
    const r = claude(args, cwd);
    if (!r.ok) { failed = true; say('failed', `${label}: ${r.last}`); }
    return r.ok;
  };
  const { current, old, oldNames, known } = sort(list(['list']), list(['marketplace', 'list']));
  for (const p of [...current, ...old]) say('installed', `${p.id} ${p.version} scope=${p.scope}${p.enabled === false ? ' disabled' : ''}`);
  if (!current.length && !old.length) { say('installed', 'none'); return 1; }

  const check = argv.includes('--check');
  if (known) step('marketplace update', ['marketplace', 'update', NAME]);
  if (known) {
    try {
      const at = list(['marketplace', 'list']).find((m) => m.name === NAME).installLocation;
      say('available', JSON.parse(readFileSync(join(at, '.claude-plugin', 'marketplace.json'), 'utf8')).plugins.find((p) => p.name === NAME).version);
    } catch { say('available', 'unknown'); }
  }
  if (old.length) say('old-name', old.map((p) => p.id).join(' '));
  if (check) return failed ? 1 : 0;

  for (const p of current) step(`update ${p.id}`, ['update', p.id, '--scope', p.scope], p.projectPath);
  if (old.length && (known || step('marketplace add', ['marketplace', 'add', REPO]))) {
    for (const p of old) {
      // Not removed unless the new one is there: with a failure the user keeps what worked.
      const have = current.some((c) => c.id === PLUGINS[0] && c.scope === p.scope && c.projectPath === p.projectPath);
      if (!have && !step(`install ${PLUGINS[0]}`, ['install', PLUGINS[0], '--scope', p.scope], p.projectPath)) continue;
      if (!have && p.enabled === false) step(`disable ${PLUGINS[0]}`, ['disable', PLUGINS[0], '--scope', p.scope], p.projectPath);
      if (step(`uninstall ${p.id}`, ['uninstall', p.id, '--scope', p.scope], p.projectPath)) say('moved', `${p.id} -> ${PLUGINS[0]} scope=${p.scope}`);
    }
    if (!failed) for (const n of oldNames) step(`marketplace remove ${n}`, ['marketplace', 'remove', n]);
  }
  for (const p of sort(list(['list']), list(['marketplace', 'list'])).current) say('now', `${p.id} ${p.version} scope=${p.scope}`);
  return failed ? 1 : 0;
}

const self = (() => { try { return realpathSync(process.argv[1] || ''); } catch { return ''; } })();
if (self && self === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { process.stdout.write(`failed=${e.message}\n`); process.exitCode = 1; }
}
