#!/bin/bash
#
# NXTG-Forge Security: Semgrep Auto-Scan
# PostToolUse hook for Write/Edit/NotebookEdit: a note to Claude about what Semgrep finds in the lines this edit added.
# NON-BLOCKING: always exits 0. FORGE_QUIET_HOOKS=1 switches it off. Without Semgrep it does nothing.
#

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

advice_begin
command -v semgrep >/dev/null 2>&1 || exit 0

FILE_PATH="$(printf '%s' "$INPUT" | jq -r "$ADVICE_JQ"'path' 2>/dev/null)" || exit 0
# A relative name gets "./", so a name that begins with a dash is never read as an option.
case "$FILE_PATH" in "") exit 0 ;; /*) ;; *) FILE_PATH="./$FILE_PATH" ;; esac

# Test files are left out: less noise.
case "/${FILE_PATH#"${CLAUDE_PROJECT_DIR:-$PROJECT_ROOT}"/}" in *__tests__*|*.test.*|*.spec.*|*/test/*|*/tests/*|*/fixtures/*) exit 0 ;; esac

TMP=""
trap '[ -z "$TMP" ] || rm -rf "$TMP"' EXIT
case "$FILE_PATH" in
    *.ts|*.tsx|*.js|*.jsx|*.py|*.rs|*.go|*.java|*.rb|*.php|*.c|*.cpp|*.cs)
        [ -f "$FILE_PATH" ] || exit 0
        TARGET="$FILE_PATH" ;;
    *.ipynb)
        # Semgrep does not look into a notebook, so it gets the new text of the cell as a file of its own.
        printf '%s' "$INPUT" | jq -e '((.tool_response.language? // "python") == "python") and ((.tool_response.cell_type? // .tool_input.cell_type? // "code") == "code") and .tool_input.edit_mode? != "delete"' >/dev/null 2>&1 || exit 0
        TMP="$(mktemp -d "${TMPDIR:-/tmp}/forge-cell.XXXXXX" 2>/dev/null)" || exit 0
        TARGET="$TMP/cell.py"
        printf '%s' "$INPUT" | jq -r '.tool_input.new_source // ""' > "$TARGET" 2>/dev/null || exit 0 ;;
    *) exit 0 ;; # Markdown, JSON, YAML and the like
esac

RESULTS="$(semgrep scan --config auto --quiet --json "$TARGET" 2>/dev/null)" || exit 0
[ -n "$RESULTS" ] || exit 0

# Findings that touch an added line, at most five, by severity, rule and line.
NOTE="$( { printf '%s\n' "$INPUT"; printf '%s' "$RESULTS"; } | jq -rs "$ADVICE_JQ"'
  .[1] as $r | .[0] | name as $name | [added[].n] as $new
  | [ $r.results[]? | .start.line as $s | (.end.line // $s) as $e | select(any($new[]; . >= $s and . <= $e))
      | "\(.extra.severity // "WARNING" | clean(12)) \(.check_id | clean(120)) (line \($s))" ]
  | select(length > 0)
  | "Semgrep found \(length) in what this edit added to \($name): \(.[0:5] | join("; "))\(if length > 5 then "; and \(length - 5) more" else "" end)."' 2>/dev/null)" || NOTE=""
give_advice "" "$NOTE"
exit 0
