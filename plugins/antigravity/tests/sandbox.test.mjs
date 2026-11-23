import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { TRAP_LINE, commandEnv, profileText, shellQuote, wrapCommand } from "../scripts/lib/sandbox.mjs";
import { tempDir } from "./helpers.mjs";

const RUN = "/Users/me/.antigravity-companion/runs/r1";
const policy = (fields = {}) => ({
  readRoots: ["/Users/me/my proj"],
  writeRoots: [],
  hidden: ["/Users/me/.antigravity-companion", "/Users/me/.gemini"],
  files: `${RUN}/files`,
  scratch: `${RUN}/scratch`,
  ...fields
});
const USER_TMP = "/private/var/folders/xx/yy";

const AGENTS_RULE = String.raw`(deny file-write* (regex #"/(\.[Aa][Gg][Ee][Nn][Tt][Ss]?|_[Aa][Gg][Ee][Nn][Tt][Ss]?)(/|$)"))`;
const TAIL = [
  AGENTS_RULE,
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
  '(allow mach-lookup (global-name "com.apple.dnssd.service") (global-name "com.apple.SystemConfiguration.configd") (global-name "com.apple.SystemConfiguration.DNSConfiguration") (global-name "com.apple.trustd.agent") (global-name "com.apple.TrustEvaluationAgent"))',
  "(deny network-outbound (remote unix-socket))",
  '(allow network-outbound (literal "/private/var/run/mDNSResponder"))'
];

test("the read-only profile is the design's text, with the roots as literal paths", () => {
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

test("the workspace-write profile adds each write root to the write rule and to the read rule, once", () => {
  const text = profileText(policy({ readRoots: ["/Users/me/my proj", "/data/in"], writeRoots: ["/Users/me/my proj", "/Users/me/out"] }), {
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

test("shellQuote puts a value in single quotes and writes each ' inside it as '\\''", () => {
  assert.equal(shellQuote("plain"), "'plain'");
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
  assert.equal(shellQuote(""), "''");
  assert.equal(shellQuote(`a "b" $(c) \`d\`\n`), `'a "b" $(c) \`d\`\n'`);
});

test("the env -i list: PATH, LANG and TERM from the CLI's environment, the scratch folder as HOME and TMPDIR, and nothing else", () => {
  const env = commandEnv("/run/scratch", { PATH: "/a:/b", LANG: "en_US.UTF-8", TERM: "xterm", DATABASE_URL: "secret", HOME: "/Users/me", TMPDIR: "/t" }, "sam");
  assert.deepEqual(Object.entries(env), [
    ["PATH", "/a:/b"],
    ["HOME", "/run/scratch"],
    ["TMPDIR", "/run/scratch"],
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
    ["USER", "sam"],
    ["LOGNAME", "sam"],
    ["SHELL", "/bin/bash"]
  ]);
  assert.ok(commandEnv("/s").USER, "the user name comes from the system by default");
});

test("the wrapper is sandbox-exec, the profile, env -i -C with the project and the list, and bash -c with the trap line before the command", () => {
  assert.equal(TRAP_LINE, `trap 'trap "" TERM; kill -TERM 0' EXIT`);
  assert.equal(
    wrapCommand("echo hi", { profile: "/state/runs/r1/control/profile.sb", project: "/Users/me/my proj", env: { PATH: "/usr/bin:/bin", HOME: "/s" } }),
    `/usr/bin/sandbox-exec -f '/state/runs/r1/control/profile.sb' /usr/bin/env -i -C '/Users/me/my proj' 'PATH=/usr/bin:/bin' 'HOME=/s' /bin/bash -c 'trap '\\''trap "" TERM; kill -TERM 0'\\'' EXIT\necho hi'`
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
        ["-f", profile, "/usr/bin/env", "-i", "-C", project, ...Object.entries(env).map(([k, v]) => `${k}=${v}`), "/bin/bash", "-c", `${TRAP_LINE}\n${command}`],
        `${shell}: ${JSON.stringify(value)}`
      );
    }
  }
  assert.ok(!fs.existsSync(path.join(dir, "INJECTED")), "nothing in a value ran");
});

// The part of the wrapper after the profile runs for real, with no sandbox:
// env -i -C, the variables, bash -c, the trap line and the command. It starts
// in another folder, as when agy does not apply the gate's Cwd. The trap
// signals the whole process group, so the command gets a group of its own.
test("env -C starts the command in the project, from any folder and for any project name, and the exit code and output come back", (t) => {
  const dir = tempDir(t);
  const elsewhere = path.join(dir, "elsewhere");
  fs.mkdirSync(elsewhere);
  for (const value of NASTY.filter((v) => !v.includes("\n"))) {
    const project = path.join(dir, `proj ${value}`);
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "here.txt"), "relative-ok\n");
    const profile = "/unused/profile.sb";
    const wrapper = wrapCommand("pwd -P; cat ./here.txt; exit 3", { profile, project, env: { PATH: "/usr/bin:/bin", HOME: dir } });
    const prefix = `/usr/bin/sandbox-exec -f ${shellQuote(profile)} `;
    assert.ok(wrapper.startsWith(`${prefix}/usr/bin/env -i -C ${shellQuote(project)} `), JSON.stringify(value));
    const r = spawnSync("/bin/sh", ["-c", `exec ${wrapper.slice(prefix.length)}`], { cwd: elsewhere, detached: true, encoding: "utf8" });
    assert.equal(r.status, 3, `${JSON.stringify(value)}: ${r.stderr}`);
    assert.equal(r.stdout, `${project}\nrelative-ok\n`, JSON.stringify(value));
    assert.equal(r.stderr, "", JSON.stringify(value));
  }
});

// ---- danger-full-access ----

test("danger-full-access: the command line is env -C with the project and bash -c with the trap line, with no sandbox-exec and no env -i", () => {
  const policy = { mode: "danger-full-access", project: "/Users/me/my proj", profile: null, env: null };
  assert.equal(wrapCommand("echo hi", policy), `/usr/bin/env -C '/Users/me/my proj' /bin/bash -c 'trap '\\''trap "" TERM; kill -TERM 0'\\'' EXIT\necho hi'`);
  assert.throws(() => wrapCommand("echo hi", { ...policy, project: "" }), /the policy has no project/);
  for (const mode of ["read-only", "workspace-write", undefined, "Danger-Full-Access"]) {
    assert.ok(wrapCommand("x", { mode, project: "/p", profile: "/p.sb", env: {} }).startsWith("/usr/bin/sandbox-exec -f '/p.sb' "), `${mode}: the sandbox wrapper`);
  }
});

test("danger-full-access: the command starts in the project from any folder, keeps the caller's variables, and its exit code and output come back", (t) => {
  const dir = tempDir(t);
  const elsewhere = path.join(dir, "elsewhere");
  fs.mkdirSync(elsewhere);
  for (const value of NASTY.filter((v) => !v.includes("\n"))) {
    const project = path.join(dir, `proj ${value}`);
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "here.txt"), "relative-ok\n");
    const command = `pwd -P; cat ./here.txt; echo "$CALLER_VAR"; echo ${shellQuote(value)}; exit 3`;
    const wrapper = wrapCommand(command, { mode: "danger-full-access", project });
    const r = spawnSync("/bin/sh", ["-c", `exec ${wrapper}`], { cwd: elsewhere, detached: true, env: { ...process.env, CALLER_VAR: "kept" }, encoding: "utf8" });
    assert.equal(r.status, 3, `${JSON.stringify(value)}: ${r.stderr}`);
    assert.equal(r.stdout, `${project}\nrelative-ok\nkept\n${value}\n`, JSON.stringify(value));
  }
});
