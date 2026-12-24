#!/bin/bash
#
# CEO-LOOP Stop Hook — ORBIT Loop Persistence
#
# Keeps the CEO Decision Loop alive across iterations.
# When CEO-LOOP is active, intercepts Claude Code's Stop event,
# increments the iteration counter, reads progress context, and
# re-feeds an adaptive prompt to continue the ORBIT cycle.
#
# CRITICAL: This hook is a strict NO-OP when CEO-LOOP is not active.
# It must never interfere with normal Forge sessions.
#
# The state files are in the open project, and a project can come from someone else. So:
#   - An active state file alone starts nothing. The loop runs only in a session in which the user typed
#     /nxtg-forge:ceo-loop, which Claude Code records in the session transcript.
#   - jq reads the files, does the arithmetic and writes the output. No value from them becomes part of a program
#     text, of shell arithmetic or of a command.
#   - The limits are held to the range the command documents (1-50 rounds, 5-120 minutes).
#
# Claude Code hook contract:
#   - Exit 0: allow Claude to stop normally
#   - Output JSON {"decision":"block","reason":"..."}: re-feed prompt and continue
#

# Do NOT use set -e — we want to fail silently and pass through
# Do NOT use set -u — env vars may be absent

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="$(pwd)/.claude"
LOOP_STATE="$CLAUDE_DIR/ceo-loop-state.json"

# ── Guard 1: state file must exist, jq must be available ────────────────────
[ -f "$LOOP_STATE" ] || exit 0
command -v jq &>/dev/null || exit 0

# ── Guard 2: active must be true ────────────────────────────────────────────
[ "$(jq -r '.active == true' "$LOOP_STATE" 2>/dev/null)" = "true" ] || exit 0

# ── Guard 3: the user started the loop in this session ──────────────────────
# A typed command is a user row whose text starts with the command tags. Text that a tool read from a file is a
# tool_result and does not count; neither does text that only mentions the command.
INPUT=""
[ -t 0 ] || INPUT="$(cat 2>/dev/null)"
TRANSCRIPT="$(printf '%s' "$INPUT" | jq -r '.transcript_path // empty | strings' 2>/dev/null)"
[ -n "$TRANSCRIPT" ] && [ -f "$TRANSCRIPT" ] || exit 0
STARTED_HERE="$(grep -F 'nxtg-forge:ceo-loop</command-name>' -- "$TRANSCRIPT" 2>/dev/null | jq -R -r '
    fromjson? | select(.type == "user" and .isMeta != true) | .message.content
    | if type == "string" then . elif type == "array" then (.[] | select(.type? == "text") | .text) else empty end
    | strings | select(test("^\\s*(<command-message>[^<]*</command-message>\\s*)?<command-name>/?nxtg-forge:ceo-loop</command-name>"))
    | "yes"' 2>/dev/null | head -1)"
[ "$STARTED_HERE" = "yes" ] || exit 0

source "$SCRIPT_DIR/lib.sh"

# ── TURN: next state, and whether a limit has been reached ──────────────────
TURN="$(jq -c '
    def int($d): (if type == "string" then (tonumber? // $d) elif type == "number" then . else $d end) | if . >= 0 and . < 1000000000 then floor else $d end;
    def clamp($lo; $hi): if . < $lo then $lo elif . > $hi then $hi else . end;
    (.iteration | int(0)) as $i
    | (.max_iterations | int(20) | clamp(1; 50)) as $max
    | (.time_limit_minutes | int(30) | clamp(5; 120)) as $limit
    | (((.started_at | strings | sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdateiso8601? | (now - .) / 60 | floor) // 0)) as $elapsed
    | if $i >= $max or $elapsed >= $limit
      then {go: false, state: (.active = false)}
      else {go: true, state: (.iteration = $i + 1), n: ($i + 1), max: $max,
            trust: (.trust_level | if . == null then "standard" else tostring[0:40] end),
            right: (.correct_decisions | int(0)), wrong: (.incorrect_decisions | int(0))} end
' "$LOOP_STATE" 2>/dev/null)"
[ -n "$TURN" ] || exit 0

# Without a saved counter the loop would never reach its limit, so it ends here.
printf '%s' "$TURN" | jq '.state' | write_state_file "$LOOP_STATE" || exit 0
[ "$(printf '%s' "$TURN" | jq -r '.go')" = "true" ] || exit 0

# ── Progress context, all of it data for jq ─────────────────────────────────
regular() { [ -f "$1" ] && [ ! -L "$1" ]; }
PROGRESS=""
regular "$CLAUDE_DIR/ceo-loop-progress.md" && PROGRESS="$(head -30 "$CLAUDE_DIR/ceo-loop-progress.md" 2>/dev/null | head -c 20000)"
PENDING="[]"
regular "$CLAUDE_DIR/ceo-decisions-pending.json" && PENDING="$(jq -c '
    if type == "array" then . else [] end
    | {count: length, next: (.[0:3] | map((.title? // .description? // "unnamed") | tostring | .[0:200]) | join(", "))}' \
    "$CLAUDE_DIR/ceo-decisions-pending.json" 2>/dev/null)"
RETROGRADE=""
regular "$CLAUDE_DIR/ceo-loop-decisions.jsonl" && RETROGRADE="$(tail -1 "$CLAUDE_DIR/ceo-loop-decisions.jsonl" 2>/dev/null | jq -r '.retrograde.outcome // empty | tostring | .[0:200]' 2>/dev/null)"

# ── Output block decision ───────────────────────────────────────────────────
printf '%s' "$TURN" | jq -c --arg progress "$PROGRESS" --arg pending "$PENDING" --arg retro "$RETROGRADE" '
    (($pending | fromjson?) // {}) as $p0 | (if ($p0 | type) == "object" then $p0 else {} end) as $p
    | ($p.count // 0) as $count
    | (.right + .wrong) as $total
    | {decision: "block", reason: ([
        "You are the NXTG-Forge CEO-LOOP, iteration \(.n) of \(.max).",
        "Estimated budget remaining: ~\([100 - .n * 4, 0] | max)%.",
        "",
        $progress,
        "",
        (if $count > 0 then "Pending decisions: \($count) items awaiting review." + (if ($p.next // "") != "" then " Next up: \($p.next)." else "" end)
         else "Pending decisions: queue is empty — run proactive governance scan." end),
        "Last iteration retrograde: \(if $retro == "" then "PENDING" else $retro end).",
        (if $total > 0 then "Decision accuracy: \((.right / $total * 1000 | round) / 10)% (\(.right)/\($total)). Trust: \(.trust)." else "" end),
        "",
        "Run one full ORBIT iteration: OBSERVE → REASON → BUILD → INSPECT → TURN.",
        "Read your ceo-loop ORBIT skill for the full protocol.",
        "Update .claude/ceo-loop-progress.md and append to .claude/ceo-loop-decisions.jsonl when done.",
        "If the decision queue is empty AND proactive scan finds nothing, set active:false in .claude/ceo-loop-state.json and write a session summary."
      ] | join("\n"))}' 2>/dev/null
exit 0
