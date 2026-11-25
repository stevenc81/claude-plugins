import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { decide } from "../scripts/tool-gate.mjs";
import { MODES, wrapCommand } from "../scripts/lib/sandbox.mjs";
import { PLUGIN_ROOT, makeDirs, tempDir } from "./helpers.mjs";

const GATE = path.join(PLUGIN_ROOT, "scripts", "tool-gate.mjs");

// A run folder inside a state root, a project, a read root, a gemini home with
// an MCP description folder, and a policy for `mode`, as policyFor makes it.
function setup(t, mode = "read-only", fields = {}) {
  const base = tempDir(t);
  const [project, readRoot, extra, outside, state, gemini, agyMcp] = makeDirs(base, "my proj", "ro", "extra", "outside", "state", "home/.gemini", "home/.gemini/antigravity-cli/mcp/srv");
  const run = path.join(state, "runs", "r1");
  makeDirs(run, "control", "files", "scratch");
  for (const dir of [project, readRoot, extra, outside, gemini, agyMcp, path.join(run, "files"), path.join(run, "scratch"), path.join(run, "control")]) {
    fs.writeFileSync(path.join(dir, "a.txt"), "a");
  }
  const policy = {
    mode,
    project,
    readRoots: [project, readRoot, ...(mode === "workspace-write" ? [extra] : [])], // write roots are read roots too
    writeRoots: mode === "workspace-write" ? [project, extra] : [],
    hidden: [state, gemini],
    guarded: [],
    agyMcp: path.dirname(agyMcp),
    files: path.join(run, "files"),
    scratch: path.join(run, "scratch"),
    profile: path.join(run, "control", "profile.sb"),
    env: { PATH: "/usr/bin:/bin", HOME: path.join(run, "scratch") },
    search: false,
    log: path.join(run, "control", "gate.log"),
    ...fields
  };
  return { base, project, readRoot, extra, outside, state, gemini, agyMcp: path.dirname(agyMcp), run, policy };
}

const verdict = (name, args, policy) => decide({ name, args }, policy).decision;

// Runs the gate as agy does: the policy file in argv, the hook input on stdin.
function gate(policyFile, input) {
  const r = spawnSync(process.execPath, [GATE, ...(policyFile ? [policyFile] : [])], { input, encoding: "utf8" });
  return { status: r.status, out: r.stdout ? JSON.parse(r.stdout) : null };
}

const READ_TOOLS = ["read_file", "view_file", "list_dir", "grep_search", "find_by_name", "generate_image"];
const WRITE_TOOLS = ["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content", "sed_file", "notebook_edit"];
const CODE_TOOLS = ["notebook_execution", "run_workflow", "schedule"];
const PERSON_TOOLS = ["ask_question", "ask_permission", "ask_custom_permission"];
const BROWSER_TOOLS = ["open_browser_url", "browser_subagent", "browser_click_element", "read_browser_page", "list_browser_pages", "execute_browser_javascript", "click_browser_pixel", "capture_browser_screenshot", "capture_browser_console_logs"];
const OTHER_TOOLS = ["invoke_subagent", "define_subagent", "manage_subagents", "send_message", "call_mcp_tool", "list_resources", "read_resource", "manage_task", "command_status", "send_command_input", "wait", "finish", "swarm", "tool_from_a_newer_agy"];
const PATH_KEYS = ["AbsolutePath", "Path", "DirectoryPath", "SearchPath", "SearchDirectory", "TargetFile"];

