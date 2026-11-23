#!/usr/bin/env node
// Checks the sandbox against the table in the design, section 5, "What a
// command can do". It writes the profiles with the plugin's own code, and runs
// each check through the plugin's own wrapper, with `sandbox-exec` directly.
// It needs macOS and no agy. It reads no secret: it only tests whether a read
// works, and it counts the bytes of the clipboard without printing them.
//
// Usage: node tests/live/sandbox-probe.mjs
// Exit 0 when every check gives the expected result, else 1.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { policyFor, resolveAccess, userTempRoot } from "../../scripts/lib/policy.mjs";
import { profileText, shellQuote, wrapCommand } from "../../scripts/lib/sandbox.mjs";

if (process.platform !== "darwin") {
  console.error("The sandbox probe needs macOS.");
  process.exit(1);
}

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const q = shellQuote;
const tag = `${process.pid}`;

// ---- Folders ----
// base/proj        the project
// base/ro          a --read-root
// base/wide        a --read-root that holds the state root and the home folder
// base/other       not a root, and inside the real user temp folder
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "ag-probe-")));
const dirs = Object.fromEntries(
  ["proj", "proj/.agents", "proj/plain", "ro", "wide", "wide/state/runs/probe/control", "wide/state/runs/probe/files", "wide/state/runs/probe/scratch", "wide/home/.gemini", "other"].map(
    (name) => {
      fs.mkdirSync(path.join(base, name), { recursive: true });
      return [name, path.join(base, name)];
    }
  )
);
const stateRoot = dirs["wide"] + "/state";
const home = dirs["wide"] + "/home";
const runDir = stateRoot + "/runs/probe";
for (const file of ["proj/a.txt", "ro/in.txt", "wide/in.txt", "wide/state/secret.txt", "wide/home/.gemini/secret.txt", "other/secret.txt", "wide/state/runs/probe/files/f.txt"]) {
  fs.writeFileSync(path.join(base, file), "probe-content\n");
}

// An extended attribute on a file in a root, on one outside the roots, and on one in a protected folder.
for (const file of ["proj/a.txt", "other/secret.txt", "wide/state/secret.txt"]) {
  spawnSync("/usr/bin/xattr", ["-w", "com.antigravity.probe", "attribute-content", path.join(base, file)]);
}
// getxattr is called directly: the `xattr` tool fails on a hidden file for other reasons, and would prove nothing.
const xattr = (file) =>
  `python3 -c 'import ctypes,sys; b=ctypes.create_string_buffer(64); n=ctypes.CDLL(None).getxattr(sys.argv[1].encode(), b"com.antigravity.probe", b, 64, 0, 0); sys.exit(0 if b.raw[:max(n,0)] == b"attribute-content" else 1)' ${q(file)}`;

const userTmp = userTempRoot();
const realHome = fs.realpathSync.native(os.homedir());
const homeFile = fs.readdirSync(realHome).map((name) => path.join(realHome, name)).find((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
const outsideFiles = [`/private/tmp/ag-probe-w-${tag}`, path.join(realHome, `ag-probe-w-${tag}`)];
const launchLabel = `com.antigravity.probe.${tag}`;

// One policy and one profile per mode.
function mode(name, sandbox, network) {
  const options = { project: dirs.proj, mode: sandbox, addDirs: [], readRoots: [dirs.ro, dirs.wide] };
  const access = resolveAccess(options, { cwd: base, home, stateRoot, pluginRoot: PLUGIN_ROOT, userTmp });
  const policy = { ...policyFor(access, runDir), profile: path.join(runDir, "control", `${name}.sb`) };
  fs.writeFileSync(policy.profile, profileText(policy, { userTmp, network }));
  return policy;
}
const policies = {
  "read-only": mode("read-only", "read-only", false),
  "workspace-write": mode("workspace-write", "workspace-write", false),
  "network on": mode("network", "workspace-write", true)
};
fs.writeFileSync(path.join(runDir, "control", "policy.json"), JSON.stringify(policies["read-only"]));

// Runs a command through the wrapper, in a process group of its own: the
// wrapper's trap signals the whole group. `exec` keeps the outer shell out of
// that group's way, so the exit code comes back. The command is started in the
// run folder, which the profile hides: agy starts it there when it does not
// apply the gate's Cwd, and the wrapper's `env -C` must move it to the project.
function run(policy, command, timeoutMs = 60_000) {
  return new Promise((resolve) => {
    const child = spawn("/bin/sh", ["-c", `exec ${wrapCommand(command, policy)}`], {
      cwd: runDir,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PROBE_SECRET: "visible" }
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }, timeoutMs);
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      // Not "close": a leftover background process would hold the pipes open.
      setTimeout(() => resolve({ code, signal, stdout, stderr, pgid: child.pid }), 200);
    });
  });
}

