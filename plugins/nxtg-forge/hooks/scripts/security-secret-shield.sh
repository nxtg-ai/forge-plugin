#!/bin/bash
#
# NXTG-Forge Security: Secret Shield
# PreToolUse hook for Read/Write/Edit/NotebookEdit/Grep — blocks access to sensitive files
#
# BLOCKING: exit 2 = block tool call, exit 0 = allow
# Input: JSON on stdin with { tool_name, tool_input: { file_path, ... } }
#

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

INPUT=$(cat 2>/dev/null || echo "{}")
source "$(dirname "${BASH_SOURCE[0]}")/security-lib-json.sh"
# The x keeps a line break at the end of the name.
FILE_PATH=$(security_json_field "$INPUT" tool_input.file_path && printf x) || security_fail_closed
# NotebookEdit names its file notebook_path.
[ "$FILE_PATH" != x ] || FILE_PATH=$(security_json_field "$INPUT" tool_input.notebook_path && printf x) || security_fail_closed
FILE_PATH="${FILE_PATH%x}"

# Grep names a file or a folder in "path", and can name files by a pattern in "glob".
GLOB=""
TOOL_NAME=$(security_json_field "$INPUT" tool_name) || security_fail_closed
if [ "$TOOL_NAME" = Grep ]; then
    FILE_PATH=$(security_json_field "$INPUT" tool_input.path && printf x) || security_fail_closed
    FILE_PATH="${FILE_PATH%x}"
    GLOB=$(security_json_field "$INPUT" tool_input.glob) || security_fail_closed
fi

# No file path = allow (a missing jq no longer reads as "no file path")
[ -z "$FILE_PATH$GLOB" ] && exit 0

# Blocks (exit 2) when the name or the folder of this file is a sensitive one, and returns otherwise.
check() {
    local FILE_PATH="$1" PATH_LOWER FILENAME FILENAME_LOWER
    PATH_LOWER="$(printf '%s' "$FILE_PATH" | tr '[:upper:]' '[:lower:]')"
    case "$(security_absolute "$FILE_PATH" "$INPUT")" in [A-Za-z]:*|\\\\*) PATH_LOWER="${PATH_LOWER//\\//}" ;; esac # Windows: C:\Users\me\.ssh\config
    FILENAME=$(basename "$FILE_PATH")
    FILENAME_LOWER=$(basename "$PATH_LOWER")

    # ── Allow-list: safe files that match sensitive patterns ──────────
    case "$FILENAME_LOWER" in
        .env.example|.env.sample|.env.template|.env.test|.env.development.example)
            return 0 ;;
        *.example|*.sample|*.template)
            return 0 ;;
    esac

    # Skip test fixtures and documentation
    security_in_folder "$FILE_PATH" "$INPUT" '*/__tests__/*' '*/test/*' '*/tests/*' '*/fixtures/*' '*/testdata/*' && return 0
    case "$FILE_PATH" in
        *.md|*.mdx|*.txt|*.rst)
            return 0 ;;
    esac

    # Windows opens the same file for ".env::$DATA", ".env." and ".env ".
    FILENAME_LOWER="${FILENAME_LOWER%%::\$data*}"
    FILENAME_LOWER="${FILENAME_LOWER%"${FILENAME_LOWER##*[!. ]}"}"

    # ── L2: Environment files with secrets ────────────────────────────
    case "$FILENAME_LOWER" in
        .env|.env.local|.env.production|.env.staging|.env.development)
            echo "SECURITY BLOCK: Direct access to $FILENAME" >&2
            echo "Environment files may contain secrets. Use .env.example as a template." >&2
            exit 2 ;;
        .env.*)
            # Catch remaining .env variants (but .env.example already allowed above)
            if ! echo "$FILENAME_LOWER" | grep -qE '\.(example|sample|template|test)$'; then
                echo "SECURITY BLOCK: Access to environment file $FILENAME" >&2
                echo "This file may contain secrets. Use .env.example instead." >&2
                exit 2
            fi ;;
    esac

    # ── L2: Private keys and certificates ────────────────────────────
    case "$FILENAME_LOWER" in
        *.pem|*.key|*.p12|*.pfx|*.jks|*.keystore)
            echo "SECURITY BLOCK: Access to private key/certificate $FILENAME" >&2
            echo "Private keys should never be read or modified by AI agents." >&2
            exit 2 ;;
        id_rsa|id_ed25519|id_ecdsa|id_dsa)
            echo "SECURITY BLOCK: Access to SSH private key $FILENAME" >&2
            exit 2 ;;
    esac

    # ── L2: Credential files ─────────────────────────────────────────
    case "$FILENAME_LOWER" in
        credentials|credentials.*|*credentials*.json|*credentials*.yml|*credentials*.yaml)
            echo "SECURITY BLOCK: Access to credentials file $FILENAME" >&2
            exit 2 ;;
        *secret*key*|*api*key*.json|*token*.json)
            echo "SECURITY BLOCK: Access to secret/token file $FILENAME" >&2
            exit 2 ;;
    esac

    # ── L2: SSH/AWS/GnuPG directories ────────────────────────────────
    case "$PATH_LOWER" in
        */.ssh|*/.ssh/*|*/.gnupg|*/.gnupg/*|*/.aws|*/.aws/credentials|*/.aws/config)
            echo "SECURITY BLOCK: Access to sensitive config directory" >&2
            echo "Path: $FILE_PATH" >&2
            exit 2 ;;
    esac

    # ── L2: Kubernetes secrets ────────────────────────────────────────
    case "$FILENAME_LOWER" in
        kubeconfig|.kubeconfig)
            echo "SECURITY BLOCK: Access to Kubernetes config $FILENAME" >&2
            exit 2 ;;
    esac
}

