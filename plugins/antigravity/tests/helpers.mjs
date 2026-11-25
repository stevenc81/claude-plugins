// Shared by the unit tests.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

/** A check for assert.throws: a usage error (exit 2) whose message matches `pattern`. */
export const isUsage = (pattern) => (err) => err.reason === "usage" && err.exitCode === 2 && pattern.test(err.message);

/** A made-up conversation ID in the form agy uses, never one of a real conversation. */
export const THREAD = "5e5e5e5e-0000-4000-8000-000000000001";

/** The names in `dir`, sorted, each with its text, or "(not a file)". */
export const listing = (dir) =>
  Object.fromEntries(fs.readdirSync(dir).sort().map((name) => [name, fs.lstatSync(path.join(dir, name)).isFile() ? fs.readFileSync(path.join(dir, name), "utf8") : "(not a file)"]));
