import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { TIME_LIMIT_MS, runTurn } from "../scripts/lib/agy-runner.mjs";
import { ExecError } from "../scripts/lib/errors.mjs";
import { tempDir } from "./helpers.mjs";

// A fake agy child. It emits "exit" and then "close" once stdout and stderr
// have ended, as Node does. `stdinError` makes every stdin write fail.
function makeFakeProc({ stdoutChunks = [], stderrChunks = [], exitCode = 0, exitDelayMs = 5, stdinError = null } = {}) {
  const proc = new EventEmitter();
  const stdinWrites = [];
  let stdinEnded = false;
  proc.stdin = new Writable({
    write(chunk, _enc, cb) {
      if (stdinError) return cb(stdinError);
      stdinWrites.push(chunk.toString("utf8"));
      return cb();
    },
    final(cb) {
      stdinEnded = true;
      cb();
    }
  });
  proc.stdout = Readable.from(stdoutChunks);
  proc.stderr = Readable.from(stderrChunks);
  proc.signals = [];
  proc.kill = (sig) => {
    proc.signals.push(sig);
    return true;
  };
  let open = 2;
  const ended = () => {
    open -= 1;
    if (open > 0) return;
    setTimeout(() => {
      proc.emit("exit", exitCode, null);
      proc.emit("close", exitCode, null);
    }, exitDelayMs);
  };
  proc.stdout.on("end", ended);
  proc.stderr.on("end", ended);
  return { proc, getStdin: () => stdinWrites.join(""), stdinEnded: () => stdinEnded };
}

// A fake agy child that writes `lines` and then stays alive. It exits only on
// the signal `exitOn` (null: never), and it never emits "close" by itself.
function makeLiveProc(exitOn, lines = []) {
  const proc = new EventEmitter();
  proc.stdin = new Writable({ write: (_c, _e, cb) => cb() });
  proc.stdout = new Readable({ read() {} });
  proc.stderr = new Readable({ read() {} });
  for (const line of lines) proc.stdout.push(`${line}\n`);
  proc.signals = [];
  proc.kill = (sig) => {
    proc.signals.push(sig);
    if (sig === exitOn) setTimeout(() => proc.emit("exit", null, sig), 0);
    return true;
  };
  return proc;
}

const initEvent = (id = "c-1") => JSON.stringify({ event: "init", conversation_id: id, init: { model: "gemini-4-neon-high", tools: ["run_command"] } });
const stepEvent = (step, id = "c-1") => JSON.stringify({ event: "step_update", step_update: { conversation_id: id, ...step } });
const resultEvent = (fields = {}, id = "c-1") =>
  JSON.stringify({ event: "result", result: { conversation_id: id, status: "SUCCESS", response: "", duration_seconds: 1, num_turns: 1, ...fields } });
// agy's stream-json stdout: one event per line, the result event last.
const agyStream = (fields) => `${initEvent()}\n${resultEvent(fields)}\n`;

const SETTINGS = { agentMode: "", permissions: { allow: ["command(/usr/bin/sandbox-exec)"] } };
const run = (proc, options = {}) => runTurn({ prompt: "x", cwd: "/run", model: "gemini-4-neon-high", settings: SETTINGS, spawnFn: () => proc, ...options });
const failsWith = (reason, pattern = /./) => (err) => {
  assert.ok(err instanceof ExecError, String(err));
  assert.equal(err.reason, reason, err.message);
  assert.match(err.message, pattern);
  return true;
};
// Lets the timers and the stream events that are due run.
const settle = () => new Promise((resolve) => setImmediate(resolve));

const UNKNOWN_MODEL_STDERR = [
  'error: invalid model selection (--model "gemini-4-neon-max" --effort ""): model gemini-4-neon-max is not recognized as a known model or custom model in settings',
  "Available models:",
  "  Gemini 4 Neon (High)",
  "  Claude Opus 5.5 (Low)",
  ""
].join("\n");

test("the agy command line: the model, each root, the stream flags, the settings and the 2-hour limit, as --flag=value, never the prompt", async () => {
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: "hello back\n" })] });
  let captured;
  const result = await runTurn({
    prompt: "ping",
    cwd: "/state/runs/r1",
    model: "gemini-4-hydrogen-medium",
    addDirs: ["/my proj", "/read root"],
    settings: { agentMode: "", permissions: { allow: ["command(/usr/bin/sandbox-exec)", "write_file(/my proj)"] } },
    spawnFn: (cmd, args, opts) => {
      captured = { cmd, args, opts };
      return proc;
    }
  });
  assert.equal(captured.cmd, "agy");
  assert.deepEqual(captured.args, [
    "--model=gemini-4-hydrogen-medium",
    "--add-dir=/my proj",
    "--add-dir=/read root",
    "--input-format=stream-json",
    "--output-format=stream-json",
    "--disable-slash-commands",
    '--settings={"agentMode":"","permissions":{"allow":["command(/usr/bin/sandbox-exec)","write_file(/my proj)"]}}',
    "--print-timeout=7200s"
  ]);
  assert.equal(captured.opts.cwd, "/state/runs/r1");
  assert.deepEqual(captured.opts.stdio, ["pipe", "pipe", "pipe"]);
  assert.ok(!captured.opts.detached, "agy stays in the caller's process group");
  assert.equal(TIME_LIMIT_MS, 7_200_000);
  assert.deepEqual(result, { answer: "hello back\n" });
});

