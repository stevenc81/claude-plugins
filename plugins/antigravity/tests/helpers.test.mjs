import { test } from "node:test";
import assert from "node:assert/strict";
import { pathsInside } from "./helpers.mjs";

const BRAIN = "/Users/me/.gemini/antigravity-cli/brain/tid-123";

test("pathsInside finds the paths under a folder in an answer: plain, in backticks, in parentheses, and in file:// links", () => {
  const found = (text) => pathsInside(text, BRAIN);
  assert.deepEqual(found(`The image is at \`${BRAIN}/red_cube_17.jpg\`.`), [`${BRAIN}/red_cube_17.jpg`]);
  assert.deepEqual(found(`Saved: ${BRAIN}/cube.png, done`), [`${BRAIN}/cube.png`]);
  assert.deepEqual(found(`Here is the image: [cube.png](file://${BRAIN}/cube.png)`), [`${BRAIN}/cube.png`]);
  assert.deepEqual(found(`[${BRAIN}/a.png](file://${BRAIN}/a.png)`), [`${BRAIN}/a.png`, `${BRAIN}/a.png`]);
  assert.deepEqual(found(`(${BRAIN}/x.jpg)`), [`${BRAIN}/x.jpg`]);
  assert.deepEqual(found("no path here"), []);
  assert.deepEqual(found(`${BRAIN}4/x.jpg and ${BRAIN}`), [], "another folder, and the folder itself");
});
