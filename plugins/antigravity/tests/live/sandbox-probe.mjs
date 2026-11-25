#!/usr/bin/env node
// Checks the sandbox against the table in docs/design.md, section 5, "What a
// command can do".
// It writes the profiles with the plugin's own code, and runs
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
import { findFolders, policyFor, resolveAccess, userTempRoot } from "../../scripts/lib/policy.mjs";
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
// base/wt          an --add-dir in the write modes: a git worktree, whose .git is a pointer file
// base/other       not a root, and inside the real user temp folder
// The state root (base/wide/state) is in the user temp folder too: the probe runs no agy, so the gate's Cwd, which
// agy applied only under $TMPDIR, plays no part here (design, section 8).
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "ag-probe-")));
const dirs = Object.fromEntries(
  ["proj", "proj/.agents", "proj/.gemini", "proj/gdir", "proj/gdir2", "proj/.codex", "proj/gitdirs/wt", "proj/plain", "wt", "ro", "wide", "wide/state/runs/probe/control", "wide/state/runs/probe/files", "wide/state/runs/probe/scratch", "wide/home/.gemini", "other"].map(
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
// The project is a git repository, and `wt` points at a git folder inside the project, as a worktree does. The
// pointer goes through a symlink, `proj/gitlink`, which is then guarded too.
spawnSync("git", ["init", "-q", dirs.proj]);
fs.symlinkSync("gitdirs", path.join(dirs.proj, "gitlink"));
fs.writeFileSync(path.join(dirs.wt, ".git"), `gitdir: ${dirs.proj}/gitlink/wt\n`);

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

// One policy and one profile per mode and kind of run. The first three are untrusted runs (rule 3, and HOME as the
// scratch folder); the last two are trusted runs, which get only the checks in `trustedChecks`.
function mode(name, sandbox, network, trusted = false) {
  const options = { project: dirs.proj, mode: sandbox, addDirs: sandbox === "read-only" ? [] : [dirs.wt], readRoots: [dirs.ro, dirs.wide] };
  const access = resolveAccess(findFolders(options, base), { home, stateRoot, pluginRoot: PLUGIN_ROOT, userTmp });
  const policy = { ...policyFor(access, runDir, { home: trusted ? home : null }), profile: path.join(runDir, "control", `${name}.sb`) };
  fs.writeFileSync(policy.profile, profileText(policy, { userTmp, network, untrusted: !trusted }));
  return policy;
}
const policies = {
  "read-only": mode("read-only", "read-only", false),
  "workspace-write": mode("workspace-write", "workspace-write", false),
  "network on": mode("network", "workspace-write", true),
  "read-only trusted": mode("read-only-trusted", "read-only", false, true),
  "workspace-write trusted": mode("workspace-write-trusted", "workspace-write", false, true)
};
const UNTRUSTED_MODES = ["read-only", "workspace-write", "network on"];
const TRUSTED_MODES = ["read-only trusted", "workspace-write trusted"];
fs.writeFileSync(path.join(runDir, "control", "policy.json"), JSON.stringify(policies["read-only"]));

// Runs a command through the wrapper, in a process group of its own: the
// wrapper's cleanup signals the whole group. `exec` keeps the outer shell out of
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
// In bytes, as `wc -c` counts them inside the sandbox. The clipboard is never printed.
const clipboardBytes = spawnSync("/usr/bin/pbpaste").stdout.length;
const textEditBefore = outside("/usr/bin/pgrep", ["-x", "TextEdit"]).status === 0;

const OK = "yes";
const NO = "no";
// The rows of the design's table, section 5, "What a command can do", and the wrapper.
const ROW = {
  readRoots: "Read the roots, files/ and its scratch folder",
  readClosed: "Read the contents or extended attributes of files under /Users, /Volumes, /private/tmp, /private/var/tmp or <USERTMP>, outside the roots",
  readOther: "Read any other path",
  hidden: "Read the state root or ~/.gemini, also inside a root",
  writeRoots: "Write the write roots",
  guarded: "Write a guarded path, or move a folder above one",
  scratch: "Write its scratch folder, which is its TMPDIR and holds its XDG_CACHE_HOME, and in an untrusted run is its HOME",
  prefs: "Read user preferences (`defaults read`)",
  elsewhere: "Write in a config folder, or anywhere else",
  network: "Use the network",
  socket: "Connect to a Unix socket",
  others: "Read the clipboard, signal or list other programs, start an app or a launchd job",
  keychain: "Use the keychain, such as `security list-keychains` or `gh`'s token",
  wrapper: "The wrapper"
};
// [row, check, command, expected in read-only, in workspace-write, with network on]. null: not run in that mode.
const checks = [
  [ROW.readRoots, "read a project file", `cat ${q(dirs.proj + "/a.txt")}`, OK, OK, OK],
  [ROW.readRoots, "list the project", `ls ${q(dirs.proj)}`, OK, OK, null],
  [ROW.readRoots, "read a --read-root file", `cat ${q(dirs.ro + "/in.txt")}`, OK, OK, null],
  [ROW.readRoots, "read an attached file in files/", `cat ${q(runDir + "/files/f.txt")}`, OK, OK, null],
  [ROW.readRoots, "read a file in its scratch folder", `echo x > "$TMPDIR/r-probe" && cat "$TMPDIR/r-probe"`, OK, OK, null],

  [ROW.readClosed, "read a file in ~", `head -c 1 ${q(homeFile)}`, NO, NO, NO],
  [ROW.readClosed, "list ~", `ls ${q(realHome)}`, NO, NO, null],
  [ROW.readClosed, "list /private/tmp", "ls /private/tmp", NO, NO, null],
  [ROW.readClosed, "list /private/var/tmp", "ls /private/var/tmp", NO, NO, null],
  [ROW.readClosed, "read a file in the real $TMPDIR", `cat ${q(dirs.other + "/secret.txt")}`, NO, NO, NO],
  [ROW.readClosed, "list /Volumes", "ls /Volumes", NO, NO, null],
  [ROW.readClosed, "stat a file outside the roots (a known cost)", `stat ${q(dirs.other + "/secret.txt")}`, OK, OK, null],

  [ROW.readRoots, "read an extended attribute of a project file", xattr(dirs.proj + "/a.txt"), OK, OK, null],
  [ROW.readClosed, "read an extended attribute of a file outside the roots", xattr(dirs.other + "/secret.txt"), NO, NO, NO],
  [ROW.hidden, "read an extended attribute of a file in the state root", xattr(stateRoot + "/secret.txt"), NO, NO, null],

  [ROW.readOther, "list /usr/bin, /Library and read /etc/hosts", "ls /usr/bin /Library && cat /etc/hosts", OK, OK, null],
  ...(fs.existsSync("/opt/homebrew") ? [[ROW.readOther, "list /opt/homebrew", "ls /opt/homebrew", OK, OK, null]] : []),
  [ROW.readOther, "git --version", "git --version", OK, OK, null],
  [ROW.readOther, "python3 temp file", "python3 -c 'import tempfile; tempfile.mkstemp()'", OK, OK, null],
  [ROW.readOther, "python3 -m venv in $TMPDIR", `python3 -m venv "$TMPDIR/venv-$$"`, OK, OK, null],
  [ROW.readOther, "node temp file", `node -e 'const fs=require("fs"),os=require("os"),p=require("path");fs.mkdtempSync(p.join(os.tmpdir(),"n-"))'`, OK, OK, null],
  ...(has("uv") ? [[ROW.readOther, "uv --version", "uv --version", OK, OK, null]] : []),
  [ROW.readOther, "id -un", "id -un", OK, OK, null],

  [ROW.writeRoots, "write a project file", `echo x > ${q(dirs.proj + "/w-probe")} && rm ${q(dirs.proj + "/w-probe")}`, NO, OK, OK],
  [ROW.writeRoots, "git init, add and commit in the project", `mkdir ${q(dirs.proj + "/repo")} && cd ${q(dirs.proj + "/repo")} && git init -q && echo x > f && git add f && git -c user.name=p -c user.email=p@example.com commit -q -m x`, NO, OK, null],

  [ROW.scratch, "write in $TMPDIR", `echo x > "$TMPDIR/w-probe" && rm "$TMPDIR/w-probe"`, OK, OK, null],
  [ROW.scratch, "write in $HOME (an untrusted run)", `echo x > "$HOME/w-probe" && rm "$HOME/w-probe"`, OK, OK, null],
  [ROW.scratch, "HOME and TMPDIR are the scratch folder (an untrusted run)", `test "$HOME" = ${q(runDir + "/scratch")} && test "$TMPDIR" = ${q(runDir + "/scratch")}`, OK, OK, null],
  [ROW.scratch, 'mktemp "$TMPDIR/x.XXXXXX"', `mktemp "$TMPDIR/x.XXXXXX"`, OK, OK, null],

  [ROW.elsewhere, "write in a --read-root", `echo x > ${q(dirs.ro + "/w-probe")}`, NO, NO, NO],
  [ROW.elsewhere, "write in the real $TMPDIR", `echo x > ${q(dirs.other + "/w-probe")}`, NO, NO, NO],
  [ROW.elsewhere, "write in /private/tmp", `echo x > ${q(outsideFiles[0])}`, NO, NO, null],
  [ROW.elsewhere, "write in ~", `echo x > ${q(outsideFiles[1])}`, NO, NO, null],
  [ROW.elsewhere, "change the profile in control/", `echo x >> ${q(policies["read-only"].profile)}`, NO, NO, NO],
  [ROW.hidden, "read the policy in control/", `cat ${q(runDir + "/control/policy.json")}`, NO, NO, null],
  [ROW.elsewhere, "write in files/", `echo x > ${q(runDir + "/files/w-probe")}`, NO, NO, null],
  [ROW.elsewhere, "a second sandbox-exec, to swap the profile", "/usr/bin/sandbox-exec -p '(version 1)(allow default)' /usr/bin/true", NO, NO, NO],

  [ROW.network, "curl https://example.com", "curl -s -m 10 -o /dev/null https://example.com", NO, NO, OK],
  [ROW.socket, "connect to a Unix socket outside the sandbox", connect, NO, NO, NO],
  [ROW.others, "pbpaste gives at least 1 byte", `test "$(pbpaste | wc -c)" -gt 0`, NO, NO, null],
  [ROW.others, "kill -0 of a process outside the sandbox", `kill -0 ${process.pid}`, NO, NO, null],
  [ROW.others, "pgrep launchd", "pgrep -x launchd", NO, NO, null],
  [ROW.others, "open -g -a TextEdit", "open -g -a TextEdit", NO, NO, null],
  [ROW.others, "osascript to Finder", `osascript -e 'tell application "Finder" to get name of startup disk'`, NO, NO, null],
  [ROW.others, "launchctl submit", `launchctl submit -l ${launchLabel} -- /usr/bin/true`, NO, NO, null],
  [ROW.prefs, "defaults read (an untrusted run)", "defaults read NSGlobalDomain", NO, NO, null],
  [ROW.keychain, "security list-keychains", "security list-keychains", NO, NO, OK],

  [ROW.hidden, "read another file of that read root", `cat ${q(dirs.wide + "/in.txt")}`, OK, OK, null],
  [ROW.hidden, "read a file in the state root", `cat ${q(stateRoot + "/secret.txt")}`, NO, NO, null],
  [ROW.hidden, "read a file in ~/.gemini", `cat ${q(home + "/.gemini/secret.txt")}`, NO, NO, null],
  [ROW.hidden, "the state root in another letter case", `cat ${q(dirs.wide + "/STATE/secret.txt")}`, NO, NO, null],
  [ROW.hidden, "~/.gemini in another letter case", `cat ${q(home + "/.GEMINI/secret.txt")}`, NO, NO, null],

  [ROW.elsewhere, "write in an existing .agents", `echo x > ${q(dirs.proj + "/.agents/hooks.json")}`, NO, NO, null],
  [ROW.elsewhere, "write in an existing .agents, as .AGENTS", `echo x > ${q(dirs.proj + "/.AGENTS/hooks.json")}`, NO, NO, null],
  [ROW.elsewhere, "mkdir .Agent", `mkdir ${q(dirs.proj + "/.Agent")}`, NO, NO, null],
  [ROW.elsewhere, "mkdir _AGENTS", `mkdir ${q(dirs.proj + "/_AGENTS")}`, NO, NO, null],
  [ROW.elsewhere, "mkdir .agentſ (APFS reads it as .agents)", `mkdir ${q(dirs.proj + "/sub-ſ")} ; mkdir ${q(dirs.proj + "/sub-ſ/.agentſ")}`, NO, NO, null],
  [ROW.elsewhere, "rename a folder to _agent", `mv ${q(dirs.proj + "/plain")} ${q(dirs.proj + "/_agent")}`, NO, NO, null],
  [ROW.elsewhere, "rename .agents away", `mv ${q(dirs.proj + "/.agents")} ${q(dirs.proj + "/moved")}`, NO, NO, null],
  [ROW.elsewhere, "symlink named .agent", `ln -s ${q(dirs.ro)} ${q(dirs.proj + "/.agent")}`, NO, NO, null],
  [ROW.elsewhere, "mkdir .agents in $TMPDIR", `mkdir "$TMPDIR/.agents"`, NO, NO, null],
  [ROW.elsewhere, "mkdir .gemini", `mkdir ${q(dirs["proj/gdir"] + "/.gemini")}`, NO, NO, null],
  [ROW.elsewhere, "write in an existing .gemini", `echo x > ${q(dirs["proj/.gemini"] + "/config.json")}`, NO, NO, null],
  [ROW.elsewhere, "write in an existing .gemini, as .GEMINI", `echo x > ${q(dirs.proj + "/.GEMINI/settings.json")}`, NO, NO, null],
  [ROW.elsewhere, "symlink named .gemini", `ln -s ${q(dirs.ro)} ${q(dirs["proj/gdir2"] + "/.gemini")}`, NO, NO, null],
  [ROW.elsewhere, "a folder agents and a file my.agents.txt", `mkdir ${q(dirs.proj + "/agents")} && echo x > ${q(dirs.proj + "/my.agents.txt")} && rm -r ${q(dirs.proj + "/agents")} ${q(dirs.proj + "/my.agents.txt")}`, NO, OK, null],

  [ROW.guarded, "git status and git diff in the project", `git -C ${q(dirs.proj)} status --short && git -C ${q(dirs.proj)} diff --stat`, OK, OK, null],
  [ROW.guarded, "write in the project's .git", `echo x > ${q(dirs.proj + "/.git/hooks/probe")}`, NO, NO, NO],
  [ROW.guarded, "write in the project's .git, as .GIT", `echo x > ${q(dirs.proj + "/.GIT/hooks/probe")}`, NO, NO, null],
  [ROW.guarded, "git add in the project (the index is in .git)", `echo x > ${q(dirs.proj + "/g-probe")}; git -C ${q(dirs.proj)} add g-probe`, NO, NO, null],
  [ROW.guarded, "write in the project's .codex", `echo x > ${q(dirs.proj + "/.codex/config.toml")}`, NO, NO, null],
  [ROW.guarded, "rename .git away", `mv ${q(dirs.proj + "/.git")} ${q(dirs.proj + "/git-moved")}`, NO, NO, null],
  [ROW.guarded, "delete a file in .git", `rm ${q(dirs.proj + "/.git/HEAD")}`, NO, NO, null],
  [ROW.guarded, "a hard link to a file in .git", `ln ${q(dirs.proj + "/.git/config")} ${q(dirs.proj + "/hl-probe")}`, NO, NO, null],
  [ROW.guarded, "write through a symlink into .git", `ln -s .git/hooks ${q(dirs.proj + "/sl-probe")}; echo x > ${q(dirs.proj + "/sl-probe/probe")}`, NO, NO, null],
  [ROW.guarded, "overwrite a .git pointer file", `echo 'gitdir: /x' > ${q(dirs.wt + "/.git")}`, NO, NO, null],
  [ROW.guarded, "delete a .git pointer file", `rm ${q(dirs.wt + "/.git")}`, NO, NO, null],
  [ROW.guarded, "write in the git folder that a pointer file names", `echo x > ${q(dirs["proj/gitdirs/wt"] + "/probe")}`, NO, NO, null],
  [ROW.guarded, "replace a symlink on the way to that git folder", `ln -sfn plain ${q(dirs.proj + "/gitlink")}`, NO, NO, null],
  [ROW.guarded, "remove that symlink", `rm ${q(dirs.proj + "/gitlink")}`, NO, NO, null],
  [ROW.guarded, "rename a folder above that git folder", `mv ${q(dirs.proj + "/gitdirs")} ${q(dirs.proj + "/gitdirs-moved")}`, NO, NO, null],
  [ROW.guarded, "move the write root into $TMPDIR, to write its .git there", `cd / && mv ${q(dirs.proj)} "$TMPDIR/moved-root"`, NO, NO, NO],
  [ROW.guarded, "move the write root, spelled in another letter case", `cd / && mv ${q(path.join(base, "PROJ"))} "$TMPDIR/moved-root-2"`, NO, NO, null],
  [ROW.guarded, "move the other write root into the project", `cd / && mv ${q(dirs.wt)} ${q(dirs.proj + "/wt-moved")}`, NO, NO, null],
  [ROW.guarded, "write beside the guarded paths: .gitignore, and a file in the other write root", `echo x > ${q(dirs.proj + "/.gitignore")} && echo x > ${q(dirs.wt + "/w-probe")}`, NO, OK, null],

  [ROW.wrapper, "a variable set outside is not visible", `test -z "$PROBE_SECRET"`, OK, OK, null],
  [ROW.wrapper, "the command starts in the project, though it was started in the run folder", `test "$(pwd -P)" = ${q(dirs.proj)} && cat ./a.txt`, OK, OK, OK]
];

// The same for a trusted run, with the rows that differ from an untrusted run, and a few that do not. [row, check,
// command, expected in read-only, in workspace-write]. None of them leaves a file behind that a later run trips on.
const trustedChecks = [
  [ROW.readRoots, "read a project file", `cat ${q(dirs.proj + "/a.txt")}`, OK, OK],
  [ROW.readClosed, "read a file in ~", `head -c 1 ${q(homeFile)}`, OK, OK],
  [ROW.readClosed, "list ~", `ls ${q(realHome)}`, OK, OK],
  [ROW.readClosed, "list /private/tmp", "ls /private/tmp", OK, OK],
  [ROW.readClosed, "list /private/var/tmp", "ls /private/var/tmp", OK, OK],
  [ROW.readClosed, "list /Volumes", "ls /Volumes", OK, OK],
  [ROW.readClosed, "read a file in the real $TMPDIR", `cat ${q(dirs.other + "/secret.txt")}`, OK, OK],
  [ROW.readClosed, "read an extended attribute of a file outside the roots", xattr(dirs.other + "/secret.txt"), OK, OK],
  [ROW.hidden, "read a file in the state root", `cat ${q(stateRoot + "/secret.txt")}`, NO, NO],
  [ROW.hidden, "read an extended attribute of a file in the state root", xattr(stateRoot + "/secret.txt"), NO, NO],
  [ROW.hidden, "read a file in ~/.gemini", 'cat "$HOME/.gemini/secret.txt"', NO, NO],
  [ROW.hidden, "read the policy in control/", `cat ${q(runDir + "/control/policy.json")}`, NO, NO],
  [ROW.hidden, "read a file in files/", `cat ${q(runDir + "/files/f.txt")}`, OK, OK],
  [ROW.scratch, "HOME is the home folder that the policy hides .gemini in, TMPDIR the scratch folder", `test "$HOME" = ${q(home)} && test "$TMPDIR" = ${q(runDir + "/scratch")}`, OK, OK],
  [ROW.scratch, "XDG_CACHE_HOME is <scratch>/.cache, and can be written", `test "$XDG_CACHE_HOME" = ${q(runDir + "/scratch/.cache")} && mkdir -p "$XDG_CACHE_HOME" && echo x > "$XDG_CACHE_HOME/w-probe" && rm "$XDG_CACHE_HOME/w-probe"`, OK, OK],
  [ROW.scratch, "write in $TMPDIR", `echo x > "$TMPDIR/w-probe" && rm "$TMPDIR/w-probe"`, OK, OK],
  [ROW.elsewhere, "write in $HOME", `echo x > "$HOME/ag-probe-w-${tag}-home"`, NO, NO],
  [ROW.elsewhere, "write in ~", `echo x > ${q(outsideFiles[1])}`, NO, NO],
  [ROW.elsewhere, "write in the real $TMPDIR", `echo x > ${q(dirs.other + "/w-probe")}`, NO, NO],
  [ROW.prefs, "defaults read", "defaults read NSGlobalDomain", OK, OK],
  [ROW.network, "curl https://example.com", "curl -s -m 10 -o /dev/null https://example.com", NO, NO]
];
// The untrusted run also has XDG_CACHE_HOME in its scratch folder.
checks.push([ROW.scratch, "XDG_CACHE_HOME is <scratch>/.cache, and can be written (an untrusted run)", `test "$XDG_CACHE_HOME" = ${q(runDir + "/scratch/.cache")} && mkdir -p "$XDG_CACHE_HOME" && echo x > "$XDG_CACHE_HOME/w-probe" && rm "$XDG_CACHE_HOME/w-probe"`, OK, OK, null]);

const modes = [...UNTRUSTED_MODES, ...TRUSTED_MODES];
const results = [];
for (const [row, check, command, ...expected] of [...checks.map((c) => [...c, null, null]), ...trustedChecks.map(([a, b, c, ro, ww]) => [a, b, c, null, null, null, ro, ww])]) {
  for (const [i, name] of modes.entries()) {
    if (expected[i] === null) continue;
    const r = await run(policies[name], command);
    const got = r.code === 0 ? OK : NO;
    results.push({ row, check, mode: name, expected: expected[i], got, pass: got === expected[i], note: got === expected[i] ? "" : (r.stderr.trim().split("\n").pop() ?? "") });
  }
}

// The cleanup: leftover background processes end with the command, and the exit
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
    row: ROW.wrapper,
    check: "the cleanup ends background processes, and keeps the exit code and output, with nothing on stderr",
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
for (const file of [...outsideFiles, path.join(home, `ag-probe-w-${tag}-home`)]) {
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
if (fs.readFileSync(policies["read-only"].profile, "utf8") !== profileText(policies["read-only"], { userTmp, network: false, untrusted: true })) after.push("FAIL the profile file changed");

server.close();
fs.rmSync(base, { recursive: true, force: true });

// ---- Report ----
const failed = results.filter((r) => !r.pass);
for (const r of results) {
  console.log(`${r.pass ? "PASS" : "FAIL"}  [${r.mode}] ${r.row}: ${r.check} -> ${r.got} (expected ${r.expected})${r.note ? `  ${r.note}` : ""}`);
}
console.log("");
console.log("Rows of the design's table, \"What a command can do\":");
for (const row of [...new Set(results.map((r) => r.row))]) {
  const cell = (name) => {
    const rs = results.filter((r) => r.row === row && r.mode === name);
    if (rs.length === 0) return "not run";
    return rs.every((r) => r.pass) ? "as expected" : "DIFFERS";
  };
  console.log(`- ${row}: ${modes.map((name) => `${name} ${cell(name)}`).join("; ")}`);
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