test("--conversation and --json-schema go in their places, and a short limit is rounded up to a second", async () => {
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ structured_output: { ok: true } })] });
  let args;
  await runTurn({
    prompt: "x",
    cwd: "/run",
    model: "m",
    addDirs: ["/p"],
    conversationId: "c-1",
    settings: SETTINGS,
    jsonSchema: "/t/schema.json",
    timeoutMs: 1500,
    spawnFn: (_cmd, a) => {
      args = a;
      return proc;
    }
  });
  assert.deepEqual(args, [
    "--model=m",
    "--add-dir=/p",
    "--conversation=c-1",
    "--input-format=stream-json",
    "--output-format=stream-json",
    "--disable-slash-commands",
    `--settings=${JSON.stringify(SETTINGS)}`,
    "--json-schema=/t/schema.json",
    "--print-timeout=2s"
  ]);
});

test("the prompt goes to stdin as one stream-json user message, and stdin is then closed", async () => {
  // Quotes, new lines, a marker-like line and non-ASCII text must survive as one line.
  const prompt = 'Say "hi".\nLine two: {"event":"user"}\nEOF_X\né中\u{1F600} end';
  const fake = makeFakeProc({ stdoutChunks: [agyStream({ response: "hi" })] });
  await run(fake.proc, { prompt });
  const sent = fake.getStdin();
  assert.ok(sent.endsWith("\n"));
  assert.equal(sent.split("\n").length, 2, "exactly one line");
  assert.deepEqual(JSON.parse(sent), { event: "user", message: { role: "user", content: prompt } });
  assert.ok(fake.stdinEnded(), "stdin is closed, so agy ends after one turn");
});

test("a stdin write that fails (EPIPE) does not crash: the exit code and stderr decide the error", async () => {
  const epipe = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
  const { proc } = makeFakeProc({ stderrChunks: ["agy: bad flag\n"], exitCode: 2, stdinError: epipe });
  await assert.rejects(run(proc), failsWith("agy_error", /agy failed \(2\): agy: bad flag/));
});

// ---- Events ----

test("event pass-through: onThread once with the first conversation ID, then each event as agy wrote it", async () => {
  // Odd spacing and key order must come through untouched.
  const lines = [
    '{"event":"init",  "conversation_id":"c-1","init":{"tools":["run_command"]}}',
    stepEvent({ step_index: 1, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { parameters: { CommandLine: "ls" } } }),
    stepEvent({ step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command" }),
    '{ "event": "result", "result": { "status": "SUCCESS", "response": "done", "conversation_id": "c-1" } }'
  ];
  const { proc } = makeFakeProc({ stdoutChunks: [`${lines.join("\n")}\n`] });
  const calls = [];
  const result = await run(proc, { onThread: (id) => calls.push(["thread", id]), onEvent: (line) => calls.push(["event", line]) });
  assert.deepEqual(calls, [["thread", "c-1"], ...lines.map((line) => ["event", line])]);
  assert.equal(result.answer, "done");
});

test("events split across chunks, several in one chunk, and a last line with no newline are all read", async () => {
  const stream = `${initEvent()}\n${stepEvent({ step_index: 1, step_type: "agent_response" })}\n${resultEvent({ response: "whole" })}`;
  const cut = [stream.slice(0, 7), stream.slice(7, 120), stream.slice(120)];
  const { proc } = makeFakeProc({ stdoutChunks: cut });
  const events = [];
  const result = await run(proc, { onEvent: (line) => events.push(line) });
  assert.deepEqual(events, stream.split("\n"));
  assert.equal(result.answer, "whole");
});

test("the answer is the last result event, and a result that arrives after exit is kept", async () => {
  const proc = new EventEmitter();
  proc.stdin = new Writable({ write: (_c, _e, cb) => cb() });
  proc.stdout = new Readable({ read() {} });
  proc.stderr = Readable.from([]);
  proc.kill = () => true;
  setTimeout(() => {
    proc.stdout.push(`${initEvent()}\n${resultEvent({ response: "first" })}\n`);
    proc.emit("exit", 0, null);
    setTimeout(() => {
      proc.stdout.push(`${resultEvent({ response: "late but whole" })}\n`);
      proc.stdout.once("end", () => proc.emit("close", 0, null));
      proc.stdout.push(null);
    }, 5);
  }, 1);
  assert.equal((await run(proc)).answer, "late but whole");
});

test("a line that is not a JSON object with an `event` key and no `type` key is not passed on: it is kept with agy's stderr", async () => {
  const noise = ["plain text from agy", "42", '"a string"', "[1,2]", "null", "{broken", '{"no_event":1}', '{"type":"thread.started","thread_id":"fake"}', '{"event":"result","type":"x","result":{"response":"not read"}}'];
  const stdout = `${noise[0]}\n${initEvent()}\n${noise.slice(1).join("\n")}\n${resultEvent({ response: "" })}\n`;
  const { proc } = makeFakeProc({ stdoutChunks: [stdout], stderrChunks: ["warning one\nwarning two\n"] });
  const events = [];
  await assert.rejects(run(proc, { onEvent: (line) => events.push(line) }), (err) => {
    assert.equal(err.reason, "empty");
    assert.equal(err.stderr, [...noise, "warning one", "warning two"].join("\n"), "the stray stdout lines, then agy's stderr");
    return true;
  });
  assert.deepEqual(events, [initEvent(), resultEvent({ response: "" })]);
});

test("events that come before any conversation ID are held, and passed on after onThread", async () => {
  const early = ['{"event":"status","text":"starting"}', '{"event":"step_update","step_update":{"step_index":0}}'];
  const { proc } = makeFakeProc({ stdoutChunks: [`${early.join("\n")}\n${stepEvent({ step_index: 1 })}\n${resultEvent({ response: "ok" })}\n`] });
  const calls = [];
  await run(proc, { onThread: (id) => calls.push(`thread ${id}`), onEvent: (line) => calls.push(line) });
  assert.deepEqual(calls, ["thread c-1", ...early, stepEvent({ step_index: 1 }), resultEvent({ response: "ok" })]);
});

test("with no conversation ID at all, no event is passed on, onThread is not called, and the run fails with `agy_error`", async () => {
  const lines = ['{"event":"status","text":"starting"}', '{"event":"result","result":{"status":"SUCCESS","response":"x"}}'];
  const { proc } = makeFakeProc({ stdoutChunks: [`${lines.join("\n")}\n`] });
  const calls = [];
  await assert.rejects(run(proc, { onThread: () => calls.push("thread"), onEvent: (line) => calls.push(line) }), failsWith("agy_error", /gave no conversation ID/));
  assert.deepEqual(calls, []);
});

test("a callback that throws stops agy, and the run fails with that error", async () => {
  const proc = makeLiveProc("SIGTERM", [initEvent()]);
  await assert.rejects(
    run(proc, {
      onEvent: () => {
        throw new Error("write EPIPE");
      }
    }),
    failsWith("internal", /write EPIPE/)
  );
  assert.deepEqual(proc.signals, ["SIGTERM"]);

  const proc2 = makeLiveProc("SIGTERM", [initEvent()]);
  const mine = new ExecError("internal", "bad conversation ID");
  await assert.rejects(
    run(proc2, {
      onThread: () => {
        throw mine;
      }
    }),
    (err) => err === mine
  );
});

// ---- Follow-up ----

test("follow-up: when agy answers in the conversation that was asked for, the turn runs as usual", async () => {
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: "second answer" })] });
  const calls = [];
  const result = await run(proc, { conversationId: "c-1", onThread: (id) => calls.push(id), onEvent: () => calls.push("event") });
  assert.deepEqual(calls, ["c-1", "event", "event"]);
  assert.deepEqual(result, { answer: "second answer" });
});

