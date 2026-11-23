#!/usr/bin/env node

// agy PreToolUse hook for `antigravity exec`. Each run loads it from the run
// folder's .agents/hooks.json with the matcher "*", so it sees every tool
// call. It prints one JSON object: an allow, an allow that rewrites a command
// into the wrapper, or a deny with a reason that tells the model what to do
// instead. Each denied call is added to the policy's `log` as one JSON line,
// because agy does not list hook denials in its result.
//
// It allows a tool by default, as Codex allows its own tools (design, section
// 6). In the sandbox modes it keeps three jobs: commands go into the sandbox,
// file writes stay in the write roots, and file reads stay in the read roots.
// It denies only the classes below. In danger-full-access it keeps only the
// rules that a headless run needs: the command wrapper, the tools that need a
// person, and the web tools. A missing policy, a policy with an unknown mode,
// or an error in the gate gives a deny.
//
// When agy's own permission check refuses a call in a headless run, the run
// ends with an empty answer. So the gate denies every call that agy would
// refuse, and the CLI's `--settings` allows the calls that agy needs a rule for.
//
// The file tools run outside the sandbox: the gate checks a path, and then agy
// acts on it. A read is allowed only when the path as written, and the place
// it resolves to (the real path, in the letter case on disk), are inside a
// root, files/ or agyMcp, and outside the hidden folders. A write is checked as
// written, part by part, so that no part is a symlink.
//
// Usage: tool-gate.mjs <control/policy.json>, with the hook input on stdin.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAgentsName, isInside, realPath } from "./lib/policy.mjs";
import { MODES, hasSandbox, wrapCommand } from "./lib/sandbox.mjs";

// The keys that name a path in agy's tool calls. agy 1.5.14 sends read_file,
// write_file and edit_file with `Path`.
const PATH_ARGS = ["AbsolutePath", "Path", "DirectoryPath", "SearchPath", "SearchDirectory", "ImagePaths", "TargetFile"];

// The classes of the design, section 6, "Rules per tool". A tool in none of them is allowed unless it has a path argument.
const READ_TOOLS = new Set(["read_file", "view_file", "list_dir", "grep_search", "find_by_name", "generate_image"]);
const LISTING_TOOLS = new Set(["list_dir", "grep_search", "find_by_name"]); // they look inside the folder they name
const WRITE_TOOLS = new Set(["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content", "sed_file", "notebook_edit"]);
const CODE_TOOLS = new Set(["notebook_execution", "run_workflow", "schedule"]);
const PERSON_TOOLS = new Set(["ask_question", "ask_permission", "ask_custom_permission"]);
const AGY_DATA_TOOLS = new Set(["delete_knowledge"]);
const BROWSER_TOOLS = new Set(["open_browser_url", "read_browser_page", "list_browser_pages", "execute_browser_javascript", "click_browser_pixel"]);
const isBrowserTool = (name) => BROWSER_TOOLS.has(name) || name.startsWith("browser_") || name.startsWith("capture_browser_");

const deny = (reason, detail) => ({ decision: "deny", reason, ...(detail == null ? {} : { detail: String(detail) }) });
const list = (folders) => folders.join(", ");
const readRootsOf = (policy) => [...new Set([...policy.readRoots, ...policy.writeRoots])];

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

// Why a file tool may not read `p`, or null when it may. Both the path as
// written and the place it leads to must be inside a root, files/ or agyMcp,
// and outside the hidden folders. The path as written counts because agy opens
// the file after this check: a job can write scratch, so it could point a link
// there at an allowed file, and at another file once the check has passed. In
// a read-only run, a job can change no part of a path that passes. A tool that
// looks inside a folder may not name one that holds a hidden folder.
//
// The folders of the path as written must be their own real path: no link, and
// each name as it is on disk. The file system, not a string compare, decides
// which names are one folder: APFS reads `STATE`, `State` and `ſtate` as
// `state`. Else a path could name the state root in another spelling, pass as
// outside it, and reach scratch, which a job can write; or leave a root through
// a folder link and come back. Only the last part may be a link: its folder is
// then a real folder in a root, files/ or agyMcp, which no job can write in
// read-only.
function readProblem(p, policy, listing) {
  if (!path.isAbsolute(p)) return "the path is not absolute";
  if (p.split("/").includes("..")) return "the path has a `..` part";
  let real;
  let folderReal;
  const written = path.normalize(p);
  try {
    real = realPath(p);
    folderReal = realPath(path.dirname(written));
  } catch {
    return "the path does not exist";
  }
  if (folderReal !== path.dirname(written)) return "a folder in the path is a link, or is written in another spelling than on disk";
  const roots = readRootsOf(policy);
  const allowed = (place) =>
    isInside(place, policy.files) ||
    (typeof policy.agyMcp === "string" && isInside(place, policy.agyMcp)) ||
    (roots.some((root) => isInside(place, root)) && !policy.hidden.some((folder) => isInside(place, folder)));
  if (!allowed(written) || !allowed(real)) return "the path, as written or where it leads, is outside the folders that this run may read";
  const held = listing ? policy.hidden.find((folder) => isInside(folder, written) || isInside(folder, real)) : undefined;
  if (held) return `the folder holds ${held}, which this run may not read`;
  return null;
}

