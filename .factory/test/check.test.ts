import { test } from "node:test";
import assert from "node:assert/strict";
import { checkIssue, checkStation, UsageError } from "../src/check.ts";
import { logPath } from "../src/log.ts";

test("an issue is a plain name: letters, digits, dash, underscore, no dot at all", () => {
  for (const ok of ["5", "644", "a-b_c", "A1"]) assert.equal(checkIssue(ok), ok);
  for (const bad of ["", ".x", "-x", "1.jsonl", "1.lock", "a.b", "a/b", "../x", "1..2", "a b", "a\\b", "x\n"]) {
    assert.throws(() => checkIssue(bad), UsageError, JSON.stringify(bad));
  }
});

test("a station is a station of a known line", () => {
  assert.equal(checkStation("fx-build"), "fx-build");
  for (const bad of ["../README", "fx-nothing", ""]) assert.throws(() => checkStation(bad), UsageError, bad);
});

test("the function that builds the log path refuses an issue that would escape", () => {
  assert.throws(() => logPath("/repo", "../../x"), UsageError);
});
