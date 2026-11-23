import { test } from "node:test";
import assert from "node:assert/strict";
import { USAGE, parseArgs } from "../scripts/lib/args.mjs";

const isUsage = (pattern) => (err) => err.reason === "usage" && err.exitCode === 2 && pattern.test(err.message);

test("exec with no flags: read-only, the current folder, Neon at high, and a new thread", () => {
  assert.deepEqual(parseArgs(["exec"]), {
    search: false,
    json: false,
    project: null,
    mode: "read-only",
    addDirs: [],
    readRoots: [],
    network: false,
    model: "gemini-4-neon-high",
    output: null,
    schema: null,
    files: [],
    threadId: null
  });
  assert.deepEqual(parseArgs(["exec", "-"]), parseArgs(["exec"]), "`-` and no prompt both read stdin");
});

test("the recipe line of the conduct skill parses, with `-` last", () => {
  const options = parseArgs(
    ["exec", "--skip-git-repo-check", "--json", "-C", "/my proj", "-s", "workspace-write", "-m", "gemini-4-argon", "-c", "model_reasoning_effort=medium", "-o", "/t/out.md", "-"]
  );
  assert.equal(options.json, true);
  assert.equal(options.project, "/my proj");
  assert.equal(options.mode, "workspace-write");
  assert.equal(options.model, "gemini-4-argon-medium");
  assert.equal(options.output, "/t/out.md");
  assert.equal(options.threadId, null);
});

