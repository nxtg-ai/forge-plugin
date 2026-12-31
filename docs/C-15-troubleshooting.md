# Troubleshooting

Common issues and fixes for forge-ui, the forge CLI, and the plugin. If something isn't working, it's probably one of these.

---

## Dashboard Issues

### Dashboard won't load — blank page or "Cannot connect"

**Symptom**: `http://localhost:5050` shows a blank page, connection refused error, or the page never finishes loading.

**Fix**:
```bash
# first time: git clone --branch stable https://github.com/nxtg-ai/forge-ui && cd forge-ui && npm install
cd forge-ui
npm run dev
```

The first visit asks for the access token: run `npx tsx src/server/auth/print-auth-url.ts` in the forge-ui folder and open the link it prints (the token is in `~/.config/nxtg-forge/ui-secret`).

Both services must be running: Vite UI on port 5050 and the API server on port 5051. The `npm run dev` command starts both.

Check what's actually running:
```bash
ss -tlnp | grep 505
```

Expected output:
```
LISTEN 127.0.0.1:5050   # Vite UI
LISTEN 127.0.0.1:5051   # API server
```

If port 5051 is missing, the API server failed to start. Check for TypeScript errors:
```bash
npx tsx src/server/api-server.ts
```

---

### Dashboard loads but shows "Disconnected"

**Symptom**: The UI loads but the top-right indicator shows "Disconnected" (red or grey dot). The Dashboard tab shows no data.

**Cause**: The WebSocket connection from the browser to `ws://localhost:5051/ws` failed.

**Fix 1 — Check the API server is running:**
```bash
curl -H "Authorization: Bearer $(cat ~/.config/nxtg-forge/ui-secret)" http://localhost:5051/api/health
# Expected: HTTP 200 (401 means the token is missing or wrong)
```

**Fix 2 — Check for origin mismatch:**
The WebSocket server only accepts connections from allowlisted origins. If you're accessing on a non-standard port or custom URL, the server will reject the connection.

Default allowed origins:
- `http://localhost:5050`
- `http://127.0.0.1:5050`
- `http://localhost:5051`
- `http://127.0.0.1:5051`

To allow other origins, set `ALLOWED_ORIGINS` in the environment when you start forge-ui. It replaces the defaults, so list the local origins you still use:
```bash
ALLOWED_ORIGINS=http://192.0.2.10:5050,http://localhost:5050,http://127.0.0.1:5050 npm run dev
```