for (const mode of MODES) {
  test(`${mode}: run_command is rewritten into the wrapper, in the project, with BypassSandbox off`, (t) => {
    const { policy, project } = setup(t, mode);
    const command = `echo 'it''s' "$(date)"\n\`id\``;
    assert.deepEqual(decide({ name: "run_command", args: { CommandLine: command, WaitMsBeforeAsync: 5000, BypassSandbox: true, Cwd: "/" } }, policy), {
      decision: "allow",
      overwrite: { CommandLine: wrapCommand(command, policy), Cwd: project, BypassSandbox: false }
    });
    const wrapper = wrapCommand(command, policy);
    assert.ok(wrapper.startsWith(`/usr/bin/sandbox-exec -f '${policy.profile}' /usr/bin/env -i -C '${project}' `), wrapper);
    assert.equal(verdict("run_command", { CommandLine: "x", IsDaemon: false }, policy), "allow");
  });

  test(`${mode}: run_command is denied with IsDaemon, with a NUL byte, and with no command`, (t) => {
    const { policy } = setup(t, mode);
    for (const args of [
      { CommandLine: "sleep 1", IsDaemon: true },
      { CommandLine: "sleep 1", IsDaemon: "true" },
      { CommandLine: "sleep 1", IsDaemon: 1 },
      { CommandLine: "echo a\0b" },
      { CommandLine: ["ls"] },
      {},
      undefined
    ]) {
      const out = decide({ name: "run_command", args }, policy);
      assert.equal(out.decision, "deny", JSON.stringify(args));
      assert.equal(out.overwrite, undefined);
    }
    assert.match(decide({ name: "run_command", args: { CommandLine: "x", IsDaemon: true } }, policy).reason, /without IsDaemon/);
  });

  test(`${mode}: the tools that need a person are denied, and the reason says to decide and go on`, (t) => {
    const { policy } = setup(t, mode);
    for (const name of PERSON_TOOLS) {
      const out = decide({ name, args: { Question: "which?" } }, policy);
      assert.equal(out.decision, "deny", name);
      assert.match(out.reason, /no person can answer in this run\. Decide for yourself/, name);
    }
  });

  test(`${mode}: search_web only with --search, and read_url_content never`, (t) => {
    const { policy } = setup(t, mode);
    assert.equal(verdict("search_web", { query: "x" }, policy), "deny");
    assert.match(decide({ name: "search_web", args: {} }, policy).reason, /web search is off/);
    assert.equal(verdict("search_web", { query: "x" }, { ...policy, search: true }), "allow");
    assert.equal(verdict("search_web", { query: "x" }, { ...policy, search: "yes" }), "deny", "only true turns it on");
    for (const search of [false, true]) {
      const out = decide({ name: "read_url_content", args: { Url: "https://example.com" } }, { ...policy, search });
      assert.equal(out.decision, "deny", `search ${search}`);
      assert.match(out.reason, search ? /Use search_web/ : /Answer from the files/);
    }
  });


  test(`${mode}: read_file reads inside a root, files/ and agyMcp, and nowhere else`, (t) => {
    const { policy, project, readRoot, extra, outside, state, gemini, agyMcp, run, base } = setup(t, mode);
    const read = (p) => verdict("read_file", { Path: p }, policy);
    assert.equal(read(path.join(project, "a.txt")), "allow");
    assert.equal(read(path.join(readRoot, "a.txt")), "allow", "a --read-root");
    assert.equal(read(path.join(extra, "a.txt")), mode === "workspace-write" ? "allow" : "deny", "an --add-dir is a read root too");
    assert.equal(read(project), "allow", "the root itself");
    assert.equal(read(path.join(run, "files", "a.txt")), "allow", "an attached file");
    assert.equal(read(path.join(agyMcp, "srv", "a.txt")), "allow", "an MCP tool description");
    assert.equal(read(path.join(outside, "a.txt")), "deny");
    assert.equal(read(`${project}x`), "deny", "a folder boundary, not a prefix");
    assert.equal(read(path.join(run, "scratch", "a.txt")), "deny", "scratch is closed to the file tools");
    assert.equal(read(path.join(run, "control", "a.txt")), "deny");
    assert.equal(read(path.join(gemini, "a.txt")), "deny", "~/.gemini outside agyMcp");
    assert.equal(read(path.join(project, "none.txt")), "deny", "a path that does not resolve");
    assert.equal(read("a.txt"), "deny", "a relative path");
    assert.equal(read(""), "deny", "an empty path");
    assert.equal(read(path.join(project, "..", "outside", "a.txt")), "deny", "`..` out of a root");
    assert.equal(verdict("read_file", { Path: path.join(project, "a.txt"), AbsolutePath: "/etc/hosts" }, policy), "deny", "every path argument");
    assert.equal(verdict("read_file", { AbsolutePath: path.join(project, "a.txt") }, policy), "allow", "any path argument counts, not only Path");
    const outsideRead = decide({ name: "read_file", args: { Path: path.join(outside, "a.txt") } }, policy);
    assert.match(outsideRead.reason, /outside the folders that the file tools may read.*To read any other file, use a command such as cat\./);
    assert.equal(outsideRead.detail, path.join(outside, "a.txt"));

    // A root that holds the state root and the gemini home: both stay hidden, except agyMcp.
    const wide = { ...policy, readRoots: [base] };
    assert.equal(verdict("read_file", { Path: path.join(outside, "a.txt") }, wide), "allow");
    assert.equal(verdict("read_file", { Path: path.join(gemini, "a.txt") }, wide), "deny");
    assert.equal(verdict("read_file", { Path: path.join(state, "runs", "r1", "control", "a.txt") }, wide), "deny");
    assert.equal(verdict("read_file", { Path: path.join(run, "scratch", "a.txt") }, wide), "deny");
    assert.equal(verdict("read_file", { Path: path.join(run, "files", "a.txt") }, wide), "allow");
    assert.equal(verdict("read_file", { Path: path.join(agyMcp, "srv", "a.txt") }, wide), "allow");
  });

  test(`${mode}: each read tool follows the read rule with its own path argument`, (t) => {
    const { policy, project, outside, run } = setup(t, mode);
    const calls = [
      ["read_file", "Path"],
      ["view_file", "AbsolutePath"],
      ["list_dir", "DirectoryPath"],
      ["grep_search", "SearchPath"],
      ["find_by_name", "SearchDirectory"],
      ["view_file", "TargetFile"]
    ];
    for (const [name, key] of calls) {
      assert.equal(verdict(name, { [key]: path.join(project, "a.txt") }, policy), "allow", `${name} ${key}`);
      assert.equal(verdict(name, { [key]: project }, policy), "allow", `${name} ${key} on the root`);
      assert.equal(verdict(name, { [key]: path.join(outside, "a.txt") }, policy), "deny", `${name} ${key} outside`);
      assert.equal(verdict(name, { [key]: path.join(run, "scratch") }, policy), "deny", `${name} ${key} in scratch`);
      assert.equal(verdict(name, { [key]: path.join(project, "a.txt"), SearchPath: outside }, policy), "deny", `${name}: every path argument`);
    }
  });

  test(`${mode}: a read tool with no path argument is denied, except generate_image`, (t) => {
    const { policy } = setup(t, mode);
    for (const name of READ_TOOLS.filter((n) => n !== "generate_image")) {
      for (const args of [{}, undefined, { Path: null }, { ImagePaths: [] }, { Query: "x" }]) {
        const out = decide({ name, args }, policy);
        assert.equal(out.decision, "deny", `${name} ${JSON.stringify(args)}`);
        assert.match(out.reason, /no path argument/);
      }
    }
  });

  test(`${mode}: generate_image with and without ImagePaths`, (t) => {
    const { policy, project, readRoot, outside, run } = setup(t, mode);
    const image = (args) => verdict("generate_image", { Prompt: "a red cube", ImageName: "cube", ...args }, policy);
    assert.equal(image({}), "allow", "no ImagePaths");
    assert.equal(image({ ImagePaths: [] }), "allow", "an empty list");
    assert.equal(image({ ImagePaths: null }), "allow");
    assert.equal(image({ ImagePaths: [path.join(project, "a.txt"), path.join(readRoot, "a.txt"), path.join(run, "files", "a.txt")] }), "allow");
    assert.equal(image({ ImagePaths: [path.join(project, "a.txt"), path.join(outside, "a.txt")] }), "deny", "each item");
    assert.equal(image({ ImagePaths: [path.join(run, "scratch", "a.txt")] }), "deny");
    assert.equal(decide({ name: "generate_image", args: { ImagePaths: [path.join(project, "a.txt"), "/etc/hosts"] } }, policy).detail, "/etc/hosts");
  });

  test(`${mode}: list_dir, grep_search and find_by_name may not name a folder that holds ~/.gemini or the state root`, (t) => {
    const { policy, base, project, gemini, state, agyMcp } = setup(t, mode);
    const home = path.dirname(gemini);
    const wide = { ...policy, readRoots: [base] };
    for (const [name, key] of [
      ["list_dir", "DirectoryPath"],
      ["grep_search", "SearchPath"],
      ["find_by_name", "SearchDirectory"]
    ]) {
      for (const folder of [home, base, `${base}/`, `${home}/./`]) {
        const out = decide({ name, args: { [key]: folder } }, wide);
        assert.equal(out.decision, "deny", `${name} ${folder}`);
        assert.match(out.reason, /holds .*which this run may not read/, `${name} ${folder}`);
      }
      assert.equal(verdict(name, { [key]: gemini }, wide), "deny", `${name} on ~/.gemini itself`);
      assert.equal(verdict(name, { [key]: state }, wide), "deny", `${name} on the state root itself`);
      assert.equal(verdict(name, { [key]: agyMcp }, wide), "allow", `${name} on agyMcp`);
      assert.equal(verdict(name, { [key]: path.join(base, "outside") }, wide), "allow", `${name} on a folder beside them`);
      assert.equal(verdict(name, { [key]: project }, policy), "allow", `${name} on the project`);
      fs.symlinkSync(home, path.join(project, `link-${name}`));
      assert.equal(verdict(name, { [key]: path.join(project, `link-${name}`) }, { ...policy, readRoots: [base, project] }), "deny", `${name}: a link to a folder that holds them`);
    }
    assert.equal(verdict("read_file", { Path: path.join(base, "outside", "a.txt") }, wide), "allow", "read_file in such a root still works");
  });

  test(`${mode}: agyMcp is open to the file tools only as written and as a real path, and only when the policy names it`, (t) => {
    const { policy, project, outside, agyMcp } = setup(t, mode);
    fs.symlinkSync(path.join(outside, "a.txt"), path.join(agyMcp, "srv", "out-link"));
    fs.symlinkSync(path.join(agyMcp, "srv", "a.txt"), path.join(project, "mcp-link"));
    assert.equal(verdict("read_file", { Path: path.join(agyMcp, "srv", "a.txt") }, policy), "allow");
    assert.equal(verdict("view_file", { AbsolutePath: path.join(agyMcp, "srv", "a.txt") }, policy), "allow");
    assert.equal(verdict("read_file", { Path: path.join(agyMcp, "srv", "out-link") }, policy), "deny", "a link out of agyMcp");
    assert.equal(verdict("read_file", { Path: path.join(project, "mcp-link") }, policy), "deny", "a link from a root into agyMcp: a link as the last part");
    const { agyMcp: _gone, ...noMcp } = policy;
    assert.equal(verdict("read_file", { Path: path.join(agyMcp, "srv", "a.txt") }, noMcp), "deny", "no agyMcp in the policy");
    assert.equal(verdict("read_file", { Path: path.join(agyMcp, "srv", "a.txt") }, { ...policy, agyMcp: 7 }), "deny", "an agyMcp that is not a string");
  });

  test(`${mode}: a read path whose folders are not their own real path is denied: another letter case, a long s, a folder link`, (t) => {
    const { policy, base, project, readRoot, outside, run } = setup(t, mode);
    const wide = { ...policy, readRoots: [base] };
    fs.symlinkSync(path.join(project, "a.txt"), path.join(run, "scratch", "link"));
    fs.symlinkSync(project, path.join(run, "scratch", "dir-link"));
    assert.equal(verdict("read_file", { Path: path.join(run, "scratch", "link") }, wide), "deny", "the state root as it is on disk");
    // The state root is base/state. The volume may read these names as `state`: then scratch, which a job can write, is behind them.
    const aliases = ["STATE", "State", "\u017Ftate"].map((name) => path.join(base, name)).filter((p) => fs.existsSync(p));
    for (const alias of aliases) {
      for (const tail of ["runs/r1/scratch/link", "runs/r1/scratch/dir-link/a.txt"]) {
        const out = decide({ name: "read_file", args: { Path: path.join(alias, tail) } }, wide);
        assert.equal(out.decision, "deny", path.join(alias, tail));
        assert.match(out.reason, /with no link in it/);
      }
      assert.equal(verdict("list_dir", { DirectoryPath: path.join(alias, "runs") }, wide), "deny", alias);
    }
    // Out of a root through a folder link, and back in through a file link.
    fs.symlinkSync(outside, path.join(project, "out-dir"));
    fs.symlinkSync(path.join(project, "a.txt"), path.join(outside, "back-in"));
    assert.equal(verdict("read_file", { Path: path.join(project, "out-dir", "back-in") }, policy), "deny", "out and back in");
    // A folder link that stays in the roots, and a folder in another letter case: denied too, so no part before the last can be swapped.
    makeDirs(project, "sub");
    fs.writeFileSync(path.join(project, "sub", "b.txt"), "b");
    fs.symlinkSync(path.join(project, "sub"), path.join(project, "sub-link"));
    assert.equal(verdict("read_file", { Path: path.join(project, "sub-link", "b.txt") }, policy), "deny", "a folder link inside the root");
    if (fs.existsSync(path.join(project, "SUB"))) assert.equal(verdict("read_file", { Path: path.join(project, "SUB", "b.txt") }, policy), "deny", "SUB");
    // A file link as the last part, also from one root to another.
    fs.symlinkSync(path.join(readRoot, "a.txt"), path.join(project, "sub", "to-ro"));
    assert.equal(verdict("read_file", { Path: path.join(project, "sub", "to-ro") }, policy), "deny", "a link as the last part");
    assert.equal(verdict("list_dir", { DirectoryPath: path.join(project, "sub-link") }, policy), "deny", "a folder link as the last part");
    assert.equal(verdict("list_dir", { DirectoryPath: `${path.join(project, "sub-link")}/` }, policy), "deny", "a folder link with a trailing /");
    // Still allowed: the plain path, and list_dir of a root.
    assert.equal(verdict("read_file", { Path: path.join(project, "sub", "b.txt") }, policy), "allow");
    assert.equal(verdict("list_dir", { DirectoryPath: project }, policy), "allow");
    assert.equal(verdict("list_dir", { DirectoryPath: `${project}/` }, policy), "allow");
  });

  test(`${mode}: read_file denies a path with a link in it, out of a root or not`, (t) => {
    const { policy, project, readRoot, outside, gemini } = setup(t, mode);
    fs.symlinkSync(path.join(outside, "a.txt"), path.join(project, "out-link"));
    fs.symlinkSync(outside, path.join(project, "out-dir"));
    fs.symlinkSync(gemini, path.join(readRoot, "gem"));
    fs.symlinkSync(path.join(readRoot, "a.txt"), path.join(project, "in-link"));
    fs.symlinkSync(path.join(project, "gone"), path.join(project, "dangling"));
    const read = (p) => verdict("read_file", { Path: p }, policy);
    assert.equal(read(path.join(project, "out-link")), "deny");
    assert.equal(read(path.join(project, "out-dir", "a.txt")), "deny");
    assert.equal(verdict("list_dir", { DirectoryPath: path.join(project, "out-dir") }, policy), "deny");
    assert.equal(read(path.join(readRoot, "gem", "a.txt")), "deny");
    assert.equal(read(path.join(project, "dangling")), "deny");
    assert.equal(read(path.join(project, "in-link")), "deny", "a link from one root into another: no link in any part");
    const upper = path.join(path.dirname(gemini), ".GEMINI", "a.txt");
    if (fs.existsSync(upper)) assert.equal(verdict("read_file", { Path: upper }, { ...policy, readRoots: [path.dirname(gemini)] }), "deny", "another letter case");
  });
}

