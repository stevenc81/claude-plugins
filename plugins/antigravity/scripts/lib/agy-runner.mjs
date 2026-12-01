// Runs one turn of agy, adapted from the gemini plugin's agy-runner.mjs.
import { spawn as nodeSpawn } from "node:child_process";
import fs from "node:fs";
import { ExecError, interruptedError } from "./errors.mjs";
import { ID } from "./run-folder.mjs";

// The time limit of a turn. Without one, a run can wait on agy background tasks.
export const TIME_LIMIT_MS = 7_200_000;
// agy gets this long to exit after its own --print-timeout, before the runner stops it.
const EXIT_GRACE_MS = 10_000;
// From SIGTERM to SIGKILL. In a test, SIGTERM ended agy and its running command within 3 seconds.
const STOP_GRACE_MS = 3_000;
// After SIGKILL, the runner waits this long for the exit, then gives up.
const GIVE_UP_MS = 500;
// After agy's exit, the runner waits this long for stdout and stderr to end. A
// process that agy left behind can hold them open for as long as it lives.
const DRAIN_MS = 1_000;

const PRINT_TIMEOUT_MARKER = /\[agy\] print timeout after/;
const UNKNOWN_MODEL_MARKER = /is not recognized as a known model/;
// A used-up quota. Matched before the auth word list, because a quota message
// can say "sign in" (for example, to upgrade) and must not read as signed out.
// The words must say the limit is used up, as in "quota exceeded" or "reached
// your weekly limit". "cannot check quota" or "quota service could not be
// reached" are other errors.
const LIMIT = String.raw`(?:quota|rate limit|usage limit|weekly limit)`;
const USED_UP = String.raw`(?:exceeded|exhausted|reached|used up)`;
const QUOTA_MARKER = new RegExp(
  [
    "RESOURCE_EXHAUSTED",
    // "quota exceeded", "rate limit has been reached"
    String.raw`\b${LIMIT}\s+(?:has been\s+|was\s+|is\s+)?${USED_UP}\b`,
    // "reached your Gemini 4 Neon quota", "exceeded the weekly limit", "ran out of quota"
    String.raw`\b(?:${USED_UP}|ran out of)\s+(?:(?:your|the|its)\s+)?(?:[\w-]+\s+){0,4}${LIMIT}\b`
  ].join("|"),
  "i"
);

// agy stops a run when content safety filters block a response. Not seen live:
// which field holds the stop reason. The runner checks `stop_reason` on the
// result and on each step. The model's answer is never checked, because it can
// mention the filters for other reasons.
const CONTENT_FILTER_MARKER = /blocked by content safety filters|STOP_REASON_CONTENT_FILTER/i;
const CONTENT_FILTER_STOP = "STOP_REASON_CONTENT_FILTER";

// The first `AGY_ERROR:` line of agy's text, JSON or plain, that reports a block, or null.
const blockedLine = (text) => text.split("\n").find((line) => line.startsWith("AGY_ERROR:") && CONTENT_FILTER_MARKER.test(line)) ?? null;
const blockedMessage = (blocked) => `Content safety filters blocked Gemini's response, so agy stopped the run: ${blocked}`;
const plainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// agy prints `AGY_ERROR: {...}` lines on stderr for model and agent errors.
const AGY_ERROR_LINE = /^AGY_ERROR:\s*(\{.*\})\s*$/;

