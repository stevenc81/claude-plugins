// What one turn may read and write. The CLI builds the policy from its flags
// and writes it to control/policy.json. The gate reads it for every tool call.
// All paths in it are real paths.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ExecError, usageError } from "./errors.mjs";
import { AGENTS_NAMES, CONFIG_NAMES, commandEnv, wrapperPrefix } from "./sandbox.mjs";

/** True when `child` is `root` or lies inside it, by folder boundary. Both are absolute real paths. */
export const isInside = (child, root) => child === root || child.startsWith(root.endsWith("/") ? root : `${root}/`);

// macOS folders ignore letter case, and APFS reads more names as the same: `ſ`
// (U+017F) as `s`, so a folder `.agentſ` answers to `.agents`, and the
// ligature `ﬁ` (U+FB01) as `fi`, so `mcp_conﬁg.json` answers to
// `mcp_config.json` (checked on macOS 27.2). A pattern from anyCase matches
// any letter case, and `ſ` with the `u` flag, also on a volume that keeps
// letter cases apart. It misses `ﬁ`. So the check for agy config
// (findAgyConfig) also looks each name up on disk, where the file system's
// own matching decides. For the folder names, a scan of every code point found
// no other character than `ſ` that the file system reads as a part of them, so
// the pattern alone is enough for a path that does not exist yet.
const anyCase = (names) => new RegExp(`^(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`, "iu");
// The entries of an agy folder that can run code outside the sandbox.
const AGENTS_ENTRIES = ["hooks.json", "plugins", "plugins.json", "mcp_config.json", "sidecars"];
const AGENTS_NAME = anyCase(AGENTS_NAMES);
const CONFIG_NAME = anyCase(CONFIG_NAMES);
/** True for a config folder name: an agy folder, or `.gemini`, in any letter case (design, section 0). */
export const isConfigName = (name) => CONFIG_NAME.test(name);

// A path with one of these cannot go into the profile or a `--settings` rule: `"`, `\`, `(`, `)` and every control character.
const REFUSED_CHARS = /["\\()\p{Cc}]/u;

const missing = (err) => err.code === "ENOENT" || err.code === "ENOTDIR";

const DATA_VOLUME = "/System/Volumes/Data";

/**
 * The real path of `p`, in the one spelling that the plugin compares and
 * writes into the profile. The native call gives the letter case that is on
 * disk. macOS also shows the data volume at /System/Volumes/Data, and the
 * native call keeps that spelling: /System/Volumes/Data/Users/x and /Users/x
 * are one folder with two real paths. The long spelling is cut when the short
 * one is the same file. Throws when `p` does not exist.
 */
export function realPath(p) {
  const real = fs.realpathSync.native(p);
  if (!isInside(real, DATA_VOLUME)) return real;
  const short = real.slice(DATA_VOLUME.length) || "/";
  try {
    const [a, b] = [fs.statSync(real), fs.statSync(short)];
    if (a.dev === b.dev && a.ino === b.ino && fs.realpathSync.native(short) === short) return short;
  } catch {
    /* the short spelling is not there: the long one stays */
  }
  return real;
}

// The real path, or the path as given when it does not exist.
const canonical = (p) => {
  try {
    return realPath(p);
  } catch {
    return p;
  }
};

/**
 * A path from a flag, absolute. A relative path is joined to `cwd` as text,
 * so that the file system resolves it: `path.resolve` would drop a `..` before
 * the file system has followed a symlink in front of it, and so name another
 * place (design, section 3, "Flags").
 */
export const joinPath = (p, cwd = process.cwd()) => (path.isAbsolute(p) ? p : `${cwd}/${p}`);

/** The real path of a folder that a flag names. A usage error when it does not exist or is not a folder. */
export function realDir(dir, label, cwd = process.cwd()) {
  let real;
  try {
    real = realPath(joinPath(dir, cwd));
  } catch {
    throw usageError(`${label} not found: ${dir}`);
  }
  if (!fs.statSync(real).isDirectory()) throw usageError(`${label} is not a folder: ${dir}`);
  return real;
}

/** The parent of the real user temp folder. `$TMPDIR` can be unset or changed, so `getconf` is asked. */
export function userTempRoot(tempDir = spawnSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).stdout) {
  let parent = "";
  try {
    parent = path.dirname(realPath(String(tempDir ?? "").trim()));
  } catch {
    /* refused below */
  }
  if (!parent.startsWith("/private/var/folders/")) {
    throw usageError(`The user temp folder does not exist, or is not under /private/var/folders/: ${JSON.stringify(tempDir)}`);
  }
  return parent;
}

