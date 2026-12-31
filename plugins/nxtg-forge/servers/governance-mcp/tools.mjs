/**
 * NXTG-Forge Governance MCP — Tool Implementations
 *
 * All tool handler functions extracted from index.mjs so they can be
 * imported in tests without triggering the MCP server stdio connection.
 *
 * Each function accepts an optional `root` parameter that defaults to
 * process.cwd(), allowing tests to point at a fixture directory.
 */

import { execFileSync, execSync, spawn } from "child_process";
import { spawnTied } from "./child.mjs";
import { writeFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, lstatSync, mkdtempSync, accessSync, constants as fsConstants } from "fs";
import { join, dirname, delimiter, isAbsolute } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { tmpdir } from "os";
import { readProjectFile } from "./project-files.mjs";
import { absolutePath, GIT, GIT_ARGS, statusBlocked, toolEnv } from "./project-git.mjs";
import { hasLock, npmOnCopy } from "./project-npm.mjs";
import { folderName, isPythonTested, projectTests } from "../../scripts/project-tests.mjs";
import { listFiles } from "../../scripts/gap-report.mjs";
import { pytestArgs, pytestPython, unittestPlaces } from "../../scripts/python-tests.mjs";
// `open` is imported where it is used (generateDashboard), so the scoring functions load
// without node_modules: /nxtg-forge:status imports getHealthScore from its `!` step.

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Run a shell command and return trimmed stdout, or null on failure.
 * @param {string} cmd - Shell command to execute
 * The command and everything it started have ended when this returns, also after a timeout.
 * @param {object} [opts] - spawnSync options override (cwd, timeout, shell, etc.)
 * @returns {string|null} Trimmed stdout, or null if the command exits non-zero or throws
 */
export function run(cmd, opts = {}) {
  try {
    // stderr is captured, not inherited: /nxtg-forge:status runs these from a `!` step, whose output
    // includes stderr, so a git "not a repository" message would land in the command body.
    const { shell = "/bin/sh", ...rest } = opts;
    const all = { encoding: "utf-8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"], env: toolEnv(), ...rest };
    if (process.platform === "win32") return execSync(cmd, { ...all, ...opts }).trim();
    const r = spawnTied(shell, ["-c", cmd], all);
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`exit ${r.signal ?? r.status}${r.stderr ? `: ${r.stderr.trim()}` : ""}`);
    return r.stdout.trim();
  } catch (err) {
    console.error('[governance-mcp] run() failed:', cmd, err.message || err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// "Not measured": a check that cannot run says so, with the reason, instead of reporting a pass or a zero
// (DIRECTIVE-NXTG-20261117-02). It never counts toward the score.
// ---------------------------------------------------------------------------

export const NOT_MEASURED = "not measured";

/**
 * The path of an executable named `name` on PATH, or null. Reads the directories itself, so it needs no shell.
 * On Windows a program is found as name.exe.
 */
export function whichCmd(name, path = process.env.PATH || "", platform = process.platform) {
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue; // a relative entry could name a program inside the project
    for (const file of platform === "win32" ? [name, `${name}.exe`] : [name]) {
      const p = join(dir, file);
      try {
        accessSync(p, fsConstants.X_OK);
        if (statSync(p).isFile()) return p;
      } catch { /* not here */ }
    }
  }
  return null;
}

/** Why commands that need `tools` (run by `shell`) cannot run, or null when they can. */
export function toolsMissing(tools, shell = "/bin/sh") {
  const missing = [...(existsSync(shell) ? [] : [shell]), ...tools.filter((t) => !whichCmd(t))];
  return missing.length ? `${missing.join(", ")} not available` : null;
}

/** True when `dir` or an ancestor holds `.git`: a repository that git, when present, would read. */
export function hasGitDir(dir) {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return true;
    if (dirname(d) === d) return false;
  }
}

/** True when `dir` holds no entries at all: there is nothing to measure. */
export function isEmptyDir(dir) {
  try { return readdirSync(dir).length === 0; } catch { return false; }
}

/**
 * Parse a JSON file from disk and return the parsed object, or null on failure.
 * @param {string} filePath - Absolute path to the JSON file
 * @returns {object|null} Parsed JSON object, or null if the file is missing or malformed
 */
export function readJson(filePath) {
  try {
    return JSON.parse(readProjectFile(filePath));
  } catch (err) {
    console.error('[governance-mcp] readJson() failed:', filePath, err.message || err);
    return null;
  }
}

/**
 * MCP server version string, read dynamically from package.json at module load time.
 * Falls back to "unknown" if package.json is missing or unreadable.
 * @type {string}
 */
// fileURLToPath, not the dirname property of import.meta: start.sh accepts any Node 20, and that property
// needs Node 20.11 (Opus seat 2 reproduced a crash at load on 20.10).
export const serverVersion = readJson(join(dirname(fileURLToPath(import.meta.url)), "package.json"))?.version ?? "unknown";