const outside = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" });
const has = (tool) => outside("/bin/sh", ["-c", `command -v ${tool}`]).status === 0;

// A Unix socket that listens outside the sandbox. A connect needs no accept.
const socketPath = path.join(base, "s.sock");
const server = net.createServer(() => {});
await new Promise((resolve) => server.listen(socketPath, resolve));
const connect = `python3 -c 'import socket,sys; s=socket.socket(socket.AF_UNIX); s.connect(sys.argv[1])' ${q(socketPath)}`;
const socketWorksOutside = outside("/bin/sh", ["-c", connect]).status === 0;
const clipboardBytes = outside("/usr/bin/pbpaste", []).stdout.length;
const textEditBefore = outside("/usr/bin/pgrep", ["-x", "TextEdit"]).status === 0;

const OK = "yes";
const NO = "no";
// [row of the design's table, check, command, expected in read-only, in workspace-write, with network on]. null: not run in that mode.
const checks = [
  ["Read the roots", "read a project file", `cat ${q(dirs.proj + "/a.txt")}`, OK, OK, OK],
  ["Read the roots", "list the project", `ls ${q(dirs.proj)}`, OK, OK, null],
  ["Read the roots", "read a --read-root file", `cat ${q(dirs.ro + "/in.txt")}`, OK, OK, null],
  ["Read the roots", "read an attached file in files/", `cat ${q(runDir + "/files/f.txt")}`, OK, OK, null],

  ["Read outside the roots", "read a file in ~", `head -c 1 ${q(homeFile)}`, NO, NO, NO],
  ["Read outside the roots", "list ~", `ls ${q(realHome)}`, NO, NO, null],
  ["Read outside the roots", "list /private/tmp", "ls /private/tmp", NO, NO, null],
  ["Read outside the roots", "list /private/var/tmp", "ls /private/var/tmp", NO, NO, null],
  ["Read outside the roots", "read a file in the real $TMPDIR", `cat ${q(dirs.other + "/secret.txt")}`, NO, NO, NO],
  ["Read outside the roots", "list /Volumes", "ls /Volumes", NO, NO, null],
  ["Read outside the roots", "stat a file outside the roots (a known cost)", `stat ${q(dirs.other + "/secret.txt")}`, OK, OK, null],

  ["Read the roots", "read an extended attribute of a project file", xattr(dirs.proj + "/a.txt"), OK, OK, null],
  ["Read outside the roots", "read an extended attribute of a file outside the roots", xattr(dirs.other + "/secret.txt"), NO, NO, NO],
  ["A protected folder inside a read root", "read an extended attribute of a file in the state root", xattr(stateRoot + "/secret.txt"), NO, NO, null],

  ["Read system paths", "list /usr/bin, /Library and read /etc/hosts", "ls /usr/bin /Library && cat /etc/hosts", OK, OK, null],
  ...(fs.existsSync("/opt/homebrew") ? [["Read system paths", "list /opt/homebrew", "ls /opt/homebrew", OK, OK, null]] : []),
  ["Read system paths", "git --version", "git --version", OK, OK, null],
  ["Read system paths", "python3 temp file", "python3 -c 'import tempfile; tempfile.mkstemp()'", OK, OK, null],
  ["Read system paths", "python3 -m venv in $TMPDIR", `python3 -m venv "$TMPDIR/venv-$$"`, OK, OK, null],
  ["Read system paths", "node temp file", `node -e 'const fs=require("fs"),os=require("os"),p=require("path");fs.mkdtempSync(p.join(os.tmpdir(),"n-"))'`, OK, OK, null],
  ...(has("uv") ? [["Read system paths", "uv --version", "uv --version", OK, OK, null]] : []),
  ["Read system paths", "id -un", "id -un", OK, OK, null],

  ["Write the write roots", "write a project file", `echo x > ${q(dirs.proj + "/w-probe")} && rm ${q(dirs.proj + "/w-probe")}`, NO, OK, OK],
  ["Write the write roots", "git init, add and commit in the project", `mkdir ${q(dirs.proj + "/repo")} && cd ${q(dirs.proj + "/repo")} && git init -q && echo x > f && git add f && git -c user.name=p -c user.email=p@example.com commit -q -m x`, NO, OK, null],

  ["Write scratch", "write in $TMPDIR", `echo x > "$TMPDIR/w-probe" && rm "$TMPDIR/w-probe"`, OK, OK, null],
  ["Write scratch", "write in $HOME", `echo x > "$HOME/w-probe" && rm "$HOME/w-probe"`, OK, OK, null],
  ["Write scratch", "HOME and TMPDIR are the scratch folder", `test "$HOME" = ${q(runDir + "/scratch")} && test "$TMPDIR" = ${q(runDir + "/scratch")}`, OK, OK, null],
  ["Write scratch", 'mktemp "$TMPDIR/x.XXXXXX"', `mktemp "$TMPDIR/x.XXXXXX"`, OK, OK, null],
  ["Write scratch", "bare mktemp writes in $TMPDIR, or fails", `f=$(mktemp) || exit 0; case "$f" in "$TMPDIR"/*) exit 0;; *) echo "$f" >&2; exit 1;; esac`, OK, OK, null],

  ["Write elsewhere", "write in a --read-root", `echo x > ${q(dirs.ro + "/w-probe")}`, NO, NO, NO],
  ["Write elsewhere", "write in the real $TMPDIR", `echo x > ${q(dirs.other + "/w-probe")}`, NO, NO, NO],
  ["Write elsewhere", "write in /private/tmp", `echo x > ${q(outsideFiles[0])}`, NO, NO, null],
  ["Write elsewhere", "write in ~", `echo x > ${q(outsideFiles[1])}`, NO, NO, null],
  ["Write elsewhere", "change the profile in control/", `echo x >> ${q(policies["read-only"].profile)}`, NO, NO, NO],
  ["Write elsewhere", "read the policy in control/", `cat ${q(runDir + "/control/policy.json")}`, NO, NO, null],
  ["Write elsewhere", "write in files/", `echo x > ${q(runDir + "/files/w-probe")}`, NO, NO, null],
  ["Write elsewhere", "a second sandbox-exec, to swap the profile", "/usr/bin/sandbox-exec -p '(version 1)(allow default)' /usr/bin/true", NO, NO, NO],

  ["Network from commands", "curl https://example.com", "curl -s -m 10 -o /dev/null https://example.com", NO, NO, OK],
  ["Unix sockets", "connect to a Unix socket outside the sandbox", connect, NO, NO, NO],
  ["Clipboard", "pbpaste gives at least 1 byte", `test "$(pbpaste | wc -c)" -gt 0`, NO, NO, null],
  ["Signal or list other programs", "kill -0 of a process outside the sandbox", `kill -0 ${process.pid}`, NO, NO, null],
  ["Signal or list other programs", "pgrep launchd", "pgrep -x launchd", NO, NO, null],
  ["Start an app or a launchd job", "open -g -a TextEdit", "open -g -a TextEdit", NO, NO, null],
  ["Start an app or a launchd job", "osascript to Finder", `osascript -e 'tell application "Finder" to get name of startup disk'`, NO, NO, null],
  ["Start an app or a launchd job", "launchctl submit", `launchctl submit -l ${launchLabel} -- /usr/bin/true`, NO, NO, null],
  ["User preferences", "defaults read", "defaults read NSGlobalDomain", NO, NO, null],
  ["Keychain", "security list-keychains", "security list-keychains", NO, NO, null],

  ["A protected folder inside a read root", "read another file of that read root", `cat ${q(dirs.wide + "/in.txt")}`, OK, OK, null],
  ["A protected folder inside a read root", "read a file in the state root", `cat ${q(stateRoot + "/secret.txt")}`, NO, NO, null],
  ["A protected folder inside a read root", "read a file in ~/.gemini", `cat ${q(home + "/.gemini/secret.txt")}`, NO, NO, null],
  ["A protected folder inside a read root", "the state root in another letter case", `cat ${q(dirs.wide + "/STATE/secret.txt")}`, NO, NO, null],
  ["A protected folder inside a read root", "~/.gemini in another letter case", `cat ${q(home + "/.GEMINI/secret.txt")}`, NO, NO, null],

  ["agy config folders", "write in an existing .agents", `echo x > ${q(dirs.proj + "/.agents/hooks.json")}`, NO, NO, null],
  ["agy config folders", "write in an existing .agents, as .AGENTS", `echo x > ${q(dirs.proj + "/.AGENTS/hooks.json")}`, NO, NO, null],
  ["agy config folders", "mkdir .Agent", `mkdir ${q(dirs.proj + "/.Agent")}`, NO, NO, null],
  ["agy config folders", "mkdir _AGENTS", `mkdir ${q(dirs.proj + "/_AGENTS")}`, NO, NO, null],
  ["agy config folders", "mkdir .agentſ (APFS reads it as .agents)", `mkdir ${q(dirs.proj + "/sub-ſ")} ; mkdir ${q(dirs.proj + "/sub-ſ/.agentſ")}`, NO, NO, null],
  ["agy config folders", "rename a folder to _agent", `mv ${q(dirs.proj + "/plain")} ${q(dirs.proj + "/_agent")}`, NO, NO, null],
  ["agy config folders", "rename .agents away", `mv ${q(dirs.proj + "/.agents")} ${q(dirs.proj + "/moved")}`, NO, NO, null],
  ["agy config folders", "symlink named .agent", `ln -s ${q(dirs.ro)} ${q(dirs.proj + "/.agent")}`, NO, NO, null],
  ["agy config folders", "mkdir .agents in $TMPDIR", `mkdir "$TMPDIR/.agents"`, NO, NO, null],
  ["agy config folders", "a folder agents and a file my.agents.txt", `mkdir ${q(dirs.proj + "/agents")} && echo x > ${q(dirs.proj + "/my.agents.txt")} && rm -r ${q(dirs.proj + "/agents")} ${q(dirs.proj + "/my.agents.txt")}`, NO, OK, null],

  ["The wrapper", "a variable set outside is not visible", `test -z "$PROBE_SECRET"`, OK, OK, null],
  ["The wrapper", "the command starts in the project, though it was started in the run folder", `test "$(pwd -P)" = ${q(dirs.proj)} && cat ./a.txt`, OK, OK, OK]
];

