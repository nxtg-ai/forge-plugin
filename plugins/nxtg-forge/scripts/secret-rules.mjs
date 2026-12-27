#!/usr/bin/env node
// Claude Code's own deny rules for secret files, for the user's settings. /nxtg-forge:init offers them.
//   node secret-rules.mjs show      the lines, what they do, what stops working, how to take them back. Writes nothing.
//   node secret-rules.mjs add       writes them, after the user has said yes
//   node secret-rules.mjs remove    takes them out again
// It only touches permissions.deny. It keeps a copy of the file from before. When anything is not as expected, it changes
// nothing and prints the lines for the user to paste.
import { closeSync, constants, existsSync, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = ['.env', '.env.local', '.env.production', '*.pem', '.ssh/**', '.aws/credentials'].map((f) => `Read(//**/${f})`);
const MAX = 4 * 1024 * 1024;
const ME = fileURLToPath(import.meta.url);
class Stop extends Error {}
const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
export const settingsPath = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude'), 'settings.json');

/** Is a user there who can have said yes? A run with -p, the SDK, or an unknown surface is none. */
export function userIsThere(env = process.env, tty = process.stdin.isTTY && process.stdout.isTTY) {
  if (env.CI) return false;
  return env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT ? ['cli', 'claude-vscode', 'claude-desktop'].includes(env.CLAUDE_CODE_ENTRYPOINT) : Boolean(tty);
}

/** The settings as they are: { text, data, mode }, or null when there is no file. Throws Stop when they cannot be changed safely. */
function read(path) {
  let st; try { st = lstatSync(path); } catch (e) { if (e.code === 'ENOENT') return null; throw new Stop(`it cannot be read (${e.code})`); }
  if (st.isSymbolicLink()) throw new Stop('it is a link');
  if (!st.isFile()) throw new Stop('it is not a regular file');
  if (st.nlink > 1) throw new Stop('it is the same file as another one (a hard link)');
  let fd, text, mode;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 0o600);
    const s = fstatSync(fd); mode = s.mode & 0o777;
    if (!s.isFile() || s.size > MAX) throw new Stop('it is too large');
    text = readFileSync(fd, 'utf8');
  } catch (e) { if (e instanceof Stop) throw e; throw new Stop(`it cannot be read (${e.code})`); } finally { if (fd !== undefined) closeSync(fd); }
  let data; try { data = JSON.parse(text); } catch { throw new Stop('it is not valid JSON'); }
  if (!plain(data)) throw new Stop('it does not hold settings');
  if (data.permissions !== undefined && !plain(data.permissions)) throw new Stop('its "permissions" are not as expected');
  if (data.permissions?.deny !== undefined && !(Array.isArray(data.permissions.deny) && data.permissions.deny.every((r) => typeof r === 'string'))) throw new Stop('its "permissions.deny" is not a list of rules');
  // Written again, it must be the same but for white space. A name that stands twice, for example, would be lost.
  if (text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (m) => (m[0] === '"' ? m : '')) !== JSON.stringify(data)) throw new Stop('it is written in a way that this script would not keep');
  return { text, data, mode };
}

/** Puts the text there in one step, or not at all. */
function replace(path, text, mode, before) {
  const tmp = `${path}.forge-${process.pid}`;
  try {
    const fd = openSync(tmp, 'wx', mode);
    try { fchmodSync(fd, mode); writeFileSync(fd, text); } finally { closeSync(fd); }
    if (before !== undefined && (read(path)?.text ?? null) !== before) throw new Stop('it was changed in the meantime');
    renameSync(tmp, path);
  } catch (e) { rmSync(tmp, { force: true }); if (e instanceof Stop) throw e; throw new Stop(`it cannot be written (${e.code ?? e.message})`); }
}
const write = (now, data) => {
  const indent = /\n([ \t]+)"/.exec(now?.text ?? '')?.[1] ?? '  ', eol = now?.text.includes('\r\n') ? '\r\n' : '\n';
  const text = JSON.stringify(data, null, indent).replaceAll('\n', eol);
  return !now || /\n\s*$/.test(now.text) ? text + eol : text;
};

const first = (path) => `${path}.before-forge-rules`;

