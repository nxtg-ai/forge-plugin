#!/usr/bin/env node
// Claude Code's own deny rules for secret files, for the user's settings. /nxtg-forge:init offers them.
//   show       the lines, what they do, what stops working, how to take them back, and the question to ask. Writes nothing.
//   answered   a hook of /nxtg-forge:init starts it after a question (AskUserQuestion). It writes the lines when that was our
//              question and the user's answer is our yes. Claude has no command that writes them.
//   add, remove   for the user, in a terminal of their own
// It only touches permissions.deny. It keeps a copy of the file from before. When anything is not as expected, it changes
// nothing and prints the lines for the user to paste. One limit: a program that saves the settings in the moment between the
// last look at the file and the rename loses what it saved. The time between the two is kept as short as it can be.
import { closeSync, constants, existsSync, fchmodSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = ['.env', '.env.local', '.env.production', '*.pem', '.ssh/**', '.aws/credentials'].map((f) => `Read(//**/${f})`);
export const QUESTION = 'Add these six lines to your Claude Code settings? They hold in all your projects. Claude can then no longer edit a .env file for you, and commands that name such a file are refused.';
export const NO = 'No, leave my settings as they are', YES = 'Yes, add them';
const MAX = 4 * 1024 * 1024;
const ME = fileURLToPath(import.meta.url);
class Stop extends Error {}
const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
export const settingsPath = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude'), 'settings.json');

/** Is a user there who can have answered? A run with -p, the SDK, or an unknown surface is none. */
const userIsThere = (env) => !env.CI && ['cli', 'claude-vscode', 'claude-desktop'].includes(env.CLAUDE_CODE_ENTRYPOINT);
/** The user's own terminal, not a command that Claude runs. */
const ownTerminal = (env) => !env.CI && !env.CLAUDECODE && !env.CLAUDE_CODE_ENTRYPOINT && Boolean(process.stdin.isTTY && process.stdout.isTTY);

/** Is this what the hook gets when the user has answered our question, word for word, with our yes? */
export function saidYes(input) {
  const q = input?.tool_input?.questions, labels = q?.[0]?.options?.map?.((o) => o?.label);
  return input?.hook_event_name === 'PostToolUse' && input.tool_name === 'AskUserQuestion' && Array.isArray(q) && q.length === 1 && q[0].question === QUESTION
    && !q[0].multiSelect && labels?.length === 2 && labels.includes(NO) && labels.includes(YES) && input.tool_response?.answers?.[QUESTION] === YES;
}

/** The settings as they are: { raw, text, data, mode }, or null when there is no file. Throws Stop when they cannot be changed safely. */
function read(path) {
  // Opened once and never through a link; what is looked at below is the open file itself.
  let fd, raw, mode;
  try { fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 0o600); } catch (e) { if (e.code === 'ENOENT') return null; throw new Stop(['ELOOP', 'EMLINK'].includes(e.code) ? 'it is a link' : `it cannot be read (${e.code})`); }
  try {
    const s = fstatSync(fd); mode = s.mode & 0o7777;
    if (!s.isFile()) throw new Stop('it is not a regular file');
    if (s.nlink > 1) throw new Stop('it is the same file as another one (a hard link)');
    if (process.getuid && s.uid !== process.getuid()) throw new Stop('it belongs to another user');
    if (s.size > MAX) throw new Stop('it is too large');
    raw = readFileSync(fd);
  } catch (e) { if (e instanceof Stop) throw e; throw new Stop(`it cannot be read (${e.code})`); } finally { closeSync(fd); }
  const text = raw.toString('utf8');
  if (!Buffer.from(text).equals(raw)) throw new Stop('it is not valid UTF-8');
  if (/\r(?!\n)/.test(text)) throw new Stop('it has unusual line ends');
  let data, again; try { data = JSON.parse(text); again = JSON.stringify(data); } catch { throw new Stop('it is not valid JSON, or nested too deep'); }
  if (!plain(data)) throw new Stop('it does not hold settings');
  if (data.permissions !== undefined && !plain(data.permissions)) throw new Stop('its "permissions" are not as expected');
  if (data.permissions?.deny !== undefined && !(Array.isArray(data.permissions.deny) && data.permissions.deny.every((r) => typeof r === 'string'))) throw new Stop('its "permissions.deny" is not a list of rules');
  // Written again, it must be the same but for white space. A name that stands twice, for example, would be lost.
  if (text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (m) => (m[0] === '"' ? m : '')) !== again) throw new Stop('it is written in a way that this script would not keep');
  return { raw, text, data, mode };
}

/** Puts the text there in one step, or not at all. `like` is the file whose access rights the new one gets, lists and attributes included. */
function replace(path, text, mode, before, like) {
  const tmp = `${path}.forge-${randomBytes(6).toString('hex')}`; let fd;
  try {
    fd = openSync(tmp, 'wx', 0o600); // stays open: cp fills the same file, and its text is then replaced through this one
    if (like) for (const how of ['-a', '-p']) if (spawnSync('/bin/cp', [how, '--', like, tmp], { stdio: 'ignore', timeout: 10000 }).status === 0) break;
    try { ftruncateSync(fd, 0); writeFileSync(fd, text); if ((fstatSync(fd).mode & 0o7777) !== mode) fchmodSync(fd, mode); } finally { closeSync(fd); }
    if (before !== undefined && (read(path)?.text ?? null) !== before) throw new Stop('it was changed in the meantime');
    renameSync(tmp, path);
  } catch (e) { if (fd !== undefined) rmSync(tmp, { force: true }); if (e instanceof Stop) throw e; throw new Stop(`it cannot be written (${e.code ?? e.message})`); }
}
const write = (now, data) => {
  const indent = /\n([ \t]+)"/.exec(now?.text ?? '')?.[1] ?? '  ', eol = now?.text.includes('\r\n') ? '\r\n' : '\n';
  const text = JSON.stringify(data, null, indent).replaceAll('\n', eol);
  const all = !now || /\n\s*$/.test(now.text) ? text + eol : text;
  if (Buffer.byteLength(all) > MAX) throw new Stop('it would become too large');
  return all;
};

