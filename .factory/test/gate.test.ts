import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UsageError } from "../src/check.ts";
import { runGate } from "../src/gate.ts";
import type { Event, Sink } from "../src/log.ts";
import { exec, type Exec, type ExecJob } from "../src/ports/exec.ts";
import type { Git } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";

const profile = parseProfile({
  name: "t",
  defaultBranch: "main",
  gate: { phase: ["lint", "unit", "types"], whole: ["all"], secrets: ["scan"] },
  gateStepTimeoutMinutes: 2,
});

// A fake exec: a result for each command by name, and the jobs it was given.
function fakeExec(results: Record<string, { exitCode: number; output?: string; seconds?: number }>) {
  const jobs: ExecJob[] = [];
  const exec: Exec = async (job) => {
    jobs.push(job);
    const r = results[job.command] ?? { exitCode: 0 };
    return { exitCode: r.exitCode, seconds: r.seconds ?? 0.5, output: r.output ?? `${job.command} output\n` };
  };
  return { exec, jobs };
}

// A fake git: heads and cleanliness are read in turn, the last one repeating.
function fakeGit(heads: string[] = ["a".repeat(40)], clean: boolean[] = [true]): Git {
  let h = 0, c = 0;
  return {
    topLevel: async (cwd) => cwd,
    head: async () => heads[Math.min(h++, heads.length - 1)],
    isClean: async () => clean[Math.min(c++, clean.length - 1)],
  };
}

const clock = () => new Date("2026-12-13T10:00:00.000Z");
const temp = () => mkdtempSync(join(tmpdir(), "fx-gate-"));

function setup(results = {}, git = fakeGit()) {
  const cwd = temp();
  const { exec, jobs } = fakeExec(results);
  const go = (tier = "phase", extra: Record<string, unknown> = {}) => runGate({ tier, profile, cwd, exec, git, clock, ...extra });
  return { cwd, jobs, go };
}

test("all steps ok: the result is ok and clean, with the head and the time", async () => {
  const { go } = setup();
  const r = await go();
  assert.equal(r.tier, "phase");
  assert.equal(r.at, "2026-12-13T10:00:00.000Z");
  assert.equal(r.head, "a".repeat(40));
  assert.equal(r.ok, true);
  assert.equal(r.clean, true);
  assert.deepEqual(r.steps.map((s) => [s.step, s.status, s.exitCode, s.seconds]), [
    ["lint", "ok", 0, 0.5], ["unit", "ok", 0, 0.5], ["types", "ok", 0, 0.5],
  ]);
});

test("each step runs in cwd with the profile's step timeout and its log file, one after another", async () => {
  const { go, jobs, cwd } = setup();
  await go();
  assert.deepEqual(jobs, ["lint", "unit", "types"].map((command, i) => ({ command, cwd, timeoutSeconds: 120, outputFile: join(cwd, `.tmp/factory/gate/phase/${i + 1}.log`) })));
});

test("a red step does not stop the steps after it", async () => {
  const { go, jobs } = setup({ unit: { exitCode: 1 } });
  const r = await go();
  assert.equal(jobs.length, 3);
  assert.deepEqual(r.steps.map((s) => s.status), ["ok", "red", "ok"]);
  assert.equal(r.ok, false);
});

test("exit 127 is not-run, never ok, and makes the gate not ok", async () => {
  const { go } = setup({ types: { exitCode: 127 } });
  const r = await go();
  assert.equal(r.steps[2].status, "not-run");
  assert.equal(r.steps[2].exitCode, 127);
  assert.equal(r.ok, false);
});

test("a timeout (exit 124) is red", async () => {
  const { go } = setup({ lint: { exitCode: 124 } });
  assert.equal((await go()).steps[0].status, "red");
});

test("every step's whole output goes to its own log, numbered from 1", async () => {
  const { go, cwd } = setup({ unit: { exitCode: 1, output: "line 1\nboom\n" } });
  const r = await go();
  assert.deepEqual(r.steps.map((s) => s.log), [1, 2, 3].map((k) => `.tmp/factory/gate/phase/${k}.log`));
  assert.equal(readFileSync(join(cwd, r.steps[1].log), "utf8"), "line 1\nboom\n");
  assert.equal(readFileSync(join(cwd, r.steps[0].log), "utf8"), "lint output\n");
});

test("the result is also written to <tier>.json, without the steps' tails", async () => {
  const { go, cwd } = setup({ unit: { exitCode: 1 } });
  const r = await go("phase");
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, ".tmp/factory/gate/phase.json"), "utf8")), { ...r, steps: r.steps.map(({ tail, ...rest }) => rest) });
  await go("secrets");
  assert.equal(JSON.parse(readFileSync(join(cwd, ".tmp/factory/gate/secrets.json"), "utf8")).tier, "secrets");
  assert.equal(JSON.parse(readFileSync(join(cwd, ".tmp/factory/gate/phase.json"), "utf8")).tier, "phase", "a tier leaves the others alone");
});

