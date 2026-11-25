import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findAgyConfig, findFolders, policyFor, realPath, refuseAgyConfig, resolveAccess, settingsFor, userTempRoot } from "../scripts/lib/policy.mjs";
import { CLEANUP_SCRIPT, MODES, profileText, wrapCommand } from "../scripts/lib/sandbox.mjs";
import { decide } from "../scripts/tool-gate.mjs";
import { isUsage, makeDirs, tempDir } from "./helpers.mjs";

// A base folder with a project, a home folder, a state root and a plugin root.
function setup(t) {
  const base = tempDir(t);
  const [project, home, stateRoot, pluginRoot, other] = makeDirs(base, "proj", "home", "state", "plugin", "other dir");
  const where = { cwd: base, home, stateRoot, pluginRoot, node: "/opt/node/bin/node", userTmp: "/private/var/folders/xx/yy" };
  return { base, project, home, stateRoot, pluginRoot, other, where };
}

// The options that parseArgs gives for `exec` with no flags, plus `fields`.
const execOptions = (fields = {}) => ({ project: null, mode: "read-only", addDirs: [], readRoots: [], ...fields });
// Steps 2 and 5 of the CLI: the folders of the flags, then the checks.
const resolve = (options, where) => resolveAccess(findFolders(options, where.cwd), where);

test("read-only: the project is the only read root, and nothing is a write root", (t) => {
  const { project, where, stateRoot, home } = setup(t);
  assert.deepEqual(resolve(execOptions({ project }), where), {
    mode: "read-only",
    project,
    readRoots: [project],
    writeRoots: [],
    hidden: [stateRoot, path.join(home, ".gemini")],
    guarded: []
  });
});

test("the project defaults to the current folder, and a relative path starts there", (t) => {
  const { base, project, other, where } = setup(t);
  assert.equal(resolve(execOptions(), { ...where, cwd: project }).project, project);
  const access = resolve(execOptions({ project: "proj", readRoots: ["other dir", "proj"] }), where);
  assert.equal(access.project, project);
  assert.deepEqual(access.readRoots, [project, other], "each root once");
  assert.equal(base, path.dirname(project));
});

test("workspace-write: the project and each --add-dir are write roots, and a --read-root stays read-only", (t) => {
  const { base, project, other, where } = setup(t);
  const [extra] = makeDirs(base, "extra");
  const access = resolve(execOptions({ project, mode: "workspace-write", addDirs: [other, project], readRoots: [extra] }), where);
  assert.deepEqual(access.writeRoots, [project, other]);
  assert.deepEqual(access.readRoots, [project, extra, other], "every write root is a read root too");
});

test("a root is its real path: a symlink is resolved, and the letter case is the one on disk", (t) => {
  const { base, project, where } = setup(t);
  fs.symlinkSync(project, path.join(base, "link"));
  assert.equal(resolve(execOptions({ project: path.join(base, "link") }), where).project, project);
  const upper = path.join(base, "PROJ");
  if (fs.existsSync(upper)) assert.equal(resolve(execOptions({ project: upper }), where).project, project);
});

test("a folder that is missing, or is a file, is a usage error", (t) => {
  const { base, project, where } = setup(t);
  fs.writeFileSync(path.join(base, "file.txt"), "x");
  assert.throws(() => resolve(execOptions({ project: path.join(base, "none") }), where), isUsage(/-C folder not found/));
  assert.throws(() => resolve(execOptions({ project: path.join(base, "file.txt") }), where), isUsage(/not a folder/));
  assert.throws(() => resolve(execOptions({ project, readRoots: ["none"] }), where), isUsage(/--read-root folder not found/));
  assert.throws(
    () => resolve(execOptions({ project, mode: "workspace-write", addDirs: ["none"] }), where),
    isUsage(/--add-dir folder not found/)
  );
});

test('a path with ", \\, (, ) or a control character is refused, in a root and in each path that goes into the profile, in both modes', (t) => {
  const { base, project, where } = setup(t);
  for (const mode of MODES) {
    for (const name of ['a"b', "a\\b", "a(b", "a)b", "a\nb", "a\tb", "a\x7fb"]) {
      const [dir] = makeDirs(base, name);
      assert.throws(() => resolve(execOptions({ mode, project: dir }), where), isUsage(/character/), `${mode} ${JSON.stringify(name)}`);
      assert.throws(() => resolve(execOptions({ mode, project, readRoots: [dir] }), where), isUsage(/character/), `${mode} ${JSON.stringify(name)}`);
      if (mode !== "read-only") assert.throws(() => resolve(execOptions({ mode, project, addDirs: [dir] }), where), isUsage(/character/), `${mode} ${JSON.stringify(name)}`);
    }
    const [bad] = makeDirs(base, "bad(x");
    for (const key of ["home", "stateRoot", "stateRootAsWritten", "userTmp"]) {
      assert.throws(() => resolve(execOptions({ mode, project }), { ...where, [key]: bad }), isUsage(/character/), `${mode} ${key}`);
    }
    // The Node binary and the plugin root go only into the hook command, in single quotes: no profile, no rule.
    for (const key of ["pluginRoot", "node"]) assert.equal(resolve(execOptions({ mode, project }), { ...where, [key]: bad }).project, project, `${mode} ${key}`);
    const [badGemini] = makeDirs(base, "real gemini (x)");
    const [home2] = makeDirs(base, `home-${mode}`);
    fs.symlinkSync(badGemini, path.join(home2, ".gemini"));
    assert.throws(() => resolve(execOptions({ mode, project }), { ...where, home: home2 }), isUsage(/character/), `${mode}: the real path of ~/.gemini`);
  }
  const [fine] = makeDirs(base, "it's a $(dir) `x` [y] {z}".replace(/[()]/g, ""));
  assert.equal(resolve(execOptions({ project: fine }), where).project, fine, "quotes, spaces, $ and backticks are fine");
});

