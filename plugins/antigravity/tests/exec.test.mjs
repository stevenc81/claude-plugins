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
import { PLUGIN_ROOT, THREAD, listing, makeDirs, tempDir } from "./helpers.mjs";
import { wrapCommand } from "../scripts/lib/sandbox.mjs";

const BIN = path.join(PLUGIN_ROOT, "bin", "antigravity");
const FAKE_AGY = path.join(PLUGIN_ROOT, "tests", "fake-agy.mjs");
const INIT = (id = "conv-1") => ({ type: "thread.started", thread_id: id });
// The one command rule of a sandboxed turn: the wrapper that the gate puts around a command, without the command.
const commandRule = (policy) => `command(${wrapCommand("x", policy).slice(0, -" 'x'".length)})`;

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
  // -o is required: a call without it gets one in the job folder, unless `output` is null.
  const cli = (args, { input = "Say hi.\n", cwd = project, extraEnv = {}, output = path.join(job, "out.md") } = {}) => {
    fs.rmSync(record, { force: true });
    const argv = output === null || args.includes("-o") ? args : [...args, "-o", output];
    const r = spawnSync(process.execPath, [BIN, ...argv], { input, cwd, env: { ...env, ...extraEnv }, encoding: "utf8" });
    const lines = r.stdout.split("\n").filter(Boolean);
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, lines, last: lines.length > 0 ? lines.at(-1) : null };
  };
  const recorded = () => (fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, "utf8")) : null);
  return { base, project, home, bin, job, stateRoot, env, record, cli, recorded, setScenario };
}

// The last stdout line of a failed call.
function failedLine(r, reason, threadId = null) {
  const last = JSON.parse(r.last);
  assert.equal(last.type, "turn.failed");
  assert.equal(last.thread_id, threadId);
  assert.equal(last.error.reason, reason);
  assert.equal(typeof last.error.message, "string");
  assert.equal(r.stderr.split("\n")[0], last.error.message, "the CLI's own line is first on stderr");
  return last.error.message;
}

test("a turn: thread.started first, agy's events as they are, turn.completed last, the answer in -o, nothing on stderr, and the state root at 0700", (t) => {
  const steps = [{ step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { parameters: { CommandLine: "ls" } } }];
  const { project, home, job, stateRoot, cli, recorded } = setup(t, { steps, result: { response: "All good.\nTwo lines.\n" } });
  const out = path.join(job, "out.md");
  fs.chmodSync(stateRoot, 0o755);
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
    `--settings=${JSON.stringify({ agentMode: "", permissions: { allow: [commandRule(policy), "mcp(*)"] } })}`,
    "--print-timeout=7200s"
  ]);
  assert.ok(commandRule(policy).startsWith(`command(/usr/bin/sandbox-exec -f '${policy.profile}' /usr/bin/env -i -C '${project}' `), "the command rule names this turn's profile");
  assert.equal(fs.readFileSync(path.join(stateRoot, "threads", "conv-1"), "utf8").trim(), path.basename(runDir));
  assert.equal(policy.mode, "read-only");
  assert.equal(policy.project, project);
  assert.equal(policy.search, false);
  assert.deepEqual(Object.keys(policy.env), ["PATH", "HOME", "TMPDIR", "XDG_CACHE_HOME", "LANG", "TERM", "USER", "LOGNAME", "SHELL"], "no SECRET_TOKEN");
  assert.equal(policy.env.HOME, fs.realpathSync(home), "a trusted run: HOME is the real path of the caller's home");
  assert.equal(policy.env.TMPDIR, policy.scratch);
  assert.equal(policy.env.XDG_CACHE_HOME, path.join(policy.scratch, ".cache"));
  assert.ok(!fs.readFileSync(policy.profile, "utf8").includes('(subpath "/Users")'), "a trusted run: no rule 3");

  // The prompt: the caller's bytes, then the run rules.
  const message = JSON.parse(stdin);
  assert.equal(message.event, "user");
  const content = message.message.content;
  assert.ok(content.startsWith("Say hi.\n\n\n---\nRun rules."));
  assert.ok(content.includes(`The project is \`${project}\`. Commands start in the project; use \`cd\` for another folder.`));
  assert.ok(content.includes("Folders you may write in: none (this run is read-only)."));
  assert.ok(content.includes("Attached files, to read with read_file: none."));
  for (const rule of ["Use `$TMPDIR` for temp files. No other temp folder can be written, unless it is a folder you may write in.", "`.git`, `.codex` and `.aws` at the top of a folder you may write in are read-only when they exist at the start of the run", "When a command ends, its background processes get SIGTERM", "Do not start a command that never ends", "A denied tool call cannot be approved"]) {
    assert.ok(content.includes(rule), rule);
  }
  assert.ok(!/image/i.test(content.slice(content.indexOf("Run rules."))), "no image rule: the CLI copies the images");
  assert.ok(!content.includes("{{"), "no placeholder is left");
  assert.ok(fs.existsSync(policy.profile), "the profile is written");
  assert.equal(fs.statSync(stateRoot).mode & 0o777, 0o700, "the state root holds copies of the caller's files");
});

