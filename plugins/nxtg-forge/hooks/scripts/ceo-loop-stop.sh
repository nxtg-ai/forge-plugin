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
#     /nxtg-forge:ceo-loop or, for short, /ceo-loop, which Claude Code records in the session transcript.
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

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="$(pwd)/.claude"
LOOP_STATE="$CLAUDE_DIR/ceo-loop-state.json"

# ── Guard 1: state file must exist, jq must be available ────────────────────
# As project_file() in lib.sh, which is sourced later: a file of the project of at most 16 MB.
small() { [ -f "$1" ] && [ -r "$1" ] && [ "$(wc -c < "$1" 2>/dev/null || echo none)" -le 16777216 ] 2>/dev/null; }
small "$LOOP_STATE" || exit 0
command -v jq &>/dev/null || exit 0

# ── Guard 2: the user started the loop in this session ──────────────────────
# A typed command is a user row whose text starts with the command tags. Text that a tool read from a file is a
# tool_result and does not count; neither does text that only mentions the command. The last typed command decides:
# after /nxtg-forge:ceo-loop-cancel there is no loop. STARTED is the id of the row that started it.
INPUT=""
[ -t 0 ] || INPUT="$(cat 2>/dev/null)"
TRANSCRIPT="$(printf '%s' "$INPUT" | jq -r '.transcript_path // empty | strings' 2>/dev/null)"
[ -n "$TRANSCRIPT" ] && [ -f "$TRANSCRIPT" ] || exit 0
TYPED="$(grep -E 'ceo-loop(-cancel)?</command-name>' -- "$TRANSCRIPT" 2>/dev/null | jq -R -r '
    fromjson? | select(.type == "user" and .isMeta != true)
    | ((.uuid // .timestamp // "row") | tostring | gsub("[^A-Za-z0-9:._-]"; "") | .[0:80]) as $id
    | (.timestamp | if type == "string" then .[0:40] else "" end | gsub("[^0-9A-Za-z:.+-]"; "")) as $at
    | .message.content
    | if type == "string" then . elif type == "array" then (.[] | select(.type? == "text") | .text) else empty end
    | strings | capture("^\\s*(<command-message>[^<]*</command-message>\\s*)?<command-name>/?(nxtg-forge:)?ceo-loop(?<cancel>-cancel)?</command-name>")
    | if .cancel then "cancel" else "id-" + $id + " " + $at end' 2>/dev/null)"
[ -n "$TYPED" ] || exit 0
STARTED="$(printf '%s\n' "$TYPED" | grep '^id-' | tail -1)"
[ -n "$STARTED" ] || exit 0
TYPED_AT="${STARTED#* }"
STARTED="${STARTED%% *}"

# ── Guard 3: active, and not a loop that has ended ──────────────────────────
# One typed command is good for one loop. What happened to it is noted outside the project, so a state file that
# comes back as active (with a checkout, for one) after the loop has ended starts nothing.
# The note is kept by the row's id: a forked session has a new id of its own, but the same row.
NOTE_DIR="${XDG_STATE_HOME:-${HOME:-}/.local/state}/nxtg-forge/ceo-loop"
NOTE="$NOTE_DIR/$STARTED"
noted() { [ "$(cat "$NOTE" 2>/dev/null)" = "$1" ]; }
note() { mkdir -p "$NOTE_DIR" 2>/dev/null && printf '%s\n' "$1" > "$NOTE" 2>/dev/null; }

# Seconds since 1970 of a time with a zone (Z or +hh:mm); nothing for any other text.
EPOCH='def epoch: strings | capture("^(?<at>[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})(\\.(?<part>[0-9]+))?(?<zone>Z|[+-][0-9]{2}:?[0-9]{2})$")
    | (((.at + "Z") | fromdateiso8601) + ("0." + (.part // "0") | tonumber)) as $t
    | if .zone == "Z" then $t else (.zone | gsub(":"; "") | (.[1:3] | tonumber) * 3600 + (.[3:5] | tonumber) * 60) as $off
      | if .zone[0:1] == "+" then $t - $off else $t + $off end end;'

# Cancelled: noted for the command that started the loop, so that a fork from before the cancel does not go on.
if [ "$(printf '%s\n' "$TYPED" | tail -1)" = "cancel" ]; then note ended; exit 0; fi

if [ "$(jq -r '.active == true' "$LOOP_STATE" 2>/dev/null)" != "true" ]; then
    # Ended, when it was seen running or, for a loop that was done in its first turn, when the state file says that
    # it was started after the command was typed. An older inactive file says nothing about this command.
    if noted running || [ "$(jq -r --arg at "$TYPED_AT" "$EPOCH"' (.started_at | epoch) >= ($at | epoch | floor)' "$LOOP_STATE" 2>/dev/null)" = "true" ]; then
        note ended
    fi
    exit 0
fi
noted ended && exit 0

source "$SCRIPT_DIR/lib.sh"

# ── TURN: next state, and whether a limit has been reached ──────────────────
TURN="$(jq -c "$EPOCH"'
    def int($d): (if type == "string" then (tonumber? // $d) elif type == "number" then . else $d end) | if . >= 0 and . < 1000000000 then floor else $d end;
    def clamp($lo; $hi): if . < $lo then $lo elif . > $hi then $hi else . end;
    (.iteration | int(0)) as $i
    | (.max_iterations | int(20) | clamp(1; 50)) as $max
    | (.time_limit_minutes | int(30) | clamp(5; 120)) as $limit
    | (((.started_at | epoch | (now - .) / 60 | floor) // 0)) as $elapsed
    | if $i >= $max or $elapsed >= $limit
      then {go: false, state: (.active = false)}
      else {go: true, state: (.iteration = $i + 1), n: ($i + 1), max: $max,
            trust: (.trust_level | if . == null then "standard" else tostring[0:40] end),
            right: (.correct_decisions | int(0)), wrong: (.incorrect_decisions | int(0))} end
' "$LOOP_STATE" 2>/dev/null)"
[ -n "$TURN" ] || exit 0

# Without a saved counter the loop would never reach its limit, so it ends here.
printf '%s' "$TURN" | jq '.state' | write_state_file "$LOOP_STATE" || { note ended; exit 0; }
[ "$(printf '%s' "$TURN" | jq -r '.go')" = "true" ] || { note ended; exit 0; }
note running

# ── Progress context, all of it data for jq ─────────────────────────────────
regular() { small "$1" && [ ! -L "$1" ]; }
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