test("a write root may not be, hold, or be inside the state root, the plugin root or ~/.gemini", (t) => {
  const { base, project, home, stateRoot, pluginRoot, where } = setup(t);
  const [gemini, inState, inPlugin, inGemini] = makeDirs(base, "home/.gemini", "state/runs", "plugin/scripts", "home/.gemini/x");
  const write = (dir, extra = {}) => () => resolve(execOptions({ project: dir, mode: "workspace-write", ...extra }), where);
  for (const dir of [stateRoot, pluginRoot, gemini, inState, inPlugin, inGemini, home, base]) {
    assert.throws(write(dir), isUsage(/protected path/), dir);
  }
  assert.throws(write(project, { addDirs: [home] }), isUsage(/protected path/), "an --add-dir too");
  assert.deepEqual(write(project)().writeRoots, [project]);
});

test("a symlinked state root is hidden and protected by its real path and by its own path", (t) => {
  const { base, project, home, where } = setup(t);
  // The link is in a folder of its own, apart from home: a write root that holds home is refused for ~/.gemini anyway.
  const [real, holder] = makeDirs(base, "real-state", "holder");
  const link = path.join(holder, ".antigravity-companion");
  fs.symlinkSync(real, link);
  const linked = { ...where, stateRoot: real, stateRootAsWritten: link };
  assert.deepEqual(resolve(execOptions({ project }), linked).hidden, [real, link, path.join(home, ".gemini")]);
  assert.deepEqual(resolve(execOptions({ project }), where).hidden, [where.stateRoot, path.join(home, ".gemini")], "a plain state root is named once");
  // A write root that holds the link could point it at a folder that the job filled, for the next call.
  assert.throws(() => resolve(execOptions({ project: holder, mode: "workspace-write" }), linked), isUsage(/protected path .*\.antigravity-companion/));
  const policy = policyFor(resolve(execOptions({ project: holder }), linked), path.join(real, "runs", "r1"));
  assert.equal(decide({ name: "list_dir", args: { DirectoryPath: holder } }, policy).decision, "deny");
  assert.ok(profileText(policy, { userTmp: "/private/var/folders/xx/yy" }).includes(`(subpath "${link}")`), "the profile denies writes to the link");
});

test("a read root may hold the state root and ~/.gemini; a symlinked ~/.gemini is hidden and protected by its real path and by its own path", (t) => {
  const { base, project, home, stateRoot, where } = setup(t);
  const [real] = makeDirs(base, "elsewhere");
  fs.symlinkSync(real, path.join(home, ".gemini"));
  const access = resolve(execOptions({ project, readRoots: [base] }), where);
  assert.deepEqual(access.readRoots, [project, base]);
  assert.deepEqual(access.hidden, [stateRoot, real, path.join(home, ".gemini")]);
  // A write root that holds the link could replace it, and so ~/.gemini/config for the next run.
  assert.throws(() => resolve(execOptions({ project: home, mode: "workspace-write" }), where), isUsage(/protected path .*\.gemini/));
  // A listing tool on a root that holds the link would list the real folder.
  const policy = policyFor(resolve(execOptions({ project: home }), where), path.join(stateRoot, "runs", "r1"));
  assert.equal(decide({ name: "list_dir", args: { DirectoryPath: home } }, policy).decision, "deny");
  assert.ok(profileText(policy, { userTmp: "/private/var/folders/xx/yy" }).includes(`(subpath "${path.join(home, ".gemini")}")`), "the profile denies writes to the link");
});

test("the policy has the fields of the contract, with the run's paths", (t) => {
  const { project, where } = setup(t);
  const policy = policyFor(resolve(execOptions({ project }), where), "/state/runs/r1", { search: true, env: { PATH: "/bin" } });
  assert.deepEqual(Object.keys(policy), ["mode", "project", "readRoots", "writeRoots", "hidden", "guarded", "files", "scratch", "profile", "env", "search", "log"]);
  assert.equal(policy.files, "/state/runs/r1/files");
  assert.equal(policy.scratch, "/state/runs/r1/scratch");
  assert.equal(policy.profile, "/state/runs/r1/control/profile.sb");
  assert.equal(policy.log, "/state/runs/r1/control/gate.log");
  assert.equal(policy.search, true);
  const byDefault = policyFor(resolve(execOptions({ project }), where), "/state/runs/r1");
  assert.equal(byDefault.search, false);
  assert.equal(byDefault.env.HOME, "/state/runs/r1/scratch", "no home given: an untrusted run");
  assert.equal(byDefault.env.XDG_CACHE_HOME, "/state/runs/r1/scratch/.cache");
  const trusted = policyFor(resolve(execOptions({ project }), where), "/state/runs/r1", { home: "/Users/me" });
  assert.deepEqual([trusted.env.HOME, trusted.env.TMPDIR, trusted.env.XDG_CACHE_HOME], ["/Users/me", "/state/runs/r1/scratch", "/state/runs/r1/scratch/.cache"]);
});

test("guarded paths: each write root's .git, .codex and .aws that exists, by its real path, only at the top of a write root; none in read-only", (t) => {
  const { base, project, other, where } = setup(t);
  const [extra] = makeDirs(base, "extra");
  const guarded = (options) => resolve(execOptions(options), where).guarded;
  const write = { project, mode: "workspace-write", addDirs: [other, extra] };
  assert.deepEqual(guarded(write), [], "nothing by those names: a job may run git init");

  makeDirs(project, ".git/worktrees/wt", ".codex", "sub/.git", "sub/.aws");
  fs.writeFileSync(path.join(project, ".aws"), "a file by that name counts too");
  fs.writeFileSync(path.join(project, ".gitignore"), "");
  const top = [path.join(project, ".git"), path.join(project, ".codex"), path.join(project, ".aws")];
  assert.deepEqual(guarded(write), top, "only at the top of a write root");
  assert.deepEqual(guarded({ project }), [], "read-only has no write root");
  assert.deepEqual(guarded({ project: extra, mode: "workspace-write" }), [], "the project is not a root of this call");
  assert.deepEqual(policyFor(resolve(execOptions(write), where), "/r").guarded, top);
  if (fs.existsSync(path.join(base, "EXTRA"))) {
    makeDirs(extra, ".Codex");
    assert.deepEqual(guarded(write), [...top, path.join(extra, ".Codex")], "by its name on disk");
  }
});

