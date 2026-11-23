// Tests of the CLI as a process: bin/antigravity runs with a stand-in for agy
// on its PATH (tests/fake-agy.mjs), a temp HOME and a temp state root. The
// state root is in /private/tmp, outside $TMPDIR, as the real one is: real agy
// treated a run folder under $TMPDIR in another way (it applied the gate's
// Cwd only there), and that hid a bug.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { PLUGIN_ROOT, makeDirs, tempDir } from "./helpers.mjs";

const BIN = path.join(PLUGIN_ROOT, "bin", "antigravity");
const FAKE_AGY = path.join(PLUGIN_ROOT, "tests", "fake-agy.mjs");
const INIT = (id = "conv-1") => ({ type: "thread.started", thread_id: id });

function setup(t, scenario = {}) {
  const base = tempDir(t);
  const [project, home, bin, job] = makeDirs(base, "my proj", "home", "bin", "job");
  fs.writeFileSync(path.join(project, "notes.txt"), "project file\n");
  fs.symlinkSync(FAKE_AGY, path.join(bin, "agy"));
  const record = path.join(base, "record.json");
  const scenarioFile = path.join(base, "scenario.json");
  const setScenario = (s) => fs.writeFileSync(scenarioFile, JSON.stringify({ record, ...s }));
  setScenario(scenario);
  const stateRoot = fs.mkdtempSync("/private/tmp/antigravity-test-state-");
  t.after(() => fs.rmSync(stateRoot, { recursive: true, force: true }));
  const env = {
    PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: home,
    ANTIGRAVITY_COMPANION_HOME: stateRoot,
    FAKE_AGY: scenarioFile,
    LANG: "en_US.UTF-8",
    TERM: "xterm-256color",
    SECRET_TOKEN: "s3cret"
  };
  const cli = (args, { input = "Say hi.\n", cwd = project, extraEnv = {} } = {}) => {
    fs.rmSync(record, { force: true });
    const r = spawnSync(process.execPath, [BIN, ...args], { input, cwd, env: { ...env, ...extraEnv }, encoding: "utf8" });
    const lines = r.stdout.split("\n").filter(Boolean);
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, lines, last: lines.length > 0 ? lines.at(-1) : null };
  };
  const recorded = () => (fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, "utf8")) : null);
  return { base, project, home, bin, job, stateRoot, env, record, cli, recorded, setScenario };
}

// The last stdout line of a failed --json call.
function failedLine(r, reason, threadId = null) {
  const last = JSON.parse(r.last);
  assert.equal(last.type, "turn.failed");
  assert.equal(last.thread_id, threadId);
  assert.equal(last.error.reason, reason);
  assert.equal(typeof last.error.message, "string");
  assert.equal(r.stderr.split("\n")[0], last.error.message, "the CLI's own line is first on stderr");
  return last.error.message;
}