export function add(path) {
  const now = read(path), deny = now?.data.permissions?.deny ?? [], more = RULES.filter((r) => !deny.includes(r));
  if (!more.length) return { added: [], copy: null };
  if (!now) { try { mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 }); } catch (e) { throw new Stop(`its folder cannot be made (${e.code})`); } }
  let copy = first(path);
  // Lines of an earlier run are still there: its copy says which ones the user had before, so it stays, and this one goes beside it.
  if (existsSync(copy)) { const had = read(copy)?.data.permissions?.deny ?? []; if (deny.some((r) => RULES.includes(r) && !had.includes(r))) copy += '-2'; }
  if (existsSync(copy)) read(copy);
  replace(copy, now?.text ?? '{}\n', now?.mode ?? 0o600); // no settings yet: an empty copy, so that a later run knows that no line was the user's
  const data = now?.data ?? {};
  replace(path, write(now, { ...data, permissions: { ...data.permissions, deny: [...deny, ...more] } }), now?.mode ?? 0o600, now?.text ?? null);
  return { added: more, copy: now ? copy : null };
}

export function remove(path) {
  const now = read(path), deny = now?.data.permissions?.deny ?? [];
  // A line that the user had before stays.
  let had = []; try { had = read(first(path))?.data.permissions?.deny ?? []; } catch { /* no usable copy: take all six */ }
  const gone = deny.filter((r) => RULES.includes(r) && !had.includes(r));
  if (!gone.length) return { removed: [] };
  const permissions = { ...now.data.permissions, deny: deny.filter((r) => !gone.includes(r)) };
  replace(path, write(now, { ...now.data, permissions }), now.mode, now.text);
  return { removed: gone };
}

const lines = () => RULES.map((r) => `  ${JSON.stringify(r)}`).join(',\n');
const back = `To take them back: open /permissions in Claude Code and delete the lines, or run\n  node ${JSON.stringify(ME)} remove`;
export const about = (path) => `These lines go into your own Claude Code settings (${path}), under "permissions" and "deny":

${lines()}

What they do: Claude Code itself then refuses to read or edit these files, also through a link, with its search tool and with
commands like cat. They hold in EVERY project of yours, not only in this one.

Two things stop working:
  - Claude can no longer edit a .env file for you.
  - Commands that name such a file, like "ls -la .env", are refused too.
"source .env" and programs that read their own .env still work, and .env.example stays open.

What stays open: a search over a whole folder in the shell (grep -r), and a script that opens the file itself.

${back}`;
const paste = (path, why) => `NOT CHANGED: ${path}: ${why}.\nTo set the rules yourself, add these lines to "permissions" > "deny" in that file:\n\n${lines()}`;

function main(what) {
  const path = settingsPath();
  if (what === 'show') {
    let state; try { const deny = read(path)?.data.permissions?.deny ?? []; const n = RULES.filter((r) => deny.includes(r)).length; state = n === RULES.length ? 'STATE: all there already. There is nothing to ask.' : `STATE: ${n} of ${RULES.length} there.`; } catch (e) { if (!(e instanceof Stop)) throw e; state = `STATE: this script cannot write there, because ${e.message}. Show the lines; the user can paste them.`; }
    console.log(`${about(path)}\n\n${state}`); return 0;
  }
  if (what !== 'add' && what !== 'remove') { console.error('Use: secret-rules.mjs show | add | remove'); return 2; }
  if (!userIsThere()) { console.log(paste(path, 'nobody is here to say yes')); return 3; }
  try {
    if (what === 'remove') { const { removed } = remove(path); console.log(removed.length ? `Taken out of ${path}:\n${removed.map((r) => `  ${r}`).join('\n')}` : 'None of the lines of Forge is there. Nothing was changed.'); return 0; }
    const { added, copy } = add(path);
    console.log(added.length ? `Added to ${path}:\n${added.map((r) => `  ${r}`).join('\n')}\n${copy ? `The file as it was: ${copy}\n` : ''}They hold in every new session. ${back}` : 'All lines are there already. Nothing was changed.');
    return 0;
  } catch (e) { if (!(e instanceof Stop)) throw e; console.log(what === 'add' ? paste(path, e.message) : `NOT CHANGED: ${path}: ${e.message}. Delete the lines yourself, or use /permissions.`); return 4; }
}
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(ME)) process.exitCode = main(process.argv[2]);
