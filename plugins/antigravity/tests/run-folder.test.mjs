import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { MAX_MEDIA_BYTES, findRunDir, hookCommand, newRunDir, openStateRoot, prepareTurn, pruneRuns, saveThread } from "../scripts/lib/run-folder.mjs";
import { policyFor } from "../scripts/lib/policy.mjs";
import { profileText } from "../scripts/lib/sandbox.mjs";
import { PLUGIN_ROOT, makeDirs, tempDir } from "./helpers.mjs";

const USER_TMP = "/private/var/folders/xx/yy";
const DAY = 24 * 60 * 60 * 1000;

function setup(t, mode = "read-only") {
  const base = tempDir(t);
  const [project, inputs] = makeDirs(base, "proj", "inputs");
  const stateRoot = openStateRoot({ ANTIGRAVITY_COMPANION_HOME: path.join(base, "state") }).root;
  const runDir = newRunDir(stateRoot);
  const access = { mode, project, readRoots: [project], writeRoots: mode === "workspace-write" ? [project] : [], hidden: [stateRoot, path.join(base, "home", ".gemini")] };
  const policy = policyFor(access, runDir, { env: { PATH: "/usr/bin:/bin" } });
  const turn = (fields = {}) => prepareTurn(runDir, policy, { node: "/opt/node/bin/node", pluginRoot: PLUGIN_ROOT, userTmp: USER_TMP, cwd: inputs, ...fields });
  return { base, project, inputs, stateRoot, runDir, policy, turn };
}

const isUsage = (pattern) => (err) => err.reason === "usage" && err.exitCode === 2 && pattern.test(err.message);
const isThread = (err) => err.reason === "thread" && err.exitCode === 2;

test("the state root: ANTIGRAVITY_COMPANION_HOME overrides ~/.antigravity-companion, and it is made with runs/ and threads/", (t) => {
  const base = tempDir(t);
  const [home] = makeDirs(base, "home");
  const root = path.join(base, "a", "state");
  assert.deepEqual(openStateRoot({ ANTIGRAVITY_COMPANION_HOME: root }), { root, asWritten: root });
  assert.deepEqual(fs.readdirSync(root).sort(), ["runs", "threads"]);
  assert.deepEqual(openStateRoot({ ANTIGRAVITY_COMPANION_HOME: root }), { root, asWritten: root }, "a second call finds it");
  fs.symlinkSync(path.join(base, "a"), path.join(base, "link"));
  assert.deepEqual(openStateRoot({ ANTIGRAVITY_COMPANION_HOME: path.join(base, "link", "state") }), { root, asWritten: root }, "a link in a folder above it is resolved");
  // The default place, with HOME set to a temp folder for this one call.
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { openStateRoot } from ${JSON.stringify(path.join(PLUGIN_ROOT, "scripts/lib/run-folder.mjs"))}; console.log(openStateRoot({}).root);`], {
    env: { PATH: process.env.PATH, HOME: home },
    encoding: "utf8"
  });
  assert.equal(r.stdout.trim(), path.join(home, ".antigravity-companion"), r.stderr);
});

test("a state root that is a symlink: root is the real path, and asWritten is the link's own path, with the folders above it resolved", (t) => {
  const base = tempDir(t);
  const [real, home] = makeDirs(base, "real-state", "home");
  fs.symlinkSync(real, path.join(home, ".antigravity-companion"));
  fs.symlinkSync(home, path.join(base, "home-link"));
  for (const given of [path.join(home, ".antigravity-companion"), path.join(base, "home-link", ".antigravity-companion")]) {
    assert.deepEqual(openStateRoot({ ANTIGRAVITY_COMPANION_HOME: given }), { root: real, asWritten: path.join(home, ".antigravity-companion") }, given);
  }
  assert.deepEqual(fs.readdirSync(real).sort(), ["runs", "threads"]);
});

test("the layout of a run folder after prepareTurn", (t) => {
  const { stateRoot, runDir, policy, turn } = setup(t);
  assert.match(path.relative(stateRoot, runDir), /^runs\/[0-9a-f]{16}$/);
  assert.ok(!fs.existsSync(runDir), "a new run folder is made by prepareTurn");
  assert.notEqual(newRunDir(stateRoot), runDir, "each run folder is new");
  assert.deepEqual(turn(), []);
  assert.deepEqual(fs.readdirSync(runDir).sort(), [".agents", "control", "files", "scratch"]);
  assert.deepEqual(fs.readdirSync(path.join(runDir, ".agents")), ["hooks.json"]);
  assert.deepEqual(fs.readdirSync(path.join(runDir, "control")).sort(), ["policy.json", "profile.sb"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "control", "policy.json"), "utf8")), policy);
  assert.equal(fs.readFileSync(policy.profile, "utf8"), profileText(policy, { userTmp: USER_TMP, network: false }));
});

test("the hook file: one PreToolUse hook for every tool, with the node, the gate and the policy in single quotes", (t) => {
  const { runDir, turn } = setup(t);
  turn();
  const command = `'/opt/node/bin/node' '${PLUGIN_ROOT}/scripts/tool-gate.mjs' '${runDir}/control/policy.json'`;
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, ".agents", "hooks.json"), "utf8")), {
    "antigravity-gate": { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command, timeout: 10 }] }] }
  });
  assert.equal(hookCommand("/n o'de", "/plug in", "/run"), `'/n o'\\''de' '/plug in/scripts/tool-gate.mjs' '/run/control/policy.json'`);
});

