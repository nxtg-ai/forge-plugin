#!/bin/bash
#
# NXTG-Forge Security: Command Guard
# PreToolUse hook for Bash and PowerShell — blocks dangerous shell commands
#
# BLOCKING: exit 2 = block tool call, exit 0 = allow
# Input: JSON on stdin with { tool_name, tool_input: { command } }
#

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"

INPUT=$(cat 2>/dev/null || echo "{}")
source "$(dirname "${BASH_SOURCE[0]}")/security-lib-json.sh"
COMMAND=$(security_json_field "$INPUT" tool_input.command) || security_fail_closed

# No command = allow (a missing jq no longer reads as "no command")
[ -z "$COMMAND" ] && exit 0

# Normalize for matching (lowercase, collapse whitespace)
CMD_NORM=$(echo "$COMMAND" | tr '[:upper:]' '[:lower:]' | tr -s '[:space:]' ' ')

# ── L1: Destructive recursive deletion of root/home ──────────────
# Block: rm -rf /, rm -rf /*, rm -rf ~, rm -rf $HOME
# Allow: rm -rf node_modules/, rm -rf /tmp/build (has path suffix)
if echo "$CMD_NORM" | grep -qE 'rm\s+(-[a-z]*r[a-z]*\s+)*(-[a-z]*f[a-z]*\s+)*/\s*$'; then
    echo "SECURITY BLOCK: Recursive deletion of root filesystem (rm -rf /)" >&2
    echo "If you need to remove a specific directory, include the full path." >&2
    exit 2
fi
if echo "$CMD_NORM" | grep -qE 'rm\s+(-[a-z]*r[a-z]*\s+)*(-[a-z]*f[a-z]*\s+)*/\*\s*$'; then
    echo "SECURITY BLOCK: Recursive deletion of all root contents (rm -rf /*)" >&2
    exit 2
fi
if echo "$CMD_NORM" | grep -qE 'rm\s+(-[a-z]*r[a-z]*\s+)*(-[a-z]*f[a-z]*\s+)*(~|\$home)\s*$'; then
    echo "SECURITY BLOCK: Recursive deletion of home directory" >&2
    exit 2
fi

# ── L1: chmod 777 (world-writable) ───────────────────────────────
if echo "$CMD_NORM" | grep -qE 'chmod\s+(-r\s+)?777\b'; then
    echo "SECURITY BLOCK: chmod 777 makes files world-writable" >&2
    echo "Use specific permissions instead: 644 (files), 755 (dirs/scripts)." >&2
    exit 2
fi

# ── L1: Pipe-to-shell (remote code execution) ────────────────────
if echo "$CMD_NORM" | grep -qE '(curl|wget)\s+[^\|]+\|\s*(ba)?sh'; then
    echo "SECURITY BLOCK: Piping remote content directly to shell" >&2
    echo "Download the script first, review it, then execute." >&2
    exit 2
fi

# ── L1: Fork bomb ────────────────────────────────────────────────
if echo "$COMMAND" | grep -qE ':\(\)\s*\{.*\|.*&\s*\}'; then
    echo "SECURITY BLOCK: Fork bomb detected" >&2
    exit 2
fi

# ── L1: Disk destruction ─────────────────────────────────────────
if echo "$CMD_NORM" | grep -qE 'dd\s+if=.*of=/dev/[a-z]'; then
    echo "SECURITY BLOCK: Direct disk write via dd detected" >&2
    exit 2
fi
if echo "$CMD_NORM" | grep -qE 'mkfs\.[a-z]'; then
    echo "SECURITY BLOCK: Filesystem creation (mkfs) detected" >&2
    exit 2
fi

# ── L1: Force push to main/master (not --force-with-lease) ───────
if echo "$CMD_NORM" | grep -qE 'git\s+push\s+.*--force([^-].*)?\b(main|master)\b'; then
    echo "SECURITY BLOCK: Force push to main/master rewrites shared history" >&2
    echo "Use --force-with-lease for safer force pushes, or push to a branch." >&2
    exit 2
fi
if echo "$CMD_NORM" | grep -qE 'git\s+push\s+.*\b(main|master)\b.*--force([^-]|$)'; then
    echo "SECURITY BLOCK: Force push to main/master rewrites shared history" >&2
    exit 2
