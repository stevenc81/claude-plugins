// The command line of `antigravity exec` (design, section 3, "Flags"): the
// flags of `codex exec` that the conduct skill uses, plus `--read-root`. Any
// other flag or `-c` key is a usage error, because a dropped flag could drop a
// limit.
import { usageError } from "./errors.mjs";
import { MODES } from "./sandbox.mjs";

// Each of these may appear once. `--json`, `--skip-git-repo-check` and `-` have no effect.
const VALUE_FLAGS = { "-C": "project", "-s": "mode", "-m": "family", "-o": "output", "--output-schema": "schema", resume: "threadId" };
const SWITCHES = ["--json", "--skip-git-repo-check", "-", "--untrusted"];
// These may repeat.
const LIST_FLAGS = { "--add-dir": "addDirs", "--read-root": "readRoots", "-i": "files" };
// `-c` may appear once per key.
const CONFIG_KEYS = { "sandbox_workspace_write.network_access": "network", model_reasoning_effort: "effort" };
const SEE = "The flags are in docs/design.md, section 3.";

/**
 * Parses the arguments after `antigravity`. Returns the options of one `exec`
 * call: `search`, `untrusted` (`--untrusted` or `--search`), `project` (null: the current folder), `mode`, `addDirs`,
 * `readRoots`, `network`, `model` (the agy model ID, the family with the
 * effort), `output`, `schema` (null: none), `files` and `threadId` (null: a
 * new thread). Throws a usage error.
 */
export function parseArgs(argv) {
  const args = [...argv];
  const search = args[0] === "--search";
  if (search) args.shift();
  if (args.shift() !== "exec") throw usageError(`The only command is \`exec\`: antigravity [--search] exec ... ${SEE}`);

  const seen = {};
  const set = (flag, key, value) => {
    if (Object.hasOwn(seen, key)) throw usageError(`${flag} is given twice.`);
    seen[key] = value;
  };
  const lists = { addDirs: [], readRoots: [], files: [] };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => {
      const v = args[++i];
      if (v === undefined || v === "") throw usageError(`${arg} needs a value.`);
      // `-o --json -` would else write a file named `--json`, and `-o -` one named `-`.
      if (v.startsWith("-")) throw usageError(`${arg} needs a value, and ${v} starts with "-", as a flag does. For a path of that name, write ./${v}.`);
      return v;
    };
    if (SWITCHES.includes(arg)) set(arg, arg, true);
    else if (Object.hasOwn(VALUE_FLAGS, arg)) set(arg, VALUE_FLAGS[arg], value());
    else if (Object.hasOwn(LIST_FLAGS, arg)) lists[LIST_FLAGS[arg]].push(value());
    else if (arg === "-c") {
      const pair = value();
      const eq = pair.indexOf("=");
      const key = eq === -1 ? pair : pair.slice(0, eq);
      if (!Object.hasOwn(CONFIG_KEYS, key)) throw usageError(`Unknown -c key: ${key}. The keys are ${Object.keys(CONFIG_KEYS).join(" and ")}.`);
      if (eq === -1 || eq === pair.length - 1) throw usageError(`-c ${key} needs a value: -c ${key}=<value>.`);
      set(`-c ${key}`, CONFIG_KEYS[key], pair.slice(eq + 1));
    } else if (arg === "--search") {
      throw usageError("--search goes before exec: antigravity --search exec ...");
    } else if (arg.startsWith("-")) {
      throw usageError(`Unknown flag: ${arg}. ${SEE}`);
    } else {
      throw usageError("The prompt comes on stdin, never in the arguments.");
    }
  }

  const mode = seen.mode ?? "read-only";
  if (!MODES.includes(mode)) throw usageError(`-s must be ${MODES.join(" or ")}, not ${mode}.`);
  if (seen.network !== undefined && seen.network !== "true") throw usageError(`-c sandbox_workspace_write.network_access takes only true, not ${seen.network}.`);
  if (mode === "read-only") {
    if (lists.addDirs.length > 0) throw usageError("--add-dir needs -s workspace-write. For a folder to read, use --read-root.");
    if (seen.network) throw usageError("-c sandbox_workspace_write.network_access=true needs -s workspace-write.");
  }
  if (seen.output === undefined) throw usageError("-o <file> is required: it gets the answer.");
  return {
    search,
    untrusted: search || seen["--untrusted"] === true,
    project: seen.project ?? null,
    mode,
    addDirs: lists.addDirs,
    readRoots: lists.readRoots,
    network: seen.network === "true",
    model: `${seen.family ?? "gemini-4-neon"}-${seen.effort ?? "high"}`,
    output: seen.output,
    schema: seen.schema ?? null,
    files: lists.files,
    threadId: seen.threadId ?? null
  };
}
