import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findAgyConfig, policyFor, refuseAgyConfig, resolveAccess, settingsFor, userTempRoot } from "../scripts/lib/policy.mjs";
import { MODES, profileText } from "../scripts/lib/sandbox.mjs";
import { decide } from "../scripts/tool-gate.mjs";
import { execOptions, makeDirs, tempDir } from "./helpers.mjs";

// A base folder with a project, a home folder, a state root and a plugin root.
function setup(t) {
  const base = tempDir(t);
  const [project, home, stateRoot, pluginRoot, other] = makeDirs(base, "proj", "home", "state", "plugin", "other dir");
  const where = { cwd: base, home, stateRoot, pluginRoot, node: "/opt/node/bin/node", userTmp: "/private/var/folders/xx/yy" };
  return { base, project, home, stateRoot, pluginRoot, other, where };
}

const isUsage = (pattern) => (err) => err.reason === "usage" && err.exitCode === 2 && pattern.test(err.message);

test("read-only: the project is the only read root, and nothing is a write root", (t) => {
  const { project, where, stateRoot, home } = setup(t);
  assert.deepEqual(resolveAccess(execOptions({ project }), where), {
    mode: "read-only",
    project,
    readRoots: [project],
    writeRoots: [],
    hidden: [stateRoot, path.join(home, ".gemini")]
  });
});

test("the project defaults to the current folder, and a relative path starts there", (t) => {
  const { base, project, other, where } = setup(t);
  assert.equal(resolveAccess(execOptions(), { ...where, cwd: project }).project, project);
  const access = resolveAccess(execOptions({ project: "proj", readRoots: ["other dir", "proj"] }), where);
  assert.equal(access.project, project);
  assert.deepEqual(access.readRoots, [project, other], "each root once");
  assert.equal(base, path.dirname(project));
});

test("workspace-write: the project and each --add-dir are write roots, and a --read-root stays read-only", (t) => {
  const { base, project, other, where } = setup(t);
  const [extra] = makeDirs(base, "extra");
  const access = resolveAccess(execOptions({ project, mode: "workspace-write", addDirs: [other, project], readRoots: [extra] }), where);
  assert.deepEqual(access.writeRoots, [project, other]);
  assert.deepEqual(access.readRoots, [project, extra]);
});

test("a root is its real path: a symlink is resolved, and the letter case is the one on disk", (t) => {
  const { base, project, where } = setup(t);
  fs.symlinkSync(project, path.join(base, "link"));
  assert.equal(resolveAccess(execOptions({ project: path.join(base, "link") }), where).project, project);
  const upper = path.join(base, "PROJ");
  if (fs.existsSync(upper)) assert.equal(resolveAccess(execOptions({ project: upper }), where).project, project);
});

test("a folder that is missing, or is a file, is a usage error", (t) => {
  const { base, project, where } = setup(t);
  fs.writeFileSync(path.join(base, "file.txt"), "x");
  assert.throws(() => resolveAccess(execOptions({ project: path.join(base, "none") }), where), isUsage(/-C folder not found/));
  assert.throws(() => resolveAccess(execOptions({ project: path.join(base, "file.txt") }), where), isUsage(/not a folder/));
  assert.throws(() => resolveAccess(execOptions({ project, readRoots: ["none"] }), where), isUsage(/--read-root folder not found/));
  assert.throws(
    () => resolveAccess(execOptions({ project, mode: "workspace-write", addDirs: ["none"] }), where),
    isUsage(/--add-dir folder not found/)
  );
});

