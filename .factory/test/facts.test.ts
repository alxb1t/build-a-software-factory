import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadFacts, readFacts } from "../src/facts.ts";
import type { Event } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import { writeWork } from "../src/work.ts";

let n = 0;
const ev = (event: string, fields: Record<string, unknown> = {}): Event =>
  ({ ts: `2026-12-13T10:00:0${n++ % 10}.000Z`, issue: "1", line: "bugfix", event, ...fields });

test("an empty log is a run with no history", () => {
  assert.deepEqual(readFacts("bugfix", []), { line: "bugfix", history: [], phases: [] });
});

test("the history is the station.finished events, in order, as outcomes", () => {
  const facts = readFacts("bugfix", [
    ev("run.started"),
    ev("station.started", { station: "fx-build", model: "sonnet" }),
    ev("station.finished", { station: "fx-build", status: "done", why: "built", seconds: 3, data: { commits: 2 } }),
    ev("station.started", { station: "fx-converge" }),
    ev("station.finished", { station: "fx-converge", status: "halt", why: "red" }),
    ev("halt", { station: "fx-converge", why: "red", needs: "x" }),
  ]);
  assert.deepEqual(facts.history, [
    { station: "fx-build", status: "done", why: "built", data: { commits: 2 } },
    { station: "fx-converge", status: "halt", why: "red" },
  ]);
});

test("halt.cleared drops the halt and ask outcomes before it, so the station runs again", () => {
  const facts = readFacts("bugfix", [
    ev("station.finished", { station: "fx-build", status: "done" }),
    ev("station.finished", { station: "fx-converge", status: "halt", why: "red" }),
    ev("halt", { station: "fx-converge", why: "red", needs: "x" }),
    ev("halt.cleared"),
  ]);
  assert.deepEqual(facts.history, [{ station: "fx-build", status: "done" }]);
});

test("a halt after the clearing stays", () => {
  const facts = readFacts("bugfix", [
    ev("station.finished", { station: "fx-build", status: "halt", why: "a" }),
    ev("halt.cleared"),
    ev("station.finished", { station: "fx-build", status: "halt", why: "b" }),
  ]);
  assert.deepEqual(facts.history, [{ station: "fx-build", status: "halt", why: "b" }]);
});

test("manual station events are left out of the history", () => {
  const facts = readFacts("bugfix", [
    ev("station.finished", { station: "fx-release", status: "done", manual: true }),
    ev("station.finished", { station: "fx-build", status: "done" }),
  ]);
  assert.deepEqual(facts.history.map((o) => o.station), ["fx-build"]);
});

test("an outcome carries the phase of its event", () => {
  const facts = readFacts("bugfix", [
    ev("station.finished", { station: "fx-build", phase: "2", status: "done" }),
  ]);
  assert.deepEqual(facts.history, [{ station: "fx-build", status: "done", phase: "2" }]);
});

test("loadFacts takes the phases from the run's work order, and none when there is no work order", () => {
  const cwd = mkdtempSync(join(tmpdir(), "fx-facts-"));
  assert.deepEqual(loadFacts(cwd, "5", "bugfix", []), { line: "bugfix", history: [], phases: [], work: workPath(cwd, "5") });
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: [
    { id: "1", title: "A", detail: "", proof: "test", model: "haiku" }, { id: "2", title: "B", detail: "", proof: "none" }] });
  assert.deepEqual(loadFacts(cwd, "5", "bugfix", []).phases, [{ id: "1", model: "haiku" }, { id: "2" }]);
});