test("a turn with --json: thread.started first, agy's events as they are, turn.completed last, the answer in -o, nothing on stderr", (t) => {
  const steps = [{ step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { parameters: { CommandLine: "ls" } } }];
  const { project, job, stateRoot, cli, recorded } = setup(t, { steps, result: { response: "All good.\nTwo lines.\n" } });
  const out = path.join(job, "out.md");
  const r = cli(["exec", "--skip-git-repo-check", "--json", "-C", project, "-s", "read-only", "-m", "gemini-4-hydrogen", "-c", "model_reasoning_effort=low", "-o", out, "-"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.deepEqual(JSON.parse(r.lines[0]), INIT());
  assert.deepEqual(JSON.parse(r.last), { type: "turn.completed", thread_id: "conv-1" });
  const events = r.lines.slice(1, -1).map((line) => JSON.parse(line));
  assert.deepEqual(events.map((e) => e.event), ["init", "step_update", "result"]);
  assert.ok(events.every((e) => !("type" in e)), "agy's events have an event key and no type key");
  assert.deepEqual(events[1].step_update.tool_info, steps[0].tool_info);
  assert.equal(fs.readFileSync(out, "utf8"), "All good.\nTwo lines.\n");

  const { argv, cwd, stdin, policy } = recorded();
  const runDir = fs.realpathSync(cwd);
  assert.match(path.relative(fs.realpathSync(stateRoot), runDir), /^runs\/[0-9a-f]{16}$/, "agy runs in a run folder");
  assert.deepEqual(argv, [
    "--model=gemini-4-hydrogen-low",
    `--add-dir=${project}`,
    "--input-format=stream-json",
    "--output-format=stream-json",
    "--disable-slash-commands",
    '--settings={"agentMode":"","permissions":{"allow":["command(/usr/bin/sandbox-exec)","mcp(*)"]}}',
    "--print-timeout=7200s"
  ]);
  assert.equal(fs.readFileSync(path.join(stateRoot, "threads", "conv-1"), "utf8").trim(), path.basename(runDir));
  assert.equal(policy.mode, "read-only");
  assert.equal(policy.project, project);
  assert.equal(policy.search, false);
  assert.deepEqual(Object.keys(policy.env), ["PATH", "HOME", "TMPDIR", "LANG", "TERM", "USER", "LOGNAME", "SHELL"], "no SECRET_TOKEN");

  // The prompt: the caller's bytes, then the run rules.
  const message = JSON.parse(stdin);
  assert.equal(message.event, "user");
  const content = message.message.content;
  assert.ok(content.startsWith("Say hi.\n\n\n---\nRun rules."));
  assert.ok(content.includes(`The project is \`${project}\`. Commands start in the project; use \`cd\` for another folder.`));
  assert.ok(content.includes("Folders you may write in: none (this run is read-only)."));
  assert.ok(content.includes("Attached files, to read with read_file: none."));
  for (const rule of ["Use `$TMPDIR` for temp files", "A background process ends when its command ends", "Do not start a command that never ends", "A denied tool call cannot be approved", "If you make an image, give its full path in your answer."]) {
    assert.ok(content.includes(rule), rule);
  }
  assert.ok(!content.includes("{{"), "no placeholder is left");
  assert.ok(fs.existsSync(policy.profile), "a sandbox mode writes the profile");
});

test("without --json, stdout gets only the final answer", (t) => {
  const { cli } = setup(t, { result: { response: "Just the answer." } });
  const r = cli(["exec", "-"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "Just the answer.\n");
  assert.equal(r.stderr, "");
});

test("the recipe line of the design runs as written, with antigravity found on PATH", (t) => {
  const { project, job, env } = setup(t);
  const prompt = `Line one with 'quotes', "double" and $(touch ${job}/INJECTED) and \`backticks\`.\nLine two.`;
  const script =
    `ps -o pgid=,lstart= -p $$ > '${job}/pgid'; tee '${job}/prompt.md' <<'EOF_8K2JQ0ZT' | antigravity exec --skip-git-repo-check --json -C '${project}' -s read-only -m gemini-4-hydrogen -c model_reasoning_effort=low -o '${job}/out.md' - > '${job}/out.jsonl'\n` +
    `${prompt}\nEOF_8K2JQ0ZT\n`;
  const r = spawnSync("/bin/zsh", ["-c", script], { env: { ...env, PATH: `${path.join(PLUGIN_ROOT, "bin")}:${env.PATH}` }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const lines = fs.readFileSync(path.join(job, "out.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(lines[0], INIT());
  assert.deepEqual(lines.at(-1), { type: "turn.completed", thread_id: "conv-1" });
  assert.equal(fs.readFileSync(path.join(job, "out.md"), "utf8"), "the answer\n");
  assert.equal(fs.readFileSync(path.join(job, "prompt.md"), "utf8"), `${prompt}\n`, "tee saved the caller's own bytes");
  assert.match(fs.readFileSync(path.join(job, "pgid"), "utf8"), /^\s*\d+ \w{3} /);
  assert.ok(!fs.existsSync(path.join(job, "INJECTED")));
});

test("workspace-write, --add-dir, --read-root, the network key and --search reach the policy, the profile, the settings and agy", (t) => {
  const { base, project, job, cli, recorded } = setup(t, { hooks: [{ name: "run_command", args: { CommandLine: "echo 'hi'" } }, { name: "search_web", args: { query: "x" } }] });
  const [input] = makeDirs(base, "in put");
  const r = cli(["--search", "exec", "--json", "-s", "workspace-write", "--add-dir", job, "--read-root", input, "-c", "sandbox_workspace_write.network_access=true"]);
  assert.equal(r.status, 0, r.stderr);
  const { argv, cwd, policy, hooks, stdin } = recorded();
  assert.deepEqual(argv.slice(0, 4), ["--model=gemini-4-neon-high", `--add-dir=${project}`, `--add-dir=${input}`, `--add-dir=${job}`]);
  assert.ok(argv.includes(`--settings=${JSON.stringify({ agentMode: "", permissions: { allow: ["command(/usr/bin/sandbox-exec)", `write_file(${project})`, `write_file(${job})`, "mcp(*)"] } })}`));
  assert.ok(!argv.includes("--dangerously-skip-permissions"));
  assert.equal(policy.mode, "workspace-write");
  assert.equal(policy.project, project, "the default project is the current folder");
  assert.deepEqual(policy.readRoots, [project, input]);
  assert.deepEqual(policy.writeRoots, [project, job]);
  assert.equal(policy.search, true);
  const profile = fs.readFileSync(policy.profile, "utf8");
  assert.ok(!profile.includes("(deny network*)"));
  assert.ok(profile.includes(`(subpath "${job}")`));
  assert.ok(JSON.parse(stdin).message.content.includes(`Folders you may write in: \`${project}\`, \`${job}\`.`));
  // The hook that agy would run: the run folder's own gate, through sh -c.
  assert.equal(hooks[0].decision, "allow");
  assert.equal(hooks[0].overwrite.Cwd, project);
  assert.ok(hooks[0].overwrite.CommandLine.startsWith(`/usr/bin/sandbox-exec -f '${policy.profile}' /usr/bin/env -i -C '${project}' `));
  assert.ok(hooks[0].overwrite.CommandLine.includes(`'HOME=${path.join(fs.realpathSync(cwd), "scratch")}'`));
  assert.deepEqual(hooks[1], { decision: "allow" }, "search_web with --search");
});

// A second sandbox-exec fails inside a sandbox, so these runs are skipped when the tests themselves run in one.
const canSandbox = spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0;

for (const mode of ["read-only", "workspace-write"]) {
  test(`${mode}: a command starts in the project also when agy starts it in the run folder, and its exit code and output come back`, { skip: !canSandbox && "sandbox-exec cannot run here" }, (t) => {
    const { project, stateRoot, cli, recorded } = setup(t, { commands: ["pwd -P; cat ./notes.txt; exit 3", "echo x > ./w.txt && echo wrote || echo blocked"] });
    const r = cli(["exec", "--json", "-s", mode]);
    assert.equal(r.status, 0, r.stderr);
    const { cwd, commands, policy } = recorded();
    assert.ok(fs.realpathSync(cwd).startsWith(`${fs.realpathSync(stateRoot)}/runs/`), "the stand-in started the commands in the run folder");
    assert.ok(!policy.project.startsWith(fs.realpathSync(stateRoot)));
    assert.deepEqual(commands[0], { code: 3, stdout: `${project}\nproject file\n`, stderr: "" }, "no getcwd error, and a relative path finds the project's file");
    assert.equal(commands[1].stdout, mode === "workspace-write" ? "wrote\n" : "blocked\n");
    assert.equal(fs.existsSync(path.join(project, "w.txt")), mode === "workspace-write");
  });
}

test("-i files are copied into files/ and named in the run rules; --output-schema goes to agy, and -o gets the structured output", (t) => {
  const { project, job, cli, recorded } = setup(t, { result: { response: "", structured_output: { verdict: "pass", count: 2 } } });
  fs.writeFileSync(path.join(project, "pic.png"), "png bytes");
  const schema = path.join(job, "schema.json");
  fs.writeFileSync(schema, JSON.stringify({ type: "object", properties: { verdict: { type: "string" } } }));
  const out = path.join(job, "out.md");
  const r = cli(["exec", "--json", "-i", "pic.png", "--output-schema", schema, "-o", out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(out, "utf8"), '{"verdict":"pass","count":2}');
  const { argv, policy, stdin } = recorded();
  assert.ok(argv.includes(`--json-schema=${schema}`));
  const copy = path.join(policy.files, "1-pic.png");
  assert.equal(fs.readFileSync(copy, "utf8"), "png bytes");
  assert.ok(JSON.parse(stdin).message.content.includes(`Attached files, to read with read_file: \`${copy}\`.`));
});

test("-o is deleted at the start of the turn, and written only on exit 0", (t) => {
  const { job, cli, setScenario } = setup(t, { stderr: "boom\n", exit: 1 });
  const out = path.join(job, "out.md");
  fs.writeFileSync(out, "the answer of an earlier turn");
  let r = cli(["exec", "--json", "-o", out]);
  assert.equal(r.status, 1);
  assert.ok(!fs.existsSync(out), "a failed turn leaves no -o file");

  fs.writeFileSync(out, "old");
  r = cli(["exec", "--json", "-o", out], { input: "" });
  assert.equal(r.status, 2);
  assert.ok(!fs.existsSync(out), "a refused call leaves no -o file either");

  setScenario({ result: { response: "" } });
  r = cli(["exec", "--json", "-o", out]);
  assert.equal(r.status, 1);
  assert.ok(!fs.existsSync(out), "an empty answer leaves no -o file");
});

test("exit 1 `agy_error`: the CLI's line first on stderr, then the last 20 lines of agy's stderr, and turn.failed last on stdout", (t) => {
  const noise = Array.from({ length: 30 }, (_, i) => `agy stderr line ${i + 1}`);
  const { cli } = setup(t, { stderr: `${noise.join("\n")}\n`, exit: 1 });
  const r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  const message = failedLine(r, "agy_error", "conv-1");
  assert.match(message, /^agy failed \(1\): agy stderr line 1 /);
  assert.ok(!message.includes("\n"));
  assert.deepEqual(r.stderr.split("\n"), [message, ...noise.slice(-20), ""]);
  assert.deepEqual(JSON.parse(r.lines[0]), INIT(), "the events that came before the failure are there");
});

test("a usage limit gives exit 3, and stderr starts with `agy has no quota left`", (t) => {
  const line = 'AGY_ERROR: {"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}';
  const { cli } = setup(t, { stdout: "", stderr: `warming up\n${line}\n`, exit: 3 });
  const r = cli(["exec", "--json"]);
  assert.equal(r.status, 3);
  assert.ok(r.stderr.startsWith('agy has no quota left for "gemini-4-neon-high": '), r.stderr);
  failedLine(r, "usage_limit");
  assert.deepEqual(r.stderr.split("\n").slice(1), ["warming up", line, ""]);
  assert.equal(r.lines.length, 1, "the only stdout line is turn.failed");
  const plain = cli(["exec"]);
  assert.equal(plain.status, 3);
  assert.equal(plain.stdout, "", "without --json, a failure writes nothing to stdout");
});

test("agy's own exit 3 gives exit 1, never exit 3: `timeout` at its time limit, `agy_error` for another AGY_ERROR line", (t) => {
  const { cli, setScenario } = setup(t, { stdout: "", exit: 3 });
  let r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  failedLine(r, "timeout");

  setScenario({ stderr: "[agy] print timeout after 2h0m0s with turn in progress; returning partial output\n", result: { response: "partial" } });
  r = cli(["exec", "--json", "-"]);
  assert.equal(r.status, 1, "a partial answer at the time limit is not an answer");
  assert.match(failedLine(r, "timeout", "conv-1"), /agy hit its time limit \(7200s\)/);

  setScenario({ stdout: "", stderr: 'AGY_ERROR: {"code":13,"message":"internal","status":"INTERNAL"}\n', exit: 3 });
  r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  failedLine(r, "agy_error");
});

test("an unknown model gives exit 2 (`usage`) and says to run `agy models`", (t) => {
  const stderr = 'error: invalid model selection (--model "gemini-4-argon-xhigh" --effort ""): model gemini-4-argon-xhigh is not recognized as a known model or custom model in settings\nAvailable models:\n  Gemini 4 Argon (High)\n';
  const { cli, recorded } = setup(t, { stdout: "", stderr, exit: 1 });
  const r = cli(["exec", "--json", "-m", "gemini-4-argon", "-c", "model_reasoning_effort=xhigh"]);
  assert.equal(r.status, 2);
  assert.match(failedLine(r, "usage"), /agy does not know the model "gemini-4-argon-xhigh"\. Run `agy models`/);
  assert.ok(recorded().argv.includes("--model=gemini-4-argon-xhigh"), "the CLI does not check the model: agy does");
});

test("an empty answer gives exit 1 (`empty`), and the message names the calls that the gate denied", (t) => {
  const hooks = [
    { name: "list_dir", args: { DirectoryPath: "/" } },
    { name: "write_file", args: { Path: "/etc/passwd", Content: "x" } },
    { name: "run_command", args: { CommandLine: "sleep 99", IsDaemon: true } }
  ];
  const { cli, recorded } = setup(t, { hooks, result: { response: "" } });
  const r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  assert.match(failedLine(r, "empty", "conv-1"), /^agy gave no answer\. The gate denied: list_dir \(\/\), write_file \(\/etc\/passwd\), run_command \(sleep 99\)\.$/);
  const { hooks: answers, policy } = recorded();
  assert.deepEqual(answers.map((a) => a.decision), ["deny", "deny", "deny"]);
  assert.equal(fs.readFileSync(policy.log, "utf8").trim().split("\n").length, 3, "one gate.log line per denied call");
});

test("a line from agy that is not JSON is not passed to stdout; on a failure it shows with agy's stderr", (t) => {
  const init = '{"event":"init","conversation_id":"conv-1"}';
  const result = (response) => JSON.stringify({ event: "result", result: { conversation_id: "conv-1", status: "SUCCESS", response } });
  const { cli, setScenario } = setup(t, { stdout: `Loading extensions...\n${init}\n[warn] a plain line\n${result("fine")}\n` });
  let r = cli(["exec", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "", "on success, stderr is empty");
  assert.deepEqual(r.lines, [JSON.stringify(INIT()), init, result("fine"), JSON.stringify({ type: "turn.completed", thread_id: "conv-1" })]);
  for (const line of r.lines) assert.equal(typeof JSON.parse(line), "object");

  setScenario({ stdout: `Loading extensions...\n${init}\n${result("")}\n`, stderr: "agy warning\n" });
  r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stderr.split("\n"), [failedLine(r, "empty", "conv-1"), "Loading extensions...", "agy warning", ""]);
});

test("the prompt size cap counts the run rules: over 190,000 bytes with them is exit 2, before any agy call", (t) => {
  const { cli, recorded } = setup(t);
  let r = cli(["exec", "--json"], { input: "é".repeat(94_990) }); // 189,980 bytes: under the cap alone, over it with the run rules
  assert.equal(r.status, 2);
  assert.match(failedLine(r, "usage"), /The prompt with the run rules is \d+ bytes; the limit is 190000\./);
  assert.equal(recorded(), null, "agy was not called");
  r = cli(["exec", "--json"], { input: "x".repeat(180_000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(recorded().stdin).message.content.slice(0, 180_000), "x".repeat(180_000));
});

test("exit 2 (`usage`) before any agy call, with turn.failed as the only stdout line: a wrong call, an empty prompt, a bad path", (t) => {
  const { base, project, home, job, cli, recorded } = setup(t);
  makeDirs(base, "bad(dir");
  fs.writeFileSync(path.join(job, "bad.json"), "{not json");
  const cases = [
    [["exec", "--json", "say this"], {}, /prompt comes on stdin/],
    [["exec", "--json", "--search"], {}, /--search goes before exec/],
    [["exec", "--json", "-s", "full-access"], {}, /-s must be/],
    [["exec", "--json", "--add-dir", job], {}, /--add-dir needs -s workspace-write/],
    [["exec", "--json", "-c", "sandbox_workspace_write.network_access=true"], {}, /needs -s workspace-write/],
    [["exec", "--json", "--full-auto"], {}, /Unknown flag/],
    [["exec", "--json"], { input: "" }, /The prompt is empty/],
    [["exec", "--json"], { input: " \n\t\n" }, /The prompt is empty/],
    [["exec", "--json", "-C", path.join(base, "none")], {}, /-C folder not found/],
    [["exec", "--json", "-C", path.join(base, "bad(dir")], {}, /character that the sandbox profile cannot hold/],
    [["exec", "--json", "--read-root", path.join(project, "notes.txt")], {}, /not a folder/],
    [["exec", "--json", "-s", "workspace-write", "-C", home], {}, /protected path/],
    [["exec", "--json", "-s", "workspace-write", "-C", PLUGIN_ROOT], {}, /protected path/],
    [["exec", "--json", "-i", "none.png"], {}, /-i file was not found/],
    [["exec", "--json", "-i", "song.flac"], {}, /cannot read \.flac audio/],
    [["exec", "--json", "--output-schema", path.join(job, "none.json")], {}, /--output-schema file cannot be used/],
    [["exec", "--json", "--output-schema", path.join(job, "bad.json")], {}, /--output-schema file cannot be used/]
  ];
  for (const [args, options, pattern] of cases) {
    const r = cli(args, options);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(failedLine(r, "usage"), pattern, args.join(" "));
    assert.equal(r.lines.length, 1, args.join(" "));
    assert.equal(recorded(), null, `agy was not called: ${args.join(" ")}`);
  }
  // Without --json, a wrong call writes nothing to stdout.
  const r = cli(["exec", "--full-auto"]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /^Unknown flag: --full-auto/);
});

test("--help prints the usage and exits 0; no command exits 2", (t) => {
  const { cli } = setup(t);
  for (const args of [["--help"], ["exec", "--help"]]) {
    const r = cli(args);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /^Usage: antigravity \[--search\] exec/);
  }
  assert.equal(cli([]).status, 2);
});

test("exit 2 (`hooks`) before any agy call: agy config in a root, in a parent of a root, or in the user's global config", (t) => {
  const { base, project, home, cli, recorded } = setup(t);
  const [readRoot] = makeDirs(base, "ro");
  const refused = (args, file) => {
    const r = cli(args);
    assert.equal(r.status, 2, r.stderr);
    assert.ok(failedLine(r, "hooks").includes(file), `the message names ${file}`);
    assert.equal(recorded(), null, "agy was not called");
  };

  const [agents] = makeDirs(project, ".agents");
  fs.writeFileSync(path.join(agents, "hooks.json"), "{}");
  refused(["exec", "--json"], path.join(agents, "hooks.json"));
  fs.rmSync(agents, { recursive: true });

  const [plugins] = makeDirs(readRoot, ".Agents/plugins");
  refused(["exec", "--json", "--read-root", readRoot], plugins);
  fs.rmSync(path.join(readRoot, ".Agents"), { recursive: true });

  const [parent] = makeDirs(base, "_agent");
  fs.writeFileSync(path.join(parent, "mcp_config.json"), "{}");
  refused(["exec", "--json"], path.join(parent, "mcp_config.json"));
  fs.rmSync(parent, { recursive: true });

  const [config] = makeDirs(home, ".gemini/config");
  fs.writeFileSync(path.join(config, "hooks.json"), JSON.stringify({ mine: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "true" }] }] } }));
  refused(["exec", "--json"], path.join(config, "hooks.json"));
  fs.rmSync(path.join(config, "hooks.json"));

  assert.equal(cli(["exec", "--json"]).status, 0, "with all of them gone, the turn runs");
});

test("danger-full-access: no hook check, no protected folders, each root as --add-dir, the flag that skips agy's permissions, and the run rules without the sandbox lines", (t) => {
  const { base, project, home, job, stateRoot, cli, recorded, setScenario } = setup(t);
  setScenario({ commands: ["pwd -P; cat ./notes.txt; echo \"$SECRET_TOKEN\"; exit 3", `echo x > '${home}/outside.txt' && echo wrote`] });
  const [input] = makeDirs(base, "in put");
  makeDirs(project, ".agents");
  fs.writeFileSync(path.join(project, ".agents", "hooks.json"), "{}");
  const [config] = makeDirs(home, ".gemini/config");
  fs.writeFileSync(path.join(config, "hooks.json"), JSON.stringify({ mine: { Stop: [{ hooks: [{ type: "command", command: "true" }] }] } }));
  makeDirs(home, ".gemini/antigravity-cli/mcp");
  const r = cli(["exec", "--json", "-s", "danger-full-access", "--add-dir", job, "--read-root", input, "-c", "sandbox_workspace_write.network_access=true"]);
  assert.equal(r.status, 0, r.stderr);
  const { argv, cwd, policy, commands, stdin } = recorded();
  assert.deepEqual(argv, [
    "--model=gemini-4-neon-high",
    `--add-dir=${project}`,
    `--add-dir=${input}`,
    `--add-dir=${job}`,
    "--input-format=stream-json",
    "--output-format=stream-json",
    "--disable-slash-commands",
    '--settings={"agentMode":""}',
    "--dangerously-skip-permissions",
    "--print-timeout=7200s"
  ]);
  assert.deepEqual(policy, {
    mode: "danger-full-access",
    project,
    readRoots: [],
    writeRoots: [],
    hidden: [],
    files: path.join(fs.realpathSync(cwd), "files"),
    scratch: path.join(fs.realpathSync(cwd), "scratch"),
    profile: null,
    env: null,
    search: false,
    log: path.join(fs.realpathSync(cwd), "control", "gate.log")
  });
  assert.deepEqual(fs.readdirSync(path.join(fs.realpathSync(cwd), "control")), ["policy.json"], "no profile.sb");
  assert.deepEqual(commands[0], { code: 3, stdout: `${project}\nproject file\ns3cret\n`, stderr: "" }, "in the project, with the caller's variables");
  assert.equal(commands[1].stdout, "wrote\n", "a write outside the roots");
  assert.ok(fs.existsSync(path.join(home, "outside.txt")));

  const content = JSON.parse(stdin).message.content;
  assert.ok(content.includes(`The project is \`${project}\`. Commands start in the project; use \`cd\` for another folder.`));
  assert.ok(content.includes("Attached files, to read with read_file: none."));
  assert.ok(content.includes("If you make an image, give its full path in your answer."));
  assert.ok(content.includes("A denied tool call cannot be approved"));
  assert.ok(!content.includes("Folders you may write in"), "no write-root line");
  assert.ok(!content.includes("$TMPDIR"), "no temp-folder line");
  assert.ok(!content.includes("{{"), "no placeholder is left");

  // A protected folder as a root is fine here: there is no sandbox to protect.
  assert.equal(cli(["exec", "--json", "-s", "danger-full-access", "-C", home]).status, 0);
  assert.equal(cli(["exec", "--json", "-s", "danger-full-access", "--add-dir", stateRoot]).status, 0);
  assert.equal(cli(["exec", "--json", "-s", "workspace-write", "--add-dir", stateRoot]).status, 2, "the same root in workspace-write");
  assert.equal(cli(["exec", "--json"]).status, 2, "the same hooks refuse a read-only run");
});

test("a state root that is a symlink in a write root gives exit 2 (`usage`) before any agy call; in read-only the link is hidden", (t) => {
  const { home, project, stateRoot, cli, recorded } = setup(t);
  // In the project, apart from home: a write root that holds home is refused for ~/.gemini anyway.
  const link = path.join(project, "state-link");
  fs.symlinkSync(stateRoot, link);
  const extraEnv = { ANTIGRAVITY_COMPANION_HOME: link };
  const r = cli(["exec", "--json", "-s", "workspace-write"], { extraEnv });
  assert.equal(r.status, 2, r.stderr);
  assert.ok(failedLine(r, "usage").includes(`protected path ${link}.`), r.stderr);
  assert.equal(recorded(), null, "agy was not called");
  assert.equal(cli(["exec", "--json"], { extraEnv }).status, 0, "read-only runs");
  const { policy } = recorded();
  assert.deepEqual(policy.hidden, [fs.realpathSync(stateRoot), link, path.join(home, ".gemini")]);
  assert.ok(fs.readFileSync(policy.profile, "utf8").includes(`(subpath "${link}")`));
});

test("a follow-up in danger-full-access after a read-only turn deletes the profile; one in read-only writes it again", (t) => {
  const { project, cli, recorded, setScenario } = setup(t);
  assert.equal(cli(["exec", "--json"]).status, 0);
  const profile = recorded().policy.profile;
  assert.ok(fs.existsSync(profile));
  setScenario({ echoConversation: true });
  assert.equal(cli(["exec", "-s", "danger-full-access", "resume", "conv-1", "--json"]).status, 0);
  assert.equal(recorded().policy.profile, null);
  assert.ok(!fs.existsSync(profile), "no profile.sb after a danger-full-access turn");
  assert.equal(cli(["exec", "-C", project, "resume", "conv-1", "--json"]).status, 0);
  assert.ok(fs.existsSync(profile), "the next sandbox turn writes it again");
  assert.ok(!recorded().argv.includes("--dangerously-skip-permissions"));
});

test("a follow-up runs in the thread's run folder with --conversation, from another folder with -C; files/ is emptied and scratch/ kept", (t) => {
  const { base, project, job, cli, recorded, setScenario } = setup(t);
  fs.writeFileSync(path.join(project, "a.txt"), "attached");
  let r = cli(["exec", "--json", "-s", "workspace-write", "-i", "a.txt"]);
  assert.equal(r.status, 0, r.stderr);
  const first = recorded();
  fs.writeFileSync(path.join(first.policy.scratch, "from-turn-1.txt"), "kept");
  fs.writeFileSync(first.policy.log, '{"tool":"x"}\n');
  assert.deepEqual(fs.readdirSync(first.policy.files), ["1-a.txt"]);

  setScenario({ echoConversation: true, result: { response: "second answer" } });
  const out = path.join(job, "out-2.md");
  r = cli(["exec", "-C", project, "resume", "conv-1", "--skip-git-repo-check", "--json", "-m", "gemini-4-hydrogen", "-c", "model_reasoning_effort=low", "-o", out, "-"], { cwd: base });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.lines[0]), INIT());
  assert.deepEqual(JSON.parse(r.last), { type: "turn.completed", thread_id: "conv-1" });
  assert.equal(fs.readFileSync(out, "utf8"), "second answer");
  const second = recorded();
  assert.equal(second.cwd, first.cwd, "the same run folder");
  assert.deepEqual(second.argv.slice(0, 3), ["--model=gemini-4-hydrogen-low", `--add-dir=${project}`, "--conversation=conv-1"]);
  assert.equal(second.policy.mode, "read-only", "without -s, the follow-up is read-only");
  assert.deepEqual(second.policy.writeRoots, []);
  assert.ok(second.argv.includes('--settings={"agentMode":"","permissions":{"allow":["command(/usr/bin/sandbox-exec)","mcp(*)"]}}'));
  assert.deepEqual(fs.readdirSync(second.policy.files), [], "files/ is emptied: -i must be passed again");
  assert.ok(!fs.existsSync(second.policy.log), "the gate log is emptied");
  assert.equal(fs.readFileSync(path.join(second.policy.scratch, "from-turn-1.txt"), "utf8"), "kept");
});

test("a follow-up that agy answers in another conversation gives exit 2 (`thread`): only turn.failed on stdout, and no thread file", (t) => {
  const { stateRoot, job, cli, recorded, setScenario, record } = setup(t);
  assert.equal(cli(["exec", "--json"]).status, 0);
  setScenario({ conversation: "conv-NEW", hang: true });
  const out = path.join(job, "out-2.md");
  const r = cli(["exec", "resume", "conv-1", "--json", "-o", out]);
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.lines.length, 1, r.stdout);
  assert.match(failedLine(r, "thread", "conv-1"), /agy does not know the thread conv-1/);
  assert.deepEqual(fs.readdirSync(path.join(stateRoot, "threads")), ["conv-1"]);
  assert.ok(recorded().argv.includes("--conversation=conv-1"));
  assert.ok(fs.existsSync(`${record}.sigterm`), "the CLI stopped agy");
  assert.ok(!fs.existsSync(out));
});

test("a follow-up with an unknown or malformed thread ID gives exit 2 (`thread`) before any agy call", (t) => {
  const { cli, recorded } = setup(t);
  for (const id of ["conv-unknown", "../runs", "a/b", "has space"]) {
    const r = cli(["exec", "resume", id, "--json"]);
    assert.equal(r.status, 2, id);
    failedLine(r, "thread");
    assert.equal(r.lines.length, 1);
    assert.equal(recorded(), null, `agy was not called: ${id}`);
  }
});

test("agy missing on PATH gives exit 1 (`agy_error`)", (t) => {
  const { bin, cli } = setup(t);
  fs.rmSync(path.join(bin, "agy"));
  const r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  assert.match(failedLine(r, "agy_error"), /agy was not found on PATH/);
});

// ---- Findings of the code review (J9) ----

test("a bad -o path is a usage error (exit 2) before any agy call: a folder, or a file in a folder that does not exist", (t) => {
  const { job, cli, recorded } = setup(t);
  for (const [out, pattern] of [
    [job, /-o file cannot be used/],
    [path.join(job, "no such folder", "out.md"), /-o file cannot be used/]
  ]) {
    const r = cli(["exec", "--json", "-o", out]);
    assert.equal(r.status, 2, r.stderr);
    assert.match(failedLine(r, "usage"), pattern);
    assert.equal(recorded(), null, "agy was not called");
  }
});

test("a bad -i path is a usage error (exit 2), not an internal error", (t) => {
  const { cli, recorded } = setup(t);
  const r = cli(["exec", "--json", "-i", "notes.txt/sub/file.png"]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(failedLine(r, "usage"), /-i file cannot be opened \(ENOTDIR\)/);
  assert.equal(recorded(), null);
});

test("-h is no flag, and --help next to other flags is a wrong call: exit 2 with turn.failed", (t) => {
  const { cli } = setup(t);
  for (const args of [["exec", "--json", "-h"], ["exec", "--json", "--help"]]) {
    const r = cli(args);
    assert.equal(r.status, 2, args.join(" "));
    failedLine(r, "usage");
  }
});

test("agy that exits while a process it left behind holds its stdout open does not hang the turn", (t) => {
  const { cli } = setup(t, { leftover: 6, result: { response: "done in time" } });
  const started = Date.now();
  const r = cli(["exec", "--json"]);
  const ms = Date.now() - started;
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.last), { type: "turn.completed", thread_id: "conv-1" });
  assert.ok(ms < 4000, `${ms} ms: the turn must not wait for the 6 s sleep`);
});