test("the hook command runs with sh -c, also from a plugin root with a space and a quote in its path", (t) => {
  const { base, project, runDir, policy } = setup(t);
  const plugin = path.join(base, "plug in's");
  fs.cpSync(path.join(PLUGIN_ROOT, "scripts"), path.join(plugin, "scripts"), { recursive: true });
  prepareTurn(runDir, policy, { pluginRoot: plugin, userTmp: USER_TMP });
  const { command } = JSON.parse(fs.readFileSync(path.join(runDir, ".agents", "hooks.json"), "utf8"))["antigravity-gate"].PreToolUse[0].hooks[0];
  const r = spawnSync("/bin/sh", ["-c", command], {
    cwd: path.join(runDir, ".agents"),
    input: JSON.stringify({ toolCall: { name: "run_command", args: { CommandLine: "pwd" } } }),
    encoding: "utf8"
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, "allow");
  assert.equal(out.overwrite.Cwd, project);
  assert.ok(out.overwrite.CommandLine.startsWith(`/usr/bin/sandbox-exec -f '${policy.profile}' /usr/bin/env -i -C '${project}' 'PATH=/usr/bin:/bin' /bin/bash -c '`));
});

test("each turn writes the policy, the profile and the hook again, empties files/ and the gate log, and keeps scratch/", (t) => {
  const { inputs, runDir, policy, turn } = setup(t);
  fs.writeFileSync(path.join(inputs, "a.txt"), "a");
  assert.deepEqual(turn({ files: ["a.txt"] }), [path.join(policy.files, "1-a.txt")]);
  fs.writeFileSync(policy.log, '{"tool":"x"}\n');
  fs.writeFileSync(path.join(policy.scratch, "kept.txt"), "k");
  fs.writeFileSync(path.join(runDir, ".agents", "hooks.json"), "old");

  const next = { ...policy, mode: "workspace-write", writeRoots: [policy.project], search: true };
  assert.deepEqual(prepareTurn(runDir, next, { node: "/new/node", pluginRoot: "/new/plugin", userTmp: USER_TMP, network: true }), []);
  assert.deepEqual(fs.readdirSync(policy.files), [], "files/ is emptied");
  assert.ok(!fs.existsSync(policy.log), "the gate log is emptied");
  assert.equal(fs.readFileSync(path.join(policy.scratch, "kept.txt"), "utf8"), "k");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "control", "policy.json"), "utf8")), next);
  assert.equal(fs.readFileSync(policy.profile, "utf8"), profileText(next, { userTmp: USER_TMP, network: true }));
  assert.match(fs.readFileSync(path.join(runDir, ".agents", "hooks.json"), "utf8"), /'\/new\/node' '\/new\/plugin\/scripts\/tool-gate\.mjs'/);
});

test("a danger-full-access turn writes the policy and the hook, and deletes the profile of an earlier turn", (t) => {
  const { project, runDir, policy, turn } = setup(t);
  turn();
  assert.ok(fs.existsSync(path.join(runDir, "control", "profile.sb")), "a read-only turn writes it");
  const full = policyFor({ mode: "danger-full-access", project, readRoots: [project], writeRoots: [project], hidden: policy.hidden }, runDir);
  assert.deepEqual(prepareTurn(runDir, full, { node: "/opt/node/bin/node", pluginRoot: PLUGIN_ROOT, userTmp: USER_TMP }), []);
  assert.deepEqual(fs.readdirSync(path.join(runDir, "control")), ["policy.json"], "no profile.sb");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "control", "policy.json"), "utf8")), full);
  assert.match(fs.readFileSync(path.join(runDir, ".agents", "hooks.json"), "utf8"), /tool-gate\.mjs/, "the gate still runs");
  assert.deepEqual(prepareTurn(runDir, full, { pluginRoot: PLUGIN_ROOT, userTmp: USER_TMP }), [], "also with no profile to delete");
  assert.ok(!fs.existsSync(path.join(runDir, "control", "profile.sb")));
});

