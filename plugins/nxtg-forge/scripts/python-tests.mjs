// Where are the Python tests of a project, and which unittest command finds them? unittest looks for test*.py and goes
// only into folders with an __init__.py, so `python3 -m unittest` finds nothing in a tests/ folder without one.
import { basename, dirname } from 'node:path';

export const PROJECT_FILES = new Set(['package.json', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'pytest.ini', 'tox.ini']);
const isTest = (f) => /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(f);

/** The Python tests, and which of them are this project's own: not in a folder with a project file of its own, not test data. */
export function pythonTests(files) {
  const own = files.filter((f) => f.includes('/') && PROJECT_FILES.has(basename(f))).map((f) => `${dirname(f)}/`);
  return files.filter(isTest).map((file) => ({ file, ours: !/(^|\/)(__tests__|fixtures?|testdata|examples?|vendor)\//.test(file) && !own.some((o) => file.startsWith(o)) }));
}

/** The folders from which unittest finds the tests, each with its pattern. */
export function unittestPlaces(files) {
  const all = new Set(files), places = new Map();
  for (const { file, ours } of pythonTests(files)) {
    let dir = dirname(file);
    while (dir !== '.' && all.has(`${dir}/__init__.py`)) dir = dirname(dir);
    const pattern = basename(file).startsWith('test') ? 'test*.py' : '*_test.py';
    if (ours || dir === '.') places.set(`${dir}\n${pattern}`, { dir, pattern });
  }
  return [...places.keys()].sort().map((k) => places.get(k));
}

/**
 * The command that finds them all, or null. It goes to a shell, and a project can come from someone else, so a folder
 * name with anything but letters, digits, spaces and a few signs gives no command.
 */
export function unittestCommand(files, python = 'python3', more = '') {
  const places = unittestPlaces(files);
  if (!places.length || places.some(({ dir }) => !/^[\p{L}\p{N}_.@][\p{L}\p{N}_.@+/ -]*$/u.test(dir))) return null;
  return places.map(({ dir, pattern }) => {
    const from = dir === '.' ? '' : ` -s ${dir.includes(' ') ? `'${dir}'` : dir}`, named = pattern === 'test*.py' ? '' : ` -p '${pattern}'`;
    return `${python} -m unittest${from || named ? ` discover${from}${named}` : ''}${more}`;
  }).join(more ? '; ' : ' && ');
}