test("guarded paths: a .git pointer file guards the place that it names, and each symlink on the way; a relative path starts at the write root", (t) => {
  const { base, project, other, where } = setup(t);
  const write = { project, mode: "workspace-write", addDirs: [other] };
  const [gitDir] = makeDirs(project, ".git/worktrees/wt");
  // What the pointer in `other` adds after the project's .git.
  const pointer = (text) => {
    fs.writeFileSync(path.join(other, ".git"), text);
    return resolve(execOptions(write), where).guarded.slice(1);
  };
  assert.deepEqual(pointer(`gitdir: ${gitDir}\n`), [path.join(other, ".git"), gitDir]);
  assert.deepEqual(pointer("gitdir: ../proj/.git/worktrees/wt\n"), [path.join(other, ".git"), gitDir], "a relative pointer starts at the root");
  if (fs.existsSync(path.join(base, "PROJ"))) assert.deepEqual(pointer("gitdir:   ../PROJ/.git/./worktrees//wt  \n"), [path.join(other, ".git"), gitDir], "by the name on disk");
  const [outside] = makeDirs(base, "outside/gitdir");
  for (const text of [`gitdir: ${outside}\n`, `gitdir: ${path.join(base, "outside", "none")}\n`, "gitdir: \n", "not a pointer\n", ""]) {
    assert.deepEqual(pointer(text), [path.join(other, ".git")], `${JSON.stringify(text)}: only the file. A place outside the write roots cannot be written`);
  }
  // A long file is read whole.
  assert.deepEqual(pointer(`gitdir: ${gitDir}${" ".repeat(5000)}\n`), [path.join(other, ".git"), gitDir]);

  // A symlink on the way to the git folder is guarded too, and `..` is resolved after it, as the file system does.
  const [store] = makeDirs(project, "deep/store/gitdir");
  fs.symlinkSync(path.join(project, "deep", "store"), path.join(other, "link"));
  assert.deepEqual(pointer("gitdir: link/gitdir\n"), [path.join(other, ".git"), path.join(other, "link"), store]);
  assert.deepEqual(pointer("gitdir: link/../store/gitdir\n"), [path.join(other, ".git"), path.join(other, "link"), store], "`link/..` is the folder above the link's target, not the root");

  // A chain of two links: a job that replaced either would give the repository another git folder.
  fs.symlinkSync("link", path.join(other, "link2"));
  assert.deepEqual(pointer("gitdir: link2/gitdir\n"), [path.join(other, ".git"), path.join(other, "link2"), path.join(other, "link"), store]);
  // A link whose target is a path with a link in it.
  fs.symlinkSync(path.join(other, "link", "gitdir"), path.join(project, "via"));
  assert.deepEqual(pointer(`gitdir: ${path.join(project, "via")}\n`), [path.join(other, ".git"), path.join(project, "via"), path.join(other, "link"), store]);

  // A dangling link that leads out of the write roots: the link stays read-only, and nothing more is guarded.
  fs.symlinkSync(path.join(base, "nowhere"), path.join(other, "dangling"));
  assert.deepEqual(pointer("gitdir: dangling/gitdir\n"), [path.join(other, ".git"), path.join(other, "dangling")]);
});

test("guarded paths: a walk that stops at a missing part inside a write root, or a .git file that cannot be read, is a usage error", (t) => {
  const { base, project, other, where } = setup(t);
  const write = { project, mode: "workspace-write", addDirs: [other] };
  const guarded = () => resolve(execOptions(write), where).guarded;
  for (const text of [`gitdir: ${path.join(project, "not-there")}\n`, "gitdir: not-there/x\n", `gitdir: ${path.join(project, "a-file", "x")}\n`, "gitdir: .\ngitdir: .\n"]) {
    fs.writeFileSync(path.join(project, "a-file"), "");
    fs.writeFileSync(path.join(other, ".git"), text);
    assert.throws(guarded, isUsage(/does not exist or cannot be looked up\. A job could make it/), JSON.stringify(text));
  }
  fs.rmSync(path.join(other, ".git"));
  // A .git link that dangles inside a write root, and one that dangles outside them.
  fs.symlinkSync(path.join(project, "later"), path.join(other, ".git"));
  assert.throws(guarded, isUsage(/later, which does not exist/));
  fs.rmSync(path.join(other, ".git"));
  fs.symlinkSync(path.join(base, "nowhere"), path.join(other, ".git"));
  assert.deepEqual(guarded(), [path.join(other, ".git")]);
  fs.rmSync(path.join(other, ".git"));
  // A .git link that dangles into a missing folder inside a write root, through another link.
  fs.symlinkSync(path.join(project, "gone"), path.join(other, "to-gone"));
  fs.symlinkSync("to-gone/x", path.join(other, ".aws"));
  assert.throws(guarded, isUsage(/gone, which does not exist/), "the walk runs for .aws too");
  fs.rmSync(path.join(other, ".aws"));

  if (process.getuid() !== 0) {
    fs.writeFileSync(path.join(other, ".git"), "gitdir: /x\n");
    fs.chmodSync(path.join(other, ".git"), 0o000);
    try {
      assert.throws(guarded, isUsage(/The \.git file .* cannot be read \(EACCES\)/));
    } finally {
      fs.chmodSync(path.join(other, ".git"), 0o600);
    }
  }
});