# A pattern is looked at as the names it asks for: "*.{pem,key}" is *.pem and *.key, and ".env*" starts like .env. What
# begins with "!" is left out of the search. A search over a folder that holds such a file among others is not seen here.
if [ -n "$GLOB" ]; then
    set -f
    for PATTERN in $GLOB; do
        case "$PATTERN" in "!"*) continue ;; esac
        NAMES="$PATTERN"
        case "$PATTERN" in *"{"*"}"*)
            NAMES=""; HEAD="${PATTERN%%"{"*}"; TAIL="${PATTERN#*"{"}"; ANY="${TAIL%%"}"*}"; TAIL="${TAIL#*"}"}"
            for NAME in $(printf '%s' "$ANY" | tr ',' ' '); do NAMES="$NAMES $HEAD$NAME$TAIL"; done ;;
        esac
        for NAME in $(printf '%s' "$NAMES" | tr ',' ' '); do
            NAME="${NAME//\*/}"
            [ -z "$NAME" ] || check "/$NAME"
        done
    done
    set +f
fi
[ -n "$FILE_PATH" ] || exit 0

check "$FILE_PATH"

# A link can give a sensitive file any name, so the file that it leads to is checked too.
GIVEN="$(security_absolute "$FILE_PATH" "$INPUT"; printf x)"; GIVEN="${GIVEN%x}"
case "$GIVEN" in [A-Za-z]:*|\\\\*) GIVEN="${GIVEN//\\//}" ;; esac
GIVEN="${GIVEN%"${GIVEN##*[!/]}"}" # with a slash at the end, a link does not look like one
REAL="$(security_real_file "$GIVEN" && printf x)"
case $? in
    0) REAL="${REAL%x}"; [ "$REAL" = "$GIVEN" ] || check "$REAL" ;;
    3) echo "SECURITY BLOCK: $FILE_PATH is a link, and this Forge guard cannot tell where it leads (it needs readlink)." >&2; exit 2 ;;
esac

# All checks passed — allow access
exit 0
