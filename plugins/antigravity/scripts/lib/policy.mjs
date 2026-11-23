// What one turn may read and write. The CLI builds the policy from its flags
// and writes it to control/policy.json. The gate reads it for every tool call.
// All paths in it are real paths.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ExecError, usageError } from "./errors.mjs";
import { commandEnv, hasSandbox } from "./sandbox.mjs";

/** True when `child` is `root` or lies inside it, by folder boundary. Both are absolute real paths. */
export const isInside = (child, root) => child === root || child.startsWith(root.endsWith("/") ? root : `${root}/`);

// The four folder names of agy's customization guide, and the entries in them
// that can run code outside the sandbox. macOS folders ignore letter case, and
// APFS reads more names as the same: `ſ` (U+017F) as `s`, so a folder
// `.agentſ` answers to `.agents`, and the ligature `ﬁ` (U+FB01) as `fi`, so
// `mcp_conﬁg.json` answers to `mcp_config.json` (checked on macOS 27.2). The
// patterns match any letter case, and `ſ` with the `u` flag, also on a volume
// that keeps letter cases apart. They miss `ﬁ`. So the check for agy config
// (findAgyConfig) also looks each name up on disk, where the file system's
// own matching decides. For the folder names, a scan of every code point
// found no other character than `ſ` that the file system reads as a part of
// them, so the pattern alone is enough for a path that does not exist yet.
const AGENTS_NAMES = [".agents", ".agent", "_agents", "_agent"];
const AGENTS_ENTRIES = ["hooks.json", "plugins", "plugins.json", "mcp_config.json", "sidecars"];
const AGENTS_NAME = /^[._]agents?$/iu;
const AGENTS_ENTRY = /^(hooks\.json|plugins|plugins\.json|mcp_config\.json|sidecars)$/iu;
export const isAgentsName = (name) => AGENTS_NAME.test(name);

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
  if (real !== DATA_VOLUME && !real.startsWith(`${DATA_VOLUME}/`)) return real;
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
 * The real path of a folder that a flag names. A relative path is joined to
 * `cwd` as text: `path.resolve` would drop a `..` before the file system has
 * followed a symlink in front of it, and so name another folder.
 */
export function realDir(dir, label, cwd = process.cwd()) {
  let real;
  try {
    real = realPath(path.isAbsolute(dir) ? dir : `${cwd}/${dir}`);
  } catch {
    throw usageError(`${label} not found: ${dir}`);
  }
  if (!fs.statSync(real).isDirectory()) throw usageError(`${label} is not a folder: ${dir}`);
  return real;
}

/** The parent of the real user temp folder. `$TMPDIR` can be unset or changed, so `getconf` is asked. */
export function userTempRoot(tempDir = spawnSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).stdout) {
  const parent = path.dirname(canonical(String(tempDir ?? "").trim()));
  if (!parent.startsWith("/private/var/folders/")) {
    throw usageError(`The user temp folder is not under /private/var/folders/: ${JSON.stringify(tempDir)}`);
  }
  return parent;
}

/**
 * The roots of a turn, from the flags. `options` comes from parseArgs. `home`
 * and `stateRoot` are real paths; `stateRootAsWritten` is the state root's own
 * path (openStateRoot). The same checks run in every mode. Throws a
 * usage error for a folder that is missing and a path that cannot go into the
 * profile. In the sandbox modes, it also throws for a write root that holds,
 * is, or is inside a protected folder: a later deny rule does not protect a
 * folder whose parent a command can rename. Protected are the hidden folders,
 * the plugin root, and the Node binary that runs the hook outside the
 * sandbox, by its path and by its real path.
 *
 * `agyMcp` is the folder where agy keeps a description of each MCP tool. The
 * file tools may read it. It is left out when it does not exist, or when its
 * real path is not inside the real ~/.gemini: a symlink there could open any
 * folder to the file tools.
 */
export function resolveAccess(options, { cwd = process.cwd(), home, stateRoot, stateRootAsWritten = stateRoot, pluginRoot, node = process.execPath, userTmp }) {
  const project = realDir(options.project ?? ".", "The -C folder", cwd);
  const readRoots = [...new Set([project, ...options.readRoots.map((d) => realDir(d, "The --read-root folder", cwd))])];
  const writeRoots =
    options.mode === "read-only" ? [] : [...new Set([project, ...options.addDirs.map((d) => realDir(d, "The --add-dir folder", cwd))])];
  // The state root and ~/.gemini, each by its real path and by its own path, as the Node binary below: a write
  // root that holds a symlink to one of them could replace the link, and a listing tool on a root that holds the
  // link would list its target.
  const gemini = canonical(path.join(home, ".gemini"));
  const hidden = [...new Set([stateRoot, stateRootAsWritten, gemini, path.join(home, ".gemini")])];
  for (const p of [...readRoots, ...writeRoots, ...hidden, home, userTmp, node, pluginRoot]) {
    if (REFUSED_CHARS.test(p)) {
      throw usageError(`This path has a character that the sandbox profile cannot hold (", \\, ( , ) or a control character): ${JSON.stringify(p)}`);
    }
  }
  if (hasSandbox(options.mode)) {
    for (const root of writeRoots) {
      for (const folder of new Set([...hidden, pluginRoot, node, canonical(node)])) {
        if (isInside(root, folder) || isInside(folder, root)) {
          throw usageError(
            `The write root ${root} holds, is, or is inside the protected path ${folder}. Pick a write root apart from it, or use -s read-only.`
          );
        }
      }
    }
  }
  const agyMcp = canonical(path.join(gemini, "antigravity-cli", "mcp"));
  const hasAgyMcp = fs.existsSync(agyMcp) && agyMcp !== gemini && isInside(agyMcp, gemini);
  return { mode: options.mode, project, readRoots, writeRoots, hidden, ...(hasAgyMcp ? { agyMcp } : {}) };
}

