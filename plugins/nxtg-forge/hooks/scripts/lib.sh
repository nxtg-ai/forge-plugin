#!/bin/bash
#
# NXTG-Forge Hook Library
# Shared functions and config reading for all hooks
#

# Determine paths
if [ -n "$BASH_SOURCE" ]; then
    HOOKS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
else
    HOOKS_DIR="$(cd "$(dirname "$0")" && pwd)"
fi

# How the hooks run git. The project may come from someone else, and git starts programs that the config of the
# repository it runs in names. A clone cannot bring that config; an archive, a copied folder or a bare repository
# inside a clone can. So: no file monitor, no hooks, no signature check, no bare repository that git found by itself,
# no write to the index (which would fire a hook), no fetch of missing objects. The filters, which git runs on changed
# files, cannot be switched off without naming each one: see git_status_program.
# The Node twin is servers/governance-mcp/project-git.mjs.
git() {
    GIT_ALLOW_PROTOCOL=none GIT_NO_LAZY_FETCH=1 GIT_TERMINAL_PROMPT=0 command git --no-optional-locks \
        -c core.fsmonitor= -c core.hooksPath=/dev/null -c log.showSignature=false -c safe.bareRepository=explicit "$@"
}

# Prints the setting of the project's own git config that would make `git status` or `git diff` start a program, and
# returns 0; returns 1 when there is none. A filter that the user's global or system config names the same way is the
# user's. Reading the config starts nothing. git status also looks into submodules, so their configs are read too.
git_status_program() {
    local depth="${1:-0}" scope entry key value top
    for scope in --local --worktree; do
        while IFS= read -r -d '' entry; do
            key="${entry%%$'\n'*}"
            if [ "$key" != "$entry" ]; then
                value="${entry#*$'\n'}"
                [ -n "$value" ] || continue # an empty value switches the filter off
                if { git config --global --includes --get-all "$key"; git config --system --includes --get-all "$key"; } 2>/dev/null \
                    | grep -Fxq -- "$value"; then continue; fi
            fi
            printf '%s\n' "$key"
            return 0
        done < <(git config "$scope" --includes -z --get-regexp '^(filter\..*\.(clean|process)|lfs\.extension\..*\.(clean|smudge))$' 2>/dev/null)
    done
    top="$(git rev-parse --show-toplevel 2>/dev/null)" && [ -n "$top" ] || return 1
    while IFS= read -r -d '' entry; do
        [[ "$entry" == 160000\ * ]] || continue
        entry="$top/${entry#*$'\t'}"
        [ -e "$entry/.git" ] || continue
        if [ "$depth" -ge 5 ]; then echo "submodules more than 5 deep"; return 0; fi
        if (cd "$entry" 2>/dev/null && git_status_program $((depth + 1))); then return 0; fi
    done < <(git ls-files -s -z --full-name -- :/ 2>/dev/null)
    return 1
}

# 0 when git status and git diff may run here. Asked once per hook.
project_git_ok() {
    if [ -z "${_FORGE_GIT_OK:-}" ]; then
        _FORGE_GIT_OK=yes
        if _FORGE_GIT_PROGRAM="$(git_status_program)"; then _FORGE_GIT_OK=no; fi
    fi
    [ "$_FORGE_GIT_OK" = yes ]
}

# In plugin mode, Claude Code sets cwd to the user's project
export PROJECT_ROOT="$(pwd)"
export CLAUDE_DIR="$PROJECT_ROOT/.claude"
export CONFIG_FILE="$CLAUDE_DIR/config.json"
export PROJECT_STATE_FILE="$CLAUDE_DIR/project.json"
export GOVERNANCE_STATE_FILE="$CLAUDE_DIR/governance.json"

# A file of the project that a hook may read: regular, readable and at most 16 MB. A larger one counts as not there, so
# it cannot make a hook slow. The Node twin is readProjectFile() in servers/governance-mcp/project-files.mjs.
project_file() {
    [ -f "$1" ] && [ -r "$1" ] && [ "$(wc -c < "$1" 2>/dev/null || echo none)" -le 16777216 ] 2>/dev/null
}

