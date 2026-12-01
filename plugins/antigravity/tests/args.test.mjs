import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../scripts/lib/args.mjs";
import { THREAD, isUsage } from "./helpers.mjs";

// `exec` with the one required flag, -o, and `args`.
const exec = (...args) => parseArgs(["exec", "-o", "out.md", ...args]);

test("exec with only -o: read-only, the current folder, Neon at high, and a new thread", () => {
  assert.deepEqual(exec(), {
    search: false,
    untrusted: false,
    project: null,
    mode: "read-only",
    addDirs: [],
    readRoots: [],
    network: false,
    model: "gemini-4-neon-high",
    output: "out.md",
    schema: null,
    files: [],
    threadId: null
  });
  assert.deepEqual(exec("-"), exec(), "`-` and no `-` both read stdin");
  assert.deepEqual(exec("--json", "--skip-git-repo-check"), exec(), "--json and --skip-git-repo-check have no effect");
});

test("-o is required", () => {
  for (const argv of [["exec"], ["exec", "-"], ["exec", "--json", "-C", "/p", "-"], ["--search", "exec", "resume", THREAD]]) {
    assert.throws(() => parseArgs(argv), isUsage(/-o <file> is required/), argv.join(" "));
  }
});

test("the recipe line of conduct parses, with `-` last", () => {
  const options = parseArgs(
    ["exec", "--skip-git-repo-check", "--json", "-C", "/my proj", "-s", "workspace-write", "-m", "gemini-4-carbon", "-c", "model_reasoning_effort=medium", "-o", "/t/out.md", "-"]
  );
  assert.equal(options.project, "/my proj");
  assert.equal(options.mode, "workspace-write");
  assert.equal(options.model, "gemini-4-carbon-medium");
  assert.equal(options.output, "/t/out.md");
  assert.equal(options.threadId, null);
});

