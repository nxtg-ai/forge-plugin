#!/bin/bash
#
# NXTG-Forge Security: hook-input reader shared by the blocking guards (sourced, not a hook).
#
# The guards used to read tool input with jq only, and allowed every call when jq was missing,
# so on a clean machine (ubuntu:24.04 ships no jq) all 4 blocking guards were off (alpha run 1,
# F-E). This reader uses jq when present and otherwise a POSIX awk decoder. When it cannot read
# the input at all, it returns 3 and the guard blocks: a guard never allows because a parser is
# missing.
#
# Usage:  source security-lib-json.sh
#         VALUE=$(security_json_field "$INPUT" tool_input.command) || security_fail_closed
#
# Return: 0 = read (VALUE may be empty when the key is absent), 3 = could not read the input.

security_json_field() {
    local input="$1" path="$2" key value
    [ -z "$input" ] && return 0
    key="${path##*.}"

    if command -v jq >/dev/null 2>&1; then
        value=$(printf '%s' "$input" | jq -j ".${path} // empty" 2>/dev/null && printf x) || return 3
        printf '%s' "${value%x}" # with the line break at its end, if there is one
        return 0
    fi

    if command -v awk >/dev/null 2>&1; then
        # Finds the first `"<key>"<ws>:<ws>"` and decodes that JSON string. Inside a JSON string
        # every quote is escaped, so `"<key>"` followed by `:` can only be a real key.
        # Exit 0 = found or absent (absent prints nothing), 3 = the string of the value never closed (what is printed is then no value).
        printf '%s' "$input" | awk -v key="$key" '
            # Text from i on, through a small window: some versions of awk count from the start of a long text each time.
            function text(i, len) {
                if (i < from || i + len > from + 400) { from = i; window = substr(buf, i, 400) }
                return substr(window, i - from + 1, len)
            }
            NR > 1 { buf = buf "\n" } # not buf (...): an older busybox takes that for a function
            { buf = buf $0 }
            END {
                pat = "\"" key "\"[ \t\r\n]*:[ \t\r\n]*\""
                if (!match(buf, pat)) exit 0
                n = length(buf); i = RSTART + RLENGTH; from = i; window = substr(buf, i, 400)
                while (i <= n) {
                    c = text(i, 1)
                    if (c == "\"") exit 0
                    if (c == "\\") {
                        i++; e = text(i, 1)
                        if (e == "n") printf "\n"
                        else if (e == "t") printf "\t"
                        else if (e == "r") printf "\r"
                        else if (e == "b" || e == "f") printf " "
                        else if (e == "u") {
                            h = tolower(text(i + 1, 4)); v = 0
                            for (k = 1; k <= 4; k++) v = v * 16 + index("0123456789abcdef", substr(h, k, 1)) - 1
                            printf "%s", ((v > 0 && v < 128) ? sprintf("%c", v) : "?")
                            i += 4
                        }
                        else printf "%s", e
                    } else printf "%s", c
                    i++
                }
                exit 3
            }'
        return $?
    fi

    return 3
}

# The real path of a folder, links resolved, with a "/" at the end (so that $(...) cannot cut a line break off it). Of a
# folder that is not there yet, the nearest parent that is there is resolved. Returns 1 when it cannot tell.
security_real_folder() {
    local dir="$1" rest="/" nl='
'
    while [ ! -d "$dir" ]; do
        [ ! -L "$dir" ] || return 1 # a link that leads nowhere
        case "$dir" in */*) ;; *) return 1 ;; esac
        rest="/${dir##*/}$rest"
        dir="${dir%/*}"
        [ -n "$dir" ] || dir=/
    done
    dir="$(CDPATH= cd -P -- "$dir" 2>/dev/null && pwd -P && printf x)" || return 1
    dir="${dir%"${nl}x"}"
    case "$dir" in //*) dir="${dir#/}" ;; esac # bash keeps a double slash at the start
    [ "$dir" != / ] || dir=""
    printf '%s%s' "$dir" "$rest"
}

# The real path of a file, given as an absolute one: links followed, also in its folders. Returns 1 when the way leads
# nowhere (then there is nothing to open), 3 when it is a link and there is no tool that says where it leads.
security_real_file() {
    local file="$1" to dir n=0 nl='
'
    while [ -L "$file" ]; do
        command -v readlink >/dev/null 2>&1 || return 3
        n=$((n + 1)); [ "$n" -le 40 ] || return 1
        to="$(readlink "$file" && printf x)" || return 1
        to="${to%"${nl}x"}"
        case "$to" in /*) file="$to" ;; *) file="${file%/*}/$to" ;; esac
    done
    dir="$(security_real_folder "${file%/*}/" && printf x)" || return 1
    printf '%s%s' "${dir%x}" "${file##*/}"
}

# The file as an absolute path: a relative one starts where Claude is, the cwd of the hook input.
security_absolute() {
    case "$1" in /*|[A-Za-z]:*|\\\\*) printf '%s' "$1" ;; *) printf '%s/%s' "$(security_json_field "$2" cwd)" "$1" ;; esac
}

# security_in_folder <file> <input> <pattern>...: does the file lie in such a folder OF THE PROJECT, for example '*/tests/*'?
# The guards leave test files alone. The project can itself lie below a folder of that name, and a folder in it can be a
# link to somewhere else, so the pattern must fit the path as given and the real path from the project folder on.
# The project folder is CLAUDE_PROJECT_DIR, or else the cwd of the hook input. Without one, or in doubt: no.
security_in_folder() {
    local file="$1" input="$2" root dir inside pattern
    shift 2
    case "/$file/" in */../*) return 1 ;; esac
    root="${CLAUDE_PROJECT_DIR:-}"
    [ -n "$root" ] || root="$(security_json_field "$input" cwd)" || return 1
    [ -d "$root" ] || return 1
    dir="$(security_absolute "$file" "$input")"
    [ ! -L "$dir" ] || return 1
    dir="$(security_real_folder "${dir%/*}/")" || return 1
    root="$(security_real_folder "$root")" || return 1
    [ "$root" != / ] || return 1
    case "$dir" in "$root"*) inside="/${dir#"$root"}${file##*/}" ;; *) return 1 ;; esac
    for pattern in "$@"; do
        # shellcheck disable=SC2254 # the pattern is meant as one
        case "$file" in $pattern) case "$inside" in $pattern) return 0 ;; esac ;; esac
    done
    return 1
}

# security_test_name <file> <input>: is the file a test by its own name, a.test.js or a.spec.ts? A folder above it with
# such a name does not count, and neither does a link.
security_test_name() {
    local name="${1##*/}"
    name="${name##*\\}" # Windows
    case "$name" in *.test.*|*.spec.*) ;; *) return 1 ;; esac
    [ ! -L "$(security_absolute "$1" "$2")" ]
}

# Block the tool call because the input could not be read. Never allow on a parse failure.
security_fail_closed() {
    echo "SECURITY BLOCK: this Forge guard could not read the tool input (it needs jq or awk). Install jq (apt install jq / brew install jq) and retry." >&2
    exit 2
}
