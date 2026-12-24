// How our own code runs git in the open project. The project may come from someone else, and git starts programs
// that the config of the repository it runs in names. A clone cannot bring that config; an archive, a copied folder
// or a bare repository inside a clone can. The rule: git that our code starts by itself never starts a program that
// only the project's config names. What the user's own global config says still counts.
// The bash twin is git() and git_status_program() in hooks/scripts/lib.sh.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

/**
 * Options in front of every git command: no file monitor, no hooks, no signature check, no bare repository that git
 * found by itself, and no write to the index (which would fire a hook). Given with -c, which every git version reads.
 * The empty core.fsmonitor is off in every version ("false" was a program name before git 2.36). A monitor that the
 * user set up is off here as well: it only makes git faster.
 */
export const GIT_ARGS = ["--no-optional-locks", "-c", "core.fsmonitor=", "-c", "core.hooksPath=/dev/null", "-c", "log.showSignature=false", "-c", "safe.bareRepository=explicit"];
/** The same, as the start of a shell command. */
export const GIT = `git ${GIT_ARGS.join(" ")}`;

const KEEP = /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TMP|TEMP|TZ|LANG|LANGUAGE|LC_\w+|XDG_\w+|LD_LIBRARY_PATH|DYLD_\w+|SYSTEMROOT|GIT_CONFIG_\w+|GIT_EXEC_PATH|GIT_DIR|GIT_WORK_TREE|GIT_CEILING_DIRECTORIES|GIT_DISCOVERY_ACROSS_FILESYSTEM)$/i;
/**
 * PATH without its relative entries: through one of them a program in the project would be found as git or npm. With
 * nothing left it is the usual system folders, because an empty PATH means the current folder.
 */
export const absolutePath = (path = "") => path.split(delimiter).filter((d) => isAbsolute(d)).join(delimiter) || "/usr/local/bin:/usr/bin:/bin";
const pick = (env, test) => Object.fromEntries(Object.entries(env).filter(([k]) => test(k)).map(([k, v]) => [k, k.toUpperCase() === "PATH" ? absolutePath(v) : v]));

/** The environment for git and the text tools: only what they need. git may not fetch, so a missing object stays missing. */
export function toolEnv(env = process.env) {
  return { ...pick(env, (k) => KEEP.test(k)), GIT_ALLOW_PROTOCOL: "none", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" };
}

/** The environment for npm: what npm and Node read, and the names that the user's own .npmrc refers to. */
export function npmEnv(env = process.env) {
  let own = "";
  const file = Object.entries(env).find(([k]) => k.toLowerCase() === "npm_config_userconfig")?.[1] || join(env.HOME || homedir(), ".npmrc");
  try { own = readFileSync(file, "utf8"); } catch { /* none */ }
  const named = new Set([...own.matchAll(/\$\{([^}?]+)\??\}/g)].map((m) => m[1]));
  const npm = /^(npm_config_\w+|npm_token|node_(extra_ca_certs|options)|ssl_cert_\w+|(https?|all|no)_proxy|nvm_\w+|volta_\w+|asdf_\w+|mise_\w+|fnm_\w+|corepack_\w+)$/i;
  return pick(env, (k) => KEEP.test(k) || npm.test(k) || named.has(k));
}

/**
 * The setting of the project's own git config that would make `git status` or `git diff` start a program, or null.
 * Those are the filters, which git runs on changed files; they cannot be switched off without naming each one.
 * A filter that the user's global or system config names the same way is the user's. Reading the config starts nothing.
 * git status also looks into submodules, so their configs are read too.
 */
export function statusProgram(dir, depth = 0) {
  const run = (...args) => {
    const r = spawnSync("git", [...GIT_ARGS, "-C", dir, ...args], { encoding: "utf8", env: toolEnv(), timeout: 10000, maxBuffer: 256 * 1024 * 1024 });
    return r.status === 0 ? r.stdout : "";
  };
  const git = (...args) => run("config", ...args);
  for (const scope of ["--local", "--worktree"]) {
    const found = git(scope, "--includes", "-z", "--get-regexp", "^(filter\\..*\\.(clean|process)|lfs\\.extension\\..*\\.(clean|smudge))$");
    for (const entry of found.split("\0").filter(Boolean)) {
      const at = entry.indexOf("\n");
      const key = at < 0 ? entry : entry.slice(0, at);
      const value = at < 0 ? null : entry.slice(at + 1);
      if (value === "") continue; // an empty value switches the filter off
      if (value !== null && ["--global", "--system"].some((s) => git(s, "--includes", "-z", "--get-all", key).split("\0").slice(0, -1).includes(value))) continue;
      return key;
    }
  }
  const top = run("rev-parse", "--show-toplevel").replace(/\n$/, "");
  if (!top) return null;
  for (const entry of run("ls-files", "-s", "-z", "--full-name", "--", ":/").split("\0")) {
    if (!entry.startsWith("160000 ")) continue;
    const sub = join(top, entry.slice(entry.indexOf("\t") + 1));
    if (!existsSync(join(sub, ".git"))) continue;
    if (depth >= 5) return "submodules more than 5 deep";
    const key = statusProgram(sub, depth + 1);
    if (key) return key;
  }
  return null;
}

/** Why git status is not run in `dir`, or null when it can be. */
export function statusBlocked(dir) {
  const key = statusProgram(dir);
  return key ? `this project's git settings start a program (${key})` : null;
}
