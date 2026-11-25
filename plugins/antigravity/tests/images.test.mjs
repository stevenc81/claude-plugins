import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exportImages, imageFiles } from "../scripts/lib/images.mjs";
import { ExecError } from "../scripts/lib/errors.mjs";
import { THREAD, listing, makeDirs, tempDir } from "./helpers.mjs";


// The copies that exportImages makes, from its onCopy calls. It returns nothing.
const exported = (...args) => {
  const copies = [];
  assert.equal(exportImages(...args, (copy) => copies.push(copy)), undefined);
  return copies;
};

// A temp home with agy's folder for THREAD, and an out folder. Never the real ~/.gemini.
function setup(t) {
  const base = tempDir(t);
  const [home, out] = makeDirs(base, "home", "out");
  const [brain] = makeDirs(home, `.gemini/antigravity-cli/brain/${THREAD}`);
  return { base, home, out, brain };
}


test("imageFiles: the regular, non-empty image files at the top of the thread's folder, by real path, with size, time and inode", (t) => {
  const { base, home, brain } = setup(t);
  for (const name of ["a.png", "b.JPG", "c.jpeg", "d.webp", "e.gif"]) fs.writeFileSync(path.join(brain, name), `image ${name}`);
  fs.writeFileSync(path.join(brain, "notes.txt"), "not an image");
  fs.writeFileSync(path.join(brain, "empty.png"), "");
  fs.mkdirSync(path.join(brain, "folder.png"));
  fs.mkdirSync(path.join(brain, "sub"));
  fs.writeFileSync(path.join(brain, "sub", "deep.png"), "below the top level");
  fs.writeFileSync(path.join(base, "elsewhere.png"), "outside");
  fs.symlinkSync(path.join(base, "elsewhere.png"), path.join(brain, "link.png"));
  const files = imageFiles(home, THREAD);
  assert.deepEqual([...files.keys()].sort(), ["a.png", "b.JPG", "c.jpeg", "d.webp", "e.gif"].map((name) => path.join(brain, name)));
  const stat = fs.lstatSync(path.join(brain, "a.png"));
  assert.equal(files.get(path.join(brain, "a.png")), `${stat.size}:${stat.mtimeMs}:${stat.ino}`);

  const upper = "5E5E5E5E-0000-4000-8000-00000000000A"; // a thread of its own, in upper case
  const [upperBrain] = makeDirs(path.dirname(brain), upper);
  fs.writeFileSync(path.join(upperBrain, "u.png"), "u");
  assert.deepEqual([...imageFiles(home, upper).keys()], [path.join(upperBrain, "u.png")], "the thread ID rule allows any letter case");
  const [other] = makeDirs(path.dirname(brain), "conv_7-B");
  fs.writeFileSync(path.join(other, "o.png"), "o");
  assert.deepEqual([...imageFiles(home, "conv_7-B").keys()], [path.join(other, "o.png")], "an ID that the thread ID rule allows, though not a UUID");
  for (const id of [null, "../brain", `${THREAD}/..`, "", ".", "a b"]) assert.equal(imageFiles(home, id).size, 0, String(id));
  assert.equal(imageFiles(home, "00000000-0000-4000-8000-000000000000").size, 0, "no folder for that thread");
  assert.equal(imageFiles(path.join(base, "no-home"), THREAD).size, 0, "no agy folder at all");
});

test("imageFiles finds the folder through a symlinked ~/.gemini, and keys the files by their real paths", (t) => {
  const { base, home } = setup(t);
  const [real] = makeDirs(base, `real-gemini/antigravity-cli/brain/${THREAD}`);
  fs.rmSync(path.join(home, ".gemini"), { recursive: true });
  fs.symlinkSync(path.join(base, "real-gemini"), path.join(home, ".gemini"));
  fs.writeFileSync(path.join(real, "a.png"), "a");
  assert.deepEqual([...imageFiles(home, THREAD).keys()], [path.join(real, "a.png")]);
});

test("imageFiles finds nothing when antigravity-cli, brain or the thread folder is a symlink or not a folder", (t) => {
  for (const part of ["antigravity-cli", "brain", THREAD]) {
    for (const kind of ["a symlink", "a file"]) {
      const { base, home, out, brain } = setup(t);
      const at = { "antigravity-cli": path.join(home, ".gemini", "antigravity-cli"), brain: path.dirname(brain), [THREAD]: brain }[part];
      // What the link leads to has the same layout below it, with an image: a folder the user did not give.
      const below = path.relative(at, brain);
      const [target] = makeDirs(base, path.join("elsewhere", below));
      fs.writeFileSync(path.join(target, "secret.png"), "not agy's");
      fs.rmSync(at, { recursive: true });
      if (kind === "a symlink") fs.symlinkSync(path.join(base, "elsewhere"), at);
      else fs.writeFileSync(at, "a file");
      assert.equal(imageFiles(home, THREAD).size, 0, `${part} is ${kind}`);
      assert.deepEqual(exported(home, THREAD, new Map(), out), [], `${part} is ${kind}`);
      assert.deepEqual(fs.readdirSync(out), []);
    }
  }
});

