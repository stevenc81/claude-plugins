#!/usr/bin/env node

// agy PreToolUse hook for `antigravity exec`. Each run loads it from the run
// folder's .agents/hooks.json with the matcher "*", so it sees every tool
// call. It prints one JSON object: an allow, an allow that rewrites a command
// into the wrapper, or a deny with a reason that tells the model what to do
// instead. Each denied call is added to the policy's `log` as one JSON line,
// because agy does not list hook denials in its result.
//
// It allows a tool by default, as Codex allows its own tools (design, section
// 6). It keeps three jobs: commands go into the sandbox, file writes stay in
// the write roots, and file reads stay in the read roots. It denies only the
// classes below. A missing policy, a policy with no known mode, or an error in
// the gate gives a deny.
//
// When agy's own permission check refuses a call in a headless run, the run
// ends with an empty answer. So the gate denies every call that agy would
// refuse, and the CLI's `--settings` allows the calls that agy needs a rule for.
//
// The file tools run outside the sandbox: the gate checks a path, and then agy
// acts on it. A read is allowed only when the path is its own real path, inside
// a read root, files/ or agyMcp, and outside the hidden folders. A write is
// checked as written, part by part from the outermost write root that holds
// it, so that no part is a symlink, a config folder or a guarded path.
//
// Usage: tool-gate.mjs <control/policy.json>, with the hook input on stdin.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isConfigName, isInside, realPath } from "./lib/policy.mjs";
import { MODES, wrapCommand } from "./lib/sandbox.mjs";

// The keys that name a path in agy's tool calls. agy 1.5.14 sends read_file,
// write_file and edit_file with `Path`.
const PATH_ARGS = ["AbsolutePath", "Path", "DirectoryPath", "SearchPath", "SearchDirectory", "ImagePaths", "TargetFile"];

// The classes of the design, section 6, "Rules per tool". A tool in none of them is allowed unless it has a path argument.
const READ_TOOLS = new Set(["read_file", "view_file", "list_dir", "grep_search", "find_by_name", "generate_image"]);
const LISTING_TOOLS = new Set(["list_dir", "grep_search", "find_by_name"]); // they look inside the folder they name
const WRITE_TOOLS = new Set(["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content", "sed_file", "notebook_edit"]);
const CODE_TOOLS = new Set(["notebook_execution", "run_workflow", "schedule"]);
const PERSON_TOOLS = new Set(["ask_question", "ask_permission", "ask_custom_permission"]);
const BROWSER_TOOLS = new Set(["open_browser_url", "read_browser_page", "list_browser_pages", "execute_browser_javascript", "click_browser_pixel"]);
const isBrowserTool = (name) => BROWSER_TOOLS.has(name) || name.startsWith("browser_") || name.startsWith("capture_browser_");

const deny = (reason, detail) => ({ decision: "deny", reason, ...(detail == null ? {} : { detail: String(detail) }) });
const list = (folders) => folders.join(", ");

/**
 * The path arguments of a call. A key counts when it is present and not null;
 * an empty ImagePaths list names no path. `bad` names a key whose value has
 * the wrong type: ImagePaths must be a list of strings, each other key a string.
 */
function pathArgs(args) {
  const paths = [];
  for (const key of PATH_ARGS) {
    const value = args?.[key];
    if (value == null) continue;
    const ok = key === "ImagePaths" ? Array.isArray(value) && value.every((v) => typeof v === "string") : typeof value === "string";
    if (!ok) return { paths, bad: key };
    paths.push(...[value].flat());
  }
  return { paths, bad: null };
}

