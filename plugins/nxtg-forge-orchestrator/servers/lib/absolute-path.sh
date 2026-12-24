# Sourced first by the hooks and launchers. Keeps only the absolute entries of PATH: they run in the open project,
# which may come from someone else, and through "." or an empty entry a program in the project would be found as git or
# jq. The Node twin is absolutePath() in servers/governance-mcp/project-git.mjs. Works in bash 3.2.
forge_absolute_path() {
  local rest="$PATH:" one kept=""
  while [ -n "$rest" ]; do
    one="${rest%%:*}"
    rest="${rest#*:}"
    case "$one" in /*) kept="${kept:+$kept:}$one" ;; esac
  done
  export PATH="${kept:-/usr/local/bin:/usr/bin:/bin}"
}
forge_absolute_path
