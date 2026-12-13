import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileSink, logPath, openLog, readEvents, type Event, type Sink } from "../src/log.ts";

const clock = () => new Date("2026-12-13T10:00:00.000Z");
const temp = () => mkdtempSync(join(tmpdir(), "fx-log-"));

test("the log lives under .tmp/factory/runs/<issue>.jsonl of the target checkout", () => {
  assert.equal(logPath("/repo", "42"), "/repo/.tmp/factory/runs/42.jsonl");
});

test("every event carries ts, issue, line and event, then its own fields", () => {
  const seen: Event[] = [];
  const log = openLog({ issue: "7", line: "bugfix", clock, sinks: [{ write: (e) => seen.push(e) }] });
  log("station.started", { station: "fx-build", model: "sonnet" });
  assert.deepEqual(seen, [
    { ts: "2026-12-13T10:00:00.000Z", issue: "7", line: "bugfix", event: "station.started", station: "fx-build", model: "sonnet" },
  ]);
});

test("the file sink appends one JSON line per event, creating the folders", () => {
  const path = join(temp(), "a", "b", "1.jsonl");
  const log = openLog({ issue: "1", line: "bugfix", clock, sinks: [fileSink(path)] });
  log("run.started", {});
  log("run.finished", {});
  const lines = readFileSync(path, "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[1]).event, "run.finished");
});

test("readEvents reads the events back, and a missing log is an empty one", () => {
  const dir = temp();
  const path = join(dir, "1.jsonl");
  assert.deepEqual(readEvents(path), []);
  openLog({ issue: "1", line: "bugfix", clock, sinks: [fileSink(path)] })("run.started", {});
  assert.equal(readEvents(path)[0].event, "run.started");
});

test("a sink that throws never fails the run: the failure goes to stderr and the other sinks still write", (t) => {
  const errors: unknown[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => errors.push(args.join(" ")));
  const seen: Event[] = [];
  const broken: Sink = { write: () => { throw new Error("disk full"); } };
  const log = openLog({ issue: "1", line: "bugfix", clock, sinks: [broken, { write: (e) => seen.push(e) }] });
  assert.doesNotThrow(() => log("run.started", {}));
  assert.equal(seen.length, 1);
  assert.match(String(errors[0]), /disk full/);
});

test("a last line that does not parse is ignored with one warning on stderr", (t) => {
  const warn = t.mock.method(console, "error", () => {});
  const path = join(temp(), "1.jsonl");
  writeFileSync(path, `${JSON.stringify({ event: "run.started" })}\n{"event": "stati`);
  assert.deepEqual(readEvents(path), [{ event: "run.started" }]);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /1\.jsonl/);
});

test("a bad line anywhere is skipped with one warning naming the file and the line number, once per process", (t) => {
  const warn = t.mock.method(console, "error", () => {});
  const path = join(temp(), "1.jsonl");
  const good = (event: string) => JSON.stringify({ event });
  writeFileSync(path, `${good("a")}\nnot json\nnull\n{"event":3}\n${good("b")}\n`);
  for (let i = 0; i < 3; i++) assert.deepEqual(readEvents(path), [{ event: "a" }, { event: "b" }]);
  const lines = warn.mock.calls.map((c) => String(c.arguments[0]));
  assert.equal(lines.length, 3, "lines 2, 3 and 4, each once");
  for (const [i, n] of [2, 3, 4].entries()) assert.ok(lines[i].includes(path) && lines[i].includes(`line ${n}`), lines[i]);
});

test("the file sink starts its event on a fresh line after a torn last line", () => {
  const path = join(temp(), "1.jsonl");
  writeFileSync(path, `${JSON.stringify({ event: "a" })}\n{"event": "sta`);
  fileSink(path).write({ ts: "t", issue: "1", line: "bugfix", event: "b" });
  const lines = readFileSync(path, "utf8").split("\n");
  assert.equal(lines[1], '{"event": "sta');
  assert.equal(JSON.parse(lines[2]).event, "b");
});