fi

# ── L1: Dangerous git reset ──────────────────────────────────────
if echo "$CMD_NORM" | grep -qE 'git\s+reset\s+--hard\s+origin/'; then
    echo "SECURITY BLOCK: git reset --hard to remote discards all local changes" >&2
    echo "Consider git stash first, or use git reset --soft." >&2
    exit 2
fi

# ── The same dangers, one simple command at a time ───────────────
# The rules above look at the text as a whole. This prints one simple command per line. A pipe stays in its line. A quoted
# text with a space in it becomes Q, other quotes go. Comments and here-documents go. "$(curl" becomes @GET@.
# It is not a parser of the shell: it is there for the forms that people and models write.
simple_commands() {
    printf '%s\n' "$COMMAND" | LC_ALL=C awk '
        # Text of the line from i on, through a small window: some versions of awk count from the start of a long line.
        function text(i, len) {
            if (i < from || i + len > from + 400) { from = i; window = substr($0, i, 400) }
            return substr(window, i - from + 1, len)
        }
        function get(s) { return s ~ /^[ \t]*(curl|wget)[ \t]/ }
        function document(s) { # a here-document starts here: keep the word that ends it
            if (!match(s, /^<<-?[ \t]*[\042\047\\]?[A-Za-z_][A-Za-z0-9_.-]*/)) return
            tabs = (substr(s, 3, 1) == "-"); s = substr(s, 1, RLENGTH); sub(/^<<-?[ \t]*[\042\047\\]?/, "", s); begun = s
        }
        {
            if (last != "") { if (tabs) sub(/^\t+/, ""); if ($0 == last) last = ""; next }
            n = length($0); join = 0; at = 0; from = 1; window = substr($0, 1, 400); c = ""
            for (i = 1; i <= n; i++) {
                before = c; c = text(i, 1)
                if (q != "") {
                    if (c == q) {
                        if (download) printf " @GET@"; else if (space || !at || i - at > 300) printf "Q"; else printf "%s", text(at, i - at)
                        q = ""; piped = 0
                    } else if (c == "\\" && q == "\042") i++
                    else if (index(" \t;|&", c)) space = 1
                    else if (c == "<" && nested) document(text(i, 80))
                } else if (c == "\042" || c == "\047") {
                    q = c; at = i + 1; space = 0; s = (c == "\042" ? text(i + 1, 40) : "")
                    nested = (substr(s, 1, 2) == "$("); download = (nested && get(substr(s, 3))) || (substr(s, 1, 1) == "`" && get(substr(s, 2)))
                } else if (c == "\\") {
                    if (i == n) join = 1; else { i++; c = text(i, 1); printf "%s", (c == " " ? "_" : c); piped = 0; c = "_" }
                } else if (c == "#" && (i == 1 || index(" \t;|&(", before))) break
                else if (c == "|") {
                    d = text(i + 1, 1)
                    if (d == "|") { i++; printf "\n" } else { if (d == "&") i++; printf " | "; piped = 1 }
                } else if (c == "&" && (before == ">" || text(i + 1, 1) == ">")) printf "&"
                else if (c == "(" || c == "`") printf "%s", (get(text(i + 1, 40)) ? " @GET@\n" : "\n")
                else if (c == ";" || c == "&" || c == ")") printf "\n"
                else {
                    if (c == "<") { if (text(i, 3) == "<<<") { printf "<<"; i += 2 } else document(text(i, 80)) }
                    printf "%s", c; if (c != " " && c != "\t") piped = 0
                }
            }
            if (q != "") space = 1; else if (!join && !piped) printf "\n"
            last = begun; begun = ""
        }'
}
SIMPLE=""
case "$CMD_NORM" in *rm*|*git*|*chmod*|*curl*|*wget*|*dd*|*mkfs*|*powershell*|*pwsh*)
    if command -v awk >/dev/null 2>&1; then SIMPLE=$(simple_commands)
    else SIMPLE=$(printf '%s' "$COMMAND" | tr -d "\"'" | tr ';&()' '\n\n\n\n'); fi ;;
