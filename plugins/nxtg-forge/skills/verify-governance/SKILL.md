---
name: verify-governance
description: >
  Adjudicate a flagged governance concern with evidence, then issue a JUSTIFIED or
  REVERT verdict. Use when a Forge hook gives a note ("Forge advice"),
  when a test-vs-implementation mismatch is suspected, when a change
  might be out of directive scope, or when the user asks to verify/justify a code or test
  change. Reads the real implementation before ruling — it never guesses.
when_to_use: >
  Trigger phrases: "verify governance", "verify this concern", "is this test change
  justified", "did I break scope", "governance violation", "as any flagged", "test
  expects X but code returns Y", "justify or revert". Also after the governance-check hook
  has given a note after an edit.
user-invocable: true
allowed-tools: Read, Grep, Glob, Bash(grep:*), Bash(jq:*), Bash(git:*), Bash(cat:*), Bash(curl:*)
---

# Verify Governance Skill

Adjudicates a governance concern by reading the **actual** source, comparing it to what was
flagged, and returning an evidence-backed verdict: **JUSTIFIED** (proceed) or **REVERT**.

The `governance-verifier` agent handles the same kind of concern in a context of its own; no hook starts it. Use this skill for a quick in-session ruling; delegate to the
agent when the concern needs its own isolated context.

## When to Use

- A Forge advisory hook gave a note after an edit ("Forge advice, nothing is blocked. ...").
- You changed a test assertion and need to prove it matches the implementation.
- You suspect a change drifted outside the current directive scope.
- The user asks "is this justified?" / "should I revert this?".

## What the hooks actually emit (ground truth)

`hooks/scripts/governance-check.sh` is a **PostToolUse (Write/Edit/NotebookEdit) advisory** hook. It
**always exits 0 and never blocks**. It looks only at **the lines that the edit added**, skips test files,
and gives Claude a note on two points:

| Rule | What it means | Quiet when |
|------|---------------|------------|
| `as-any` | a cast `as any` in a `.ts`, `.tsx`, `.mts` or `.cts` file | it stands in a comment or in quoted text |
| `localhost` | a fixed `localhost:PORT` in a source file or a notebook cell | the line asks the environment first, or it is a comment |

The note names the file, the rule and the lines, never text from the file. It also goes into `.claude/governance.json`
`sentinelLog` as a `WARN` entry (`category: code-quality`). `FORGE_QUIET_HOOKS=1` switches it off.
There is no test-mismatch detector and no scope detector in this hook.
Test-mismatch and scope concerns are *your* judgment call or the agent's, grounded in the steps below.

## Procedure

### Step 1 — Identify the concern

Read back the exact hook line or user claim. Pin down:
- **File + line(s)** named in the flag.
- **Concern class**: `code-quality` (the two rules above), `test-mismatch`, or `scope-creep`.
- **The specific assertion** (e.g. "test expects `undefined`, code returns `null`").

### Step 2 — Gather evidence from real source

Test-vs-implementation mismatch — read the function's real return path:
```bash
grep -n "functionName" src/path/to/impl.ts          # find the definition
grep -n -A6 "functionName" src/path/to/impl.ts       # inspect the return type + body
```

Code-quality flag — confirm the flagged construct is real (not in a comment/string):
```bash
grep -n 'as any' src/path/to/file.ts                 # verify line(s) the hook reported
```

Scope concern — the directive is the authority, **not** the workstreams array:
```bash
jq -r '.constitution.directive // .project.vision // .vision // "none"' .claude/governance.json   # the binding scope statement; init writes project.vision
jq -r '.workstreams[]?.id // "none"' .claude/governance.json # may be empty ([]) — that is NOT a violation
```

If behavior may have changed recently, check history before ruling:
```bash
git log --oneline -5 -- src/path/to/impl.ts
git show HEAD:src/path/to/impl.ts | grep -n "functionName"
```

### Step 3 — Issue the verdict

Cite specific line numbers. One verdict, one reason, one action.

```markdown
## Governance Verification Report

**Concern**: <what was flagged>
**Source**: <hook name / manual>

### Evidence
| File | Line | Finding |
|------|------|---------|
| src/foo.ts | 42 | `getTask(id): Task \| null` returns `null` |

### Verdict: ✅ JUSTIFIED
**Reasoning**: line 42 explicitly returns `null`; the test change matches.
**Action**: Proceed. No implementation change needed.
```

Or:
```markdown
### Verdict: ❌ REVERT RECOMMENDED
**Reasoning**: the test expected `undefined` per TS convention; the impl regressed to `null`.
**Action**: Revert the test; fix the implementation to return `undefined`.
```

If evidence is inconclusive, **recommend manual review — do not auto-proceed.**

### Step 4 — Log the verdict (only if the dashboard API is up)