// Why a file tool may not write `p`, or null when it may. Parts that do not
// exist yet are allowed: agy makes them.
function writeProblem(p, policy) {
  if (!path.isAbsolute(p)) return "the path is not absolute";
  const parts = p.split("/");
  if (parts.includes("..")) return "the path has a `..` part";
  if (parts.some(isAgentsName)) return "the path has an agy config folder (.agents, .agent, _agents or _agent)";
  const root = policy.writeRoots.find((r) => p.startsWith(`${r}/`));
  if (!root) return "the path is outside the folders that this run may write";
  let current = root;
  for (const part of p.slice(root.length).split("/").filter((s) => s !== "" && s !== ".")) {
    current = path.join(current, part);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch (err) {
      if (err.code === "ENOENT") break;
      return `${current} cannot be checked (${err.code})`;
    }
    if (stat.isSymbolicLink()) return `${current} is a symlink`;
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
  // BypassSandbox is false in every mode. agy, run without --sandbox, put no sandbox around a command with it: the
  // plugin's own sandbox-exec ran inside. In danger-full-access, agy's safety monitor blocked a command because the
  // gate had set BypassSandbox to true (agy 1.5.14, one run; design section 5 asks for true).
  return { decision: "allow", overwrite: { CommandLine: wrapCommand(args.CommandLine, policy), Cwd: policy.project, BypassSandbox: false } };
}

/** The hook output for one tool call: `{decision: "allow"}`, with `overwrite` for a command, or `{decision: "deny", reason, detail}`. Throws for a policy with no known mode. */
export function decide({ name, args }, policy) {
  if (!MODES.includes(policy?.mode)) throw new Error(`the policy has no known mode: ${JSON.stringify(policy?.mode)}`);
  const sandbox = hasSandbox(policy.mode);
  const write = policy.mode === "workspace-write";
  const { paths, bad } = pathArgs(args);
  if (sandbox && bad) {
    return deny(`${name} is denied: its argument ${bad} must be ${bad === "ImagePaths" ? "a list of strings" : "a string"}, an absolute path.`, bad);
  }

  // The rules that a headless run needs, in every mode.
  if (name === "run_command") return decideCommand(args, policy);
  if (PERSON_TOOLS.has(name)) return deny(`${name} is denied: no person can answer in this run. Decide for yourself, say in your answer what you decided, and go on.`);
  if (name === "search_web") {
    if (policy.search === true) return { decision: "allow" };
    return deny("search_web is denied: web search is off in this run. Answer from the files, and say what you could not check.");
  }
  if (name === "read_url_content") {
    return deny(`read_url_content is denied in this run. ${policy.search === true ? "Use search_web." : "Answer from the files, and say what you could not check."}`);
  }
  if (!sandbox) return { decision: "allow" };

  if (READ_TOOLS.has(name)) {
    if (paths.length === 0 && name !== "generate_image") return deny(`${name} is denied: the call has no path argument. Name the absolute path.`);
    const found = firstProblem(paths, (p) => readProblem(p, policy, LISTING_TOOLS.has(name)));
    if (!found) return { decision: "allow" };
    return deny(
      `${name} is denied: ${found.why}. The file tools read only inside ${list(readRootsOf(policy))} and the attached files in ${policy.files}, never in the plugin's state folder or ~/.gemini. Write the path as it starts here, with no link in it. Read a file under $TMPDIR with a command such as cat.`,
      found.detail
    );
  }
  if (WRITE_TOOLS.has(name)) {
    if (!write) return deny(`${name} is denied: this run is read-only. Give the content in your answer. Commands can write temp files under $TMPDIR.`, paths[0]);
    if (paths.length === 0) return deny(`${name} is denied: the call has no path argument. Name the absolute path.`);
    const found = firstProblem(paths, (p) => writeProblem(p, policy));
    if (!found) return { decision: "allow" };
    return deny(
      `${name} is denied: ${found.why}. The file tools write only inside ${list(policy.writeRoots)}, by an absolute path with no \`..\` part, no symlink and no agy config folder. Write under $TMPDIR with a command.`,
      found.detail
    );
  }
  if (CODE_TOOLS.has(name)) return deny(`${name} is denied: it would run code outside the sandbox of this run. Use run_command, which runs in the sandbox.`);
  if (AGY_DATA_TOOLS.has(name)) return deny(`${name} is denied: it changes agy's own data outside the folders of this run. Leave that data as it is, and go on.`);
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
