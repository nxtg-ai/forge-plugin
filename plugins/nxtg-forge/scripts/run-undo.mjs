#!/usr/bin/env node
// Drops everything that one run of /nxtg-forge:feature made, in one step, and nothing that was there before.
//   begin        before the run writes anything: keeps every file of the project that git does not ignore, byte for byte
//   end <id>     after the run: notes how it left the files
//   show         what undo would do. Changes nothing.
//   undo         puts back the files that the run changed or deleted, and deletes those it made. A file that was changed
//                again after the run stays as it is, and is named. "undo --all" is for a run that never came to its end.
// The picture lies in the project's .git folder, readable for the user alone, so it is no part of the project and is never
// pushed. Only the last run is kept, and hooks/scripts/pre-task.sh removes it after 7 days. It is not git's own machinery: that would change line ends, or start a filter that the project's settings name.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GIT_ARGS, toolEnv } from '../servers/governance-mcp/project-git.mjs';

const MAX_BYTES = 1024 ** 3, MAX_FILES = 50000;
class Stop extends Error {}
const git = (cwd, ...args) => { const r = spawnSync('git', [...GIT_ARGS, ...args], { cwd, env: toolEnv(), maxBuffer: 512 * 1024 * 1024, timeout: 60000 }); return r.status === 0 ? r.stdout : null; };
const line = (b) => b?.toString('utf8').replace(/\n$/, '') ?? '';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const stat = (f) => { try { return lstatSync(f); } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(e.code)) return null; throw e; } };
const list = (names, n = 30) => names.slice(0, n).map((f) => `  ${JSON.stringify(f).slice(1, -1)}`).join('\n') + (names.length > n ? `\n  and ${names.length - n} more` : '');

function place(cwd) {
  const top = line(git(cwd, 'rev-parse', '--show-toplevel')), dir = line(git(cwd, 'rev-parse', '--absolute-git-dir'));
  if (!top || !dir) throw new Stop('This project is not in git, so Forge cannot keep a picture of it. This run cannot be undone in one step: make a copy of the folder first, or run "git init".');
  return { top: realpathSync(top), store: join(dir, 'forge-undo') };
}

/** The picture is read, and the copy of what goes is written, only in real folders: a link in a .git that came with the project could lead anywhere. */
function real(store) {
  for (const d of [store, join(store, 'files')]) if (!stat(d)?.isDirectory()) throw new Stop('The picture from before the run is damaged, so Forge does not use it.');
}

