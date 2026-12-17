import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { CLEANUP_SCRIPT, commandEnv, profileText, shellQuote, wrapCommand } from "../scripts/lib/sandbox.mjs";
import { tempDir } from "./helpers.mjs";

const RUN = "/Users/me/.antigravity-companion/runs/r1";
const policy = (fields = {}) => ({
  readRoots: ["/Users/me/my proj"],
  writeRoots: [],
  hidden: ["/Users/me/.antigravity-companion", "/Users/me/.gemini"],
  guarded: [],
  files: `${RUN}/files`,
  scratch: `${RUN}/scratch`,
  ...fields
});
const USER_TMP = "/private/var/folders/xx/yy";

const CONFIG_RULE = String.raw`(deny file-write* (regex #"/(\.[Aa][Gg][Ee][Nn][Tt][Ss]|\.[Aa][Gg][Ee][Nn][Tt]|_[Aa][Gg][Ee][Nn][Tt][Ss]|_[Aa][Gg][Ee][Nn][Tt]|\.[Gg][Ee][Mm][Ii][Nn][Ii])(/|$)"))`;
const TAIL = [
  CONFIG_RULE,
  "(deny mach-lookup)",
  '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.logger") (global-name "com.apple.logd") (global-name "com.apple.system.notification_center"))',
  "(deny signal)",
  "(allow signal (target same-sandbox))",
  "(deny process-info* (target others))",
  "(deny lsopen)",
  "(deny appleevent-send)",
  "(deny job-creation)"
];
const NETWORK_LINES = [
  '(allow mach-lookup (global-name "com.apple.dnssd.service") (global-name "com.apple.SystemConfiguration.configd") (global-name "com.apple.SystemConfiguration.DNSConfiguration") (global-name "com.apple.trustd.agent") (global-name "com.apple.TrustEvaluationAgent") (global-name "com.apple.SecurityServer"))',
  "(deny network-outbound (remote unix-socket))",
  '(allow network-outbound (literal "/private/var/run/mDNSResponder"))'
];

test("the read-only profile has the rules in order, with the roots as literal paths", () => {
  assert.equal(
    profileText(policy(), { userTmp: USER_TMP }),
    [
      "(version 1)",
      "(allow default)",
      "(deny network*)",
      "(deny file-write*)",
      '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))',
      '(deny file-read-data file-read-xattr (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "/private/var/folders/xx/yy"))',
      '(allow file-read* file-read-data file-read-xattr (subpath "/Users/me/my proj"))',
      '(deny file-read-data file-read-xattr file-write* (subpath "/Users/me/.antigravity-companion") (subpath "/Users/me/.gemini"))',
      `(allow file-read* file-read-data file-read-xattr (subpath "${RUN}/files") (subpath "${RUN}/scratch"))`,
      `(allow file-write* (subpath "${RUN}/scratch"))`,
      ...TAIL,
      ""
    ].join("\n")
  );
});

test("rule 3 (the deny of reads under /Users, /Volumes and the temp folders, and the allow for the read roots) is only in an untrusted profile", () => {
  const rule3 = (text) => text.split("\n").filter((line) => line.startsWith("(deny file-read-data file-read-xattr (subpath \"/Users\")") || line === '(allow file-read* file-read-data file-read-xattr (subpath "/Users/me/my proj"))');
  const untrusted = profileText(policy(), { userTmp: USER_TMP, untrusted: true });
  assert.equal(rule3(untrusted).length, 2);
  assert.equal(profileText(policy(), { userTmp: USER_TMP }), untrusted, "untrusted is the default");
  const trusted = profileText(policy(), { userTmp: USER_TMP, untrusted: false });
  assert.deepEqual(rule3(trusted), []);
  assert.deepEqual(trusted.split("\n"), untrusted.split("\n").filter((line) => !rule3(untrusted).includes(line)), "nothing else differs");
  assert.ok(trusted.includes("(deny file-read-data file-read-xattr file-write* (subpath \"/Users/me/.antigravity-companion\""), "the hidden folders stay closed");
});

test("an untrusted profile opens only the rm file of Claude Code's guard on PATH, for reads, before the hidden folders close", () => {
  const guard = "/Users/me/.claude/rm-guard/0a1b";
  const env = { PATH: `${guard}:/Users/me/.local/bin:/Users/me/.claude/rm-guard:${guard}/sub:rm-guard/x:${guard}:/bin` };
  const without = profileText(policy(), { userTmp: USER_TMP }).split("\n");
  const lines = profileText(policy({ env }), { userTmp: USER_TMP }).split("\n");
  assert.deepEqual(lines, without.toSpliced(7, 0, `(allow file-read-data (literal "${guard}/rm"))`));
  const trusted = { userTmp: USER_TMP, untrusted: false };
  assert.equal(profileText(policy({ env }), trusted), profileText(policy(), trusted), "a trusted run reads it already");
});