// The reason and the message for a turn that agy ended with an error (design,
// section 7, "How a turn ends", item 3). Every `AGY_ERROR` line counts, not
// only the first: agy can print one for an error that it got over, and then
// the one that ended the turn. The order of the tests: unknown model (exit 2;
// its text lists display names with words of the other tests), then quota
// (exit 3), then for exit 1 a content-safety block (`blocked`), sign-in and
// the time limit. `stderr` is all that agy wrote other than its events.
// `ranOut`: agy ran for its whole time limit.
function classifyFailure({ code, signal, result, stderr, model, seconds, blocked, ranOut }) {
  const SIGN_IN = "Run `agy -p hello` once in a terminal to sign in, then retry.";
  const quota = (detail) => ["usage_limit", `agy has no quota left for "${model}": ${detail}`];
  const timedOut = PRINT_TIMEOUT_MARKER.test(stderr);
  const timeout = ["timeout", `agy hit its time limit (${seconds}s).`];
  const lines = stderr.split("\n");
  // Each AGY_ERROR line, parsed once. A JSON line is judged only by its status and HTTP code, because its message
  // can mention the quota for other reasons. A line that is not JSON is judged by its words.
  const errors = lines
    .map((line) => line.match(AGY_ERROR_LINE)?.[1])
    .filter(Boolean)
    .map((raw) => {
      try {
        return { raw, json: JSON.parse(raw) };
      } catch {
        return { raw, json: null };
      }
    });
  const raws = errors.map((e) => e.raw).join("; ");
  const resultError = typeof result?.error === "string" ? result.error : "";
  // What agy said in plain words: stderr without the AGY_ERROR lines, and the
  // result's error. Both, so that unrelated stderr, such as a warning, cannot
  // hide the error. An AGY_ERROR line is judged by its status and code alone.
  const words = [lines.filter((line) => !AGY_ERROR_LINE.test(line)).join("\n").trim(), resultError].filter(Boolean).join("; ");

  if (UNKNOWN_MODEL_MARKER.test(`${stderr}\n${resultError}`)) return ["usage", `agy does not know the model "${model}". Run \`agy models\` to see the model IDs.`];
  const quotaError = errors.find(({ raw, json }) => (json ? json.status === "RESOURCE_EXHAUSTED" || json.code === 429 : QUOTA_MARKER.test(raw)));
  if (quotaError) return quota(quotaError.raw);
  if (QUOTA_MARKER.test(words)) return quota(words);
  if (blocked) return ["agy_error", blockedMessage(blocked)];
  if (errors.length > 0) {
    if (errors.some(({ raw, json }) => (json ? json.status === "UNAUTHENTICATED" : raw.includes("UNAUTHENTICATED")))) return ["agy_error", `agy is not signed in: ${raws} ${SIGN_IN}`];
    if (timedOut) return timeout;
    return ["agy_error", `agy reported an error (exit ${code ?? signal}): ${raws}`];
  }
  const detail = words || `exit ${code ?? signal}`;
  if (/not signed in|sign in|unauthorized|login|authenticate/i.test(detail)) return ["agy_error", `agy is not signed in: ${detail} ${SIGN_IN}`];
  // agy exits with code 3 when --print-timeout cuts a turn short. It uses the
  // same code for the AGY_ERROR lines above, which say what they are, so a bare
  // exit 3 is a time limit only when agy ran that long.
  if (timedOut || (code === 3 && ranOut)) return timeout;
  return ["agy_error", `agy failed (${code ?? signal}): ${detail}`];
}

// The calls that the gate denied in this turn, for the message of an empty answer.
function gateDenials(gateLog) {
  let text = "";
  try {
    text = fs.readFileSync(gateLog, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").filter(Boolean).flatMap((line) => {
    try {
      const { tool, detail } = JSON.parse(line);
      return [detail ? `${tool} (${String(detail).slice(0, 80)})` : String(tool)];
    } catch {
      return [];
    }
  });
}