esac
PARTS=$(printf '%s\n' "$SIMPLE" | tr '|' '\n')
W='[[:space:]]+'
E='([[:space:]]|$)'
# What can stand before the command itself: sudo and its options, NAME=value, the words of a loop, a path.
BEFORE="[[:space:]]*(([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*|sudo|doas|env|command|exec|time|nohup|nice|then|do|else|if|while|until|!|\\{|-u$W[^[:space:]]+|-[^[:space:]]+)$W)*([^[:space:]]*/)?"
SH_='(ba|z|da|k)?sh'
part() { printf '%s\n' "$PARTS" | grep -E -- "^$BEFORE$1"; }
pipeline() { printf '%s\n' "$SIMPLE" | grep -qE -- "(^|\\|)$BEFORE$1"; }

case "$PARTS" in *rm*)
    if part "rm$W" | grep -E "[[:space:]](-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)$E" | grep -qE "[[:space:]](/+|~/*|\\\$\\{?HOME\\}?/*)(\\*|\\.)?([[:space:]<>]|\$)"; then
        echo "SECURITY BLOCK: Recursive deletion of the root filesystem or the home directory" >&2
        echo "If you need to remove a specific directory, include the full path." >&2
        exit 2
    fi ;;
esac
case "$PARTS" in *chmod*)
    if part "chmod($W-[^[:space:]]+)*$W(0?777|(a|ugo)[+=]rwx)$E" >/dev/null; then
        echo "SECURITY BLOCK: chmod 777 makes files world-writable" >&2
        echo "Use specific permissions instead: 644 (files), 755 (dirs/scripts)." >&2
        exit 2
    fi ;;
esac
case "$SIMPLE" in *curl*|*wget*|*@GET@*)
    if pipeline "(curl|wget)$W.*\\|$BEFORE$SH_$E" || pipeline "($SH_|eval|source|\\.)($W-[^[:space:]]+)*$W[<\$]*[[:space:]]*@GET@"; then
        echo "SECURITY BLOCK: Running remote content directly" >&2
        echo "Download the script first, review it, then execute." >&2
        exit 2
    fi ;;
esac
case "$PARTS" in *git*)
    GIT="git($W(-[Cc]$W[^[:space:]]+|-[^[:space:]]+))*$W"
    MAIN="([^[:space:]:]*:)?(refs/heads/)?(main|master)$E"
    pushes() { part "${GIT}push$W" | grep -vE -- "[[:space:]](--dry-run|-n)$E"; }
    if pushes | grep -qE -- "[[:space:]]\\+$MAIN" ||
        pushes | grep -E -- "[[:space:]]$MAIN" | grep -qE -- "[[:space:]](-[a-zA-Z]*f[a-zA-Z]*|--force)$E"; then
        echo "SECURITY BLOCK: Force push to main/master rewrites shared history" >&2
        echo "Use --force-with-lease for safer force pushes, or push to a branch." >&2
        exit 2
    fi
    if part "${GIT}reset$W" | grep -E -- "[[:space:]]--hard$E" | grep -qE '[[:space:]]origin/'; then
        echo "SECURITY BLOCK: git reset --hard to remote discards all local changes" >&2
        echo "Consider git stash first, or use git reset --soft." >&2
        exit 2
    fi ;;
esac
case "$PARTS" in *dd*|*mkfs*)
    if part "(dd$W(.*[[:space:]])?of=/dev/(sd|hd|vd|xvd|nvme|mmcblk|r?disk|dm-|md|mapper/)|mkfs$W(.*[[:space:]])?/dev/)" >/dev/null; then
        echo "SECURITY BLOCK: Direct disk write or a new filesystem on a disk detected" >&2
        exit 2
    fi ;;
esac

