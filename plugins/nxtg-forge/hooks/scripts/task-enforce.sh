#!/bin/bash
#
# NXTG-Forge enforced task: hook entry for scripts/forge-task.mjs (DIRECTIVE-NXTG-20261013-16 A).
#   task-enforce.sh guard   PreToolUse  (Write|Edit|MultiEdit|NotebookEdit|Bash)  exit 2 = refused
#   task-enforce.sh gate    Stop        prints {"decision":"block",...} while the task is not done
#   task-enforce.sh auto    UserPromptSubmit  begins a task when FORGE_ENFORCE asks, or an allowed .claude/forge-enforce.json
#
# A strict no-op, without starting node, unless a Forge task is active (or, for auto, requested). One exception:
# the guard always checks a call that names the engine or reaches the task state, because the user's yes to a
# project's forge-enforce.json is kept there, and only the user gives it.
# With a task active and no node, the guard refuses and the gate blocks: it never allows because it
# could not check.

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

MODE="$1"
SD="${FORGE_TASK_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/nxtg-forge/tasks}"
ENGINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/scripts/forge-task.mjs"

if [ "$MODE" = "auto" ]; then
    ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
    if [ -z "${FORGE_ENFORCE:-}" ] && [ ! -f "$ROOT/.claude/forge-enforce.json" ]; then exit 0; fi
    command -v node >/dev/null 2>&1 || { echo "[Forge] Enforcement was requested but node is not installed; no task began."; exit 0; }
    exec node "$ENGINE" auto
fi

INPUT="$(cat 2>/dev/null)"
# Does this tool call name the engine or the task state, or write below the state folder through a link?
touches_state() {
    local file dir
    case "$INPUT" in *forge-task*|*nxtg-forge/tasks*|*"$SD"*) return 0 ;; esac
    [ -d "$SD" ] || return 1
    source "$(dirname "${BASH_SOURCE[0]}")/security-lib-json.sh"
    file="$(security_json_field "$INPUT" tool_input.file_path)" || return 0
    [ -n "$file" ] || file="$(security_json_field "$INPUT" tool_input.notebook_path)"
    [ -n "$file" ] || return 1
    [ ! -L "$file" ] || return 0
    dir="$(CDPATH= cd -P -- "$(dirname -- "$file")" 2>/dev/null && pwd)" || return 1
    case "$dir/" in "$(CDPATH= cd -P -- "$SD" && pwd)"/*) return 0 ;; esac
    return 1
}
# Fast path: no active task anywhere -> nothing to enforce.
if ! grep -lqs '"status": "active"' "$SD"/*.json 2>/dev/null; then
    [ "$MODE" = "guard" ] && touches_state || exit 0
fi

if ! command -v node >/dev/null 2>&1; then
    if [ "$MODE" = "guard" ]; then
        echo "FORGE TASK GUARD: node is not installed, so the guard cannot check this call. Refused." >&2
        exit 2
    fi
    printf '%s' '{"decision":"block","reason":"FORGE TASK GATE: a Forge task is active but node is not installed, so the gate cannot run the tests. Not done."}'
    exit 0
fi
printf '%s' "$INPUT" | node "$ENGINE" "$MODE"