const first = (path) => `${path}.before-forge-rules`;
const there = (f) => Boolean(lstatSync(f, { throwIfNoEntry: false })); // a link that leads nowhere is there too
const earlier = (path, copy = first(path)) => { try { return read(copy); } catch (e) { throw new Stop(`the copy from before (${copy}) cannot be used: ${e.message}`); } };

export function add(path) {
  const now = read(path), deny = now?.data.permissions?.deny ?? [], more = RULES.filter((r) => !deny.includes(r));
  if (!more.length) return { added: [], copy: null };
  const data = now?.data ?? {}, text = write(now, { ...data, permissions: { ...data.permissions, deny: [...deny, ...more] } });
  if (!now) { try { mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 }); } catch (e) { throw new Stop(`its folder cannot be made (${e.code})`); } }
  let copy = first(path);
  // Lines of an earlier run are still there: its copy says which ones the user had before, so it stays, and this one goes beside it.
  if (there(copy)) { const had = earlier(path)?.data.permissions?.deny ?? []; if (deny.some((r) => RULES.includes(r) && !had.includes(r))) copy += '-2'; }
  if (there(copy)) earlier(path, copy);
  replace(copy, now?.raw ?? '{}\n', now?.mode ?? 0o600, undefined, now ? path : undefined); // no settings yet: an empty copy, so that a later run knows that no line was the user's
  replace(path, text, now?.mode ?? 0o600, now?.text ?? null, now ? path : undefined);
  return { added: more, copy: now ? copy : null };
}

export function remove(path) {
  const now = read(path), deny = now?.data.permissions?.deny ?? [];
  if (!deny.some((r) => RULES.includes(r))) return { removed: [] };
  // A line that the user had before stays. Only the copy knows which ones those are.
  const before = earlier(path); if (!before) throw new Stop(`the copy from before (${first(path)}) is not there, so this script cannot tell which lines were yours`);
  const had = before.data.permissions?.deny ?? [], gone = deny.filter((r) => RULES.includes(r) && !had.includes(r));
  if (!gone.length) return { removed: [] };
  const permissions = { ...now.data.permissions, deny: deny.filter((r) => !gone.includes(r)) };
  replace(path, write(now, { ...now.data, permissions }), now.mode, now.text, path);
  // This copy has done its work. Left under its name, it would later take a line that the user adds for one of Forge's.
  try { renameSync(first(path), `${first(path)}-old`); } catch (e) { throw new Stop(`the lines are taken out, but the old copy ${first(path)} could not be renamed (${e.code}); delete it`); }
  return { removed: gone };
}

const lines = () => RULES.map((r) => `  ${JSON.stringify(r)}`).join(',\n');
const back = `To take them back: open /permissions in Claude Code and delete them, or run this in a terminal of your own:\n  node ${JSON.stringify(ME)} remove`;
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

const added = (path) => {
  const r = add(path);
  return r.added.length ? `Added to ${path}:\n${r.added.map((x) => `  ${x}`).join('\n')}\n${r.copy ? `The file as it was: ${r.copy}\n` : ''}They hold in every new session. ${back}` : 'All lines are there already. Nothing was changed.';
};
function state(path) {
  try {
    const deny = read(path)?.data.permissions?.deny ?? [], n = RULES.filter((r) => deny.includes(r)).length;
    if (n === RULES.length) return 'STATE: all there already. There is nothing to ask.';
    return `STATE: ${n} of ${RULES.length} there.${n ? ' What is there already stays yours; only the rest is added.' : ''}\nQUESTION: ${QUESTION}\nOPTION: ${NO}\nOPTION: ${YES}`;
  } catch (e) { if (!(e instanceof Stop)) throw e; return `STATE: this script cannot write there, because ${e.message}. There is nothing to ask; the user can paste the lines.`; }
}

function main(what, env = process.env) {
  const path = settingsPath(env);
  if (what === 'show') { console.log(`${about(path)}\n\n${state(path)}`); return 0; }
  if (what === 'answered') {
    let input; try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { return 0; }
    if (!saidYes(input)) return 0;
    let said; try { said = userIsThere(env) ? added(path) : paste(path, 'nobody is here to say yes'); } catch (e) { if (!(e instanceof Stop)) throw e; said = paste(path, e.message); }
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `Forge, about the lines for secret files. Show this to the user:\n${said}` } }));
    return 0;
  }
  if (what !== 'add' && what !== 'remove') { console.error('Use: secret-rules.mjs show | add | remove'); return 2; }
  if (!ownTerminal(env)) { console.log(what === 'add' ? paste(path, 'this command is for the user, in a terminal of their own') : `NOT CHANGED: ${path}: this command is for the user, in a terminal of their own. Or open /permissions in Claude Code and delete the lines.`); return 3; }
  try {
    if (what === 'add') { console.log(added(path)); return 0; }
    const { removed } = remove(path); console.log(removed.length ? `Taken out of ${path}:\n${removed.map((r) => `  ${r}`).join('\n')}` : 'No line of Forge is there. Nothing was changed.'); return 0;
  } catch (e) { if (!(e instanceof Stop)) throw e; console.log(what === 'add' ? paste(path, e.message) : `NOT CHANGED: ${path}: ${e.message}. Open /permissions in Claude Code and delete the lines there.`); return 4; }
}
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(ME)) process.exitCode = main(process.argv[2]);