// Why a file tool may not read `p`, or null when it may (design, section 6,
// "Path rules"). The path must be its own real path: no link in any part, and
// each name as it is on disk. The file system, not a string compare, decides
// which names are one folder: APFS reads `STATE`, `State` and `ſtate` as
// `state`. Else a path could name the state root in another spelling, pass as
// outside it, and reach scratch, which a job can write; or leave a root through
// a link and come back. agy opens the file after this check, so in a read-only
// run no job can change a part of a path that passes. `.` and empty parts and
// a trailing `/` are no part of the path. A tool that looks inside a folder may
// not name one that holds a hidden folder.
function readProblem(p, policy, listing) {
  if (!path.isAbsolute(p)) return "the path is not absolute";
  if (p.split("/").includes("..")) return "the path has a `..` part";
  const written = path.normalize(p).replace(/(.)\/$/, "$1");
  try {
    if (realPath(written) !== written) return "the path has a link in it, or is written in another spelling than on disk";
  } catch {
    return "the path does not exist";
  }
  const inRoot = policy.readRoots.some((root) => isInside(written, root)) && !policy.hidden.some((folder) => isInside(written, folder));
  if (!isInside(written, policy.files) && !(typeof policy.agyMcp === "string" && isInside(written, policy.agyMcp)) && !inRoot) {
    return "the path is outside the folders that the file tools may read";
  }
  const held = listing ? policy.hidden.find((folder) => isInside(folder, written)) : undefined;
  if (held) return `the folder holds ${held}, which this run may not read`;
  return null;
}

// Why a file tool may not write `p`, or null when it may (design, section 6,
// "Path rules"). The check starts at the outermost write root that holds the
// path, whose parent no job can write. Parts that do not exist yet are
// allowed: agy makes them. A part that is one of the policy's guarded paths is
// refused, by its path and by its file: the file system says which names are
// that path, and the two are one file when the device and the inode are the
// same, in any letter case.
function writeProblem(p, policy) {
  if (!path.isAbsolute(p)) return "the path is not absolute";
  const parts = p.split("/");
  if (parts.includes("..")) return "the path has a `..` part";
  if (parts.some(isConfigName)) return "the path has a config folder (.agents, .agent, _agents, _agent or .gemini)";
  const root = policy.writeRoots.filter((r) => p.startsWith(`${r}/`)).sort((a, b) => a.length - b.length)[0];
  if (!root) return "the path is outside the folders that this run may write";
  const below = p.slice(root.length).split("/").filter((s) => s !== "" && s !== ".");
  // By its path: this also finds a guarded path that is the write root, or lies above it.
  const inGuarded = policy.guarded.find((g) => isInside(path.join(root, ...below), g));
  if (inGuarded) return `${inGuarded} stays read-only in this run, as in Codex`;
  // By its file: this finds a guarded path that is written in another letter case. One that cannot be looked up is left to the path test.
  const guarded = policy.guarded.flatMap((g) => {
    try {
      return fs.lstatSync(g, { throwIfNoEntry: false }) ?? [];
    } catch {
      return [];
    }
  });
  // The write root itself first, then each part below it.
  for (const current of below.reduce((walk, part) => [...walk, path.join(walk.at(-1), part)], [root])) {
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch (err) {
      if (err.code === "ENOENT") break;
      return `${current} cannot be checked (${err.code})`;
    }
    if (stat.isSymbolicLink()) return `${current} is a symlink`;
    if (guarded.some((g) => g.dev === stat.dev && g.ino === stat.ino)) return `${current} stays read-only in this run, as in Codex`;
  }
  return null;
}

// The first path that `problem` refuses, as {why, detail}, or null.
function firstProblem(paths, problem) {
  for (const p of paths) {
    const why = problem(p);
    if (why) return { why, detail: p };
  }
  return null;
}

function decideCommand(args, policy) {
  const detail = String(args?.CommandLine).trim().slice(0, 200);
  if (args?.IsDaemon != null && args.IsDaemon !== false) {
    return deny("IsDaemon is not allowed: this run cannot check or stop a daemon. Run the command without IsDaemon. To use a server, start it and use it in one command.", detail);
  }
  if (typeof args?.CommandLine !== "string") return deny("The call has no CommandLine. Pass the command as a string.", detail);
  if (args.CommandLine.includes("\0")) return deny("The command has a NUL byte. Remove it and run the command again.", detail);
  // BypassSandbox is false: agy, run without --sandbox, put no sandbox around a command with it, and the plugin's own
  // sandbox-exec ran inside. With true, agy's safety monitor blocked every command (design, section 5, "The wrapper").
  return { decision: "allow", overwrite: { CommandLine: wrapCommand(args.CommandLine, policy), Cwd: policy.project, BypassSandbox: false } };
}