test("thread lookup: a saved thread gives its run folder; a malformed or unknown ID is a thread error", (t) => {
  const { stateRoot, runDir, turn } = setup(t);
  turn();
  saveThread(stateRoot, "3e5c388c-142f-418f-a224-643c13efbddc", runDir);
  assert.equal(fs.readFileSync(path.join(stateRoot, "threads", "3e5c388c-142f-418f-a224-643c13efbddc"), "utf8"), `${path.basename(runDir)}\n`);
  assert.equal(findRunDir(stateRoot, "3e5c388c-142f-418f-a224-643c13efbddc"), runDir);
  for (const id of ["unknown", "../runs", "a/b", "a b", "", ".", "..", "a\nb", "é"]) assert.throws(() => findRunDir(stateRoot, id), isThread, JSON.stringify(id));

  // A thread file that points at no run folder, or out of runs/.
  fs.writeFileSync(path.join(stateRoot, "threads", "gone"), "0123456789abcdef\n");
  fs.writeFileSync(path.join(stateRoot, "threads", "escape"), "../threads\n");
  fs.writeFileSync(path.join(stateRoot, "threads", "blank"), "\n");
  for (const id of ["gone", "escape", "blank"]) assert.throws(() => findRunDir(stateRoot, id), isThread, id);
  assert.throws(() => saveThread(stateRoot, "../x", runDir), (err) => err.reason === "internal");
  assert.throws(() => saveThread(stateRoot, "", runDir), (err) => err.reason === "internal");
});

test("pruning deletes the run folders whose policy is older than 30 days, with their thread files, and nothing else", (t) => {
  const { stateRoot } = setup(t);
  const now = Date.now();
  const run = (id, ageDays) => {
    const dir = path.join(stateRoot, "runs", id);
    fs.mkdirSync(path.join(dir, "control"), { recursive: true });
    if (ageDays !== null) {
      const file = path.join(dir, "control", "policy.json");
      fs.writeFileSync(file, "{}");
      fs.utimesSync(file, new Date(now - ageDays * DAY), new Date(now - ageDays * DAY));
    }
    return dir;
  };
  const old = run("old", 31);
  const fresh = run("fresh", 29);
  const starting = run("starting", null); // no policy yet: another call is making it
  saveThread(stateRoot, "t-old", old);
  saveThread(stateRoot, "t-old-2", old);
  saveThread(stateRoot, "t-fresh", fresh);
  pruneRuns(stateRoot, now);
  assert.deepEqual(fs.readdirSync(path.join(stateRoot, "runs")).sort(), ["fresh", "starting"]);
  assert.deepEqual(fs.readdirSync(path.join(stateRoot, "threads")), ["t-fresh"]);
  assert.throws(() => findRunDir(stateRoot, "t-old"), isThread, "a follow-up on a deleted thread");
  assert.equal(findRunDir(stateRoot, "t-fresh"), fresh);
  assert.ok(fs.existsSync(starting));
  pruneRuns(stateRoot, now);
});

test("attachment copies: numbered names in files/, .m4a copied as .mp4, any other file as it is", (t) => {
  const { inputs, policy, turn } = setup(t);
  const bytes = Buffer.from([0, 1, 2, 255, 254, 10, 13]);
  fs.writeFileSync(path.join(inputs, "pic.PNG"), bytes);
  fs.writeFileSync(path.join(inputs, "talk.m4a"), "audio");
  fs.writeFileSync(path.join(inputs, "LOUD.M4A"), "audio 2");
  fs.writeFileSync(path.join(inputs, "notes"), "text");
  fs.mkdirSync(path.join(inputs, "sub dir"));
  fs.writeFileSync(path.join(inputs, "sub dir", "pic.PNG"), "same name");
  const copies = turn({ files: ["pic.PNG", "talk.m4a", path.join(inputs, "notes"), "sub dir/pic.PNG", "LOUD.M4A"] });
  assert.deepEqual(
    copies,
    ["1-pic.PNG", "2-talk.mp4", "3-notes", "4-pic.PNG", "5-LOUD.mp4"].map((name) => path.join(policy.files, name))
  );
  assert.deepEqual(fs.readFileSync(copies[0]), bytes);
  assert.equal(fs.readFileSync(copies[1], "utf8"), "audio");
  assert.equal(fs.readFileSync(copies[3], "utf8"), "same name");
});