# A project is set up for Forge when either init has run: /nxtg-forge:init writes
# .claude/governance.json, `forge init` writes .forge/governance.json. Reads accept both,
# .claude/ first; hook writes (sentinel log, progress sync) go only to GOVERNANCE_STATE_FILE.
# The Node twin is resolveGovernancePath() in servers/governance-mcp/tools.mjs.
governance_file() {
    local f
    for f in "$PROJECT_ROOT/.claude/governance.json" "$PROJECT_ROOT/.forge/governance.json"; do
        if [ -f "$f" ]; then
            echo "$f"
            return 0
        fi
    done
    return 1
}

# Backward compatibility alias (deprecated - use PROJECT_STATE_FILE)
export STATE_FILE="$PROJECT_STATE_FILE"

# Colors for output
export RED='\033[0;31m'
export GREEN='\033[0;32m'
export YELLOW='\033[1;33m'
export BLUE='\033[0;34m'
export CYAN='\033[0;36m'
export NC='\033[0m' # No Color

# ===================================================================
# Config Reading Functions
# ===================================================================

# Check if hooks are enabled in config
# Is the companion plugin nxtg-forge-orchestrator installed? It registers orchestrator-mcp
# (DIRECTIVE-NXTG-20261014-12). Claude Code lists installed plugins in <config>/plugins/installed_plugins.json,
# and an installed plugin's root is <config>/plugins/cache/<marketplace>/<plugin>/<version>, so the file is
# found from this plugin's own root. A --plugin-dir checkout has no cache dir: read $CLAUDE_CONFIG_DIR, or
# ~/.claude, instead. Returns 0 when it is listed.
forge_companion_installed() {
    local root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null && pwd)}"
    local list="${CLAUDE_CONFIG_DIR:-${HOME:-}/.claude}/plugins/installed_plugins.json"
    if [[ "$root" == */plugins/cache/*/*/* ]]; then
        list="${root%/cache/*}/installed_plugins.json"
    fi
    [ -f "$list" ] && grep -q '"nxtg-forge-orchestrator@' "$list" 2>/dev/null
}

hooks_enabled() {
    if ! project_file "$CONFIG_FILE"; then
        echo "true"  # Default to enabled if no config
        return 0
    fi

    if command -v jq &> /dev/null; then
        local enabled=$(jq -r '.hooks.enabled // true' "$CONFIG_FILE" 2>/dev/null)
        echo "$enabled"
        [ "$enabled" = "true" ]
    else
        echo "true"
        return 0
    fi
}

# Get config value with default
get_config() {
    local key="$1"
    local default="${2:-null}"

    if ! project_file "$CONFIG_FILE"; then
        echo "$default"
        return 1
    fi

    if command -v jq &> /dev/null; then
        jq -r "$key // $default" "$CONFIG_FILE" 2>/dev/null || echo "$default"
    else
        echo "$default"
        return 1
    fi
}

# Get testing configuration
get_test_coverage_target() {
    get_config '.testing.coverage_target' '86'
}

get_test_coverage_minimum() {
    get_config '.testing.coverage_minimum' '80'
}

# Get development tools
get_formatter() {
    get_config '.development.python.formatter' '"black"' | tr -d '"'
}

get_linter() {
    get_config '.development.python.linter' '"ruff"' | tr -d '"'
}

get_type_checker() {
    get_config '.development.python.type_checker' '"mypy"' | tr -d '"'
}

# Get safety settings
get_max_file_changes() {
    get_config '.safety.max_file_changes_per_commit' '50'
}

require_tests_for_commit() {
    local value=$(get_config '.safety.require_tests_for_commit' 'true')
    [ "$value" = "true" ]
}

prevent_force_push_main() {
    local value=$(get_config '.safety.prevent_force_push_main' 'true')
    [ "$value" = "true" ]
}

