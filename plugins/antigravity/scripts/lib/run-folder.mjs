// The plugin's state: one run folder per thread, and one thread file per agy
// conversation. agy runs in the run folder, so nothing is written into the
// project, and two jobs in one project cannot clash.
//
//   <state root>/runs/<run-id>/.agents/hooks.json   the gate, matcher "*"
//                             /control/policy.json  this turn's policy
//                             /control/profile.sb   this turn's sandbox profile
//                             /control/gate.log     one JSON line per denied call
//                             /files/               copies of the -i files
//                             /scratch/             HOME and TMPDIR of the commands
//                             /lock                 open and locked while a turn runs here
//   <state root>/threads/<conversation-id>          holds the run-id
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ExecError, usageError } from "./errors.mjs";
import { joinPath, realPath } from "./policy.mjs";
import { profileText, shellQuote } from "./sandbox.mjs";

/** The thread ID rule (design, section 3, "Follow-up"). */
export const ID = /^[A-Za-z0-9_-]+$/;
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
 * Makes the state root if needed, and sets its mode to 0700 at each call: it
 * holds copies of the caller's files. Returns `root`, its real path, and
 * `asWritten`, its own path with the folders above it resolved: when the
 * state root is a symlink, both are hidden and protected, as ~/.gemini is.
 * `ANTIGRAVITY_COMPANION_HOME` overrides the place, for tests.
 */
export function openStateRoot(env = process.env) {
  const given = path.resolve(env.ANTIGRAVITY_COMPANION_HOME || path.join(os.homedir(), ".antigravity-companion"));
  fs.mkdirSync(given, { recursive: true, mode: 0o700 });
  fs.chmodSync(given, 0o700);
  fs.mkdirSync(path.join(given, "runs"), { recursive: true });
  fs.mkdirSync(path.join(given, "threads"), { recursive: true });
  return { root: realPath(given), asWritten: path.join(realPath(path.dirname(given)), path.basename(given)) };
}

/** The path of a new run folder. lockRun makes it. */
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

// The open(2) flag of macOS that takes an exclusive lock on the file with the open. Node has no name for it.
const O_EXLOCK = 0x20;
// The lock of a run folder: its file `lock`, opened with the lock. Throws EAGAIN at once while another holds it.
const openLock = (runDir) => fs.openSync(path.join(runDir, "lock"), fs.constants.O_RDWR | fs.constants.O_CREAT | O_EXLOCK | fs.constants.O_NONBLOCK, 0o600);

/**
 * Takes the lock of the run folder `runDir` for this process (design, section
 * 4, "Lock"). Two turns must never share a run folder: each one writes the
 * policy, the profile and files/ again, and the gate of the other turn would
 * then read them. The system drops the lock when the process ends, also when
 * it is killed, so a dead process leaves no lock behind. A child process does
 * not get it: Node opens files close-on-exec. A new thread (`threadId` null)
 * makes its folder. A follow-up makes none: when pruning removed its run
 * folder, it throws the `thread` error, as it does at once when another call
 * holds the lock.
 */
export function lockRun(runDir, threadId) {
  if (threadId === null) fs.mkdirSync(runDir, { recursive: true });
  try {
    return openLock(runDir);
  } catch (err) {
    if (err.code === "ENOENT" && threadId !== null) throw new ExecError("thread", `No thread ${threadId} here: its run folder was removed, as it was over 30 days old.`);
    if (err.code !== "EAGAIN") throw err;
    throw new ExecError("thread", `The thread ${threadId} has a turn that still runs. A thread takes one turn at a time: wait for that turn to end, then run this one again.`);
  }
}

/**
 * Records that the agy conversation `conversationId` runs in `runDir`. The thread file must be new: a thread file
 * that has the name, also in another letter case, keeps its run folder, and the call stops with `internal`.
 */
export function saveThread(stateRoot, conversationId, runDir) {
  if (!ID.test(conversationId)) throw new ExecError("internal", `agy gave a conversation ID that cannot be a file name: ${JSON.stringify(conversationId)}`);
  try {
    fs.writeFileSync(path.join(stateRoot, "threads", conversationId), `${path.basename(runDir)}\n`, { flag: "wx" });
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    throw new ExecError("internal", `agy gave the conversation ID ${conversationId} for a new thread, and a thread file of that name is there already.`);
  }
}

/**
 * Replaces `file` with `text` (design, section 3, "Output"): it removes what has the name, also a symlink, which it
 * does not follow, and then makes a new file, which must not exist yet: a file or link that appears in between makes
 * the write fail with EEXIST, and is neither followed nor overwritten.
 */
export function replaceFile(file, text) {
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, text, { flag: "wx" });
}