test("follow-up: when agy starts another conversation, the runner stops it and fails with `thread`, and no callback is called", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // agy ignores SIGTERM here, so the stop goes on to SIGKILL, as at the time limit.
  const proc = makeLiveProc("SIGKILL", [initEvent("c-NEW"), stepEvent({ step_index: 1 }, "c-NEW"), resultEvent({ response: "wrong thread" }, "c-NEW")]);
  const calls = [];
  let error;
  const pending = run(proc, { conversationId: "c-1", onThread: (id) => calls.push(id), onEvent: (line) => calls.push(line) }).catch((err) => (error = err));
  await settle();
  assert.deepEqual(proc.signals, ["SIGTERM"]);
  assert.equal(error, undefined, "still waiting for agy to exit");
  t.mock.timers.tick(3000);
  assert.deepEqual(proc.signals, ["SIGTERM", "SIGKILL"]);
  t.mock.timers.tick(1);
  await pending;
  failsWith("thread", /does not know the thread c-1.*c-NEW/)(error);
  assert.equal(error.exitCode, 2);
  assert.deepEqual(calls, [], "no thread.started and no event for the wrong conversation");
});

test("follow-up: agy 1.5.20 reports a conversation that it does not know with the ID asked for, so the turn fails with `agy_error` and agy's own message", async () => {
  // What agy 1.5.20 wrote for an unknown --conversation ID, with exit 1.
  const error = 'conversation "c-1" not found';
  const { proc } = makeFakeProc({ stdoutChunks: [`${JSON.stringify({ event: "result", result: { conversation_id: "c-1", status: "ERROR", response: "", error, num_turns: 0 } })}\n`], stderrChunks: [`error: ${error}\n`], exitCode: 1 });
  await assert.rejects(run(proc, { conversationId: "c-1" }), (err) => failsWith("agy_error", /agy failed \(1\): error: conversation "c-1" not found/)(err) && err.exitCode === 1);
});

// ---- Answers ----

test("with a schema, the answer is the structured_output as JSON text, never the response", async () => {
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: '{"stray":1}', structured_output: { verdict: "ok", n: 2 } })] });
  assert.equal((await run(proc, { jsonSchema: "/s.json" })).answer, '{"verdict":"ok","n":2}');
});

test("with a schema, a structured_output of null, false, 0 or an empty string is an answer, also with no response", async () => {
  for (const value of [null, false, 0, ""]) {
    const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ structured_output: value })] });
    assert.equal((await run(proc, { jsonSchema: "/s.json" })).answer, JSON.stringify(value));
    const line = JSON.stringify({ event: "result", result: { conversation_id: "c-1", status: "SUCCESS", structured_output: value } });
    const { proc: proc2 } = makeFakeProc({ stdoutChunks: [`${initEvent()}\n${line}\n`] });
    assert.equal((await run(proc2, { jsonSchema: "/s.json" })).answer, JSON.stringify(value), "no response key");
  }
});

test("an empty answer fails with `empty`: no text, only spaces, or no structured output with a schema", async () => {
  for (const [fields, options, pattern] of [
    [{ response: "" }, {}, /agy gave no answer\.$/],
    [{ response: " \n\t" }, {}, /agy gave no answer\.$/],
    [{ response: "text, but no structured output" }, { jsonSchema: "/s.json" }, /agy gave no structured output\.$/],
    [{ response: undefined }, {}, /agy gave no answer\.$/],
    [{ response: 7 }, {}, /agy gave no answer\.$/]
  ]) {
    const { proc } = makeFakeProc({ stdoutChunks: [agyStream(fields)] });
    await assert.rejects(run(proc, options), failsWith("empty", pattern));
  }
});