/** The hook output for one tool call: `{decision: "allow"}`, with `overwrite` for a command, or `{decision: "deny", reason, detail}`. Throws for a policy with no known mode. */
export function decide({ name, args }, policy) {
  if (!MODES.includes(policy?.mode)) throw new Error(`the policy has no known mode: ${JSON.stringify(policy?.mode)}`);
  const write = policy.mode === "workspace-write";
  const { paths, bad } = pathArgs(args);
  if (bad) {
    return deny(`${name} is denied: its argument ${bad} must be ${bad === "ImagePaths" ? "a list of strings" : "a string"}, an absolute path.`, bad);
  }

  if (name === "run_command") return decideCommand(args, policy);
  if (PERSON_TOOLS.has(name)) return deny(`${name} is denied: no person can answer in this run. Decide for yourself, say in your answer what you decided, and go on.`);
  if (name === "search_web") {
    if (policy.search === true) return { decision: "allow" };
    return deny("search_web is denied: web search is off in this run. Answer from the files, and say what you could not check.");
  }
  if (name === "read_url_content") {
    return deny(`read_url_content is denied in this run. ${policy.search === true ? "Use search_web." : "Answer from the files, and say what you could not check."}`);
  }
  if (READ_TOOLS.has(name)) {
    if (paths.length === 0 && name !== "generate_image") return deny(`${name} is denied: the call has no path argument. Name the absolute path.`);
    const found = firstProblem(paths, (p) => readProblem(p, policy, LISTING_TOOLS.has(name)));
    if (!found) return { decision: "allow" };
    return deny(
      `${name} is denied: ${found.why}. The file tools read only inside ${list(policy.readRoots)}, the attached files in ${policy.files}${typeof policy.agyMcp === "string" ? ` and the MCP tool descriptions in ${policy.agyMcp}` : ""}. Write the real path, as it starts here, with no link in it. To read any other file, use a command such as cat.`,
      found.detail
    );
  }
  if (WRITE_TOOLS.has(name)) {
    if (!write) return deny(`${name} is denied: this run is read-only. Give the content in your answer. Commands can write temp files under $TMPDIR.`, paths[0]);
    if (paths.length === 0) return deny(`${name} is denied: the call has no path argument. Name the absolute path.`);
    const found = firstProblem(paths, (p) => writeProblem(p, policy));
    if (!found) return { decision: "allow" };
    return deny(
      `${name} is denied: ${found.why}. The file tools write only inside ${list(policy.writeRoots)}, by an absolute path with no \`..\` part, no symlink and no config folder (.agents, .agent, _agents, _agent or .gemini), and not in a write root's .git, .codex or .aws that was there when the run started. Write under $TMPDIR with a command.`,
      found.detail
    );
  }
  if (CODE_TOOLS.has(name)) return deny(`${name} is denied: it would run code outside the sandbox of this run. Use run_command, which runs in the sandbox.`);
  if (name === "delete_knowledge") return deny(`${name} is denied: it changes agy's own data outside the folders of this run. Leave that data as it is, and go on.`);
  if (isBrowserTool(name)) {
    return deny(`${name} is denied: this run has no browser. Answer from the files${policy.search === true ? " and search_web" : ""}, and say what you could not check.`);
  }
  if (paths.length > 0) {
    return deny(
      `${name} is denied: it has a path argument, and the gate does not know whether ${name} reads or writes. Use read_file${write ? ", write_file or edit_file" : ""}, or run_command.`,
      paths[0]
    );
  }
  return { decision: "allow" };
}

const invokedDirectly = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  let policy = null;
  let name = null;
  let out;
  try {
    policy = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
    const { toolCall } = JSON.parse(fs.readFileSync(0, "utf8"));
    name = toolCall.name;
    if (typeof name !== "string") throw new Error("the tool call has no name");
    out = decide(toolCall, policy);
  } catch (err) {
    out = deny(`The tool gate of this run failed, so the call is denied: ${err.message}`);
  }
  const { detail, ...answer } = out;
  if (answer.decision === "deny" && typeof policy?.log === "string") {
    try {
      fs.appendFileSync(policy.log, `${JSON.stringify({ tool: name, ...(detail == null ? {} : { detail }), reason: answer.reason })}\n`);
    } catch {
      /* the call is denied with or without the log line */
    }
  }
  process.stdout.write(JSON.stringify(answer));
}