// The names that Codex keeps read-only at the top of each writable root (PROTECTED_METADATA_PATH_NAMES in its
// codex-rs/protocol/src/permissions.rs, read 2026-11-24). Its fourth name, `.agents`, is a config folder, closed at
// any depth by the profile and the gate.
const GUARDED_NAMES = [".git", ".codex", ".aws"];
// The most symlinks that one walk follows, as the system's own limit: more is a loop.
const MAX_LINKS = 32;

// The paths of the symlink `name` in the real folder `dir`: as named, and each entry of `dir` that is that link, by
// its name on disk. The profile and the gate find the link by either name; agy's deny rules need the name on disk.
function linkPaths(dir, name, { dev, ino }) {
  let same = [];
  try {
    same = fs.readdirSync(dir).filter((n) => {
      const s = lstat(path.join(dir, n));
      return s?.dev === dev && s?.ino === ino;
    });
  } catch {
    /* the name as given */
  }
  return [...new Set([name, ...same])].map((n) => path.join(dir, n));
}

/**
 * Follows `rel` from the real folder `from`, part by part, as the file system
 * does: a `..` goes up from the place that the parts before it reached, after
 * any symlink among them. Returns `links`, each symlink that it passed, also
 * those that a link's target passed, and `place`, the real path where it
 * leads, or `stop`, the first part that does not exist or cannot be looked up.
 * A loop of links ends the walk with neither.
 */
function follow(from, rel, links = [], hops = { count: 0 }) {
  let current = path.isAbsolute(rel) ? "/" : from;
  for (const part of rel.split("/").filter((s) => s !== "" && s !== ".")) {
    if (part === "..") {
      current = path.dirname(current);
      continue;
    }
    const next = path.join(current, part);
    const stat = lstat(next);
    if (!stat || stat === "unreadable") return { links, stop: next };
    let target;
    try {
      if (!stat.isSymbolicLink()) {
        current = realPath(next);
        continue;
      }
      target = fs.readlinkSync(next);
    } catch {
      return { links, stop: next };
    }
    if (++hops.count > MAX_LINKS) return { links };
    links.push(...linkPaths(current, part, stat));
    const reached = follow(current, target, links, hops);
    if (!reached.place) return reached;
    current = reached.place;
  }
  return { links, place: current };
}

/**
 * The guarded paths of the write roots (design, section 5, rule 5): each write
 * root's `.git`, `.codex` and `.aws` that exists when the turn starts, of any
 * file type, and the path in a `.git` pointer file (`gitdir: <path>`, as in a
 * worktree or a submodule; a relative path starts at the write root). Each is
 * followed as the file system does (follow), and its name, each symlink that
 * it passes and the place that it leads to are guarded: a job that replaced
 * such a link would change what the name means. A usage error when a `.git`
 * file cannot be read, or a walk stops at a missing part inside a write root:
 * a job could make that place. A path counts when it lies inside a write root
 * or holds one. A name that does not exist yet is not guarded: a job may run
 * `git init`.
 */
function guardedPaths(writeRoots) {
  const paths = [];
  const guard = (root, rel) => {
    const { links, place, stop } = follow(root, rel);
    if (stop && writeRoots.some((r) => isInside(stop, r))) {
      throw usageError(
        `${rel} in the write root ${root} leads to ${stop}, which does not exist or cannot be looked up. A job could make it, and so change ${rel}. Fix the path, or pick another write root.`
      );
    }
    paths.push(...links, ...(place ? [place] : []));
    return place;
  };
  for (const root of writeRoots) {
    for (const name of GUARDED_NAMES) {
      if (!lstat(path.join(root, name))) continue;
      const place = guard(root, name);
      const stat = place && lstat(place);
      if (name !== ".git" || !stat?.isFile?.()) continue;
      let text;
      try {
        text = fs.readFileSync(place, "utf8");
      } catch (err) {
        throw usageError(`The .git file ${place} of the write root ${root} cannot be read (${err.code}). Make it readable, or pick another write root.`);
      }
      // A pointer when the text starts with `gitdir:`, as git reads it.
      const pointer = text.startsWith("gitdir:") ? text.slice("gitdir:".length).trim() : "";
      if (pointer !== "") guard(root, pointer);
    }
  }
  return [...new Set(paths)].filter((p) => writeRoots.some((root) => isInside(p, root) || isInside(root, p)));
}

/**
 * The real folders of the flags (design, section 3, "Order of a call", step
 * 2): the project, the read roots and the write roots. `options` comes from
 * parseArgs. A usage error for a folder that is missing or is not a folder.
 */
export function findFolders({ project, mode, addDirs, readRoots }, cwd = process.cwd()) {
  const own = realDir(project ?? ".", "The -C folder", cwd);
  const writeRoots = mode === "read-only" ? [] : [...new Set([own, ...addDirs.map((d) => realDir(d, "The --add-dir folder", cwd))])];
  // Every write root is a read root too.
  return { mode, project: own, readRoots: [...new Set([own, ...readRoots.map((d) => realDir(d, "The --read-root folder", cwd)), ...writeRoots])], writeRoots };
}

