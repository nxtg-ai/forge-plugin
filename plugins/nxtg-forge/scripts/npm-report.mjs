#!/usr/bin/env node
// npm reports for Forge's commands and agents, run so that the settings of the open project do not count
// (servers/governance-mcp/project-npm.mjs says why and how).
//
//   node npm-report.mjs audit [--omit=dev]        npm audit --json
//   node npm-report.mjs outdated                  JSON: name, current (locked), wanted, latest
//   node npm-report.mjs ls [--all] [--long] [--depth=N]     npm ls --json, of what is installed
//
// Prints JSON, or one line "not measured: <reason>" and exit 1.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasLock, npmList, npmOnCopy, npmOutdated } from '../servers/governance-mcp/project-npm.mjs';
import { findApplicationRoot } from '../servers/governance-mcp/tools.mjs';

const ALLOWED = { audit: /^--omit=(dev|optional|peer)$/, outdated: /^$/, ls: /^(--all|--long|--depth=\d+)$/ };

export function report(cwd, [what, ...args]) {
  if (!(what in ALLOWED)) return { raw: null, reason: 'use audit, outdated or ls' };
  const bad = args.find((a) => !ALLOWED[what].test(a));
  if (bad !== undefined) return { raw: null, reason: `${what} does not take ${JSON.stringify(bad)}` };
  const root = findApplicationRoot(cwd);
  if (what === 'ls') return npmList(root, ['--json', ...args]);
  if (what === 'outdated') return npmOutdated(root);
  if (!hasLock(root)) return { raw: null, reason: 'there is no package-lock.json or npm-shrinkwrap.json to audit' };
  const r = npmOnCopy(root, ['audit', '--json', '--package-lock-only', ...args]);
  return r.reason || r.raw ? r : { raw: null, reason: 'npm gave no answer' };
}

const self = (() => { try { return realpathSync(process.argv[1] || ''); } catch { return ''; } })();
if (self && self === realpathSync(fileURLToPath(import.meta.url))) {
  const { raw, reason } = report(process.env.CLAUDE_PROJECT_DIR || process.cwd(), process.argv.slice(2));
  process.stdout.write(reason ? `not measured: ${reason}\n` : `${raw}\n`);
  process.exitCode = reason ? 1 : 0;
}