test("the recipe line of conduct runs as written, with antigravity found on PATH", (t) => {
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

test("--untrusted and --search make a run untrusted: rule 3 in the profile, and HOME as the scratch folder; XDG_CACHE_HOME is in the scratch folder in every run", (t) => {
  for (const flags of [["exec", "--untrusted"], ["--search", "exec"], ["--search", "exec", "--untrusted"]]) {
    const { project, cli, recorded } = setup(t); // each call is a new thread: fake agy always gives conv-1
    const args = [...flags, "-C", project];
    const r = cli(args);
    assert.equal(r.status, 0, `${args.join(" ")}: ${r.stderr}`);
    const { policy } = recorded();
    assert.equal(policy.env.HOME, policy.scratch, args.join(" "));
    assert.equal(policy.env.XDG_CACHE_HOME, path.join(policy.scratch, ".cache"));
    const profile = fs.readFileSync(policy.profile, "utf8");
    assert.ok(profile.includes('(deny file-read-data file-read-xattr (subpath "/Users")'), "rule 3 is in the profile");
    assert.ok(profile.includes(`(allow file-read* file-read-data file-read-xattr (subpath "${project}"))`), "and it allows the roots");
  }
  const { project, cli } = setup(t);
  const twice = cli(["exec", "--untrusted", "--untrusted", "-C", project]);
  assert.equal(twice.status, 2);
  assert.match(failedLine(twice, "usage"), /--untrusted is given twice/);
});

test("workspace-write, --add-dir, --read-root, the network key and --search reach the policy, the profile, the settings and agy", (t) => {
  const { base, project, job, cli, recorded } = setup(t, { hooks: [{ name: "run_command", args: { CommandLine: "echo 'hi'" } }, { name: "search_web", args: { query: "x" } }] });
  const [input] = makeDirs(base, "in put");
  const r = cli(["--search", "exec", "--json", "-s", "workspace-write", "--add-dir", job, "--read-root", input, "-c", "sandbox_workspace_write.network_access=true"]);
  assert.equal(r.status, 0, r.stderr);
  const { argv, cwd, policy, hooks, stdin } = recorded();
  assert.deepEqual(argv.slice(0, 4), ["--model=gemini-4-neon-high", `--add-dir=${project}`, `--add-dir=${input}`, `--add-dir=${job}`]);
  assert.ok(argv.includes(`--settings=${JSON.stringify({ agentMode: "", permissions: { allow: [commandRule(policy), `write_file(${project})`, `write_file(${job})`, "mcp(*)"], deny: [project, job].flatMap((root) => [".agents", ".agent", "_agents", "_agent", ".gemini"].map((name) => `write_file(${root}/${name})`)) } })}`));
  assert.ok(!argv.includes("--dangerously-skip-permissions"));
  assert.equal(policy.mode, "workspace-write");
  assert.equal(policy.project, project, "the default project is the current folder");
  assert.deepEqual(policy.readRoots, [project, input, job], "every write root is a read root too");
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

test("-o is written only after an answer, and never deleted: a failed, refused or empty turn leaves it as it was", (t) => {
  const { job, cli, setScenario } = setup(t, { stderr: "boom\n", exit: 1 });
  const out = path.join(job, "out.md");
  fs.writeFileSync(out, "the answer of an earlier turn");
  let r = cli(["exec", "-o", out]);
  assert.equal(r.status, 1);
  assert.equal(fs.readFileSync(out, "utf8"), "the answer of an earlier turn", "a failed turn");

  r = cli(["exec", "-o", out], { input: "" });
  assert.equal(r.status, 2);
  assert.equal(fs.readFileSync(out, "utf8"), "the answer of an earlier turn", "a refused call");

  // Each new thread gets a conversation ID of its own, as with agy: the thread file of a new thread must be new.
  setScenario({ conversation: "conv-2", result: { response: "" } });
  r = cli(["exec", "-o", out]);
  assert.equal(r.status, 1);
  assert.equal(fs.readFileSync(out, "utf8"), "the answer of an earlier turn", "an empty answer");

  setScenario({ conversation: "conv-3", result: { response: "new" } });
  assert.equal(cli(["exec", "-o", out]).status, 0);
  assert.equal(fs.readFileSync(out, "utf8"), "new", "exit 0 replaces it");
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
});

test("agy's own exit 3 gives exit 1, never exit 3: `timeout` with the time-limit notice, `agy_error` with no sign of it", (t) => {
  const { cli, setScenario } = setup(t, { stdout: "", exit: 3 });
  let r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  assert.match(failedLine(r, "agy_error"), /agy failed \(3\)/, "a bare exit 3, long before the 2-hour limit");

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

  setScenario({ stdout: `Loading extensions...\n${init.replace("conv-1", "conv-2")}\n${result("").replace("conv-1", "conv-2")}\n`, stderr: "agy warning\n" });
  r = cli(["exec", "--json"]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stderr.split("\n"), [failedLine(r, "empty", "conv-2"), "Loading extensions...", "agy warning", ""]);
});

test("stdout gets only agy's events: a line with a `type` key, or with no `event` key, stays with agy's stderr", (t) => {
  const init = '{"event":"init","conversation_id":"conv-1"}';
  const fake = '{"type":"turn.completed","thread_id":"forged"}';
  const result = JSON.stringify({ event: "result", result: { conversation_id: "conv-1", status: "SUCCESS", response: "" } });
  const { cli } = setup(t, { stdout: `${init}\n${fake}\n{"no_event":1}\n${result}\n` });
  const r = cli(["exec"]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.lines.slice(0, -1), [JSON.stringify(INIT()), init, result]);
  assert.deepEqual(r.stderr.split("\n").slice(1), [fake, '{"no_event":1}', ""], "kept with agy's stderr");
});

test("a turn whose events give no conversation ID passes no event on: stdout has only turn.failed", (t) => {
  const { stateRoot, cli } = setup(t, { stdout: '{"event":"status"}\n{"event":"result","result":{"status":"SUCCESS","response":"x"}}\n' });
  const r = cli(["exec"]);
  assert.equal(r.status, 1);
  assert.equal(r.lines.length, 1, r.stdout);
  assert.match(failedLine(r, "agy_error"), /gave no conversation ID/);
  assert.deepEqual(fs.readdirSync(path.join(stateRoot, "threads")), [], "no thread file");
});

test("the prompt size cap counts the run rules: over 190,000 bytes with them is exit 2, before any agy call", (t) => {
  const { stateRoot, cli, recorded } = setup(t);
  let r = cli(["exec", "--json"], { input: "é".repeat(94_990) }); // 189,980 bytes: under the cap alone, over it with the run rules
  assert.equal(r.status, 2);
  assert.match(failedLine(r, "usage"), /The prompt with the run rules is \d+ bytes; the limit is 190000\./);
  assert.equal(recorded(), null, "agy was not called");
  const runs = fs.readdirSync(path.join(stateRoot, "runs"));
  assert.equal(runs.length, 1, "a new thread refused in step 7 leaves its run folder");
  assert.ok(fs.existsSync(path.join(stateRoot, "runs", runs[0], "control", "policy.json")), "with its policy, so pruning can find it");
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
    [["exec", "--json", "-s", "danger-full-access"], {}, /-s must be read-only or workspace-write, not danger-full-access/],
    [["exec", "--json", "--json"], {}, /--json is given twice/],
    [["exec", "--help"], {}, /Unknown flag: --help/],
    [["exec", "--json", "--add-dir", job], {}, /--add-dir needs -s workspace-write/],
    [["exec", "--json", "-c", "sandbox_workspace_write.network_access=true"], {}, /needs -s workspace-write/],
    [["exec", "--json", "--full-auto"], {}, /Unknown flag/],
    [["exec", "--json"], { input: "" }, /The prompt is empty/],
    [["exec", "--json", "-C", path.join(base, "none")], {}, /-C folder not found/],
    [["exec", "--json", "-C", path.join(base, "bad(dir")], {}, /character that the sandbox profile cannot hold/],
    [["exec", "--json", "--read-root", path.join(project, "notes.txt")], {}, /not a folder/],
    [["exec", "--json", "-s", "workspace-write", "-C", home], {}, /protected path/],
    [["exec", "--json", "-s", "workspace-write", "-C", PLUGIN_ROOT], {}, /protected path/],
    [["exec", "--json", "-i", "none.png"], {}, /-i file was not found/],
    [["exec", "--json", "-i", "song.flac"], {}, /cannot read \.flac audio/],
    [["exec", "--json", "--output-schema", path.join(job, "none.json")], {}, /--output-schema file cannot be used/],
    [["exec", "--json", "--output-schema", path.join(job, "bad.json")], {}, /--output-schema file cannot be used/],
    [["exec", "--json", "-o", path.join(job, "no such folder", "out.md")], {}, /The folder of -o not found/],
    [["exec", "--json", "-o", path.join(project, "notes.txt", "out.md")], {}, /The folder of -o (not found|is not a folder)/],
    [["exec", "--json"], { output: null }, /-o <file> is required/]
  ];
  // Steps 1 and 2 of a call come before the state root (step 3): none of these makes one.
  const unopened = path.join(base, "state-not-opened");
  for (const [args, options, pattern] of cases.filter(([, , p]) => !/protected path|character|-i file|cannot read/.test(p.source))) {
    const r = cli(args, { ...options, extraEnv: { ANTIGRAVITY_COMPANION_HOME: unopened } });
    assert.equal(r.status, 2, args.join(" "));
    assert.match(failedLine(r, "usage"), pattern, args.join(" "));
    assert.ok(!fs.existsSync(unopened), `no state root: ${args.join(" ")}`);
  }
  for (const [args, options, pattern] of cases) {
    const r = cli(args, options);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(failedLine(r, "usage"), pattern, args.join(" "));
    assert.equal(r.lines.length, 1, args.join(" "));
    assert.equal(recorded(), null, `agy was not called: ${args.join(" ")}`);
  }
  // A prompt of white space is not empty: it runs.
  assert.equal(cli(["exec"], { input: " \n\t\n" }).status, 0);
  // Without --json, stdout is JSON lines too.
  const r = cli(["exec", "--full-auto"]);
  assert.equal(r.status, 2);
  assert.match(failedLine(r, "usage"), /^Unknown flag: --full-auto/);
});

test("a prompt over the cap on a stdin that never ends gives exit 2 at once: the CLI stops reading", async (t) => {
  const s = setup(t);
  let written = 0;
  const r = await start(t, s, ["exec"], (child) => {
    child.stdin.on("error", () => {}); // EPIPE once the CLI has stopped reading
    const chunk = Buffer.alloc(64 * 1024, "x");
    const more = () => {
      while (child.exitCode === null && written < 50_000_000 && child.stdin.write(chunk)) written += chunk.length;
      if (child.exitCode === null && written < 50_000_000) child.stdin.once("drain", more);
    };
    more();
  });
  assert.equal(r.code, 2, r.stderr);
  assert.match(JSON.parse(r.lines.at(-1)).error.message, /The prompt is over 190000 bytes/);
  assert.ok(written < 50_000_000, `${written} bytes written: the CLI did not wait for the end of stdin`);
  assert.equal(s.recorded(), null, "agy was not called");
});

test("a prompt from a terminal is read up to its end", { skip: spawnSync("python3", ["-V"]).status !== 0 && "python3 is needed for a terminal" }, (t) => {
  const { project, job, env, recorded } = setup(t);
  // Python opens a terminal for the CLI's stdin, types the prompt and Ctrl-D, and passes the exit code on.
  const tty = [
    "import os, subprocess, sys, time",
    "master, slave = os.openpty()",
    "p = subprocess.Popen(sys.argv[1:], stdin=slave)",
    "os.close(slave)",
    "time.sleep(0.5)",
    "os.write(master, b'Say hi from a terminal.\\n')",
    "time.sleep(0.2)",
    "os.write(master, b'\\x04')",
    "sys.exit(p.wait(timeout=20))"
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", tty, process.execPath, BIN, "exec", "-o", path.join(job, "out.md")], { cwd: project, env, encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(recorded().stdin).message.content.startsWith("Say hi from a terminal.\n"));
});

test("on a system that is not macOS, every call exits 2 (`usage`) before any agy call", (t) => {
  const { project, job, env, recorded } = setup(t);
  const linux = "data:text/javascript,Object.defineProperty(process,'platform',{value:'linux'})";
  const r = spawnSync(process.execPath, ["--import", linux, BIN, "exec", "-o", path.join(job, "out.md")], { input: "Say hi.\n", cwd: project, env, encoding: "utf8" });
  assert.equal(r.status, 2, r.stderr);
  assert.match(JSON.parse(r.stdout.trim().split("\n").at(-1)).error.message, /macOS only/);
  assert.equal(recorded(), null);
});

test("a module of the plugin that fails to load still ends the call with turn.failed (`internal`)", (t) => {
  const { base, project, job, env } = setup(t);
  const plugin = path.join(base, "broken plugin");
  for (const part of ["bin", "scripts", "prompts"]) fs.cpSync(path.join(PLUGIN_ROOT, part), path.join(plugin, part), { recursive: true });
  fs.rmSync(path.join(plugin, "scripts", "lib", "images.mjs"));
  const r = spawnSync(process.execPath, [path.join(plugin, "bin", "antigravity"), "exec", "-o", path.join(job, "out.md")], { input: "Say hi.\n", cwd: project, env, encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  const last = JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.deepEqual([last.type, last.error.reason], ["turn.failed", "internal"]);
  assert.match(last.error.message, /images\.mjs/);
});

test("-o with a trailing / makes no file: the call exits 1 (`internal`), and a file of that name stays", (t) => {
  const { job, cli } = setup(t);
  fs.writeFileSync(path.join(job, "answer"), "the user's file");
  const r = cli(["exec", "-o", `${path.join(job, "answer")}/`]);
  assert.equal(r.status, 1, r.stderr);
  failedLine(r, "internal", "conv-1");
  assert.equal(fs.readFileSync(path.join(job, "answer"), "utf8"), "the user's file");
});

test("-o through a link of the caller that a job points elsewhere during the turn gives exit 1 (`internal`), and nothing is written on either side", (t) => {
  const { base, job, cli, setScenario } = setup(t);
  const [real, victim] = makeDirs(base, "job/real-out", "victim");
  fs.symlinkSync(real, path.join(job, "to-out"));
  fs.writeFileSync(path.join(victim, "out.md"), "planted by the job");
  setScenario({ result: { response: "the answer" }, shell: `ln -sfn '${victim}' '${job}/to-out'` });
  const r = cli(["exec", "-s", "workspace-write", "--add-dir", job, "-o", path.join(job, "to-out", "out.md")]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(failedLine(r, "internal", "conv-1"), /The folder of -o changed during the turn/);
  assert.deepEqual(fs.readdirSync(real), []);
  assert.equal(fs.readFileSync(path.join(victim, "out.md"), "utf8"), "planted by the job");
});

test("a signal that comes while the CLI copies the images still ends the call with 143 and `interrupted`", async (t) => {
  const s = setup(t, { conversation: THREAD, images: { "a.png": "a", "b.png": { size: 64 * 1024 * 1024 } }, result: { response: "the answer" } });
  let sent = false;
  const r = await start(t, s, ["exec"], (child) => {
    child.stdout.on("data", (d) => {
      if (!sent && String(d).includes("image.saved")) {
        sent = true;
        child.kill("SIGTERM"); // after the first copy, while the second, large one is made
      }
    });
    child.stdin.end("x\n");
  });
  assert.ok(sent, "an image.saved line came");
  assert.equal(r.code, 143, r.stderr);
  assert.deepEqual(JSON.parse(r.lines.at(-1)), { type: "turn.failed", thread_id: THREAD, error: { reason: "interrupted", message: "Stopped by SIGTERM." } });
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

// ---- Images (design, section 6, "Images") ----

const brainOf = (home, id = THREAD) => path.join(home, ".gemini", "antigravity-cli", "brain", id);
// A second made-up conversation ID: a new thread needs a thread file of its own.
const THREAD2 = "5e5e5e5e-0000-4000-8000-000000000002";

for (const mode of ["read-only", "workspace-write"]) {
  test(`${mode}: the images of a new thread are copied into the folder of -o after -o is written, each with an image.saved line before the last line`, (t) => {
    const images = { "red_cube_1.png": "png bytes", "cube.JPG": "jpg bytes", "notes.txt": "not an image", "empty.gif": "" };
    const { home, job, cli } = setup(t, { conversation: THREAD, images, result: { response: "Made it." } });
    const out = path.join(job, "out.md");
    const r = cli(["exec", "--json", "-s", mode, "-o", out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    const lines = r.lines.map((line) => JSON.parse(line));
    const saved = lines.filter((l) => l.type === "image.saved");
    assert.deepEqual(saved, [{ type: "image.saved", path: path.join(job, "cube.JPG") }, { type: "image.saved", path: path.join(job, "red_cube_1.png") }]);
    assert.deepEqual(lines.slice(-3).map((l) => l.type), ["image.saved", "image.saved", "turn.completed"], "after agy's events, before the last line");
    assert.equal(lines.findIndex((l) => l.type === "image.saved"), lines.findIndex((l) => l.event === "result") + 1);
    assert.deepEqual(listing(job), { "cube.JPG": "jpg bytes", "out.md": "Made it.", "red_cube_1.png": "png bytes" });
    const time = (name) => fs.statSync(path.join(job, name), { bigint: true }).mtimeNs;
    assert.ok(time("out.md") <= time("cube.JPG") && time("out.md") <= time("red_cube_1.png"), "-o is written before the copies");
    assert.deepEqual(listing(brainOf(home)), images, "agy's folder is not changed");
  });
}

test("images: an image whose name is the name of -o gets -2, and -o keeps the answer", (t) => {
  const { job, cli } = setup(t, { conversation: THREAD, images: { "out.png": "image" }, result: { response: "Done." } });
  const r = cli(["exec", "-o", path.join(job, "out.png")]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.lines.map((line) => JSON.parse(line)).filter((l) => l.type === "image.saved"), [{ type: "image.saved", path: path.join(job, "out-2.png") }]);
  assert.deepEqual(listing(job), { "out-2.png": "image", "out.png": "Done." });
});

test("images in a follow-up: an image of an earlier turn is not copied again, a changed one is, and a name the folder has gets -2", (t) => {
  const { job, cli, setScenario } = setup(t, { conversation: THREAD, images: { "a.png": "first" }, result: { response: "one" } });
  assert.equal(cli(["exec", "--json", "-o", path.join(job, "out.md")]).status, 0);
  assert.deepEqual(listing(job), { "a.png": "first", "out.md": "one" });

  setScenario({ echoConversation: true, images: { "b.png": "second" }, result: { response: "two" } });
  let r = cli(["exec", "resume", THREAD, "--json", "-o", path.join(job, "out-2.md")]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.lines.map((line) => JSON.parse(line)).filter((l) => l.type === "image.saved"), [{ type: "image.saved", path: path.join(job, "b.png") }]);

  setScenario({ echoConversation: true, images: { "a.png": "changed, longer" }, result: { response: "three" } });
  r = cli(["exec", "resume", THREAD, "--json", "-o", path.join(job, "out-3.md")]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.lines.map((line) => JSON.parse(line)).filter((l) => l.type === "image.saved"), [{ type: "image.saved", path: path.join(job, "a-2.png") }]);
  assert.deepEqual(listing(job), { "a-2.png": "changed, longer", "a.png": "first", "b.png": "second", "out-2.md": "two", "out-3.md": "three", "out.md": "one" });
});

test("images: a failed turn copies nothing, and a copy that fails gives exit 1 (`internal`) that names the file, after -o was written", { skip: process.getuid() === 0 }, (t) => {
  const { home, job, cli, setScenario } = setup(t, { conversation: THREAD, images: { "a.png": "a" }, stderr: "boom\n", exit: 1 });
  const out = path.join(job, "out.md");
  let r = cli(["exec", "--json", "-o", out]);
  assert.equal(r.status, 1);
  assert.deepEqual(fs.readdirSync(job), [], "agy failed: no copy, no -o");

  setScenario({ conversation: THREAD2, images: { "a.png": "a", "z.png": { text: "z", mode: 0o000 } }, result: { response: "the answer" } });
  try {
    r = cli(["exec", "--json", "-o", out]);
  } finally {
    fs.chmodSync(path.join(brainOf(home, THREAD2), "z.png"), 0o600);
  }
  assert.equal(r.status, 1, r.stderr);
  assert.ok(failedLine(r, "internal", THREAD2).includes(path.join(brainOf(home, THREAD2), "z.png")));
  assert.equal(fs.readFileSync(out, "utf8"), "the answer", "-o was written before the images; exit 1 says that the caller must not use it");
  const saved = r.lines.map((line) => JSON.parse(line)).filter((l) => l.type === "image.saved");
  assert.deepEqual(saved, [{ type: "image.saved", path: path.join(job, "a.png") }], "the copy made before the failure has its line");
  assert.deepEqual(fs.readdirSync(job).sort(), ["a.png", "out.md"]);
});

test("-o: a folder of -o, or one above it, made a symlink during the turn gives exit 1 (`internal`), and nothing is written or deleted where the link leads", (t) => {
  const { base, job, cli, setScenario } = setup(t);
  for (const [out, swap, conversation] of [
    ["sub/out.md", "sub", THREAD],
    ["up/b/out.md", "up", THREAD2]
  ]) {
    const [victim] = makeDirs(base, `victim-${swap}`, `victim-${swap}/b`);
    for (const dir of [victim, path.join(victim, "b")]) fs.writeFileSync(path.join(dir, "out.md"), "the user's file");
    makeDirs(job, path.dirname(out));
    setScenario({
      conversation,
      images: { "a.png": "image" },
      result: { response: "the answer" },
      shell: `mv '${job}/${swap}' '${job}/${swap}-old' && ln -s '${victim}' '${job}/${swap}'`
    });
    const r = cli(["exec", "--json", "-s", "workspace-write", "--add-dir", job, "-o", path.join(job, out)]);
    assert.equal(r.status, 1, `${out}: ${r.stderr}`);
    assert.match(failedLine(r, "internal", conversation), /The folder of -o changed during the turn/, out);
    assert.ok(!r.stdout.includes("image.saved"), out);
    for (const dir of [victim, path.join(victim, "b")]) {
      assert.deepEqual(fs.readdirSync(dir).filter((name) => name !== "b"), ["out.md"], `${out}: nothing new in ${dir}`);
      assert.equal(fs.readFileSync(path.join(dir, "out.md"), "utf8"), "the user's file", `${out}: ${dir}/out.md is kept`);
    }
  }
});

test("-o made a symlink during the turn: the link is replaced by the answer, and the file it led to is not written", (t) => {
  const { base, job, cli, setScenario } = setup(t);
  const victim = path.join(base, "victim.txt");
  fs.writeFileSync(victim, "keep me");
  const out = path.join(job, "out.md");
  setScenario({ conversation: THREAD, result: { response: "the answer" }, shell: `ln -s '${victim}' '${out}'` });
  const r = cli(["exec", "--json", "-s", "workspace-write", "--add-dir", job, "-o", out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(victim, "utf8"), "keep me");
  assert.ok(fs.lstatSync(out).isFile(), "a plain file");
  assert.equal(fs.readFileSync(out, "utf8"), "the answer");
});

test("-o through a folder link that the caller gave: the copies and -o go into the real folder", (t) => {
  const { base, job, cli } = setup(t, { conversation: THREAD, images: { "a.png": "image" }, result: { response: "the answer" } });
  fs.symlinkSync(job, path.join(base, "job-link"));
  const r = cli(["exec", "--json", "-o", path.join(base, "job-link", "out.md")]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.lines.map((line) => JSON.parse(line)).filter((l) => l.type === "image.saved"), [{ type: "image.saved", path: path.join(job, "a.png") }]);
  assert.deepEqual(listing(job), { "a.png": "image", "out.md": "the answer" });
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
  assert.ok(second.argv.includes(`--settings=${JSON.stringify({ agentMode: "", permissions: { allow: [commandRule(second.policy), "mcp(*)"] } })}`));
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

// ---- Findings of the code review ----

test("-o that is a folder is not refused before the turn: the write after it fails with exit 1 (`internal`), and the folder stays", (t) => {
  const { job, cli } = setup(t);
  fs.writeFileSync(path.join(job, "kept.txt"), "kept");
  const r = cli(["exec", "-o", job]);
  assert.equal(r.status, 1, r.stderr);
  failedLine(r, "internal", "conv-1");
  assert.equal(fs.readFileSync(path.join(job, "kept.txt"), "utf8"), "kept");
});

test("a relative -o and --output-schema are joined to the current folder as text: a link before a `..` is followed first", (t) => {
  const { project, job, cli, recorded } = setup(t, { result: { response: "", structured_output: { ok: true } } });
  const [sub] = makeDirs(job, "sub");
  fs.symlinkSync(sub, path.join(project, "link"));
  fs.writeFileSync(path.join(job, "schema.json"), "{}");
  fs.writeFileSync(path.join(project, "schema.json"), "{ not json");
  const r = cli(["exec", "-o", "link/../out.md", "--output-schema", "link/../schema.json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(job, "out.md"), "utf8"), '{"ok":true}', "the folder above the link's target");
  assert.ok(!fs.existsSync(path.join(project, "out.md")));
  assert.ok(recorded().argv.includes(`--json-schema=${project}/link/../schema.json`));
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

// Starts the CLI with pipes, and resolves with its exit code, output and time when it has ended. `drive` gets the
// child and `mark()`, which starts the clock for `ms`; else it runs from the start.
function start(t, s, args, drive) {
  return new Promise((resolve) => {
    const argv = args.includes("-o") ? args : [...args, "-o", path.join(s.job, "out.md")];
    const child = spawn(process.execPath, [BIN, ...argv], { cwd: s.project, env: s.env, stdio: ["pipe", "pipe", "pipe"], detached: true });
    let from = Date.now();
    const guard = setTimeout(() => child.kill("SIGKILL"), 8000);
    t.after(() => child.kill("SIGKILL"));
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code, sig) => {
      clearTimeout(guard);
      resolve({ code, sig, stdout, stderr, ms: Date.now() - from, lines: stdout.split("\n").filter(Boolean) });
    });
    drive(child, () => (from = Date.now()));
  });
}

// Starts the CLI on a long turn, sends `signal` after its first stdout line, and times the rest from the signal.
const interrupt = (t, s, signal) =>
  start(t, s, ["exec", "--json"], (child, mark) => {
    let seen = "";
    child.stdout.on("data", (d) => {
      seen += d;
      if (seen.includes("\n") && mark !== null) {
        mark();
        mark = null;
        child.kill(signal);
      }
    });
    child.stdin.end("Run a long command.\n");
  });

test("a second turn in a thread while one runs gives exit 2 (`thread`) at once, with no agy call and the run folder as it was; when the first is killed, the thread is free", async (t) => {
  const s = setup(t);
  assert.equal(s.cli(["exec", "--json"]).status, 0);
  const policyFile = path.join(s.recorded().cwd, "control", "policy.json");
  s.setScenario({ hang: true, echoConversation: true });
  let second = null;
  let third = null;
  let policyDuring = null;
  await start(t, s, ["exec", "resume", "conv-1", "--json"], (child) => {
    t.after(() => {
      try {
        process.kill(-child.pid, "SIGKILL"); // the stand-in agy, which outlives the killed CLI
      } catch {
        /* already gone */
      }
    });
    child.stdout.once("data", () => {
      // The first follow-up runs: agy has sent its first event. A second one, with other access flags, must not touch the run folder.
      const before = fs.readFileSync(policyFile, "utf8");
      const record = fs.readFileSync(s.record, "utf8");
      second = spawnSync(process.execPath, [BIN, "exec", "-s", "workspace-write", "resume", "conv-1", "--json", "-i", "notes.txt", "-o", path.join(s.job, "out-2.md")], { input: "Second.\n", cwd: s.project, env: s.env, encoding: "utf8" });
      // The lock comes before the checks of the roots: a third call whose project holds agy config gets `thread`, not `hooks`.
      const [hooked] = makeDirs(s.base, "hooked/.agents");
      fs.writeFileSync(path.join(hooked, "hooks.json"), "{}");
      third = spawnSync(process.execPath, [BIN, "exec", "-C", path.dirname(hooked), "resume", "conv-1", "-o", path.join(s.job, "out-3.md")], { input: "Third.\n", cwd: s.project, env: s.env, encoding: "utf8" });
      policyDuring = { same: fs.readFileSync(policyFile, "utf8") === before, noAgyCall: fs.readFileSync(s.record, "utf8") === record };
      child.kill("SIGKILL"); // only the CLI: a dead holder leaves no lock
    });
    child.stdin.end("First.\n");
  });
  assert.equal(second.status, 2, second.stderr);
  const last = JSON.parse(second.stdout.trim().split("\n").at(-1));
  assert.deepEqual([last.type, last.thread_id, last.error.reason], ["turn.failed", "conv-1", "thread"]);
  assert.match(last.error.message, /The thread conv-1 has a turn that still runs/);
  assert.equal(second.stdout.trim().split("\n").length, 1, "the only line");
  assert.deepEqual(policyDuring, { same: true, noAgyCall: true });
  assert.equal(third.status, 2, third.stderr);
  assert.equal(JSON.parse(third.stdout.trim().split("\n").at(-1)).error.reason, "thread", "the lock is taken before the roots are checked");
  assert.equal(JSON.parse(fs.readFileSync(policyFile, "utf8")).mode, "read-only");

  s.setScenario({ echoConversation: true });
  const after = s.cli(["exec", "resume", "conv-1", "--json"]);
  assert.equal(after.status, 0, after.stderr);
  assert.deepEqual(JSON.parse(after.last), { type: "turn.completed", thread_id: "conv-1" });
});

test("a call that a check refuses leaves no run folder behind", (t) => {
  const { project, stateRoot, cli } = setup(t);
  makeDirs(project, ".agents/plugins");
  const r = cli(["exec", "--json"]);
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.last).error.reason, "hooks");
  assert.deepEqual(fs.readdirSync(path.join(stateRoot, "runs")), [], "the lock comes after the checks: a run folder with only a lock file would never be pruned");
});

test("a PATH with a character that the command rule cannot hold gives exit 2 (`usage`)", (t) => {
  const { env, cli, recorded } = setup(t);
  const extraEnv = { PATH: `${env.PATH}:/opt/odd (x86)/bin` };
  const r = cli(["exec", "--json"], { extraEnv });
  assert.equal(r.status, 2);
  assert.match(failedLine(r, "usage"), /^The variable PATH has a character that the allow rule for commands cannot hold/);
  assert.equal(recorded(), null, "no agy call");
});

test("a flag in the place of a value is a usage error before any file is touched: `-o --json -` deletes and writes no file named --json", (t) => {
  const { project, cli, recorded } = setup(t);
  fs.writeFileSync(path.join(project, "--json"), "kept");
  const r = cli(["exec", "-o", "--json", "-"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^-o needs a value, and --json starts with "-"/);
  assert.equal(fs.readFileSync(path.join(project, "--json"), "utf8"), "kept");
  assert.equal(recorded(), null, "no agy call");
});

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

test("a closed stdout stops the run with exit 1 (`internal`), and -o is not deleted", async (t) => {
  const s = setup(t, { result: { response: "an answer" } });
  const out = path.join(s.job, "out.md");
  fs.writeFileSync(out, "an earlier answer");
  const r = await start(t, s, ["exec", "-o", out], (child) => {
    child.stdout.destroy(); // the first write to stdout, thread.started, fails with EPIPE
    child.stdin.end("x\n");
  });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^The run stopped on an error: .*EPIPE/);
  assert.equal(fs.readFileSync(out, "utf8"), "an earlier answer");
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

for (const [signal, exitCode] of [
  ["SIGTERM", 143],
  ["SIGINT", 130]
]) {
  test(`${signal} gives exit ${exitCode} at once: agy gets SIGTERM, and turn.failed (\`interrupted\`) is the last line`, async (t) => {
    const s = setup(t, { hang: true });
    const r = await interrupt(t, s, signal);
    assert.equal(r.code, exitCode, `signal ${r.sig}, stderr ${r.stderr}`);
    assert.ok(r.ms < 2900, `${r.ms} ms: before the 3 s grace for agy`);
    assert.deepEqual(JSON.parse(r.lines[0]), INIT());
    assert.deepEqual(JSON.parse(r.lines.at(-1)), { type: "turn.failed", thread_id: "conv-1", error: { reason: "interrupted", message: `Stopped by ${signal}.` } });
    assert.equal(r.stderr, `Stopped by ${signal}.\n`);
    assert.ok(fs.existsSync(`${s.record}.sigterm`), "agy got SIGTERM");
  });
}

test("SIGTERM gives exit 143 within 5 seconds, also when agy ignores SIGTERM: SIGKILL follows after 3 seconds", async (t) => {
  const s = setup(t, { hang: true, ignoreTerm: true });
  const r = await interrupt(t, s, "SIGTERM");
  assert.equal(r.code, 143, `signal ${r.sig}, stderr ${r.stderr}`);
  // The stop steps of the conduct skill send kill -9 5 s after the first signal: the CLI ends before that.
  assert.ok(r.ms >= 2900 && r.ms < 5000, `${r.ms} ms`);
  assert.equal(JSON.parse(r.lines.at(-1)).error.reason, "interrupted");
  assert.ok(fs.existsSync(`${s.record}.sigterm`), "agy got SIGTERM first");
  const left = spawnSync("/usr/bin/pgrep", ["-f", s.env.FAKE_AGY], { encoding: "utf8" }).stdout.trim();
  assert.equal(left, "", "agy is gone");
});

test("a follow-up is untrusted only when it repeats --untrusted (risk 24): the profile and HOME follow each turn's flags", (t) => {
  const { job, cli, recorded, setScenario } = setup(t);
  const closed = (policy) => fs.readFileSync(policy.profile, "utf8").includes('(subpath "/Users")');
  let r = cli(["exec", "--json", "--untrusted"]);
  assert.equal(r.status, 0, r.stderr);
  const first = recorded().policy;
  assert.ok(closed(first), "turn 1 with --untrusted has rule 3");
  assert.equal(first.env.HOME, first.scratch);

  setScenario({ echoConversation: true, result: { response: "second" } });
  r = cli(["exec", "--untrusted", "resume", "conv-1", "--json", "-o", path.join(job, "out-2.md")]);
  assert.equal(r.status, 0, r.stderr);
  const second = recorded().policy;
  assert.ok(closed(second), "a follow-up that repeats --untrusted keeps rule 3");
  assert.equal(second.env.HOME, second.scratch);

  setScenario({ echoConversation: true, result: { response: "third" } });
  r = cli(["exec", "resume", "conv-1", "--json", "-o", path.join(job, "out-3.md")]);
  assert.equal(r.status, 0, r.stderr);
  const third = recorded().policy;
  assert.ok(!closed(third), "a follow-up without --untrusted is trusted: no rule 3");
  assert.notEqual(third.env.HOME, third.scratch, "and HOME is not the scratch folder");
});