test("the follow-up line parses: access flags before `resume <thread_id>`, the other flags after", () => {
  const options = parseArgs(
    ["exec", "-C", "/p", "-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "--add-dir", "/t/job", "--read-root", "/in", "resume", THREAD, "--skip-git-repo-check", "--json", "-m", "gemini-4-hydrogen", "-c", "model_reasoning_effort=low", "-o", "/t/out-2.md", "-"]
  );
  assert.equal(options.threadId, THREAD);
  assert.equal(options.network, true);
  assert.deepEqual(options.addDirs, ["/t/job"]);
  assert.deepEqual(options.readRoots, ["/in"]);
  assert.equal(options.model, "gemini-4-hydrogen-low");
  assert.equal(exec("resume", "abc").mode, "read-only", "without -s, a follow-up is read-only");
});

test("--add-dir, --read-root and -i may repeat, and keep their order", () => {
  const options = exec("-s", "workspace-write", "--add-dir", "a", "--read-root", "r1", "-i", "x.png", "--add-dir", "b", "-i", "y.pdf", "--read-root", "r2");
  assert.deepEqual(options.addDirs, ["a", "b"]);
  assert.deepEqual(options.readRoots, ["r1", "r2"]);
  assert.deepEqual(options.files, ["x.png", "y.pdf"]);
});

test("-c may appear once per key: both keys together parse, one key twice exits 2", () => {
  const options = exec("-s", "workspace-write", "-c", "model_reasoning_effort=low", "-c", "sandbox_workspace_write.network_access=true");
  assert.equal(options.model, "gemini-4-neon-low");
  assert.equal(options.network, true);
  assert.throws(() => exec("-c", "model_reasoning_effort=low", "-c", "model_reasoning_effort=high"), isUsage(/-c model_reasoning_effort is given twice/));
  assert.throws(() => exec("-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "-c", "sandbox_workspace_write.network_access=true"), isUsage(/given twice/));
});

test("the model ID is the family and the effort, and neither is checked: agy refuses an unknown ID", () => {
  assert.equal(exec("-m", "gemini-4-neon", "-c", "model_reasoning_effort=xhigh").model, "gemini-4-neon-xhigh");
  assert.equal(exec("-c", "model_reasoning_effort=ultra").model, "gemini-4-neon-ultra");
  assert.equal(exec("-m", "gemini-4-neon-high").model, "gemini-4-neon-high-high", "a full ID in -m");
  assert.equal(exec("-m", "x=y", "-c", "model_reasoning_effort=a=b").model, "x=y-a=b");
});

test("--untrusted makes a run untrusted, once; --search does too, and both together are no double", () => {
  assert.equal(exec().untrusted, false);
  assert.deepEqual([exec("--untrusted").untrusted, exec("--untrusted").search], [true, false]);
  assert.deepEqual([parseArgs(["--search", "exec", "-o", "o"]).untrusted, parseArgs(["--search", "exec", "-o", "o"]).search], [true, true]);
  assert.equal(parseArgs(["--search", "exec", "--untrusted", "-o", "o"]).untrusted, true);
  assert.throws(() => exec("--untrusted", "--untrusted"), isUsage(/--untrusted is given twice/));
  assert.throws(() => parseArgs(["--search", "exec", "--untrusted", "-o", "o", "--untrusted"]), isUsage(/--untrusted is given twice/));
});

test("--search goes before exec, and turns search on", () => {
  assert.equal(parseArgs(["--search", "exec", "-o", "o", "-"]).search, true);
  assert.throws(() => exec("--search"), isUsage(/--search goes before exec/));
  assert.throws(() => exec("-", "--search"), isUsage(/--search goes before exec/));
});

test("two modes: --add-dir and the network key only with workspace-write; danger-full-access exits 2", () => {
  const options = exec("-s", "workspace-write", "--add-dir", "/x", "-c", "sandbox_workspace_write.network_access=true");
  assert.equal(options.mode, "workspace-write");
  assert.deepEqual(options.addDirs, ["/x"]);
  assert.equal(options.network, true);
  assert.throws(() => exec("--add-dir", "/x"), isUsage(/--add-dir needs -s workspace-write\./));
  assert.throws(() => exec("-s", "read-only", "-c", "sandbox_workspace_write.network_access=true"), isUsage(/needs -s workspace-write\./));
  assert.throws(() => exec("-s", "danger-full-access"), isUsage(/-s must be read-only or workspace-write, not danger-full-access/));
  assert.throws(() => exec("-s", "danger-full-access", "--add-dir", "/x"), isUsage(/-s must be/));
});

test("the network key takes only true: false, or any other value, exits 2 in every mode", () => {
  for (const mode of ["read-only", "workspace-write"]) {
    for (const value of ["false", "yes", "TRUE", "1"]) {
      assert.throws(() => exec("-s", mode, "-c", `sandbox_workspace_write.network_access=${value}`), isUsage(/takes only true/), `${mode} ${value}`);
    }
  }
});

test("--output-schema gives the schema", () => {
  assert.equal(exec("--output-schema", "s.json").schema, "s.json");
});

test("a flag that the table does not mark `May repeat` exits 2 when given twice, the switches with no effect too", () => {
  for (const [argv, pattern] of [
    [["--json", "--json"], /--json is given twice/],
    [["--skip-git-repo-check", "--skip-git-repo-check"], /--skip-git-repo-check is given twice/],
    [["-", "-"], /- is given twice/],
    [["-C", "/a", "-C", "/b"], /-C is given twice/],
    [["-s", "read-only", "-s", "workspace-write"], /-s is given twice/],
    [["-m", "a", "-m", "b"], /-m is given twice/],
    [["-o", "a"], /-o is given twice/],
    [["--output-schema", "a", "--output-schema", "b"], /--output-schema is given twice/],
    [["resume", "a", "resume", "b"], /resume is given twice/]
  ]) {
    assert.throws(() => exec(...argv), isUsage(pattern), argv.join(" "));
  }
});

test("--help, -h and any other unknown flag exit 2, and the message points to the design", () => {
  for (const argv of [["--help"], ["exec", "--help"], ["exec", "-o", "o", "--help"], ["exec", "-h"], ["--help", "exec"], ["--search", "--help"], ["exec --help"]]) {
    assert.throws(() => parseArgs(argv), (err) => err.reason === "usage" && err.exitCode === 2, argv.join(" "));
  }
  assert.throws(() => exec("--help"), isUsage(/Unknown flag: --help\. The flags are in docs\/design\.md, section 3\./));
});

test("a call that is wrong is a usage error (exit 2)", () => {
  const bad = [
    [[], /only command is `exec`/],
    [["review"], /only command is `exec`/],
    [["--json", "exec"], /only command is `exec`/],
    [["exec", "-o", "o", "do this"], /prompt comes on stdin/],
    [["exec", "-o", "o", "-", "extra"], /prompt comes on stdin/],
    [["exec", "-o", "o", "constructor"], /prompt comes on stdin/],
    [["exec", "-o", "o", "-s", "workspace"], /-s must be read-only or workspace-write/],
    [["exec", "-o", "o", "-s", "Workspace-Write"], /-s must be/],
    [["exec", "-s"], /-s needs a value/],
    [["exec", "-C", ""], /-C needs a value/],
    [["exec", "-m"], /-m needs a value/],
    [["exec", "-o", "o", "-c", "sandbox_mode=danger-full-access"], /Unknown -c key: sandbox_mode/],
    [["exec", "-o", "o", "-c", "model_reasoning_effort"], /needs a value/],
    [["exec", "-o", "o", "-c", "model_reasoning_effort="], /needs a value/],
    [["exec", "-o", "o", "-c", "toString=x"], /Unknown -c key/],
    [["exec", "-c"], /-c needs a value/],
    [["exec", "-o", "o", "--full-auto"], /Unknown flag: --full-auto/],
    [["exec", "-o", "o", "--dangerously-bypass-approvals-and-sandbox"], /Unknown flag/],
    [["exec", "-o", "o", "--dangerously-skip-permissions"], /Unknown flag/],
    [["exec", "-o", "o", "--add-dir=/x"], /Unknown flag/],
    [["exec", "-o", "o", "--sandbox", "read-only"], /Unknown flag: --sandbox/],
    [["exec", "-o", "o", "--"], /Unknown flag/],
    [["exec", "resume"], /resume needs a value/]
  ];
  for (const [argv, pattern] of bad) assert.throws(() => parseArgs(argv), isUsage(pattern), argv.join(" "));
});

test("a flag that takes a value refuses a value that starts with `-`: a flag, an unknown flag, or the stdin mark", () => {
  const bad = [
    [["exec", "-o", "--json", "-"], /-o needs a value, and --json starts with "-"/],
    [["exec", "-o", "-C", "/p"], /-o needs a value, and -C starts with "-"/],
    [["exec", "-C", "-s", "read-only"], /-C needs a value, and -s starts with "-"/],
    [["exec", "-m", "--skip-git-repo-check"], /-m needs a value/],
    [["exec", "--output-schema", "-o", "x"], /--output-schema needs a value/],
    [["exec", "-s", "workspace-write", "--add-dir", "--read-root", "/x"], /--add-dir needs a value/],
    [["exec", "-i", "-i", "a.png"], /-i needs a value/],
    [["exec", "-c", "-c", "model_reasoning_effort=low"], /-c needs a value/],
    [["exec", "resume", "--json"], /resume needs a value/],
    [["exec", "-o", "--search"], /-o needs a value/],
    [["exec", "-o", "--help"], /-o needs a value/],
    // The recipe line with the file of -o left out: `-` is the stdin mark, not a file named `-`.
    [["exec", "--json", "-C", "/p", "-o", "-"], /-o needs a value, and - starts with "-".*write \.\/-/],
    [["exec", "-o", "-h"], /-o needs a value/],
    [["exec", "-o", "--sandbox"], /-o needs a value/],
    [["exec", "-o", "-x.md"], /-o needs a value/],
    [["exec", "-i", "-"], /-i needs a value/]
  ];
  for (const [argv, pattern] of bad) assert.throws(() => parseArgs(argv), isUsage(pattern), argv.join(" "));
  // A file of such a name still has a spelling.
  assert.equal(parseArgs(["exec", "-o", "./--json"]).output, "./--json");
  assert.equal(parseArgs(["exec", "-o", "./-"]).output, "./-");
  assert.equal(parseArgs(["exec", "-o", "/t/-x.md", "-"]).output, "/t/-x.md");
});
