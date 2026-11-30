#!/usr/bin/env bash
# DCO check: every commit in <base>..<head> needs a "Signed-off-by:" line whose email matches the commit's
# author email (what `git commit -s` writes). It skips merge commits (GitHub's "Update branch" makes them)
# and bot authors (dependabot[bot], github-actions[bot]), which cannot certify the DCO.
# Usage: check-dco.sh <base-sha> <head-sha>    Exit 1 if any commit fails, 0 otherwise.
set -u  # no pipefail: a grep -q that stops reading early must not fail the match by SIGPIPE
base="${1:?usage: check-dco.sh <base-sha> <head-sha>}"
head="${2:?usage: check-dco.sh <base-sha> <head-sha>}"

commits=$(git rev-list --no-merges --reverse "${base}..${head}") || { echo "DCO: cannot list commits ${base}..${head}"; exit 1; }
checked=0 failed=0
for c in $commits; do
  email=$(git log -1 --format='%ae' "$c")
  subject=$(git log -1 --format='%s' "$c")
  short=$(git rev-parse --short "$c")
  case "$email" in
    *"[bot]@users.noreply.github.com") echo "SKIP  $short (bot author): $subject"; continue ;;
  esac
  checked=$((checked + 1))
  want="<$(printf '%s' "$email" | tr 'A-Z' 'a-z')>"
  if git log -1 --format='%B' "$c" | tr 'A-Z' 'a-z' | grep '^signed-off-by: ' | grep -qF -- "$want"; then
    echo "PASS  $short: $subject"
  else
    failed=$((failed + 1))
    echo "FAIL  $short: no 'Signed-off-by: ... <${email}>' line: $subject"
  fi
done

echo "dco: ${failed} of ${checked} commits unsigned"
if [ "$failed" -gt 0 ]; then
  echo "Fix: sign off with 'git commit -s'. For commits already made, run 'git rebase --signoff ${base}' and force-push the branch. See CONTRIBUTING.md, Developer Certificate of Origin."
  exit 1
fi
exit 0