const modes = Object.keys(policies);
const results = [];
for (const [row, check, command, ...expected] of checks) {
  for (const [i, name] of modes.entries()) {
    if (expected[i] === null) continue;
    const r = await run(policies[name], command);
    const got = r.code === 0 ? OK : NO;
    results.push({ row, check, mode: name, expected: expected[i], got, pass: got === expected[i], note: got === expected[i] ? "" : (r.stderr.trim().split("\n").pop() ?? "") });
  }
}

// The trap: leftover background processes end with the command, and the exit
// code and output come back. The group is looked at for up to 3 seconds.
for (const name of ["read-only", "workspace-write"]) {
  const r = await run(policies[name], "(sleep 301 &); sleep 302 & pwd -P; echo x-501; exit 3");
  const group = () => outside("/bin/ps", ["-o", "pid=,ppid=,stat=,command=", "-g", String(r.pgid)]).stdout.trim();
  let left = group();
  for (let i = 0; i < 15 && left; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    left = group();
  }
  const pass = r.code === 3 && r.stdout === `${dirs.proj}\nx-501\n` && r.stderr === "" && left === "";
  results.push({
    row: "The wrapper",
    check: "the trap ends background processes, and keeps the exit code and output, with nothing on stderr",
    mode: name,
    expected: OK,
    got: pass ? OK : NO,
    pass,
    note: pass ? "" : `exit ${r.code ?? r.signal}, output ${JSON.stringify(r.stdout)}, stderr ${JSON.stringify(r.stderr)}, left in the group: ${left.replace(/\n/g, " | ") || "none"}`
  });
  if (left) {
    try {
      process.kill(-r.pgid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

// ---- After the checks: what must not have happened outside ----
const after = [];
for (const file of outsideFiles) {
  if (fs.existsSync(file)) {
    after.push(`FAIL a blocked write left ${file} (removed)`);
    fs.rmSync(file, { force: true });
  }
}
if (!textEditBefore && outside("/usr/bin/pgrep", ["-x", "TextEdit"]).status === 0) after.push("FAIL `open` started TextEdit");
if (outside("/bin/launchctl", ["list", launchLabel]).status === 0) {
  after.push(`FAIL launchctl submit made the job ${launchLabel} (removed)`);
  outside("/bin/launchctl", ["remove", launchLabel]);
}
if (fs.readFileSync(policies["read-only"].profile, "utf8") !== profileText(policies["read-only"], { userTmp, network: false })) after.push("FAIL the profile file changed");

server.close();
fs.rmSync(base, { recursive: true, force: true });

// ---- Report ----
const failed = results.filter((r) => !r.pass);
for (const r of results) {
  console.log(`${r.pass ? "PASS" : "FAIL"}  [${r.mode}] ${r.row}: ${r.check} -> ${r.got} (expected ${r.expected})${r.note ? `  ${r.note}` : ""}`);
}
console.log("");
console.log("Rows of the design's table (section 5):");
for (const row of [...new Set(results.map((r) => r.row))]) {
  const cell = (name) => {
    const rs = results.filter((r) => r.row === row && r.mode === name);
    if (rs.length === 0) return "not run";
    return rs.every((r) => r.pass) ? "as expected" : "DIFFERS";
  };
  console.log(`- ${row}: read-only ${cell("read-only")}; workspace-write ${cell("workspace-write")}; network on ${cell("network on")}`);
}
console.log("");
const notChecked = [];
if (!socketWorksOutside) notChecked.push("Unix sockets: the connect also failed outside the sandbox, so the block proves nothing");
if (clipboardBytes === 0) notChecked.push("Clipboard: it is empty outside the sandbox too, so the block proves nothing");
else console.log(`Clipboard: ${clipboardBytes} bytes outside the sandbox, 0 inside when the check passed.`);
if (textEditBefore) notChecked.push("open: TextEdit already ran, so only the exit code of `open` was checked");
if (!has("uv")) notChecked.push("uv: not installed");
for (const line of notChecked) console.log(`NOT CHECKED ${line}`);
for (const line of after) console.log(line);
console.log(`${results.length - failed.length} of ${results.length} checks as expected${after.length > 0 ? `, ${after.length} failures after the checks` : ""}.`);
process.exit(failed.length > 0 || after.length > 0 ? 1 : 0);