const refuseChars = (paths) => {
  const bad = paths.find((p) => REFUSED_CHARS.test(p));
  if (bad !== undefined) throw usageError(`This path has a character that the sandbox profile cannot hold (", \\, ( , ) or a control character): ${JSON.stringify(bad)}`);
};

/**
 * The access of a turn: `folders` (findFolders) with the hidden folders, the
 * guarded paths and agyMcp, after the checks of design, section 4, "Paths",
 * and section 5, rules 2 and 5. `home` and `stateRoot` are real paths;
 * `stateRootAsWritten` is the state root's own path (openStateRoot). A usage
 * error for a path that cannot go into the profile or a `--settings` rule,
 * and for a write root that holds, is, or is inside a protected path: a later
 * deny rule does not protect a folder whose parent a command can rename.
 * Protected are the hidden folders, the plugin root, and the Node binary that
 * runs the hook outside the sandbox, by its path and by its real path.
 *
 * `agyMcp` is the folder where agy keeps a description of each MCP tool. The
 * file tools may read it. It is there only when it is a folder that is its own
 * real path: a link there could open another folder to the file tools.
 */
export function resolveAccess(folders, { home, stateRoot, stateRootAsWritten = stateRoot, pluginRoot, node = process.execPath, userTmp }) {
  // The state root and ~/.gemini, each by its real path and by its own path, as the Node binary below: a write
  // root that holds a symlink to one of them could replace the link, and a listing tool on a root that holds the
  // link would list its target. The home folder needs no check of its own: ~/.gemini holds it.
  const gemini = canonical(path.join(home, ".gemini"));
  const hidden = [...new Set([stateRoot, stateRootAsWritten, gemini, path.join(home, ".gemini")])];
  refuseChars([...folders.readRoots, ...hidden, userTmp]);
  for (const root of folders.writeRoots) {
    for (const folder of new Set([...hidden, pluginRoot, node, canonical(node)])) {
      if (isInside(root, folder) || isInside(folder, root)) {
        throw usageError(`The write root ${root} holds, is, or is inside the protected path ${folder}. Pick a write root apart from it, or use -s read-only.`);
      }
    }
  }
  const guarded = guardedPaths(folders.writeRoots);
  refuseChars(guarded);
  const agyMcp = path.join(gemini, "antigravity-cli", "mcp");
  let hasAgyMcp = false;
  try {
    hasAgyMcp = realPath(agyMcp) === agyMcp && fs.statSync(agyMcp).isDirectory();
  } catch {
    /* no such folder */
  }
  return { ...folders, hidden, guarded, ...(hasAgyMcp ? { agyMcp } : {}) };
}

/**
 * The policy of one turn in the run folder `runDir`: the contract between the
 * CLI and the gate. Each value of `env` goes into the command rule of
 * `settingsFor`, so it is checked as a path is: a usage error names the
 * variable (design, section 4, "Paths"). `home` is the real path of the
 * caller's home folder for a trusted run, and null for an untrusted one.
 */
export function policyFor(access, runDir, { search = false, home = null, env = commandEnv(path.join(runDir, "scratch"), process.env, undefined, home) } = {}) {
  const bad = Object.keys(env).find((name) => REFUSED_CHARS.test(env[name]));
  if (bad) {
    throw usageError(`The variable ${bad} has a character that the allow rule for commands cannot hold (", \\, ( , ) or a control character): ${JSON.stringify(env[bad])}. Change it, and run again.`);
  }
  return {
    ...access,
    files: path.join(runDir, "files"),
    scratch: path.join(runDir, "scratch"),
    profile: path.join(runDir, "control", "profile.sb"),
    env,
    search,
    log: path.join(runDir, "control", "gate.log")
  };
}

/**
 * The `--settings` value of the turn with `policy` (design, section 6,
 * "Settings"): Default mode, and exactly the rules that agy needs for the
 * calls that the gate allows; the list replaces the user's saved one. The
 * command rule is the whole wrapper in front of the command, so it names this
 * turn's profile: when a hook exits 0 and prints nothing, agy runs what its
 * own rules allow, and a rule for `sandbox-exec` alone let a command bring its
 * own profile (agy 1.5.16). `mcp(*)`: without it, agy refused `call_mcp_tool`
 * in a headless run. The `deny` rules are for that same case, when the gate
 * gives no answer: they keep `write_file` out of the guarded paths and out of
 * a config folder at the top of a write root. agy matches them by path, also
 * through a symlink, but not in another letter case (agy 1.5.16), so a config
 * folder that exists goes in by its name on disk.
 */