test("guarded paths: a .git link, also to a link, guards each link and the place; a link loop guards its links and ends", (t) => {
  const { base, project, other, where } = setup(t);
  const [extra] = makeDirs(base, "extra");
  const write = { project, mode: "workspace-write", addDirs: [other, extra] };
  const guarded = () => resolve(execOptions(write), where).guarded;
  // A link to a link to a folder in a write root.
  const [real] = makeDirs(project, "real-git");
  fs.symlinkSync(real, path.join(other, "hop"));
  fs.symlinkSync(path.join(other, "hop"), path.join(extra, ".git"));
  assert.deepEqual(guarded(), [path.join(extra, ".git"), path.join(other, "hop"), real]);
  // A link to a folder outside the write roots: only the link.
  fs.rmSync(path.join(extra, ".git"));
  const [far] = makeDirs(base, "elsewhere/real-git");
  fs.symlinkSync(far, path.join(extra, ".git"));
  assert.deepEqual(guarded(), [path.join(extra, ".git")], "the target is outside the write roots");
  // A link to a pointer file is read as one.
  fs.rmSync(path.join(extra, ".git"));
  const [gitDir] = makeDirs(project, "gitdirs/wt");
  fs.writeFileSync(path.join(project, "pointer-file"), `gitdir: ${gitDir}\n`);
  fs.symlinkSync(path.join(project, "pointer-file"), path.join(extra, ".git"));
  assert.deepEqual(guarded(), [path.join(extra, ".git"), path.join(project, "pointer-file"), gitDir]);
  // A loop.
  fs.rmSync(path.join(extra, ".git"));
  fs.symlinkSync("loop-b", path.join(extra, "loop-a"));
  fs.symlinkSync("loop-a", path.join(extra, "loop-b"));
  fs.symlinkSync("loop-a", path.join(extra, ".git"));
  assert.deepEqual(guarded(), [path.join(extra, ".git"), path.join(extra, "loop-a"), path.join(extra, "loop-b")]);
});

test("guarded paths: a .git file is a pointer only when its text starts with gitdir:, as git reads it", (t) => {
  const { project, where } = setup(t);
  fs.writeFileSync(path.join(project, ".git"), "  gitdir: not-there\n");
  assert.deepEqual(resolve(execOptions({ project, mode: "workspace-write" }), where).guarded, [path.join(project, ".git")], "not a pointer: nothing is followed, so no exit 2");
});

test("guarded paths: a link on the way is guarded by the name that the pointer gives and by its name on disk", (t) => {
  const { project, other, where } = setup(t);
  const [store] = makeDirs(project, "store/gitdir");
  fs.symlinkSync(path.join(project, "store"), path.join(other, "link"));
  if (!fs.existsSync(path.join(other, "LINK"))) return t.skip("this volume keeps letter cases apart");
  fs.writeFileSync(path.join(other, ".git"), "gitdir: LINK/gitdir\n");
  assert.deepEqual(resolve(execOptions({ project, mode: "workspace-write", addDirs: [other] }), where).guarded, [path.join(other, ".git"), path.join(other, "LINK"), path.join(other, "link"), store]);
  return undefined;
});

test("guarded paths: a walk that cannot look up a part on the way, inside a write root, is a usage error", { skip: process.getuid() === 0 }, (t) => {
  const { project, other, where } = setup(t);
  makeDirs(project, "locked/sub/gitdir");
  const locked = path.join(project, "locked");
  fs.writeFileSync(path.join(other, ".git"), `gitdir: ${path.join(locked, "sub", "gitdir")}\n`);
  fs.chmodSync(locked, 0o000);
  try {
    assert.throws(() => resolve(execOptions({ project, mode: "workspace-write", addDirs: [other] }), where), isUsage(/locked\/sub, which does not exist or cannot be looked up/));
  } finally {
    fs.chmodSync(locked, 0o700);
  }
});

test("guarded paths: a path that holds a write root counts, and one outside every write root does not", (t) => {
  const { base, project, where } = setup(t);
  const [outer, nested] = makeDirs(base, "outer", "outer/nested");
  const write = { project, mode: "workspace-write", addDirs: [nested] };
  fs.writeFileSync(path.join(project, ".git"), `gitdir: ${outer}\n`);
  assert.deepEqual(resolve(execOptions(write), where).guarded, [path.join(project, ".git"), outer], "the guard wins: the write root inside it takes no writes");
  fs.writeFileSync(path.join(project, ".git"), `gitdir: ${makeDirs(base, "apart")[0]}\n`);
  assert.deepEqual(resolve(execOptions(write), where).guarded, [path.join(project, ".git")]);
});

test("guarded paths go into the profile, so a guarded path with a refused character stops the call", (t) => {
  const { project, other, where } = setup(t);
  fs.writeFileSync(path.join(other, ".git"), `gitdir: ${makeDirs(project, "odd (dir)")[0]}\n`);
  assert.throws(() => resolve(execOptions({ project, mode: "workspace-write", addDirs: [other] }), where), isUsage(/character that the sandbox profile cannot hold/));
});

test("--settings for each mode: one command rule that is the whole wrapper prefix, one write_file rule per write root, mcp(*), and deny rules for the guarded paths and the five config folders of each write root", (t) => {
  const policy = (fields) => ({ project: "/a/my proj", profile: "/state/runs/r1/control/profile.sb", env: { PATH: "/usr/bin:/bin", HOME: "/s" }, writeRoots: [], guarded: [], ...fields });
  // The rule names this turn's profile, folder and variables: a command with another profile, or with none, does not match it.
  const rule = `command(/usr/bin/sandbox-exec -f '/state/runs/r1/control/profile.sb' /usr/bin/env -i -C '/a/my proj' 'PATH=/usr/bin:/bin' 'HOME=/s' /bin/dash -c '${CLEANUP_SCRIPT}' _)`;
  assert.deepEqual(settingsFor(policy({ mode: "read-only" })), { agentMode: "", permissions: { allow: [rule, "mcp(*)"] } }, "read-only has nothing to deny: no write rule");
  const names = [".agents", ".agent", "_agents", "_agent", ".gemini"];
  assert.deepEqual(settingsFor(policy({ mode: "workspace-write", writeRoots: ["/a/my proj", "/b"], guarded: ["/a/my proj/.git", "/b/.aws"] })), {
    agentMode: "",
    permissions: {
      allow: [rule, "write_file(/a/my proj)", "write_file(/b)", "mcp(*)"],
      // For the case that the gate gives no answer: agy's own check then keeps write_file out of these.
      deny: ["write_file(/a/my proj/.git)", "write_file(/b/.aws)", ...["/a/my proj", "/b"].flatMap((root) => names.map((name) => `write_file(${root}/${name})`))]
    }
  });
  // The rule is the wrapper of the gate, without the command.
  const read = policy({ mode: "read-only" });
  assert.equal(wrapCommand("echo hi", read), `${rule.slice("command(".length, -1)} 'echo hi'`);
  assert.ok(!settingsFor(read).permissions.allow.includes("command(/usr/bin/sandbox-exec)"), "no rule for sandbox-exec with any profile");

  // A config folder that exists goes in by its name on disk: agy matches a rule only in that letter case.
  const root = tempDir(t);
  makeDirs(root, ".Gemini", ".AGENTS");
  const deny = settingsFor(policy({ mode: "workspace-write", writeRoots: [root] })).permissions.deny;
  if (fs.existsSync(path.join(root, ".gemini"))) {
    assert.deepEqual(deny, [".AGENTS", ".agent", "_agents", "_agent", ".Gemini"].map((name) => `write_file(${root}/${name})`));
  }
});

