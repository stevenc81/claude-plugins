#!/usr/bin/env node
// A stand-in for agy in exec.test.mjs, linked into a temp folder as `agy`.
// FAKE_AGY names a JSON file with the scenario:
//   record        a file that gets {argv, cwd, stdin, hooks, policy}
//   conversation  the conversation ID (default "conv-1"); with `echoConversation`, the one from --conversation
//   hooks         tool calls to send through the run folder's own hook, as agy does (sh -c, in the hook's folder)
//   commands      command lines to send through the hook as run_command, and then to run as the hook rewrote
//                 them. They start in agy's own folder, the run folder: as when agy does not apply `Cwd`
//   stdout        the exact stdout text, in place of init, steps and result
//   steps         step_update payloads between init and result
//   result        fields of the result payload
//   stderr        text for stderr
//   exit          the exit code (default 0)
//   hang          stay alive after the init event. On SIGTERM it writes `<record>.sigterm` and exits 143;
//                 with `ignoreTerm` it stays alive; with `defaultTerm` it has no handler and dies by the signal
//   leftover      seconds: before it ends, start a `sleep` that keeps this process's stdout and stderr open
//   images        {name: text or {text, mode} or {size}}: files to write in $HOME/.gemini/antigravity-cli/brain/<conversation>/,
//                 as agy's image subagent saves images. HOME is the test's temp home
//   shell         a /bin/sh script to run in the run folder, with no sandbox, before the result: what a job could do
//                 in a write root during the turn
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const scenario = JSON.parse(fs.readFileSync(process.env.FAKE_AGY, "utf8"));
const argv = process.argv.slice(2);
const stdin = fs.readFileSync(0, "utf8");
const flag = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const conversation = scenario.echoConversation ? (flag("conversation") ?? scenario.conversation) : (scenario.conversation ?? "conv-1");

const hooksFile = path.join(process.cwd(), ".agents", "hooks.json");
const askHook = (toolCall) => {
  const { command } = JSON.parse(fs.readFileSync(hooksFile, "utf8"))["antigravity-gate"].PreToolUse[0].hooks[0];
  const r = spawnSync("/bin/sh", ["-c", command], { cwd: path.dirname(hooksFile), input: JSON.stringify({ hookEventName: "PreToolUse", toolCall }), encoding: "utf8" });
  return JSON.parse(r.stdout);
};
const hooks = (scenario.hooks ?? []).map(askHook);
// The rewritten command gets a process group of its own, as agy gives it: its cleanup signals the whole group.
const commands = (scenario.commands ?? []).map((CommandLine) => {
  const { overwrite } = askHook({ name: "run_command", args: { CommandLine } });
  const r = spawnSync("/bin/sh", ["-c", `exec ${overwrite.CommandLine}`], { cwd: process.cwd(), detached: true, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
});
for (const [name, value] of Object.entries(scenario.images ?? {})) {
  const brain = path.join(os.homedir(), ".gemini", "antigravity-cli", "brain", conversation);
  fs.mkdirSync(brain, { recursive: true });
  const { text, mode, size } = typeof value === "string" ? { text: value } : value;
  fs.writeFileSync(path.join(brain, name), size === undefined ? text : Buffer.alloc(size, 1));
  if (mode !== undefined) fs.chmodSync(path.join(brain, name), mode);
}
if (scenario.shell) spawnSync("/bin/sh", ["-c", scenario.shell], { stdio: "ignore" });
if (scenario.record) {
  const policy = JSON.parse(fs.readFileSync(path.join(process.cwd(), "control", "policy.json"), "utf8"));
  fs.writeFileSync(scenario.record, JSON.stringify({ argv, cwd: process.cwd(), stdin, hooks, commands, policy }));
}

const init = JSON.stringify({ event: "init", conversation_id: conversation, init: { model: flag("model"), cwd: process.cwd(), tools: ["run_command"] } });
if (scenario.hang) {
  if (!scenario.defaultTerm) {
    process.on("SIGTERM", () => {
      fs.writeFileSync(`${scenario.record}.sigterm`, "");
      if (!scenario.ignoreTerm) process.exit(143);
    });
  }
  process.stdout.write(`${init}\n`);
  setInterval(() => {}, 1000);
} else {
  const lines = [
    init,
    ...(scenario.steps ?? []).map((step) => JSON.stringify({ event: "step_update", step_update: { conversation_id: conversation, ...step } })),
    JSON.stringify({ event: "result", result: { conversation_id: conversation, status: "SUCCESS", response: "the answer\n", num_turns: 1, ...scenario.result } })
  ];
  if (scenario.leftover) spawn("/bin/sleep", [String(scenario.leftover)], { stdio: "inherit", detached: true }).unref();
  process.stdout.write(scenario.stdout ?? `${lines.join("\n")}\n`);
  process.stderr.write(scenario.stderr ?? "");
  process.exitCode = scenario.exit ?? 0;
}
