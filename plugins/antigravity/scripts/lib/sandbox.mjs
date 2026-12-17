// The sandbox of a run (design, section 5): the `sandbox-exec` profile that
// the CLI writes for each turn, and the wrapper that the gate puts around each
// command.
import os from "node:os";
import path from "node:path";

/** The two modes, as in Codex (design, decision 5). */
export const MODES = ["read-only", "workspace-write"];

/** The four folder names of agy's customization guide: the `agy` folders (design, section 0). */
export const AGENTS_NAMES = [".agents", ".agent", "_agents", "_agent"];
/** The config folders: an `agy` folder, or `.gemini`. No job writes in one, at any depth (design, decision 17). */
export const CONFIG_NAMES = [...AGENTS_NAMES, ".gemini"];

/** One shell word: the value in single quotes, with each `'` inside it as `'\''`. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

// dash runs the command in bash, then ends what is left in the command's
// process group, and exits with bash's status. agy runs each command in a group
// of its own. The cleanup is outside bash, so the command cannot switch it off.
// An EXIT trap inside bash 3.2 lost the TERM to a job that bash had forked but
// not yet started: the job outlived the command in 27 of 200 runs.
export const CLEANUP_SCRIPT = `/bin/bash -c "$1"; s=$?; trap "" TERM; kill -TERM 0; exit $s`;

/**
 * The only variables that a command gets (`env -i`), in the wrapper's order.
 * `home` is the real path of the caller's home folder in a trusted run, and
 * null in an untrusted run, where `HOME` is the scratch folder (design,
 * section 5, "The wrapper").
 */
export function commandEnv(scratch, env = process.env, user = os.userInfo().username, home = null) {
  return {
    PATH: env.PATH || "/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: home ?? scratch,
    TMPDIR: scratch,
    XDG_CACHE_HOME: path.join(scratch, ".cache"),
    ...(env.LANG ? { LANG: env.LANG } : {}),
    ...(env.TERM ? { TERM: env.TERM } : {}),
    USER: user,
    LOGNAME: user,
    SHELL: "/bin/bash"
  };
}

/**
 * The command line that runs `commandLine` in the sandbox of `policy`, in the
 * project, with only the variables in `env`. `env -C` sets the folder: the
 * gate also asks agy for it (`Cwd`), but agy does not always apply that, and a
 * command then starts in the run folder, which the profile hides, so `getcwd`
 * fails.
 */
export function wrapCommand(commandLine, policy) {
  return `${wrapperPrefix(policy)} ${shellQuote(commandLine)}`;
}

/**
 * The wrapper without the command: every word in front of it. It is also the
 * one `command(...)` rule of the run (`settingsFor` in policy.mjs): agy
 * compares a command with a rule word by word, so only a command with this
 * profile, this folder and these variables passes agy's own check, also when
 * the gate did not run.
 */
export function wrapperPrefix({ profile, env, project }) {
  if (typeof project !== "string" || project === "") throw new Error("the policy has no project");
  const vars = Object.entries(env).map(([name, value]) => shellQuote(`${name}=${value}`));
  return ["/usr/bin/sandbox-exec", "-f", shellQuote(profile), "/usr/bin/env", "-i", "-C", shellQuote(project), ...vars, "/bin/dash", "-c", shellQuote(CLEANUP_SCRIPT), "_"].join(" ");
}

const subpaths = (paths) => paths.map((p) => `(subpath "${p}")`).join(" ");

// The rules for the guarded paths: no write in them, and no rename or removal
// of a folder above one that a write root lets a command touch. A rule names
// a path, so a command that moved such a folder, for example the write root
// into its scratch folder, could write the guarded path at its new place and
// move it back (checked with sandbox-exec, macOS 27.2).
function guardRules(guarded, writeRoots) {
  if (guarded.length === 0) return [];
  const above = (p) => (path.dirname(p) === p ? [] : [path.dirname(p), ...above(path.dirname(p))]);
  const movable = [...new Set(guarded.flatMap(above))].filter((dir) => writeRoots.some((root) => dir === root || dir.startsWith(`${root}/`)));
  return [`(deny file-write* ${subpaths(guarded)})`, ...(movable.length > 0 ? [`(deny file-write-unlink ${movable.map((dir) => `(literal "${dir}")`).join(" ")})`] : [])];
}

// A config folder name in any letter case, for a sandbox regex: `.gemini` as `\.[Gg][Ee][Mm][Ii][Nn][Ii]`.
const anyCaseRegex = (name) => [...name].map((c) => (c === "." ? "\\." : /[a-z]/i.test(c) ? `[${c.toUpperCase()}${c.toLowerCase()}]` : c)).join("");

/**
 * The profile of one turn (design, section 5, "The profile"). A later rule
 * wins, so the order matters. Each path must be a real path with no `"`, `\`,
 * `(`, `)` or control character: the caller checks that (`resolveAccess` in
 * policy.mjs). `userTmp` is the parent of the real user temp folder. Rule 3,
 * the limit of reads to the roots, is only in an untrusted run; the default is
 * untrusted, so that a caller that forgets the option gets the stricter profile.
 * Rule 3 leaves Claude Code's `rm` guard readable: a script that comes first on
 * `PATH`, so without it `rm` fails.
 */
export function profileText({ readRoots, writeRoots, hidden, guarded, files, scratch, env = {} }, { userTmp, network = false, untrusted = true }) {
  const rmGuards = [...new Set((env.PATH ?? "").split(":"))].filter((dir) => /^\/.*\/\.claude\/rm-guard\/[^/]+$/.test(dir));
  const lines = [
    "(version 1)",
    "(allow default)",
    ...(network ? [] : ["(deny network*)"]),
    "(deny file-write*)",
    `(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/")${writeRoots.length > 0 ? ` ${subpaths(writeRoots)}` : ""})`,
    ...(untrusted
      ? [
          `(deny file-read-data file-read-xattr (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "${userTmp}"))`,
          `(allow file-read* file-read-data file-read-xattr ${subpaths(readRoots)})`,
          ...rmGuards.map((dir) => `(allow file-read-data (literal "${dir}/rm"))`)
        ]
      : []),
    `(deny file-read-data file-read-xattr file-write* ${subpaths(hidden)})`,
    `(allow file-read* file-read-data file-read-xattr ${subpaths([files, scratch])})`,
    `(allow file-write* ${subpaths([scratch])})`,
    ...guardRules(guarded, writeRoots),
    `(deny file-write* (regex #"/(${CONFIG_NAMES.map(anyCaseRegex).join("|")})(/|$)"))`,
    "(deny mach-lookup)",
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.logger") (global-name "com.apple.logd") (global-name "com.apple.system.notification_center"))',
    "(deny signal)",
    "(allow signal (target same-sandbox))",
    "(deny process-info* (target others))",
    "(deny lsopen)",
    "(deny appleevent-send)",
    "(deny job-creation)",
    ...(network
      ? [
          '(allow mach-lookup (global-name "com.apple.dnssd.service") (global-name "com.apple.SystemConfiguration.configd") (global-name "com.apple.SystemConfiguration.DNSConfiguration") (global-name "com.apple.trustd.agent") (global-name "com.apple.TrustEvaluationAgent") (global-name "com.apple.SecurityServer"))',
          "(deny network-outbound (remote unix-socket))",
          '(allow network-outbound (literal "/private/var/run/mDNSResponder"))'
        ]
      : [])
  ];
  return `${lines.join("\n")}\n`;
}