// ---- Write by path ----

test("read-only: each write tool is denied, also inside the project", (t) => {
  const { policy, project } = setup(t, "read-only");
  for (const name of WRITE_TOOLS) {
    const out = decide({ name, args: { Path: path.join(project, "new.txt"), TargetFile: path.join(project, "new.txt"), Content: "x" } }, policy);
    assert.equal(out.decision, "deny", name);
    assert.match(out.reason, /read-only/, name);
    assert.equal(verdict(name, {}, policy), "deny", `${name} with no path`);
  }
  // A read-only policy that names write roots still denies: the mode decides.
  assert.equal(verdict("write_file", { Path: path.join(project, "new.txt") }, { ...policy, writeRoots: [project] }), "deny");
});

test("workspace-write: each write tool writes under a write root, also a new file in a new folder, by any path argument", (t) => {
  const { policy, project, extra, readRoot, outside, run } = setup(t, "workspace-write");
  for (const name of WRITE_TOOLS) {
    for (const key of ["Path", "TargetFile", "AbsolutePath"]) {
      const write = (p) => verdict(name, { [key]: p, Content: "x" }, policy);
      assert.equal(write(path.join(project, "a.txt")), "allow", `${name} ${key}: a file that exists`);
      assert.equal(write(path.join(project, "new.txt")), "allow");
      assert.equal(write(path.join(project, "new dir", "deeper", "new.txt")), "allow", `${name} ${key}: a new file in a new folder`);
      assert.equal(write(path.join(extra, "new.txt")), "allow", "an --add-dir");
      assert.equal(write(path.join(readRoot, "new.txt")), "deny", "a --read-root is not writable");
      assert.equal(write(path.join(outside, "new.txt")), "deny");
      assert.equal(write(`${project}x/new.txt`), "deny", "a folder boundary, not a prefix");
      assert.equal(write(path.join(run, "scratch", "new.txt")), "deny");
      assert.equal(write(path.join(run, "control", "policy.json")), "deny");
      assert.equal(write("new.txt"), "deny", "a relative path");
      assert.equal(write(`${project}/sub/../new.txt`), "deny", "a `..` part, also one that stays inside");
      assert.equal(write(`${project}/../outside/new.txt`), "deny");
      assert.equal(write(project.toUpperCase() === project ? `${outside}/x` : `${project.toUpperCase()}/new.txt`), "deny", "the root as written, not in another letter case");
    }
    assert.equal(verdict(name, { Content: "x" }, policy), "deny", `${name}: no path argument`);
    assert.match(decide({ name, args: { Path: null, ImagePaths: [] } }, policy).reason, /no path argument/);
    assert.equal(verdict(name, { Path: path.join(project, "new.txt"), AbsolutePath: path.join(outside, "x") }, policy), "deny", `${name}: every path argument`);
    assert.equal(verdict(name, { TargetFile: path.join(project, "new.txt"), Path: path.join(outside, "x") }, policy), "deny", `${name}: every path argument`);
  }
});