test("attachment copies refuse AAC and FLAC, a missing file, a folder, a symlink, and media over 24 MB", (t) => {
  const { base, inputs, turn } = setup(t);
  fs.writeFileSync(path.join(inputs, "a.txt"), "a");
  fs.writeFileSync(path.join(inputs, "song.flac"), "x");
  fs.writeFileSync(path.join(inputs, "song.AAC"), "x");
  fs.symlinkSync(path.join(inputs, "a.txt"), path.join(inputs, "link.txt"));
  fs.symlinkSync(inputs, path.join(base, "dir-link"));
  assert.throws(() => turn({ files: ["song.flac"] }), isUsage(/cannot read \.flac audio/));
  assert.throws(() => turn({ files: ["song.AAC"] }), isUsage(/cannot read \.AAC audio/));
  assert.throws(() => turn({ files: ["none.txt"] }), isUsage(/-i file was not found/));
  assert.throws(() => turn({ files: ["."] }), isUsage(/not a regular file/));
  assert.throws(() => turn({ files: ["link.txt"] }), isUsage(/-i file is a symlink/));
  assert.throws(() => turn({ files: [path.join(base, "dir-link", "a.txt")] }), isUsage(/goes through a symlink/));

  const big = path.join(inputs, "big.mp4");
  fs.writeFileSync(big, "");
  fs.truncateSync(big, MAX_MEDIA_BYTES + 1);
  assert.throws(() => turn({ files: ["big.mp4"] }), isUsage(/over the 24000000-byte limit for media/));
  fs.truncateSync(big, MAX_MEDIA_BYTES);
  assert.equal(turn({ files: ["big.mp4"] }).length, 1, "24 MB is allowed");
  const bigText = path.join(inputs, "big.log");
  fs.writeFileSync(bigText, "");
  fs.truncateSync(bigText, MAX_MEDIA_BYTES + 1);
  assert.equal(turn({ files: ["big.log"] }).length, 1, "the cap is for media only");
});

// ---- Findings of the code review (J9) ----

test("an -i path through a file, or through a folder that cannot be entered, is a usage error", { skip: process.getuid() === 0 }, (t) => {
  const { inputs, turn } = setup(t);
  fs.writeFileSync(path.join(inputs, "a.txt"), "a");
  assert.throws(() => turn({ files: [path.join(inputs, "a.txt", "sub", "file.png")] }), isUsage(/-i file cannot be opened \(ENOTDIR\)/));
  const [locked] = makeDirs(inputs, "locked/deep");
  fs.writeFileSync(path.join(locked, "b.txt"), "b");
  fs.chmodSync(path.dirname(locked), 0o000);
  try {
    assert.throws(() => turn({ files: [path.join(locked, "b.txt")] }), isUsage(/-i file cannot be opened \(EACCES\)/));
  } finally {
    fs.chmodSync(path.dirname(locked), 0o700);
  }
});

test("a thread ID in another letter case is not that thread", (t) => {
  const { stateRoot, runDir, turn } = setup(t);
  turn();
  saveThread(stateRoot, "3e5c388c-abcd-418f-a224-643c13efbddc", runDir);
  assert.equal(findRunDir(stateRoot, "3e5c388c-abcd-418f-a224-643c13efbddc"), runDir);
  assert.throws(() => findRunDir(stateRoot, "3E5C388C-ABCD-418F-A224-643C13EFBDDC"), isThread);
  assert.throws(() => findRunDir(stateRoot, "3e5c388c-ABCD-418f-a224-643c13efbddc"), isThread);
});

test("pruning also deletes a thread file whose run folder is gone, and leaves one that it cannot read as a run ID", (t) => {
  const { stateRoot, runDir, turn } = setup(t);
  turn();
  saveThread(stateRoot, "live", runDir);
  const threads = path.join(stateRoot, "threads");
  fs.writeFileSync(path.join(threads, "orphan"), "0123456789abcdef\n"); // its run folder was deleted by another call
  fs.writeFileSync(path.join(threads, "being-written"), ""); // another call has made the file, and not yet written it
  fs.mkdirSync(path.join(threads, "a-folder"));
  pruneRuns(stateRoot);
  assert.deepEqual(fs.readdirSync(threads).sort(), ["a-folder", "being-written", "live"]);
  assert.equal(findRunDir(stateRoot, "live"), runDir);
});