test('a path with ", \\, (, ) or a control character is refused, in a root and in each fixed path, in every mode', (t) => {
  const { base, project, where } = setup(t);
  for (const mode of MODES) {
    for (const name of ['a"b', "a\\b", "a(b", "a)b", "a\nb", "a\tb", "a\x7fb"]) {
      const [dir] = makeDirs(base, name);
      assert.throws(() => resolveAccess(execOptions({ mode, project: dir }), where), isUsage(/character/), `${mode} ${JSON.stringify(name)}`);
      assert.throws(() => resolveAccess(execOptions({ mode, project, readRoots: [dir] }), where), isUsage(/character/), `${mode} ${JSON.stringify(name)}`);
      if (mode !== "read-only") assert.throws(() => resolveAccess(execOptions({ mode, project, addDirs: [dir] }), where), isUsage(/character/), `${mode} ${JSON.stringify(name)}`);
    }
    const [bad] = makeDirs(base, "bad(x");
    for (const key of ["home", "stateRoot", "pluginRoot", "node", "userTmp"]) {
      assert.throws(() => resolveAccess(execOptions({ mode, project }), { ...where, [key]: bad }), isUsage(/character/), `${mode} ${key}`);
    }
    const [badGemini] = makeDirs(base, "real gemini (x)");
    const [home2] = makeDirs(base, `home-${mode}`);
    fs.symlinkSync(badGemini, path.join(home2, ".gemini"));
    assert.throws(() => resolveAccess(execOptions({ mode, project }), { ...where, home: home2 }), isUsage(/character/), `${mode}: the real path of ~/.gemini`);
  }
  const [fine] = makeDirs(base, "it's a $(dir) `x` [y] {z}".replace(/[()]/g, ""));
  assert.equal(resolveAccess(execOptions({ project: fine }), where).project, fine, "quotes, spaces, $ and backticks are fine");
});

test("a write root may not be, hold, or be inside the state root, the plugin root or ~/.gemini", (t) => {
  const { base, project, home, stateRoot, pluginRoot, where } = setup(t);
  const [gemini, inState, inPlugin, inGemini] = makeDirs(base, "home/.gemini", "state/runs", "plugin/scripts", "home/.gemini/x");
  const write = (dir, extra = {}) => () => resolveAccess(execOptions({ project: dir, mode: "workspace-write", ...extra }), where);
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
  assert.deepEqual(resolveAccess(execOptions({ project }), linked).hidden, [real, link, path.join(home, ".gemini")]);
  assert.deepEqual(resolveAccess(execOptions({ project }), where).hidden, [where.stateRoot, path.join(home, ".gemini")], "a plain state root is named once");
  // A write root that holds the link could point it at a folder that the job filled, for the next call.
  assert.throws(() => resolveAccess(execOptions({ project: holder, mode: "workspace-write" }), linked), isUsage(/protected path .*\.antigravity-companion/));
  assert.deepEqual(resolveAccess(execOptions({ project: holder, mode: "danger-full-access" }), linked).writeRoots, [holder], "no protection without a sandbox");
  const policy = policyFor(resolveAccess(execOptions({ project: holder }), linked), path.join(real, "runs", "r1"));
  assert.equal(decide({ name: "list_dir", args: { DirectoryPath: holder } }, policy).decision, "deny");
  assert.ok(profileText(policy, { userTmp: "/private/var/folders/xx/yy" }).includes(`(subpath "${link}")`), "the profile denies writes to the link");
  const [bad] = makeDirs(base, "bad(x");
  assert.throws(() => resolveAccess(execOptions({ project }), { ...linked, stateRootAsWritten: bad }), isUsage(/character/), "its path goes into the profile, so it is checked");
});

test("a read root may hold the state root and ~/.gemini; a symlinked ~/.gemini is hidden and protected by its real path and by its own path", (t) => {
  const { base, project, home, stateRoot, where } = setup(t);
  const [real] = makeDirs(base, "elsewhere");
  fs.symlinkSync(real, path.join(home, ".gemini"));
  const access = resolveAccess(execOptions({ project, readRoots: [base] }), where);
  assert.deepEqual(access.readRoots, [project, base]);
  assert.deepEqual(access.hidden, [stateRoot, real, path.join(home, ".gemini")]);
  // A write root that holds the link could replace it, and so ~/.gemini/config for the next run.
  assert.throws(() => resolveAccess(execOptions({ project: home, mode: "workspace-write" }), where), isUsage(/protected path .*\.gemini/));
  // A listing tool on a root that holds the link would list the real folder.
  const policy = policyFor(resolveAccess(execOptions({ project: home }), where), path.join(stateRoot, "runs", "r1"));
  assert.equal(decide({ name: "list_dir", args: { DirectoryPath: home } }, policy).decision, "deny");
  assert.ok(profileText(policy, { userTmp: "/private/var/folders/xx/yy" }).includes(`(subpath "${path.join(home, ".gemini")}")`), "the profile denies writes to the link");
});