/** The project as it is now: files, folders, and what is staged. With `keep`, the content of each file goes there. */
function look(top, keep) {
  const ls = (...args) => { const b = git(top, 'ls-files', '-z', ...args); if (!b) throw new Stop('git could not list the files of this project, so Forge cannot keep a picture of it. This run cannot be undone in one step.'); return b; };
  const names = (...args) => ls(...args).toString('latin1').split('\0').filter(Boolean);
  // Nothing is looked at through a folder that is a link: it may lead out of the project.
  const real = new Map(), plainFolder = (rel) => { if (rel === '.' || rel === '') return true; if (!real.has(rel)) real.set(rel, plainFolder(dirname(rel)) && Boolean(stat(join(top, rel))?.isDirectory())); return real.get(rel); };
  const out = { head: line(git(top, 'rev-parse', '--verify', '-q', 'HEAD')), staged: sha(ls('-s')), files: {}, dirs: [], ignored: [], skipped: [], bytes: 0 };
  const text = (raw) => { const b = Buffer.from(raw, 'latin1'), s = b.toString('utf8'); return Buffer.from(s).equals(b) ? s : null; };
  out.ignored = names('--others', '--ignored', '--exclude-standard', '--directory').map((n) => text(n) ?? n).sort();
  const all = [...new Set(names('--cached', '--others', '--exclude-standard'))];
  if (all.length > MAX_FILES) throw new Stop(`This project has more than ${MAX_FILES} files, too many for a picture. This run cannot be undone in one step: commit first.`);
  for (const raw of all) {
    const name = text(raw); if (name === null) { out.skipped.push(raw); continue; } // a name that is not UTF-8
    const f = join(top, name), st = plainFolder(dirname(name)) ? stat(f) : null; if (!st) continue;
    if (st.isSymbolicLink()) out.files[name] = { link: readlinkSync(f) };
    else if (st.isFile()) {
      out.bytes += st.size; if (out.bytes > MAX_BYTES) throw new Stop('The files of this project are larger than 1 GB together, too much for a picture. This run cannot be undone in one step: commit first.');
      const data = readFileSync(f), id = sha(data); out.files[name] = { sha: id, mode: st.mode & 0o7777 };
      if (keep && !existsSync(join(keep, id))) writeFileSync(join(keep, id), data, { mode: 0o600 });
    } else out.skipped.push(name); // a repository inside this one
  }
  const closed = new Set(out.ignored.filter((n) => n.endsWith('/')).map((n) => n.slice(0, -1)));
  const walk = (rel) => { for (const e of readdirSync(join(top, rel), { withFileTypes: true })) { const n = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory() && e.name !== '.git' && !closed.has(n) && !existsSync(join(top, n, '.git'))) { out.dirs.push(n); walk(n); } } };
  walk('');
  return out;
}
const same = (a, b) => (!a && !b) || Boolean(a && b && a.sha === b.sha && a.mode === b.mode && a.link === b.link);
const changed = (a, b) => [...new Set([...Object.keys(a.files), ...Object.keys(b.files)])].filter((n) => !same(a.files[n], b.files[n])).sort();
// The folder .git can come with a project from someone else, so what stands in a picture is looked at before it is used.
const fine = (n) => n !== '' && !n.startsWith('/') && !n.includes('\0') && n.split('/').every((x) => x !== '' && x !== '.' && x !== '..' && x.toLowerCase() !== '.git');
const load = (f) => {
  let d; try { d = JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
  const ok = typeof d?.id === 'string' && typeof d.head === 'string' && [d.dirs, d.ignored].every(Array.isArray) && d.dirs.every((n) => typeof n === 'string' && fine(n)) && d.files && typeof d.files === 'object'
    && Object.entries(d.files).every(([n, v]) => fine(n) && (typeof v.link === 'string' || (/^[0-9a-f]{64}$/.test(v.sha) && Number.isInteger(v.mode))));
  if (!ok) throw new Stop('The picture from before the run is damaged, so Forge does not use it.');
  return d;
};
const save = (f, data) => { rmSync(`${f}.new`, { force: true }); writeFileSync(`${f}.new`, JSON.stringify(data), { mode: 0o600, flag: 'wx' }); renameSync(`${f}.new`, f); };

export function begin(cwd) {
  const { top, store } = place(cwd), next = `${store}.new`;
  rmSync(next, { recursive: true, force: true }); mkdirSync(join(next, 'files'), { recursive: true, mode: 0o700 });
  try {
    const now = look(top, join(next, 'files')), index = line(git(top, 'rev-parse', '--path-format=absolute', '--git-path', 'index'));
    if (index && existsSync(index)) copyFileSync(index, join(next, 'index'));
    const id = randomBytes(4).toString('hex'); save(join(next, 'before.json'), { id, ...now });
    rmSync(store, { recursive: true, force: true }); renameSync(next, store);
    return { id, count: Object.keys(now.files).length, bytes: now.bytes, skipped: now.skipped };
  } catch (e) { rmSync(next, { recursive: true, force: true }); throw e; }
}

export function end(cwd, id) {
  const { top, store } = place(cwd), before = load(join(store, 'before.json'));
  if (!before || before.id !== id) throw new Stop('There is no picture from before this run, so it cannot be undone in one step.');
  const now = look(top); save(join(store, 'after.json'), { id, ...now });
  return changed(before, now);
}

/** What undo would do. `after` is how the run left the files; for a run that never ended it is how they are now. */
function plan(cwd, all) {
  const { top, store } = place(cwd); if (!stat(store)) throw new Stop('There is no run to undo here.');
  real(store); const before = load(join(store, 'before.json'));
  if (!before) throw new Stop('There is no run to undo here.');
  const now = look(top), after = load(join(store, 'after.json'));
  if (!after && !all) throw new Stop(`The last run never came to its end, so Forge cannot tell its changes from yours. Since it began, these files changed:\n${list(changed(before, now)) || '  none'}\nTo put all of them back as they were before the run, use "undo --all".`);
  const end = after ?? now, back = [], kept = [];
  for (const n of changed(before, end)) if (same(now.files[n], end.files[n])) back.push(n); else if (!same(now.files[n], before.files[n])) kept.push(n);
  // A file cannot come back where something of the user stands now: a folder with a file in it, or a file in place of the folder.
  const stays = new Set([...Object.keys(now.files), ...now.ignored.map((n) => n.replace(/\/$/, ''))]); for (const n of back) stays.delete(n);
  const above = (n) => n.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/')), full = new Set([...stays].flatMap(above));
  for (const n of [...back]) if (before.files[n] && (full.has(n) || above(n).some((d) => stays.has(d)))) { back.splice(back.indexOf(n), 1); kept.push(n); }
  return { top, store, before, end, now, back, kept, ignored: now.ignored.filter((n) => !before.ignored.includes(n)), moved: now.head !== before.head };
}

export function undo(cwd, all = false) {
  const p = plan(cwd, all), { top, store, before, now } = p, away = join(store, `undone-${randomBytes(4).toString('hex')}`);
  // First a copy of everything that goes, so that a wrong undo costs nothing.
  mkdirSync(away, { mode: 0o700 }); // a new folder each time; it fails when something is there
  const failed = [], attempt = (n, f) => { try { f(); } catch (e) { if (e instanceof Stop) throw e; failed.push(`${n} (${e.code ?? e.message})`); } };
  for (const n of p.back) if (now.files[n]?.sha) { mkdirSync(join(away, dirname(n)), { recursive: true }); copyFileSync(join(top, n), join(away, n)); }
  const kept = (id) => { const f = join(store, 'files', id), data = stat(f)?.isFile() ? readFileSync(f) : null; if (!data || sha(data) !== id) throw new Error('its picture is damaged'); return data; };
  for (const n of p.back) if (before.files[n]?.sha) try { kept(before.files[n].sha); } catch { throw new Stop('The picture from before the run is damaged, so Forge does not use it. Nothing was changed.'); }
  const gone = [...p.back].reverse();
  for (const n of gone) if (now.files[n]) attempt(n, () => unlinkSync(join(top, n)));
  // The folders that the run made, when nothing is left in them.
  const had = new Set(before.dirs);
  for (const d of [...now.dirs].sort().reverse()) if (!had.has(d)) try { rmdirSync(join(top, d)); } catch { /* something is in it, or it is gone */ }
  for (const n of p.back) {
    const was = before.files[n], f = join(top, n); if (!was) continue;
    attempt(n, () => {
    mkdirSync(dirname(f), { recursive: true });
    if (!(realpathSync(dirname(f)) + sep).startsWith(top + sep)) throw new Stop(`${n} would now lie outside the project; it was not put back. The picture is in ${store}.`);
    if (was.link !== undefined) { symlinkSync(was.link, f); return; }
    const tmp = `${f}.forge-${randomBytes(4).toString('hex')}`; writeFileSync(tmp, kept(was.sha), { flag: 'wx', mode: 0o600 }); chmodSync(tmp, was.mode); renameSync(tmp, f);
    });
  }
  for (const d of before.dirs) if (!stat(join(top, d))) mkdirSync(join(top, d), { recursive: true });
  // What was staged: put back only when the run changed it, nobody did since, and no commit came in between.
  let staged = 'same';
  if (p.end.staged !== before.staged) {
    const index = line(git(top, 'rev-parse', '--path-format=absolute', '--git-path', 'index')), copy = join(store, 'index');
    if (!p.moved && now.staged === p.end.staged && index) { if (stat(copy)?.isFile()) { copyFileSync(copy, `${index}.forge`); renameSync(`${index}.forge`, index); } else rmSync(index, { force: true }); staged = 'back'; } else staged = 'left';
  }
  if (!failed.length) { rmSync(join(store, 'before.json')); rmSync(join(store, 'after.json'), { force: true }); } // else it can be tried again
  return { ...p, away, staged, failed };
}

const rest = (p) => [
  p.kept.length ? `Changed again after the run, or something of yours stands there now, so left as they are:\n${list(p.kept)}` : '',
  p.ignored.length ? `New since the run began, but git ignores them, so they stay (for example built files):\n${list(p.ignored)}` : '',
  p.moved ? `There are new commits since the run began. They stay. Before the run the last one was ${p.before.head || 'none'}.` : '',
].filter(Boolean).join('\n');

function main([what, arg], cwd = process.cwd()) {
  try {
    if (what === 'begin') { const r = begin(cwd); console.log(`RUN ${r.id}: a picture of ${r.count} files is kept (${(r.bytes / 1024 / 1024).toFixed(1)} MB in the .git folder, until the next run, 7 days at most).${r.skipped.length ? `\nNot in it (a repository of its own, or a name Forge cannot read):\n${list(r.skipped)}` : ''}`); return 0; }
    if (what === 'end') { const c = end(cwd, arg); console.log(`This run changed ${c.length} file${c.length === 1 ? '' : 's'}${c.length ? `:\n${list(c)}` : '.'}\nTo drop all of it in one step: /nxtg-forge:restore last-run`); return 0; }
    if (what === 'show') { const p = plan(cwd, arg === '--all'); console.log([`Undo would put back or delete ${p.back.length} files:`, list(p.back), rest(p)].filter(Boolean).join('\n')); return 0; }
    if (what === 'undo') {
      const p = undo(cwd, arg === '--all');
      console.log([p.failed.length ? `NOT ALL UNDONE. These could not be put back; when the cause is gone, run it again:\n${list(p.failed)}` : `Undone: ${p.back.length} files are as they were before the run.`, list(p.back), p.staged === 'left' ? 'What is staged in git was changed since, so it stays as it is.' : '', rest(p), p.back.length ? `A copy of what was dropped: ${p.away}` : ''].filter(Boolean).join('\n')); return 0;
    }
    console.error('Use: run-undo.mjs begin | end <id> | show [--all] | undo [--all]'); return 2;
  } catch (e) { if (!(e instanceof Stop)) throw e; console.log(e.message); return 3; }
}
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