**Fix 3 — Check for a firewall block (WSL2):**
See [Can't access from other devices (WSL2)](#cant-access-from-other-devices-wsl2) below.

---

### No governance data — HUD shows empty or placeholder values

**Symptom**: The Governance HUD in the right sidebar shows dashes, zeros, or "No data available".

**Cause**: The forge-orchestrator isn't running in your project, or forge-ui can't find `.forge/state.json`.

**Fix**:
```bash
# In your project directory
forge init          # Creates .forge/ if missing
forge plan --generate  # Generates tasks and state
```

Then verify:
```bash
forge status        # Should show task board
```

If the orchestrator is running but the HUD is still empty, check `GET /api/governance/state`:
```bash
curl http://localhost:5051/api/governance/state
```

---

### Command palette backdrop stuck (cosmetic)

**Symptom**: After closing the command palette with `Esc`, a dark overlay remains and blocks clicks on the Governance HUD.

**Fix**: Click anywhere in the main content area to dismiss the overlay.

**Status**: Known cosmetic issue (P2). Workaround is effective.

---

## Terminal Issues

### Infinity Terminal shows blank / never connects

**Symptom**: The Terminal tab loads but the terminal area is blank, or it keeps showing "Connecting..."

**Fix 1 — Confirm the PTY bridge is running:**
```bash
curl http://localhost:5051/api/health
```

If this fails, the API server isn't running. See [Dashboard won't load](#dashboard-wont-load--blank-page-or-cannot-connect).

**Fix 2 — Check node-pty is installed:**
```bash
ls node_modules/node-pty
```

If missing:
```bash
npm install
```

**Fix 3 — WSL2 shell detection:**
The PTY bridge tries to detect your shell from `SHELL` environment variable, defaulting to `bash`. If you're using `zsh` or `fish`, set it explicitly:
```bash
# In .env
SHELL=/usr/bin/zsh
```

---

### Terminal session lost after browser refresh

**Symptom**: Refreshing the browser starts a new terminal session instead of reconnecting to the existing one.

**Cause**: The session ID wasn't preserved across the navigation. The Infinity Terminal connects using a session ID stored in the browser.

**Fix**: The session ID is stored in `sessionStorage` per tab. Use the same tab (don't close and reopen — just refresh). If you need to close and reopen:
1. Note the session ID shown in the terminal header
2. When you reopen, the `useSessionPersistence` hook automatically attempts reconnection using the stored ID

**Background**: Sessions persist as long as the API server process is running. If you restart `npm run dev`, all sessions are cleared (they lived in memory).

---

### Terminal input not responding / keys not registering

**Symptom**: The terminal appears connected but keystrokes don't appear or commands don't execute.

**Fix 1 — Click inside the terminal pane** to ensure it has focus. xterm.js requires explicit focus.

**Fix 2 — Check PTY process is alive:**
```bash
ps aux | grep pty
```

**Fix 3 — Resize the window.** Sometimes xterm.js and the PTY disagree about terminal dimensions after a resize. Drag the panel border slightly to trigger a SIGWINCH.

---

## Multi-Device / Remote Access Issues

### Can't access from other devices (WSL2)

**Symptom**: `http://192.0.2.10:5050` times out when accessed from Windows, phone, or another machine.

**Root cause**: forge-ui listens on `127.0.0.1` only unless started with `FORGE_UI_HOST=0.0.0.0` (and `ALLOWED_ORIGINS`, see below). After that, Windows Firewall can still block inbound connections to WSL2.

**Fix — Add a Windows Firewall rule** (PowerShell as Administrator):
```powershell
New-NetFirewallRule `
  -DisplayName "NXTG Forge Dashboard" `
  -Direction Inbound `
  -LocalPort 5050,5051 `
  -Protocol TCP `
  -Action Allow
```

Find your WSL2 IP:
```bash
ip addr show eth0 | grep 'inet ' | awk '{print $2}' | cut -d/ -f1
```

Then access via `http://<wsl2-ip>:5050` from any device on the same network.

---

### Dashboard loads but WebSocket disconnects on non-localhost access

**Symptom**: Dashboard loads from a remote device, but shows "Disconnected" immediately.

**Root cause**: The remote origin isn't in the WebSocket allowlist.

**Fix**: Start the dev server with `FORGE_UI_HOST` and `ALLOWED_ORIGINS` set:
```bash
FORGE_UI_HOST=0.0.0.0 ALLOWED_ORIGINS=http://192.0.2.10:5050,http://localhost:5050,http://127.0.0.1:5050 npm run dev
```

Use `<your-lan-ip>` in place of `192.0.2.10`. Use forge-ui v3.5.13 or later for this. Earlier versions use a Vite release that can let anyone on the network run code on your machine in this mode ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)). Every API and WebSocket request still needs the access token; the page itself and its source files do not.

---

### `VITE_API_URL` set — breaks multi-device access

**Symptom**: Dashboard works on localhost but API calls fail from other devices (wrong hostname in requests).

**Root cause**: A `VITE_API_URL` or `VITE_WS_URL` environment variable is hardcoding `localhost` into the client bundle.

**Fix**: Remove these from `.env`:
```bash
# WRONG — do not set these
# VITE_API_URL=http://localhost:5051
# VITE_WS_URL=ws://localhost:5051

# Correct: leave unset. Vite proxy handles routing automatically.
```

