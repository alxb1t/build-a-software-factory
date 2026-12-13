import { test } from "node:test";
import { openingPullRequests, withOrigin } from "./fake-gh.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import type { StationJob, StationResult, StationRunner } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";

const noFindings = (job: { prompt: string }) => {
  const path = /Write the findings to `([^`]+)`/.exec(job.prompt)?.[1];
  if (path !== undefined) writeFileSync(path, "[]");
};

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-simplify-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["test ! -e red.txt"], whole: ["true"] } });
const github = { ...openingPullRequests, issue: async () => ({ title: "T", body: "" }) };

const commit = (cwd: string, file: string, text = `${file}\n`) => {
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", `Add ${file}`);
};

type Simplify = (cwd: string) => { outcome?: object; result?: Partial<StationResult> } | void;

async function go(simplify: Simplify, checks = true) {
  const cwd = repo();
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "test" }] });
  const jobs: StationJob[] = [];
  const runner: StationRunner = async (job) => {
    jobs.push(job);
    let outcome: object = { station: job.station, status: "done", why: `${job.station} did its job` };
    let result: Partial<StationResult> = {};
    if (job.station === "fx-build") commit(job.cwd, "a.txt");
    if (job.station === "fx-simplify") ({ outcome = outcome, result = {} } = simplify(job.cwd) ?? {});
    noFindings(job);
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, ...outcome }));
    return { exitCode: 0, seconds: 1, ...result };
  };
  const decision = await run({ issue: "5", line: "bugfix", profile, runner, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks });
  const events = readEvents(logPath(cwd, "5"));
  const simplified = events.filter((e) => e.station === "fx-simplify" || e.event === "simplify.dropped");
  const finished = simplified.find((e) => e.event === "station.finished")!;
  return { cwd, decision, events, jobs, simplified, finished, names: simplified.map((e) => e.event) };
}

const stations = (jobs: StationJob[]) => jobs.map((j) => j.station);
const clean = (cwd: string) => git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory") === "";

test("a simplify that holds every check is kept, with its own why, and the line goes on", async () => {
  const { cwd, decision, jobs, finished, names, simplified } = await go((dir) => commit(dir, "b.txt"));
  assert.deepEqual(decision, { kind: "done" });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add b.txt");
  assert.deepEqual([finished.status, finished.why], ["done", "fx-simplify did its job"]);
  assert.deepEqual(names, ["station.started", "station.checked", "station.finished"]);
  assert.deepEqual(simplified.find((e) => e.event === "station.checked")!.failed, []);
  assert.deepEqual(stations(jobs), ["fx-build", "fx-simplify", "fx-converge"]);
});

test("lean already, with no new commit, is a pass and the gate is not run again", async () => {
  const { cwd, decision, events, finished, names } = await go(() => ({ outcome: { status: "done", why: "lean already" } }));
  assert.deepEqual(decision, { kind: "done" });
  assert.deepEqual([finished.status, finished.why], ["done", "lean already"]);
  assert.ok(!names.includes("simplify.dropped"));
  assert.equal(events.filter((e) => e.event === "gate.started" && e.tier === "phase").length, 1, "only fx-build's phase ran the gate");
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add a.txt");
});

test("a simplify that turns the gate red is dropped: the commit is gone and the line goes on", async () => {
  const { cwd, decision, jobs, finished, simplified } = await go((dir) => commit(dir, "red.txt"));
  assert.deepEqual(decision, { kind: "done" });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add a.txt");
  assert.equal(existsSync(join(cwd, "red.txt")), false);
  assert.deepEqual([finished.status, finished.why], ["done", "nothing kept: gate: the gate's phase tier is not ok: test ! -e red.txt"]);
  assert.equal(simplified.find((e) => e.event === "simplify.dropped")!.why, "gate: the gate's phase tier is not ok: test ! -e red.txt");
  assert.deepEqual(stations(jobs), ["fx-build", "fx-simplify", "fx-converge"]);
});

test("uncommitted leftovers drop the whole simplify, its commit too", async () => {
  const { cwd, decision, finished, simplified } = await go((dir) => { commit(dir, "b.txt"); writeFileSync(join(dir, "loose.txt"), "x\n"); writeFileSync(join(dir, "a.txt"), "edited\n"); });
  assert.deepEqual(decision, { kind: "done" });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add a.txt");
  assert.equal(existsSync(join(cwd, "loose.txt")), false);
  assert.ok(clean(cwd));
  assert.equal(finished.why, "nothing kept: clean: the station left uncommitted changes");
  assert.deepEqual(simplified.find((e) => e.event === "station.checked")!.skipped, ["gate"]);
});

test("a simplify whose process failed is dropped unchecked, and the line goes on", async () => {
  const { cwd, decision, jobs, finished, names } = await go((dir) => { commit(dir, "b.txt"); return { result: { exitCode: 3 } }; });
  assert.deepEqual(decision, { kind: "done" });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add a.txt");
  assert.deepEqual([finished.status, finished.why], ["done", "nothing kept: the station's process failed (exit code 3)"]);
  assert.deepEqual(names, ["station.started", "simplify.dropped", "station.finished"]);
  assert.deepEqual(stations(jobs), ["fx-build", "fx-simplify", "fx-converge"]);
});

test("a simplify that halts, asks or writes no outcome is dropped as done", async () => {
  for (const outcome of [{ status: "halt", why: "stuck" }, { status: "ask", why: "which?" }, { status: "nonsense" }]) {
    const { decision, finished } = await go((dir) => { commit(dir, "b.txt"); return { outcome }; });
    assert.deepEqual(decision, { kind: "done" }, JSON.stringify(outcome));
    assert.equal(finished.status, "done");
    assert.match(String(finished.why), /^nothing kept: /);
  }
});

test("a simplify is never tried twice, and one that adds a comment or rewrites history is dropped", async () => {
  const comment = await go((dir) => commit(dir, "b.ts", "// why\n"));
  assert.equal(comment.finished.why, "nothing kept: comments: the change adds a comment: b.ts:1");
  assert.equal(comment.names.filter((n) => n === "station.started").length, 1);
  const rewrite = await go((dir) => { git(dir, "commit", "-q", "--amend", "-m", "Amended"); });
  assert.equal(rewrite.finished.why, "nothing kept: history: the station rewrote history");
  assert.equal(git(rewrite.cwd, "log", "-1", "--format=%s"), "Add a.txt");
});

test("with checks off, as under --stub, simplify is not checked and nothing is dropped", async () => {
  const { cwd, names } = await go((dir) => commit(dir, "red.txt"), false);
  assert.deepEqual(names, ["station.started", "station.finished"]);
  assert.equal(existsSync(join(cwd, "red.txt")), true);
});

test("a simplify that switches branch is dropped on the run's branch: the other branch stays where it was", async () => {
  const { cwd, decision, jobs, finished } = await go((dir) => { git(dir, "switch", "-q", "main"); writeFileSync(join(dir, "loose.txt"), "x\n"); });
  const first = git(cwd, "rev-list", "--max-parents=0", "HEAD");
  assert.deepEqual(decision, { kind: "done" });
  assert.equal(git(cwd, "rev-parse", "main"), first);
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add a.txt");
  assert.equal(existsSync(join(cwd, "loose.txt")), false);
  assert.match(String(finished.why), /^nothing kept: /);
  assert.deepEqual(stations(jobs), ["fx-build", "fx-simplify", "fx-converge"]);
});

test("a simplify that deletes the run's branch is dropped back onto the recreated branch", async () => {
  const { cwd, decision, names, events } = await go((dir) => {
    commit(dir, "b.txt");
    git(dir, "switch", "-q", "--detach");
    git(dir, "branch", "-D", "-q", "fx/5");
  });
  assert.deepEqual(decision, { kind: "done" });
  assert.ok(names.includes("simplify.dropped"));
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add a.txt");
  assert.ok(clean(cwd));
  assert.ok(events.some((e) => e.event === "run.finished"));
});