// Starts the CLI with pipes, and resolves with its exit code, output and time when it has ended. `drive` gets the child.
function start(t, s, args, drive) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd: s.project, env: s.env, stdio: ["pipe", "pipe", "pipe"], detached: true });
    const started = Date.now();
    const guard = setTimeout(() => child.kill("SIGKILL"), 8000);
    t.after(() => child.kill("SIGKILL"));
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.on("close", (code, sig) => {
      clearTimeout(guard);
      resolve({ code, sig, stdout, ms: Date.now() - started, lines: stdout.split("\n").filter(Boolean) });
    });
    drive(child);
  });
}

test("SIGTERM while the prompt is still coming on stdin gives exit 143 at once, with turn.failed, and no agy call", async (t) => {
  const s = setup(t);
  const r = await start(t, s, ["exec", "--json"], (child) => {
    child.stdin.write("the first half of a prompt\n"); // stdin stays open
    setTimeout(() => child.kill("SIGTERM"), 700);
  });
  assert.equal(r.code, 143, `exit ${r.code}, signal ${r.sig}, after ${r.ms} ms`);
  assert.ok(r.ms < 3000, `${r.ms} ms`);
  assert.deepEqual(JSON.parse(r.lines.at(-1)), { type: "turn.failed", thread_id: null, error: { reason: "interrupted", message: "Stopped by SIGTERM." } });
  assert.equal(s.recorded(), null, "agy was not called");
  assert.deepEqual(fs.readdirSync(s.stateRoot), [], "nothing was set up: no run folder");
});