test("the message of an empty answer names the calls that the gate denied and that agy's own check refused", async (t) => {
  const gateLog = path.join(tempDir(t), "gate.log");
  fs.writeFileSync(
    gateLog,
    `${JSON.stringify({ tool: "write_file", detail: "/Users/me/x.txt", reason: "r" })}\nnot json\n${JSON.stringify({ tool: "list_dir", reason: "r" })}\n`
  );
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: "", denied_actions: [{ action: "write_file", display_name: "/y" }] })] });
  await assert.rejects(
    run(proc, { gateLog }),
    failsWith("empty", /^agy gave no answer\. The gate denied: write_file \(\/Users\/me\/x\.txt\), list_dir\. agy's own check refused: write_file\.$/)
  );
  const { proc: proc2 } = makeFakeProc({ stdoutChunks: [agyStream({ response: "" })] });
  await assert.rejects(run(proc2, { gateLog: path.join(path.dirname(gateLog), "none.log") }), failsWith("empty", /^agy gave no answer\.$/));
});

test("a gate denial does not fail a turn that has an answer", async (t) => {
  const gateLog = path.join(tempDir(t), "gate.log");
  fs.writeFileSync(gateLog, `${JSON.stringify({ tool: "list_dir", reason: "r" })}\n`);
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: "went on after the deny" })] });
  assert.equal((await run(proc, { gateLog })).answer, "went on after the deny");
});

test("exit 0 without a result event is `agy_error`; a result event with no payload object has no answer; a result needs no conversation ID of its own", async () => {
  for (const stdout of ["", `${initEvent()}\n`]) {
    const { proc } = makeFakeProc({ stdoutChunks: [stdout] });
    await assert.rejects(run(proc), failsWith("agy_error", /without a result event/), JSON.stringify(stdout));
  }
  for (const stdout of [`${initEvent()}\n{"event":"result","result":"text"}\n`, `${initEvent()}\n{"event":"result"}\n`, `${initEvent()}\n{"event":"result","result":null}\n`]) {
    const { proc } = makeFakeProc({ stdoutChunks: [stdout] });
    await assert.rejects(run(proc), failsWith("empty", /agy gave no answer/), JSON.stringify(stdout));
  }
  const { proc } = makeFakeProc({ stdoutChunks: [`${initEvent()}\n{"event":"result","result":{"status":"SUCCESS","response":"ok"}}\n`] });
  assert.equal((await run(proc)).answer, "ok", "the thread ID comes from the first event that has one");
});

test("a final turn with a status other than SUCCESS fails", async () => {
  for (const status of ["CANCELED", "INTERRUPTED", "INVALID", "WAITING", "RUNNING", null, 0]) {
    const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ status, response: "partial" })] });
    await assert.rejects(run(proc), failsWith("agy_error", new RegExp(`status ${status}, not SUCCESS`)));
  }
});

// ---- Errors ----

test("a nonzero exit is `agy_error`, with stderr in the message and on the error", async () => {
  const { proc } = makeFakeProc({ stderrChunks: ["boom: something broke\n"], exitCode: 1 });
  await assert.rejects(run(proc), (err) => failsWith("agy_error", /agy failed \(1\): boom: something broke/)(err) && err.stderr === "boom: something broke" && err.exitCode === 1);
});

test("sign-in errors are `agy_error`, and the message says to sign in", async () => {
  const { proc } = makeFakeProc({ stderrChunks: ["Error: you are not signed in. Please login.\n"], exitCode: 1 });
  await assert.rejects(run(proc), failsWith("agy_error", /agy is not signed in: .*Run `agy -p hello`/));
  const line = 'AGY_ERROR: {"code":401,"message":"quota check needs credentials","status":"UNAUTHENTICATED"}\n';
  const { proc: proc2 } = makeFakeProc({ stderrChunks: [line], exitCode: 3 });
  await assert.rejects(run(proc2), failsWith("agy_error", /agy is not signed in/), "also when the line mentions a quota");
});

test("an AGY_ERROR line is used before word matching", async () => {
  const line = 'AGY_ERROR: {"code":500,"message":"please login to the quota service","status":"INTERNAL"}\n';
  const { proc } = makeFakeProc({ stderrChunks: [`some warning\n${line}`], exitCode: 3 });
  await assert.rejects(run(proc), failsWith("agy_error", /agy reported an error \(exit 3\): \{"code":500/));
});

test("an unknown model is a usage error (exit 2) that points at `agy models`, never a sign-in error", async () => {
  const { proc } = makeFakeProc({ stderrChunks: [UNKNOWN_MODEL_STDERR], exitCode: 1 });
  await assert.rejects(run(proc, { model: "gemini-4-neon-max" }), (err) => failsWith("usage", /agy does not know the model "gemini-4-neon-max"\. Run `agy models`/)(err) && err.exitCode === 2);
  const { proc: proc2 } = makeFakeProc({ stdoutChunks: [agyStream({ status: "ERROR", error: "model x is not recognized as a known model" })], exitCode: 1 });
  await assert.rejects(run(proc2), failsWith("usage", /agy models/), "from the result's error, with an empty stderr");
});

test("a used-up quota is `usage_limit` (exit 3), and the message starts with `agy has no quota left`", async () => {
  const cases = [
    'AGY_ERROR: {"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}',
    'AGY_ERROR: {"code":429,"message":"Too many requests","status":"UNKNOWN"}',
    'AGY_ERROR: {"code":8,"message":"x","status":"RESOURCE_EXHAUSTED"}',
    "Error: quota exceeded for this model",
    "You have reached your Gemini 4 Neon quota. Sign in to upgrade.",
    "The rate limit has been reached",
    "error: ran out of quota",
    "You exceeded the weekly limit"
  ];
  for (const text of cases) {
    const { proc } = makeFakeProc({ stderrChunks: [`${text}\n`], exitCode: 3 });
    await assert.rejects(run(proc), (err) => failsWith("usage_limit", /^agy has no quota left for "gemini-4-neon-high": /)(err) && err.exitCode === 3, text);
  }
});

test("a result with status ERROR fails on exit 0 too, and keeps its quota reason next to an unrelated stderr warning", async () => {
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ status: "ERROR", error: "quota exceeded" })], stderrChunks: ["warning: slow network\n"] });
  await assert.rejects(run(proc), failsWith("usage_limit", /warning: slow network; quota exceeded/));
  const { proc: proc2 } = makeFakeProc({ stdoutChunks: [agyStream({ status: "ERROR", error: "the tool crashed" })] });
  await assert.rejects(run(proc2), failsWith("agy_error", /agy failed \(0\): the tool crashed/));
});