The UI uses relative URLs (`/api/...`) which Vite proxies to the API server. This works from any device because the browser resolves them relative to whatever host it loaded the page from.

---

## CLI / Orchestrator Issues

### `forge` runs the wrong binary (Python collision)

**Symptom**: Running `forge` gives a Python error or unexpected output about "forge-alchemy" or similar Python tools.

**Root cause**: Another program named `forge` (for example from `pip install forge`) appears before the NXTG `forge` in your PATH. The installer puts NXTG `forge` in `~/.local/bin/`.

**Fix — Check PATH order:**
```bash
which forge
# Should be: ~/.local/bin/forge
```

**Fix — Reorder PATH** (add to `~/.bashrc` or `~/.zshrc`):
```bash
export PATH="$HOME/.local/bin:$PATH"
```

**Fix — Use the explicit path:**
```bash
~/.local/bin/forge status
```

**Fix — Uninstall the Python package:**
```bash
pip uninstall forge
```

---

### `forge plan --generate` produces shallow tasks with no file assignments

**Symptom**: The generated plan has 15-20 generic tasks like "Implement core functionality" with no specific files, no dependencies, and no acceptance criteria.

**Root cause**: The brain is set to `rule-based`, which is free and works without a model. It makes one task per `##` heading of your SPEC.md.

**Fix 1: keep the free brain and write more into SPEC.md.** Use one heading per piece of work, and name its files under the heading:
```markdown
## Build the login page
Files: src/login.rs, src/session.rs
```

