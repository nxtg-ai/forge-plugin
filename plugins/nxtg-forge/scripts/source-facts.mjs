#!/usr/bin/env node
// What does the source of this project look like, in each of its languages? One answer for the commands, so that none of
// them has to search for *.ts in src/. It only reads files, and it prints places (file and line), never the text there.
//   node source-facts.mjs [files] [docs] [types] [prints] [markers] [danger]      (no topic: all of them)
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DANGEROUS, LARGE_LINES, MARKER, SECRET, firstHits, languageOf, publicNames, scan, untested } from './gap-report.mjs';

const SHOWN = 20;
const COMMENT = { TypeScript: 'JSDoc', JavaScript: 'JSDoc', Python: 'docstring', Rust: '///', Go: 'godoc comment' };
const TYPES = {
  TypeScript: [['as any', /\bas any\b/], ['as unknown', /\bas unknown\b/], ['@ts-ignore and the like', /@ts-(ignore|expect-error|nocheck)\b/]],
  Python: [['type: ignore', /#\s*type:\s*ignore/]],
  Rust: [['unsafe', /\bunsafe\s*(\{|fn\b|impl\b)/]],
  Go: [['unsafe.Pointer', /\bunsafe\.Pointer\b/]],
};
const js = /\bconsole\.(log|warn|error|debug|info)\s*\(/;
const PRINTS = { TypeScript: js, JavaScript: js, Python: /(^|[\s;:])print\s*\(|\bbreakpoint\s*\(|\bpdb\.set_trace\b/, Rust: /\b(e?println|e?print|dbg)!\s*[([{]/, Go: /\bfmt\.Print(f|ln)?\s*\(/ };
const IMPORT = { TypeScript: /^import\b/, JavaScript: /^import\b|\brequire\s*\(/, Python: /^(import|from)\s/, Rust: /^(pub\s+)?use\s/, Go: /^\s+([\w.]+\s+)?"[^"]+"$|^import\s+"/ };

// A file can have any name, a line break included. None of them may write a line of its own here.
const name = (p) => p.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const list = (items, line) => [...items.slice(0, SHOWN).map((x) => `    ${line(x)}`), ...(items.length > SHOWN ? [`    and ${items.length - SHOWN} more`] : [])];
const place = (h) => `${name(h.f.path)}:${h.i + 1}`;
const counted = (title, hits) => [`  ${title}: ${hits.length}`, ...list(hits, place)];
const percent = (n, of) => (of ? `${Math.floor((n / of) * 100)}%` : 'no public names');

const TOPICS = {
  files(s, langs) {
    const large = s.source.filter((f) => f.lines > LARGE_LINES).sort((a, b) => b.lines - a.lines);
    const imports = (f) => f.text.split('\n').filter((l) => IMPORT[languageOf(f.path)].test(l)).length;
    const busy = s.source.map((f) => ({ f, n: imports(f) })).filter((x) => x.n > 10).sort((a, b) => b.n - a.n);
    const bare = untested(s);
    return ['FILES',
      ...langs.map((l) => { const of = s.source.filter((f) => languageOf(f.path) === l); return `  ${l}: ${of.length} source files, ${of.reduce((n, f) => n + f.lines, 0)} lines`; }),
      `  test files: ${s.tests.length}`,
      `  source files without a test file of the same name: ${bare.length} of ${s.source.length}`, ...list(bare, (f) => `${name(f.path)} (${f.lines} lines)`),
      `  over ${LARGE_LINES} lines: ${large.length}`, ...list(large, (f) => `${name(f.path)} (${f.lines} lines)`),
      `  with more than 10 imports: ${busy.length}`, ...list(busy, (x) => `${name(x.f.path)} (${x.n})`)];
  },
  docs(s, langs) {
    const all = publicNames(s.source), bare = all.filter((n) => !n.documented);
    const some = new Set(all.filter((n) => n.documented).map((n) => n.f.path));
    const files = [...new Set(bare.map((n) => n.f.path))].filter((p) => !some.has(p));
    return ['DOCS',
      ...langs.map((l) => { const of = all.filter((n) => languageOf(n.f.path) === l), ok = of.filter((n) => n.documented).length; return `  ${l}: ${ok} of ${of.length} public names have a ${COMMENT[l]} (${percent(ok, of.length)})`; }),
      `  all: ${all.length - bare.length} of ${all.length} (${percent(all.length - bare.length, all.length)})`,
      `  without one: ${bare.length}`, ...list(bare, (n) => `${place(n)} ${n.name}`),
      `  files where no public name has one: ${files.length}`, ...list(files, name)];
  },
  types(s, langs) {
    return ['TYPES', ...langs.flatMap((l) => (TYPES[l] ?? []).flatMap(([what, re]) => counted(`${l}, ${what}`, firstHits(s.source.filter((f) => languageOf(f.path) === l), re)))),
      ...(langs.some((l) => TYPES[l]) ? [] : ['  not measured: no language here with something to look for'])];
  },
  prints: (s, langs) => ['PRINTS   (a command-line program prints on purpose: look before you call one a leftover)', ...langs.flatMap((l) => counted(l, firstHits(s.source.filter((f) => languageOf(f.path) === l), PRINTS[l])))],
  markers: (s) => ['MARKERS', ...counted('TODO, FIXME, HACK, XXX', firstHits(s.source, MARKER))],
  danger: (s) => ['DANGER   (the text of a line is not shown here: it can be a secret)', ...counted('possible secrets in the source', firstHits(s.source, SECRET)), ...counted('eval, exec, shell or innerHTML', firstHits(s.source, DANGEROUS))],
};

/** The facts on these topics as text. */
export function sourceFacts(root, topics = []) {
  const unknown = topics.filter((t) => !Object.hasOwn(TOPICS, t));
  if (unknown.length) return `No such topic: ${name(unknown.join(', '))}. There are: ${Object.keys(TOPICS).join(', ')}.`;
  const s = scan(root), langs = [...new Set(s.source.map((f) => languageOf(f.path)))].sort();
  const others = s.others.length ? `NOT LOOKED AT: ${s.others.map(([e, n]) => `${n} ${e}`).join(', ')}. Forge reads TypeScript, JavaScript, Python, Rust and Go. Say "not measured" for the rest, not 0.` : null;
  if (!langs.length) return others ?? 'No source files were found here.';
  return [...(topics.length ? topics : Object.keys(TOPICS)).map((t) => TOPICS[t](s, langs).join('\n')), ...(others ? [others] : [])].join('\n\n');
}

const self = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (self && self === realpathSync(fileURLToPath(import.meta.url))) console.log(sourceFacts(process.env.CLAUDE_PROJECT_DIR || process.cwd(), process.argv.slice(2)));