test("the workspace-write profile adds each write root to the write rule; the read rule has each read root, write roots included", () => {
  const text = profileText(policy({ readRoots: ["/Users/me/my proj", "/data/in", "/Users/me/out"], writeRoots: ["/Users/me/my proj", "/Users/me/out"] }), {
    userTmp: USER_TMP
  });
  const lines = text.split("\n");
  assert.equal(
    lines[4],
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/") (subpath "/Users/me/my proj") (subpath "/Users/me/out"))'
  );
  assert.equal(lines[6], '(allow file-read* file-read-data file-read-xattr (subpath "/Users/me/my proj") (subpath "/data/in") (subpath "/Users/me/out"))');
  assert.equal(lines[2], "(deny network*)");
  assert.deepEqual(lines.slice(-10, -1), TAIL);
});

test("with network on, the profile has no network deny, and ends with the DNS, trust and Unix socket lines", () => {
  const off = profileText(policy({ writeRoots: ["/w"] }), { userTmp: USER_TMP }).split("\n");
  const on = profileText(policy({ writeRoots: ["/w"] }), { userTmp: USER_TMP, network: true }).split("\n");
  assert.ok(!on.includes("(deny network*)"));
  assert.deepEqual(on.slice(-4, -1), NETWORK_LINES);
  assert.deepEqual(
    on.slice(0, -4),
    off.filter((line) => line !== "(deny network*)").slice(0, -1),
    "the other lines are the same"
  );
});

test("guarded paths: no write in them, and no rename of a folder above one that is inside a write root; both rules come after every allow of a write", () => {
  const roots = ["/w/proj", "/w/proj/sub/inner", "/x/out"];
  const guarded = ["/w/proj/.git", "/w/proj/sub/inner/.git", "/w/proj/.git/worktrees/wt", "/x/out/.aws", "/elsewhere/real-git"];
  const lines = profileText(policy({ readRoots: roots, writeRoots: roots, guarded }), { userTmp: USER_TMP }).split("\n");
  const deny = lines.indexOf(`(deny file-write* ${guarded.map((g) => `(subpath "${g}")`).join(" ")})`);
  assert.notEqual(deny, -1, "one deny rule with every guarded path");
  // Above a guarded path, and inside a write root: the write roots themselves, and the folders between a root and the path.
  const movable = ["/w/proj", "/w/proj/sub/inner", "/w/proj/sub", "/w/proj/.git/worktrees", "/w/proj/.git", "/x/out"];
  assert.equal(lines[deny + 1], `(deny file-write-unlink ${movable.map((dir) => `(literal "${dir}")`).join(" ")})`);
  assert.ok(!lines[deny + 1].includes('"/w"') && !lines[deny + 1].includes('"/elsewhere"') && !lines[deny + 1].includes('"/"'), "no folder outside the write roots: a command cannot rename it anyway");
  const lastAllow = lines.findLastIndex((line) => line.startsWith("(allow file-write*"));
  assert.ok(deny > lastAllow, "a later rule wins");
  assert.equal(lines[deny + 2], CONFIG_RULE);

  const none = profileText(policy({ readRoots: roots, writeRoots: roots }), { userTmp: USER_TMP });
  assert.ok(!none.includes("file-write-unlink"), "no guarded path, no rule");
  const far = profileText(policy({ readRoots: roots, writeRoots: roots, guarded: ["/elsewhere/real-git"] }), { userTmp: USER_TMP });
  assert.ok(far.includes('(deny file-write* (subpath "/elsewhere/real-git"))') && !far.includes("file-write-unlink"), "no folder to keep in place: no empty rule, which sandbox-exec would refuse");
});