test("workspace-write: a write through a symlink is denied, existing or dangling, in any part of the path", (t) => {
  const { policy, project, outside } = setup(t, "workspace-write");
  makeDirs(project, "real/deep");
  fs.symlinkSync(outside, path.join(project, "dir-link"));
  fs.symlinkSync(path.join(outside, "a.txt"), path.join(project, "file-link"));
  fs.symlinkSync(path.join(outside, "not-yet"), path.join(project, "dangling"));
  fs.symlinkSync(path.join(project, "real"), path.join(project, "inside-link"));
  fs.symlinkSync(outside, path.join(project, "real", "deep", "link"));
  for (const name of ["write_file", "replace_file_content"]) {
    const write = (p) => decide({ name, args: { [name === "write_file" ? "Path" : "TargetFile"]: p } }, policy);
    for (const p of ["dir-link/new.txt", "file-link", "dangling", "dangling/new.txt", "inside-link/new.txt", "real/deep/link/new.txt", "real/deep/link"]) {
      const out = write(path.join(project, p));
      assert.equal(out.decision, "deny", `${name} ${p}`);
      assert.match(out.reason, /is a symlink/, `${name} ${p}`);
    }
    assert.equal(write(path.join(project, "real", "deep", "new.txt")).decision, "allow");
    assert.equal(write(`${project}//real/./deep//new.txt`).decision, "allow", "empty and `.` parts are skipped");
    if (fs.existsSync(path.join(project, "DIR-LINK"))) assert.equal(write(path.join(project, "DIR-LINK", "new.txt")).decision, "deny", "a link by another letter case");
  }
});

