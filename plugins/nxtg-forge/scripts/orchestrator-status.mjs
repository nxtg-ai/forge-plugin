#!/usr/bin/env node
// The orchestrator line in /nxtg-forge:status, decided by code (DIRECTIVE-NXTG-20261013-20, alpha run 4 F-N).
// In run 3 and run 4 the model got the same `forge_get_state` error and the same status.md text, and printed
// different lines. So the model no longer decides: this script starts the same launcher Claude Code starts
// (servers/orchestrator-mcp/start.sh), asks it over MCP for its tools and for forge_get_state, and maps
// those results to one exact line. The command prints the line as given.
//
//   node orchestrator-status.mjs [--project <dir>]   ->   orchestrator=<state>\nline=<line>
//
// States: not_installed (the server answered tools/list without forge_get_state: the launcher's stand-in),
// not_initialized (the tool says the project is not initialized), connected (the tool returned state), and
// error (the server never answered tools/list — it hung, crashed or printed garbage — or the tool failed for
// another reason). A forge that is installed but silent is never reported as not installed.
// no_bash: the launcher could not be started, because there is no bash on the PATH (native Windows, mostly).
// The --json "orchestrator" value is the state.
import { spawn } from 'node:child_process';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, realpathSync } from 'node:fs';

export const LINES = {
  not_installed: '○ **Not connected** — add multi-agent orchestration: `curl -fsSL https://forge.nxtg.ai/install.sh | sh`, then start a new Claude Code session',
  not_initialized: '◐ **Connected; not initialized here** — run `forge init` in this project',
  connected: '● **Connected**',
  error: '◐ **Connected; state unavailable** — `forge_get_state` failed: ',
  no_response: '◌ **Orchestrator did not respond** — its MCP server started but never answered; run `forge mcp` in a terminal to see why, then start a new Claude Code session',
  no_bash: '○ **Not connected** — the orchestrator server starts with `bash`, and no `bash` is on the PATH. Native Windows is not supported yet; on Windows, use WSL',
};
// The orchestrator's not-initialized message, e.g. "Forge is not initialized. Run `forge init` in this project first."
const NOT_INITIALIZED = /\bnot initiali[sz]ed\b/i;

// Pure: tool names from tools/list (null when the server never answered it), and the forge_get_state result
// ({ isError, text }) or null if that call never returned. Returns { state, line }.
export function classify({ tools, getState, noBash }) {
  if (noBash) return { state: 'no_bash', line: LINES.no_bash };
  if (!Array.isArray(tools)) return { state: 'error', line: LINES.no_response };
  if (!tools.includes('forge_get_state')) return { state: 'not_installed', line: LINES.not_installed };
  if (!getState) return { state: 'error', line: `${LINES.error}no answer` };
  const text = String(getState.text ?? '').trim();
  if (getState.isError) {
    if (NOT_INITIALIZED.test(text)) return { state: 'not_initialized', line: LINES.not_initialized };
    return { state: 'error', line: `${LINES.error}${text.split('\n')[0].slice(0, 160) || 'no message'}` };
  }
  return { state: 'connected', line: LINES.connected };
}

// The text of a tools/call reply, whether the failure came as an MCP tool error or a JSON-RPC error.
export function toolResult(reply) {
  if (!reply) return null;
  if (reply.error) return { isError: true, text: String(reply.error.message ?? '') };
  const r = reply.result ?? {};
  const text = (Array.isArray(r.content) ? r.content : []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
  return { isError: r.isError === true, text };
}

// Starts the launcher and asks it, over MCP stdio, for tools/list and forge_get_state.
export function probe({ root, launcher, timeoutMs = Number(process.env.FORGE_ORCHESTRATOR_TIMEOUT_MS) || 8000 }) {
  return new Promise((done) => {
    // Only absolute entries: through "." a program named bash in the project would be started.
    const absolute = (process.env.PATH ?? '').split(delimiter).filter((d) => isAbsolute(d)).join(delimiter) || '/usr/local/bin:/usr/bin:/bin';
    const child = spawn('bash', [launcher], { cwd: root, env: { ...process.env, PATH: absolute, FORGE_PROJECT_ROOT: root }, stdio: ['pipe', 'pipe', 'ignore'] });
    const replies = new Map();
    let buf = '';
    let finished = false;
    let noBash = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      const list = replies.get(2)?.result?.tools;
      const info = replies.get(1)?.result?.serverInfo;
      done({ tools: Array.isArray(list) ? list.map((t) => t?.name) : null, getState: toolResult(replies.get(3)), server: info ? { name: String(info.name ?? ''), version: String(info.version ?? '') } : null, noBash });
    };
    const timer = setTimeout(finish, timeoutMs);
    const send = (m) => { try { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); } catch { /* exited */ } };
    child.on('error', () => {
      // A project folder that is not there gives the same ENOENT, so look for bash itself.
      noBash = !absolute.split(delimiter).some((d) => ['bash', 'bash.exe'].some((f) => existsSync(join(d, f))));
      finish();
    });
    child.stdin.on('error', () => {}); // a launcher that exits at once must not crash the probe
    child.on('exit', finish);
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const lineText = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(lineText); } catch { continue; }
        if (m.id === undefined) continue;
        replies.set(m.id, m);
        if (m.id === 1) {
          send({ method: 'notifications/initialized' });
          send({ id: 2, method: 'tools/list', params: {} });
        } else if (m.id === 2) {
          const names = (m.result?.tools ?? []).map((t) => t.name);
          if (names.includes('forge_get_state')) send({ id: 3, method: 'tools/call', params: { name: 'forge_get_state', arguments: {} } });
          else finish();
        } else if (m.id === 3) finish();
      }
    });
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'nxtg-forge-status', version: '1' } } });
  });
}

async function main(argv) {
  const i = argv.indexOf('--project');
  const root = resolve(i >= 0 ? argv[i + 1] : (process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  const launcher = process.env.FORGE_ORCHESTRATOR_LAUNCHER
    || join(dirname(fileURLToPath(import.meta.url)), '..', 'servers', 'orchestrator-mcp', 'start.sh');
  const { state, line } = classify(await probe({ root, launcher }));
  process.stdout.write(`orchestrator=${state}\nline=${line}\n`);
  return 0;
}

const self = (() => { try { return realpathSync(process.argv[1] || ''); } catch { return ''; } })();
if (self && self === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