test("a variable with a character that the command rule cannot hold is a usage error in both modes", (t) => {
  const { project, where } = setup(t);
  const access = (mode) => resolve(execOptions({ project, mode }), where);
  for (const [name, value] of [["PATH", "/usr/bin:/opt/odd (x86)/bin"], ["PATH", '/usr/bin:/a"b'], ["PATH", "/usr/bin:/a\\b"], ["LANG", "en_US\nx"], ["TERM", "xterm\u0085"]]) {
    const env = { PATH: "/usr/bin:/bin", HOME: "/s", [name]: value };
    for (const mode of ["read-only", "workspace-write"]) {
      assert.throws(() => policyFor(access(mode), "/state/runs/r1", { env }), isUsage(new RegExp(`^The variable ${name} has a character that the allow rule for commands cannot hold`)), `${name} in ${mode}`);
    }
  }
  assert.equal(policyFor(access("read-only"), "/state/runs/r1", { env: { PATH: "/usr/bin:/a b/it's/bin", HOME: "/s" } }).env.PATH, "/usr/bin:/a b/it's/bin", "a space and a single quote are fine: the wrapper quotes them");
});

test("agyMcp: present when ~/.gemini/antigravity-cli/mcp is a folder that is its own real path; missing when it does not exist, is a file, or is a link", (t) => {
  const { base, project, home, where } = setup(t);
  const fields = () => Object.keys(policyFor(resolve(execOptions({ project }), where), "/state/runs/r1"));
  assert.ok(!("agyMcp" in resolve(execOptions({ project }), where)), "no ~/.gemini");
  assert.ok(!fields().includes("agyMcp"));
  const [cli] = makeDirs(home, ".gemini/antigravity-cli");
  assert.ok(!("agyMcp" in resolve(execOptions({ project }), where)), "no mcp folder");

  const [mcp] = makeDirs(cli, "mcp");
  assert.equal(resolve(execOptions({ project }), where).agyMcp, mcp);
  assert.deepEqual(fields(), ["mode", "project", "readRoots", "writeRoots", "hidden", "guarded", "agyMcp", "files", "scratch", "profile", "env", "search", "log"]);
  assert.equal(policyFor(resolve(execOptions({ project, mode: "workspace-write" }), where), "/r").agyMcp, mcp);

  // A file, or a link: also one to a folder inside ~/.gemini, or to ~/.gemini itself.
  fs.rmSync(mcp, { recursive: true });
  fs.writeFileSync(mcp, "a file");
  assert.ok(!("agyMcp" in resolve(execOptions({ project }), where)), "a file");
  fs.rmSync(mcp);
  const [inside] = makeDirs(home, ".gemini/elsewhere");
  for (const target of [inside, base, path.join(home, ".gemini")]) {
    fs.symlinkSync(target, mcp);
    assert.ok(!("agyMcp" in resolve(execOptions({ project }), where)), `a link to ${target}`);
    fs.rmSync(mcp);
  }

  // A symlinked ~/.gemini: the folder is found below its real path.
  const [real] = makeDirs(base, "real-gemini/antigravity-cli/mcp");
  fs.rmSync(path.join(home, ".gemini"), { recursive: true });
  fs.symlinkSync(path.join(base, "real-gemini"), path.join(home, ".gemini"));
  assert.equal(resolve(execOptions({ project }), where).agyMcp, real);
});

test("the hook check runs with no mode: it is the same for both", (t) => {
  const { project, where } = hookSetup(t);
  makeDirs(project, ".agents");
  fs.writeFileSync(path.join(project, ".agents", "hooks.json"), "{}");
  assert.throws(() => refuseAgyConfig(where), (err) => err.reason === "hooks" && err.exitCode === 2);
});

test("the user temp root is the parent of the real temp folder, and must be under /private/var/folders/", (t) => {
  assert.match(userTempRoot(), /^\/private\/var\/folders\/[^/]+\/[^/]+$/);
  const base = tempDir(t);
  assert.throws(() => userTempRoot("/tmp/\n"), isUsage(/not under/));
  assert.throws(() => userTempRoot(""), isUsage(/not under/));
  assert.equal(userTempRoot(`${base}\n`), path.dirname(base), "a folder under /private/var/folders/ passes");
  assert.throws(() => userTempRoot(path.join(base, "gone")), isUsage(/does not exist, or is not under/), "a temp folder that does not exist");
});

// ---- The hook check (design, section 5, rule 4) ----

// A project two levels down, a run folder, and an empty home folder.
function hookSetup(t) {
  const base = tempDir(t);
  const [project, runDir, home] = makeDirs(base, "top/mid/proj", "state/runs/r1", "home");
  return { base, project, runDir, home, where: { roots: [project], runDir, home } };
}

