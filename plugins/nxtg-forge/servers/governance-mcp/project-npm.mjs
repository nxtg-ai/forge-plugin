// How our own code runs npm for the open project. The project may come from someone else, and npm takes settings from
// its .npmrc: a registry, a proxy, and values that npm fills in from the environment (${NAME}) and sends there. So npm
// runs on a copy of the dependency lists in a private folder, where only the user's own npm settings count.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnTied } from "./child.mjs";
import { MAX_BYTES, readProjectFile } from "./project-files.mjs";
import { npmEnv, toolEnv } from "./project-git.mjs";

const LOCKS = ["package-lock.json", "npm-shrinkwrap.json"]; // npm prefers the second when both are there
const LOCK_MAX = 4 * MAX_BYTES;
const KEPT = ["name", "version", "dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "peerDependenciesMeta", "overrides", "workspaces"];
const json = (path) => { try { return JSON.parse(readProjectFile(path)); } catch { return null; } };
const notRun = (r) => r.error?.code || (r.status === 127 ? "ENOENT" : null);
export const hasLock = (appRoot) => LOCKS.some((f) => existsSync(join(appRoot, f)));

/**
 * Run `npm <args>` on a copy of the project's package.json and lockfile. Returns { raw, reason }: npm's output, or why
 * it was not run. When the project names its own registry it is not run: its package names may be private, and the
 * user's registry is not the one they belong to.
 * `prepare` may change the copied package.json.
 */
export function npmOnCopy(appRoot, args, { prepare = (pkg) => pkg, timeout = 30000 } = {}) {
  let dir = null;
  try {
    let npmrc = "";
    if (existsSync(join(appRoot, ".npmrc"))) npmrc = readProjectFile(join(appRoot, ".npmrc"));
    // Not \s* at the start: it goes on over line ends, so a file of empty lines would be read again from each of them.
    if (/^[^\S\r\n\u2028\u2029]*["']?(@[^=\s]*:)?registry["']?\s*(=|$)/im.test(npmrc)) {
      return { raw: null, reason: `the project's .npmrc names its own registry; run npm ${args[0]} yourself if you trust it` };
    }
    // npm also reads the settings of a workspace that it finds in a folder above.
    for (let d = tmpdir(); ; d = dirname(d)) {
      if (json(join(d, "package.json"))?.workspaces) return { raw: null, reason: `the temporary folder is inside an npm workspace (${d})` };
      if (dirname(d) === d) break;
    }
    dir = mkdtempSync(join(tmpdir(), "forge-audit-"));
    for (const lock of LOCKS) if (existsSync(join(appRoot, lock))) writeFileSync(join(dir, lock), readProjectFile(join(appRoot, lock), LOCK_MAX));
    const pkg = json(join(appRoot, "package.json")) || {};
    writeFileSync(join(dir, "package.json"), JSON.stringify(prepare(Object.fromEntries(KEPT.filter((k) => k in pkg).map((k) => [k, pkg[k]])))));
    // npm exits non-zero when it has findings: its output counts, not its status.
    const r = spawnTied("npm", [...args, "--ignore-scripts", "--no-update-notifier"], { cwd: dir, env: npmEnv(), encoding: "utf8", timeout, maxBuffer: LOCK_MAX, stdio: ["ignore", "pipe", "ignore"] });
    if (notRun(r)) return { raw: null, reason: `npm could not run (${notRun(r)})` };
    return { raw: r.stdout.trim(), reason: null };
  } catch (err) {
    return { raw: null, reason: `could not prepare it (${err.code || err.message})` };
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

/** `npm ls` reads the installed tree, so it runs in the project: without the check for a newer npm it sends no request. */
export function npmList(appRoot, args) {
  const r = spawnTied("npm", ["ls", ...args, "--no-update-notifier", "--offline"], { cwd: appRoot, env: toolEnv(), encoding: "utf8", timeout: 60000, maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  return notRun(r) ? { raw: null, reason: `npm could not run (${notRun(r)})` } : { raw: r.stdout.trim(), reason: null };
}

/** What `npm outdated` says, with the locked version as the current one: the copy has nothing installed. */
export function npmOutdated(appRoot) {
  // npm leaves a development or optional package out when it is not installed, and in the copy nothing is.
  // An optional range counts over a normal one, as in npm. A package that is only a peer is listed when it is locked.
  let only = {};
  const prepare = ({ name, dependencies, devDependencies, optionalDependencies, peerDependencies }) => {
    const own = { ...devDependencies, ...dependencies, ...optionalDependencies };
    only = Object.fromEntries(Object.entries(peerDependencies ?? {}).filter(([k]) => !(k in own)));
    return { name, dependencies: { ...only, ...own } };
  };
  const { raw, reason } = npmOnCopy(appRoot, ["outdated", "--json"], { prepare, timeout: 60000 });
  if (reason) return { raw, reason };
  let all; try { all = JSON.parse(raw || "{}"); } catch { return { raw: null, reason: "npm gave no answer (no network?)" }; }
  if (all.error) return { raw: null, reason: `npm: ${all.error.summary || all.error.code}` };
  const lock = LOCKS.map((f) => { try { return JSON.parse(readProjectFile(join(appRoot, f), LOCK_MAX)); } catch { return null; } }).filter(Boolean).pop();
  const rows = Object.entries(all).map(([name, v]) => {
    const one = Array.isArray(v) ? v[0] : v;
    return { name, current: lock?.packages?.[`node_modules/${name}`]?.version ?? null, wanted: one.wanted, latest: one.latest };
  }).filter((r) => r.current !== r.latest && (r.current !== null || !(r.name in only)));
  return { raw: JSON.stringify(rows, null, 2), reason: null };
}