test("imageFiles finds nothing in a thread folder that cannot be listed", { skip: process.getuid() === 0 }, (t) => {
  const { home, out, brain } = setup(t);
  fs.writeFileSync(path.join(brain, "a.png"), "a");
  fs.chmodSync(brain, 0o000);
  try {
    assert.equal(imageFiles(home, THREAD).size, 0);
    assert.deepEqual(exported(home, THREAD, new Map(), out), []);
  } finally {
    fs.chmodSync(brain, 0o700);
  }
  assert.equal(imageFiles(home, THREAD).size, 1, "listed once it can be");
});

test("exportImages copies the new and the changed images, in name order, and leaves the unchanged ones and agy's folder as they are", (t) => {
  const { home, out, brain } = setup(t);
  fs.writeFileSync(path.join(brain, "old.png"), "old");
  fs.writeFileSync(path.join(brain, "changed.png"), "before");
  const before = imageFiles(home, THREAD);
  fs.writeFileSync(path.join(brain, "changed.png"), "after, longer");
  fs.writeFileSync(path.join(brain, "new.jpg"), "new");
  fs.writeFileSync(path.join(brain, "another.gif"), "another");
  const agyBefore = listing(brain);
  assert.deepEqual(exported(home, THREAD, before, out), ["another.gif", "changed.png", "new.jpg"].map((name) => path.join(out, name)), "onCopy gets each copy, in order");
  assert.deepEqual(listing(out), { "another.gif": "another", "changed.png": "after, longer", "new.jpg": "new" });
  assert.deepEqual(listing(brain), agyBefore, "agy's folder is not changed");
  assert.deepEqual(exported(home, THREAD, imageFiles(home, THREAD), out), [], "nothing new");
  const [empty] = makeDirs(path.dirname(out), "out2");
  assert.deepEqual(exported(home, THREAD, new Map(), empty), ["another.gif", "changed.png", "new.jpg", "old.png"].map((name) => path.join(empty, name)), "with an empty before, every image counts, as for a new thread");
});

test("exportImages: a name that the folder has gets -2, -3 before the extension, and no file in it is overwritten", (t) => {
  const { base, home, out, brain } = setup(t);
  fs.writeFileSync(path.join(brain, "cube.png"), "new cube");
  fs.writeFileSync(path.join(brain, "icon.final.jpg"), "new icon");
  fs.writeFileSync(path.join(brain, "plain.gif"), "new plain");
  fs.writeFileSync(path.join(out, "cube.png"), "mine 1");
  fs.writeFileSync(path.join(out, "cube-2.png"), "mine 2");
  fs.symlinkSync(path.join(base, "not-yet"), path.join(out, "icon.final.jpg")); // a dangling link counts as taken
  fs.mkdirSync(path.join(out, "plain.gif"));
  assert.deepEqual(exported(home, THREAD, new Map(), out), ["cube-3.png", "icon.final-2.jpg", "plain-2.gif"].map((name) => path.join(out, name)));
  assert.equal(fs.readFileSync(path.join(out, "cube.png"), "utf8"), "mine 1");
  assert.equal(fs.readFileSync(path.join(out, "cube-2.png"), "utf8"), "mine 2");
  assert.equal(fs.readFileSync(path.join(out, "cube-3.png"), "utf8"), "new cube");
  assert.ok(fs.lstatSync(path.join(out, "icon.final.jpg")).isSymbolicLink() && !fs.existsSync(path.join(base, "not-yet")), "the link is not followed");
});

test("exportImages: a copy that fails throws the internal error, which names the file; the copies before it stay", { skip: process.getuid() === 0 }, (t) => {
  const { home, out, brain } = setup(t);
  fs.writeFileSync(path.join(brain, "a.png"), "a");
  fs.writeFileSync(path.join(brain, "z.png"), "z");
  fs.chmodSync(path.join(brain, "z.png"), 0o000);
  const seen = [];
  try {
    assert.throws(
      () => exportImages(home, THREAD, new Map(), out, (copy) => seen.push(copy)),
      (err) => err instanceof ExecError && err.reason === "internal" && err.exitCode === 1 && err.message.includes(path.join(brain, "z.png")) && /EACCES/.test(err.message)
    );
  } finally {
    fs.chmodSync(path.join(brain, "z.png"), 0o600);
  }
  assert.deepEqual(seen, [path.join(out, "a.png")]);
  assert.deepEqual(fs.readdirSync(out), ["a.png"], "no partial copy of z.png");
  // An out folder that cannot be written.
  const [locked] = makeDirs(path.dirname(out), "locked");
  fs.chmodSync(locked, 0o500);
  try {
    assert.throws(() => exportImages(home, THREAD, new Map(), locked), (err) => err.reason === "internal" && err.message.includes(path.join(brain, "a.png")) && /EACCES/.test(err.message));
  } finally {
    fs.chmodSync(locked, 0o700);
  }
});

test("exportImages copies an image of any size: the 24 MB cap is for -i only", (t) => {
  const { home, out, brain } = setup(t);
  const big = path.join(brain, "big.png");
  fs.writeFileSync(big, "");
  fs.truncateSync(big, 24_000_001);
  assert.deepEqual(exported(home, THREAD, new Map(), out), [path.join(out, "big.png")]);
  assert.equal(fs.statSync(path.join(out, "big.png")).size, 24_000_001);
});