test("nothing to find: no agy folders, an agy folder with only skills, and names that only look alike", (t) => {
  const { base, project, where } = hookSetup(t);
  assert.equal(findAgyConfig(where), null);
  makeDirs(project, ".agents/skills", ".agents/rules", "agents/plugins", "my.agents/plugins", ".agentsx/plugins", "x.agents/sidecars");
  fs.writeFileSync(path.join(project, ".agents", "rules.json"), "{}");
  fs.writeFileSync(path.join(project, ".agent"), "a file, not a folder");
  makeDirs(base, "top/mid/proj/sub/.agents/plugins");
  assert.equal(findAgyConfig(where), null, "a folder below a root is not looked at");
  assert.doesNotThrow(() => refuseAgyConfig(where));
});

test("each of the four folder names, in mixed letter case, with each of the five entries, is found in a root", (t) => {
  for (const name of [".agents", ".agent", "_agents", "_agent", ".Agents", ".AGENT", "_Agents", "_aGeNt", ".agentſ", "_AGENTſ"]) {
    for (const entry of ["hooks.json", "plugins", "plugins.json", "mcp_config.json", "sidecars", "HOOKS.JSON", "Plugins", "hookſ.json"]) {
      const { project, where } = hookSetup(t);
      const folder = path.join(project, name);
      fs.mkdirSync(folder);
      if (/json$/i.test(entry)) fs.writeFileSync(path.join(folder, entry), "");
      else fs.mkdirSync(path.join(folder, entry));
      assert.equal(findAgyConfig(where), path.join(folder, entry), `${name}/${entry}`);
    }
  }
});

test("an agy folder is found in each root, in a parent of a root, and in a parent of the run folder, but not in the run folder", (t) => {
  for (const at of ["top/mid", "top", ".", "other", "state/runs", "state"]) {
    const { base, project, runDir, home, where } = hookSetup(t);
    const [other] = makeDirs(base, "other");
    const [folder] = makeDirs(base, path.join(at, ".agents"));
    fs.writeFileSync(path.join(folder, "hooks.json"), "{}");
    assert.equal(findAgyConfig({ roots: [project, other], runDir, home }), path.join(folder, "hooks.json"), at);
    assert.throws(() => refuseAgyConfig({ ...where, roots: [project, other] }), (err) => err.reason === "hooks" && err.exitCode === 2 && err.message.includes(folder));
  }
  const { runDir, where } = hookSetup(t);
  makeDirs(runDir, ".agents");
  fs.writeFileSync(path.join(runDir, ".agents", "hooks.json"), "{}");
  assert.equal(findAgyConfig(where), null, "the run folder holds the gate's own hooks.json");
});

test("a global hooks.json counts, whatever it holds, in any letter case", (t) => {
  for (const [name, text] of [["hooks.json", "{}"], ["hooks.json", ""], ["hooks.json", '{"mine":{"PreToolUse":[],"Stop":[]}}'], ["HOOKS.JSON", "{}"]]) {
    const { home, where } = hookSetup(t);
    const [config] = makeDirs(home, ".gemini/config");
    fs.writeFileSync(path.join(config, name), text);
    assert.equal(findAgyConfig(where), path.join(config, name), `${name}: ${text}`);
  }
});

test("any global plugin counts, whatever it holds, and so do a global plugins.json and any entry in the global sidecars folder", (t) => {
  let s = hookSetup(t);
  const [plugins, sidecars] = makeDirs(s.home, ".gemini/config/plugins", ".gemini/config/sidecars");
  assert.equal(findAgyConfig(s.where), null, "empty plugins and sidecars folders");
  fs.writeFileSync(path.join(sidecars, "s1"), "");
  assert.equal(findAgyConfig(s.where), path.join(sidecars, "s1"));

  // A plugin can bring hooks, MCP servers and sidecars. Its files are not read: the folder alone counts.
  const holds = { "only plugin.json": ["plugin.json"], "a sidecar": ["plugin.json", "sidecars/one/sidecar.json"], "an MCP server": ["mcp_config.json"], hooks: ["hooks.json"], nothing: [] };
  for (const [what, files] of Object.entries(holds)) {
    s = hookSetup(t);
    const [plugin] = makeDirs(s.home, ".gemini/config/plugins/one");
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(plugin, file)), { recursive: true });
      fs.writeFileSync(path.join(plugin, file), "{}");
    }
    assert.equal(findAgyConfig(s.where), plugin, `a plugin with ${what}`);
    assert.throws(() => refuseAgyConfig(s.where), (err) => err.reason === "hooks" && err.message.includes(plugin) && /agy plugin uninstall/.test(err.message));
  }
  s = hookSetup(t);
  fs.writeFileSync(path.join(makeDirs(s.home, ".gemini/config/plugins")[0], "a-file"), "");
  assert.equal(findAgyConfig(s.where), path.join(s.home, ".gemini/config/plugins/a-file"), "any entry, also a file");

  // plugins.json names plugin folders elsewhere, so it counts with any content, as a file, a folder or a link.
  for (const make of [(f) => fs.writeFileSync(f, "{}"), (f) => fs.writeFileSync(f, ""), (f) => fs.mkdirSync(f), (f) => fs.symlinkSync("not-yet", f)]) {
    s = hookSetup(t);
    const manifest = path.join(makeDirs(s.home, ".gemini/config")[0], "plugins.json");
    make(manifest);
    assert.equal(findAgyConfig(s.where), manifest);
  }
  s = hookSetup(t);
  fs.writeFileSync(path.join(makeDirs(s.home, ".gemini/config")[0], "skills.json"), "{}");
  fs.writeFileSync(path.join(s.home, ".gemini/config/mcp_config.json"), "{}");
  fs.writeFileSync(path.join(s.home, ".gemini/config/config.json"), "{}");
  assert.equal(findAgyConfig(s.where), null, "skills.json, the global MCP config and config.json do not count");
});