# ── PowerShell: the same dangers in its own words ────────────────
TOOL_NAME=$(security_json_field "$INPUT" tool_name) || security_fail_closed
if [ "$TOOL_NAME" = "PowerShell" ] || pipeline "([Pp]ower[Ss]hell|pwsh)(\\.exe)?$W"; then
    # Lower case, without quotes. A backtick or a pipe at the end of a line joins it with the next. ${env:X} is $env:X.
    PS_CMD=$(printf '%s' "$COMMAND" | tr '[:upper:]' '[:lower:]' | tr -d "\"'\r")
    if command -v awk >/dev/null 2>&1; then
        PS_CMD=$(printf '%s\n' "$PS_CMD" | LC_ALL=C awk '{ if (sub(/`$/, " ") || /\|[ \t]*$/) printf "%s", $0; else print }')
    fi
    PS_CMD=$(printf '%s\n' "$PS_CMD" | sed -E 's/\$\{([a-z_:]+)\}/$\1/g')
    ps_has() { printf '%s\n' "$PS_CMD" | grep -qE -- "$1"; }

    # A drive, the root, the home folder, C:\Windows or C:\Users, or all that is in one of them.
    PS_VAR='(userprofile|home|homedrive|homepath|systemdrive|systemroot|windir)'
    PS_TOP="(([a-z]:[\\\\/]+(windows|users)|[a-z]:|~|\\\$home|\\\$env:$PS_VAR|%$PS_VAR%)+[\\\\/]*|[\\\\/]+)(\\*(\\.\\*)?)?"
    PS_DELETE='(remove-item|rm|ri|rd|rmdir|del|erase)'
    PS_SWITCH="($W-(r|fo|h|fi|di)[a-z]*|$W-(ea|erroraction)$W[a-z]+)*"
    if printf '%s\n' "$PS_CMD" | tr ';|&{}()' '\n\n\n\n\n\n\n' | grep -E "(^|[[:space:]])$PS_DELETE[[:space:]]" |
        grep -E '[[:space:]](-r[a-z]*|-fr|/s)\b' | grep -qE "[[:space:],:]$PS_TOP([[:space:],]|\$)" ||
        ps_has "\\b(get-childitem|gci|dir|ls|get-item|gi)($W-[a-z]+)*$W$PS_TOP$PS_SWITCH[[:space:]]*\\|[[:space:]]*$PS_DELETE\\b"; then
        echo "SECURITY BLOCK: Recursive deletion of a drive, the root, a system folder or the home directory" >&2
        echo "If you need to remove a specific directory, include the full path." >&2
        exit 2
    fi

    if ps_has '\bi?cacls(\.exe)?[[:space:]].*/(grant(:r)?|g)[[:space:]]+([^/]*[[:space:]])?\*?(everyone|s-1-1-0):(\([a-z,]*\))*\(?[a-z,]*([fmw]|ga)' ||
        ps_has 'accessrule[^;]*\b(everyone|s-1-1-0)[[:space:]]*,[[:space:]]*(fullcontrol|modify|write)'; then
        echo "SECURITY BLOCK: Write access for Everyone makes files world-writable" >&2
        echo "Grant it to one user or group instead." >&2
        exit 2
    fi

    PS_GET='(\b(invoke-webrequest|iwr|invoke-restmethod|irm|curl|wget)\b|\.download(string|data)|\.get(string|bytearray)async)'
    PS_RUN='\b(iex|invoke-expression)\b'
    if ps_has "$PS_GET[^;]*\\|[[:space:]]*(&[[:space:]]*)?($PS_RUN|\\b((ba|z)?sh|pwsh|powershell|cmd)\\b)" ||
        ps_has "($PS_RUN|\\[scriptblock\\]::create)[^;]*$PS_GET" ||
        { ps_has "\\\$[a-z0-9_]+[[:space:]]*=[^;]*$PS_GET" && ps_has "($PS_RUN[^;]*\\\$|\\\$[^;|]*\\|[[:space:]]*$PS_RUN|\\[scriptblock\\]::create[^;]*\\\$)"; }; then
        echo "SECURITY BLOCK: Running remote content directly" >&2
        echo "Download the script first, review it, then execute." >&2
        exit 2
    fi

    if ps_has '\b(format-volume|clear-disk|initialize-disk|remove-partition)\b' || ps_has '(^|[[:space:];|&])format(\.com)?[[:space:]]+[a-z]:'; then
        echo "SECURITY BLOCK: Formatting or clearing a disk detected" >&2
        exit 2
    fi
fi

# All checks passed — allow the command
exit 0