test("the policy has the fields of the contract, with the run's paths", (t) => {
  const { project, where } = setup(t);
  const policy = policyFor(resolveAccess(execOptions({ project }), where), "/state/runs/r1", { search: true, env: { PATH: "/bin" } });
  assert.deepEqual(Object.keys(policy), ["mode", "project", "readRoots", "writeRoots", "hidden", "files", "scratch", "profile", "env", "search", "log"]);
  assert.equal(policy.files, "/state/runs/r1/files");
  assert.equal(policy.scratch, "/state/runs/r1/scratch");
  assert.equal(policy.profile, "/state/runs/r1/control/profile.sb");
  assert.equal(policy.log, "/state/runs/r1/control/gate.log");
  assert.equal(policy.search, true);
  const byDefault = policyFor(resolveAccess(execOptions({ project }), where), "/state/runs/r1");
  assert.equal(byDefault.search, false);
  assert.equal(byDefault.env.HOME, "/state/runs/r1/scratch");
});

test("--settings for each mode: the sandbox-exec rule, one write_file rule per write root and mcp(*) in the sandbox modes; no permissions key in danger-full-access", () => {
  assert.deepEqual(settingsFor({ mode: "read-only", writeRoots: [] }), { agentMode: "", permissions: { allow: ["command(/usr/bin/sandbox-exec)", "mcp(*)"] } });
  assert.deepEqual(settingsFor({ mode: "workspace-write", writeRoots: ["/a/my proj", "/b"] }), {
    agentMode: "",
    permissions: { allow: ["command(/usr/bin/sandbox-exec)", "write_file(/a/my proj)", "write_file(/b)", "mcp(*)"] }
  });
  assert.deepEqual(settingsFor({ mode: "danger-full-access", writeRoots: [] }), { agentMode: "" });
  assert.deepEqual(settingsFor({ mode: "danger-full-access", writeRoots: ["/a"] }), { agentMode: "" }, "write roots do not matter");
  assert.deepEqual(settingsFor({ writeRoots: [] }).permissions.allow[0], "command(/usr/bin/sandbox-exec)", "a policy with no mode gets the sandbox rules");
});

test("danger-full-access: the roots come from the flags as in workspace-write, and the protected-folder check is skipped", (t) => {
  const { base, project, home, stateRoot, pluginRoot, other, where } = setup(t);
  const [extra] = makeDirs(base, "extra");
  const access = resolveAccess(execOptions({ project, mode: "danger-full-access", addDirs: [other], readRoots: [extra] }), where);
  assert.deepEqual(access, { mode: "danger-full-access", project, readRoots: [project, extra], writeRoots: [project, other], hidden: [stateRoot, path.join(home, ".gemini")] });
  for (const dir of [stateRoot, pluginRoot, home, base]) {
    assert.deepEqual(resolveAccess(execOptions({ project: dir, mode: "danger-full-access" }), where).writeRoots, [dir], dir);
    assert.throws(() => resolveAccess(execOptions({ project: dir, mode: "workspace-write" }), where), isUsage(/protected path/), dir);
  }
  assert.throws(() => resolveAccess(execOptions({ project: path.join(base, "none"), mode: "danger-full-access" }), where), isUsage(/-C folder not found/), "a missing folder is still refused");
});

test("the danger-full-access policy: no roots, no hidden folders, no agyMcp, no profile and no env; the other fields as in the sandbox modes", (t) => {
  const { base, project, home, where } = setup(t);
  makeDirs(home, ".gemini/antigravity-cli/mcp");
  const [extra] = makeDirs(base, "extra");
  const access = resolveAccess(execOptions({ project, mode: "danger-full-access", addDirs: [extra] }), where);
  const policy = policyFor(access, "/state/runs/r1", { search: true, env: { PATH: "/bin" } });
  assert.deepEqual(policy, {
    mode: "danger-full-access",
    project,
    readRoots: [],
    writeRoots: [],
    hidden: [],
    files: "/state/runs/r1/files",
    scratch: "/state/runs/r1/scratch",
    profile: null,
    env: null,
    search: true,
    log: "/state/runs/r1/control/gate.log"
  });
  assert.deepEqual(access.writeRoots, [project, extra], "the access keeps the roots, for agy's --add-dir");
});

