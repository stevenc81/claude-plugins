// The images of a turn (design, section 6, "Images"). agy's image subagent
// saves each image at the top of the conversation's folder in agy's brain
// folder, which a command in the sandbox cannot read. So the CLI records the
// image files there before the turn, and after a turn with an answer it copies
// each new or changed one into the folder of -o. agy's folder is not changed.
// Ported from the gemini plugin's imageFiles and exportImages.
import fs from "node:fs";
import path from "node:path";
import { ExecError } from "./errors.mjs";
import { realPath } from "./policy.mjs";
import { ID, copyRegularFile } from "./run-folder.mjs";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

/**
 * The image files at the top of agy's folder for the conversation
 * `threadId`, under the home folder `home`: each regular, non-empty file with
 * an image extension, by its real path, with its size, modification time and
 * inode, so that a file the turn did not make or change can be told apart.
 * Empty when the ID breaks the thread ID rule, or the folder does not exist.
 */
export function imageFiles(home, threadId) {
  const files = new Map();
  if (!ID.test(String(threadId))) return files;
  let brain;
  let names;
  try {
    // ~/.gemini by its real path, so that a symlinked ~/.gemini works (the copy refuses a source path through a
    // user's link, as for -i). Each part below it must be a real folder: a link there could lead to any folder.
    brain = realPath(path.join(home, ".gemini"));
    for (const part of ["antigravity-cli", "brain", threadId]) {
      brain = path.join(brain, part);
      if (!fs.lstatSync(brain).isDirectory()) return files;
    }
    names = fs.readdirSync(brain);
  } catch {
    return files;
  }
  for (const name of names) {
    if (!IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())) continue;
    const file = path.join(brain, name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat?.isFile() && stat.size > 0) files.set(file, `${stat.size}:${stat.mtimeMs}:${stat.ino}`);
  }
  return files;
}

/**
 * Copies each image file of the conversation that is new or changed since
 * `before` (a map from imageFiles) into `outDir`, in name order. A name that
 * `outDir` already has gets -2, -3 and so on before the extension; no file is
 * overwritten. `onCopy(path)` is called after each copy. A copy that fails
 * throws the `internal` error, which names the file.
 */
export function exportImages(home, threadId, before, outDir, onCopy = () => {}) {
  const made = [...imageFiles(home, threadId)].filter(([file, stamp]) => before.get(file) !== stamp).map(([file]) => file).sort();
  for (const file of made) {
    const ext = path.extname(file);
    const stem = path.basename(file, ext);
    for (let n = 1; ; n++) {
      const dest = path.join(outDir, n === 1 ? `${stem}${ext}` : `${stem}-${n}${ext}`);
      try {
        copyRegularFile(file, dest, { flag: "image", maxMediaBytes: Infinity });
      } catch (err) {
        if (err.code === "EEXIST") continue;
        throw new ExecError("internal", `The image ${file} could not be copied into ${outDir}: ${err.message}`);
      }
      onCopy(dest);
      break;
    }
  }
}
