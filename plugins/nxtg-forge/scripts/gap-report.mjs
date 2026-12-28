#!/usr/bin/env node
// The /nxtg-forge:gap-analysis dimension table, computed by code (DIRECTIVE-NXTG-20261013-21, alpha run 5 F-P).
// In run 5 one repetition grouped its findings by severity and dropped the dimensions. So the five
// dimensions no longer depend on the model: this script, run by the command's `!` step, runs fixed checks
// for Testing, Documentation, Security, Architecture and Performance, and prints one block between
// `<!-- forge-required: gap-analysis v1 -->` and `<!-- /forge-required -->`: a row per dimension with a
// finding or "nothing found", then at least one recommendation. The Stop gate
// (scripts/required-output.mjs) refuses to end the turn until every line of it is in the reply.
//
//   node gap-report.mjs [--project <dir>]
//
// These are fixed checks, not a review: they find what they look for and nothing else. The model's own
// review may follow the block, under the command's no-accuracy-claim note.
import { execFileSync } from 'node:child_process';
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProjectFile } from '../servers/governance-mcp/project-files.mjs';
import { GIT_ARGS, toolEnv } from '../servers/governance-mcp/project-git.mjs';

export const BEGIN = '<!-- forge-required: gap-analysis v1 -->';
export const END = '<!-- /forge-required -->';
export const DIMENSION_NAMES = ['Testing', 'Documentation', 'Security', 'Architecture', 'Performance'];
const SOURCE_EXT = new Set(['.py', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.rs', '.go']);
// Source files of languages that these checks cannot read. They are named, so that a zero is not taken for "clean".
const OTHER_EXT = new Set(['.java', '.kt', '.kts', '.scala', '.rb', '.php', '.cs', '.fs', '.swift', '.m', '.c', '.h', '.cc', '.cpp', '.hpp', '.ex', '.exs', '.erl', '.hs', '.ml', '.clj', '.dart', '.lua', '.r', '.jl', '.zig', '.vue', '.svelte']);
const EXCLUDED = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'coverage', 'vendor', '.venv', 'venv', '__pycache__', '.git', '.forge', '.claude', '.next', '.turbo', '.tox', 'site-packages']);
export const LARGE_LINES = 300;
const LARGE_BYTES = 1024 * 1024;
const MAX_FILES = 20000;

export const isTestPath = (p) => /(^|\/)(__tests__|tests?)\//.test(p) || /(^|\/)test_[^/]*\.py$|_test\.(py|go)$|\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
const isConfig = (p) => /\.config\.[cm]?[jt]s$|(^|\/)(setup|conftest|noxfile)\.py$/.test(p);
const stem = (p) => basename(p).replace(/\.[^.]+$/, '').replace(/\.(test|spec)$/, '').replace(/^test_/, '').replace(/_test$/, '');

// Every file the project tracks (git), or a bounded walk when it is not a git repo.
export function listFiles(root) {
  try {
    const out = execFileSync('git', [...GIT_ARGS, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, env: toolEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 15000 });
    return out.split('\0').filter((p) => p && !p.split('/').some((s) => EXCLUDED.has(s))).slice(0, MAX_FILES);
  } catch { /* not a git repo */ }
  const files = [];
  const walk = (rel) => {
    if (files.length >= MAX_FILES) return;
    let entries = [];
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (EXCLUDED.has(e.name)) continue;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p); else if (e.isFile()) files.push(p);
    }
  };
  walk('');
  return files;
}

