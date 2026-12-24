#!/bin/bash
#
# NXTG-Forge File Placement
# PostToolUse hook for Write: a note to Claude when it puts a new report or summary into the project root.
# NON-BLOCKING: always exits 0. FORGE_QUIET_HOOKS=1 switches it off.
#

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

advice_begin
# Only a new file whose name says that it is a report or a summary. SUMMARY.md alone is the table of contents of a book.
FILE_PATH="$(printf '%s' "$INPUT" | jq -r "$ADVICE_JQ"'
  select(.tool_response.type? == "create") | path
  | select(split("/") | last | ascii_downcase | . != "summary.md" and test("(^|[-_. ])(reports?|summary|summaries)[-_. ]([^/]*\\.)?md$"))' 2>/dev/null)" || FILE_PATH=""
[ -n "$FILE_PATH" ] || exit 0

# The hook can start in a subfolder, so the root is what Claude Code names. Both are resolved: on macOS /tmp is a link.
case "$FILE_PATH" in /*|[A-Za-z]:*) ;; *) FILE_PATH="./$FILE_PATH" ;; esac
ROOT="$(cd "${CLAUDE_PROJECT_DIR:-$PROJECT_ROOT}" 2>/dev/null && pwd -P)" || exit 0
DIR="$(cd "$(dirname "$FILE_PATH")" 2>/dev/null && pwd -P)" || exit 0
[ "$DIR" = "$ROOT" ] || exit 0

NOTE="$(printf '%s' "$INPUT" | jq -r "$ADVICE_JQ"'"\(name) is a new report in the project root; docs/ is the usual place (file-placement)."' 2>/dev/null)" || NOTE=""
give_advice "file-placement" "$NOTE"
exit 0