test("workspace-write: a write under nested write roots is checked from the outermost one", (t) => {
  const { policy, project, outside } = setup(t, "workspace-write");
  const [inner] = makeDirs(project, "inner");
  const target = path.join(inner, "deep", "new.txt");
  // The inner root first in the list: a check from it would not see the link at the inner root's own place.
  const nested = { ...policy, writeRoots: [inner, project] };
  assert.equal(verdict("write_file", { Path: target }, nested), "allow");
  fs.rmSync(inner, { recursive: true });
  fs.symlinkSync(outside, inner);
  const out = decide({ name: "write_file", args: { Path: target } }, nested);
  assert.equal(out.decision, "deny");
  assert.match(out.reason, /inner is a symlink/);
});

test("workspace-write: the outermost write root itself is checked too: one that became a link denies the write", (t) => {
  const { policy, base, outside } = setup(t, "workspace-write");
  const link = path.join(base, "root-link");
  fs.symlinkSync(outside, link);
  const out = decide({ name: "write_file", args: { Path: path.join(link, "new.txt") } }, { ...policy, writeRoots: [link] });
  assert.equal(out.decision, "deny");
  assert.match(out.reason, /root-link is a symlink/);
});

test("the deny messages do not overstate the limits: reads name agyMcp, and the guarded names are those of the start of the run", (t) => {
  const { policy, project } = setup(t, "workspace-write");
  assert.match(decide({ name: "read_file", args: { Path: "/etc/hosts" } }, policy).reason, new RegExp(`the MCP tool descriptions in ${policy.agyMcp}`));
  const { agyMcp: _gone, ...noMcp } = policy;
  assert.ok(!/MCP/.test(decide({ name: "read_file", args: { Path: "/etc/hosts" } }, noMcp).reason));
  assert.match(decide({ name: "write_file", args: { Path: "/etc/x" } }, policy).reason, /\.git, \.codex or \.aws that was there when the run started/);
  assert.ok(project);
});