test("a closed stderr does not drop the turn.failed line on stdout", async (t) => {
  const s = setup(t);
  const r = await start(t, s, ["exec", "--json", "--no-such-flag"], (child) => {
    child.stderr.destroy(); // the CLI's write to stderr now fails with EPIPE
    child.stdin.end("x\n");
  });
  assert.equal(r.code, 2);
  assert.equal(JSON.parse(r.lines.at(-1)).error.reason, "usage");
});

test("-o does not stay when the call fails after the answer came: here the answer cannot be written to a closed stdout", async (t) => {
  const s = setup(t, { result: { response: "an answer" } });
  const out = path.join(s.job, "out.md");
  const r = await start(t, s, ["exec", "-o", out], (child) => {
    child.stdout.destroy(); // without --json, the first write to stdout is the answer, after -o was written
    child.stdin.end("x\n");
  });
  assert.equal(r.code, 1);
  assert.notEqual(s.recorded(), null, "agy ran and answered");
  assert.ok(!fs.existsSync(out), "-o exists only on exit 0");
});

test("SIGTERM to the whole process group, as `kill -- -<pgid>` sends it, gives exit 143 and `interrupted`, also when agy dies at once", async (t) => {
  for (const scenario of [{ hang: true }, { hang: true, defaultTerm: true }]) {
    const s = setup(t, scenario);
    let sent = false;
    const r = await start(t, s, ["exec", "--json"], (child) => {
      child.stdout.on("data", () => {
        if (!sent) process.kill(-child.pid, "SIGTERM");
        sent = true;
      });
      child.stdin.end("x\n");
    });
    assert.equal(r.code, 143, JSON.stringify(scenario));
    assert.equal(JSON.parse(r.lines.at(-1)).error.reason, "interrupted", JSON.stringify(scenario));
  }
});

