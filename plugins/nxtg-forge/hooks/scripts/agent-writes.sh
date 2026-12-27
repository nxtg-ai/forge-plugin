#!/bin/bash
#
# NXTG-Forge: agents that run at the same time do not overwrite each other's files
# PreToolUse hook for Write, Edit and NotebookEdit. Looks only at calls of agents, never at those of the main session.
#
# Claude Code itself refuses a Write over a file that changed since the agent read it, and an Edit keeps what others
# changed. It does not refuse a Write over a file that this agent never read: two agents that both create src/a.js, for
# example. So the first agent that writes a file has it, and a Write of the whole file by another agent of the same
# session is refused: it reads the file and uses Edit. A file written by a shell command is not seen here.
#
# BLOCKING: exit 2 = this one Write is refused, exit 0 = go on. When it cannot tell, it lets the call pass.
#
source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

INPUT=$(cat 2>/dev/null)
case "$INPUT" in *'"agent_id"'*) ;; *) exit 0 ;; esac

source "$(dirname "${BASH_SOURCE[0]}")/security-lib-json.sh"
AGENT=$(security_json_field "$INPUT" agent_id) || exit 0
SESSION=$(security_json_field "$INPUT" session_id) || exit 0
TOOL=$(security_json_field "$INPUT" tool_name) || exit 0
FILE=$(security_json_field "$INPUT" tool_input.file_path) || exit 0
[ -n "$FILE" ] || FILE=$(security_json_field "$INPUT" tool_input.notebook_path) || exit 0
[ -n "$AGENT" ] && [ -n "$FILE" ] || exit 0
case "$SESSION" in ""|*[!A-Za-z0-9_-]*) exit 0 ;; esac
FILE=$(security_absolute "$FILE" "$INPUT")

STATE="${FORGE_WRITES_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/nxtg-forge/writes}/$SESSION"
(umask 077; mkdir -p "$STATE") 2>/dev/null || exit 0
MARK="$STATE/$(printf '%s' "$FILE" | cksum | tr ' ' '-')"
mine() { (umask 077; printf '%s\n' "$AGENT" > "$MARK") 2>/dev/null; exit 0; }

[ "$TOOL" = Write ] || mine
# Only one agent can be the first: the shell makes the mark only when there is none.
(umask 077; set -C; printf '%s\n' "$AGENT" > "$MARK") 2>/dev/null && exit 0
OWNER=$(head -n 1 "$MARK" 2>/dev/null)
{ [ -n "$OWNER" ] && [ "$OWNER" != "$AGENT" ]; } || exit 0
# The other agent has the mark but its file never came, or is gone again.
if [ ! -e "$FILE" ] && [ -n "$(find "$MARK" -mmin +1 2>/dev/null)" ]; then mine; fi

echo "FORGE: another agent of this session wrote $FILE. Writing the whole file would drop its work." >&2
echo "Read the file and change it with Edit. If your task and its task both need this file, say so in your report." >&2
exit 2