test("workspace-write: a part that cannot be checked denies the write", { skip: process.getuid() === 0 }, (t) => {
  const { policy, project } = setup(t, "workspace-write");
  const [locked] = makeDirs(project, "locked");
  fs.mkdirSync(path.join(locked, "sub"));
  fs.chmodSync(locked, 0o000);
  try {
    const out = decide({ name: "write_file", args: { Path: path.join(locked, "sub", "new.txt") } }, policy);
    assert.equal(out.decision, "deny");
    assert.match(out.reason, /cannot be checked \(EACCES\)/);
  } finally {
    fs.chmodSync(locked, 0o700);
  }
});

test("workspace-write: no part of a write path may be a config folder (an agy folder or .gemini), in any letter case, at any depth", (t) => {
  const { policy, project } = setup(t, "workspace-write");
  for (const tool of ["write_file", "multi_replace_file_content"]) {
    const write = (p) => verdict(tool, { [tool === "write_file" ? "Path" : "TargetFile"]: path.join(project, p) }, policy);
    for (const name of [".agents", ".agent", "_agents", "_agent", ".Agents", ".AGENT", "_Agents", "_aGeNtS", ".agentſ", "_AGENTſ", ".gemini", ".GEMINI", ".Gemini"]) {
      assert.equal(write(`${name}/hooks.json`), "deny", name);
      assert.equal(write(`sub/${name}/plugins/x/hooks.json`), "deny", name);
      assert.equal(write(name), "deny", name);
    }
    for (const name of ["agents", "my.agents.txt", ".agentsx", "x.agents", ".agents.md", "gemini", ".geminix", ".gemini.md"]) assert.equal(write(`${name}/x`), "allow", name);
  }
});