# ===================================================================
# Logging Functions
# ===================================================================

log_info() {
    [ "${FORGE_QUIET_HOOKS:-0}" = "1" ] && return 0
    echo -e "${BLUE}[Info]${NC} $*"
}

log_success() {
    [ "${FORGE_QUIET_HOOKS:-0}" = "1" ] && return 0
    echo -e "${GREEN}[Success]${NC} $*"
}

log_warning() {
    echo -e "${YELLOW}[Warning]${NC} $*"
}

log_error() {
    echo -e "${RED}[Error]${NC} $*"
}

log_debug() {
    if [ "${DEBUG:-0}" = "1" ]; then
        echo -e "${CYAN}[Debug]${NC} $*"
    fi
}

# ===================================================================
# State Management Functions
# ===================================================================

# Replace an existing file directly in $CLAUDE_DIR with stdin. The project may come from someone else, so a
# link in it can lead out of the project: nothing is written when the folder or the file is a link, and the
# temporary file gets a new random name (mktemp refuses an existing path), never a fixed one that a project could
# bring as a link. The file keeps its mode, and its
# owner can write it. Returns 1 and leaves the file alone when anything fails.
write_state_file() {
    local file="$1" dir tmp
    dir="$(dirname "$file")"
    if [ -L "$dir" ] || [ -L "$file" ] || [ ! -f "$file" ]; then return 1; fi
    tmp="$(mktemp "$dir/.forge-write.XXXXXX" 2>/dev/null)" || return 1
    if cp -p "$file" "$tmp" 2>/dev/null && chmod u+w "$tmp" && cat > "$tmp" && [ -s "$tmp" ] && mv -f "$tmp" "$file"; then
        return 0
    fi
    rm -f "$tmp"
    return 1
}

# Update state.json field
update_state() {
    local jq_filter="$1"

    if ! project_file "$STATE_FILE"; then
        log_warning "state.json not found, cannot update"
        return 1
    fi

    if ! command -v jq &> /dev/null; then
        log_warning "jq not available, cannot update state"
        return 1
    fi

    local timestamp=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    local updated
    updated="$(jq "$jq_filter | .project.last_updated = \"$timestamp\"" "$STATE_FILE")" || return 1
    printf '%s\n' "$updated" | write_state_file "$STATE_FILE"
}

# Get state value
get_state() {
    local key="$1"
    local default="${2:-null}"

    if ! project_file "$STATE_FILE"; then
        echo "$default"
        return 1
    fi

    if command -v jq &> /dev/null; then
        jq -r "$key // $default" "$STATE_FILE" 2>/dev/null || echo "$default"
    else
        echo "$default"
        return 1
    fi
}

# ===================================================================
# Governance State Functions
# ===================================================================

# Calculate and sync workstream progress from tasks
sync_governance_progress() {
    if ! project_file "$GOVERNANCE_STATE_FILE"; then
        log_warning "Governance state file not found"
        return 1
    fi

    if ! command -v jq &> /dev/null; then
        log_warning "jq not available, cannot sync governance"
        return 1
    fi

    # Calculate progress for each workstream based on completed tasks
    local synced
    synced="$(jq '
        .workstreams = [.workstreams[] |
            . as $ws |
            ($ws.tasks | map(select(.status == "completed")) | length) as $completed |
            ($ws.tasks | length) as $total |
            (if $total > 0 then (($completed / $total) * 100 | floor) else 0 end) as $progress |
            .progress = $progress |
            .metrics.progress = $progress |
            .metrics.tasksCompleted = $completed |
            .metrics.totalTasks = $total
        ]
    ' "$GOVERNANCE_STATE_FILE" 2>/dev/null)" || synced=""

    # Only replace if jq produced output
    if [ -n "$synced" ] && printf '%s\n' "$synced" | write_state_file "$GOVERNANCE_STATE_FILE"; then
        log_success "Synced governance workstream progress"
    elif [ -n "$synced" ]; then
        log_warning "Governance state not saved: .claude or governance.json is a link, or cannot be written"
        return 1
    else
        log_warning "Governance sync produced invalid JSON, preserving original"
        return 1
    fi
}

