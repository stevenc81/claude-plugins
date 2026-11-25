import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { MAX_MEDIA_BYTES, copyRegularFile, findRunDir, lockRun, newRunDir, openStateRoot, prepareTurn, pruneRuns, replaceFile, saveThread } from "../scripts/lib/run-folder.mjs";
import { policyFor } from "../scripts/lib/policy.mjs";
import { profileText, wrapCommand } from "../scripts/lib/sandbox.mjs";
import { PLUGIN_ROOT, THREAD, isUsage, makeDirs, tempDir } from "./helpers.mjs";

const USER_TMP = "/private/var/folders/xx/yy";
const DAY = 24 * 60 * 60 * 1000;

function setup(t, mode = "read-only") {
  const base = tempDir(t);
  const [project, inputs] = makeDirs(base, "proj", "inputs");
  const stateRoot = openStateRoot({ ANTIGRAVITY_COMPANION_HOME: path.join(base, "state") }).root;
  const runDir = newRunDir(stateRoot);
  const access = { mode, project, readRoots: [project], writeRoots: mode === "workspace-write" ? [project] : [], hidden: [stateRoot, path.join(base, "home", ".gemini")], guarded: [] };
  const policy = policyFor(access, runDir, { env: { PATH: "/usr/bin:/bin" } });
  const turn = (fields = {}) => prepareTurn(runDir, policy, { node: "/opt/node/bin/node", pluginRoot: PLUGIN_ROOT, userTmp: USER_TMP, cwd: inputs, ...fields });
  return { base, project, inputs, stateRoot, runDir, policy, turn };
}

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

test("the state root gets mode 0700 at each call: a new one, and an existing one of another mode", (t) => {
  const base = tempDir(t);
  const root = path.join(base, "state");
  const mode = () => fs.statSync(root).mode & 0o777;
  openStateRoot({ ANTIGRAVITY_COMPANION_HOME: root });
  assert.equal(mode(), 0o700, "a new state root");
  fs.chmodSync(root, 0o755);
  openStateRoot({ ANTIGRAVITY_COMPANION_HOME: root });
  assert.equal(mode(), 0o700, "an existing one");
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
  turn({ node: "/opt/n o'de/bin/node" });
  const command = `'/opt/n o'\\''de/bin/node' '${PLUGIN_ROOT}/scripts/tool-gate.mjs' '${runDir}/control/policy.json'`;
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, ".agents", "hooks.json"), "utf8")), {
    "antigravity-gate": { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command, timeout: 10 }] }] }
  });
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
  assert.equal(out.overwrite.CommandLine, wrapCommand("pwd", policy));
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

test("a set-up does not read the policy of the turn before: a follow-up runs after any earlier turn", (t) => {
  const { project, runDir, policy, turn } = setup(t);
  const policyFile = path.join(runDir, "control", "policy.json");
  turn();
  const write = { ...policy, mode: "workspace-write", writeRoots: [project] };
  for (const text of ["", "{ not json", '{"mode":"danger-full-access"}', "null"]) {
    fs.writeFileSync(policyFile, text);
    prepareTurn(runDir, write, { pluginRoot: PLUGIN_ROOT, userTmp: USER_TMP });
    assert.deepEqual(JSON.parse(fs.readFileSync(policyFile, "utf8")), write, JSON.stringify(text));
  }
});

