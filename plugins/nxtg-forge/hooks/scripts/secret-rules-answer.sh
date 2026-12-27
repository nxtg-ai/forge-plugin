#!/bin/bash
#
# NXTG-Forge: the user's answer about Claude Code's own rules for secret files
# PostToolUse hook for AskUserQuestion. /nxtg-forge:init asks; this starts the script that writes the lines, and only when
# it was that question and the answer is its yes. Any other question passes without a word. Never blocks.
#
source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

INPUT=$(cat 2>/dev/null)
case "$INPUT" in *"Add these six lines to your Claude Code settings?"*) ;; *) exit 0 ;; esac
command -v node >/dev/null 2>&1 || exit 0
printf '%s' "$INPUT" | node "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../scripts/secret-rules.mjs" answered
exit 0
