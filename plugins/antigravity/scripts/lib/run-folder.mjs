// The plugin's state: one run folder per thread, and one thread file per agy
// conversation. agy runs in the run folder, so nothing is written into the
// project, and two jobs in one project cannot clash.
//
//   <state root>/runs/<run-id>/.agents/hooks.json   the gate, matcher "*"
//                             /control/policy.json  this turn's policy
//                             /control/profile.sb   this turn's sandbox profile (sandbox modes only)
//                             /control/gate.log     one JSON line per denied call
//                             /files/               copies of the -i files
//                             /scratch/             HOME and TMPDIR of the commands (sandbox modes)
//   <state root>/threads/<conversation-id>          holds the run-id
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ExecError, usageError } from "./errors.mjs";
import { realPath } from "./policy.mjs";
import { hasSandbox, profileText, shellQuote } from "./sandbox.mjs";

const ID = /^[A-Za-z0-9_-]+$/;
const PRUNE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

// A media file over this size is refused before the run: over it, the model
// lost the task in a test of the gemini plugin (video, agy 1.4.3).
export const MAX_MEDIA_BYTES = 24_000_000;
// The file types that agy's file tool sends to the model as media.
const MEDIA_EXTENSIONS = new Set(
  "mp4 m4v webm mov mkv avi mpeg mpg wmv flv 3gp mp3 wav ogg opus m4a png jpg jpeg webp gif heic heif bmp tiff pdf".split(" ").map((e) => `.${e}`)
);
// agy refuses some audio types by file extension. An .m4a file is an MP4
// container, so its copy is named .mp4. AAC and FLAC need a conversion.
const COPY_EXTENSIONS = { ".m4a": ".mp4" };
const REFUSED_EXTENSIONS = new Set([".aac", ".flac"]);

/**
 * Makes the state root if needed. Returns `root`, its real path, and
 * `asWritten`, its own path with the folders above it resolved: when the
 * state root is a symlink, both are hidden and protected, as ~/.gemini is.
 * `ANTIGRAVITY_COMPANION_HOME` overrides the place, for tests.
 */
export function openStateRoot(env = process.env) {
  const given = path.resolve(env.ANTIGRAVITY_COMPANION_HOME || path.join(os.homedir(), ".antigravity-companion"));
  fs.mkdirSync(path.join(given, "runs"), { recursive: true });
  fs.mkdirSync(path.join(given, "threads"), { recursive: true });
  return { root: realPath(given), asWritten: path.join(realPath(path.dirname(given)), path.basename(given)) };
}

/** The path of a new run folder. prepareTurn makes it. */
export function newRunDir(stateRoot) {
  return path.join(stateRoot, "runs", crypto.randomBytes(8).toString("hex"));
}

