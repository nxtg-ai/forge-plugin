// Commands that our own code starts and waits for. A time limit of Node ends only the process it started: in a
// pipeline the greps go on, and when the server itself is stopped nothing ends at all. So each command gets a process
// group of its own and a watcher in it. The group ends when the time is up or when the server is gone.
import { spawnSync } from "node:child_process";

// $1 is the number of seconds after which the watcher ends the group by itself, $2... the command. On a machine without
// sleep there is no watcher. Before the watcher is ended, the shell's own stderr is closed: bash 3.2 (macOS) can print a
// line about the ended watcher, "Terminated: 15", which would stand in the output of the command.
const TIED = `me=$$; parent=$PPID; left=$1; shift
(while [ "$left" -gt 0 ] && kill -0 "$parent"; do sleep 1 || exit; left=$((left - 1)); done; kill -9 -"$me") </dev/null >/dev/null 2>&1 &
watcher=$!
"$@"
rc=$?
exec 2>/dev/null
kill "$watcher"
exit "$rc"`;

/** spawnSync(file, args) whose processes never outlive it. A program that is not there gives status 127. */
export function spawnTied(file, args, opts = {}) {
  if (process.platform === "win32") return spawnSync(file, args, opts);
  const seconds = Math.ceil((opts.timeout || 60000) / 1000) + 5;
  const r = spawnSync("/bin/sh", ["-c", TIED, "sh", String(seconds), file, ...args], { ...opts, detached: true, killSignal: "SIGKILL" });
  if (r.error && r.pid) try { process.kill(-r.pid, "SIGKILL"); } catch { /* all gone */ }
  return r;
}