test("agyMcp: present when ~/.gemini/antigravity-cli/mcp exists, as its real path; missing when it does not, or when it leads out of ~/.gemini", (t) => {
  const { base, project, home, where } = setup(t);
  const fields = (w = where) => Object.keys(policyFor(resolveAccess(execOptions({ project }), w), "/state/runs/r1"));
  assert.ok(!("agyMcp" in resolveAccess(execOptions({ project }), where)), "no ~/.gemini");
  assert.ok(!fields().includes("agyMcp"));
  const [cli] = makeDirs(home, ".gemini/antigravity-cli");
  assert.ok(!("agyMcp" in resolveAccess(execOptions({ project }), where)), "no mcp folder");

  const [mcp] = makeDirs(cli, "mcp");
  assert.equal(resolveAccess(execOptions({ project }), where).agyMcp, mcp);
  assert.deepEqual(fields(), ["mode", "project", "readRoots", "writeRoots", "hidden", "agyMcp", "files", "scratch", "profile", "env", "search", "log"]);
  assert.equal(policyFor(resolveAccess(execOptions({ project, mode: "workspace-write" }), where), "/r").agyMcp, mcp);
  assert.ok(!("agyMcp" in policyFor(resolveAccess(execOptions({ project, mode: "danger-full-access" }), where), "/r")));

  // A link inside ~/.gemini is followed; a link out of it, or to ~/.gemini itself, drops the key.
  fs.rmSync(mcp, { recursive: true });
  const [inside] = makeDirs(home, ".gemini/elsewhere");
  fs.symlinkSync(inside, mcp);
  assert.equal(resolveAccess(execOptions({ project }), where).agyMcp, inside);
  fs.rmSync(mcp);
  fs.symlinkSync(base, mcp);
  assert.ok(!("agyMcp" in resolveAccess(execOptions({ project }), where)), "a link out of ~/.gemini");
  fs.rmSync(mcp);
  fs.symlinkSync(path.join(home, ".gemini"), mcp);
  assert.ok(!("agyMcp" in resolveAccess(execOptions({ project }), where)), "a link to ~/.gemini itself");
});

test("danger-full-access skips the hook check: agy config in a root does not refuse the run", (t) => {
  const { project, where } = hookSetup(t);
  makeDirs(project, ".agents");
  fs.writeFileSync(path.join(project, ".agents", "hooks.json"), "{}");
  assert.throws(() => refuseAgyConfig({ ...where, mode: "read-only" }), (err) => err.reason === "hooks");
  assert.throws(() => refuseAgyConfig({ ...where, mode: "workspace-write" }), (err) => err.reason === "hooks");
  assert.throws(() => refuseAgyConfig(where), (err) => err.reason === "hooks", "no mode: the check runs");
  assert.doesNotThrow(() => refuseAgyConfig({ ...where, mode: "danger-full-access" }));
});