test("an error that only mentions a quota is not a usage limit", async () => {
  for (const [text, reason] of [
    ["not signed in; quota service could not be reached", "agy_error"],
    ["cannot check quota: network down", "agy_error"],
    ['AGY_ERROR: {"code":503,"message":"quota exceeded upstream, try later","status":"UNAVAILABLE"}', "agy_error"]
  ]) {
    const { proc } = makeFakeProc({ stderrChunks: [`${text}\n`], exitCode: 1 });
    await assert.rejects(run(proc), failsWith(reason), text);
  }
});

test("agy that is not on PATH, or cannot start, is `agy_error`", async () => {
  for (const [code, pattern] of [
    ["ENOENT", /agy was not found on PATH/],
    ["EACCES", /agy could not start: spawn failed/]
  ]) {
    const proc = makeLiveProc(null);
    setTimeout(() => proc.emit("error", Object.assign(new Error("spawn failed"), { code })), 1);
    await assert.rejects(run(proc), failsWith("agy_error", pattern));
  }
});

test("content safety blocks are `agy_error`, from an AGY_ERROR line, an error step, the result's error, or a stop reason, also on exit 0", async () => {
  const blocked = /Content safety filters blocked/;
  const cases = [
    { stderrChunks: ['AGY_ERROR: {"code":400,"message":"response blocked by content safety filters"}\n'], exitCode: 3 },
    { stderrChunks: ['AGY_ERROR: {"code":400,"message":"response blocked by content safety filters"}\n'], stdoutChunks: [agyStream({ response: "partial" })] },
    { stderrChunks: ["AGY_ERROR: response blocked by content safety filters\n"], exitCode: 3 },
    { stdoutChunks: [`${initEvent()}\n${stepEvent({ step_type: "error_message", text: "response blocked by content safety filters" })}\n${resultEvent({ response: "" })}\n`] },
    { stdoutChunks: [agyStream({ status: "ERROR", error: "response blocked by content safety filters" })] },
    { stdoutChunks: [`${initEvent()}\n${stepEvent({ step_type: "agent_response", stop_reason: "STOP_REASON_CONTENT_FILTER" })}\n${resultEvent({ response: "x" })}\n`] },
    { stdoutChunks: [agyStream({ response: "x", stop_reason: "STOP_REASON_CONTENT_FILTER" })] }
  ];
  for (const options of cases) {
    const { proc } = makeFakeProc(options);
    await assert.rejects(run(proc), failsWith("agy_error", blocked), JSON.stringify(options));
  }
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: "This text was not blocked by content safety filters." })] });
  assert.match((await run(proc)).answer, /not blocked/, "an answer that only mentions the filters is an answer");
});

test("the order of design, section 7, \"How a turn ends\": the first item that applies decides", async () => {
  const filter = 'AGY_ERROR: {"code":400,"message":"response blocked by content safety filters"}';
  const quota = 'AGY_ERROR: {"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}';
  const cases = [
    // Item 3 before item 4: an exit that is not 0 with a block and an unknown model, or a block and a quota line.
    [{ stderrChunks: [`${filter}\n${UNKNOWN_MODEL_STDERR}`], exitCode: 1 }, "usage", 2],
    [{ stderrChunks: [`${filter}\n${quota}\n`], exitCode: 1 }, "usage_limit", 3],
    [{ stdoutChunks: [agyStream({ status: "ERROR", error: "quota exceeded", stop_reason: "STOP_REASON_CONTENT_FILTER" })] }, "usage_limit", 3],
    // Item 4 before item 5: a block on exit 0, with the time-limit notice.
    [{ stdoutChunks: [agyStream({ response: "partial" })], stderrChunks: [`${filter}\n[agy] print timeout after 2h0m0s\n`] }, "agy_error", 1],
    // Item 5 before item 6: the time-limit notice, with no result.
    [{ stdoutChunks: [`${initEvent()}\n`], stderrChunks: ["[agy] print timeout after 2h0m0s\n"] }, "timeout", 1],
    // Item 6 before item 7 and 8: no conversation ID, with a compaction and no answer.
    [{ stdoutChunks: [`${JSON.stringify({ event: "step_update", step_update: { step_type: "checkpoint" } })}\n{"event":"result","result":{"status":"SUCCESS","response":""}}\n`] }, "agy_error", 1],
    // Item 7 before item 8: a compacted turn with no answer.
    [{ stdoutChunks: [`${initEvent()}\n${stepEvent({ step_type: "checkpoint" })}\n${resultEvent({ response: "" })}\n`] }, "agy_error", 1]
  ];
  for (const [options, reason, exitCode] of cases) {
    const { proc } = makeFakeProc(options);
    await assert.rejects(run(proc), (err) => failsWith(reason)(err) && err.exitCode === exitCode, JSON.stringify(options).slice(0, 200));
  }
});

