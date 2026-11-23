// The sandbox of a run: the `sandbox-exec` profile that the CLI writes for each
// turn, and the wrapper that the gate puts around each command.
import os from "node:os";

/** The mode with no sandbox, as in Codex. The other two modes are "the sandbox modes". */
export const FULL_ACCESS = "danger-full-access";
export const MODES = ["read-only", "workspace-write", FULL_ACCESS];
/** True for read-only and workspace-write, and for any value that is not a mode: the stricter rules apply. */
export const hasSandbox = (mode) => mode !== FULL_ACCESS;

/** One shell word: the value in single quotes, with each `'` inside it as `'\''`. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

// When the command's shell ends, this ends what is left in the command's
// process group. agy runs each command in a group of its own.
export const TRAP_LINE = `trap 'trap "" TERM; kill -TERM 0' EXIT`;

/** The only variables that a command gets (`env -i`), in the wrapper's order. */
export function commandEnv(scratch, env = process.env, user = os.userInfo().username) {
  return {
    PATH: env.PATH || "/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: scratch,
    TMPDIR: scratch,
    ...(env.LANG ? { LANG: env.LANG } : {}),
    ...(env.TERM ? { TERM: env.TERM } : {}),
    USER: user,
    LOGNAME: user,
    SHELL: "/bin/bash"
  };
}

/**
 * The command line that runs `commandLine` in the project: in the sandbox of
 * `policy`, with only the variables in `env`, or, in danger-full-access, with
 * no sandbox and the caller's own variables. `env -C` sets the folder: the
 * gate also asks agy for it (`Cwd`), but agy does not always apply that, and a
 * command then starts in the run folder, which the profile hides, so `getcwd`
 * fails.
 */
export function wrapCommand(commandLine, { mode, profile, env, project }) {
  if (typeof project !== "string" || project === "") throw new Error("the policy has no project");
  if (!hasSandbox(mode)) return ["/usr/bin/env", "-C", shellQuote(project), "/bin/bash", "-c", shellQuote(`${TRAP_LINE}\n${commandLine}`)].join(" ");
  return [
    "/usr/bin/sandbox-exec",
    "-f",
    shellQuote(profile),
    "/usr/bin/env",
    "-i",
    "-C",
    shellQuote(project),
    ...Object.entries(env).map(([name, value]) => shellQuote(`${name}=${value}`)),
    "/bin/bash",
    "-c",
    shellQuote(`${TRAP_LINE}\n${commandLine}`)
  ].join(" ");
}

const subpaths = (paths) => paths.map((p) => `(subpath "${p}")`).join(" ");

/**
 * The profile of one turn in a sandbox mode. A later rule wins, so the order
 * matters. Each path must be a real path with no `"`, `\`, `(`, `)` or control
 * character: the caller checks that (`resolveAccess` in policy.mjs).
 * `userTmp` is the parent of the real user temp folder.
 */
export function profileText({ readRoots, writeRoots, hidden, files, scratch }, { userTmp, network = false }) {
  const roots = [...new Set([...readRoots, ...writeRoots])];
  const lines = [
    "(version 1)",
    "(allow default)",
    ...(network ? [] : ["(deny network*)"]),
    "(deny file-write*)",
    `(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/")${writeRoots.length > 0 ? ` ${subpaths(writeRoots)}` : ""})`,
    `(deny file-read-data file-read-xattr (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "${userTmp}"))`,
    `(allow file-read* file-read-data file-read-xattr ${subpaths(roots)})`,
    `(deny file-read-data file-read-xattr file-write* ${subpaths(hidden)})`,
    `(allow file-read* file-read-data file-read-xattr ${subpaths([files, scratch])})`,
    `(allow file-write* ${subpaths([scratch])})`,
    String.raw`(deny file-write* (regex #"/(\.[Aa][Gg][Ee][Nn][Tt][Ss]?|_[Aa][Gg][Ee][Nn][Tt][Ss]?)(/|$)"))`,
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
          '(allow mach-lookup (global-name "com.apple.dnssd.service") (global-name "com.apple.SystemConfiguration.configd") (global-name "com.apple.SystemConfiguration.DNSConfiguration") (global-name "com.apple.trustd.agent") (global-name "com.apple.TrustEvaluationAgent"))',
          "(deny network-outbound (remote unix-socket))",
          '(allow network-outbound (literal "/private/var/run/mDNSResponder"))'
        ]
      : [])
  ];
  return `${lines.join("\n")}\n`;
}