// Starts the CLI, waits for its first stdout line, sends `signal`, and waits for the exit.
function interrupt(t, s, signal) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, "exec", "--json"], { cwd: s.project, env: s.env, stdio: ["pipe", "pipe", "pipe"] });
    t.after(() => child.kill("SIGKILL"));
    let stdout = "";
    let stderr = "";
    let sentAt = null;
    child.stderr.on("data", (d) => (stderr += d));
    child.stdout.on("data", (d) => {
      stdout += d;
      if (sentAt === null && stdout.includes("\n")) {
        sentAt = Date.now();
        child.kill(signal);
      }
    });
    child.on("close", (code, sig) => resolve({ code, sig, stdout, stderr, ms: Date.now() - sentAt, lines: stdout.split("\n").filter(Boolean) }));
    child.stdin.end("Run a long command.\n");
  });
}

for (const [signal, exitCode] of [
  ["SIGTERM", 143],
  ["SIGINT", 130]
]) {
  test(`${signal} gives exit ${exitCode} at once: agy gets SIGTERM, and turn.failed (\`interrupted\`) is the last line`, async (t) => {
    const s = setup(t, { hang: true });
    const r = await interrupt(t, s, signal);
    assert.equal(r.code, exitCode, `signal ${r.sig}, stderr ${r.stderr}`);
    assert.ok(r.ms < 2000, `${r.ms} ms`);
    assert.deepEqual(JSON.parse(r.lines[0]), INIT());
    assert.deepEqual(JSON.parse(r.lines.at(-1)), { type: "turn.failed", thread_id: "conv-1", error: { reason: "interrupted", message: `Stopped by ${signal}.` } });
    assert.equal(r.stderr, `Stopped by ${signal}.\n`);
    assert.ok(fs.existsSync(`${s.record}.sigterm`), "agy got SIGTERM");
  });
}

test("SIGTERM gives exit 143 within 4 seconds, also when agy ignores SIGTERM: SIGKILL follows after 3 seconds", async (t) => {
  const s = setup(t, { hang: true, ignoreTerm: true });
  const r = await interrupt(t, s, "SIGTERM");
  assert.equal(r.code, 143, `signal ${r.sig}, stderr ${r.stderr}`);
  assert.ok(r.ms >= 2900 && r.ms < 4000, `${r.ms} ms`);
  assert.equal(JSON.parse(r.lines.at(-1)).error.reason, "interrupted");
  assert.ok(fs.existsSync(`${s.record}.sigterm`), "agy got SIGTERM first");
  const left = spawnSync("/usr/bin/pgrep", ["-f", s.env.FAKE_AGY], { encoding: "utf8" }).stdout.trim();
  assert.equal(left, "", "agy is gone");
});