test("rule order: a later rule wins, so each deny comes before the allow that opens a part of it, and the hidden folders close after the roots open", () => {
  const lines = profileText(policy({ readRoots: ["/r"], writeRoots: ["/w"] }), { userTmp: USER_TMP, network: true }).split("\n");
  const at = (start) => {
    const i = lines.findIndex((line) => line.startsWith(start));
    assert.notEqual(i, -1, start);
    return i;
  };
  const order = [
    "(allow default)",
    "(deny file-write*)",
    '(allow file-write* (literal "/dev/null")',
    '(deny file-read-data file-read-xattr (subpath "/Users")',
    '(allow file-read* file-read-data file-read-xattr (subpath "/r")',
    "(deny file-read-data file-read-xattr file-write* (subpath",
    `(allow file-read* file-read-data file-read-xattr (subpath "${RUN}/files")`,
    `(allow file-write* (subpath "${RUN}/scratch")`,
    "(deny file-write* (regex",
    "(deny mach-lookup)",
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo")',
    "(deny signal)",
    "(allow signal",
    "(deny job-creation)",
    '(allow mach-lookup (global-name "com.apple.dnssd.service")',
    "(deny network-outbound (remote unix-socket))",
    "(allow network-outbound (literal"
  ].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("the config-folder rule closes writes to an agy folder or .gemini, in any letter case, at any depth, and to no other name", () => {
  const source = /regex #"(.*)"\)\)$/.exec(CONFIG_RULE)[1];
  const closed = new RegExp(source);
  for (const name of [".agents", ".agent", "_agents", "_agent", ".gemini", ".GEMINI", ".Gemini", ".AGENTS", "_Agent"]) {
    for (const p of [`/w/${name}`, `/w/${name}/hooks.json`, `/w/deep/sub/${name}/config.json`]) assert.ok(closed.test(p), p);
  }
  for (const p of ["/w/gemini", "/w/.geminix", "/w/x.gemini", "/w/.gemini-old/x", "/w/agents", "/w/.agentsx", "/w/my.agents.txt"]) assert.ok(!closed.test(p), p);
});

test("shellQuote puts a value in single quotes and writes each ' inside it as '\\''", () => {
  assert.equal(shellQuote("plain"), "'plain'");
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
  assert.equal(shellQuote(""), "''");
  assert.equal(shellQuote(`a "b" $(c) \`d\`\n`), `'a "b" $(c) \`d\`\n'`);
});

test("the env -i list: PATH, LANG and TERM from the CLI's environment, the scratch folder as HOME, TMPDIR and the base of XDG_CACHE_HOME, and nothing else", () => {
  const env = commandEnv("/run/scratch", { PATH: "/a:/b", LANG: "en_US.UTF-8", TERM: "xterm", DATABASE_URL: "secret", HOME: "/Users/me", TMPDIR: "/t" }, "sam");
  assert.deepEqual(Object.entries(env), [
    ["PATH", "/a:/b"],
    ["HOME", "/run/scratch"],
    ["TMPDIR", "/run/scratch"],
    ["XDG_CACHE_HOME", "/run/scratch/.cache"],
    ["LANG", "en_US.UTF-8"],
    ["TERM", "xterm"],
    ["USER", "sam"],
    ["LOGNAME", "sam"],
    ["SHELL", "/bin/bash"]
  ]);
  assert.deepEqual(Object.entries(commandEnv("/s", {}, "sam")), [
    ["PATH", "/usr/bin:/bin:/usr/sbin:/sbin"],
    ["HOME", "/s"],
    ["TMPDIR", "/s"],
    ["XDG_CACHE_HOME", "/s/.cache"],
    ["USER", "sam"],
    ["LOGNAME", "sam"],
    ["SHELL", "/bin/bash"]
  ]);
  const trusted = commandEnv("/s", { PATH: "/a" }, "sam", "/Users/me");
  assert.deepEqual([trusted.HOME, trusted.TMPDIR, trusted.XDG_CACHE_HOME], ["/Users/me", "/s", "/s/.cache"], "a trusted run: HOME is the home folder passed in");
  assert.ok(commandEnv("/s").USER, "the user name comes from the system by default");
});

test("the wrapper: sandbox-exec, the profile, env -i -C with the project and the list, then dash, which runs the command in bash", () => {
  const dash = `/bin/dash -c ${shellQuote(CLEANUP_SCRIPT)} _`;
  assert.equal(CLEANUP_SCRIPT, `/bin/bash -c "$1"; s=$?; trap "" TERM; kill -TERM 0; exit $s`);
  assert.equal(
    wrapCommand("echo hi", { profile: "/state/runs/r1/control/profile.sb", project: "/Users/me/my proj", env: { PATH: "/usr/bin:/bin", HOME: "/s" } }),
    `/usr/bin/sandbox-exec -f '/state/runs/r1/control/profile.sb' /usr/bin/env -i -C '/Users/me/my proj' 'PATH=/usr/bin:/bin' 'HOME=/s' ${dash} 'echo hi'`
  );
});

test("the wrapper needs the project: without one, no command line is built", () => {
  for (const project of [undefined, null, "", 7]) {
    assert.throws(() => wrapCommand("echo hi", { profile: "/p.sb", project, env: { PATH: "/bin" } }), /the policy has no project/, String(project));
  }
});

const NASTY = [`it's`, `say "hi"`, "$(touch INJECTED)", "`touch INJECTED`", "two\nlines", "tab\there", "$HOME ${PATH} \\ ; & | > x #", "'", "''", "-C", "é中\u{1F600}"];

// A shell reads the wrapper, and a stand-in for sandbox-exec prints the words
// that it got. Each word must be the value as it went in.
test("wrapper quoting: a shell reads back every path, value and command as it went in", (t) => {
  const dir = tempDir(t);
  const show = path.join(dir, "show args.mjs");
  fs.writeFileSync(show, "process.stdout.write(JSON.stringify(process.argv.slice(2)));");
  for (const value of NASTY) {
    const profile = `/state/${value}/control/profile.sb`;
    const project = `/Users/me/${value}/proj ${value}`;
    const env = { PATH: `/bin:${value}`, HOME: `/scratch ${value}`, TMPDIR: value, LANG: value, TERM: value, USER: value, LOGNAME: value, SHELL: "/bin/bash" };
    const command = `echo ${value}\n${value}`;
    const wrapper = wrapCommand(command, { profile, project, env });
    assert.ok(wrapper.startsWith("/usr/bin/sandbox-exec -f '"));
    const standIn = `${shellQuote(process.execPath)} ${shellQuote(show)}${wrapper.slice("/usr/bin/sandbox-exec".length)}`;
    for (const shell of ["/bin/sh", "/bin/bash", "/bin/zsh"]) {
      const r = spawnSync(shell, ["-c", standIn], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, `${shell}: ${r.stderr}`);
      assert.deepEqual(
        JSON.parse(r.stdout),
        ["-f", profile, "/usr/bin/env", "-i", "-C", project, ...Object.entries(env).map(([k, v]) => `${k}=${v}`), "/bin/dash", "-c", CLEANUP_SCRIPT, "_", command],
        `${shell}: ${JSON.stringify(value)}`
      );
    }
  }
  assert.ok(!fs.existsSync(path.join(dir, "INJECTED")), "nothing in a value ran");
});

// The wrapper runs for real, with no sandbox: in the sandbox form, the part after the profile. It starts in another
// folder, as when agy does not apply the gate's Cwd. The cleanup signals the whole process group, so the command gets
// a group of its own.
const runWrapped = (wrapper, cwd, options = {}) => {
  const prefix = /^\/usr\/bin\/sandbox-exec -f '[^']*' /.exec(wrapper)?.[0] ?? "";
  return spawnSync("/bin/sh", ["-c", `exec ${wrapper.slice(prefix.length)}`], { cwd, detached: true, encoding: "utf8", timeout: 20_000, ...options });
};

test("env -C starts the command in the project, from any folder and for any project name, and the exit code and output come back, with none of the caller's variables", (t) => {
  const dir = tempDir(t);
  const elsewhere = path.join(dir, "elsewhere");
  fs.mkdirSync(elsewhere);
  for (const value of NASTY.filter((v) => !v.includes("\n"))) {
    const project = path.join(dir, `proj ${value}`);
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "here.txt"), "relative-ok\n");
    const wrapper = wrapCommand('pwd -P; cat ./here.txt; echo "$CALLER_VAR"; exit 3', { project, profile: "/unused/profile.sb", env: { PATH: "/usr/bin:/bin", HOME: dir } });
    const r = runWrapped(wrapper, elsewhere, { env: { ...process.env, CALLER_VAR: "kept" } });
    assert.equal(r.status, 3, `${JSON.stringify(value)}: ${r.stderr}`);
    assert.equal(r.stdout, `${project}\nrelative-ok\n\n`, JSON.stringify(value));
    assert.equal(r.stderr, "", JSON.stringify(value));
  }
});

test("a background process ends when its command ends, also when the command replaced its bash with exec, and the exit code comes back", (t) => {
  const dir = tempDir(t);
  for (const [command, code] of [["(sleep 311 &); sleep 312 & echo x; exit 4", 4], ["sleep 313 & exec /bin/sh -c 'exit 5'", 5]]) {
    // No pipes: a process left behind would hold them open, and the run would wait for it.
    const r = runWrapped(wrapCommand(command, { project: dir, profile: "/unused/profile.sb", env: { PATH: "/usr/bin:/bin", HOME: dir } }), dir, { stdio: "ignore" });
    assert.equal(r.status, code, `${command}: ${r.stderr}`);
    const group = () => spawnSync("/bin/ps", ["-o", "pid=,command=", "-g", String(r.pid)], { encoding: "utf8" }).stdout.trim();
    let left = group();
    for (let i = 0; i < 15 && left; i++) {
      spawnSync("/bin/sleep", ["0.1"]);
      left = group();
    }
    if (left) process.kill(-r.pid, "SIGKILL");
    assert.equal(left, "", command);
  }
});