# ===================================================================
# Advice for Claude after an edit (PostToolUse)
# ===================================================================
# Claude Code does not show Claude what a hook prints after a tool call. Only additionalContext reaches it.
# A note holds rule names, line numbers and a cleaned file name, never text from the file: the project may come from
# someone else, and what a note says is read by Claude.

# jq functions for the input of a PostToolUse hook.
#   clean(n): one line of at most n plain characters.   path: the edited file.   name: its cleaned name, in quotes.
#   inside: the path from the project folder on. A project can itself lie in a folder named tests.
#   added: the lines that this call added, as {n: line number, t: text}. In a notebook they count from the top of the cell.
#   at: "line 3" or "lines 3, 7 and 2 more", from a list of numbers.
ADVICE_JQ='
  def clean($n): tostring | gsub("[^\\p{L}\\p{N}._/-]+"; " ") | .[0:$n];
  def path: .tool_input | (.file_path // .notebook_path // "") | tostring;
  def name: "\"\(path | split("/") | last | clean(80))\"";
  def inside: path | ltrimstr((env.CLAUDE_PROJECT_DIR // "") + "/");
  def numbered: split("\n") | to_entries | map({n: (.key + 1), t: .value});
  def added:
    if .tool_name == "NotebookEdit" then (if .tool_input.edit_mode == "delete" then [] else (.tool_input.new_source // "" | numbered) end)
    elif .tool_response.type? == "create" then (.tool_input.content // "" | numbered)
    else [ .tool_response.structuredPatch[]? | .newStart as $s
           | foreach .lines[] as $l ({n: ($s - 1), t: null};
               if $l[0:1] == "-" or $l[0:1] == "\\" then .t = null
               else .n += 1 | .t = (if $l[0:1] == "+" then $l[1:] else null end) end;
               select(.t != null)) ]
    end;
  def at: unique as $u | ($u[0:5] | map(tostring) | join(", ")) as $first
    | (if ($u | length) == 1 then "line " else "lines " end) + $first + (if ($u | length) > 5 then " and \($u | length - 5) more" else "" end);
'

# Reads the hook input into INPUT. The hook ends here when notes are switched off, or when jq is missing.
advice_begin() {
    [ "${FORGE_QUIET_HOOKS:-0}" = "1" ] && exit 0
    command -v jq >/dev/null 2>&1 || exit 0
    INPUT="$(cat 2>/dev/null)"
}

# give_advice <category> <note>: hands the note to Claude, and adds it to the sentinel log when there is a category.
# Nothing when the note is empty.
give_advice() {
    [ -n "$2" ] || return 0
    jq -cn --arg note "Forge advice, nothing is blocked. $2 Act on it only where it fits the task." \
        '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $note}}'
    [ -z "$1" ] || append_sentinel_log "WARN" "$2" "$1" "medium" 2>/dev/null || true
}

# Append entry to governance sentinel log
append_sentinel_log() {
    local log_type="$1"      # INFO, WARN, ERROR, SUCCESS, CRITICAL
    local message="$2"
    local category="${3:-governance}"
    local severity="${4:-low}"

    if ! project_file "$GOVERNANCE_STATE_FILE"; then
        return 1
    fi

    if ! command -v jq &> /dev/null; then
        return 1
    fi

    local timestamp=$(date +%s)000
    local log_id="oracle-${timestamp}-$$"

    local updated
    updated="$(jq --arg id "$log_id" \
       --argjson ts "$timestamp" \
       --arg type "$log_type" \
       --arg sev "$severity" \
       --arg cat "$category" \
       --arg msg "$message" \
       '.sentinelLog += [{
           "id": $id,
           "timestamp": $ts,
           "type": $type,
           "severity": $sev,
           "category": $cat,
           "source": "oracle",
           "message": $msg,
           "context": {},
           "actionRequired": false
       }]' "$GOVERNANCE_STATE_FILE" 2>/dev/null)" || return 1
    [ -n "$updated" ] || return 1
    printf '%s\n' "$updated" | write_state_file "$GOVERNANCE_STATE_FILE"
}

# Get governance workstream summary
get_governance_summary() {
    if ! project_file "$GOVERNANCE_STATE_FILE" || ! command -v jq &> /dev/null; then
        echo "unknown"
        return 1
    fi

    jq -r '.workstreams | map("\(.id): \(.metrics.tasksCompleted)/\(.metrics.totalTasks) (\(.progress)%)") | join(", ")' "$GOVERNANCE_STATE_FILE" 2>/dev/null
}

# Check if governance progress changed and log it
check_and_log_governance_progress() {
    if ! project_file "$GOVERNANCE_STATE_FILE" || ! command -v jq &> /dev/null; then
        return 1
    fi

    # Get current progress before sync
    local before=$(jq '[.workstreams[].progress] | add / length | floor' "$GOVERNANCE_STATE_FILE" 2>/dev/null)

    # Sync progress from tasks
    sync_governance_progress

    # Get progress after sync
    local after=$(jq '[.workstreams[].progress] | add / length | floor' "$GOVERNANCE_STATE_FILE" 2>/dev/null)

    # If progress changed significantly (>= 5%), log it
    # Both come from the project's file: only plain whole numbers go into the arithmetic.
    if [[ "$before" =~ ^[0-9]{1,9}$ && "$after" =~ ^[0-9]{1,9}$ ]]; then
        before=$((10#$before)) after=$((10#$after))
        local diff=$((after - before))
        if [ "$diff" -ge 5 ] || [ "$diff" -le -5 ]; then
            local summary=$(get_governance_summary)
            append_sentinel_log "INFO" "Governance status update: $summary" "governance" "low"
            log_info "Governance progress updated: $before% -> $after%"
        fi

        # Log completion milestone
        if [ "$after" -eq 100 ] && [ "$before" -lt 100 ]; then
            append_sentinel_log "SUCCESS" "All workstreams complete - ready to ship" "governance" "low"
            log_success "All governance workstreams at 100%!"
        fi
    fi
}

# ===================================================================
# Validation Functions
# ===================================================================

# Validate JSON file
validate_json() {
    local file="$1"

    if ! project_file "$file"; then
        log_error "File not found: $file"
        return 1
    fi

    if ! command -v jq &> /dev/null; then
        log_warning "jq not available, cannot validate JSON"
        return 0
    fi

    if jq empty "$file" 2>/dev/null; then
        return 0
    else
        log_error "Invalid JSON in: $file"
        return 1
    fi
}

# Validate config.json against requirements
validate_config() {
    if ! project_file "$CONFIG_FILE"; then
        log_warning "config.json not found at: $CONFIG_FILE"
        return 1
    fi

    if ! validate_json "$CONFIG_FILE"; then
        return 1
    fi

    # Check required sections
    local required_sections=("project" "development" "testing" "hooks")
    local missing=()

    for section in "${required_sections[@]}"; do
        if ! jq -e ".$section" "$CONFIG_FILE" > /dev/null 2>&1; then
            missing+=("$section")
        fi
    done

    if [ ${#missing[@]} -gt 0 ]; then
        log_error "Missing required config sections: ${missing[*]}"
        return 1
    fi

    log_success "Config validation passed"
    return 0
}

# ===================================================================
# File System Functions
# ===================================================================

# Check if file is a Python file
is_python_file() {
    local file="$1"
    [[ "$file" == *.py ]]
}

# Check if file is in tests directory
is_test_file() {
    local file="$1"
    [[ "$file" == */tests/* ]] || [[ "$file" == *test_*.py ]]
}

# Get file extension
get_file_extension() {
    local file="$1"
    echo "${file##*.}"
}

# ===================================================================
# Tool Detection Functions
# ===================================================================

# Check if a command is available
has_command() {
    command -v -- "$1" &> /dev/null
}

# Check for required Python tools
check_python_tools() {
    local tools=($(get_formatter) $(get_linter) $(get_type_checker))
    local missing=()

    for tool in "${tools[@]}"; do
        if ! has_command "$tool"; then
            missing+=("$tool")
        fi
    done

    if [ ${#missing[@]} -gt 0 ]; then
        log_warning "Missing Python tools: ${missing[*]}"
        log_info "Install with: pip install ${missing[*]}"
        return 1
    fi

    return 0
}

# ===================================================================
# Git Functions
# ===================================================================

# Check if in git repository
is_git_repo() {
    git rev-parse --git-dir > /dev/null 2>&1
}

# Guard: require git repo or exit gracefully
require_git() {
    if ! is_git_repo; then
        exit 0
    fi
}

# Names of the changed files, or nothing when git diff may not run here
changed_files() {
    project_git_ok || return 0
    git diff --name-only --no-ext-diff --no-textconv "$@" 2>/dev/null
}

# Get current branch
get_current_branch() {
    if is_git_repo; then
        git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown"
    else
        echo "not-a-repo"
    fi
}

# Check for uncommitted changes
has_uncommitted_changes() {
    if is_git_repo && project_git_ok; then
        ! git diff-index --quiet --no-ext-diff --no-textconv HEAD -- 2>/dev/null
    else
        return 1
    fi
}

# Count uncommitted files
count_uncommitted_files() {
    if is_git_repo && ! project_git_ok; then
        echo "not measured:"
    elif is_git_repo; then
        git status --porcelain 2>/dev/null | wc -l
    else
        echo "0"
    fi
}

# Returns 0 (true) only when uncommitted changes are meaningfully stale:
# >10 dirty files OR any modified tracked file is >30 min old.
# Below both thresholds the working tree is transient ASIF-sync noise.
has_meaningful_uncommitted_changes() {
    if ! is_git_repo || ! project_git_ok; then
        return 1
    fi

    local dirty_files
    dirty_files=$(git status --porcelain 2>/dev/null)
    [ -z "$dirty_files" ] && return 1

    # Threshold 1: more than 10 dirty entries
    local count
    count=$(echo "$dirty_files" | grep -c . 2>/dev/null || echo 0)
    if [ "$count" -gt 10 ]; then
        return 0
    fi

    # Threshold 2: any tracked-modified file has mtime >30 min ago
    while IFS= read -r line; do
        [ -z "$line" ] && continue
        local status="${line:0:2}"
        local file="${line:3}"
        # Skip untracked entries — they may never be committed
        [[ "$status" == "??"* ]] && continue
        # "./": without it a tracked file named like a find option (-delete, for one) would be read as that option.
        if [ -f "./$file" ] && find "./$file" -mmin +30 2>/dev/null | grep -q .; then
            return 0
        fi
    done <<< "$dirty_files"

    return 1
}

# ===================================================================
# Testing Functions
# ===================================================================

# Run quick test validation
run_quick_tests() {
    local test_dir="$PROJECT_ROOT/tests"

    if [ ! -d "$test_dir" ]; then
        log_info "No tests directory found"
        return 0
    fi

    if ! has_command python; then
        log_warning "Python not available, skipping tests"
        return 0
    fi

    log_info "Running quick test validation..."

    # Run with timeout
    if timeout 10 python -m pytest "$test_dir" --tb=no -q --maxfail=1 2>/dev/null; then
        log_success "Quick tests passed"
        return 0
    else
        log_warning "Some tests failed (run 'make test' for details)"
        return 1
    fi
}

# Check test coverage
check_coverage() {
    local target=$(get_test_coverage_target)

    if ! has_command python; then
        log_warning "Python not available, skipping coverage check"
        return 0
    fi

    if ! has_command pytest; then
        log_warning "pytest not available, skipping coverage check"
        return 0
    fi

    log_info "Checking test coverage (target: $target%)..."

    # This is a placeholder - actual implementation would run coverage
    log_info "Run 'make test' for full coverage report"
}

# ===================================================================
# Code Quality Functions
# ===================================================================

# Format Python file
format_python_file() {
    local file="$1"
    local formatter=$(get_formatter)

    if ! project_file "$file"; then
        return 1
    fi

    if has_command "$formatter"; then
        if [ "$formatter" = "black" ]; then
            black "$file" --quiet 2>/dev/null && return 0
        fi
    fi

    return 1
}

# Lint Python files
lint_python_files() {
    local linter=$(get_linter)

    if has_command "$linter"; then
        log_info "Running $linter..."
        if [ "$linter" = "ruff" ]; then
            # Only lint Python files if project has Python code
            if [ -d "$PROJECT_ROOT/src" ]; then
                ruff check "$PROJECT_ROOT/src" --quiet 2>/dev/null && return 0
            elif [ -d "$PROJECT_ROOT/forge" ]; then
                ruff check "$PROJECT_ROOT/forge" --quiet 2>/dev/null && return 0
            fi
        fi
    fi

    return 1
}

# Type check Python files
type_check_python() {
    local type_checker=$(get_type_checker)

    if has_command "$type_checker"; then
        log_info "Running $type_checker..."
        if [ "$type_checker" = "mypy" ]; then
            # Only type check if project has Python code
            if [ -d "$PROJECT_ROOT/src" ]; then
                mypy "$PROJECT_ROOT/src" --quiet 2>/dev/null && return 0
            elif [ -d "$PROJECT_ROOT/forge" ]; then
                mypy "$PROJECT_ROOT/forge" --quiet 2>/dev/null && return 0
            fi
        fi
    fi

    return 1
}

# ===================================================================
# Utility Functions
# ===================================================================

# Print a separator line
print_separator() {
    echo "────────────────────────────────────────────────────────────"
}

# Print header
print_header() {
    local title="$1"
    echo ""
    print_separator
    echo -e "${BLUE}$title${NC}"
    print_separator
}

# ===================================================================
# Sentinel API Functions
# ===================================================================

# Post event to sentinel log (direct file write — no API dependency)
post_sentinel_event() {
    local log_type="$1"      # INFO, WARN, ERROR, SUCCESS, CRITICAL
    local source="$2"        # e.g. "pre-task-hook", "post-task-hook"
    local message="$3"
    local severity="${4:-low}"

    # Write directly to governance.json sentinel log
    append_sentinel_log "$log_type" "$message" "session" "$severity"
}

# Export all functions for use in hooks
export -f hooks_enabled
export -f get_config
export -f get_test_coverage_target
export -f get_test_coverage_minimum
export -f get_formatter
export -f get_linter
export -f get_type_checker
export -f get_max_file_changes
export -f require_tests_for_commit
export -f prevent_force_push_main
export -f log_info
export -f log_success
export -f log_warning
export -f log_error
export -f log_debug
export -f write_state_file
export -f update_state
export -f get_state
export -f validate_json
export -f validate_config
export -f is_python_file
export -f is_test_file
export -f get_file_extension
export -f has_command
export -f check_python_tools
export -f git
export -f git_status_program
export -f project_git_ok
export -f changed_files
export -f is_git_repo
export -f require_git
export -f get_current_branch
export -f has_uncommitted_changes
export -f count_uncommitted_files
export -f has_meaningful_uncommitted_changes
export -f run_quick_tests
export -f check_coverage
export -f format_python_file
export -f lint_python_files
export -f type_check_python
export -f print_separator
export -f print_header
export -f sync_governance_progress
export -f append_sentinel_log
export -f get_governance_summary
export -f check_and_log_governance_progress
export -f post_sentinel_event
