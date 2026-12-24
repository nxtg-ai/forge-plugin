// What a machine without bash or the Unix tools is told, native Windows above all: a check that cannot run is "not
// measured" with the right reason. It is never an empty answer, and never names a program that is there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDashboard, getTestResults, whichCmd } from '../tools.mjs';
import { classify, LINES } from '../../../scripts/orchestrator-status.mjs';
import * as status from '../../../scripts/status-report.mjs';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', 'orchestrator-status.mjs');
let tmp;
beforeEach(() => { tmp = realpathSync(mkdtempSync(join(tmpdir(), 'win-'))); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });
const put = (rel, body = '#!/bin/sh\n') => { const f = join(tmp, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); chmodSync(f, 0o755); return f; };

it('whichCmd finds name.exe on Windows, and only there', () => {
  const git = put('bin/git.exe');
  expect(whichCmd('git', join(tmp, 'bin'), 'win32')).toBe(git);
  expect(whichCmd('git', join(tmp, 'bin'), 'linux')).toBeNull();
  expect(whichCmd('jq', join(tmp, 'bin'), 'win32')).toBeNull();
});

describe('forge_run_tests', () => {
  it.each(['vitest', 'jest'])('%s is measured also when no other tool is on the PATH', (runner) => {
    put(`p/node_modules/.bin/${runner}`, `#!/bin/sh\nfor a; do case "$a" in --outputFile=*) echo '{"numPassedTests":1,"numFailedTests":0,"numTotalTests":1,"success":true}' > "\${a#*=}" ;; esac; done\n`);
    put('p/package.json', '{}'); mkdirSync(join(tmp, 'empty'));
    vi.stubEnv('PATH', join(tmp, 'empty'));
    expect(getTestResults(join(tmp, 'p'))).toMatchObject({ runner, parsed: { numPassed: 1, numTotal: 1 } });
  });

  it('finds pytest in a Windows environment folder', () => {
    put('p/.venv/Scripts/pytest.exe', '#!/bin/sh\necho "1 passed"\n'); mkdirSync(join(tmp, 'empty'));
    vi.stubEnv('PATH', join(tmp, 'empty'));
    expect(getTestResults(join(tmp, 'p'))).toEqual({ runner: 'pytest', raw: '1 passed', parsed: null });
  });
});

describe('the orchestrator without bash', () => {
  it('the script says that bash is missing, not that a server started', () => {
    mkdirSync(join(tmp, 'empty'));
    const r = spawnSync(process.execPath, [SCRIPT, '--project', tmp], { encoding: 'utf8', env: { ...process.env, PATH: join(tmp, 'empty') } });
    expect(r.stdout).toBe(`orchestrator=no_bash\nline=${LINES.no_bash}\n`);
    expect(LINES.no_bash).toContain('on Windows, use WSL');
  });

  it('a project folder that is not there is not a missing bash', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--project', join(tmp, 'gone')], { encoding: 'utf8' });
    expect(r.stdout).toBe(`orchestrator=error\nline=${LINES.no_response}\n`);
  });

  it('status.md names the value', () => {
    expect(readFileSync(resolve(dirname(SCRIPT), '..', 'commands', 'status.md'), 'utf8')).toContain('`no_bash`');
  });

  it('the report calls it a finding of its own, not a failing orchestrator', () => {
    const d = { health: { grade: 'A', checks: [] }, orchestrator: classify({ noBash: true }) };
    expect(status.findings(d).map((f) => [f.severity, f.issue])).toEqual([['MED', 'Orchestrator not started: no bash on the PATH']]);
    expect(status.verdict(d, status.findings(d))).not.toBe('AT RISK');
    expect(status.PLAIN_ORCHESTRATOR.no_bash).toMatch(/^NOT CONNECTED/);
  });
});

it('the dashboard link opens from a folder with a space in its name', async () => {
  vi.stubEnv('FORGE_TEST_MODE', '1'); vi.stubEnv('WSL_DISTRO_NAME', '');
  vi.stubEnv('TMPDIR', join(tmp, 'a b')); mkdirSync(join(tmp, 'a b')); mkdirSync(join(tmp, 'p'));
  const { path, browserUrl } = await generateDashboard(join(tmp, 'p'));
  if (browserUrl.startsWith('file://///wsl')) return; // on WSL the link names the Windows side
  expect(browserUrl).not.toContain(' ');
  expect(fileURLToPath(browserUrl)).toBe(path);
});