test("a second run replaces the first one's record and logs", async () => {
  const { go, cwd } = setup();
  await go();
  const again = await runGate({ tier: "phase", profile: { ...profile, gate: { ...profile.gate, phase: ["lint"] } }, cwd,
    exec: fakeExec({}).exec, git: fakeGit(), clock });
  assert.equal(again.steps.length, 1);
  assert.equal(existsSync(join(cwd, ".tmp/factory/gate/phase/2.log")), false, "no log of the old run is left");
});

test("clean is false when the tree is dirty at the start", async () => {
  const { go } = setup({}, fakeGit(undefined, [false, true]));
  const r = await go();
  assert.equal(r.clean, false);
  assert.equal(r.ok, true, "dirt is not a red step; the record says it");
});

test("clean is false when the tree is dirty at the end", async () => {
  const { go } = setup({}, fakeGit(undefined, [true, false]));
  assert.equal((await go()).clean, false);
});

test("clean is false when HEAD moved, and head is the sha at the start", async () => {
  const { go } = setup({}, fakeGit(["a".repeat(40), "b".repeat(40)]));
  const r = await go();
  assert.equal(r.clean, false);
  assert.equal(r.head, "a".repeat(40));
});

test("an unknown tier is a usage error and runs nothing", async () => {
  const { go, jobs, cwd } = setup();
  await assert.rejects(go("nope"), (e: Error) => e instanceof UsageError && /nope/.test(e.message) && /phase/.test(e.message));
  await assert.rejects(go("../x"), UsageError);
  assert.equal(jobs.length, 0);
  assert.equal(existsSync(join(cwd, ".tmp")), false);
});

function collect(): { events: Event[]; sink: Sink } {
  const events: Event[] = [];
  return { events, sink: { write: (e) => void events.push(e) } };
}

test("with sinks, issue and line the events come in order, with their fields", async () => {
  const { go } = setup({ unit: { exitCode: 1, seconds: 2 }, types: { exitCode: 127 } });
  const { events, sink } = collect();
  await go("phase", { sinks: [sink], issue: "12", line: "bugfix" });
  assert.deepEqual(events.map((e) => e.event), ["gate.started", "gate.step", "gate.step", "gate.step", "gate.finished"]);
  assert.ok(events.every((e) => e.issue === "12" && e.line === "bugfix" && e.ts === "2026-12-13T10:00:00.000Z"));
  const { ts, issue, line, event, ...started } = events[0];
  assert.deepEqual(started, { tier: "phase", head: "a".repeat(40) });
  assert.deepEqual(events.slice(1, 4).map(({ ts, issue, line, event, ...f }) => f), [
    { tier: "phase", step: "lint", status: "ok", exitCode: 0, seconds: 0.5 },
    { tier: "phase", step: "unit", status: "red", exitCode: 1, seconds: 2 },
    { tier: "phase", step: "types", status: "not-run", exitCode: 127, seconds: 0.5 },
  ]);
  const { ts: t, issue: i, line: l, event: ev, ...finished } = events[4];
  assert.deepEqual(finished, { tier: "phase", ok: false, clean: true, red: 1, notRun: 1 });
});

test("without sinks, issue or line nothing is logged", async () => {
  const { go } = setup();
  const { events, sink } = collect();
  await go("phase", { sinks: [sink] });
  await go("phase", { sinks: [sink], issue: "12" });
  await go("phase", { issue: "12", line: "bugfix" });
  assert.equal(events.length, 0);
});

test("a sink that throws never fails the gate", async () => {
  const { go } = setup();
  const bad: Sink = { write() { throw new Error("disk full"); } };
  const { events, sink } = collect();
  const errors: unknown[][] = [];
  const original = console.error;
  console.error = (...a) => void errors.push(a);
  try {
    const r = await go("phase", { sinks: [bad, sink], issue: "12", line: "bugfix" });
    assert.equal(r.ok, true);
  } finally {
    console.error = original;
  }
  assert.equal(events.length, 5, "the other sink still gets every event");
});

test("a step that deletes .tmp still ends with a record: the step red, the next one ok", async () => {
  const cwd = temp();
  const own = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["rm -rf .tmp; exit 1", "true"], whole: ["true"] } });
  const r = await runGate({ tier: "phase", profile: own, cwd, exec, git: fakeGit(), clock });
  assert.deepEqual(r.steps.map((s) => s.status), ["red", "ok"]);
  assert.equal(JSON.parse(readFileSync(join(cwd, ".tmp/factory/gate/phase.json"), "utf8")).ok, false);
  assert.equal(existsSync(join(cwd, r.steps[1].log)), true);
});

test("a gate that is interrupted leaves no record of the tier, not the old one", async () => {
  const { go, cwd } = setup();
  await go();
  assert.equal(existsSync(join(cwd, ".tmp/factory/gate/phase.json")), true);
  const broken: Exec = async () => { throw new Error("interrupted"); };
  await assert.rejects(runGate({ tier: "phase", profile, cwd, exec: broken, git: fakeGit(), clock }), /interrupted/);
  assert.equal(existsSync(join(cwd, ".tmp/factory/gate/phase.json")), false);
});