/**
 * Runs one turn of agy in the run folder `cwd` (design, section 7), and
 * resolves with `{answer}`. Every failure rejects with an ExecError that holds
 * agy's stderr.
 *
 * The prompt goes to agy on stdin as one stream-json `user` message, so `ps`
 * cannot see it and no argv size limit applies. stdin is then closed, which
 * ends the session after that turn. All flags use the `--flag=value` form, so
 * agy's flag parser cannot take a neighbouring flag as a value.
 * `--disable-slash-commands` keeps a prompt that starts with `/` from running
 * as a local agy command.
 *
 * agy writes one JSON event per line: a JSON object with an `event` key and no
 * `type` key. Any other line is kept with agy's stderr. `onThread(id)` is
 * called once, with the first conversation ID that an event holds, before any
 * `onEvent`. Then `onEvent(line)` gets each event as agy wrote it, also those
 * that came before the ID. A turn whose events give no conversation ID passes
 * none on, and fails. With `conversationId`, the turn continues that
 * conversation. An agy before 1.5.20 starts a new conversation without an
 * error when it does not know the ID, so the first ID is compared with the
 * one asked for: if they differ, the runner stops agy and rejects with the
 * `thread` error, and no callback is ever called. Since 1.5.20, agy exits
 * with an error whose result event has the ID asked for, so the turn fails
 * as any other agy error (design, section 3, "Follow-up").
 *
 * The answer is the last result's `response`, a string that is not blank, or
 * its `structured_output` as JSON text when `jsonSchema` is set. A turn with
 * no answer fails (`empty`): agy can report success with no structured
 * output, and it ends a run with an empty answer when its own permission
 * check refuses a tool call. The message then names the calls in `gateLog`
 * and in agy's `denied_actions`.
 *
 * agy starts in the caller's process group, so a signal to that group reaches
 * both. When `abort` (an AbortSignal whose reason is the signal name) fires,
 * and at the time limit, the runner sends SIGTERM to agy, then SIGKILL after
 * STOP_GRACE_MS, and rejects when agy has exited.
 */
