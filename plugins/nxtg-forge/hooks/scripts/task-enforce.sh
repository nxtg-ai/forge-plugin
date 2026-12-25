#!/bin/bash
#
# NXTG-Forge enforced task: hook entry for scripts/forge-task.mjs (DIRECTIVE-NXTG-20261013-16 A).
#   task-enforce.sh guard   PreToolUse  (Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell)  exit 2 = refused
#   task-enforce.sh gate    Stop        prints {"decision":"block",...} while the task is not done
#   task-enforce.sh auto    UserPromptSubmit  begins a task when FORGE_ENFORCE asks, or an allowed .claude/forge-enforce.json
#
# A strict no-op, without starting node, unless a Forge task is active (or, for auto, requested). One exception:
# the guard always checks a call that names the engine or reaches the task state, because the user's yes to a
# project's forge-enforce.json is kept there, and only the user gives it.
# With a task active and no node, or a node that fails, the guard refuses and the gate blocks: it never allows
# because it could not check. The one end to that is in could_not_check().

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

MODE="$1"
SD="${FORGE_TASK_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/nxtg-forge/tasks}"
ENGINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/scripts/forge-task.mjs"

if [ "$MODE" = "auto" ]; then
    ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
    if [ -z "${FORGE_ENFORCE:-}" ] && [ ! -f "$ROOT/.claude/forge-enforce.json" ]; then exit 0; fi
    command -v node >/dev/null 2>&1 || { echo "[Forge] Enforcement was requested but node is not installed; no task began."; exit 0; }
    node "$ENGINE" auto || echo "[Forge] Enforcement was requested but no task began: the check stopped with exit $?."
    exit 0
fi

INPUT="$(cat 2>/dev/null)"
# Does this tool call name the engine or the task state, or write below the state folder through a link?
touches_state() {
    local file dir
    shopt -s nocasematch # a file system can be the same for Tasks and tasks
    case "$INPUT" in *forge-task*|*nxtg-forge/tasks*|*nxtg-forge/[/.]*tasks*|*nxtg-forge\\\\*tasks*|*"$SD"*) shopt -u nocasematch; return 0 ;; esac
    shopt -u nocasematch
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
# Is this a whole state (its last line is the closing brace) that says that its task ended? Never opens a pipe.
whole() { [ -f "$1" ] && [ -r "$1" ] && [ "$(tail -n 1 "$1" 2>/dev/null)" = "}" ]; }
ended() { whole "$1" && grep -q '^  "status": "ended",$' "$1" 2>/dev/null; }

# Fast path: there is no state, or every one is whole and says that its task ended -> nothing to enforce. In all other
# cases the engine finds out which project a task belongs to: a path can look different here and there.
nothing_active() {
    local file
    [ -d "$SD" ] || return 0
    [ -r "$SD" ] && [ -x "$SD" ] || return 1
    set -- "$SD"/*.json
    [ -e "$1" ] || [ -L "$1" ] || return 0
    for file in "$@"; do [ -f "$file" ] && [ -r "$file" ] || return 1; done
    [ "$(tail -n 1 "$@" 2>/dev/null | grep -c '^}$')" -eq "$#" ] &&
        [ "$(grep -ls '^  "status": "ended",$' "$@" 2>/dev/null | wc -l)" -eq "$#" ]
}

# Only for a node that cannot answer: is every task certainly the one of another project? True only when each state that
# has not ended is whole and names a plain absolute path that is not above the folder where Claude is, the one where the
# session started, the repository of a worktree, or the file that is edited. In doubt: false.
all_elsewhere() {
    local at here file root git
    [ -r "$SD" ] && [ -x "$SD" ] || return 1
    source "$(dirname "${BASH_SOURCE[0]}")/security-lib-json.sh"
    at="$(security_json_field "$INPUT" cwd)" && [ -n "$at" ] || return 1
    git="$(git -c safe.bareRepository=explicit -C "$at" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"
    file="$(security_json_field "$INPUT" tool_input.file_path)" || return 1
    [ -n "$file" ] || file="$(security_json_field "$INPUT" tool_input.notebook_path)" || return 1
    set --
    for at in "$at" "${CLAUDE_PROJECT_DIR:-}" "$git" "$file"; do
        [ -n "$at" ] || continue
        case "$at" in /*) ;; *) return 1 ;; esac
        [ ! -L "$at" ] || [ -d "$at" ] || return 1
        while [ ! -d "$at" ]; do at="${at%/*}"; [ -n "$at" ] || at=/; done
        here="$(CDPATH= cd -P -- "$at" 2>/dev/null && pwd)" || return 1
        set -- "$@" "$here"
    done
    for file in "$SD"/*.json; do
        ended "$file" && continue
        whole "$file" || return 1
        root="$(sed -n 's/^  "root": "\(.*\)",$/\1/p' "$file")"
        case "$root" in *\\*) return 1 ;; /*) ;; *) return 1 ;; esac
        for here in "$@"; do
            printf '%s' "$root$here" | LC_ALL=C grep -q '[^ -~]' && return 1
            case "$(printf '%s/' "${here%/}" | tr 'A-Z' 'a-z')" in "$(printf '%s/' "${root%/}" | tr 'A-Z' 'a-z')"*) return 1 ;; esac
        done
    done
    return 0
}

# The check could not be made ($1 says why): never an allow for that reason alone. A blocked stop cannot be counted
# here, so nobody is held for ever: when the turn already goes on because of a Stop hook, the stop is allowed, and the
# user is told that nothing was checked. The Node twin is unchecked().
could_not_check() {
    if [ "$MODE" != "guard" ] || ! touches_state; then ! all_elsewhere || exit 0; fi
    if [ "$MODE" = "guard" ]; then
        echo "FORGE TASK GUARD: $1, so the guard cannot check this call. Refused. The user can end the task with /nxtg-forge:task abort." >&2
        exit 2
    fi
    if printf '%s' "$INPUT" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
        printf '{"systemMessage":"Forge task gate: NOT CHECKED: %s, so the gate cannot run the tests. Do not treat this work as done. /nxtg-forge:task abort ends the task."}' "$1"
    else
        printf '{"decision":"block","reason":"FORGE TASK GATE: a Forge task is active but %s, so the gate cannot run the tests. Not done. Tell the user this; /nxtg-forge:task abort ends the task."}' "$1"
    fi
    exit 0
}

if nothing_active; then
    [ "$MODE" = "guard" ] && touches_state || exit 0
fi

command -v node >/dev/null 2>&1 || could_not_check "node is not installed"
OUT="$(printf '%s' "$INPUT" | node "$ENGINE" "$MODE")"
RC=$?
if [ "$MODE" = "guard" ] && [ "$RC" -eq 2 ]; then exit 2; fi   # refused; the reason is on stderr
[ "$RC" -eq 0 ] || could_not_check "the check stopped with exit $RC"
[ -z "$OUT" ] || printf '%s' "$OUT"
exit 0