test("a .gemini/config.json in a root, a parent of a root or a parent of the run folder counts: it can name another folder to load", (t) => {
  for (const at of ["top/mid/proj", "top/mid", "top", ".", "other", "state/runs", "state"]) {
    const { base, project, runDir, home } = hookSetup(t);
    const [other] = makeDirs(base, "other");
    const [folder] = makeDirs(base, path.join(at, ".gemini"));
    assert.equal(findAgyConfig({ roots: [project, other], runDir, home }), null, `${at}: an empty .gemini folder`);
    fs.writeFileSync(path.join(folder, "settings.json"), "{}");
    assert.equal(findAgyConfig({ roots: [project, other], runDir, home }), null, `${at}: a settings.json of the Gemini CLI`);
    fs.writeFileSync(path.join(folder, "config.json"), '{"personal_customization_dir":"people/me"}');
    assert.equal(findAgyConfig({ roots: [project, other], runDir, home }), path.join(folder, "config.json"), at);
  }
  // A .gemini that is a link counts, as an agy folder does: a job could fill its target.
  for (const at of ["top/mid/proj", "top", "state"]) {
    for (const target of ["an empty folder", "nothing"]) {
      const s = hookSetup(t);
      const [elsewhere] = makeDirs(s.base, "elsewhere");
      fs.symlinkSync(target === "nothing" ? path.join(s.base, "not-yet") : elsewhere, path.join(s.base, at, ".gemini"));
      assert.equal(findAgyConfig(s.where), path.join(s.base, at, ".gemini"), `${at}/.gemini -> ${target}`);
    }
  }
  const { base, project, where } = hookSetup(t);
  makeDirs(base, "top/mid/proj/sub/.gemini");
  fs.writeFileSync(path.join(project, "sub/.gemini/config.json"), "{}");
  assert.equal(findAgyConfig(where), null, "a folder below a root is not looked at");
  fs.mkdirSync(path.join(project, ".GEMINI"));
  fs.symlinkSync("not-yet", path.join(project, ".GEMINI", "Config.JSON"));
  assert.equal(findAgyConfig(where), path.join(project, ".GEMINI", "Config.JSON"), "in another letter case, by its name on disk, and as a dangling link");
});

test("a file or folder that cannot be read counts as a hook", { skip: process.getuid() === 0 }, (t) => {
  // Finds with `file` locked, then unlocks it, so that the temp folder can be removed.
  const findLocked = (file, where) => {
    fs.chmodSync(file, 0o000);
    try {
      return findAgyConfig(where);
    } finally {
      fs.chmodSync(file, 0o700);
    }
  };
  let s = hookSetup(t);
  const [config] = makeDirs(s.home, ".gemini/config");
  fs.writeFileSync(path.join(config, "hooks.json"), "{}");
  assert.equal(findLocked(path.join(config, "hooks.json"), s.where), path.join(config, "hooks.json"));

  s = hookSetup(t);
  const [agents] = makeDirs(s.project, ".agents");
  assert.equal(findLocked(agents, s.where), agents);

  s = hookSetup(t);
  const [sidecars] = makeDirs(s.home, ".gemini/config/sidecars");
  assert.equal(findLocked(sidecars, s.where), sidecars);

  s = hookSetup(t);
  const [plugins] = makeDirs(s.home, ".gemini/config/plugins");
  assert.equal(findLocked(plugins, s.where), plugins);

  s = hookSetup(t);
  assert.equal(findLocked(path.join(s.base, "top", "mid"), s.where), s.project, "a locked parent: the root cannot be listed");
});

// ---- Findings of the code review (gate, sandbox and policy) ----

test("a write root may not hold the Node binary that runs the hook, by its path or by its real path", (t) => {
  const { base, project, where } = setup(t);
  const [tools, elsewhere] = makeDirs(base, "proj/tools", "elsewhere");
  fs.writeFileSync(path.join(tools, "node"), "");
  fs.symlinkSync(path.join(tools, "node"), path.join(elsewhere, "node"));
  fs.writeFileSync(path.join(elsewhere, "real-node"), "");
  fs.symlinkSync(path.join(elsewhere, "real-node"), path.join(tools, "node-link"));
  const write = (node) => () => resolve(execOptions({ project, mode: "workspace-write" }), { ...where, node });
  assert.throws(write(path.join(tools, "node")), isUsage(/protected/), "the binary is inside the write root");
  assert.throws(write(path.join(elsewhere, "node")), isUsage(/protected/), "a link to a binary inside the write root");
  assert.throws(write(path.join(tools, "node-link")), isUsage(/protected/), "a link inside the write root to a binary outside it");
  assert.deepEqual(write("/opt/node/bin/node")().writeRoots, [project]);
  assert.deepEqual(resolve(execOptions({ project }), { ...where, node: path.join(tools, "node") }).readRoots, [project], "a read root may hold it");
});

test("a relative flag keeps its `..` for the file system: a symlink before it is followed first", (t) => {
  const { base, where } = setup(t);
  const [inner] = makeDirs(base, "deep/inner");
  fs.symlinkSync(inner, path.join(base, "jump"));
  assert.equal(resolve(execOptions({ project: "jump/.." }), where).project, path.join(base, "deep"), "not the folder that holds the link");
  assert.equal(resolve(execOptions({ project: `${base}/jump/..` }), where).project, path.join(base, "deep"));
  assert.equal(resolve(execOptions({ project: "deep/inner/.." }), where).project, path.join(base, "deep"));
});

test("a C1 control character in a path is refused too", (t) => {
  const { base, project, where } = setup(t);
  for (const name of ["a\u0085b", "a\u009fb"]) {
    const [dir] = makeDirs(base, name);
    assert.throws(() => resolve(execOptions({ project: dir }), where), isUsage(/character/), JSON.stringify(name));
    assert.throws(() => resolve(execOptions({ project }), { ...where, stateRoot: dir }), isUsage(/character/), JSON.stringify(name));
  }
});

test("a folder spelled through /System/Volumes/Data is the same folder: the root gets the short spelling, and a protected folder stays protected", (t) => {
  const { project, stateRoot, where } = setup(t);
  const alias = (p) => `/System/Volumes/Data${p}`;
  if (!fs.existsSync(alias(project))) return t.skip("this volume has no /System/Volumes/Data spelling");
  assert.notEqual(fs.realpathSync.native(alias(project)), project, "the native real path keeps the long spelling");
  assert.equal(resolve(execOptions({ project: alias(project) }), where).project, project);
  assert.deepEqual(resolve(execOptions({ project, readRoots: [alias(project)] }), where).readRoots, [project], "one root, not two");
  assert.throws(() => resolve(execOptions({ project: alias(stateRoot), mode: "workspace-write" }), where), isUsage(/protected path/));
  assert.throws(() => resolve(execOptions({ project: alias(path.dirname(stateRoot)), mode: "workspace-write" }), where), isUsage(/protected path/));
  return undefined;
});