export function runTurn({
  prompt,
  cwd,
  model,
  addDirs = [],
  conversationId = null,
  settings,
  jsonSchema = null,
  gateLog = null,
  timeoutMs = TIME_LIMIT_MS,
  abort = null,
  onThread = () => {},
  onEvent = () => {},
  spawnFn = nodeSpawn
}) {
  if (abort?.aborted) return Promise.reject(interruptedError(abort.reason));

  const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  const args = [
    `--model=${model}`,
    ...addDirs.map((dir) => `--add-dir=${dir}`),
    ...(conversationId ? [`--conversation=${conversationId}`] : []),
    "--input-format=stream-json",
    "--output-format=stream-json",
    "--disable-slash-commands",
    `--settings=${JSON.stringify(settings)}`,
    ...(jsonSchema ? [`--json-schema=${jsonSchema}`] : []),
    `--print-timeout=${seconds}s`
  ];
  const proc = spawnFn("agy", args, { cwd, stdio: ["pipe", "pipe", "pipe"] });

  return new Promise((resolve, reject) => {
    let settled = false;
    let stopError = null; // set once the run is being stopped
    let result; // the payload of the last `result` event, not yet checked
    let plain = ""; // stdout lines that are not events, kept with agy's stderr
    let partLine = ""; // the end of stdout that has no newline yet
    let stderr = "";
    let threadId = null; // the first conversation ID that an event held
    let waiting = []; // events that came before any conversation ID
    let compacted = false;
    let errorStep = false; // an error_message step so far
    let lostTask = false; // an error_message step came before a compaction
    let filterDetail = null; // what reported a content-safety block in an event, if anything
    let exited = false; // agy has exited; its stdout and stderr may still be open
    let killTimer;
    let giveUpTimer;
    let drainTimer;

    const agyOutput = () => [plain.trimEnd(), stderr.trimEnd()].filter(Boolean).join("\n");

    const finish = (settle) => {
      if (settled) return;
      settled = true;
      clearTimeout(wallTimer);
      clearTimeout(killTimer);
      clearTimeout(giveUpTimer);
      clearTimeout(drainTimer);
      abort?.removeEventListener("abort", onAbort);
      settle();
    };
    const fail = (reason, message) => finish(() => reject(new ExecError(reason, message, { stderr: agyOutput() })));

    // Ends the run with `err` once agy has exited.
    const stop = (err) => {
      if (settled || stopError) return;
      stopError = err;
      clearTimeout(wallTimer);
      if (exited) {
        stopped();
        return;
      }
      const kill = (sig) => {
        try {
          proc.kill?.(sig);
        } catch {
          /* already gone */
        }
      };
      kill("SIGTERM");
      killTimer = setTimeout(() => {
        kill("SIGKILL");
        giveUpTimer = setTimeout(stopped, GIVE_UP_MS);
      }, STOP_GRACE_MS);
    };
    // The CLI stopped agy, and agy reported no failure: the error holds none of agy's text.
    const stopped = () => finish(() => reject(stopError));
    const onAbort = () => stop(interruptedError(abort.reason));
    abort?.addEventListener("abort", onAbort);

    // A callback that throws, for example on a closed stdout, stops the run. No callback is called after a stop.
    const call = (fn, arg) => {
      if (stopError) return;
      try {
        fn(arg);
      } catch (err) {
        stop(err instanceof ExecError ? err : new ExecError("internal", `The run stopped on an error: ${err.message}`));
      }
    };

    const readLine = (line) => {
      if (stopError) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        event = null;
      }
      if (!plainObject(event) || !Object.hasOwn(event, "event") || Object.hasOwn(event, "type")) {
        plain += `${line}\n`;
        return;
      }
      const step = event.event === "step_update" ? event.step_update : null;
      if (step?.stop_reason === CONTENT_FILTER_STOP) filterDetail ??= `stop reason ${CONTENT_FILTER_STOP}`;
      if (step?.step_type === "error_message") {
        errorStep = true;
        // Not seen live: which field of the step holds its text, so the whole step is checked.
        const text = JSON.stringify(step);
        if (CONTENT_FILTER_MARKER.test(text)) filterDetail ??= text;
      }
      // agy replaces the earlier turns with a summary when the session grows too long.
      if (step?.step_type === "checkpoint") {
        compacted = true;
        if (errorStep) lostTask = true;
      }
      // A result event with no payload object is still a result event, with no answer.
      if (event.event === "result") {
        result = plainObject(event.result) ? event.result : {};
        if (result.stop_reason === CONTENT_FILTER_STOP) filterDetail ??= `stop reason ${CONTENT_FILTER_STOP}`;
        if (typeof result.error === "string" && CONTENT_FILTER_MARKER.test(result.error)) filterDetail ??= result.error;
      }

      // The first conversation ID that an event has, of any type: one that breaks the thread ID rule stops the run. An
      // empty one is none: agy wrote `"conversation_id":""` in the result of a run that it canceled at once.
      const id = [event.conversation_id, step?.conversation_id, event.result?.conversation_id].find((v) => v !== undefined && v !== null && v !== "");
      if (threadId === null && id !== undefined) {
        if (typeof id !== "string" || !ID.test(id)) {
          stop(new ExecError("internal", `agy gave a conversation ID that breaks the thread ID rule: ${JSON.stringify(id)}. The turn was stopped.`));
          return;
        }
        if (conversationId && id !== conversationId) {
          stop(new ExecError("thread", `agy does not know the thread ${conversationId}: it started a new conversation, ${id}. The turn was stopped.`));
          return;
        }
        threadId = id;
        call(onThread, id);
      }
      if (threadId === null) waiting.push(line);
      else for (const l of [...waiting.splice(0), line]) call(onEvent, l);
    };

    proc.stdout?.setEncoding?.("utf8");
    proc.stderr?.setEncoding?.("utf8");
    // A chunk can end inside an event, or hold several events.
    proc.stdout?.on("data", (chunk) => {
      const lines = (partLine + chunk).split("\n");
      partLine = lines.pop();
      lines.forEach(readLine);
    });
    proc.stderr?.on("data", (chunk) => {
      stderr += chunk;
    });

    const startedAt = Date.now();
    const wallTimer = setTimeout(() => stop(new ExecError("timeout", `agy did not exit ${EXIT_GRACE_MS / 1000}s after its time limit (${seconds}s).`)), timeoutMs + EXIT_GRACE_MS);

    // Only a failed start ends the run here. An error while a stop runs, or after agy started (it has a PID), leaves
    // the end to the stop or to agy's exit, so that the CLI ends, and frees the lock, only after agy is gone.
    proc.on?.("error", (err) => {
      if (stopError || proc.pid !== undefined) return;
      fail("agy_error", err?.code === "ENOENT" ? "agy was not found on PATH. Install Antigravity CLI, then run `agy --version`." : `agy could not start: ${err?.message ?? err}`);
    });

    // A stopped run ends when agy has exited: its output is no longer needed.
    // Any other run ends at "close", which comes when stdout and stderr have
    // ended, or DRAIN_MS after the exit when something holds them open.
    proc.on?.("exit", (code, signal) => {
      exited = true;
      if (stopError) stopped();
      else drainTimer = setTimeout(() => ended(code, signal), DRAIN_MS);
    });
    proc.on?.("close", (code, signal) => ended(code, signal));

    // The first item of design, section 7, "How a turn ends", that applies decides. Item 1, a stop, and item 2,
    // a failed start, end the run before this.
    const ended = (code, signal) => {
      if (settled) return undefined;
      if (!stopError && partLine !== "") readLine(partLine);
      if (stopError) return stopped();
      // agy's text: the stdout lines that are not events, and its stderr. The tests below read both.
      const text = `${plain}${stderr}`;
      // Item 3: a turn that ended with status ERROR fails also on exit 0, so that a quota or model error keeps its reason.
      const blocked = filterDetail ?? blockedLine(text);
      if (code !== 0 || result?.status === "ERROR") {
        return fail(...classifyFailure({ code, signal, result, stderr: text, model, seconds, blocked, ranOut: Date.now() - startedAt >= timeoutMs }));
      }
      // Item 4: agy can report a block and still end with exit 0 and status SUCCESS.
      if (blocked) return fail("agy_error", blockedMessage(blocked));
      // Item 5: agy can return a partial answer with exit 0 at its time limit; only the stderr marker tells.
      if (PRINT_TIMEOUT_MARKER.test(text)) return fail("timeout", `agy hit its time limit (${seconds}s).`);
      // Item 6. agy's docs name CANCELED, INTERRUPTED, INVALID, WAITING and RUNNING besides SUCCESS and ERROR: the
      // turn did not finish, so its text is not an answer.
      if (result === undefined) return fail("agy_error", "agy exited without a result event. The agy command line may have changed.");
      if (Object.hasOwn(result, "status") && result.status !== "SUCCESS") return fail("agy_error", `agy ended the turn with status ${result.status}, not SUCCESS.`);
      if (threadId === null) return fail("agy_error", "agy's events gave no conversation ID, so the turn has no thread. The agy command line may have changed.");
      // JSON null, false, 0 and "" are answers too; only a missing field is none.
      const hasAnswer = jsonSchema ? Object.hasOwn(result, "structured_output") : typeof result.response === "string" && result.response.trim() !== "";
      // Item 7.
      if (compacted && (lostTask || !hasAnswer)) {
        return fail(
          "agy_error",
          `agy compacted the conversation after ${lostTask ? "an error step" : "a turn"}, and the answer ${hasAnswer ? "may not fit the task" : "is empty"}. The model most likely lost the task: pass less text, or a smaller file.`
        );
      }
      // Item 8.
      if (!hasAnswer) {
        const refused = (Array.isArray(result.denied_actions) ? result.denied_actions : []).map((a) => a?.action ?? JSON.stringify(a));
        const denied = gateLog ? gateDenials(gateLog) : [];
        return fail(
          "empty",
          `agy gave no ${jsonSchema ? "structured output" : "answer"}.` +
            (denied.length > 0 ? ` The gate denied: ${denied.join(", ")}.` : "") +
            (refused.length > 0 ? ` agy's own check refused: ${refused.join(", ")}.` : "")
        );
      }
      return finish(() => resolve({ answer: jsonSchema ? JSON.stringify(result.structured_output) : result.response }));
    };

    // A child that exits before it reads its input (a failed start) closes the
    // pipe, and the write fails with EPIPE. The exit code and stderr explain
    // that failure, so the write error itself is ignored.
    proc.stdin?.on?.("error", () => {});
    proc.stdin?.end?.(`${JSON.stringify({ event: "user", message: { role: "user", content: prompt } })}\n`);
  });
}