test("the user temp root is the parent of the real temp folder, and must be under /private/var/folders/", (t) => {
  assert.match(userTempRoot(), /^\/private\/var\/folders\/[^/]+\/[^/]+$/);
  const base = tempDir(t);
  assert.throws(() => userTempRoot("/tmp/\n"), isUsage(/not under/));
  assert.throws(() => userTempRoot(""), isUsage(/not under/));
  assert.equal(userTempRoot(`${base}\n`), path.dirname(base), "a folder under /private/var/folders/ passes");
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

test("the global hooks.json counts when it has a hook for any event, or does not parse", (t) => {
  const { home, where } = hookSetup(t);
  const [config] = makeDirs(home, ".gemini/config");
  const file = path.join(config, "hooks.json");
  for (const text of ["{}", '{"mine":{}}', '{"mine":{"PreToolUse":[],"Stop":[]}}']) {
    fs.writeFileSync(file, text);
    assert.equal(findAgyConfig(where), null, text);
  }
  for (const text of ['{"mine":{"Stop":[{"hooks":[{"type":"command","command":"x"}]}]}}', '{"mine":{"PreToolUse":[],"Stop":[{}]}}', "", "not json", "[]", '{"mine":"x"}', '{"mine":{"Stop":{}}}']) {
    fs.writeFileSync(file, text);
    assert.equal(findAgyConfig(where), file, text);
  }
});

test("a global plugin with a hooks.json counts, and so does any entry in the global sidecars folder", (t) => {
  const { home, where } = hookSetup(t);
  const [plugin, sidecars] = makeDirs(home, ".gemini/config/plugins/one", ".gemini/config/sidecars");
  fs.writeFileSync(path.join(plugin, "plugin.json"), "{}");
  assert.equal(findAgyConfig(where), null, "a plugin with no hooks, and an empty sidecars folder");
  fs.writeFileSync(path.join(sidecars, "s1"), "");
  assert.equal(findAgyConfig(where), path.join(sidecars, "s1"));
  fs.writeFileSync(path.join(plugin, "hooks.json"), "{}");
  assert.equal(findAgyConfig(where), path.join(plugin, "hooks.json"));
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

// ---- Findings of the code review (J9, gate, sandbox and policy) ----

test("a write root may not hold the Node binary that runs the hook, by its path or by its real path", (t) => {
  const { base, project, where } = setup(t);
  const [tools, elsewhere] = makeDirs(base, "proj/tools", "elsewhere");
  fs.writeFileSync(path.join(tools, "node"), "");
  fs.symlinkSync(path.join(tools, "node"), path.join(elsewhere, "node"));
  const write = (node) => () => resolveAccess(execOptions({ project, mode: "workspace-write" }), { ...where, node });
  assert.throws(write(path.join(tools, "node")), isUsage(/protected/), "the binary is inside the write root");
  assert.throws(write(path.join(elsewhere, "node")), isUsage(/protected/), "a link to a binary inside the write root");
  assert.deepEqual(write("/opt/node/bin/node")().writeRoots, [project]);
  assert.deepEqual(resolveAccess(execOptions({ project }), { ...where, node: path.join(tools, "node") }).readRoots, [project], "a read root may hold it");
});

test("a relative flag keeps its `..` for the file system: a symlink before it is followed first", (t) => {
  const { base, where } = setup(t);
  const [inner] = makeDirs(base, "deep/inner");
  fs.symlinkSync(inner, path.join(base, "jump"));
  assert.equal(resolveAccess(execOptions({ project: "jump/.." }), where).project, path.join(base, "deep"), "not the folder that holds the link");
  assert.equal(resolveAccess(execOptions({ project: `${base}/jump/..` }), where).project, path.join(base, "deep"));
  assert.equal(resolveAccess(execOptions({ project: "deep/inner/.." }), where).project, path.join(base, "deep"));
});

test("a C1 control character in a path is refused too", (t) => {
  const { base, project, where } = setup(t);
  for (const name of ["a\u0085b", "a\u009fb"]) {
    const [dir] = makeDirs(base, name);
    assert.throws(() => resolveAccess(execOptions({ project: dir }), where), isUsage(/character/), JSON.stringify(name));
    assert.throws(() => resolveAccess(execOptions({ project }), { ...where, pluginRoot: dir }), isUsage(/character/), JSON.stringify(name));
  }
});

test("a folder spelled through /System/Volumes/Data is the same folder: the root gets the short spelling, and a protected folder stays protected", (t) => {
  const { project, stateRoot, where } = setup(t);
  const alias = (p) => `/System/Volumes/Data${p}`;
  if (!fs.existsSync(alias(project))) return t.skip("this volume has no /System/Volumes/Data spelling");
  assert.notEqual(fs.realpathSync.native(alias(project)), project, "the native real path keeps the long spelling");
  assert.equal(resolveAccess(execOptions({ project: alias(project) }), where).project, project);
  assert.deepEqual(resolveAccess(execOptions({ project, readRoots: [alias(project)] }), where).readRoots, [project], "one root, not two");
  assert.throws(() => resolveAccess(execOptions({ project: alias(stateRoot), mode: "workspace-write" }), where), isUsage(/protected path/));
  assert.throws(() => resolveAccess(execOptions({ project: alias(path.dirname(stateRoot)), mode: "workspace-write" }), where), isUsage(/protected path/));
  return undefined;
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

test("a global ~/.gemini, config, plugins, plugins/<name> or sidecars that is a symlink counts, whatever it points to", (t) => {
  for (const [at, name] of [["", ".gemini"], [".gemini", "config"], [".gemini/config", "plugins"], [".gemini/config", "sidecars"], [".gemini/config/plugins", "one"]]) {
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
  makeDirs(s.home, ".gemini/config/plugins/one", ".gemini/config/sidecars");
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

  s = hookSetup(t);
  const [plugin] = makeDirs(s.home, ".gemini/config/plugins/one");
  fs.symlinkSync(path.join(s.base, "not-yet.json"), path.join(plugin, "hooks.json"));
  assert.equal(findAgyConfig(s.where), path.join(plugin, "hooks.json"), "a dangling plugin hooks.json");

  for (const name of ["plugins", "sidecars"]) {
    s = hookSetup(t);
    [config] = makeDirs(s.home, ".gemini/config");
    fs.symlinkSync(path.join(s.base, "not-yet"), path.join(config, name));
    assert.equal(findAgyConfig(s.where), path.join(config, name), `a dangling ${name} folder`);
  }
});