Optional. The forge-ui Express API on port 5051 exposes `POST /api/governance/sentinel`; it
requires `type`, `source`, `message` (400 otherwise) and is only reachable while
`forge-ui` (`npm run dev` / the dashboard) is running. Since forge-ui **v3.4.1** every `/api`
route needs this install's access token (forge-ui `docs/api/LOCAL-CLIENT-AUTH.md`), so send it
the way that doc's §3 shows for a server that is already running:
```bash
# forge-ui sentinel (local-client auth, forge-ui v3.4.1+)
# The token is read from its file inside the pipe: printf is a shell builtin, so the value
# never appears in any process's argv, on the terminal, or in the transcript.
FORGE_UI_API="${FORGE_UI_API:-http://127.0.0.1:5051}"
f="${FORGE_UI_SECRET_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/nxtg-forge/ui-secret}"
printf 'header = "Authorization: Bearer %s"\n' "$(cat "$f")" |
  curl -s -m 10 -K - -o /dev/null -w 'sentinel: HTTP %{http_code}\n' \
    -X POST "$FORGE_UI_API/api/governance/sentinel" \
    -H "Content-Type: application/json" \
    -d '{"type":"INFO","severity":"low","source":"verify-governance",
         "message":"Verification complete: change JUSTIFIED",
         "context":{"verdict":"JUSTIFIED","file":"src/foo.ts"}}'
```
`HTTP 200` = logged. `HTTP 401` = no token (the file is missing or holds another install's
token). `HTTP 000` = the server is down. In every case, skip it: the advisory hooks already write
the file directly, so do not block the verdict on a failed curl.

## Worked Example — code-quality flag

The note after an edit:
```
Forge advice, nothing is blocked. In "api-client.ts": lines 88, 141: a cast to "any" switches the type
checker off (as-any). Act on it only where it fits the task.
```
Evidence gathered:
```bash
grep -n 'as any' src/services/api-client.ts
# 88:    const data = res.body as any;
# 141:   return payload as any;
```
Both are real, uncommented casts in production code. Verdict:
```markdown
### Verdict: ❌ REVERT RECOMMENDED
**Reasoning**: lines 88 and 141 use `as any`, defeating type safety in a public service.
**Action**: Type `res.body` via the response DTO; give `payload` its declared return type.
```

## Worked Example — test-vs-implementation mismatch

Claim: "test now uses `toBeNull()` but was `toBeUndefined()` — is that right?"
```bash
grep -n -A2 "getTask" src/core/TaskQueue.ts
# 98: getTask(taskId: string): AgentTask | null {
# 100:   return queuedTask?.task || null;
```
```markdown
### Verdict: ✅ JUSTIFIED
**Reasoning**: `getTask` returns type `AgentTask | null` and returns `null` (line 100).
The `toBeNull()` assertion matches the contract.
**Action**: Proceed with the test update. No implementation change.
```

## Gotchas

- **No slash command backs this.** There is no `/verify-gov` and no `commands/verify-governance.md`
  file. Invocation is the skill name only (`user-invocable: true`). Don't tell the user to run a
  command that doesn't exist; for a background/isolated ruling, hand off to the `governance-verifier` agent.
- **The governance-check hook never blocks.** It exits 0 unconditionally. Old phrasing like "hook
  stopped continuation" / "PostToolUse blocked" does not apply to it — that hook is purely advisory.
  The only **blocking** hooks (exit 2) are the four `security-*-guard.sh` PreToolUse guards, which
  are a different concern class this skill does not adjudicate.
- **That hook skips test files.** It never fires on `*.test.*` / `*.spec.*` / `__tests__`, so a
  "test assertion inconsistency" is never emitted by `governance-check.sh`. Treat test-mismatch as a
  human/agent judgment grounded in the implementation — not as a hook output.
- **Empty `workstreams` is normal, not a violation.** `.claude/governance.json` `workstreams` is
  often `[]`. `jq '.workstreams[].id'` returning nothing means "no workstreams defined," not
  "out of scope." Scope authority is the directive: `.constitution.directive`, or `.project.vision` as
  `/nxtg-forge:init` writes it. No directive at all means there is no scope to judge by: say so.
- **The sentinel curl needs a live server.** `POST /api/governance/sentinel` is served by forge-ui
  on port 5051, up only when the dashboard is running. It 400s without `type`+`source`+`message`.
- **Since forge-ui v3.4.1 it also needs the token, and the token must stay secret.** Use the
  Step 4 recipe as written. Never `echo`/`cat` the token, never put it in `-H "Authorization: ..."`
  (that puts it on curl's argv, visible in `ps`), and never run forge-ui's `print-auth-url` through
  Claude (it prints the token).
  If it's down, the hooks' own `append_sentinel_log` has already written to `.claude/governance.json` —
  never fail a verdict because the HTTP log didn't land.
- **`.claude/governance.json` is the read authority, forge-orchestrator's `.forge/state.json` is a
  different store.** This skill reads governance state under `.claude/`; do not conflate it with the
  Rust orchestrator's `.forge/` state.

## Related

- **`governance-verifier` agent** — the same check in a context of its own; no hook starts it.
- **`hooks/scripts/governance-check.sh`** — the advisory source of `code-quality` flags.
- **`crucible-audit` skill** — for auditing whether the *test suite itself* catches real bugs
  (a superset concern), when the question is test quality rather than one flagged change.
