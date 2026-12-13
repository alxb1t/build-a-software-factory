import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOutcome } from "../src/outcome.ts";

const file = (content: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "fx-outcome-")), "o.json");
  writeFileSync(path, content);
  return path;
};

test("a valid outcome is read as written", () => {
  const o = { station: "fx-build", status: "done", why: "built", data: { commits: 1 } };
  assert.deepEqual(readOutcome(file(JSON.stringify(o)), "fx-build"), o);
});

test("a missing outcome file is a halt", () => {
  assert.deepEqual(readOutcome("/nonexistent/o.json", "fx-build"),
    { station: "fx-build", status: "halt", why: "the station wrote no outcome" });
});

const malformed: [string, string, RegExp][] = [
  ["not JSON", "{oops", /no outcome: not JSON/],
  ["not an object", "[1]", /no outcome: not an object/],
  ["a bad status", JSON.stringify({ station: "fx-build", status: "finished" }), /status/],
  ["another station's", JSON.stringify({ station: "fx-cut", status: "done" }), /fx-cut/],
  ["a why that is not text", JSON.stringify({ station: "fx-build", status: "done", why: 3 }), /why/],
  ["data that is not an object", JSON.stringify({ station: "fx-build", status: "done", data: [] }), /data/],
  ["an unknown key", JSON.stringify({ station: "fx-build", status: "done", verdict: "ok" }), /verdict/],
];

for (const [name, content, why] of malformed) {
  test(`an outcome that is ${name} is a halt`, () => {
    const o = readOutcome(file(content), "fx-build");
    assert.equal(o.status, "halt");
    assert.equal(o.station, "fx-build");
    assert.match(o.why ?? "", /^the station wrote no outcome/);
    assert.match(o.why ?? "", why);
  });
}
