import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LINES } from "../src/lines.ts";
import { RELEASE } from "../src/release.ts";

test("bugfix is build, simplify, converge, release", () => {
  assert.deepEqual(LINES.bugfix, ["fx-build", "fx-simplify", "fx-converge", "fx-release"]);
});

test("feature cuts before it builds", () => {
  assert.deepEqual(LINES.feature, ["fx-cut", "fx-build", "fx-simplify", "fx-converge", "fx-release"]);
});

test("every station of every line has its prose file, but fx-release, which runs no model and has none", () => {
  for (const station of new Set(Object.values(LINES).flat())) {
    assert.equal(existsSync(fileURLToPath(new URL(`../stations/${station}.md`, import.meta.url))), station !== RELEASE, station);
  }
});