test("workspace-write: no write into a guarded path (a write root's .git, .codex or .aws), in any letter case; the same names elsewhere stay writable", (t) => {
  const s = setup(t, "workspace-write");
  const { project, extra } = s;
  makeDirs(project, ".git/hooks", ".codex", ".aws", "sub/.git", "vendor/.codex");
  fs.writeFileSync(path.join(extra, ".git"), "gitdir: /somewhere/else\n"); // a pointer file, as in a worktree
  const guarded = [path.join(project, ".git"), path.join(project, ".codex"), path.join(project, ".aws"), path.join(extra, ".git"), path.join(project, "no-such-path")];
  const policy = { ...s.policy, guarded };
  for (const tool of ["write_file", "edit_file", "multi_replace_file_content"]) {
    const write = (p) => decide({ name: tool, args: { [tool === "multi_replace_file_content" ? "TargetFile" : "Path"]: p } }, policy);
    for (const p of [".git/hooks/pre-commit", ".git/config", ".git", ".GIT/hooks/pre-commit", ".Git/new/deep/file", ".codex/config.toml", ".CODEX/config.toml", ".aws/config"]) {
      const out = write(path.join(project, p));
      assert.equal(out.decision, "deny", p);
      assert.match(out.reason, /stays read-only in this run, as in Codex.*not in a write root's \.git, \.codex or \.aws/, p);
    }
    assert.equal(write(`${project}/./.git//hooks/x`).decision, "deny", "with `.` and `//` in the path");
    assert.equal(write(path.join(extra, ".git")).decision, "deny", "the pointer file itself");
    assert.equal(write(path.join(extra, ".GIT")).decision, "deny", "the pointer file in another letter case");
    // Not guarded: the same names below the top of a root, a name that only looks alike, and a .git that did not exist when the turn started.
    for (const p of ["sub/.git/config", "vendor/.codex/config.toml", ".gitignore", ".github/workflows/ci.yml", ".git-old/x", "a.txt"]) assert.equal(write(path.join(project, p)).decision, "allow", p);
    assert.equal(write(path.join(extra, ".codex", "config.toml")).decision, "allow", "no .codex there when the turn started");
  }
  assert.equal(decide({ name: "write_file", args: { Path: path.join(project, ".git", "x") } }, s.policy).decision, "allow", "with no guarded path in the policy, the rule is off");

  // A write root that is a guarded path, or lies inside one: the walk starts below the root, so the path itself must say it.
  const gitRoot = path.join(project, ".git");
  for (const [roots, target] of [
    [[gitRoot, project], path.join(gitRoot, "hooks", "pre-commit")], // -C <project>/.git --add-dir <project>
    [[project, gitRoot], path.join(gitRoot, "config")],
    [[path.join(gitRoot, "hooks"), project], path.join(gitRoot, "hooks", "pre-commit")], // a root inside the guarded .git
    [[gitRoot], path.join(gitRoot, "new", "file")]
  ]) {
    const out = decide({ name: "write_file", args: { Path: target } }, { ...s.policy, writeRoots: roots, guarded: [gitRoot] });
    assert.equal(out.decision, "deny", `${roots.join(" + ")}: ${target}`);
    assert.match(out.reason, /\.git stays read-only in this run/);
  }
  // A guarded path that cannot be looked up is still found by its path, and does not stop other writes.
  const locked = path.join(project, "locked");
  makeDirs(locked, ".git");
  const lockedPolicy = { ...s.policy, writeRoots: [project, locked], guarded: [path.join(locked, ".git")] };
  if (process.getuid() !== 0) {
    fs.chmodSync(locked, 0o000);
    try {
      assert.equal(decide({ name: "write_file", args: { Path: path.join(project, "a.txt") } }, lockedPolicy).decision, "allow", "another write root still takes writes");
      assert.equal(decide({ name: "write_file", args: { Path: path.join(locked, ".git", "config") } }, lockedPolicy).decision, "deny");
    } finally {
      fs.chmodSync(locked, 0o700);
    }
  }
  const { guarded: _, ...noField } = s.policy;
  assert.throws(() => decide({ name: "write_file", args: { Path: path.join(project, "a.txt") } }, noField), "a policy without the field is an error, and the gate then denies");
});

// ---- The other classes ----

for (const mode of MODES) {
  test(`${mode}: the tools that run code outside the sandbox, delete_knowledge and the browser tools are denied`, (t) => {
    const { policy } = setup(t, mode);
    for (const name of CODE_TOOLS) assert.match(decide({ name, args: {} }, policy).reason, /outside the sandbox of this run\. Use run_command/, name);
    assert.match(decide({ name: "delete_knowledge", args: { Id: "k1" } }, policy).reason, /agy's own data/);
    for (const name of BROWSER_TOOLS) {
      const out = decide({ name, args: { Url: "file:///etc/hosts" } }, policy);
      assert.equal(out.decision, "deny", name);
      assert.match(out.reason, /no browser/, name);
    }
    assert.match(decide({ name: "open_browser_url", args: {} }, { ...policy, search: true }).reason, /search_web/);
    for (const name of ["browser", "my_browser_tool", "capture_screen"]) assert.equal(verdict(name, {}, policy), "allow", `${name} is not a browser tool by name`);
  });

  test(`${mode}: any other tool is allowed with no path argument, where null and [] count as none, and denied with one`, (t) => {
    const { policy, project } = setup(t, mode);
    for (const name of OTHER_TOOLS) {
      for (const args of [{}, undefined, { Prompt: "x", TypeName: "research" }, { Path: null }, { ImagePaths: [] }, { ImagePaths: null, TargetFile: null }]) {
        assert.deepEqual(decide({ name, args }, policy), { decision: "allow" }, `${name} ${JSON.stringify(args)}`);
      }
      for (const key of PATH_KEYS) {
        const out = decide({ name, args: { [key]: path.join(project, "a.txt") } }, policy);
        assert.equal(out.decision, "deny", `${name} ${key}`);
        assert.match(out.reason, /has a path argument, and the gate does not know whether/, `${name} ${key}`);
        assert.equal(out.detail, path.join(project, "a.txt"));
      }
      assert.equal(verdict(name, { ImagePaths: [path.join(project, "a.txt")] }, policy), "deny", `${name} ImagePaths`);
      assert.equal(verdict(name, { Path: "" }, policy), "deny", `${name}: an empty string is a path argument`);
    }
    assert.deepEqual(decide({ name: "finish", args: { output: {} } }, policy), { decision: "allow" });
  });

  test(`${mode}: a path value of the wrong type is denied, whatever the class`, (t) => {
    const { policy, project } = setup(t, mode);
    const good = path.join(project, "a.txt");
    for (const [name, args] of [
      ["read_file", { Path: 42 }],
      ["read_file", { Path: good, AbsolutePath: {} }],
      ["view_file", { AbsolutePath: [good] }],
      ["generate_image", { ImagePaths: good }],
      ["generate_image", { ImagePaths: [good, 7] }],
      ["write_file", { Path: good, TargetFile: false }],
      ["run_command", { CommandLine: "ls", Path: { x: 1 } }],
      ["invoke_subagent", { Prompt: "x", ImagePaths: "x" }],
      ["call_mcp_tool", { SearchDirectory: 0 }],
      ["ask_question", { DirectoryPath: ["/"] }],
      ["search_web", { query: "x", Path: true }]
    ]) {
      const out = decide({ name, args }, { ...policy, search: true });
      assert.equal(out.decision, "deny", `${name} ${JSON.stringify(args)}`);
      assert.match(out.reason, /must be (a string|a list of strings)/, `${name} ${JSON.stringify(args)}`);
    }
  });
}

// ---- The gate as a process ----

test("the gate as a process: it prints the decision, and logs each denied call as one JSON line", (t) => {
  const { policy, project, run } = setup(t, "read-only");
  const policyFile = path.join(run, "control", "policy.json");
  fs.writeFileSync(policyFile, JSON.stringify(policy));
  const call = (name, args) => JSON.stringify({ hookEventName: "PreToolUse", conversationId: "c-1", toolCall: { id: "1", name, args } });

  assert.deepEqual(gate(policyFile, call("read_file", { Path: path.join(project, "a.txt") })), { status: 0, out: { decision: "allow" } });
  assert.deepEqual(gate(policyFile, call("invoke_subagent", { Prompt: "x" })), { status: 0, out: { decision: "allow" } });
  const wrapped = gate(policyFile, call("run_command", { CommandLine: "pwd" }));
  assert.equal(wrapped.status, 0);
  assert.deepEqual(wrapped.out, { decision: "allow", overwrite: { CommandLine: wrapCommand("pwd", policy), Cwd: project, BypassSandbox: false } });
  assert.ok(!fs.existsSync(policy.log), "an allowed call is not logged");

  const denied = [
    gate(policyFile, call("write_file", { Path: path.join(project, "new.txt"), Content: "x" })),
    gate(policyFile, call("run_command", { CommandLine: "sleep 5", IsDaemon: true })),
    gate(policyFile, call("ask_question", { Question: "?" })),
    gate(policyFile, call("list_dir", { DirectoryPath: "/" }))
  ];
  for (const d of denied) {
    assert.equal(d.status, 0);
    assert.deepEqual(Object.keys(d.out), ["decision", "reason"]);
    assert.equal(d.out.decision, "deny");
  }
  const lines = fs.readFileSync(policy.log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(lines, [
    { tool: "write_file", detail: path.join(project, "new.txt"), reason: denied[0].out.reason },
    { tool: "run_command", detail: "sleep 5", reason: denied[1].out.reason },
    { tool: "ask_question", reason: denied[2].out.reason },
    { tool: "list_dir", detail: "/", reason: denied[3].out.reason }
  ]);
});

test("a deny stands when the gate log cannot be written", (t) => {
  const { policy, run } = setup(t, "read-only");
  const policyFile = path.join(run, "control", "policy.json");
  fs.writeFileSync(policyFile, JSON.stringify({ ...policy, log: path.join(run, "no such folder", "gate.log") }));
  const r = gate(policyFile, JSON.stringify({ toolCall: { name: "ask_question", args: {} } }));
  assert.equal(r.status, 0);
  assert.equal(r.out.decision, "deny");
  assert.ok(!fs.existsSync(path.join(run, "no such folder")));
});

test("the gate fails closed: a missing or broken policy, a policy with no known mode, bad input, or an error in the gate gives a deny", (t) => {
  const { policy, run } = setup(t, "workspace-write");
  const policyFile = path.join(run, "control", "policy.json");
  const call = JSON.stringify({ toolCall: { name: "run_command", args: { CommandLine: "ls" } } });
  const other = JSON.stringify({ toolCall: { name: "invoke_subagent", args: { Prompt: "x" } } });
  const isDeny = (r, label) => {
    assert.equal(r.status, 0, label);
    assert.equal(r.out.decision, "deny", label);
    assert.match(r.out.reason, /gate of this run failed/, label);
  };
  isDeny(gate(null, call), "no policy argument");
  isDeny(gate(null, other), "no policy argument, a tool that is allowed by default");
  isDeny(gate(policyFile, call), "a missing policy file");
  isDeny(gate(policyFile, other), "a missing policy file, a tool that is allowed by default");
  fs.writeFileSync(policyFile, "not json");
  isDeny(gate(policyFile, call), "a policy that does not parse");
  for (const broken of [{}, { ...policy, mode: undefined }, { ...policy, mode: "full-access" }, { ...policy, mode: "danger-full-access" }, null, []]) {
    fs.writeFileSync(policyFile, JSON.stringify(broken));
    isDeny(gate(policyFile, call), `policy ${JSON.stringify(broken).slice(0, 60)}`);
    isDeny(gate(policyFile, other), `policy ${JSON.stringify(broken).slice(0, 60)}, a tool that is allowed by default`);
  }
  fs.writeFileSync(policyFile, JSON.stringify({ mode: "read-only" }));
  isDeny(gate(policyFile, call), "a policy with no fields: the wrapper cannot be built");
  isDeny(gate(policyFile, JSON.stringify({ toolCall: { name: "read_file", args: { Path: "/etc/hosts" } } })), "a policy with no roots");
  fs.writeFileSync(policyFile, JSON.stringify(policy));
  for (const input of ["", "not json", "{}", JSON.stringify({ toolCall: {} }), JSON.stringify({ toolCall: { name: 7 } })]) {
    isDeny(gate(policyFile, input), `input ${JSON.stringify(input)}`);
  }
  assert.equal(gate(policyFile, call).out.decision, "allow", "the same gate allows a good call");
  assert.throws(() => decide({ name: "finish", args: {} }, { ...policy, mode: undefined }), /no known mode/);
});

// ---- Findings of the code review (gate, sandbox and policy) ----

for (const mode of MODES) {
  test(`${mode}: read_file needs the path as written inside a root or files/, not only its real path`, (t) => {
    const { policy, project, outside } = setup(t, mode);
    const read = (p, pol = policy) => verdict("read_file", { Path: p }, pol);
    fs.symlinkSync(path.join(project, "a.txt"), path.join(outside, "link-in"));
    assert.equal(read(path.join(outside, "link-in")), "deny", "a link outside the roots to a file in a root");
    fs.mkdirSync(path.join(project, "sub"));
    assert.equal(read(`${project}/sub/../a.txt`), "deny", "a `..` part, also one that stays inside");
    assert.equal(read(`${project}//sub/./../a.txt`), "deny");
    assert.equal(read(`${project}/./a.txt`), "allow", "a `.` part is harmless");
    assert.equal(read(`${project}//a.txt`), "allow");
    const alias = `/System/Volumes/Data${project}/a.txt`;
    if (fs.existsSync(alias)) assert.equal(read(alias), "deny", "the long spelling of a root is not the root as written");
  });
}