test("the follow-up line parses: access flags before `resume <thread_id>`, the other flags after", () => {
  const options = parseArgs(
    ["exec", "-C", "/p", "-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "--add-dir", "/t/job", "--read-root", "/in", "resume", "3e5c388c-142f-418f-a224-643c13efbddc", "--skip-git-repo-check", "--json", "-m", "gemini-4-hydrogen", "-c", "model_reasoning_effort=low", "-o", "/t/out-2.md", "-"]
  );
  assert.equal(options.threadId, "3e5c388c-142f-418f-a224-643c13efbddc");
  assert.equal(options.network, true);
  assert.deepEqual(options.addDirs, ["/t/job"]);
  assert.deepEqual(options.readRoots, ["/in"]);
  assert.equal(options.model, "gemini-4-hydrogen-low");
  assert.equal(parseArgs(["exec", "resume", "abc"]).mode, "read-only", "without -s, a follow-up is read-only");
});

test("--add-dir, --read-root and -i may repeat, and keep their order", () => {
  const options = parseArgs(["exec", "-s", "workspace-write", "--add-dir", "a", "--read-root", "r1", "-i", "x.png", "--add-dir", "b", "-i", "y.pdf", "--read-root", "r2"]);
  assert.deepEqual(options.addDirs, ["a", "b"]);
  assert.deepEqual(options.readRoots, ["r1", "r2"]);
  assert.deepEqual(options.files, ["x.png", "y.pdf"]);
});

test("the model ID is the family and the effort, and neither is checked: agy refuses an unknown ID", () => {
  assert.equal(parseArgs(["exec", "-m", "gemini-4-neon", "-c", "model_reasoning_effort=xhigh"]).model, "gemini-4-neon-xhigh");
  assert.equal(parseArgs(["exec", "-c", "model_reasoning_effort=ultra"]).model, "gemini-4-neon-ultra");
  assert.equal(parseArgs(["exec", "-m", "gemini-4-neon-high"]).model, "gemini-4-neon-high-high", "a full ID in -m");
  assert.equal(parseArgs(["exec", "-m", "x=y", "-c", "model_reasoning_effort=a=b"]).model, "x=y-a=b");
});

test("--search goes before exec, and turns search on", () => {
  assert.equal(parseArgs(["--search", "exec", "-"]).search, true);
  assert.throws(() => parseArgs(["exec", "--search"]), isUsage(/--search goes before exec/));
  assert.throws(() => parseArgs(["exec", "-", "--search"]), isUsage(/--search goes before exec/));
});

test("--add-dir and the network key in each of the three modes: refused in read-only, accepted in workspace-write and danger-full-access", () => {
  const withBoth = (mode) => parseArgs(["exec", "-s", mode, "--add-dir", "/x", "-c", "sandbox_workspace_write.network_access=true"]);
  for (const mode of ["workspace-write", "danger-full-access"]) {
    const options = withBoth(mode);
    assert.equal(options.mode, mode);
    assert.deepEqual(options.addDirs, ["/x"]);
    assert.equal(options.network, true);
  }
  assert.throws(() => withBoth("read-only"), isUsage(/--add-dir needs -s workspace-write or danger-full-access/));
  assert.throws(() => parseArgs(["exec", "-s", "read-only", "-c", "sandbox_workspace_write.network_access=true"]), isUsage(/needs -s workspace-write or danger-full-access/));
  assert.equal(parseArgs(["exec", "-s", "danger-full-access", "-c", "sandbox_workspace_write.network_access=false"]).network, false, "false is accepted too");
  assert.deepEqual(parseArgs(["exec", "-s", "danger-full-access"]).addDirs, []);
  assert.match(USAGE, /danger-full-access/);
});

test("--output-schema, the network key with false, and --skip-git-repo-check", () => {
  assert.equal(parseArgs(["exec", "--output-schema", "s.json"]).schema, "s.json");
  assert.equal(parseArgs(["exec", "-c", "sandbox_workspace_write.network_access=false"]).network, false, "false is fine in read-only");
  assert.equal(parseArgs(["exec", "-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=false"]).network, false);
  assert.deepEqual(parseArgs(["exec", "--skip-git-repo-check"]), parseArgs(["exec"]), "accepted, no effect");
});

test("--help alone, before or after exec; with any other argument it is a wrong call, and -h is no flag", () => {
  assert.deepEqual(parseArgs(["--help"]), { help: true });
  assert.deepEqual(parseArgs(["exec", "--help"]), { help: true });
  assert.match(USAGE, /antigravity \[--search\] exec/);
  for (const argv of [["-h"], ["exec", "-h"], ["exec", "--json", "-h"], ["exec", "--json", "--help"], ["exec", "--help", "--json"], ["--help", "exec"], ["--search", "--help"], ["exec --help"], ["exec", "", "--help"], ["--help", ""]]) {
    assert.throws(() => parseArgs(argv), (err) => err.reason === "usage" && err.exitCode === 2, argv.join(" "));
  }
});

test("a call that is wrong is a usage error (exit 2)", () => {
  const bad = [
    [[], /only command is `exec`/],
    [["review"], /only command is `exec`/],
    [["--json", "exec"], /only command is `exec`/],
    [["exec", "do this"], /prompt comes on stdin/],
    [["exec", "-", "extra"], /prompt comes on stdin/],
    [["exec", "constructor"], /prompt comes on stdin/],
    [["exec", "-", "-"], /`-` is given twice/],
    [["exec", "-s", "workspace"], /-s must be read-only, workspace-write or danger-full-access/],
    [["exec", "-s", "Danger-Full-Access"], /-s must be/],
    [["exec", "-s", "full-access"], /-s must be/],
    [["exec", "-s"], /-s needs a value/],
    [["exec", "-C", ""], /-C needs a value/],
    [["exec", "-m"], /-m needs a value/],
    [["exec", "--add-dir", "/x"], /--add-dir needs -s workspace-write or danger-full-access/],
    [["exec", "-s", "read-only", "--add-dir", "/x"], /--add-dir needs -s workspace-write or danger-full-access/],
    [["exec", "-c", "sandbox_workspace_write.network_access=true"], /needs -s workspace-write or danger-full-access/],
    [["exec", "-s", "danger-full-access", "-c", "sandbox_workspace_write.network_access=yes"], /must be true or false/],
    [["exec", "-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=yes"], /must be true or false/],
    [["exec", "-c", "sandbox_mode=danger-full-access"], /Unknown -c key: sandbox_mode/],
    [["exec", "-c", "model_reasoning_effort"], /needs a value/],
    [["exec", "-c", "model_reasoning_effort="], /needs a value/],
    [["exec", "-c", "toString=x"], /Unknown -c key/],
    [["exec", "-c"], /-c needs a value/],
    [["exec", "--full-auto"], /Unknown flag: --full-auto/],
    [["exec", "--dangerously-bypass-approvals-and-sandbox"], /Unknown flag/],
    [["exec", "--dangerously-skip-permissions"], /Unknown flag/],
    [["exec", "--add-dir=/x"], /Unknown flag/],
    [["exec", "--sandbox", "read-only"], /Unknown flag: --sandbox/],
    [["exec", "--"], /Unknown flag/],
    [["exec", "-C", "/a", "-C", "/b"], /-C is given twice/],
    [["exec", "-s", "read-only", "-s", "workspace-write"], /-s is given twice/],
    [["exec", "-m", "a", "-m", "b"], /-m is given twice/],
    [["exec", "-o", "a", "-o", "b"], /-o is given twice/],
    [["exec", "-c", "model_reasoning_effort=low", "-c", "model_reasoning_effort=high"], /given twice/],
    [["exec", "resume"], /resume needs a value/],
    [["exec", "resume", "a", "resume", "b"], /`resume` is given twice/]
  ];
  for (const [argv, pattern] of bad) assert.throws(() => parseArgs(argv), isUsage(pattern), argv.join(" "));
});