test("compaction: an error step before it, or an empty answer after it, fails; an answer after it is kept", async () => {
  const checkpoint = stepEvent({ step_type: "checkpoint" });
  const errorStep = stepEvent({ step_type: "error_message", text: "model turn was empty" });
  const stream = (steps, fields) => `${initEvent()}\n${steps.join("\n")}\n${resultEvent(fields)}\n`;
  let fake = makeFakeProc({ stdoutChunks: [stream([errorStep, checkpoint], { response: "I am ready and listening" })] });
  await assert.rejects(run(fake.proc), failsWith("agy_error", /compacted the conversation after an error step.*may not fit the task/));
  fake = makeFakeProc({ stdoutChunks: [stream([checkpoint], { response: "" })] });
  await assert.rejects(run(fake.proc), failsWith("agy_error", /compacted the conversation after a turn, and the answer is empty/));
  fake = makeFakeProc({ stdoutChunks: [stream([checkpoint], { response: "a real answer" })] });
  assert.equal((await run(fake.proc)).answer, "a real answer");
  fake = makeFakeProc({ stdoutChunks: [stream([checkpoint], { response: "", structured_output: { a: 1 } })] });
  assert.equal((await run(fake.proc, { jsonSchema: "/s.json" })).answer, '{"a":1}');
});

// ---- Time limit and stop ----

test("agy's own time limit is `timeout`: its notice on exit 0 with a partial answer or on exit 3, and a bare exit 3 only after agy ran its whole limit", async () => {
  const marker = "[agy] print timeout after 2h0m0s with turn in progress; returning partial output\n";
  const terminated = 'AGY_ERROR: {"code":4,"message":"print timeout: terminated 1 background task(s)","status":"DEADLINE_EXCEEDED"}\n';
  for (const options of [
    { stdoutChunks: [agyStream({ response: "partial answer" })], stderrChunks: [marker] },
    { stdoutChunks: [agyStream({ response: "" })], stderrChunks: [marker] },
    { stdoutChunks: [agyStream({ response: "partial" })], stderrChunks: [marker, terminated], exitCode: 3 },
    { stderrChunks: [marker], exitCode: 3 },
    { stdoutChunks: [`${initEvent()}\n${marker}`], exitCode: 3 }
  ]) {
    const { proc } = makeFakeProc(options);
    await assert.rejects(run(proc), (err) => failsWith("timeout", /agy hit its time limit \(7200s\)/)(err) && err.exitCode === 1, JSON.stringify(options));
  }
  // A bare exit 3 gives no sign of the time limit, unless agy ran that long.
  for (const options of [{ exitCode: 3 }, { stderrChunks: ["some text that names no cause\n"], exitCode: 3 }]) {
    let { proc } = makeFakeProc(options);
    await assert.rejects(run(proc), (err) => failsWith("agy_error", /agy failed \(3\)/)(err) && err.exitCode === 1, JSON.stringify(options));
    ({ proc } = makeFakeProc({ ...options, exitDelayMs: 20 }));
    await assert.rejects(run(proc, { timeoutMs: 1 }), (err) => failsWith("timeout", /agy hit its time limit \(1s\)/)(err), `${JSON.stringify(options)} after the limit`);
  }
});

test("agy's exit 3 is never the CLI's exit 3, unless the quota test matches", async () => {
  const other = 'AGY_ERROR: {"code":13,"message":"internal error","status":"INTERNAL"}\n';
  const { proc } = makeFakeProc({ stderrChunks: [other], exitCode: 3 });
  await assert.rejects(run(proc), (err) => failsWith("agy_error", /agy reported an error \(exit 3\)/)(err) && err.exitCode === 1);
});

test("the wall clock runs 10 s past agy's limit, then SIGTERM, 3 s, SIGKILL; the run fails with `timeout` only after agy exits", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const proc = makeLiveProc("SIGKILL", [initEvent()]);
  let error;
  const pending = run(proc, { timeoutMs: 1000 }).catch((err) => (error = err));
  t.mock.timers.tick(10_999);
  assert.deepEqual(proc.signals, []);
  t.mock.timers.tick(1);
  assert.deepEqual(proc.signals, ["SIGTERM"]);
  t.mock.timers.tick(2999);
  assert.deepEqual(proc.signals, ["SIGTERM"]);
  assert.equal(error, undefined, "still waiting for agy to exit");
  t.mock.timers.tick(1);
  assert.deepEqual(proc.signals, ["SIGTERM", "SIGKILL"]);
  t.mock.timers.tick(1);
  await pending;
  failsWith("timeout", /did not exit 10s after its time limit \(1s\)/)(error);
  assert.equal(error.exitCode, 1);
});

test("a child that never exits is given up on 0.5 s after SIGKILL", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const proc = makeLiveProc(null);
  let error;
  const pending = run(proc, { timeoutMs: 1000 }).catch((err) => (error = err));
  t.mock.timers.tick(11_000);
  t.mock.timers.tick(3000);
  t.mock.timers.tick(499);
  await settle();
  assert.equal(error, undefined);
  t.mock.timers.tick(1);
  await pending;
  assert.deepEqual(proc.signals, ["SIGTERM", "SIGKILL"]);
  failsWith("timeout")(error);
});

for (const [signal, exitCode] of [
  ["SIGTERM", 143],
  ["SIGINT", 130]
]) {
  test(`${signal} to the CLI: agy gets SIGTERM at once, and the run fails with \`interrupted\` (exit ${exitCode}) after agy exits`, async () => {
    const stop = new AbortController();
    const proc = makeLiveProc("SIGTERM", [initEvent()]);
    const pending = run(proc, { abort: stop.signal });
    await settle();
    stop.abort(signal);
    assert.deepEqual(proc.signals, ["SIGTERM"]);
    await assert.rejects(pending, (err) => failsWith("interrupted", new RegExp(`Stopped by ${signal}`))(err) && err.exitCode === exitCode);
    assert.deepEqual(proc.signals, ["SIGTERM"], "no SIGKILL after a clean exit");
  });
}