/** The run folder of a thread. Throws the `thread` error for an ID that is malformed or unknown. */
export function findRunDir(stateRoot, threadId) {
  if (!ID.test(threadId)) throw new ExecError("thread", `The thread ID may hold only letters, digits, _ and -: ${JSON.stringify(threadId)}`);
  const file = path.join(stateRoot, "threads", threadId);
  let runId = "";
  try {
    // macOS folders ignore letter case. The native real path gives the name on disk, which must be the ID as asked.
    if (path.basename(fs.realpathSync.native(file)) === threadId) runId = fs.readFileSync(file, "utf8").trim();
  } catch {
    /* no thread file: reported below */
  }
  const runDir = path.join(stateRoot, "runs", runId);
  if (!ID.test(runId) || !fs.statSync(runDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ExecError("thread", `No thread ${threadId} here. Its first turn did not run through antigravity exec, or it ran over 30 days ago.`);
  }
  return runDir;
}

/** Records that the agy conversation `conversationId` runs in `runDir`. */
export function saveThread(stateRoot, conversationId, runDir) {
  if (!ID.test(conversationId)) throw new ExecError("internal", `agy gave a conversation ID that cannot be a file name: ${JSON.stringify(conversationId)}`);
  fs.writeFileSync(path.join(stateRoot, "threads", conversationId), `${path.basename(runDir)}\n`);
}

/**
 * Deletes the run folders whose policy is older than 30 days, and the thread
 * files whose run folder is gone. agy's own saved conversations stay. Another
 * call can prune at the same time, so a file that is gone, or cannot be
 * deleted, is skipped. A thread file that holds no run ID is left alone:
 * another call may be writing it.
 */
export function pruneRuns(stateRoot, now = Date.now()) {
  const attempt = (fn) => {
    try {
      fn();
    } catch {
      /* skipped */
    }
  };
  const runs = path.join(stateRoot, "runs");
  for (const id of fs.readdirSync(runs)) {
    attempt(() => {
      const policy = fs.statSync(path.join(runs, id, "control", "policy.json"), { throwIfNoEntry: false });
      if (policy && now - policy.mtimeMs > PRUNE_AFTER_MS) fs.rmSync(path.join(runs, id), { recursive: true, force: true });
    });
  }
  const threads = path.join(stateRoot, "threads");
  for (const name of fs.readdirSync(threads)) {
    attempt(() => {
      const file = path.join(threads, name);
      const runId = fs.readFileSync(file, "utf8").trim();
      if (ID.test(runId) && !fs.existsSync(path.join(runs, runId))) fs.rmSync(file, { force: true });
    });
  }
}

/** The hook command. agy runs it with `sh -c` in the folder of hooks.json. */
export function hookCommand(node, pluginRoot, runDir) {
  return [node, path.join(pluginRoot, "scripts", "tool-gate.mjs"), path.join(runDir, "control", "policy.json")].map(shellQuote).join(" ");
}

// Opens a regular file to read. A symlink can pass off another file, such as
// a secret, as an input. So a folder in the path may be a link only when root
// owns it, as the system links /tmp, /var and /etc on macOS. O_NOFOLLOW refuses
// a link as the last part. O_NONBLOCK keeps a named pipe from blocking the
// open. The check and the read use the same descriptor, so the file cannot be
// swapped in between.
function openRegularFile(file, flag) {
  let folder = path.parse(file).root;
  for (const part of path.dirname(file).split(path.sep).filter(Boolean)) {
    folder = path.join(folder, part);
    let stat;
    try {
      stat = fs.lstatSync(folder);
    } catch {
      break; // a part that is missing, is a file, or cannot be entered: the open below says so
    }
    if (stat.isSymbolicLink() && stat.uid !== 0) throw usageError(`The ${flag} path goes through a symlink: ${folder}. Pass the real path.`);
  }
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch (err) {
    if (err.code === "ELOOP") throw usageError(`The ${flag} file is a symlink: ${file}. Pass the real file.`);
    throw usageError(`The ${flag} file ${err.code === "ENOENT" ? "was not found" : `cannot be opened (${err.code})`}: ${file}`);
  }
  if (!fs.fstatSync(fd).isFile()) {
    fs.closeSync(fd);
    throw usageError(`The ${flag} path is not a regular file: ${file}`);
  }
  return fd;
}

function copyRegularFile(file, dest) {
  const fd = openRegularFile(file, "-i");
  try {
    const { size } = fs.fstatSync(fd);
    if (size > MAX_MEDIA_BYTES && MEDIA_EXTENSIONS.has(path.extname(file).toLowerCase())) {
      throw usageError(`The -i file is ${size} bytes, over the ${MAX_MEDIA_BYTES}-byte limit for media: ${file}. Cut it or make it smaller.`);
    }
    const out = fs.openSync(dest, "wx");
    try {
      const buf = Buffer.allocUnsafe(1 << 20);
      let n;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
        // A write can take fewer bytes than asked, so the rest is written until all is.
        for (let off = 0; off < n; ) {
          const written = fs.writeSync(out, buf, off, n - off);
          if (written <= 0) throw new ExecError("internal", `The copy of the -i file wrote 0 bytes: ${dest}`);
          off += written;
        }
      }
    } finally {
      fs.closeSync(out);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Sets the run folder up for one turn, and returns the paths of the `-i`
 * copies. It empties files/ and the gate log, copies each `-i` file, and
 * writes the control files: the policy and the hook file, and in the sandbox
 * modes the profile. In danger-full-access it deletes the profile of an
 * earlier turn. They are written again for every turn: the flags can differ,
 * and the plugin root changes on a plugin update, so an old hook command
 * would point at a deleted path. scratch/ is kept, so a follow-up finds the
 * files of the turn before.
 */
export function prepareTurn(runDir, policy, { node = process.execPath, pluginRoot, userTmp, network = false, files = [], cwd = process.cwd() }) {
  const control = path.join(runDir, "control");
  fs.rmSync(policy.files, { recursive: true, force: true });
  fs.rmSync(policy.log, { force: true });
  for (const dir of [path.join(runDir, ".agents"), control, policy.files, policy.scratch]) fs.mkdirSync(dir, { recursive: true });

  // The policy is written first: pruning finds a run folder by its policy, also when a copy below fails.
  fs.writeFileSync(path.join(control, "policy.json"), JSON.stringify(policy, null, 2));
  if (hasSandbox(policy.mode)) fs.writeFileSync(policy.profile, profileText(policy, { userTmp, network }));
  else fs.rmSync(path.join(control, "profile.sb"), { force: true });
  const hook = { type: "command", command: hookCommand(node, pluginRoot, runDir), timeout: 10 };
  fs.writeFileSync(path.join(runDir, ".agents", "hooks.json"), JSON.stringify({ "antigravity-gate": { PreToolUse: [{ matcher: "*", hooks: [hook] }] } }));

  const copies = files.map((file, i) => {
    const source = path.resolve(cwd, file);
    const ext = path.extname(source);
    if (REFUSED_EXTENSIONS.has(ext.toLowerCase())) {
      throw usageError(`agy cannot read ${ext} audio: ${file}. Convert it to MP3 first, for example \`ffmpeg -i x${ext} x.mp3\`.`);
    }
    const copy = path.join(policy.files, `${i + 1}-${path.basename(source, ext)}${COPY_EXTENSIONS[ext.toLowerCase()] ?? ext}`);
    copyRegularFile(source, copy);
    return copy;
  });
  return copies;
}