/**
 * Deletes the run folders whose policy is older than 30 days, and the thread
 * files whose run folder is gone (design, section 4, "Lock"). It takes a run
 * folder's lock first, skips the folder while another call holds it, and
 * checks the age again. agy's own saved conversations stay. Another call can
 * prune at the same time, so a file that is gone, or cannot be deleted, is
 * skipped. A thread file that holds no run ID is left alone: another call may
 * be writing it.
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
  const old = (dir) => {
    const policy = fs.statSync(path.join(dir, "control", "policy.json"), { throwIfNoEntry: false });
    return policy !== undefined && now - policy.mtimeMs > PRUNE_AFTER_MS;
  };
  for (const id of fs.readdirSync(runs)) {
    attempt(() => {
      const dir = path.join(runs, id);
      if (!old(dir)) return;
      const fd = openLock(dir);
      try {
        if (!old(dir)) return;
        // Out of the way first, while the lock is held: a call that opens `lock` during the removal finds no folder,
        // and cannot make a new lock in it.
        const removed = path.join(runs, `.removed-${crypto.randomBytes(8).toString("hex")}`);
        fs.renameSync(dir, removed);
        fs.rmSync(removed, { recursive: true, force: true });
      } finally {
        fs.closeSync(fd);
      }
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

/**
 * Copies the regular file `file` to `dest`, which must not exist yet ("wx": an
 * existing file or link fails with EEXIST and is not overwritten). `flag`
 * names the file in the messages. Media over `maxMediaBytes` is refused: the
 * cap is for -i, where a larger file lost the model the task. A cut copy is
 * removed, so that it cannot look complete.
 *
 * A symlink can pass off another file, such as a secret, as an input. So a
 * folder in the path may be a link only when root owns it, as the system links
 * /tmp, /var and /etc on macOS. O_NOFOLLOW refuses a link as the last part.
 * O_NONBLOCK keeps a named pipe from blocking the open. The check and the copy
 * use the same open file, so the file cannot be swapped in between, and the
 * copy holds at most the size that the file had at the check.
 */
export function copyRegularFile(file, dest, { flag = "-i", maxMediaBytes = MAX_MEDIA_BYTES } = {}) {
  let folder = path.parse(file).root;
  for (const part of path.dirname(file).split(path.sep).filter(Boolean)) {
    let stat;
    try {
      // A `..` goes up from the place that the parts before it reached, after a root-owned link among them, as the
      // file system does.
      folder = part === ".." ? path.dirname(fs.realpathSync(folder)) : path.join(folder, part);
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
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw usageError(`The ${flag} path is not a regular file: ${file}`);
    const { size } = stat;
    if (size > maxMediaBytes && MEDIA_EXTENSIONS.has(path.extname(file).toLowerCase())) {
      throw usageError(`The ${flag} file is ${size} bytes, over the ${maxMediaBytes}-byte limit for media: ${file}. Cut it or make it smaller.`);
    }
    const out = fs.openSync(dest, "wx");
    try {
      const buf = Buffer.allocUnsafe(1 << 20);
      let n;
      for (let left = size; left > 0 && (n = fs.readSync(fd, buf, 0, Math.min(buf.length, left), null)) > 0; left -= n) {
        // A write can take fewer bytes than asked, so the rest is written until all is.
        for (let off = 0; off < n; ) {
          const written = fs.writeSync(out, buf, off, n - off);
          if (written <= 0) throw new ExecError("internal", `The copy of the ${flag} file wrote 0 bytes: ${dest}`);
          off += written;
        }
      }
    } catch (err) {
      fs.rmSync(dest, { force: true });
      throw err;
    } finally {
      fs.closeSync(out);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Sets the run folder up for one turn (design, section 4), and returns the
 * paths of the `-i` copies. It empties files/ and the gate log, writes the
 * control files (the policy, the profile and the hook file), and copies each
 * `-i` file. They are written again for every turn: the flags can differ, and
 * the plugin root changes on a plugin update, so an old hook command would
 * point at a deleted path. scratch/ is kept, so a follow-up finds the files of
 * the turn before.
 */
export function prepareTurn(runDir, policy, { node = process.execPath, pluginRoot, userTmp, network = false, untrusted = true, files = [], cwd = process.cwd() }) {
  const control = path.join(runDir, "control");
  fs.rmSync(policy.files, { recursive: true, force: true });
  fs.rmSync(policy.log, { force: true });
  for (const dir of [path.join(runDir, ".agents"), control, policy.files, policy.scratch]) fs.mkdirSync(dir, { recursive: true });

  // The policy is written first: pruning finds a run folder by its policy, also when a copy below fails.
  fs.writeFileSync(path.join(control, "policy.json"), JSON.stringify(policy, null, 2));
  fs.writeFileSync(policy.profile, profileText(policy, { userTmp, network, untrusted }));
  // agy runs the hook command with `sh -c` in the folder of hooks.json.
  const command = [node, path.join(pluginRoot, "scripts", "tool-gate.mjs"), path.join(runDir, "control", "policy.json")].map(shellQuote).join(" ");
  const hook = { type: "command", command, timeout: 10 };
  fs.writeFileSync(path.join(runDir, ".agents", "hooks.json"), JSON.stringify({ "antigravity-gate": { PreToolUse: [{ matcher: "*", hooks: [hook] }] } }));

  const copies = files.map((file, i) => {
    const source = joinPath(file, cwd);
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