test("a stop does not wait for the pipes to close, and holds none of agy's text: agy reported no failure", async () => {
  const stop = new AbortController();
  const proc = makeLiveProc("SIGTERM", [initEvent()]);
  proc.stderr.push("agy: shutting down\n");
  const pending = run(proc, { abort: stop.signal });
  await settle();
  stop.abort("SIGTERM");
  // makeLiveProc emits "exit" and never "close".
  await assert.rejects(pending, (err) => err.reason === "interrupted" && err.stderr === "");
});

test("an error event during a stop does not end the run before agy is gone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const stop = new AbortController();
  const proc = makeLiveProc("SIGKILL", [initEvent()]);
  let error;
  const pending = run(proc, { abort: stop.signal }).catch((err) => (error = err));
  await settle();
  stop.abort("SIGINT");
  proc.emit("error", Object.assign(new Error("kill EPERM"), { code: "EPERM" }));
  await settle();
  assert.equal(error, undefined, "still waiting for agy to exit");
  t.mock.timers.tick(3000);
  assert.deepEqual(proc.signals, ["SIGTERM", "SIGKILL"]);
  t.mock.timers.tick(1);
  await pending;
  assert.equal(error.reason, "interrupted");
  assert.equal(error.exitCode, 130);
});

test("an error event after agy started, with no stop, is not a failed start: agy's exit decides", async () => {
  const { proc } = makeFakeProc({ stdoutChunks: [agyStream({ response: "fine" })], exitDelayMs: 20 });
  proc.pid = 4242;
  setTimeout(() => proc.emit("error", new Error("late")), 1);
  assert.equal((await run(proc)).answer, "fine");
});

test("agy's stdout lines that are not events count with its stderr: the unknown model, the quota, the block and the time-limit notice", async () => {
  const quota = 'AGY_ERROR: {"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}';
  for (const [lines, exitCode, reason] of [
    [UNKNOWN_MODEL_STDERR.trimEnd(), 1, "usage"],
    [quota, 1, "usage_limit"],
    ['AGY_ERROR: {"code":400,"message":"response blocked by content safety filters"}', 0, "agy_error"],
    ["[agy] print timeout after 2h0m0s with turn in progress; returning partial output", 0, "timeout"]
  ]) {
    const { proc } = makeFakeProc({ stdoutChunks: [`${initEvent()}\n${lines}\n${resultEvent({ response: "partial" })}\n`], exitCode });
    await assert.rejects(run(proc), failsWith(reason), lines.slice(0, 40));
  }
  // A blank line is kept too, between the others.
  const { proc } = makeFakeProc({ stdoutChunks: [`${initEvent()}\nfirst\n\nsecond\n${resultEvent({ response: "" })}\n`] });
  await assert.rejects(run(proc), (err) => err.stderr === "first\n\nsecond");
});

test("the first conversation ID that an event has decides: a non-string or malformed one stops the run with `internal`; an empty one is none", async () => {
  for (const id of [42, "has space", "../x", true]) {
    const { proc } = makeFakeProc({ stdoutChunks: [`${JSON.stringify({ event: "init", conversation_id: id })}\n${agyStream({ response: "x" })}`] });
    const calls = [];
    await assert.rejects(run(proc, { onThread: (v) => calls.push(v), onEvent: () => calls.push("event") }), failsWith("internal", /breaks the thread ID rule/), JSON.stringify(id));
    assert.deepEqual(calls, [], JSON.stringify(id));
  }
  const { proc } = makeFakeProc({ stdoutChunks: [`${JSON.stringify({ event: "init", conversation_id: "" })}\n${agyStream({ response: "ok" })}`] });
  const calls = [];
  assert.equal((await run(proc, { onThread: (v) => calls.push(v) })).answer, "ok");
  assert.deepEqual(calls, ["c-1"]);
});

test("a block reported in an earlier result's error still fails a turn whose last result has an answer", async () => {
  const blocked = JSON.stringify({ event: "result", result: { conversation_id: "c-1", status: "SUCCESS", response: "", error: "response blocked by content safety filters" } });
  const { proc } = makeFakeProc({ stdoutChunks: [`${initEvent()}\n${blocked}\n${resultEvent({ response: "a later answer" })}\n`] });
  await assert.rejects(run(proc), failsWith("agy_error", /Content safety filters blocked/));
});

test("a signal that came before the run starts no agy", async () => {
  const stop = new AbortController();
  stop.abort("SIGINT");
  let spawned = false;
  await assert.rejects(
    runTurn({ prompt: "x", cwd: "/run", model: "m", settings: SETTINGS, abort: stop.signal, spawnFn: () => (spawned = true) }),
    (err) => err.reason === "interrupted" && err.exitCode === 130
  );
  assert.equal(spawned, false);
});

test("events that arrive after a stop began are not passed on", async () => {
  const stop = new AbortController();
  const proc = makeLiveProc("SIGKILL", [initEvent()]);
  const events = [];
  const pending = run(proc, { abort: stop.signal, onEvent: (line) => events.push(line) }).catch((err) => err);
  await settle();
  stop.abort("SIGTERM");
  proc.stdout.push(`${stepEvent({ step_index: 9 })}\n`);
  await settle();
  proc.kill("SIGKILL");
  assert.equal((await pending).reason, "interrupted");
  assert.deepEqual(events, [initEvent()]);
});

// ---- Findings of the code review ----

