// Shared by the unit tests.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isInside } from "../scripts/lib/policy.mjs";

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A new temp folder, as a real path. It is removed when the test `t` ends. */
export function tempDir(t, prefix = "antigravity-test-") {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Makes the folders `names` in `base` and returns their paths. */
export function makeDirs(base, ...names) {
  return names.map((name) => {
    const dir = path.join(base, name);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  });
}

/** The options that parseArgs gives for `exec` with no flags, plus `fields`. */
export function execOptions(fields = {}) {
  return { project: null, mode: "read-only", addDirs: [], readRoots: [], ...fields };
}

/**
 * The absolute paths in `text` that lie under `folder`, with trailing punctuation cut. `file://` is cut first, so a
 * Markdown link to a file counts. The live test A31 uses it on the answer.
 */
export function pathsInside(text, folder) {
  return [...String(text).replaceAll("file://", "").matchAll(/\/[^\s`'"()<>[\]]+/g)]
    .map((m) => m[0].replace(/[.,;:]+$/, ""))
    .filter((p) => isInside(p, folder) && p !== folder);
}