test("thread lookup: a saved thread gives its run folder; a malformed or unknown ID is a thread error", (t) => {
  const { stateRoot, runDir, turn } = setup(t);
  turn();
  saveThread(stateRoot, THREAD, runDir);
  assert.equal(fs.readFileSync(path.join(stateRoot, "threads", THREAD), "utf8"), `${path.basename(runDir)}\n`);
  assert.equal(findRunDir(stateRoot, THREAD), runDir);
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

test("pruning skips a run folder whose lock another call holds, and checks the age again once it holds the lock", (t) => {
  const { stateRoot } = setup(t);
  const now = Date.now();
  const run = (id) => {
    const dir = path.join(stateRoot, "runs", id);
    fs.mkdirSync(path.join(dir, "control"), { recursive: true });
    const file = path.join(dir, "control", "policy.json");
    fs.writeFileSync(file, "{}");
    fs.utimesSync(file, new Date(now - 31 * DAY), new Date(now - 31 * DAY));
    return dir;
  };
  const busy = run("busy");
  const fd = lockRun(busy, "t-busy");
  try {
    pruneRuns(stateRoot, now);
    assert.ok(fs.existsSync(busy), "a turn runs there");
  } finally {
    fs.closeSync(fd);
  }
  pruneRuns(stateRoot, now);
  assert.ok(!fs.existsSync(busy), "deleted once the lock is free");

  // A turn wrote a new policy between the first look at the age and the lock: the folder stays.
  const renewed = run("renewed");
  const statSync = fs.statSync;
  let looks = 0;
  t.mock.method(fs, "statSync", (p, ...rest) => {
    const stat = statSync(p, ...rest);
    if (p === path.join(renewed, "control", "policy.json") && ++looks > 1) return { ...stat, mtimeMs: now };
    return stat;
  });
  pruneRuns(stateRoot, now);
  assert.equal(looks, 2, "the age is checked before and after the lock");
  assert.ok(fs.existsSync(renewed));
});

test("pruning moves a run folder aside before it removes it: a call that opens its lock during the removal gets the `thread` error", (t) => {
  const { stateRoot } = setup(t);
  const now = Date.now();
  const dir = path.join(stateRoot, "runs", "old");
  fs.mkdirSync(path.join(dir, "control"), { recursive: true });
  const policy = path.join(dir, "control", "policy.json");
  fs.writeFileSync(policy, "{}");
  fs.utimesSync(policy, new Date(now - 31 * DAY), new Date(now - 31 * DAY));
  const rmSync = fs.rmSync;
  let during = null;
  t.mock.method(fs, "rmSync", (p, options) => {
    if (options?.recursive) {
      // Halfway through: the lock file is gone, and the folder is not yet.
      fs.unlinkSync(path.join(p, "lock"));
      try {
        fs.closeSync(lockRun(dir, "t-old"));
        during = "locked";
      } catch (err) {
        during = err.reason;
      }
    }
    return rmSync(p, options);
  });
  pruneRuns(stateRoot, now);
  t.mock.restoreAll();
  assert.equal(during, "thread", "no new lock in a folder that pruning removes");
  assert.deepEqual(fs.readdirSync(path.join(stateRoot, "runs")), []);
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

test("a relative -i path is joined to the current folder as text: a link before a `..` is a link in the path", (t) => {
  const { inputs, turn } = setup(t);
  const [sub] = makeDirs(inputs, "sub");
  fs.writeFileSync(path.join(inputs, "a.txt"), "a");
  fs.symlinkSync(sub, path.join(inputs, "sub-link"));
  assert.throws(() => turn({ files: ["sub-link/../a.txt"] }), isUsage(/goes through a symlink/));
  assert.equal(turn({ files: ["sub/../a.txt"] }).length, 1);
});

test("a copy holds at most the size that the file had at the check", (t) => {
  const { inputs, policy, turn } = setup(t);
  fs.writeFileSync(path.join(inputs, "grows.txt"), "0123456789");
  // The file grows after the check: here its size at the check is 4 bytes.
  const fstatSync = fs.fstatSync;
  t.mock.method(fs, "fstatSync", (fd, ...rest) => {
    const stat = fstatSync(fd, ...rest);
    return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { size: Math.min(stat.size, 4) });
  });
  turn({ files: ["grows.txt"] });
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(policy.files, "1-grows.txt"), "utf8"), "0123");
});

// ---- Findings of the code review ----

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

test("the run folder lock: one holder at a time, a `thread` error at once for the next, and free again when the holder closes it or is killed", (t) => {
  const { stateRoot, runDir, turn } = setup(t);
  const isBusy = (err) => err.reason === "thread" && err.exitCode === 2 && err.message.includes(THREAD) && /still runs/.test(err.message);
  const fd = lockRun(runDir, null);
  assert.ok(fs.statSync(path.join(runDir, "lock")).isFile(), "the lock makes the run folder of a new thread");
  assert.throws(() => lockRun(runDir, THREAD), isBusy, "a second call in this process");
  const other = newRunDir(stateRoot);
  fs.closeSync(lockRun(other, null));
  turn();
  assert.throws(() => lockRun(runDir, THREAD), isBusy, "prepareTurn does not drop it");
  fs.closeSync(fd);
  fs.closeSync(lockRun(runDir, THREAD));

  // Another process holds it, and then dies by SIGKILL with a child of its own still alive: no lock is left.
  const module = path.join(PLUGIN_ROOT, "scripts", "lib", "run-folder.mjs");
  const script = `import(${JSON.stringify(module)}).then((m) => { m.lockRun(${JSON.stringify(runDir)}, "x"); const k = require("node:child_process").spawn("/bin/sleep", ["20"], { stdio: "ignore" }); console.log(k.pid); setInterval(() => {}, 1000); });`;
  return new Promise((resolve, reject) => {
    const holder = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
    let sleepPid = null;
    t.after(() => {
      holder.kill("SIGKILL");
      if (sleepPid) spawnSync("/bin/kill", ["-9", sleepPid]);
    });
    holder.stdout.once("data", (d) => {
      try {
        sleepPid = String(d).trim();
        assert.throws(() => lockRun(runDir, THREAD), isBusy, "held by another process");
        holder.kill("SIGKILL");
      } catch (err) {
        reject(err);
      }
    });
    holder.on("exit", () => {
      try {
        assert.equal(spawnSync("/bin/kill", ["-0", sleepPid]).status, 0, "the child of the dead holder is still alive");
        fs.closeSync(lockRun(runDir, THREAD));
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  });
});

test("the lock of a follow-up makes no run folder: when pruning removed it, a `thread` error", (t) => {
  const { runDir } = setup(t);
  assert.throws(() => lockRun(runDir, THREAD), (err) => isThread(err) && /its run folder was removed/.test(err.message));
  assert.ok(!fs.existsSync(runDir));
});

test("a thread file is made only once: a second thread of the same ID, also in another letter case, is `internal`, and the first keeps its run folder", (t) => {
  const { stateRoot, runDir } = setup(t);
  saveThread(stateRoot, THREAD, runDir);
  const other = newRunDir(stateRoot);
  const ids = [THREAD, ...(fs.existsSync(path.join(stateRoot, "threads", THREAD.toUpperCase())) ? [THREAD.toUpperCase()] : [])];
  for (const id of ids) assert.throws(() => saveThread(stateRoot, id, other), (err) => err.reason === "internal" && /a thread file of that name is there already/.test(err.message), id);
  assert.equal(fs.readFileSync(path.join(stateRoot, "threads", THREAD), "utf8"), `${path.basename(runDir)}\n`);
});

test("replaceFile replaces a file or a symlink, never follows a link, and fails when a file or link appears between the removal and the write", (t) => {
  const base = tempDir(t);
  const [victim] = makeDirs(base, "victim");
  const target = path.join(victim, "secret.txt");
  fs.writeFileSync(target, "keep");
  const out = path.join(base, "out.md");
  fs.writeFileSync(out, "old");
  replaceFile(out, "new");
  assert.equal(fs.readFileSync(out, "utf8"), "new");
  fs.rmSync(out);
  fs.symlinkSync(target, out);
  replaceFile(out, "through no link");
  assert.ok(fs.lstatSync(out).isFile() && fs.readFileSync(target, "utf8") === "keep", "the link is replaced, its target is kept");
  // A job plants a link in the moment between the removal and the write.
  const rmSync = fs.rmSync;
  t.mock.method(fs, "rmSync", (p, ...rest) => {
    rmSync(p, ...rest);
    if (p === out) fs.symlinkSync(target, out);
  });
  assert.throws(() => replaceFile(out, "the answer"), (err) => err.code === "EEXIST");
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(target, "utf8"), "keep", "nothing was written through the planted link");
});

test("a copy reads the file that was checked: a name that points at another file after the check changes nothing", (t) => {
  const { base, inputs } = setup(t);
  const file = path.join(inputs, "a.txt");
  fs.writeFileSync(file, "the checked file");
  fs.writeFileSync(path.join(base, "other.txt"), "another file");
  const fstatSync = fs.fstatSync;
  t.mock.method(fs, "fstatSync", (fd, ...rest) => {
    const stat = fstatSync(fd, ...rest);
    if (fs.existsSync(file) && !fs.lstatSync(file).isSymbolicLink()) {
      fs.renameSync(file, `${file}.moved`);
      fs.symlinkSync(path.join(base, "other.txt"), file);
    }
    return stat;
  });
  copyRegularFile(file, path.join(base, "copy.txt"));
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(base, "copy.txt"), "utf8"), "the checked file");
});

test("a `..` in an -i path goes up from where a root-owned link led, as the file system does, so a user's link after it is still found", (t) => {
  const { base, turn } = setup(t);
  const [, inner, secret] = makeDirs(base, "a", "b/c", "secret");
  fs.writeFileSync(path.join(secret, "f.txt"), "a secret");
  fs.symlinkSync(inner, path.join(base, "a", "r")); // stands in for a link that root owns
  fs.symlinkSync(secret, path.join(base, "b", "L")); // a user's link
  const lstatSync = fs.lstatSync;
  t.mock.method(fs, "lstatSync", (p, ...rest) => {
    const stat = lstatSync(p, ...rest);
    return p === path.join(base, "a", "r") ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { uid: 0 }) : stat;
  });
  assert.throws(() => turn({ files: [`${base}/a/r/../L/f.txt`] }), isUsage(new RegExp(`goes through a symlink: ${path.join(base, "b", "L")}`)));
});

test("a link that root owns may be a folder of an -i path, as /var is on macOS", (t) => {
  const { inputs, policy, turn } = setup(t);
  if (!inputs.startsWith("/private/var/") || fs.lstatSync("/var").uid !== 0 || !fs.lstatSync("/var").isSymbolicLink()) return t.skip("no root-owned /var link here");
  fs.writeFileSync(path.join(inputs, "a.txt"), "via /var");
  assert.deepEqual(turn({ files: [inputs.replace(/^\/private/, "") + "/a.txt"] }), [path.join(policy.files, "1-a.txt")]);
  return undefined;
});

test("a thread ID in another letter case is not that thread", (t) => {
  const { stateRoot, runDir, turn } = setup(t);
  turn();
  saveThread(stateRoot, "5e5e5e5e-abcd-4000-8000-000000000002", runDir);
  assert.equal(findRunDir(stateRoot, "5e5e5e5e-abcd-4000-8000-000000000002"), runDir);
  assert.throws(() => findRunDir(stateRoot, "5E5E5E5E-ABCD-4000-8000-000000000002"), isThread);
  assert.throws(() => findRunDir(stateRoot, "5e5e5e5e-ABCD-4000-8000-000000000002"), isThread);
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