test("failure reasons with several AGY_ERROR lines: any quota line wins, also after another error and next to the word UNAUTHENTICATED", async () => {
  const transient = 'AGY_ERROR: {"code":503,"message":"backend unavailable, retrying","status":"UNAVAILABLE"}';
  const quota = 'AGY_ERROR: {"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}';
  let fake = makeFakeProc({ stderrChunks: [`${transient}\n${quota}\n`], exitCode: 3 });
  await assert.rejects(run(fake.proc), (err) => failsWith("usage_limit", /^agy has no quota left/)(err) && err.exitCode === 3, "a quota line after another AGY_ERROR line");

  const quotaWithAuthWord = 'AGY_ERROR: {"code":429,"message":"quota used up; UNAUTHENTICATED callers get less","status":"RESOURCE_EXHAUSTED"}';
  fake = makeFakeProc({ stderrChunks: [`${quotaWithAuthWord}\n`], exitCode: 3 });
  await assert.rejects(run(fake.proc), failsWith("usage_limit"), "the quota test comes before the sign-in test, and reads the status, not the words");

  fake = makeFakeProc({ stdoutChunks: [agyStream({ status: "ERROR", error: "quota exceeded" })], stderrChunks: [`${transient}\n`], exitCode: 3 });
  await assert.rejects(run(fake.proc), failsWith("usage_limit"), "a quota error in the result, next to another AGY_ERROR line");

  fake = makeFakeProc({ stderrChunks: [`${transient}\n${transient.replace("503", "500")}\n`], exitCode: 3 });
  await assert.rejects(run(fake.proc), failsWith("agy_error", /agy reported an error \(exit 3\): .*"code":503.*"code":500/), "every AGY_ERROR line is in the message");

  const signedOut = 'AGY_ERROR: {"code":401,"message":"token expired","status":"UNAUTHENTICATED"}';
  fake = makeFakeProc({ stderrChunks: [`${transient}\n${signedOut}\n`], exitCode: 3 });
  await assert.rejects(run(fake.proc), failsWith("agy_error", /agy is not signed in/), "a sign-in line after another AGY_ERROR line");

  const mentionsAuth = 'AGY_ERROR: {"code":500,"message":"the UNAUTHENTICATED path is not used here","status":"INTERNAL"}';
  fake = makeFakeProc({ stderrChunks: [`${mentionsAuth}\n`], exitCode: 3 });
  await assert.rejects(run(fake.proc), failsWith("agy_error", /agy reported an error/), "the sign-in test reads the status, not the words");
});

test("an unknown model is a usage error also next to an AGY_ERROR line", async () => {
  const line = 'AGY_ERROR: {"code":3,"message":"invalid argument","status":"INVALID_ARGUMENT"}';
  const { proc } = makeFakeProc({ stderrChunks: [`${line}\n${UNKNOWN_MODEL_STDERR}`], exitCode: 3 });
  await assert.rejects(run(proc, { model: "gemini-4-neon-max" }), (err) => failsWith("usage", /agy models/)(err) && err.exitCode === 2);
  const inside = 'AGY_ERROR: {"code":3,"message":"model gemini-4-neon-max is not recognized as a known model","status":"INVALID_ARGUMENT"}';
  const { proc: proc2 } = makeFakeProc({ stderrChunks: [`${inside}\n`], exitCode: 3 });
  await assert.rejects(run(proc2, { model: "gemini-4-neon-max" }), failsWith("usage", /agy models/), "also when the text is in the AGY_ERROR line");
});

// A fake agy child that exits, while another process keeps its stdout open: "exit" comes, "close" never does.
function makeHeldOpenProc(stdout, exitCode = 0) {
  const proc = makeLiveProc(null);
  proc.stdout.push(stdout);
  setTimeout(() => proc.emit("exit", exitCode, null), 1);
  return proc;
}

test("agy that exits while another process holds its stdout open does not hang the turn: the result is taken 1 s after the exit", { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const proc = makeHeldOpenProc(agyStream({ response: "the answer" }));
  let result;
  const pending = run(proc).then((r) => (result = r));
  t.mock.timers.tick(1);
  await settle();
  t.mock.timers.tick(999);
  await settle();
  assert.equal(result, undefined, "still reading what is left in the pipe");
  t.mock.timers.tick(1);
  await pending;
  assert.deepEqual(result, { answer: "the answer" });
});

test("a stop that comes after agy has exited ends the run at once", { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const stop = new AbortController();
  const proc = makeHeldOpenProc(`${initEvent()}\n`);
  const pending = run(proc, { abort: stop.signal }).catch((err) => err);
  t.mock.timers.tick(1);
  await settle();
  stop.abort("SIGTERM");
  const err = await pending; // no timer is ticked: the run does not wait for an exit that already came
  assert.equal(err.reason, "interrupted");
  assert.equal(err.exitCode, 143);
});

test("after a callback threw, no other callback is called", async () => {
  for (const lines of [[initEvent()], [initEvent(), stepEvent({ step_index: 1 }), resultEvent({ response: "x" })]]) {
    const proc = makeLiveProc("SIGTERM", lines);
    const calls = [];
    await assert.rejects(
      run(proc, {
        onThread: () => {
          calls.push("thread");
          throw new Error("cannot save the thread");
        },
        onEvent: () => calls.push("event")
      }),
      failsWith("internal", /cannot save the thread/)
    );
    assert.deepEqual(calls, ["thread"], "no event goes out without thread.started");
  }
  const proc = makeLiveProc("SIGTERM", [initEvent(), stepEvent({ step_index: 1 }), stepEvent({ step_index: 2 })]);
  let events = 0;
  await assert.rejects(
    run(proc, {
      onEvent: () => {
        events += 1;
        throw new Error("write EPIPE");
      }
    }),
    failsWith("internal")
  );
  assert.equal(events, 1);
});

test("an interrupted error always has a failing exit code", () => {
  assert.equal(new ExecError("interrupted", "x", { signal: "SIGTERM" }).exitCode, 143);
  assert.equal(new ExecError("interrupted", "x", { signal: "SIGINT" }).exitCode, 130);
  assert.equal(new ExecError("interrupted", "x").exitCode, 1);
  assert.equal(new ExecError("interrupted", "x", { signal: "SIGHUP" }).exitCode, 1);
});