**Fix 2: switch to the OpenAI brain.** It does not ask for a key. Set `OPENAI_API_KEY` first ([where](C-07-brain-config.md#api-key-setup)):
```bash
forge config brain openai
```

**Then generate the plan again, without the old tasks.** `forge plan --generate` keeps the tasks that are there: forge 1.10.0 and later adds what is new, and an older forge adds every task a second time. When no forge runs in the project and you do not need the old tasks:
```bash
mv .forge/tasks .forge/tasks.old
forge plan --generate
```

The OpenAI brain produces tasks with:
- Specific file assignments (`locked_files`)
- Dependency chains (`depends_on`)
- Measurable acceptance criteria
- Agent assignments (claude/codex/gemini per role)

---

### A task shows completed, but no file is there

**Symptom**: `forge run`, `forge start` or `forge dashboard` without `--pty` reports a task as completed, but the file it should write is missing. After `forge run --task` or `forge start`, the tool's answer in `.forge/results/T-001.txt` says that writing was refused.

**Cause**: Until you change it, forge starts Claude Code, Codex CLI and Antigravity CLI (`agy`) with the permissions `safe`, and `safe` is read-only. The tool ends without an error, so forge counts the task as completed. If your own settings of a tool already let it write, you may not see this.

**Fix**: See in `forge status` which tool has the task. Let that tool write, then run the task again:
```bash
forge config claude.permissions yolo     # or codex.permissions; for agy: gemini.permissions
forge run --task T-001 --agent claude    # or codex; for agy: gemini
```
With `yolo` the tool can write files and run commands without asking, so do this only in a project you trust. `forge config claude.permissions safe` takes it back.

**Status**: Known in forge 1.10.0 and 1.11.0. A coming version will no longer call such a task completed, for all three tools, and will name the command that lets the tool write.

---

### `forge dashboard` — agents not launching / PTY errors

**Symptom**: The TUI dashboard starts but agent PTY panes show errors or never connect.

**Fix 1 — Log in to each AI tool first (one-time setup):**
```bash
claude   # → authenticate with Anthropic
codex    # → authenticate with OpenAI
agy      # → authenticate with Google (Antigravity, driven by the Gemini adapter)
```

Then restart:
```bash
forge dashboard --pty
```

**Fix 2 — Check the tool is in PATH:**
```bash
which claude
which codex
which agy
```

If any are missing, install them:
- Claude Code: `npm install -g @anthropic-ai/claude-code`
- Codex CLI: `npm install -g @openai/codex`
- Antigravity (`agy`), which the Gemini adapter drives: install it from Google's Antigravity distribution.

---

### MCP server not starting / "tool not found" in Claude Code

**Symptom**: Claude Code shows "forge_get_tasks not found" or the forge MCP tools are unavailable.

**Fix 1 — Install the companion plugin.** The orchestrator tools come from the `nxtg-forge-orchestrator` plugin, not from `nxtg-forge` or a project `.mcp.json`:
```bash
claude plugin install nxtg-forge-orchestrator@nxtg-forge
```
Then start a new Claude Code session.

**Fix 2 — Test the MCP server directly:**
```bash
echo '{"jsonrpc":"2.0","method":"initialize","params":{},"id":1}' | forge mcp
```

Expected: a JSON response with `serverInfo` containing `"name":"forge-mcp"`.

**Fix 3 — Confirm `forge init` was run** in the project directory. The MCP server needs `.forge/state.json` to exist.

**Fix 4 — Check forge binary is in PATH for Claude Code:**
```bash
which forge
```

The companion plugin's launcher looks for `forge` on the PATH Claude Code inherits and in the installer's location. If it finds another program named `forge` first, set `FORGE_BIN` to the NXTG forge path (for example `~/.local/bin/forge`) before starting Claude Code.

---

## Plugin Issues

### `/nxtg-forge:status` command not found

**Symptom**: Typing `/nxtg-forge:status` in Claude Code gives "command not found" or similar.

**Fix**: The forge plugin must be installed in Claude Code:
```bash
claude plugin marketplace add nxtg-ai/forge-plugin
claude plugin install nxtg-forge
```

After installation, restart Claude Code and the commands will be available.

---

### Plugin commands run but produce no output

**Symptom**: Running a plugin command completes but shows blank output or generic placeholder text.

**Root cause**: The MCP server isn't connected, so the plugin falls back to placeholder responses.

**Fix**: For orchestrator tools, install the companion plugin (see [MCP server not starting](#mcp-server-not-starting--tool-not-found-in-claude-code) above) and run `forge init` in the current project.

---

### Checks say "not measured" and name `/bin/bash` or `/bin/sh`

**Symptom**: The health score, the code metrics or the security scan says "not measured", with a reason such as `/bin/bash, wc not available`. Or `/nxtg-forge:status` says that no `bash` is on the PATH.

**Root cause**: These checks run standard Unix tools. Native Windows does not have them, and native Windows is not supported yet.

**Fix**: On Windows, install and run Claude Code and the plugin inside WSL. On Linux and macOS, install the tool that the message names.

A check that is "not measured" does not count toward the score, so a score from native Windows rests on fewer checks.

---

## Coverage / CI Issues

### Branch coverage below threshold

**Symptom**: CI fails with `Coverage for branches (X%) does not meet global threshold (75%)`.

**Fix**: Add branch-covering tests for the lowest-coverage files. Find them:
```bash
npm run test:coverage 2>&1 | grep -E "^\s+\S+\.ts" | sort -t'|' -k3 -n | head -10
```

Files at 0% branch coverage almost always have untested error paths. The `error instanceof Error ? error.message : "Unknown error"` pattern in catch blocks is the most common culprit — test it with both an `Error` instance and a non-Error throw.

Do **not** lower the threshold to fix this. Add real tests.

---

## Getting More Help

- **GitHub Issues**: https://github.com/nxtg-ai/forge-ui/issues
- **Docs**: https://forge.nxtg.ai/forge/docs

When filing a bug report, include:
1. `forge --version` output
2. Node.js version: `node --version`
3. OS: WSL2/Linux/macOS
4. The full error message (not a screenshot — paste the text)
5. Steps to reproduce
