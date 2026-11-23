// The command line of `antigravity exec`: the flags of `codex exec` that the
// conduct skill uses, plus `--read-root`. Any other flag or `-c` key is a
// usage error, because a dropped flag could drop a limit.
import { usageError } from "./errors.mjs";
import { FULL_ACCESS, MODES } from "./sandbox.mjs";

export const USAGE = `Usage: antigravity [--search] exec [flags] [resume <thread_id>] [flags] [-]

Runs one turn of Gemini through agy, with commands in a sandbox unless the
mode is danger-full-access. The prompt comes on stdin.

  -C <dir>               the project (default: the current folder)
  -s <mode>              read-only (default), workspace-write, or
                         danger-full-access: no sandbox, as in Codex
  --add-dir <dir>        one more folder to write; only with workspace-write
                         or danger-full-access
  --read-root <dir>      one more folder to read
  -c sandbox_workspace_write.network_access=true
                         commands get network; only with workspace-write or
                         danger-full-access, which always has network
  -m <family>            gemini-4-neon (default), gemini-4-argon or gemini-4-hydrogen
  -c model_reasoning_effort=<effort>
                         low, medium, high (default) or xhigh
  -o <file>              gets the final answer, on exit 0
  --output-schema <file> a JSON Schema for the answer
  -i <file>              a file for the model: image, PDF, video, audio or text
  --json                 print one JSON event per line
  --skip-git-repo-check  accepted, no effect
  --search               before exec: allow web search
  resume <thread_id>     one more turn in that thread; pass the access flags again

Exit codes: 0 answer, 1 the run failed, 2 the call is wrong or was refused,
3 usage limit, 130 and 143 stopped by a signal.`;

const BOOLEAN_FLAGS = { "--json": "json", "--skip-git-repo-check": "skipGitRepoCheck" };
const VALUE_FLAGS = { "-C": "project", "-s": "mode", "-m": "family", "-o": "output", "--output-schema": "schema" };
const LIST_FLAGS = { "--add-dir": "addDirs", "--read-root": "readRoots", "-i": "files" };
const CONFIG_KEYS = { "sandbox_workspace_write.network_access": "network", model_reasoning_effort: "effort" };

/**
 * Parses the arguments after `antigravity`. Returns `{help: true}` for
 * `--help` or `exec --help`, else the options of one `exec` call: `search`, `json`, `project`
 * (null: the current folder), `mode`, `addDirs`, `readRoots`, `network`,
 * `model` (the agy model ID, the family with the effort), `output`, `schema`,
 * `files` and `threadId` (null: a new thread). Throws a usage error.
 */
export function parseArgs(argv) {
  const args = [...argv];
  // Help is its own call. Next to other arguments, `--help` is an unknown flag.
  if ((args.length === 1 && args[0] === "--help") || (args.length === 2 && args[0] === "exec" && args[1] === "--help")) return { help: true };
  const search = args[0] === "--search";
  if (search) args.shift();
  if (args.shift() !== "exec") throw usageError("The only command is `exec`: antigravity [--search] exec ...");

  const seen = {};
  const set = (flag, key, value) => {
    if (Object.hasOwn(seen, key)) throw usageError(`${flag} is given twice.`);
    seen[key] = value;
  };
  const lists = { addDirs: [], readRoots: [], files: [] };
  let threadId = null;
  let dash = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => {
      const v = args[++i];
      if (v === undefined || v === "") throw usageError(`${arg} needs a value.`);
      return v;
    };
    if (Object.hasOwn(BOOLEAN_FLAGS, arg)) seen[BOOLEAN_FLAGS[arg]] = true;
    else if (Object.hasOwn(VALUE_FLAGS, arg)) set(arg, VALUE_FLAGS[arg], value());
    else if (Object.hasOwn(LIST_FLAGS, arg)) lists[LIST_FLAGS[arg]].push(value());
    else if (arg === "-c") {
      const pair = value();
      const eq = pair.indexOf("=");
      const key = eq === -1 ? pair : pair.slice(0, eq);
      if (!Object.hasOwn(CONFIG_KEYS, key)) throw usageError(`Unknown -c key: ${key}. The keys are ${Object.keys(CONFIG_KEYS).join(" and ")}.`);
      if (eq === -1 || eq === pair.length - 1) throw usageError(`-c ${key} needs a value: -c ${key}=<value>.`);
      set(`-c ${key}`, CONFIG_KEYS[key], pair.slice(eq + 1));
    } else if (arg === "resume") {
      if (threadId !== null) throw usageError("`resume` is given twice.");
      threadId = value();
    } else if (arg === "-") {
      if (dash) throw usageError("`-` is given twice.");
      dash = true;
    } else if (arg === "--search") {
      throw usageError("--search goes before exec: antigravity --search exec ...");
    } else if (arg.startsWith("-")) {
      throw usageError(`Unknown flag: ${arg}. Run antigravity --help for the flags.`);
    } else {
      throw usageError("The prompt comes on stdin, never in the arguments.");
    }
  }

  const mode = seen.mode ?? "read-only";
  if (!MODES.includes(mode)) throw usageError(`-s must be read-only, workspace-write or ${FULL_ACCESS}, not ${mode}.`);
  if (!["true", "false", undefined].includes(seen.network)) {
    throw usageError(`-c sandbox_workspace_write.network_access must be true or false, not ${seen.network}.`);
  }
  const network = seen.network === "true";
  if (mode === "read-only") {
    if (lists.addDirs.length > 0) throw usageError(`--add-dir needs -s workspace-write or ${FULL_ACCESS}. For a folder to read, use --read-root.`);
    if (network) throw usageError(`-c sandbox_workspace_write.network_access=true needs -s workspace-write or ${FULL_ACCESS}.`);
  }
  return {
    search,
    json: seen.json === true,
    project: seen.project ?? null,
    mode,
    addDirs: lists.addDirs,
    readRoots: lists.readRoots,
    network,
    model: `${seen.family ?? "gemini-4-neon"}-${seen.effort ?? "high"}`,
    output: seen.output ?? null,
    schema: seen.schema ?? null,
    files: lists.files,
    threadId
  };
}