/**
 * The policy of one turn in the run folder `runDir`: the contract between the
 * CLI and the gate. In danger-full-access, the gate limits no path, so the
 * policy has no roots, no hidden folders, no agyMcp, no profile and no `env`.
 * The roots of `access` still go to agy as --add-dir.
 */
export function policyFor({ agyMcp, ...access }, runDir, { search = false, env = commandEnv(path.join(runDir, "scratch")) } = {}) {
  const sandbox = hasSandbox(access.mode);
  return {
    ...access,
    ...(sandbox ? (agyMcp ? { agyMcp } : {}) : { readRoots: [], writeRoots: [], hidden: [] }),
    files: path.join(runDir, "files"),
    scratch: path.join(runDir, "scratch"),
    profile: sandbox ? path.join(runDir, "control", "profile.sb") : null,
    env: sandbox ? env : null,
    search,
    log: path.join(runDir, "control", "gate.log")
  };
}

/**
 * The `--settings` value: Default mode. In the sandbox modes, exactly the
 * rules that agy needs for the calls that the gate allows; the list replaces
 * the user's saved one. `mcp(*)`: without it, agy refused `call_mcp_tool` in a
 * headless run. In danger-full-access, the runner passes
 * --dangerously-skip-permissions, and the settings have no `permissions` key.
 */
export function settingsFor({ mode, writeRoots }) {
  if (!hasSandbox(mode)) return { agentMode: "" };
  return { agentMode: "", permissions: { allow: ["command(/usr/bin/sandbox-exec)", ...writeRoots.map((root) => `write_file(${root})`), "mcp(*)"] } };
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

// True unless the text is a hooks.json with no hook for any event:
// `{"<name>": {"<event>": []}}`. A file that does not parse counts as a hook.
function hasHook(text) {
  const plain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  try {
    const groups = JSON.parse(text);
    return !(plain(groups) && Object.values(groups).every((g) => plain(g) && Object.values(g).every((e) => Array.isArray(e) && e.length === 0)));
  } catch {
    return true;
  }
}

/**
 * The first file or folder that could make agy run code outside the sandbox,
 * or null (design, section 5, rule 4). It looks in each root, in each parent
 * of a root up to `/`, in each parent of the run folder, and in the user's
 * global agy config. What counts:
 * - An agy config folder that holds one of the five entries. Both are found
 *   by the patterns in the folder's list of names, and by a lookup of each
 *   name on disk (see AGENTS_NAMES).
 * - An agy config folder that is a symlink, also an empty or a dangling one:
 *   a job could fill its target, which no rule protects.
 * - A global hooks.json with a hook for any event, or one that is not a plain
 *   file; a hooks.json of any kind in a global plugin; any global sidecar.
 * - ~/.gemini, its config folder, config/plugins, a plugin folder in it, or
 *   config/sidecars that is a symlink, wherever it points.
 * - A file or folder that cannot be read.
 */
export function findAgyConfig({ roots, runDir, home }) {
  const parents = (dir) => (path.dirname(dir) === dir ? [dir] : [dir, ...parents(path.dirname(dir))]);
  for (const dir of new Set([...roots.flatMap(parents), ...parents(path.dirname(runDir))])) {
    const names = namesIn(dir);
    if (names === null) return dir;
    for (const name of [...names.filter(isAgentsName), ...AGENTS_NAMES.filter((n) => lstat(path.join(dir, n)))]) {
      const folder = path.join(dir, name);
      const stat = lstat(folder);
      if (stat === "unreadable" || stat?.isSymbolicLink()) return folder;
      const entries = namesIn(folder);
      if (entries === null) return folder;
      const entry = entries.find((e) => AGENTS_ENTRY.test(e)) ?? AGENTS_ENTRIES.find((e) => lstat(path.join(folder, e)));
      if (entry) return path.join(folder, entry);
    }
  }

  // A symlink at one of the global folders counts, whatever it points to: a job could fill its target.
  const gemini = path.join(home, ".gemini");
  const config = path.join(gemini, "config");
  const plugins = path.join(config, "plugins");
  const sidecars = path.join(config, "sidecars");
  const isLink = (p) => {
    const stat = lstat(p);
    return stat === "unreadable" || Boolean(stat?.isSymbolicLink());
  };
  const link = [gemini, config, plugins, sidecars].find(isLink);
  if (link) return link;
  const hooks = path.join(config, "hooks.json");
  const hooksStat = lstat(hooks);
  if (hooksStat) {
    if (hooksStat === "unreadable" || !hooksStat.isFile()) return hooks;
    try {
      if (hasHook(fs.readFileSync(hooks, "utf8"))) return hooks;
    } catch {
      return hooks;
    }
  }
  const pluginNames = namesIn(plugins);
  if (pluginNames === null) return plugins;
  for (const name of pluginNames) {
    if (isLink(path.join(plugins, name))) return path.join(plugins, name);
    const file = path.join(plugins, name, "hooks.json");
    if (lstat(file)) return file;
  }
  const sidecarNames = namesIn(sidecars);
  if (sidecarNames === null) return sidecars;
  if (sidecarNames.length > 0) return path.join(sidecars, sidecarNames[0]);
  return null;
}

/** Throws the `hooks` error when findAgyConfig finds something. danger-full-access has no sandbox, so it skips the check. */
export function refuseAgyConfig({ mode, ...where }) {
  if (!hasSandbox(mode)) return;
  const found = findAgyConfig(where);
  if (found) {
    throw new ExecError(
      "hooks",
      `agy could load hooks, plugins, sidecars or MCP config from ${found}, and they would run outside the sandbox. Remove or move it, or pick other folders.`
    );
  }
}