export function settingsFor(policy) {
  const allow = [`command(${wrapperPrefix(policy)})`, ...policy.writeRoots.map((root) => `write_file(${root})`), "mcp(*)"];
  const deny = [...policy.guarded, ...policy.writeRoots.flatMap((root) => CONFIG_NAMES.map((name) => canonical(path.join(root, name))))].map((p) => `write_file(${p})`);
  return { agentMode: "", permissions: { allow, ...(deny.length > 0 ? { deny } : {}) } };
}

// The `lstat` of a path, which follows no symlink at its end. null: nothing
// has that name. "unreadable": something may, and the caller counts it.
function lstat(p) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    return missing(err) ? null : "unreadable";
  }
}

// The names in a folder. A folder that does not exist has none, and neither
// has a plain file. A folder that cannot be read gives null, and so does a
// dangling symlink: the caller counts both as a hook.
function namesIn(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    return missing(err) && !(err.code === "ENOENT" && lstat(dir)) ? [] : null;
  }
}

// The paths in `dir` whose names are one of `names` in any letter case: those
// that the pattern finds in the folder's list of names, then those that a
// lookup of each name on disk finds. null when the folder cannot be read.
function entries(dir, names) {
  const list = namesIn(dir);
  if (list === null) return null;
  const pattern = anyCase(names);
  return [...new Set([...list.filter((n) => pattern.test(n)), ...names.filter((n) => lstat(path.join(dir, n)))])].map((n) => path.join(dir, n));
}

/**
 * The first file or folder that could make agy run code outside the sandbox,
 * or null (design, section 5, rule 4). It looks in each root, in each parent
 * of a root up to `/`, in each parent of the run folder, and in the user's
 * global agy config. What counts:
 * - A config folder that is a symlink, also an empty or a dangling one: a job
 *   could fill its target, which no rule protects.
 * - An agy folder that holds one of the five entries, of any file type.
 * - A `.gemini/config.json`: at a repository root, its
 *   `personal_customization_dir` makes agy load the `.agents` of another
 *   folder.
 * - A global hooks.json or plugins.json (which names plugin folders
 *   elsewhere); any global plugin, whatever it holds and whether it is
 *   enabled (a plugin can bring hooks, MCP servers and sidecars, so its files
 *   are not read); any global sidecar.
 * - ~/.gemini, its config folder, config/plugins, config/sidecars or
 *   config/mcp_config.json that is a symlink, wherever it points.
 * - A file or folder that cannot be read.
 * Each name is found by a pattern and by a lookup on disk (see anyCase). agy's
 * own built-in plugins (~/.gemini/antigravity-cli/builtin) are part of agy and
 * are not looked at.
 */
export function findAgyConfig({ roots, runDir, home }) {
  // A symlink counts, whatever it points to: a job could fill its target. So does a name that cannot be looked up.
  const isLink = (p) => {
    const stat = lstat(p);
    return stat === "unreadable" || Boolean(stat?.isSymbolicLink());
  };
  const parents = (dir) => (path.dirname(dir) === dir ? [dir] : [dir, ...parents(path.dirname(dir))]);
  for (const dir of new Set([...roots.flatMap(parents), ...parents(path.dirname(runDir))])) {
    const folders = entries(dir, CONFIG_NAMES);
    if (folders === null) return dir;
    for (const folder of folders) {
      if (isLink(folder)) return folder;
      const inside = entries(folder, AGENTS_NAME.test(path.basename(folder)) ? AGENTS_ENTRIES : ["config.json"]);
      if (inside === null) return folder;
      if (inside.length > 0) return inside[0];
    }
  }

  const config = path.join(home, ".gemini", "config");
  const [plugins, sidecars] = [path.join(config, "plugins"), path.join(config, "sidecars")];
  const link = [path.join(home, ".gemini"), config, plugins, sidecars, path.join(config, "mcp_config.json")].find(isLink);
  if (link) return link;
  const files = entries(config, ["hooks.json", "plugins.json"]);
  if (files === null) return config;
  if (files.length > 0) return files[0];
  for (const folder of [plugins, sidecars]) {
    const names = namesIn(folder);
    if (names === null) return folder;
    if (names.length > 0) return path.join(folder, names[0]);
  }
  return null;
}

/** Throws the `hooks` error when findAgyConfig finds something. No flag skips it. */
export function refuseAgyConfig(where) {
  const found = findAgyConfig(where);
  if (found) {
    throw new ExecError(
      "hooks",
      `agy could load hooks, plugins, sidecars or MCP config from ${found}, and they would run outside the sandbox. Remove or move it (a global plugin: \`agy plugin uninstall\`), or pick other folders.`
    );
  }
}