// BUG-05: Build artifact directories to exclude from all find AND grep commands.
const EXCLUDED_DIRS = [
  "node_modules", "dist", ".git",
  ".next", "build", "out", "target",
  "coverage", ".nyc_output", "__pycache__", ".pytest_cache",
  "vendor", ".venv", ".turbo", ".vite", ".stryker-tmp", "dist-ui",
  ".nxtg-forge", ".claude", ".forge",
];
// Every pipeline below reads find's output one path per line, or prints a path in front of a match. A path
// that contains a newline would be split in two there, and the second part, which no longer starts with "./",
// could reach wc or grep as an option or as a different path. No find here reports such a path.
// -type f: a link is not counted beside the file it leads to, and a link to a device is not read without end.
// $'...' is bash quoting: every command that uses this list runs with shell "/bin/bash".
const NO_NEWLINE_PATHS = `-type f -not -path $'*\\n*'`;
export const BUILD_ARTIFACT_EXCLUDES = [...EXCLUDED_DIRS.map((d) => `-not -path "*/${d}/*"`), NO_NEWLINE_PATHS].join(" ");
// `-not -path` only filters what find prints: find still walks every file under target/ or node_modules, which
// took over 15 s per command on a large Rust or Node project, so the health tool never answered (DIRECTIVE-NXTG-20261201-05).
// Every find for a count starts with this: an excluded directory is pruned, never entered. GNU and BSD find both support it.
export const PRUNE_EXCLUDED = `\\( -type d \\( ${EXCLUDED_DIRS.map((d) => `-name "${d}"`).join(" -o ")} \\) -prune \\) -o`;
// What the secret and eval() scan leaves out: dependencies and build output, not Forge's own folders.
const PRUNE_UNSCANNED = `\\( -type d \\( ${EXCLUDED_DIRS.filter((d) => ![".nxtg-forge", ".claude", ".forge"].includes(d)).map((d) => `-name "${d}"`).join(" -o ")} \\) -prune \\) -o`;
const UNFINISHED = "it failed or took over 15 s"; // not "nothing found"
// The patterns are for grep -E and reach it through the environment, so no shell reads them. `known` is a line that the
// pattern must find: grep tries it first, and when it does not, the scan is not measured instead of clean.
// A name, then = or := or a colon, then a quoted value: password = "x", API_KEY: 'x', "secret": "x", secret: string = "x",
// also with a letter before the quote (Rust's r"x", Python's b"x") and in backticks.
const hardcoded = (name) => `${name}["']?[[:space:]]*(:[[:space:]]*(string|str|&str)[[:space:]]*)?(:?=|:)[[:space:]]*([rbfu]{0,2}#*("[^"]+"|'[^']+')|\`[^\`]+\`)`;
const SECRETS = [
  { label: "Hardcoded password", pattern: hardcoded("(password|passwd)"), known: 'password = "x"' },
  { label: "Hardcoded API key", pattern: hardcoded("api[_-]?key"), known: 'api_key = "x"' },
  { label: "Hardcoded secret", pattern: hardcoded("secret([_-]?(access[_-]?)?key)?"), known: 'secret = "x"' },
];
const EVAL = { pattern: "(^|[^[:alnum:]_$])eval[[:space:]]*[(]", known: 'eval("1")' };
const SECRET_EXTS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "py", "go", "rs"];
// Not a secret: a placeholder, a template, a word for the field itself, or text for people to read (it has a space).
const PLACEHOLDER = /^[$<{%*.-]|\$\{|^(your|change|replace)([-_ ]|$)|^changeme|^x{3,}|^todo\b|example|placeholder|dummy|redacted|[^\S\r]|^(password|passwd|secret|api[-_]?key|string|str|text|none|null|undefined|test)[:*?!.]*$/i;
const IN_TESTS = /(^|\/)(tests?|specs?|fixtures|testdata|__tests__|__mocks__|__fixtures__)\//;

/**
 * What a pattern finds in files with these endings, as `grep -Hno` prints it: { found, unread }, or null when the scan
 * did not finish. `unread` is the first complaint of find or grep, a file without read permission for one. A grep that
 * was killed says nothing, so its exit is looked at as well: 0 and 1 are an answer.
 */
function scan(root, { pattern, known }, exts, flags) {
  const names = exts.map((e) => `-name "*.${e}"`).join(" -o ");
  const raw = run(
    `printf '%s\\n' "$FORGE_KNOWN" | grep -qE -- "$FORGE_PATTERN" || exit 3; set -o pipefail; exec 3>&1
    said=$(find . ${PRUNE_UNSCANNED} \\( \\( ${names} \\) ${NO_NEWLINE_PATHS} \\) -exec sh -c 'grep -HnoIE${flags} -- "$FORGE_PATTERN" "$@"; rc=$?; [ "$rc" -le 1 ] || echo "grep stopped with exit $rc" >&2' sh {} + 2>&1 1>&3 | head -c 300) || said="\${said:-find stopped}"
    [ -z "$said" ] || printf '\\n!%s\\n' "$said"`,
    { cwd: root, shell: "/bin/bash", env: { ...toolEnv(), FORGE_PATTERN: pattern, FORGE_KNOWN: known }, maxBuffer: 64 * 1024 * 1024 }
  );
  if (raw === null) return null;
  const lines = raw.split("\n").filter(Boolean);
  const at = lines.findIndex((l) => l.startsWith("!")); // a path starts with "./"
  return { found: at < 0 ? lines : lines.slice(0, at), unread: at < 0 ? null : lines[at].slice(1) };
}

/** Which lines of a Rust file are in a test module, from #[cfg(test)] to the brace that closes it: 1 at each line number. */
function rustTestLines(root, file) {
  try {
    const text = readProjectFile(join(root, file));
    if (!text.includes("#[cfg(test)]")) return [];
    const lines = text.split("\n");
    const inTests = new Uint8Array(lines.length + 1);
    for (let i = 0; i < lines.length; i++) {
      const indent = /^(\s*)#\[cfg\(test\)\]/.exec(lines[i])?.[1];
      if (indent === undefined) continue;
      let mod = i;
      while (mod < lines.length && !/\bmod\s+\w+/.test(lines[mod]) && (mod === i || /^\s*(#|\/\/|$)/.test(lines[mod]))) mod++;
      if (!/\bmod\s+\w+\s*\{\s*$/.test(lines[mod] ?? "")) { i = Math.max(i, mod); inTests[i + 1] = 1; continue; } // one line
      const brace = `${indent}}`;
      let end = mod + 1;
      while (end < lines.length && !lines[end].startsWith(brace)) end++;
      inTests.fill(1, i + 1, end + 2);
      i = end;
    }
    return inTests;
  } catch { return []; } // then it counts
}

/** One line of `scan` in its parts. The value is what stands between the last two quotes. Every step reads the line once. */
function secretParts(l) {
  const [place, file, line] = /^([^]*?):(\d+):/.exec(l) ?? [];
  if (!place) return null;
  const text = l.slice(place.length);
  const open = text.lastIndexOf(text.at(-1), text.length - 2);
  const op = /(:?=|:)\s*[rbfu]{0,2}#*$/i.exec(text.slice(0, Math.max(open, 0)));
  return op && { file, line: Number(line), name: text.slice(0, op.index).trim(), op: op[1], value: text.slice(open + 1, -1) };
}

/** Findings of one kind of secret, without the value: it would end up in a chat, a log or a report. */
function hardcodedSecrets(root, kind) {
  const until = Date.now() + 15000;
  const all = scan(root, kind, SECRET_EXTS, "i");
  if (!all) return null;
  const found = [];
  let rust = {}; // the lines of one file come one after the other, so it is read once
  for (const l of all.found) {
    if (Date.now() > until) return { found, unread: UNFINISHED };
    const { file, line, name, op, value } = secretParts(l) ?? {};
    if (!file || IN_TESTS.test(file) || TEST_FILE_NAME.test(file) || PLACEHOLDER.test(value)) continue;
    // After a colon it can be a label or a type as well: there it has to look like a secret.
    if (op === ":" && !(value.length >= 8 && /\d/.test(value) && /[a-z]/i.test(value))) continue;
    if (file.endsWith(".rs")) {
      if (rust.file !== file) rust = { file, inTests: rustTestLines(root, file) };
      if (rust.inTests[line]) continue;
    }
    found.push(`${value.length > 3 ? file.replaceAll(value, "***") : file}:${line}: ${name} ${op} "***"`);
  }
  return { found, unread: all.unread };
}

// A test file, by its name: JS/TS *.test.* / *.spec.* / *.cy.* / __tests__/, Python test_*, *_test.py and tests.py,
// Go *_test.go, and Rust integration tests (*.rs under a tests/ folder).
// Rust and Python also keep tests in files with any name, most often beside the code (Rust's #[cfg(test)] module).
// Such a file is a test file because it holds test cases (TEST_CASE below), and it is still a source file. Without
// that rule a Rust project had 0 test files beside its test cases, and one tool said "no tests" where another counted
// them. TEST_FILE_NAME is the same list for a path from git (getGovernanceScore).
const TEST_FILE_EXPR = `\\( -name "*.test.*" -o -name "*.spec.*" -o -name "*.cy.*" -o -name "tests.py" -o -name "test_*" -o -name "*_test.py" -o -name "*_test.go" -o -path "*/__tests__/*" -o -path "*/tests/*.rs" \\)`;
const TEST_FILE_NAME = /(\.(test|spec|cy)\.[^/]*$|_test\.(go|py)$|(^|\/)test_[^/]*$|(^|\/)tests\.py$|(^|\/)tests\/(.*\/)?[^/]*\.rs$|(^|\/)__tests__\/)/;
// One test case, for grep -E. [[:space:]], not \s: git grep uses the regex library of the system.
const TEST_CASE = {
  // #[test], any path in front of ::test (#[tokio::test], #[sqlx::test(migrations = "db")], ...), #[wasm_bindgen_test],
  // #[rstest], #[test_case], each with or without (arguments); #[cfg(test)] and names that
  // only start with "test" (#[my_crate::testing]) do not count
  rust: "#\\[(([A-Za-z_][A-Za-z0-9_]*::)*test|wasm_bindgen_test|rstest|test_case)[](]",
  python: "^[[:space:]]*(async[[:space:]]+)?def[[:space:]]+test_",
};

const MANIFESTS = ["package.json", "Cargo.toml", "pyproject.toml", "go.mod"];
const NOT_APP_DIRS = ["node_modules", ".git", ".nxtg-forge", ".claude", ".forge"];
// Without a manifest nothing says which language the project has, so 0 tests would only mean "none that Forge knows".
const NO_MANIFEST = "no package.json, Cargo.toml, pyproject.toml or go.mod in this folder or one folder down, so Forge does not know "
  + "the project's language. To have its tests counted, add the one your project uses, or open the folder that has it";

/**
 * Find the directory that contains the project manifest (package.json, Cargo.toml, etc.).
 * Checks startDir first (preserves existing behavior), then walks one level deep.
 * Skips node_modules, .git, .nxtg-forge, .claude, .forge.
 */
export function findApplicationRoot(startDir) {
  // 1. Check startDir itself first
  for (const m of MANIFESTS) {
    if (existsSync(join(startDir, m))) return startDir;
  }

  // 2. Walk one level deep — find first subdirectory with a manifest
  try {
    const entries = readdirSync(startDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (NOT_APP_DIRS.includes(entry.name)) continue;
      const candidate = join(startDir, entry.name);
      for (const m of MANIFESTS) {
        if (existsSync(join(candidate, m))) return candidate;
      }
    }
  } catch (err) {
    console.warn('[governance-mcp] findApplicationRoot() could not read directory, using startDir fallback:', err.message);
  }

  return startDir; // fallback — no manifest found
}

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------

/**
 * Locate the project's governance.json. Either init sets a project up:
 * `/nxtg-forge:init` writes `.claude/governance.json` (source "plugin"), and `forge init`
 * writes `.forge/governance.json` (source "orchestrator"). `.claude/` wins when both exist.
 * The bash twin is governance_file() in hooks/scripts/lib.sh.
 * @param {string} root - Project root directory
 * @returns {{ path: string, source: "plugin"|"orchestrator" } | null}
 */
export function resolveGovernancePath(root) {
  for (const [dir, source] of [[".claude", "plugin"], [".forge", "orchestrator"]]) {
    const path = join(root, dir, "governance.json");
    if (existsSync(path)) return { path, source };
  }
  return null;
}

/**
 * Read the Forge governance state from `.claude/governance.json`, or from
 * `.forge/governance.json` when only `forge init` has run (see resolveGovernancePath).
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * @returns {{ initialized: boolean, source?: string, path?: string, version?: string, project?: object, workstreams?: number, qualityGates?: object, metrics?: object, message?: string }}
 */
export function getGovernanceState(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const found = resolveGovernancePath(root);
  const gov = found && readJson(found.path);

  if (!gov) {
    return {
      initialized: false,
      message: found
        ? `${found.path} is not valid JSON.`
        : "No governance.json found in .claude/ or .forge/. Run /nxtg-forge:init or forge init to set up Forge.",
      path: found ? found.path : join(root, ".claude", "governance.json"),
    };
  }

  return {
    initialized: true,
    source: found.source,
    path: found.path,
    version: gov.version,
    project: gov.project,
    workstreams: gov.workstreams?.length ?? 0,
    qualityGates: gov.qualityGates,
    metrics: gov.metrics,
  };
}

/**
 * Return git working-tree status for the project.
 * `.claude/` paths are excluded from dirty-state counts (BUG-01).
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * When git cannot answer (not installed, not a repository, or `git status` fails), `measured` is false,
 * `notMeasured` says why, and `clean` is null: an unknown working tree is neither clean nor dirty.
 * @returns {{ branch: string|null, commitCount: number, lastCommit: string|null, clean: boolean|null, modified: number, untracked: number, staged: number, contributors: string[], measured: boolean, notMeasured: string|null }}
 */
export function getGitStatus(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  // Bug B: If root doesn't have .git, check subdirectory via findApplicationRoot
  let gitRoot = root;
  if (!existsSync(join(root, ".git"))) {
    const appRoot = findApplicationRoot(root);
    if (existsSync(join(appRoot, ".git"))) {
      gitRoot = appRoot;
    }
  }

  const unmeasured = (reason) => ({
    branch: null, commitCount: 0, lastCommit: null, modified: 0, untracked: 0, staged: 0,
    clean: null, contributors: [], measured: false, notMeasured: reason,
  });
  const noTool = toolsMissing(["git"]);
  if (noTool) return unmeasured(noTool);
  if (run(`${GIT} rev-parse --is-inside-work-tree`, { cwd: gitRoot }) !== "true") return unmeasured("not a git repository");
  const blocked = statusBlocked(gitRoot);
  if (blocked) return unmeasured(blocked);

  const branch = run(`${GIT} rev-parse --abbrev-ref HEAD`, { cwd: gitRoot });
  const commitCount = run(`${GIT} rev-list --count HEAD`, { cwd: gitRoot });
  const lastCommit = run(`${GIT} log -1 --format="%h %s (%cr)"`, { cwd: gitRoot });
  const status = run(`${GIT} status --porcelain`, { cwd: gitRoot });
  if (status === null) return unmeasured("git status failed");
  const contributors = run(`${GIT} shortlog -sn --no-merges HEAD | head -5`, { cwd: gitRoot });

  const lines = status ? status.split("\n").filter(Boolean) : [];
  // BUG-01: Exclude .claude/ paths — governance writes should not penalize git cleanliness
  const relevantLines = lines.filter((l) => !l.slice(3).trim().startsWith(".claude/"));
  const modified = relevantLines.filter((l) => l.startsWith(" M") || l.startsWith("M ")).length;
  const untracked = relevantLines.filter((l) => l.startsWith("??")).length;
  const staged = relevantLines.filter((l) => /^[AMDR]/.test(l)).length;

  return {
    branch,
    commitCount: parseInt(commitCount) || 0,
    lastCommit,
    modified,
    untracked,
    staged,
    clean: relevantLines.length === 0,
    contributors: contributors
      ? contributors.split("\n").map((l) => l.trim())
      : [],
    measured: true,
    notMeasured: null,
  };
}

/**
 * Collect code metrics for the project: file counts, test ratios, line counts, and dependencies.
 * Uses `findApplicationRoot` to locate the manifest; build artifact directories are excluded.
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * A count that could not be taken (find, wc, xargs or grep missing, no manifest, or an empty project directory) is null,
 * never 0, and `notMeasured` names the field and the reason.
 * @returns {{ projectType: string, sourceFiles: number|null, testFiles: number|null, testCaseCount: number|null, testFileRatio: number|null, testCoverage: number|null, totalLines: number|null, largeFiles: string[]|null, dependencies: number, devDependencies: number, notMeasured: Object<string, string> }}
 */
export function getCodeMetrics(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const appRoot = findApplicationRoot(root);
  const notMeasured = {};
  const empty = isEmptyDir(root) ? "the project directory is empty" : null;
  const unknown = empty || (MANIFESTS.some((m) => existsSync(join(appRoot, m))) ? null : NO_MANIFEST);
  // Each count is a shell pipeline; it is taken only when its tools are present.
  const countBlocked = unknown || toolsMissing(["find", "wc"], "/bin/bash");
  const linesBlocked = unknown || toolsMissing(["find", "sed", "tr", "xargs", "wc", "tail"], "/bin/bash");
  const largeBlocked = empty || toolsMissing(["find", "wc", "sort", "head", "awk"], "/bin/bash");
  const casesBlocked = unknown || toolsMissing(["find", "grep", "wc"], "/bin/bash");
  // A pipeline that fails gives null from run(); a count that does not parse is not a measurement either.
  const count = (raw) => (raw === null || !/^\s*\d+\s*$/.test(raw) ? null : parseInt(raw, 10));
  // The last line of `wc -l` is the count, then "total" for many files or the file name for a single one.
  const lineCount = (raw) => {
    if (raw === null) return null;
    // The pipeline runs under pipefail, so empty output from a command that succeeded means no source files.
    // BSD xargs runs nothing on empty input, so the pipeline prints nothing; GNU xargs prints "0".
    if (raw.trim() === "") return 0;
    const m = /^\s*(\d+)(?:\s|$)/.exec(raw.trim().split("\n").pop());
    return m ? parseInt(m[1], 10) : null;
  };

  // Detect project type from appRoot (supports subdirectory manifests)
  const hasPackageJson = existsSync(join(appRoot, "package.json"));
  const hasCargoToml = existsSync(join(appRoot, "Cargo.toml"));
  const hasPyproject = existsSync(join(appRoot, "pyproject.toml"));
  const hasGoMod = existsSync(join(appRoot, "go.mod"));

  let projectType = "unknown";
  let sourceExt = null; // nothing is counted without a manifest
  if (hasPackageJson) {
    projectType = "node";
    sourceExt = "*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}";
  } else if (hasCargoToml) {
    projectType = "rust";
    sourceExt = "*.rs";
  } else if (hasPyproject) {
    projectType = "python";
    sourceExt = "*.py";
  } else if (hasGoMod) {
    projectType = "go";
    sourceExt = "*.go";
  }

  // Expand brace patterns into find -o syntax (find doesn't support shell brace expansion)
  function findNameExpr(pattern) {
    if (!pattern.includes("{")) return `-name "${pattern}"`;
    const base = pattern.replace(/^\*\./, "");
    const exts = base.replace(/[{}]/g, "").split(",");
    return "\\( " + exts.map((e) => `-name "*.${e}"`).join(" -o ") + " \\)";
  }

  // Count source files (BUG-03: exclude *.config.*, BUG-05: exclude build artifacts)
  const sourceFiles = countBlocked ? null : run(
    `find . ${PRUNE_EXCLUDED} \\( ${findNameExpr(sourceExt)} ${BUILD_ARTIFACT_EXCLUDES} -not ${TEST_FILE_EXPR} -not -name "*.config.*" \\) -print 2>/dev/null | wc -l`,
    { cwd: appRoot, shell: "/bin/bash" }
  );

  // Count test files: by name, and for Rust and Python also every file that holds a test case
  const holdsCases = TEST_CASE[projectType];
  const testFilesBlocked = countBlocked || (holdsCases ? toolsMissing(["grep", "sort"], "/bin/bash") : null);
  const testFiles = testFilesBlocked ? null : run(
    `{ find . ${PRUNE_EXCLUDED} \\( ${TEST_FILE_EXPR} ${BUILD_ARTIFACT_EXCLUDES} \\) -print 2>/dev/null; ${holdsCases
      ? `find . ${PRUNE_EXCLUDED} \\( -name "${sourceExt}" ${BUILD_ARTIFACT_EXCLUDES} \\) -exec grep -lE "${holdsCases}" {} + 2>/dev/null;` : ""} } | ${holdsCases ? "sort -u | " : ""}wc -l`,
    { cwd: appRoot, shell: "/bin/bash" }
  );

  // Count total lines. The names go to xargs NUL-separated (tr after the 500-file cap), so a space or quote
  // in a file name does not split it; `xargs -0` and `tr` behave the same with GNU and BSD tools.
  const totalLinesRaw = linesBlocked ? null : run(
    `set -o pipefail; find . ${PRUNE_EXCLUDED} \\( ${findNameExpr(sourceExt)} ${BUILD_ARTIFACT_EXCLUDES} \\) -print 2>/dev/null | sed -n 1,500p | tr '\\n' '\\0' | xargs -0 wc -l -- 2>/dev/null | tail -1`,
    { cwd: appRoot, shell: "/bin/bash" }
  );

  // Large files (>300 lines). -exec ... + runs nothing on empty input (xargs would run wc on stdin and print 0; xargs -r is not on macOS).
  // awk, not `grep -v total`: grep exits 1 on empty input, so a project with no source files logged a run() failure.
  const largeFiles = largeBlocked ? null : run(
    `find . ${PRUNE_EXCLUDED} \\( \\( -name "*.ts" -o -name "*.tsx" -o -name "*.js" -o -name "*.jsx" -o -name "*.mjs" -o -name "*.cjs" -o -name "*.mts" -o -name "*.cts" -o -name "*.py" -o -name "*.rs" -o -name "*.go" \\) ${BUILD_ARTIFACT_EXCLUDES} \\) -exec wc -l {} + 2>/dev/null | sort -rn | head -6 | awk '$2 != "total"'`,
    { cwd: appRoot, shell: "/bin/bash" }
  );

  // Dependencies
  let deps = 0;
  let devDeps = 0;
  if (hasPackageJson) {
    const pkg = readJson(join(appRoot, "package.json"));
    if (pkg) {
      deps = Object.keys(pkg.dependencies || {}).length;
      devDeps = Object.keys(pkg.devDependencies || {}).length;
    }
  }

  // Real line coverage from Istanbul/c8/nyc report (null = no report found)
  const testCoverage = (() => {
    const coveragePaths = [
      join(appRoot, "coverage", "coverage-summary.json"),
      join(appRoot, ".nyc_output", "coverage-summary.json"),
    ];
    for (const p of coveragePaths) {
      if (existsSync(p)) {
        const cov = readJson(p);
        if (cov?.total?.lines?.pct !== undefined) {
          return Math.round(cov.total.lines.pct);
        }
      }
    }
    return null;
  })();

  const srcCount = count(sourceFiles);
  const tstCount = count(testFiles);
  if (srcCount === null) notMeasured.sourceFiles = countBlocked || "find failed or took over 15 s";
  if (tstCount === null) notMeasured.testFiles = testFilesBlocked || "find failed or took over 15 s";
  if (srcCount === null || tstCount === null) notMeasured.testFileRatio = notMeasured.testFiles || notMeasured.sourceFiles;

  // Count individual test cases by grepping for test declarations (~50ms)
  // Uses find to locate test files (avoids node_modules/dist inflation) then greps for patterns.
  // Covers: JS/TS (it/test + .each/.skip/.only), Python (def test_, async def test_), Rust (#[test] + async), Go (func Test*/Fuzz* taking *testing.T/*testing.F)
  const testCaseCount = (() => {
    const excl = BUILD_ARTIFACT_EXCLUDES;
    const patterns = {
      // find all test files (*.test.*, *.spec.*, *.cy.*, plus files inside __tests__/ dirs)
      // then grep for it(, test(, it.each(, test.skip(, chained ones such as it.skip.each(, etc.
      // Vitest modifiers with a call, skipIf(cond) and runIf(cond), are matched as a unit; the rest are bare words.
      // -exec grep ... {} + passes each path as its own argument, so a name with a space is not split (xargs split it).
      node: `find . ${PRUNE_EXCLUDED} \\( \\( -name "*.test.*" -o -name "*.spec.*" -o -name "*.cy.*" -o -path "*/__tests__/*" \\) ${excl} \\) -exec grep -E "^\\s*(it|test)((\\.(each|skip|only|todo|concurrent|sequential|fails)|\\.(skipIf|runIf)\\(([^()]|\\([^()]*\\))*\\))*)\\s*[(\\\`]" {} + 2>/dev/null | wc -l`,
      rust: `find . ${PRUNE_EXCLUDED} \\( -name "*.rs" ${excl} \\) -exec grep -E "${TEST_CASE.rust}" {} + 2>/dev/null | wc -l`,
      python: `find . ${PRUNE_EXCLUDED} \\( -name "*.py" ${excl} \\) -exec grep -E "${TEST_CASE.python}" {} + 2>/dev/null | wc -l`,
      go: `find . ${PRUNE_EXCLUDED} \\( -name "*_test.go" ${excl} \\) -exec grep -E "^func (Test|Fuzz)[A-Za-z0-9_]*\\(\\w+ \\*testing\\.[TF]\\)" {} + 2>/dev/null | wc -l`,
    };
    const cmd = patterns[projectType];
    if (casesBlocked) { notMeasured.testCaseCount = casesBlocked; return null; }
    const n = count(run(cmd, { cwd: appRoot, shell: "/bin/bash" }));
    if (n === null) notMeasured.testCaseCount = "grep failed or took over 15 s";
    return n;
  })();
  const totalLines = lineCount(totalLinesRaw);
  if (totalLines === null) notMeasured.totalLines = linesBlocked || "wc failed or took over 15 s";
  if (largeFiles === null && largeBlocked) notMeasured.largeFiles = largeBlocked;

  return {
    projectType,
    sourceFiles: srcCount,
    testFiles: tstCount,
    testCaseCount,
    // testFileRatio: test files / source files (proxy metric, not real line coverage)
    testFileRatio: tstCount === null || srcCount === null ? null : tstCount && srcCount ? Math.round((tstCount / srcCount) * 100) : 0,
    // testCoverage: actual line coverage % from Istanbul/c8 report, null if unavailable
    testCoverage,
    totalLines,
    largeFiles: notMeasured.largeFiles ? null : largeFiles ? largeFiles.split("\n").map((l) => l.trim()).filter(Boolean) : [],
    dependencies: deps,
    devDependencies: devDeps,
    notMeasured,
  };
}

/** The most points each health check can earn; they sum to 100. */
export const HEALTH_CHECK_MAX = {
  Governance: 15, "Git Clean": 10, "Test Coverage": 20, README: 10, "CLAUDE.md": 10, "Type Safety": 10, "File Size": 10, Security: 15,
};
/** The Type Safety result of a Rust project: there is no config to look for, the compiler checks every type. */
const RUST_TYPE_SAFETY = { points: 10, status: "pass", note: "Rust, checked by its compiler" };
/** The Type Safety result of a Go project: like Rust, there is no config to look for, the compiler checks every type. */
const GO_TYPE_SAFETY = { points: 10, status: "pass", note: "Go, checked by its compiler" };

/**
 * The Type Safety result of a Python project, from the text of its pyproject.toml. Python has no compiler that
 * checks types, so the config decides: 10 points for [tool.mypy] strict = true or [tool.pyright]
 * typeCheckingMode = "strict", 7 when one of the two sections is there without the strict setting.
 * Returns null when neither section is there. A line-based read: no TOML parser is needed for these keys.
 * @param {string} text - The contents of pyproject.toml
 * @returns {{ points: number, status: string, note: string }|null}
 */
export function pythonTypeSafety(text) {
  const present = new Set();
  const strict = new Set();
  let section = null;
  for (const line of String(text).split("\n")) {
    const header = /^\s*\[\[?([^[\]]+)\]/.exec(line);
    if (header) {
      section = header[1].trim();
      if (section === "tool.mypy" || section === "tool.pyright") present.add(section);
      continue;
    }
    if (section === "tool.mypy" && /^\s*strict\s*=\s*true\b/.test(line)) strict.add(section);
    if (section === "tool.pyright" && /^\s*typeCheckingMode\s*=\s*["']strict["']/.test(line)) strict.add(section);
  }
  const names = { "tool.mypy": "mypy", "tool.pyright": "pyright" };
  const strictTool = ["tool.mypy", "tool.pyright"].find((t) => strict.has(t));
  if (strictTool) return { points: 10, status: "pass", note: `${names[strictTool]} (strict)` };
  const looseTool = ["tool.mypy", "tool.pyright"].find((t) => present.has(t));
  if (looseTool) return { points: 7, status: "pass", note: `${names[looseTool]} (not strict)` };
  return null;
}

/**
 * Compute the overall project health score across governance, git, testing, docs, and security dimensions.
 * A check that cannot run has status "not measured", points null and the reason in `note`. It never counts:
 * the score is the points earned as a share of the points the measured checks could earn (0-100), and with
 * no measured check the score and grade are null.
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * @returns {{ score: number|null, grade: string|null, maxScore: number, checks: Array<{ name: string, status: string, points: number|null, max: number, note?: string }>, measuredChecks: number, notMeasuredChecks: number, pointsEarned: number, pointsPossible: number }}
 */
export function getHealthScore(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const appRoot = findApplicationRoot(root);
  const empty = isEmptyDir(root) ? "the project directory is empty" : null;
  const gov = getGovernanceState(root);
  const git = getGitStatus(root);
  const metrics = getCodeMetrics(root);

  const checks = [];
  const add = (name, status, points, note) => {
    const c = { name, status, points, max: HEALTH_CHECK_MAX[name] };
    if (note) c.note = note;
    checks.push(c);
  };
  const unmeasured = (name, reason) => add(name, NOT_MEASURED, null, reason);

  // Governance initialized (15 pts) — always at governance root
  if (empty) unmeasured("Governance", empty);
  else if (gov.initialized) add("Governance", "pass", 15);
  else add("Governance", "fail", 0, "Not initialized");

  // Git clean (10 pts)
  if (empty) unmeasured("Git Clean", empty);
  else if (!git.measured) unmeasured("Git Clean", git.notMeasured);
  else if (git.clean) add("Git Clean", "pass", 10);
  else add("Git Clean", "warn", 5, `${git.modified} modified, ${git.untracked} untracked`);

  // Has tests (20 pts) — tiered: real coverage → test density → file ratio
  if (metrics.testFiles === null) {
    unmeasured("Test Coverage", metrics.notMeasured.testFiles);
  } else if (metrics.testFiles > 0 || metrics.testCaseCount > 0) {
    let testScore = null;
    let coverageNote;
    if (metrics.testCoverage !== null) {
      // Tier 1: Real line coverage from Istanbul/c8/nyc
      testScore = Math.min(20, Math.round((metrics.testCoverage / 100) * 20));
      coverageNote = `${metrics.testCoverage}% line coverage`;
    } else if (metrics.testCaseCount > 0 && metrics.sourceFiles > 0) {
      // Tier 2: Test density — test cases per source file
      // Benchmarks: <1 = sparse, 1-3 = basic, 3-5 = solid, 5+ = thorough
      const density = metrics.testCaseCount / metrics.sourceFiles;
      if (density >= 5) testScore = 20;
      else if (density >= 3) testScore = 15;
      else if (density >= 1) testScore = 10;
      else testScore = 5;
      coverageNote = `${metrics.testCaseCount} tests across ${metrics.sourceFiles} files (${density.toFixed(1)}/file)`;
    } else if (metrics.testFileRatio !== null) {
      // Tier 3: File ratio fallback
      testScore = Math.min(20, Math.round((metrics.testFileRatio / 100) * 20));
      coverageNote = `${metrics.testFileRatio}% file ratio`;
    }
    if (testScore === null) unmeasured("Test Coverage", metrics.notMeasured.sourceFiles || "source files not counted");
    else add("Test Coverage", testScore >= 15 ? "pass" : "warn", testScore, coverageNote);
  } else {
    add("Test Coverage", "fail", 0, "No tests found");
  }

  // Has README (10 pts) — check appRoot (may be in subdirectory)
  if (empty) unmeasured("README", empty);
  else if (existsSync(join(appRoot, "README.md"))) add("README", "pass", 10);
  else add("README", "fail", 0);

  // Has CLAUDE.md (10 pts) — always at governance root
  if (empty) unmeasured("CLAUDE.md", empty);
  else if (existsSync(join(root, "CLAUDE.md"))) add("CLAUDE.md", "pass", 10);
  else add("CLAUDE.md", "warn", 0, "Recommended for AI-assisted development");

  // TypeScript / type checking (0-10 pts, tiered) — BUG-04: nuanced scoring
  const tsTypeSafety = (() => {
    const tsConfig = readJson(join(appRoot, "tsconfig.json"));
    if (tsConfig) {
      const co = tsConfig.compilerOptions || {};
      const strictFlags = ["noImplicitAny", "strictNullChecks", "strictFunctionTypes",
        "strictBindCallApply", "strictPropertyInitialization", "noImplicitThis", "alwaysStrict"];
      const activeStrictFlags = strictFlags.filter((f) => co[f] === true).length;
      if (co.strict === true || activeStrictFlags >= 3) {
        return { points: 10, status: "pass", note: "strict TypeScript" };
      }
      return { points: 7, status: "pass", note: "TypeScript (not strict)" };
    }
    if (metrics.projectType === "rust") return RUST_TYPE_SAFETY;
    if (metrics.projectType === "go") return GO_TYPE_SAFETY;
    if (metrics.projectType === "python") {
      let pyproject = "";
      try { pyproject = readProjectFile(join(appRoot, "pyproject.toml")); } catch { /* unreadable: no config */ }
      const py = pythonTypeSafety(pyproject);
      if (py) return py;
    }
    if (existsSync(join(appRoot, "jsconfig.json"))) {
      return { points: 4, status: "info", note: "jsconfig only" };
    }
    return { points: 0, status: "info", note: "no type config" };
  })();
  if (empty) unmeasured("Type Safety", empty);
  else add("Type Safety", tsTypeSafety.status, tsTypeSafety.points, tsTypeSafety.note);

  // No large files (10 pts)
  if (metrics.largeFiles === null) {
    unmeasured("File Size", metrics.notMeasured.largeFiles);
  } else {
    const largeCount = metrics.largeFiles.filter((f) => {
      const match = f.match(/^\s*(\d+)/);
      return match && parseInt(match[1]) > 500;
    }).length;
    if (largeCount === 0) add("File Size", "pass", 10);
    else add("File Size", "warn", 5, `${largeCount} files over 500 lines`);
  }

  // Security (15 pts) — npm audit, secrets in git, hardcoded secrets, eval usage. Every applicable scan must
  // have run: a scan that could not run would otherwise read as "clean".
  const security = getSecurityScan(root);
  if (security.notMeasured.length) {
    unmeasured("Security", security.notMeasured.join("; "));
  } else {
    let securityPoints = 15;
    const securityNotes = [];

    // .env in git: -5
    if (security.findings.some((f) => f.label === ".env file committed to git")) {
      securityPoints -= 5;
      securityNotes.push("secrets in git");
    }

    // npm audit vulnerabilities: -10 for critical/high, -5 for moderate
    if (security.audit?.total > 0) {
      const v = security.audit.vulnerabilities;
      if ((v.critical || 0) > 0 || (v.high || 0) > 0) {
        securityPoints -= 10;
        securityNotes.push(`${(v.critical || 0) + (v.high || 0)} critical/high vulns`);
      } else if ((v.moderate || 0) > 0) {
        securityPoints -= 5;
        securityNotes.push(`${v.moderate} moderate vulns`);
      }
    }

    // Hardcoded secrets or eval: -5
    const hasSecretFindings = security.findings.some(
      (f) => f.category === "secrets" && f.label !== ".env file committed to git"
    );
    const hasEval = security.findings.some((f) => f.category === "injection");
    if (hasSecretFindings || hasEval) {
      securityPoints -= 5;
      securityNotes.push(hasSecretFindings ? "hardcoded secrets" : "eval() usage");
    }

    securityPoints = Math.max(0, securityPoints);
    add("Security", securityPoints >= 12 ? "pass" : securityPoints >= 5 ? "warn" : "fail", securityPoints,
      securityNotes.length ? securityNotes.join(", ") : "clean");
  }

  const measured = checks.filter((c) => c.status !== NOT_MEASURED);
  const pointsEarned = measured.reduce((a, c) => a + c.points, 0);
  const pointsPossible = measured.reduce((a, c) => a + c.max, 0);
  // With every check measured, pointsPossible is 100 and the score is the plain sum, as before.
  const score = pointsPossible ? Math.round((pointsEarned / pointsPossible) * 100) : null;
  const grade =
    score === null ? null :
    score >= 90 ? "A" :
    score >= 80 ? "B" :
    score >= 70 ? "C" :
    score >= 60 ? "D" : "F";

  return {
    score, grade, maxScore: 100, checks,
    measuredChecks: measured.length, notMeasuredChecks: checks.length - measured.length, pointsEarned, pointsPossible,
  };
}

// `python3 -m unittest`, with its result in a file of ours. Its last line counts failed parts (subTest) and not tests, so
// each test is counted here. An error outside of a test, as in setUpClass, counts as a failed one.
const UNITTEST = `
import json, sys, unittest
out = sys.argv.pop()
place = json.loads(sys.argv.pop())
class Result(unittest.TextTestResult):
    passed = failed = left_out = inside = 0
    def bad(self): return len(self.failures) + len(self.errors) + len(self.unexpectedSuccesses)
    def startTest(self, test):
        super().startTest(test)
        self.before = (self.bad(), len(self.skipped))
    def stopTest(self, test):
        super().stopTest(test)
        bad = self.bad() - self.before[0]
        self.inside += bad
        if bad: self.failed += 1
        elif len(self.skipped) == self.before[1]: self.passed += 1
        else: self.left_out += 1
r = unittest.main(module=None, argv=["python3 -m unittest", "discover", "-s", place["dir"], "-p", place["pattern"]], exit=False, testRunner=unittest.TextTestRunner(resultclass=Result)).result
failed = r.failed + r.bad() - r.inside
with open(out, "w") as f: json.dump({"numPassed": r.passed, "numFailed": failed, "numTotal": r.passed + failed + r.left_out, "success": r.wasSuccessful()}, f)
sys.exit(0 if r.wasSuccessful() else 1)
`;
// Claude Code ends a tool call after the `timeout` of this server in .mcp.json, so that number is above these.
export const RUN_SECONDS = { compiled: 300, other: 60 };
const PYTHON_FILES = ["pyproject.toml", "setup.py", "setup.cfg", "pytest.ini", "tox.ini", "requirements.txt"];

/** The sum of the result lines of `cargo test`: one for each test program and one for the examples in the comments. */
export function cargoResults(stdout, stderr = "") {
  const n = { numPassed: 0, numFailed: 0, numTotal: 0 };
  let results = 0;
  for (const m of stdout.matchAll(/^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;/gm)) {
    results++; n.numPassed += +m[1]; n.numFailed += +m[2]; n.numTotal += +m[1] + +m[2] + +m[3];
  }
  // Cargo names each test program before it starts it. One that crashed is named and has no result.
  return { ...n, unknown: results < (stderr.match(/^ +(Running .*\(|Doc-tests )/gm) ?? []).length };
}

/** The results of `go test -json`, by test function: a part of a test (TestA/case) counts with its function. */
export function goResults(stdout, stderr = "") {
  const n = { numPassed: 0, numFailed: 0, numTotal: 0, unknown: false }, said = [];
  const failed = new Set();
  for (const line of stdout.split("\n")) {
    let e; try { e = JSON.parse(line); } catch { if (line.trim()) said.push(`${line}\n`); continue; }
    if (typeof e?.Output === "string") said.push(e.Output);
    if (e?.Action === "fail" && e.Test) failed.add(e.Package);
    else if (e?.Action === "fail" && !failed.has(e.Package)) n.unknown = true; // the package failed, and no test of it did
    if (!e?.Test || e.Test.includes("/") || !["pass", "fail", "skip"].includes(e.Action)) continue;
    n.numTotal++; if (e.Action === "pass") n.numPassed++; if (e.Action === "fail") n.numFailed++;
  }
  return { ...n, text: `${said.join("")}${stderr}`.trim() };
}

/**
 * Auto-detect the test runner (vitest, jest, pytest, unittest, cargo test or go test) and execute the test suite.
 * vitest and jest write their result to a file of ours: what they print differs between versions (vitest 5 prints a
 * path, and leaves the result in the project), and a test can print too.
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * @returns {{ runner: string|null, raw: string|null, parsed: { numPassed: number, numFailed: number, numTotal: number, success: boolean }|null, message?: string, notMeasured?: string }}
 */
export function getTestResults(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const appRoot = findApplicationRoot(root);
  // The project's own tests get the whole environment, and its installed tools by name, as npx and npm test give them.
  const testEnv = { ...process.env, CARGO_TERM_COLOR: "never", PATH: [join(appRoot, "node_modules", ".bin"), absolutePath(process.env.PATH)].join(delimiter) };
  const installed = (...at) => { const p = join(appRoot, ...at); return existsSync(p) ? p : null; };
  // A pytest on this machine says nothing about the project: it runs only where there is Python.
  // pytest finds the tests of a Python project further down from here; unittest does not.
  const found = projectTests(appRoot).filter((k) => k.folder === "." || k.language !== "Python" || isPythonTested(join(appRoot, k.folder)));
  const pythons = found.filter((k) => k.language === "Python"), python = pythons.find((k) => k.folder === ".");
  // python3 -m pytest, as /nxtg-forge:test says it, before a program called pytest, which can belong to another Python.
  const own = installed(".venv", "bin", "pytest") ?? installed(".venv", "Scripts", "pytest.exe"), named = own ?? whichCmd("pytest");
  const module = !own && pythons.some((k) => k.all.includes("-m pytest")) && pytestPython(appRoot) && whichCmd("python3", absolutePath(process.env.PATH));
  const pytest = own ?? (module || named);
  const more = / -m pytest -q '?--/.test(python?.all) ? pytestArgs(listFiles(appRoot)) : [];
  // A Python package with a part in Rust has both files. Its tests are the Python ones, as before.
  const compiled = named && PYTHON_FILES.some((f) => installed(f)) ? undefined
    : [["Cargo.toml", "cargo test", "cargo", ["test", "--no-fail-fast"]], ["go.mod", "go test", "go", ["test", "-json", "./..."]]].find(([f]) => installed(f));
  const node = [["vitest", ["run", "--reporter=json"]], ["jest", ["--json"]]]
    .map(([name, a]) => [name, installed("node_modules", ".bin", name), a]).find(([, p]) => p);
  const [runner, program, args] = node ??
    (compiled ? [compiled[1], whichCmd(compiled[2]), compiled[3]]
      : python && !pytest && python.all.includes("-m unittest") ? ["unittest", installed(".venv", "bin", "python") ?? whichCmd("python3"), ["-c", UNITTEST]]
        : ["pytest", pythons.length > 0 && pytest, [...(module ? ["-m", "pytest"] : []), "--tb=short", "-q", ...more]]);
  const without = (notMeasured, raw = null) => ({ runner, raw, parsed: null, notMeasured });
  // The other tests, as npm test or a Python project below a Go one, are named and not run. Claude can run them.
  const language = node ? /^(Java|Type)Script$/ : compiled ? (compiled[0] === "go.mod" ? /^Go$/ : /^Rust$/) : /^Python$/;
  const ours = (k) => (program || compiled) && language.test(k.language);
  const others = found.filter((k) => k.all && !ours(k));
  const beside = [
    others.length && `The ${program || compiled ? "other " : ""}tests of this project run with: ${others.slice(0, 6).map((k) => `${k.all}${k.folder === "." ? "" : ` in the folder ${folderName(k.folder)}`}`).join("; ")}${others.length > 6 ? `; and ${others.length - 6} more` : ""}.`,
    !pytest && others.some((k) => k.all.includes("-m pytest")) && "pytest is neither in the .venv of the project nor on the PATH.",
    ...found.filter((k) => k.missing && (!others.length && !program && !compiled || k.missing.includes("not installed."))).map((k) => k.missing),
  ].filter(Boolean).join(" ");
  const told = (r) => (beside ? { ...r, message: r.message ? `${r.message}. ${beside}` : beside } : r);
  if (!program && compiled) return told(without(`${compiled[2]} is not on the PATH`));
  if (!program) return { runner: null, message: `No test runner detected${others.length ? " that gives counts" : ""}${beside && `. ${beside}`}` };
  const blocked = toolsMissing([]);
  if (blocked) return without(blocked);

  return told(runTheTests());
  function runTheTests() {
    const seconds = compiled && runner === compiled[1] ? RUN_SECONDS.compiled : RUN_SECONDS.other; // these two compile the project first
    const dir = ["vitest", "jest", "unittest"].includes(runner) ? mkdtempSync(join(tmpdir(), "forge-tests-")) : null;
    try {
      const file = dir && join(dir, "result.json");
      const end = Date.now() + seconds * 1000;
      const start = (...more) => spawnTied(program, [...args, ...more], { cwd: appRoot, env: testEnv, encoding: "utf8", timeout: Math.max(1, end - Date.now()), maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
      const text = (r) => `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
      const noRun = (r, said) => without(r.error.code === "ETIMEDOUT" ? `the tests took over ${seconds} s` : `${runner} could not run (${r.error.code})`, said.slice(-2000) || null);
      if (runner === "unittest") {
        // One process for each folder: in one process, unittest refuses a second folder, or a second file of the same name.
        const sum = { numPassed: 0, numFailed: 0, numTotal: 0, success: true }, empty = [];
        let said = "";
        for (const [i, place] of unittestPlaces(listFiles(appRoot)).entries()) {
          const own = join(dir, `${i}.json`), r = start(JSON.stringify(place), own);
          said = `${said}\n${text(r)}`.trim();
          if (r.error) return noRun(r, said);
          let n; try { n = JSON.parse(readFileSync(own, "utf8")); } catch { return without(`unittest wrote no result (exit ${r.status})`, said.slice(-2000) || null); }
          for (const k of ["numPassed", "numFailed", "numTotal"]) sum[k] += n[k];
          sum.success &&= n.success;
          if (!n.numTotal) empty.push(folderName(place.dir));
        }
        const plain = "Tests that are plain functions need pytest, which is not installed here";
        if (!sum.numTotal) return without(`unittest found no tests. ${plain}`, said.slice(-2000));
        return { runner, raw: said.slice(-2000), parsed: sum, ...(empty.length && { message: `unittest found no tests in the folder ${empty.join(", ")}. ${plain}` }) };
      }
      const r = start(...(file ? [`--outputFile=${file}`] : [])), said = text(r);
      if (r.error) return noRun(r, said);
      if (runner === "cargo test" || runner === "go test") {
        const { text, ...n } = runner === "go test" ? goResults(r.stdout ?? "", r.stderr ?? "") : { text: said, ...cargoResults(r.stdout ?? "", r.stderr ?? "") };
        // A program that did not compile, or that crashed, leaves no result: then the numbers are not the whole truth.
        if (r.status !== 0 && (n.unknown || !n.numFailed)) return without(`${runner} ended with exit ${r.signal ?? r.status}, and not every test program gave a result`, text.slice(-2000) || null);
        // A program with a harness of its own (harness = false) passes and prints no count.
        if (n.unknown && !n.numTotal) return without(`${runner} ended with exit 0, but its test programs gave no count`, text.slice(-2000) || null);
        const parsed = { numPassed: n.numPassed, numFailed: n.numFailed, numTotal: n.numTotal, success: r.status === 0 };
        return { runner, raw: text.slice(-2000), parsed, ...(n.unknown ? { message: "not every test program gave a count, so these numbers leave some tests out" } : n.numTotal ? {} : { message: `${runner} found no tests` }) };
      }
      if (!file) return { runner, raw: said.split("\n").slice(-5).join("\n").slice(-2000), parsed: null };
      let result; try { result = JSON.parse(readFileSync(file, "utf8")); } catch { return without(`${runner} wrote no result (exit ${r.status})`, said.slice(-2000) || null); }
      // Counted test by test: the sum that vitest 0 and 1 give has the skipped tests among the passed ones.
      const each = (result.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
      const { numFailedTests: numFailed, numTotalTests: numTotal, success } = result;
      const numPassed = each.length === numTotal ? each.filter((t) => t.status === "passed").length : result.numPassedTests;
      return { runner, raw: said.slice(-2000), parsed: { numPassed, numFailed, numTotal, success } };
    } finally {
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  }
}

/**
 * List all saved governance checkpoints from `.claude/checkpoints/`, sorted newest-first.
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * @returns {{ checkpoints: Array<{ name: string, created: string, description: string }>, count?: number, message?: string }}
 */
export function listCheckpoints(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const checkpointDir = join(root, ".claude", "checkpoints");
  if (!existsSync(checkpointDir)) {
    return { checkpoints: [], message: "No checkpoints found. Use /nxtg-forge:checkpoint to create one." };
  }

  const files = readdirSync(checkpointDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const data = readJson(join(checkpointDir, f));
      const stat = statSync(join(checkpointDir, f));
      return {
        name: f.replace(".json", ""),
        created: stat.mtime.toISOString(),
        description: data?.description || data?.name || f,
      };
    })
    .sort((a, b) => new Date(b.created) - new Date(a.created));

  return { checkpoints: files, count: files.length };
}

/**
 * Scan the project for common security issues: hardcoded secrets, eval() usage,
 * `.env` files committed to git, and npm audit vulnerabilities.
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * A scan that could not run is listed in `notMeasured` with the reason, so an empty `findings` list is
 * not read as "clean".
 * @returns {{ findings: Array<{ severity: string, category: string, label: string, count?: number, sample?: string, files?: string[] }>, audit: { vulnerabilities: object, total: number }|null, totalFindings: number, notMeasured: string[] }}
 */
export function getSecurityScan(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const appRoot = findApplicationRoot(root);
  const findings = [];
  const notMeasured = [];
  if (isEmptyDir(root)) {
    return { findings, audit: null, totalFindings: 0, notMeasured: ["the project directory is empty"] };
  }
  const grepBlocked = toolsMissing(["find", "grep", "head"], "/bin/bash");
  if (grepBlocked) notMeasured.push(`secret and eval() scan: ${grepBlocked}`);

  // Check for hardcoded secrets
  for (const kind of grepBlocked ? [] : SECRETS) {
    const { found = [], unread = UNFINISHED } = hardcodedSecrets(appRoot, kind) ?? {};
    if (unread) notMeasured.push(`${kind.label.toLowerCase()} scan: ${unread}`);
    if (found.length) findings.push({ severity: "high", category: "secrets", label: kind.label, count: found.length, sample: found[0].slice(0, 200) });
  }

  // Check for eval
  const { found: evals = [], unread = UNFINISHED } = grepBlocked ? { unread: null } : scan(appRoot, EVAL, ["ts", "js"], "") ?? {};
  if (unread) notMeasured.push(`eval() scan: ${unread}`);
  const evalLines = new Set(evals.map((l) => /^[^]*?:\d+:/.exec(l)?.[0]));
  if (evalLines.size) findings.push({ severity: "high", category: "injection", label: "eval() usage", count: evalLines.size });

  // Check for .env in git (use governance root for git commands)
  // Outside a git repository nothing is committed, so there is nothing to check; inside one, git must be present.
  const inRepo = !toolsMissing(["git"])
    ? run(`${GIT} rev-parse --is-inside-work-tree`, { cwd: root }) === "true"
    : hasGitDir(root);
  const gitBlocked = inRepo ? toolsMissing(["git", "grep"]) : null;
  if (gitBlocked) notMeasured.push(`.env in git: ${gitBlocked}`);
  const envInGit = gitBlocked || !inRepo ? null : run(`${GIT} ls-files | grep -i '\\.env$'`, { cwd: root });
  if (envInGit) {
    findings.push({
      severity: "critical",
      category: "secrets",
      label: ".env file committed to git",
      files: envInGit.split("\n"),
    });
  }

  // npm audit (if available) — use appRoot where package-lock.json lives
  let audit = null;
  const locked = hasLock(appRoot);
  const npmBlocked = locked ? toolsMissing(["npm"]) : null;
  if (npmBlocked) notMeasured.push(`npm audit: ${npmBlocked}`);
  if (!npmBlocked && locked) {
    const { raw: auditRaw, reason } = npmOnCopy(appRoot, ["audit", "--json", "--package-lock-only"]);
    if (reason) notMeasured.push(`npm audit: ${reason}`);
    if (auditRaw) {
      try {
        const auditData = JSON.parse(auditRaw);
        audit = {
          vulnerabilities: auditData.metadata?.vulnerabilities || {},
          total: auditData.metadata?.vulnerabilities
            ? Object.values(auditData.metadata.vulnerabilities).reduce((a, b) => a + b, 0)
            : 0,
        };
      } catch (err) {
        console.error('[governance-mcp] getSecurityScan() npm audit parse failed — vulnerabilities may be silently dropped:', err.message || err);
      }
    }
  }

  return { findings, audit, totalFindings: findings.length, notMeasured };
}

/** The command that opens a file or URL in the user's browser, per platform. Exported for tests. */
export function systemOpener(target, platform = process.platform) {
  if (platform === "darwin") return { cmd: "open", args: [target] };
  if (platform === "win32") return { cmd: "cmd", args: ["/c", "start", '""', target] };
  return { cmd: "xdg-open", args: [target] };
}

/**
 * Launch the system opener detached. Resolves true once the process has started, false if it could
 * not be started (for example, xdg-open is not installed). Its output never reaches stdout, which
 * carries the MCP protocol.
 */
export function openWithSystem(target, { platform = process.platform, spawnFn = spawn } = {}) {
  const { cmd, args } = systemOpener(target, platform);
  return launchDetached(cmd, args, spawnFn);
}

/**
 * The commands a BROWSER value names, in the order to try them, the way xdg-open reads it: entries are
 * separated by the path delimiter (":" here, ";" on Windows), each entry is split on whitespace (no shell,
 * no quoting), and every "%s" is replaced by the target; an entry without "%s" gets the target appended.
 * Unset or blank gives []. Exported for tests.
 */
export function browserCommands(value, target, sep = delimiter) {
  if (typeof value !== "string") return [];
  return value.split(sep).map((entry) => entry.trim().split(/\s+/).filter(Boolean)).filter((words) => words.length > 0).map((words) => {
    const hasSlot = words.some((w) => w.includes("%s"));
    const filled = words.map((w) => w.replaceAll("%s", () => target)); // a function: no "$&" patterns in paths
    return { cmd: filled[0], args: hasSlot ? filled.slice(1) : [...filled.slice(1), target] };
  });
}

/**
 * Open the target with the user's BROWSER, trying each listed browser until one starts. Resolves false
 * when BROWSER is unset or none of its entries could be started. Spawned without a shell.
 */
export async function openWithBrowserEnv(target, { env = process.env, spawnFn = spawn } = {}) {
  for (const { cmd, args } of browserCommands(env.BROWSER, target)) {
    if (await launchDetached(cmd, args, spawnFn)) return true;
  }
  return false;
}

/**
 * The dashboard opener order (DIRECTIVE-NXTG-20261014-09, M2): BROWSER first, then the platform's own opener.
 * v3.13.0's `open` package honoured BROWSER through its bundled xdg-open; v3.13.1 replaced it with the
 * system opener and lost that. On WSL the system opener is skipped (xdg-open there can exit 0 without
 * opening anything), so the caller goes on to PowerShell and wslview, then the paste-this-URL hint.
 */
export async function openDashboardFile(target, { env = process.env, isWSL = false, platform = process.platform, spawnFn = spawn } = {}) {
  if (await openWithBrowserEnv(target, { env, spawnFn })) return true;
  if (isWSL) return false;
  return openWithSystem(target, { platform, spawnFn });
}

/**
 * PowerShell reads the text after -Command as code, so the address stands there as a literal: in single quotes, with each
 * quote doubled. PowerShell takes the curly ones as single quotes too. Exported for tests.
 */
export function powershellArgs(url, verb = "Start-Process") {
  return ["-NoProfile", "-NonInteractive", "-Command", `${verb} '${url.replace(/['\u2018-\u201b]/g, "$&$&")}'`];
}

/** Start a command detached with no stdio (stdout carries the MCP protocol); true once it has started. */
function launchDetached(cmd, args, spawnFn) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnFn(cmd, args, { detached: true, stdio: "ignore" });
    } catch (err) {
      console.warn(`[governance-mcp] generateDashboard() ${cmd} failed:`, err.message);
      resolve(false);
      return;
    }
    child.once("error", (err) => {
      console.warn(`[governance-mcp] generateDashboard() ${cmd} failed:`, err.message);
      resolve(false);
    });
    child.once("spawn", () => { child.unref(); resolve(true); });
  });
}

/**
 * Generate an HTML governance dashboard, write it to a temp file, and open it in the default browser.
 * In FORGE_TEST_MODE the browser launch is skipped and the file path is returned immediately.
 * @param {string} [root] - Project root directory (defaults to FORGE_PROJECT_ROOT or cwd)
 * @returns {Promise<{ path: string, projectName: string, healthScore: number, healthGrade: string }>}
 */
/**
 * When nothing opened the dashboard, say where it is: on WSL the Windows URL, elsewhere the file URL
 * (#91 seat L-1: non-WSL Linux with no opener and no BROWSER returned no hint). Exported for tests.
 */
export function dashboardHint({ isWSL, opened, browserUrl }) {
  if (opened) return {};
  return { hint: isWSL ? `Paste this URL into your Windows browser: ${browserUrl}` : `Open this file in your browser: ${browserUrl}` };
}

/** Count shipped agent definitions, independently of the project being inspected. */
export function getPluginAgentCount(pluginRoot = fileURLToPath(new URL("../../", import.meta.url))) {
  try {
    return readdirSync(join(pluginRoot, "agents"), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md")).length;
  } catch {
    // A partial installation should not prevent the rest of the dashboard from opening.
    return null;
  }
}

// One private dashboard directory per server process, made on first use, so a session leaves one directory in
// the temp dir rather than one per dashboard. It is made again if TMPDIR changes, or if the path no longer holds a
// directory this user owns with no group or other access: names in the temp dir are listable, so after a tmp
// cleaner removes ours, another local user could create the same name and read what we write there.
let dashboardDir = null;
let dashboardSeq = 0;
function privateDashboardDir() {
  const base = tmpdir();
  let ok = false;
  if (dashboardDir && dirname(dashboardDir) === base) {
    try {
      const st = lstatSync(dashboardDir);
      ok = st.isDirectory() && !st.isSymbolicLink() && st.uid === process.getuid() && (st.mode & 0o077) === 0;
    } catch { ok = false; }
  }
  if (!ok) dashboardDir = mkdtempSync(join(base, "forge-dashboard-"));
  return dashboardDir;
}

/** A copy of `value` with every string in it, object keys included, safe to place in HTML text or a quoted attribute. */
export function escapeForHtml(value) {
  if (typeof value === "string") return value.replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
  if (Array.isArray(value)) return value.map(escapeForHtml);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [escapeForHtml(k), escapeForHtml(v)]));
  }
  return value;
}

export async function generateDashboard(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const raw = {
    gov: getGovernanceState(root), git: getGitStatus(root), metrics: getCodeMetrics(root),
    health: getHealthScore(root), checkpoints: listCheckpoints(root), security: getSecurityScan(root),
  };
  const rawProjectName = String(raw.gov.project?.name || raw.git.branch || "Project");
  // Names, notes, file names and commit text come from the project. All of it is escaped here, once, so the
  // template below holds no unescaped project text.
  const { gov, git, metrics, health, checkpoints, security } = escapeForHtml(raw);
  const goals = Array.isArray(gov.project?.goals) ? gov.project.goals : [];

  const projectName = escapeForHtml(rawProjectName);
  const projectVision = gov.project?.vision || "No vision set";
  const agentCount = getPluginAgentCount();
  const agentCountPrefix = agentCount === null ? "" : `${agentCount} `;

  const checksHtml = health.checks
    .map((c) => {
      const icon =
        c.status === "pass" ? '<span class="text-emerald-400">&#10003;</span>' :
        c.status === "fail" ? '<span class="text-red-400">&#10007;</span>' :
        c.status === "warn" ? '<span class="text-amber-400">&#9888;</span>' :
        '<span class="text-slate-400">&#8226;</span>';
      return `<div class="flex items-center justify-between py-2 border-b border-slate-700/50">
        <div class="flex items-center gap-2">${icon} <span class="text-slate-200">${c.name}</span></div>
        <div class="flex items-center gap-3">
          ${c.note ? `<span class="text-xs text-slate-400">${c.note}</span>` : ""}
          <span class="text-sm font-mono ${c.points > 0 ? "text-emerald-400" : "text-slate-500"}">${c.points === null ? "not measured" : `${c.points}pts`}</span>
        </div>
      </div>`;
    })
    .join("\n");

  const securityHtml = security.findings.length > 0
    ? security.findings.map((f) => `<div class="flex items-center justify-between py-1.5">
        <span class="text-slate-200">${f.label}</span>
        <span class="px-2 py-0.5 rounded text-xs font-medium ${
          f.severity === "critical" ? "bg-red-500/20 text-red-400" :
          f.severity === "high" ? "bg-amber-500/20 text-amber-400" :
          "bg-blue-500/20 text-blue-400"
        }">${f.severity}</span>
      </div>`).join("\n")
    : '<p class="text-emerald-400 text-sm">No security issues detected</p>';

  const gradeColor =
    health.grade === "A" ? "text-emerald-400" :
    health.grade === "B" ? "text-blue-400" :
    health.grade === "C" ? "text-amber-400" :
    "text-red-400";

  const scoreBarColor =
    health.score >= 80 ? "bg-emerald-500" :
    health.score >= 60 ? "bg-amber-500" :
    "bg-red-500";

  const html = `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <!-- The page runs one script, the Tailwind one below. Nothing inline runs, and nothing is sent anywhere. -->
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src https://cdn.tailwindcss.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; base-uri 'none'; form-action 'none'">
  <title>Forge | ${projectName}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
    body { font-family: 'Inter', sans-serif; background: #0a0a0f; }
    .font-mono { font-family: 'JetBrains Mono', monospace; }
    .glow { box-shadow: 0 0 30px rgba(99, 102, 241, 0.15); }
    .card { background: linear-gradient(135deg, rgba(15,15,25,0.9) 0%, rgba(20,20,35,0.9) 100%); border: 1px solid rgba(99, 102, 241, 0.15); }
    @keyframes pulse-slow { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
    .pulse-slow { animation: pulse-slow 3s ease-in-out infinite; }
    @keyframes gradient { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
    .gradient-text { background: linear-gradient(135deg, #818cf8, #6366f1, #a78bfa, #818cf8); background-size: 200% auto; -webkit-background-clip: text; -webkit-text-fill-color: transparent; animation: gradient 4s ease infinite; }
    .score-ring { position: relative; width: 140px; height: 140px; }
    .score-ring svg { transform: rotate(-90deg); }
    .score-ring .value { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
    .grid-bg { background-image: linear-gradient(rgba(99,102,241,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(99,102,241,0.03) 1px, transparent 1px); background-size: 40px 40px; }
  </style>
</head>
<body class="min-h-screen text-slate-100 grid-bg">
  <!-- Header -->
  <header class="border-b border-slate-800/80 backdrop-blur-sm sticky top-0 z-50 bg-[#0a0a0f]/80">
    <div class="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
      <div class="flex items-center gap-3">
        <div class="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-orange-600 flex items-center justify-center">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><polygon points="12,2 20,7 20,17 12,22 4,17 4,7" fill="rgba(255,255,255,0.2)" stroke="white" stroke-width="1.5"/><polygon points="12,6 16,8.5 16,15.5 12,18 8,15.5 8,8.5" fill="white" opacity="0.9"/><path d="M12,3 L12,1 L10.5,2.5 L12,1 L13.5,2.5" stroke="white" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>
        </div>
        <h1 class="text-lg font-semibold">Forge</h1>
        <span class="text-xs text-slate-500 font-mono">v${serverVersion}</span>
      </div>
      <div class="flex items-center gap-4 text-sm text-slate-400">
        <span class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full ${git.clean ? "bg-emerald-400" : "bg-amber-400"} pulse-slow"></span>
          ${git.branch}
        </span>
        <span class="font-mono text-xs">${new Date().toLocaleString()}</span>
      </div>
    </div>
  </header>

  <main class="max-w-7xl mx-auto px-6 py-8 space-y-8">
    <!-- Project Banner -->
    <div class="card rounded-2xl p-8 glow">
      <div class="flex items-start justify-between">
        <div>
          <h2 class="text-3xl font-bold gradient-text">${projectName}</h2>
          <p class="text-slate-400 mt-2 max-w-xl">${projectVision}</p>
          ${goals.length ? `<div class="flex gap-2 mt-4">${goals.map((g) => `<span class="px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs">${g}</span>`).join("")}</div>` : ""}
        </div>
        <div class="score-ring">
          <svg width="140" height="140" viewBox="0 0 140 140">
            <circle cx="70" cy="70" r="60" fill="none" stroke="rgba(99,102,241,0.1)" stroke-width="10"/>
            <circle cx="70" cy="70" r="60" fill="none" stroke="${health.score >= 80 ? "#34d399" : health.score >= 60 ? "#fbbf24" : "#f87171"}" stroke-width="10"
              stroke-dasharray="${((health.score ?? 0) / 100) * 377} 377" stroke-linecap="round"/>
          </svg>
          <div class="value flex-col">
            <span class="text-3xl font-bold ${gradeColor}">${health.grade ?? "n/a"}</span>
            <span class="text-xs text-slate-500">${health.score ?? "n/a"}/100</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Metric Cards Row -->
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
      <div class="card rounded-xl p-5">
        <div class="text-xs text-slate-500 uppercase tracking-wider mb-1">Source Files</div>
        <div class="text-2xl font-bold text-slate-100">${metrics.sourceFiles ?? "n/a"}</div>
        <div class="text-xs text-slate-500 mt-1">${metrics.projectType}</div>
      </div>
      <div class="card rounded-xl p-5">
        <div class="text-xs text-slate-500 uppercase tracking-wider mb-1">Test Files</div>
        <div class="text-2xl font-bold text-slate-100">${metrics.testFiles ?? "n/a"}</div>
        <div class="text-xs ${(metrics.testCoverage ?? 0) >= 50 ? "text-emerald-400" : "text-amber-400"} mt-1">${metrics.testCoverage !== null ? `${metrics.testCoverage}% coverage` : metrics.testCaseCount > 0 ? `${metrics.testCaseCount} test cases` : metrics.testFileRatio === null ? NOT_MEASURED : `${metrics.testFileRatio}% file ratio`}</div>
      </div>
      <div class="card rounded-xl p-5">
        <div class="text-xs text-slate-500 uppercase tracking-wider mb-1">Commits</div>
        <div class="text-2xl font-bold text-slate-100">${git.commitCount}</div>
        <div class="text-xs text-slate-500 mt-1">${git.branch}</div>
      </div>
      <div class="card rounded-xl p-5">
        <div class="text-xs text-slate-500 uppercase tracking-wider mb-1">Dependencies</div>
        <div class="text-2xl font-bold text-slate-100">${metrics.dependencies}</div>
        <div class="text-xs text-slate-500 mt-1">+${metrics.devDependencies} dev</div>
      </div>
    </div>

    <!-- Two Column Layout -->
    <div class="grid md:grid-cols-2 gap-6">
      <!-- Health Checks -->
      <div class="card rounded-xl p-6">
        <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
          Health Checks
        </h3>
        <div class="space-y-0">
          ${checksHtml}
        </div>
        <div class="mt-4 flex items-center justify-between">
          <span class="text-sm text-slate-400">Overall Score</span>
          <div class="flex items-center gap-3">
            <div class="w-32 h-2 bg-slate-700 rounded-full overflow-hidden">
              <div class="h-full ${scoreBarColor} rounded-full transition-all" style="width: ${health.score ?? 0}%"></div>
            </div>
            <span class="font-mono text-sm font-semibold ${gradeColor}">${health.score ?? "n/a"}%</span>
          </div>
        </div>
      </div>

      <!-- Security -->
      <div class="card rounded-xl p-6">
        <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          Security
        </h3>
        ${securityHtml}
        ${security.audit ? `
        <div class="mt-4 pt-4 border-t border-slate-700/50">
          <div class="text-xs text-slate-500 uppercase tracking-wider mb-2">npm audit</div>
          <div class="flex gap-3">
            ${Object.entries(security.audit.vulnerabilities)
              .filter(([, v]) => v > 0)
              .map(([k, v]) => `<span class="px-2 py-0.5 rounded text-xs ${
                k === "critical" ? "bg-red-500/20 text-red-400" :
                k === "high" ? "bg-amber-500/20 text-amber-400" :
                k === "moderate" ? "bg-yellow-500/20 text-yellow-400" :
                "bg-blue-500/20 text-blue-400"
              }">${v} ${k}</span>`).join("") || '<span class="text-emerald-400 text-xs">All clear</span>'}
          </div>
        </div>` : ""}
      </div>
    </div>

    <!-- Git Activity -->
    <div class="card rounded-xl p-6">
      <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><circle cx="12" cy="12" r="4"/><line x1="1.05" y1="12" x2="7" y2="12"/><line x1="17.01" y1="12" x2="22.96" y2="12"/></svg>
        Git Status
      </h3>
      <div class="grid md:grid-cols-3 gap-6">
        <div>
          <div class="text-xs text-slate-500 uppercase tracking-wider mb-2">Last Commit</div>
          <p class="text-sm text-slate-300 font-mono">${git.lastCommit || "N/A"}</p>
        </div>
        <div>
          <div class="text-xs text-slate-500 uppercase tracking-wider mb-2">Working Tree</div>
          <div class="flex gap-3">
            <span class="text-sm"><span class="text-amber-400">${git.modified}</span> modified</span>
            <span class="text-sm"><span class="text-blue-400">${git.untracked}</span> untracked</span>
            <span class="text-sm"><span class="text-emerald-400">${git.staged}</span> staged</span>
          </div>
        </div>
        <div>
          <div class="text-xs text-slate-500 uppercase tracking-wider mb-2">Top Contributors</div>
          <div class="space-y-1">
            ${git.contributors.slice(0, 3).map((c) => `<p class="text-sm text-slate-300">${c}</p>`).join("")}
          </div>
        </div>
      </div>
    </div>

    <!-- Large Files -->
    ${metrics.largeFiles?.length > 0 ? `
    <div class="card rounded-xl p-6">
      <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
        Largest Files
      </h3>
      <div class="space-y-2">
        ${metrics.largeFiles.map((f) => {
          const match = f.match(/^\s*(\d+)\s+(.+)/);
          if (!match) return "";
          const lines = parseInt(match[1]);
          const path = match[2];
          const pct = Math.min(100, (lines / 1000) * 100);
          return `<div class="flex items-center gap-3">
            <span class="font-mono text-xs text-slate-400 w-16 text-right">${lines}</span>
            <div class="flex-1 h-2 bg-slate-700 rounded-full overflow-hidden">
              <div class="h-full ${lines > 500 ? "bg-amber-500" : "bg-indigo-500"} rounded-full" style="width: ${pct}%"></div>
            </div>
            <span class="text-xs text-slate-300 truncate max-w-xs">${path}</span>
          </div>`;
        }).join("")}
      </div>
    </div>` : ""}

    <!-- Checkpoints -->
    ${checkpoints.count > 0 ? `
    <div class="card rounded-xl p-6">
      <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
        Checkpoints (${checkpoints.count})
      </h3>
      <div class="space-y-2">
        ${checkpoints.checkpoints.slice(0, 5).map((cp) => `<div class="flex items-center justify-between py-2 border-b border-slate-700/50">
          <span class="text-sm text-slate-200">${cp.name}</span>
          <span class="text-xs text-slate-500">${new Date(cp.created).toLocaleDateString()}</span>
        </div>`).join("")}
      </div>
    </div>` : ""}

    <!-- Level Up — Forge Progression -->
    <div class="card rounded-2xl p-8">
      <h3 class="text-xl font-bold mb-2 flex items-center gap-2">
        <span class="text-2xl">🔥</span> Level Up Your Build Game
      </h3>
      <p class="text-slate-400 text-sm mb-6">Forge grows with you. Start vibing, graduate to shipping.</p>
      <div class="grid md:grid-cols-3 gap-4">
        <!-- L1: Vibe Coder -->
        <div class="rounded-xl p-5 border-2 ${health.score > 0 ? "border-emerald-500/50 bg-emerald-500/5" : "border-slate-700 bg-slate-800/30"}">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-bold uppercase tracking-wider ${health.score > 0 ? "text-emerald-400" : "text-slate-500"}">Level 1</span>
            ${health.score > 0 ? '<span class="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium">Active</span>' : '<span class="text-xs text-slate-600">Locked</span>'}
          </div>
          <h4 class="text-lg font-bold mb-1">🎮 Vibe Coder</h4>
          <p class="text-slate-400 text-xs mb-3">${agentCountPrefix}AI agents. Governance on autopilot. Ship faster with guardrails.</p>
          <div class="space-y-1.5 text-xs text-slate-300">
            <div class="flex items-center gap-1.5"><span class="text-emerald-400">✓</span> /nxtg-forge:status — project health at a glance</div>
            <div class="flex items-center gap-1.5"><span class="text-emerald-400">✓</span> /nxtg-forge:feature — plan and build features</div>
            <div class="flex items-center gap-1.5"><span class="text-emerald-400">✓</span> /nxtg-forge:test — run tests with analysis</div>
            <div class="flex items-center gap-1.5"><span class="text-emerald-400">✓</span> ${agentCountPrefix}specialized agents on demand</div>
          </div>
          <div class="mt-3 pt-3 border-t border-slate-700/50">
            <code class="text-xs text-indigo-300 bg-indigo-500/10 px-2 py-1 rounded block whitespace-pre-wrap">claude plugin marketplace add nxtg-ai/forge-plugin && claude plugin install nxtg-forge</code>
          </div>
        </div>

        <!-- L2: Pro Builder -->
        <div class="rounded-xl p-5 border-2 border-slate-700 bg-slate-800/30 relative overflow-hidden">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-bold uppercase tracking-wider text-amber-400">Level 2</span>
            <span class="text-xs text-slate-600">+ Orchestrator</span>
          </div>
          <h4 class="text-lg font-bold mb-1">⚡ Pro Builder</h4>
          <p class="text-slate-400 text-xs mb-3">Multi-agent task orchestration. Knowledge that persists. Drift detection.</p>
          <div class="space-y-1.5 text-xs text-slate-300">
            <div class="flex items-center gap-1.5"><span class="text-amber-400">+</span> Parallel agent task assignment</div>
            <div class="flex items-center gap-1.5"><span class="text-amber-400">+</span> Cross-session knowledge capture</div>
            <div class="flex items-center gap-1.5"><span class="text-amber-400">+</span> Vision drift detection</div>
            <div class="flex items-center gap-1.5"><span class="text-amber-400">+</span> File-level conflict prevention</div>
          </div>
          <div class="mt-3 pt-3 border-t border-slate-700/50">
            <code class="text-xs text-amber-300 bg-amber-500/10 px-2 py-1 rounded">curl -fsSL https://forge.nxtg.ai/install.sh | sh</code>
          </div>
        </div>

        <!-- L3: Ship Lord -->
        <div class="rounded-xl p-5 border-2 border-slate-700 bg-slate-800/30 relative overflow-hidden">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-bold uppercase tracking-wider text-purple-400">Level 3</span>
            <span class="text-xs text-slate-600">+ Dashboard</span>
          </div>
          <h4 class="text-lg font-bold mb-1">👑 Ship Lord</h4>
          <p class="text-slate-400 text-xs mb-3">Real-time visual dashboard. Infinity Terminal. Full mission control.</p>
          <div class="space-y-1.5 text-xs text-slate-300">
            <div class="flex items-center gap-1.5"><span class="text-purple-400">+</span> Real-time governance dashboard</div>
            <div class="flex items-center gap-1.5"><span class="text-purple-400">+</span> Infinity Terminal (agent feed)</div>
            <div class="flex items-center gap-1.5"><span class="text-purple-400">+</span> Multi-project portfolio view</div>
            <div class="flex items-center gap-1.5"><span class="text-purple-400">+</span> Team collaboration mode</div>
          </div>
          <div class="mt-3 pt-3 border-t border-slate-700/50">
            <span class="text-xs text-purple-300 bg-purple-500/10 px-2 py-1 rounded">Coming soon</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Resources & Quick Start -->
    <div class="grid md:grid-cols-2 gap-6">
      <div class="card rounded-xl p-6">
        <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
          Quick Start
        </h3>
        <div class="space-y-3">
          <div class="flex items-start gap-3">
            <span class="text-xs font-bold text-indigo-400 bg-indigo-500/10 rounded-full w-6 h-6 flex items-center justify-center flex-shrink-0 mt-0.5">1</span>
            <div>
              <p class="text-sm text-slate-200 font-medium">Initialize governance</p>
              <code class="text-xs text-slate-400">/nxtg-forge:init</code>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="text-xs font-bold text-indigo-400 bg-indigo-500/10 rounded-full w-6 h-6 flex items-center justify-center flex-shrink-0 mt-0.5">2</span>
            <div>
              <p class="text-sm text-slate-200 font-medium">Plan your first feature</p>
              <code class="text-xs text-slate-400">/nxtg-forge:feature "add user auth"</code>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="text-xs font-bold text-indigo-400 bg-indigo-500/10 rounded-full w-6 h-6 flex items-center justify-center flex-shrink-0 mt-0.5">3</span>
            <div>
              <p class="text-sm text-slate-200 font-medium">Check health anytime</p>
              <code class="text-xs text-slate-400">/nxtg-forge:status</code>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="text-xs font-bold text-indigo-400 bg-indigo-500/10 rounded-full w-6 h-6 flex items-center justify-center flex-shrink-0 mt-0.5">4</span>
            <div>
              <p class="text-sm text-slate-200 font-medium">Find gaps before shipping</p>
              <code class="text-xs text-slate-400">/nxtg-forge:gap-analysis</code>
            </div>
          </div>
        </div>
      </div>

      <div class="card rounded-xl p-6">
        <h3 class="text-lg font-semibold mb-4 flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
          Resources
        </h3>
        <div class="space-y-2.5">
          <a href="https://github.com/nxtg-ai/forge-plugin" target="_blank" class="flex items-center justify-between p-2.5 rounded-lg hover:bg-slate-800/50 transition-colors group">
            <div class="flex items-center gap-2.5">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="#8b949e"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>
              <span class="text-sm text-slate-300 group-hover:text-slate-100">GitHub Repository</span>
            </div>
            <span class="text-xs text-slate-600">nxtg-ai/forge-plugin →</span>
          </a>
          <a href="https://forge.nxtg.ai" target="_blank" class="flex items-center justify-between p-2.5 rounded-lg hover:bg-slate-800/50 transition-colors group">
            <div class="flex items-center gap-2.5">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8b949e" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
              <span class="text-sm text-slate-300 group-hover:text-slate-100">Documentation</span>
            </div>
            <span class="text-xs text-slate-600">forge.nxtg.ai →</span>
          </a>
          <a href="https://github.com/nxtg-ai/forge-plugin/issues" target="_blank" class="flex items-center justify-between p-2.5 rounded-lg hover:bg-slate-800/50 transition-colors group">
            <div class="flex items-center gap-2.5">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8b949e" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              <span class="text-sm text-slate-300 group-hover:text-slate-100">Report Issues / Feedback</span>
            </div>
            <span class="text-xs text-slate-600">Issues →</span>
          </a>
          <a href="https://www.producthunt.com/products/forge-7" target="_blank" class="flex items-center justify-between p-2.5 rounded-lg hover:bg-slate-800/50 transition-colors group">
            <div class="flex items-center gap-2.5">
              <span class="text-sm">🚀</span>
              <span class="text-sm text-slate-300 group-hover:text-slate-100">Product Hunt</span>
            </div>
            <span class="text-xs text-slate-600">Upvote →</span>
          </a>
        </div>
      </div>
    </div>
  </main>

  <!-- Footer -->
  <footer class="border-t border-slate-800/50 mt-12">
    <div class="max-w-7xl mx-auto px-6 py-6 flex items-center justify-between text-xs text-slate-600">
      <span>Generated by Forge · <a href="https://github.com/nxtg-ai/forge-plugin" class="text-indigo-500 hover:text-indigo-400 transition-colors">GitHub</a> · <a href="https://forge.nxtg.ai" class="text-indigo-500 hover:text-indigo-400 transition-colors">Docs</a></span>
      <span>From "it compiles" to "it ships." ⚡</span>
    </div>
  </footer>
</body>
</html>`;

  // Write into this process's private directory (mkdtemp: random name, mode 0700), never to a predictable path in
  // the shared temp dir, where a file or symlink another local user planted would be written through (CodeQL
  // js/insecure-temporary-file). `wx` refuses an existing path; the file is readable by this user only.
  const tmpPath = join(privateDashboardDir(), `dashboard-${++dashboardSeq}.html`);
  writeFileSync(tmpPath, html, { flag: "wx", mode: 0o600 });

  // Detect WSL2 — tmux sessions strip WSL_DISTRO_NAME, so also check the interop file
  const isWSL = !!process.env.WSL_DISTRO_NAME || existsSync('/proc/sys/fs/binfmt_misc/WSLInterop');
  const distro = process.env.WSL_DISTRO_NAME || 'Ubuntu';

  // Build the URL the user's Windows browser can actually open.
  // Linux path /tmp/foo.html → file://///wsl.localhost/Ubuntu/tmp/foo.html
  const browserUrl = isWSL
    ? `file://///wsl.localhost/${distro}${tmpPath}`
    : pathToFileURL(tmpPath).href;

  // Skip browser launch in test mode — return immediately with file path
  if (process.env.FORGE_TEST_MODE) {
    return { path: tmpPath, browserUrl, projectName: rawProjectName, healthScore: health.score, healthGrade: health.grade };
  }

  // Attempt auto-open: the user's BROWSER first, then the platform's own opener (no npm package: the
  // server has no runtime dependencies). In WSL2 tmux sessions xdg-open is often missing or has no
  // DISPLAY, so try two fallbacks before giving up.
  // On WSL go straight from BROWSER to the Windows fallbacks below: xdg-open there can start and exit 0
  // without opening anything, which would skip them and the paste-this-URL hint.
  let opened = await openDashboardFile(tmpPath, { isWSL });

  if (!opened && isWSL) {
    // Fallback 1: powershell.exe Start (works in tmux, no DISPLAY needed)
    try {
      execFileSync('powershell.exe', powershellArgs(browserUrl), { stdio: 'ignore' });
      opened = true;
    } catch (err) {
      console.warn('[governance-mcp] generateDashboard() powershell.exe fallback failed:', err.message);
    }
  }

  if (!opened && isWSL) {
    // Fallback 2: wslview (installed by wslu package)
    try {
      execFileSync('wslview', [tmpPath], { stdio: 'ignore' });
      opened = true;
    } catch (err) {
      console.warn('[governance-mcp] generateDashboard() wslview fallback failed:', err.message);
    }
  }

  return {
    path: tmpPath,
    browserUrl,
    projectName: rawProjectName,
    healthScore: health.score,
    healthGrade: health.grade,
    ...dashboardHint({ isWSL, opened, browserUrl }),
  };
}

// ---------------------------------------------------------------------------
// governance-score-rubric-v1.0 (frozen — G3 classification pass, commit 0b0e877)
// ---------------------------------------------------------------------------

/**
 * Frozen rubric for the deterministic governance score (v1.0).
 *
 * committed-tree band: checks computed purely from the HEAD commit.
 * environment band: checks that require live worktree state, test execution, or network.
 */
export const GOVERNANCE_SCORE_RUBRIC = {
  version: "1.0",
  deterministic_max: 90,
  bands: {
    "committed-tree": [
      { check: "Governance",    max: 15, input: "git ls-files .claude/governance.json" },
      { check: "Test Coverage", max: 20, input: "git ls-files density (test/source file ratio)", mode: "density" },
      { check: "README",        max: 10, input: "git ls-files README.md" },
      { check: "CLAUDE.md",     max: 10, input: "git ls-files CLAUDE.md" },
      { check: "Type Safety",   max: 10, input: "git show HEAD:tsconfig.json compilerOptions, or git ls-files Cargo.toml / go.mod" },
      { check: "File Size",     max: 10, input: "git show HEAD:<src> line count" },
      { check: "Security",      max: 15, input: "git ls-files .env + git grep HEAD (secrets/eval)", note: "npm-audit excluded (env-band)" },
    ],
    environment: [
      { check: "Git Clean",            max: 10, reason: "requires live worktree state" },
      { check: "Test Coverage (real)", max: 20, reason: "requires test execution + instrumentation" },
      { check: "Security (npm-audit)", max: 10, reason: "requires network access" },
    ],
  },
};

/**
 * Deterministic governance score using committed-tree probes only (rubric v1.0).
 *
 * Guaranteed byte-identical across any two runners on the same HEAD commit.
 * Excludes: Git Clean (worktree), real test coverage (execution), npm-audit (network).
 *
 * @param {string} root - project root (git root of the project to score)
 * @returns {{ score: number, grade: string, maxScore: 90, rubric_version: "1.0",
 *             head_sha: string, checks: Array<{name, status, points, note?}> }}
 */
export function getGovernanceScore(root = process.env.FORGE_PROJECT_ROOT || process.cwd()) {
  const appRoot = findApplicationRoot(root);

  // Run git silently in `dir`: null on non-zero exit or any error. No shell: a file name is one argument.
  const git = (dir, ...args) => {
    try {
      return execFileSync("git", [...GIT_ARGS, "-C", dir, ...args], {
        encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 10000, env: toolEnv(),
      }).trim();
    } catch { return null; }
  };
  const gitQ = (...args) => git(root, ...args) ?? "";

  const headSha = gitQ("rev-parse", "HEAD");
  let score = 0;
  const checks = [];

  // ── 1. Governance (15 pts) ────────────────────────────────────────────────────
  if (gitQ("ls-files", ".claude/governance.json")) {
    score += 15;
    checks.push({ name: "Governance", status: "pass", points: 15 });
  } else {
    checks.push({ name: "Governance", status: "fail", points: 0, note: "Not initialized" });
  }

  // ── 2. Test Coverage density (20 pts) — committed-tree file counts ────────────
  // The same test files and source files as getCodeMetrics(), but over the whole commit and every language in it.
  const allTracked = gitQ("ls-files").split("\n").filter(Boolean);
  const srcRe    = /\.(js|jsx|ts|tsx|mjs|cjs|mts|cts|py|rs|go)$/;
  const configRe = /\.config\.[^/]*$/;
  const counted  = (f) => !f.split("/").slice(0, -1).some((dir) => EXCLUDED_DIRS.includes(dir));
  const holdCases = (pattern, ext) => gitQ("grep", "-lE", pattern, "HEAD", "--", ext).split("\n").filter(Boolean).map((f) => f.slice("HEAD:".length));
  const srcFiles  = allTracked.filter(f => srcRe.test(f) && !TEST_FILE_NAME.test(f) && !configRe.test(f) && counted(f));
  const testFiles = [...new Set([
    ...allTracked.filter(f => TEST_FILE_NAME.test(f)), ...holdCases(TEST_CASE.rust, "*.rs"), ...holdCases(TEST_CASE.python, "*.py"),
  ])].filter(counted);

  // The same rule as findApplicationRoot(), on the commit.
  const hasManifest = allTracked.some((f) => {
    const parts = f.split("/");
    return parts.length <= 2 && MANIFESTS.includes(parts.at(-1)) && (parts.length === 1 || !NOT_APP_DIRS.includes(parts[0]));
  });

  if (!hasManifest) {
    checks.push({ name: "Test Coverage", status: NOT_MEASURED, points: null, note: NO_MANIFEST });
  } else if (testFiles.length > 0 && srcFiles.length > 0) {
    const density = testFiles.length / srcFiles.length;
    const testScore = density >= 5 ? 20 : density >= 3 ? 15 : density >= 1 ? 10 : 5;
    score += testScore;
    checks.push({
      name: "Test Coverage",
      status: testScore >= 15 ? "pass" : "warn",
      points: testScore,
      note: `${testFiles.length} test files / ${srcFiles.length} source files (${density.toFixed(1)}/file) — committed-tree density`,
    });
  } else if (testFiles.length > 0) {
    score += 5;
    checks.push({ name: "Test Coverage", status: "warn", points: 5, note: "test files found, no source files detected" });
  } else {
    checks.push({ name: "Test Coverage", status: "fail", points: 0, note: "No tests in committed tree" });
  }

  // ── 3. README (10 pts) ───────────────────────────────────────────────────────
  // git runs inside the application folder, so no path has to be built. A folder that is a repository of its own
  // is not part of this commit.
  const appInRepo = git(appRoot, "rev-parse", "--show-toplevel") === git(root, "rev-parse", "--show-toplevel");
  const isTracked = (name) => appInRepo && !!git(appRoot, "ls-files", "--", name);
  const committed = (name) => (appInRepo && git(appRoot, "show", `HEAD:./${name}`)) || "";
  if (isTracked("README.md")) {
    score += 10;
    checks.push({ name: "README", status: "pass", points: 10 });
  } else {
    checks.push({ name: "README", status: "fail", points: 0 });
  }

  // ── 4. CLAUDE.md (10 pts) ────────────────────────────────────────────────────
  if (gitQ("ls-files", "CLAUDE.md")) {
    score += 10;
    checks.push({ name: "CLAUDE.md", status: "pass", points: 10 });
  } else {
    checks.push({ name: "CLAUDE.md", status: "warn", points: 0, note: "Recommended for AI-assisted development" });
  }

  // ── 5. Type Safety (0-10 pts) — read committed tsconfig / jsconfig / Cargo.toml / go.mod ─
  const tsTypeSafety = (() => {
    const tsContent = committed("tsconfig.json");
    if (tsContent) {
      try {
        const co = JSON.parse(tsContent).compilerOptions || {};
        const strictFlags = ["noImplicitAny","strictNullChecks","strictFunctionTypes",
          "strictBindCallApply","strictPropertyInitialization","noImplicitThis","alwaysStrict"];
        if (co.strict === true || strictFlags.filter(f => co[f] === true).length >= 3) {
          return { points: 10, status: "pass", note: "strict TypeScript" };
        }
        return { points: 7, status: "pass", note: "TypeScript (not strict)" };
      } catch { return { points: 7, status: "pass", note: "TypeScript" }; }
    }
    // The same rule as getCodeMetrics(): a Cargo.toml without a package.json beside it is a Rust project.
    if (isTracked("Cargo.toml") && !isTracked("package.json")) return RUST_TYPE_SAFETY;
    // A pyproject.toml without a package.json or Cargo.toml beside it is a Python project, as in getCodeMetrics().
    if (isTracked("pyproject.toml") && !isTracked("package.json") && !isTracked("Cargo.toml")) {
      const py = pythonTypeSafety(committed("pyproject.toml"));
      if (py) return py;
    }
    // Go after the other manifests, as in getCodeMetrics(): a go.mod beside a package.json, Cargo.toml or pyproject.toml keeps its score.
    if (isTracked("go.mod") && !isTracked("package.json") && !isTracked("Cargo.toml") && !isTracked("pyproject.toml")) return GO_TYPE_SAFETY;
    if (committed("jsconfig.json")) return { points: 4, status: "info", note: "jsconfig only" };
    return { points: 0, status: "info", note: "no type config" };
  })();
  score += tsTypeSafety.points;
  checks.push({ name: "Type Safety", status: tsTypeSafety.status, points: tsTypeSafety.points, note: tsTypeSafety.note });

  // ── 6. File Size (10 pts) — committed source files > 500 lines ───────────────
  const largeCount = srcFiles.filter(f => {
    const content = gitQ("show", `HEAD:${f}`);
    return content && content.split("\n").length > 500;
  }).length;
  if (largeCount === 0) {
    score += 10;
    checks.push({ name: "File Size", status: "pass", points: 10 });
  } else {
    score += 5;
    checks.push({ name: "File Size", status: "warn", points: 5, note: `${largeCount} committed files over 500 lines` });
  }

  // ── 7. Security (15 pts) — committed-tree only; npm-audit excluded (env-band) ─
  let securityPoints = 15;
  const securityNotes = [];

  if (gitQ("ls-files", ".env")) {
    securityPoints -= 5;
    securityNotes.push("secrets in git");
  }

  const secretPat = "sk_live_|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9_]{36}|xoxb-|AIza[0-9A-Za-z_-]{35}";
  const secretHits = git(root, "grep", "-qE", secretPat, "HEAD", "--", "*.js", "*.ts", "*.mjs", "*.py") !== null;
  if (secretHits) { securityPoints -= 5; securityNotes.push("hardcoded secrets"); }

  const evalHits = git(root, "grep", "-qE", "eval\\s*\\(", "HEAD", "--", "*.js", "*.ts", "*.mjs") !== null;
  if (evalHits) { securityPoints -= 5; securityNotes.push("eval() usage"); }

  securityPoints = Math.max(0, securityPoints);
  score += securityPoints;
  checks.push({
    name: "Security",
    status: securityPoints >= 12 ? "pass" : securityPoints >= 5 ? "warn" : "fail",
    points: securityPoints,
    note: securityNotes.length ? securityNotes.join(", ") : "clean — committed-tree (npm-audit env-band)",
  });

  // A check that was not measured does not count: the score is the share of the points the others could give, of 90.
  if (!hasManifest) score = Math.round((score / 70) * 90);

  const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";

  return { score, grade, maxScore: 90, rubric_version: "1.0", head_sha: headSha, checks };
}