// The line where the test module of a Rust file starts. It stands at the end of the file by convention.
function rustTests(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((l, i) => /^#\[cfg\(test\)\]/.test(l) && /^(#\[.*\]\s*)?(pub(\([a-z]+\))?\s+)?mod\s+\w+\s*\{/.test(lines.slice(i + 1, i + 4).find((n) => !/^#\[[^\]]*\]\s*$/.test(n)) ?? ''));
  return at < 0 ? Infinity : at;
}

// Reads the facts every dimension's check needs. Pure checks below take this, so tests can feed it.
export function scan(root) {
  const files = listFiles(root);
  const text = (p) => { try { return readProjectFile(join(root, p), LARGE_BYTES); } catch { return null; } };
  const size = (p) => { try { return statSync(join(root, p)).size; } catch { return 0; } };
  const code = files.filter((p) => SOURCE_EXT.has(extname(p)));
  const source = code.filter((p) => !isTestPath(p) && !isConfig(p)).map((p) => {
    const t = text(p) ?? '';
    return { path: p, lines: t ? t.split('\n').length : 0, text: t, testFrom: extname(p) === '.rs' ? rustTests(t) : Infinity };
  });
  const read = (p) => text(p);
  let deps = null;
  try { const pkg = JSON.parse(read('package.json')); deps = Object.keys(pkg.dependencies ?? {}).length; } catch { /* not node */ }
  if (deps === null) {
    const py = read('pyproject.toml');
    if (py != null) {
      const list = py.slice(/^dependencies\s*=\s*\[/m.exec(py)?.index ?? py.length);
      deps = (list.slice(0, list.indexOf(']') + 1).match(/["'][^"']+["']/g) ?? []).length;
    }
  }
  return {
    files,
    source,
    tests: code.filter((p) => isTestPath(p)),
    others: Object.entries(files.map((p) => extname(p).toLowerCase()).filter((e) => OTHER_EXT.has(e)).reduce((n, e) => ({ ...n, [e]: (n[e] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]),
    hasReadme: files.some((p) => /^readme(\.md|\.rst|\.txt)?$/i.test(p)),
    hasChangelog: files.some((p) => /^(changelog|changes|history)(\.md|\.rst|\.txt)?$/i.test(p)),
    envFiles: files.filter((p) => /(^|\/)\.env(\.[^/]*)?$/.test(p) && !/\.(example|sample|template)$/.test(p)),
    largeTracked: files.map((p) => ({ path: p, bytes: size(p) })).filter((f) => f.bytes > LARGE_BYTES),
    deps,
  };
}

const loc = (f, i) => `\`${f.path}:${i + 1}\``;
export const firstHits = (source, re, { skipTests = true } = {}) => {
  const hits = [];
  for (const f of source) {
    if (skipTests && isTestPath(f.path)) continue;
    f.text.split('\n').forEach((l, i) => { if (i < (f.testFrom ?? Infinity) && re.test(l)) hits.push({ f, i, line: l }); });
  }
  return hits;
};

/** The languages whose public names and comments these checks can read. */
export const languageOf = (path) => ({ '.py': 'Python', '.rs': 'Rust', '.go': 'Go' })[extname(path)] ?? (/\.[cm]?tsx?$/.test(path) ? 'TypeScript' : /\.[cm]?jsx?$/.test(path) ? 'JavaScript' : null);

// Is the comment that ends on line j a documentation comment (it starts with two stars)?
function docBlock(lines, j) {
  if (!/\*\/\s*$/.test(lines[j] ?? '')) return false;
  for (const end = Math.max(0, j - 400); j > end && !lines[j].includes('/*');) j--;
  return lines[j].includes('/**');
}
// Python: the first statement after the head of a def or class, which can go over several lines.
function pythonDoc(lines, i) {
  let depth = 0, j = i;
  for (; j < lines.length && j < i + 60; j++) {
    const l = lines[j].slice(0, 2000).replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, '""').replace(/#.*$/, '');
    for (let k = 0; k < l.length; k++) {
      if ('([{'.includes(l[k])) depth++; else if (')]}'.includes(l[k])) depth--;
      else if (l[k] === ':' && depth === 0) {
        if (l.slice(k + 1).trim()) return /^\s*[rRuU]?""/.test(l.slice(k + 1)); // the body stands on the same line
        for (j++; j < lines.length && /^\s*(#.*)?$/.test(lines[j]); j++);
        return /^\s*[rRuU]?("""|'''|"|')/.test(lines[j] ?? '');
      }
    }
  }
  return false;
}
const back = (lines, i, skip) => { let j = i - 1; while (j >= 0 && skip.test(lines[j])) j--; return j; };
// Rust: the line above the attributes of an item. One attribute can go over several lines.
function aboveAttributes(lines, i) {
  let j = i - 1;
  while (j >= 0 && /\]\s*$/.test(lines[j]) && !/^\s*\/\//.test(lines[j])) {
    let k = j;
    while (k > 0 && j - k < 40 && !/^\s*#\[/.test(lines[k])) k--;
    if (!/^\s*#\[/.test(lines[k]) || /^\s*#\[doc\b/.test(lines[k])) break;
    j = k - 1;
  }
  return j;
}
const PUBLIC = {
  Python: [/^(?:async\s+def|def|class)\s+([A-Za-z]\w*)/, (lines, i) => pythonDoc(lines, i)],
  JavaScript: [/^export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|class|interface|type|const\s+enum|enum|const)\s+([A-Za-z_$][\w$]*)/, (lines, i) => docBlock(lines, back(lines, i, /^\s*(@\w.*)?$/))],
  Rust: [/^\s*pub\s+(?:(?:async|unsafe|const|extern\s+"[^"]*")\s+)*(?:fn|struct|enum|union|trait|type|const|static)\s+([A-Za-z_]\w*)/, (lines, i) => { const j = aboveAttributes(lines, i); return /^\s*(\/\/\/|#\[doc\b)/.test(lines[j] ?? '') || docBlock(lines, j); }],
  Go: [/^(?:func\s+(?:\((?:\w+\s+)?\*?[A-Z]\w*(?:\[[^\]]*\])?\)\s*)?|type\s+|var\s+|const\s+)([A-Z]\w*)/, (lines, i) => { const j = back(lines, i, /^\/\/(go:|nolint)/); return /^\/\//.test(lines[j] ?? '') || /\*\/\s*$/.test(lines[j] ?? ''); }],
};
PUBLIC.TypeScript = PUBLIC.JavaScript;

/** Every public name of the source, and whether it has the comment that its language uses for documentation. */
export function publicNames(source) {
  const out = [];
  for (const f of source) {
    const [name, documented] = PUBLIC[languageOf(f.path)] ?? [];
    if (!name) continue;
    const lines = f.text.split('\n');
    lines.forEach((l, i) => { const m = i < (f.testFrom ?? Infinity) && l.match(name); if (m) out.push({ f, i, name: m[1], documented: documented(lines, i) }); });
  }
  return out;
}
const undocumented = (source) => publicNames(source).filter((n) => !n.documented);

/** Source files without a test file of the same name. Rust keeps unit tests in the source file itself. */
export function untested(s) {
  const testStems = new Set(s.tests.map(stem));
  return s.source.filter((f) => !testStems.has(stem(f.path)) && !(extname(f.path) === '.rs' && f.text.includes('#[cfg(test)]')))
    .sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
}
export const SECRET = /(password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*["'][^"'\s]{8,}["']/i;
const call = /\beval\s*\(|\bos\.system\s*\(|shell\s*=\s*True|\.innerHTML\s*=|\bexec\s*\(\s*["'a-zA-Z_]/;
const afterChildProcess = (l) => l.includes('child_process') && /\bexec\s*\(/.test(l.slice(l.indexOf('child_process')));
export const DANGEROUS = { test: (l) => call.test(l) || afterChildProcess(l) };
export const MARKER = /\b(TODO|FIXME|HACK|XXX)\b/;

// Pure: scanned facts in, five dimension rows and the recommendations out.
export function analyze(s) {
  const rows = [];
  const recs = [];
  const add = (dim, finding, rec) => { rows.push({ dim, finding }); if (rec) recs.push(rec); };

  // Testing
  if (!s.source.length) add('Testing', s.others?.length ? `not checked: these checks read Python, TypeScript, JavaScript, Rust and Go, and this project has ${s.others.slice(0, 3).map(([e, n]) => `${n} ${e}`).join(', ')} file(s)` : 'nothing found: no source files to check');
  else {
    const without = untested(s);
    if (!without.length) add('Testing', `nothing found: all ${s.source.length} source files have a matching test file`);
    else add('Testing', `${without.length} of ${s.source.length} source files have no matching test file; largest: \`${without[0].path}\` (${without[0].lines} lines)`,
      `Add tests for \`${without[0].path}\` (${without[0].lines} lines, no matching test file).`);
  }

  // Documentation
  const undoc = undocumented(s.source);
  const docGaps = [];
  if (!s.hasReadme) docGaps.push('no README');
  if (!s.hasChangelog) docGaps.push('no CHANGELOG');
  if (undoc.length) docGaps.push(`${undoc.length} public definitions without a docstring, first ${loc(undoc[0].f, undoc[0].i)} \`${undoc[0].name}\``);
  if (!docGaps.length) add('Documentation', 'nothing found: README and CHANGELOG present; every public definition is documented');
  else add('Documentation', docGaps.join('; '),
    !s.hasReadme ? 'Add a README that says what the project does and how to install and run it.'
      : undoc.length ? `Document \`${undoc[0].name}\` at ${loc(undoc[0].f, undoc[0].i)}${undoc.length > 2 ? ` and the ${undoc.length - 1} other public definitions without one` : undoc.length === 2 ? ' and the 1 other public definition without one' : ''}.`
        : 'Add a CHANGELOG that records each release.');

  // Security
  const secrets = firstHits(s.source, SECRET);
  const dangerous = firstHits(s.source, DANGEROUS);
  const sec = [];
  if (s.envFiles.length) sec.push(`${s.envFiles.length} .env file(s) tracked: \`${s.envFiles[0]}\``);
  if (secrets.length) sec.push(`${secrets.length} possible hardcoded secret(s), first ${loc(secrets[0].f, secrets[0].i)}`);
  if (dangerous.length) sec.push(`${dangerous.length} eval/exec/shell call(s), first ${loc(dangerous[0].f, dangerous[0].i)}`);
  if (!sec.length) add('Security', 'nothing found: no tracked .env file, hardcoded secret pattern or eval/exec/shell call (dependency audit not run)');
  else add('Security', sec.join('; '),
    s.envFiles.length ? `Remove \`${s.envFiles[0]}\` from git and rotate any secret it held.`
      : secrets.length ? `Move the value at ${loc(secrets[0].f, secrets[0].i)} into the environment or a secret store.`
        : `Replace the call at ${loc(dangerous[0].f, dangerous[0].i)} with one that does not evaluate or shell out to its input.`);

  // Architecture
  const large = s.source.filter((f) => f.lines > LARGE_LINES).sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
  const todos = firstHits(s.source, MARKER);
  const arch = [];
  if (large.length) arch.push(`${large.length} source file(s) over ${LARGE_LINES} lines, largest \`${large[0].path}\` (${large[0].lines})`);
  if (todos.length) arch.push(`${todos.length} TODO/FIXME/HACK marker(s), first ${loc(todos[0].f, todos[0].i)}`);
  if (!arch.length) add('Architecture', `nothing found: no source file over ${LARGE_LINES} lines and no TODO/FIXME/HACK marker`);
  else add('Architecture', arch.join('; '),
    large.length ? `Split \`${large[0].path}\` (${large[0].lines} lines) into smaller modules.` : `Resolve or ticket the marker at ${loc(todos[0].f, todos[0].i)}.`);

  // Performance
  const debug = firstHits(s.source, /\bconsole\.log\s*\(|^\s*print\s*\(/);
  const perf = [];
  if (s.largeTracked.length) perf.push(`${s.largeTracked.length} tracked file(s) over 1 MB, first \`${s.largeTracked[0].path}\``);
  if (debug.length) perf.push(`${debug.length} console.log/print call(s) in source, first ${loc(debug[0].f, debug[0].i)}`);
  const depNote = s.deps === null ? 'dependency count unknown' : `${s.deps} runtime dependencies`;
  if (!perf.length) add('Performance', `nothing found: no tracked file over 1 MB and no console.log/print in source; ${depNote}`);
  else add('Performance', `${perf.join('; ')}; ${depNote}`,
    s.largeTracked.length ? `Move \`${s.largeTracked[0].path}\` out of git (Git LFS or a release asset).` : `Remove or gate the console.log/print call at ${loc(debug[0].f, debug[0].i)}.`);

  if (!recs.length) recs.push('No gaps found by these checks. Run `/nxtg-forge:test` to confirm the suite passes.');
  return { rows, recs };
}

const cell = (s) => String(s).replace(/\r?\n/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

// Pure: rows and recommendations in, the required block out.
export function render({ rows, recs }) {
  return [
    BEGIN,
    '## Gap analysis: computed checks',
    '| Dimension | Finding |',
    '|---|---|',
    ...rows.map((r) => `| ${r.dim} | ${cell(r.finding)} |`),
    '**Recommendations:**',
    ...recs.map((r, i) => `${i + 1}. ${r}`),
    END,
  ].join('\n');
}

async function main(argv) {
  const i = argv.indexOf('--project');
  const root = resolve(i >= 0 ? argv[i + 1] : (process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  process.stdout.write(`${render(analyze(scan(root)))}\n`);
  return 0;
}

const self = (() => { try { return realpathSync(process.argv[1] || ''); } catch { return ''; } })();
if (self && self === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, () => {
    process.stdout.write(`${BEGIN}\n◌ **Gap checks unavailable** — the check step failed\n${END}\n`);
  });
}
