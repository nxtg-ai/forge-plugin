#!/usr/bin/env node
// Which tests does this project have, and how do they run? One answer for the commands and the agents, so that none of
// them has to assume a language. It only looks at files; it runs nothing of the project.
//   node project-tests.mjs [folder]
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProjectFile } from '../servers/governance-mcp/project-files.mjs';
import { detectTestCommand } from './forge-task.mjs';
import { listFiles } from './gap-report.mjs';
import { PROJECT_FILES, pythonTests, unittestCommand } from './python-tests.mjs';

const PYTHON = ['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'pytest.ini', 'conftest.py', 'tox.ini'];
// The root of a project with modules can have a settings file and no build file.
const GRADLE_SETTINGS = ['settings.gradle', 'settings.gradle.kts'], GRADLE = ['build.gradle', 'build.gradle.kts', ...GRADLE_SETTINGS];
const PHPUNIT = ['phpunit.xml', 'phpunit.xml.dist', 'phpunit.dist.xml'];
const SHOWN = 6;
const detect = (dir) => { try { return detectTestCommand(dir); } catch { return null; } };
const PYTEST = [['.venv', 'bin', 'pytest'], ['.venv', 'Scripts', 'pytest.exe']];
// A small Python project can have no file of the list above, only its tests.
const hasPythonTests = (dir) => pythonTests(listFiles(dir)).some((t) => t.ours);
/** A requirements.txt can also be there for the documentation only: is there a Python test in this folder, or a setting for pytest? */
export const isPythonTested = (dir) => hasPythonTests(dir) || detect(dir) === 'python3 -m pytest -q';
const text = (p) => { try { return readProjectFile(p); } catch { return ''; } };

/** What one folder has: a list, because a folder can hold a Python service and its web page. */
export function kinds(dir) {
  const has = (...p) => existsSync(join(dir, ...p));
  const out = [];
  if (has('package.json')) {
    let pkg = {}; try { pkg = JSON.parse(text(join(dir, 'package.json'))) ?? {}; } catch { /* then only what is installed counts */ }
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const ts = has('tsconfig.json') || 'typescript' in deps;
    const k = { language: ts ? 'TypeScript' : 'JavaScript', place: `beside the source as name.test.${ts ? 'ts' : 'js'}, or where the project has its tests` };
    const bin = (n) => `node_modules/.bin/${n}`;
    const runner = ['vitest', 'jest'].find((n) => has('node_modules', '.bin', n));
    const wanted = ['vitest', 'jest'].find((n) => n in deps);
    if (runner === 'vitest') Object.assign(k, { all: `${bin('vitest')} run`, one: `${bin('vitest')} run "<pattern>"`, coverage: `${bin('vitest')} run --coverage`, watch: bin('vitest') });
    else if (runner === 'jest') Object.assign(k, { all: bin('jest'), one: `${bin('jest')} "<pattern>"`, coverage: `${bin('jest')} --coverage`, watch: `${bin('jest')} --watch` });
    else if (wanted) k.missing = `${wanted} is in package.json but not installed. Install the project's packages first. Do not fetch it with npx.`;
    else if (detect(dir) === 'npm test') Object.assign(k, { all: 'npm test', one: 'npm test -- "<pattern>"   (if its runner takes a pattern)' });
    else k.missing = 'package.json has no test script, and neither Vitest nor Jest is installed.';
    if (ts) k.types = has('node_modules', '.bin', 'tsc') ? `${bin('tsc')} --noEmit` : 'not checked: tsc is not installed. Do not fetch it with npx.';
    out.push(k);
  }
  if (has('Cargo.toml')) out.push({ language: 'Rust', all: 'cargo test', one: 'cargo test "<pattern>"', coverage: 'cargo llvm-cov   (when cargo-llvm-cov is installed)', types: 'cargo check --all-targets', place: 'unit tests in a #[cfg(test)] module of the source file, integration tests in tests/' });
  if (has('go.mod')) out.push({ language: 'Go', all: 'go test ./...', one: 'go test ./... -run "<pattern>"', coverage: 'go test ./... -cover', types: 'go vet ./...', place: 'beside the source as name_test.go' });
  if (has('pom.xml')) out.push({ language: 'Java', all: 'mvn test', one: `mvn test -Dtest="<pattern>"${/<modules>/.test(text(join(dir, 'pom.xml'))) ? ' -Dsurefire.failIfNoSpecifiedTests=false   (this project has modules: without the flag, each module that has no such test fails. With it a wrong name passes too, so look for "Tests run:")' : ''}`, types: 'mvn test-compile', place: 'src/test/java, in the package of the class, as NameTest.java' });
  if (GRADLE.some((f) => has(f))) {
    const run = has('gradlew') ? './gradlew' : 'gradle', one = 'test --tests "<pattern>"';
    // The comment that "gradle init" writes has the word include in it too.
    const modules = GRADLE_SETTINGS.some((f) => /\binclude\b/.test(text(join(dir, f)).replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/.*/g, '')));
    out.push({ language: 'Java or Kotlin', all: `${run} test`, one: modules ? `${run} :<module>:${one}   (this project has modules: name the one with the test)` : `${run} ${one}`, types: `${run} testClasses`, place: 'src/test/java or src/test/kotlin, in the package of the class, as NameTest' });
  }
  if (has('composer.json')) {
    let pkg = {}; try { pkg = JSON.parse(text(join(dir, 'composer.json'))) ?? {}; } catch { /* then only what is installed counts */ }
    // Without a settings file PHPUnit has no folder to look in, and only prints its help.
    const phpunit = 'vendor/bin/phpunit', where = PHPUNIT.some((f) => has(f)) ? '' : ' tests';
    const k = { language: 'PHP', place: 'tests/NameTest.php, or where the project has its tests' };
    if (has('vendor', 'bin', 'phpunit')) out.push({ ...k, all: `${phpunit}${where}`, one: `${phpunit} --filter "<pattern>"${where}` });
    else if ('phpunit/phpunit' in { ...pkg.require, ...pkg['require-dev'] }) out.push({ ...k, missing: "phpunit is in composer.json but not installed. Install the project's packages first." });
  }
  // A Gemfile names RSpec with a line gem "rspec" or gem "rspec-...", not in a comment; the lock file has rspec-core.
  if (/^[ \t]*gem[ \t]+(["'])rspec(?:-[\w.-]+)?\1/m.test(text(join(dir, 'Gemfile'))) || /^[ \t]*rspec-core\b/m.test(text(join(dir, 'Gemfile.lock')))) {
    out.push({ language: 'Ruby', all: 'bundle exec rspec', one: 'bundle exec rspec -e "<pattern>"   (a name; for one file: bundle exec rspec spec/name_spec.rb)', place: 'spec/name_spec.rb, or where the project has its tests' });
  }
  const py = PYTHON.some((f) => has(f)) || PYTEST.some((p) => has(...p)) || (!out.some((k) => k.all || k.missing.includes('not installed.')) && hasPythonTests(dir));
  if (py) {
    const run = has('.venv', 'bin', 'python') ? '.venv/bin/python' : 'python3', conf = text(join(dir, 'pyproject.toml')) + text(join(dir, 'setup.cfg'));
    const k = { language: 'Python', place: 'tests/test_name.py, or where the project has its tests' };
    const c = commandOfPython(dir);
    if (c === 'unittest') { const files = listFiles(dir); Object.assign(k, { all: unittestCommand(files, run) ?? `${run} -m unittest`, one: unittestCommand(files, run, ' -k "<pattern>"') ?? `${run} -m unittest -k "<pattern>"` }); }
    else { const all = `${run}${c}`; Object.assign(k, { all, one: `${all} -k "<pattern>"`, coverage: `${all} --cov   (when pytest-cov is installed)` }); }
    if (/^\s*\[(tool\.)?mypy/m.test(conf) || has('mypy.ini')) k.types = `${run} -m mypy .`;
    else if (/^\s*\[tool\.(based)?pyright/m.test(conf) || has('pyrightconfig.json')) k.types = 'pyright';
    out.push(k);
  }
  if (!out.length && detect(dir) === 'make test') out.push({ language: 'by the Makefile', all: 'make test' });
  return out;
}
// The task engine takes unittest when there are test files, no word of pytest, and no plain test functions that an
// installed pytest can run. Say the same thing here: 'unittest', or the pytest command without its python.
function commandOfPython(dir) {
  const c = detect(dir), pytest = / -m pytest -q.*$/.exec(c ?? '')?.[0];
  return pytest ?? (c?.startsWith('python3 -m unittest') && !/pytest/.test(text(join(dir, 'pyproject.toml')) + text(join(dir, 'requirements.txt')) + text(join(dir, 'tox.ini'))) ? 'unittest' : ' -m pytest -q');
}

/** The project folder, and the folders below it with a language that no folder above them has. */
export function projectTests(root) {
  const found = kinds(root).map((k) => ({ folder: '.', ...k }));
  const files = listFiles(root);
  const below = [...new Set(files.filter((f) => f.includes('/') && PROJECT_FILES.has(basename(f)) && !/(^|\/)(tests?|__tests__|fixtures?|testdata|examples?|vendor)\//.test(f)).map(dirname))].sort();
  // React Native and Flutter make an android/ folder for each app. Without a test in it, its command would only mislead.
  const madeByTool = (f) => /(^|\/)android(\/|$)/.test(f) && !files.some((t) => t.startsWith(`${f}/`) && /\/src\/(?!androidTest)(test|\w+Test)\//.test(t));
  const js = (l) => l.replace('TypeScript', 'JavaScript');
  const above = (at, f) => at === '.' || f.startsWith(`${at}/`);
  // The tests of a workspace run from its root, so a part of it counts only for a language that is not there yet.
  for (const f of below) for (const k of kinds(join(root, f))) if (!(k.language === 'Java or Kotlin' && madeByTool(f)) && !found.some((h) => h.all && above(h.folder, f) && js(h.language) === js(k.language))) found.push({ folder: f, ...k });
  return found.some((k) => k.all) ? found.filter((k) => k.all || k.folder === '.' || k.missing?.includes('not installed.')) : found;
}

// A folder can have any name, a line break included. None of them may write a line of its own.
const odd = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/g;
export const folderName = (f) => JSON.stringify(f).replace(odd, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function render(found) {
  if (!found.length) return 'No tests that Forge knows how to run were found here.\nForge knows Vitest, Jest and other npm test scripts, pytest and unittest, cargo test, go test, Maven, Gradle, PHPUnit, RSpec, and a test target in a Makefile.\nTell the user this in one line and ask for the test command. Do not guess one.';
  const bytes = (c) => [...Buffer.from(c)].map((b) => `\\${b.toString(8).padStart(3, '0')}`).join(''); // \012, which bash 3.2 knows too
  const name = folderName;
  const quote = (f) => (/^[\w./-]+$/.test(f) ? f : f.search(odd) >= 0 ? `$'${f.replace(/[\\']/g, '\\$&').replace(odd, bytes)}'` : `'${f.replaceAll("'", "'\\''")}'`);
  return found.slice(0, SHOWN).map((k) => [
    `${k.language}${k.folder === '.' ? '' : `, in the folder ${name(k.folder)}: run its commands there (cd ${quote(k.folder)})`}`,
    ...[['all tests', k.all], ['one file or name', k.one], ['with coverage', k.coverage], ['watch', k.watch], ['type check', k.types ?? 'none set up'], ['new tests go', k.place]].filter(([n, v]) => v && (k.all || n !== 'type check' || k.types)).map(([n, v]) => `  ${(n + ':').padEnd(18)}${v}`),
    ...(k.missing ? [`  no test command:  ${k.missing}`] : []),
  ].join('\n')).join('\n\n') + (found.length > SHOWN ? `\n\nand in ${found.length - SHOWN} more folders: ${found.slice(SHOWN).map((k) => name(k.folder)).join(', ')}` : '');
}

const self = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (self && self === realpathSync(fileURLToPath(import.meta.url))) console.log(render(projectTests(resolve(process.argv[2] ?? '.'))));