test("realPath keeps the long /System/Volumes/Data spelling when the short one is another file or not its own real path", (t) => {
  const native = fs.realpathSync.native;
  const statSync = fs.statSync;
  const long = "/System/Volumes/Data/x/y";
  t.mock.method(fs.realpathSync, "native", (p) => (p === "/in" ? long : p === "/x/y" ? (shortIsReal ? "/x/y" : "/elsewhere/y") : native(p)));
  t.mock.method(fs, "statSync", (p) => (p === long || p === "/x/y" ? { dev: 1, ino: p === long || sameFile ? 7 : 8 } : statSync(p)));
  let shortIsReal = true;
  let sameFile = true;
  assert.equal(realPath("/in"), "/x/y", "the same file, its own real path: the short spelling");
  sameFile = false;
  assert.equal(realPath("/in"), long, "another file");
  sameFile = true;
  shortIsReal = false;
  assert.equal(realPath("/in"), long, "not its own real path");
});

test("a root at or inside a run folder is checked like any root: it finds the gate's own hooks.json", (t) => {
  const { runDir, home, where } = hookSetup(t);
  const [inside] = makeDirs(runDir, ".agents", "files");
  fs.writeFileSync(path.join(runDir, ".agents", "hooks.json"), "{}");
  assert.equal(findAgyConfig(where), null, "not as a parent of itself");
  for (const root of [runDir, path.join(runDir, "files")]) {
    assert.equal(findAgyConfig({ roots: [root], runDir, home }), path.join(runDir, ".agents", "hooks.json"), root);
  }
  assert.ok(inside);
});

test("an agy folder that is a symlink counts, also when it is empty or dangling", (t) => {
  for (const name of [".agents", "_Agent"]) {
    let s = hookSetup(t);
    const [target] = makeDirs(s.base, "writable/cfg");
    fs.symlinkSync(target, path.join(s.project, name));
    assert.equal(findAgyConfig(s.where), path.join(s.project, name), `${name} -> an empty folder that a job could fill`);

    s = hookSetup(t);
    fs.symlinkSync(path.join(s.base, "not-yet"), path.join(s.project, name));
    assert.equal(findAgyConfig(s.where), path.join(s.project, name), `${name} -> nothing yet`);

    s = hookSetup(t);
    fs.symlinkSync(path.join(s.base, "not-yet"), path.join(s.base, "top", name));
    assert.equal(findAgyConfig(s.where), path.join(s.base, "top", name), "in a parent of a root");
  }
});

test("an entry of an agy folder counts under any name that the file system reads as it", (t) => {
  const { project, where } = hookSetup(t);
  const [agents] = makeDirs(project, ".agents");
  const ligature = path.join(agents, "mcp_con\ufb01g.json"); // U+FB01, the fi ligature
  fs.writeFileSync(ligature, "{}");
  if (!fs.existsSync(path.join(agents, "mcp_config.json"))) return t.skip("this volume does not read the fi ligature as fi");
  assert.equal(findAgyConfig(where), path.join(agents, "mcp_config.json"));
  return undefined;
});

test("a global ~/.gemini, config, plugins, plugins/<name>, sidecars or mcp_config.json that is a symlink counts, whatever it points to", (t) => {
  for (const [at, name] of [["", ".gemini"], [".gemini", "config"], [".gemini/config", "plugins"], [".gemini/config", "sidecars"], [".gemini/config", "mcp_config.json"], [".gemini/config/plugins", "one"]]) {
    for (const target of ["an empty folder", "nothing", "a folder with files"]) {
      const s = hookSetup(t);
      const [parent] = makeDirs(s.home, at);
      const [folder] = makeDirs(s.base, "elsewhere");
      if (target === "a folder with files") fs.writeFileSync(path.join(folder, "plugin.json"), "{}");
      fs.symlinkSync(target === "nothing" ? path.join(s.base, "not-yet") : folder, path.join(parent, name));
      assert.equal(findAgyConfig(s.where), path.join(parent, name), `${at}/${name} -> ${target}`);
    }
  }
  const s = hookSetup(t);
  makeDirs(s.home, ".gemini/config/plugins", ".gemini/config/sidecars");
  assert.equal(findAgyConfig(s.where), null, "the same folders, not links, and empty");
});

test("the global hook files count when they are dangling symlinks or not regular files", (t) => {
  let s = hookSetup(t);
  let [config] = makeDirs(s.home, ".gemini/config");
  fs.symlinkSync(path.join(s.base, "not-yet.json"), path.join(config, "hooks.json"));
  assert.equal(findAgyConfig(s.where), path.join(config, "hooks.json"), "a dangling hooks.json");

  s = hookSetup(t);
  [config] = makeDirs(s.home, ".gemini/config");
  fs.mkdirSync(path.join(config, "hooks.json"));
  assert.equal(findAgyConfig(s.where), path.join(config, "hooks.json"), "a folder named hooks.json");

  s = hookSetup(t);
  [config] = makeDirs(s.home, ".gemini/config");
  fs.writeFileSync(path.join(s.base, "empty-hooks.json"), "{}");
  fs.symlinkSync(path.join(s.base, "empty-hooks.json"), path.join(config, "hooks.json"));
  assert.equal(findAgyConfig(s.where), path.join(config, "hooks.json"), "a link to a file elsewhere, also one with no hook: its target is not protected");

  for (const name of ["plugins", "sidecars"]) {
    s = hookSetup(t);
    [config] = makeDirs(s.home, ".gemini/config");
    fs.symlinkSync(path.join(s.base, "not-yet"), path.join(config, name));
    assert.equal(findAgyConfig(s.where), path.join(config, name), `a dangling ${name} folder`);
  }
});
