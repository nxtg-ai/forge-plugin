#!/bin/bash
#
# NXTG-Forge Governance Check
# PostToolUse hook for Write/Edit/NotebookEdit: a note to Claude about what this edit added.
# NON-BLOCKING: always exits 0. FORGE_QUIET_HOOKS=1 switches it off.
#
#   as any      in TypeScript, as a cast: it switches the type checker off for that value
#   localhost   a fixed address with a port, unless the line asks the environment first

source "$(cd "${BASH_SOURCE[0]%/*}" >/dev/null 2>&1; pwd)/../../servers/lib/absolute-path.sh"
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

advice_begin
NOTE="$(printf '%s' "$INPUT" | jq -r "$ADVICE_JQ"'
  # Outside of a comment? $before is what stands before the match on its line.
  def live($before; $hash): ($before | test("^\\s*(\\*|/\\*)|(^|[^:])//") or ($hash and test("(^|\\s)#"))) | not;
  # Text in quotes is not code: "same as any other" is no cast.
  def unquoted: gsub("\"[^\"]*\""; "\"\"") | gsub("\u0027[^\u0027]*\u0027"; "\u0027\u0027");
  def cast: contains("as any") and (unquoted | (split("//")[0] // "") as $code
    | live($code; false) and ($code | test("[\\w)\\]}\"\u0027`>!]\\s+as any(?![\\w$-])")));
  def fixed_address($hash): (split("localhost:")) as $parts
    | ($parts | length) > 1 and ($parts[1] | test("^[0-9]")) and live($parts[0]; $hash)
      and ($parts[0] | test("process\\.env|import\\.meta\\.env|(Deno|Bun)\\.env|os\\.environ|getenv|Getenv|LookupEnv|env::var|env!\\(") | not);

  path as $p | name as $name | (.tool_response.language? // "python") as $lang
  | ($p | test("\\.(ts|tsx|mts|cts)$")) as $ts
  | ($p | test("\\.(py|ipynb)$")) as $hash
  | if ($p | test("\\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rs|go|ipynb)$") | not)
       or ($p | test("__tests__|\\.(test|spec)\\.|(^|/)(tests?|fixtures|testdata)/|(^|/)test_[^/]*\\.py$|_test\\.(py|go)$"))
       or .tool_response.cell_type? == "markdown" or .tool_input.cell_type? == "markdown"
    then empty
    else
      [added[] | select(.t | length < 2000)] as $a # a longer line is generated code
      | [ (if $ts then [$a[] | select(.t | cast) | .n] | select(length > 0) | "\(at): a cast to \"any\" switches the type checker off (as-any)." else empty end),
          ([$a[] | select(.t | fixed_address($hash)) | .n] | select(length > 0) | "\(at): a fixed localhost address; a setting from the environment also works elsewhere (localhost)." ) ]
      | select(length > 0) | "In \(if $p | endswith(".ipynb") then "the new cell of " else "" end)\($name): \(join(" "))"
    end' 2>/dev/null)" || NOTE=""
give_advice "code-quality" "$NOTE"
exit 0
