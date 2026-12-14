import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { specOf } from "../src/change.ts";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import type { StationJob, StationRunner } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit, type Git } from "../src/ports/git.ts";
import type { GitHub } from "../src/ports/github.ts";
import { parseProfile } from "../src/profile.ts";
import { resume, run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";
import { noPullRequests, withOrigin } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

const DIR = "openspec/changes";
const ID = "menu-filter";
const TASKS = join(DIR, ID, "tasks.md");
const tasks = "## 1. The filter's logic\n- [ ] 1.1 A failing test\n- [ ] 1.2 The filter\n\n## 2. The chips\nproof: none\n- [ ] 2.1 The chips\n";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function repo(): string {
  const cwd = scratch("fx-tick-");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return withOrigin(cwd);
}

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

function cut(cwd: string) {
  const root = join(cwd, DIR, ID);
  write(join(root, "proposal.md"), "# Filter the menu\n");
  write(join(root, "specs", "menu", "spec.md"), "## ADDED Requirements\n");
  write(join(root, "tasks.md"), tasks);
  git(cwd, "add", "--", DIR);
  git(cwd, "commit", "-q", "-m", "Cut the change");
}

function commit(cwd: string, file: string, text = `${file}\n`) {
  write(join(cwd, file), text);
  git(cwd, "add", "--", file);
  git(cwd, "commit", "-q", "-m", `Add ${file}`);
}

const github: GitHub = { ...noPullRequests, issue: async () => ({ title: "Filter the menu", body: "Guests want one category." }) };
const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, spec: { dir: DIR } });

type Hooks = { build?: (cwd: string) => void; noChange?: boolean; simplify?: (cwd: string) => void; feature?: boolean; git?: Git };

async function go(h: Hooks = {}) {
  const cwd = repo();
  const feature = h.feature !== false;
  if (!feature) writeWork(workPath(cwd, "7"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "none" }] });
  const jobs: StationJob[] = [];
  const runner: StationRunner = async (job) => {
    jobs.push(job);
    let outcome: object = { status: "done", why: `${job.station} did it` };
    if (job.station === "fx-cut") {
      cut(cwd);
      outcome = { status: "done", data: { change: ID } };
    }
    if (job.station === "fx-build" && h.noChange) outcome = { status: "done", why: "the code already does it", data: { noChange: true } };
    else if (job.station === "fx-build") {
      commit(cwd, `phase-${jobs.length}.txt`);
      h.build?.(cwd);
    }
    if (job.station === "fx-simplify") h.simplify?.(cwd);
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, ...outcome }));
    return { exitCode: 0, seconds: 1 };
  };
  const o = { issue: "7", line: feature ? "feature" : "bugfix", profile, runner, sinks: [], clock: clock(), cwd, github, git: h.git ?? realGit, exec, checks: true };
  const decision = await run(o);
  const again = async () => {
    resume(o);
    const decision = await run({ ...o, git: realGit });
    return { decision, events: readEvents(logPath(cwd, "7")) };
  };
  return { cwd, decision, jobs, again, events: readEvents(logPath(cwd, "7")) };
}

test("each built phase is ticked by the script in its own commit, between its check and its finish", async () => {
  const { cwd, events } = await go();
  const subjects = git(cwd, "log", "--format=%s").split("\n");
  assert.deepEqual(subjects.slice(0, 4), ["Tick phase 2 of menu-filter", "Add phase-3.txt", "Tick phase 1 of menu-filter", "Add phase-2.txt"]);
  assert.equal(readFileSync(join(cwd, TASKS), "utf8"), tasks.replaceAll("- [ ]", "- [x]"));
  for (const sha of ["HEAD", "HEAD~2"]) {
    assert.equal(git(cwd, "log", "-1", "--format=%B", sha), git(cwd, "log", "-1", "--format=%s", sha));
    assert.equal(git(cwd, "show", "--format=", "--name-only", sha), TASKS);
  }
  assert.equal(git(cwd, "show", "HEAD~2:" + TASKS), tasks.replace("- [ ] 1.1", "- [x] 1.1").replace("- [ ] 1.2", "- [x] 1.2").trimEnd());

  const build = events.filter((e) => e.station === "fx-build" && e.phase === "1").map((e) => e.event);
  assert.deepEqual(build, ["station.started", "station.checked", "phase.ticked", "station.finished"]);
  const ticked = events.filter((e) => e.event === "phase.ticked");
  assert.deepEqual(ticked.map((e) => [e.phase, e.head]), [["1", git(cwd, "rev-parse", "HEAD~2")], ["2", git(cwd, "rev-parse", "HEAD")]]);
  const second = events.find((e) => e.event === "station.started" && e.station === "fx-build" && e.phase === "2");
  assert.equal(second?.before, ticked[0].head);
});

test("a phase that needed no change is ticked like any other, in the script's own commit", async () => {
  const { cwd, events } = await go({ noChange: true });
  assert.deepEqual(git(cwd, "log", "--format=%s").split("\n").slice(0, 3), ["Tick phase 2 of menu-filter", "Tick phase 1 of menu-filter", "Cut the change"]);
  assert.equal(readFileSync(join(cwd, TASKS), "utf8"), tasks.replaceAll("- [ ]", "- [x]"));
  assert.deepEqual(events.filter((e) => e.event === "station.checked" && e.station === "fx-build").map((e) => [e.phase, e.ok, e.noChange]), [["1", true, true], ["2", true, true]]);
});

test("a run whose work order is work.md ticks nothing", async () => {
  const { cwd, events } = await go({ feature: false });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add phase-1.txt");
  assert.equal(events.filter((e) => e.event === "phase.ticked").length, 0);
});

test("a tick that cannot be committed halts the phase with its reason", async () => {
  const broken: Git = { ...realGit, commitFile: async () => { throw new Error("the disk is full"); } };
  const { decision, events } = await go({ git: broken });
  assert.equal(decision.kind, "halt");
  const finished = events.find((e) => e.event === "station.finished" && e.station === "fx-build");
  assert.equal(finished?.status, "halt");
  assert.match(String(finished?.why), /the disk is full/);
  assert.equal(events.filter((e) => e.event === "station.started" && e.station === "fx-build").length, 1);
});

test("a simplify that unticks a box of the change is dropped on tasks-kept", async () => {
  const { cwd, events } = await go({ simplify: (dir) => commit(dir, TASKS, readFileSync(join(dir, TASKS), "utf8").replace("- [x] 2.1", "- [ ] 2.1")) });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Tick phase 2 of menu-filter");
  const checked = events.find((e) => e.event === "station.checked" && e.station === "fx-simplify");
  assert.deepEqual((checked?.failed as { check: string }[]).map((f) => f.check), ["tasks-kept"]);
  assert.equal(events.filter((e) => e.event === "simplify.dropped").length, 1);
});

test("a simplify that leaves tasks.md alone passes tasks-kept", async () => {
  const { cwd, events } = await go({ simplify: (dir) => commit(dir, "lean.txt") });
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Add lean.txt");
  const checked = events.find((e) => e.event === "station.checked" && e.station === "fx-simplify");
  assert.deepEqual(checked?.failed, []);
});

test("specOf reads the run's change folder and which of its phases are ticked", async () => {
  const { cwd } = await go();
  git(cwd, "checkout", "-q", "HEAD~1", "--", TASKS);
  assert.deepEqual(specOf(cwd, "7", DIR), {
    folder: `${DIR}/${ID}`,
    phases: [{ id: "1", title: "The filter's logic", ticked: true }, { id: "2", title: "The chips", ticked: false }],
  });
  assert.equal(specOf(repo(), "7", DIR), undefined);
});

test("a build that ticks a box itself is rejected on tasks-kept, and the script ticks nothing", async () => {
  const { decision, events } = await go({ build: (dir) => {
    const text = readFileSync(join(dir, TASKS), "utf8");
    if (text.includes("- [ ] 2.1")) commit(dir, TASKS, text.replace("- [ ] 2.1", "- [x] 2.1"));
  } });
  assert.equal(decision.kind, "halt");
  const checked = events.find((e) => e.event === "station.checked" && e.station === "fx-build");
  assert.deepEqual((checked?.failed as { check: string }[]).map((f) => f.check), ["tasks-kept"]);
  assert.equal(events.filter((e) => e.event === "phase.ticked").length, 0);
});

const fullDisk: Git = { ...realGit, commitFile: async () => { throw new Error("the disk is full"); } };
const byPerson: [string, (cwd: string) => void][] = [
  ["committed the tick by hand", (cwd) => void git(cwd, "commit", "-q", "-am", "Tick phase 1 by hand")],
  ["took the tick back", (cwd) => void git(cwd, "checkout", "-q", "HEAD", "--", TASKS)],
];

for (const [did, act] of byPerson) {
  test(`after a failed tick, a resume where the person ${did} finishes the phase without building it again`, async () => {
    let failing = true;
    const once: Git = { ...realGit, commitFile: (...args) => (failing ? fullDisk : realGit).commitFile(...args) };
    const { cwd, jobs, again } = await go({ git: once });
    failing = false;
    act(cwd);
    const { decision, events } = await again();
    assert.equal("station" in decision && decision.station, "fx-converge");
    assert.equal(jobs.filter((j) => j.station === "fx-build").length, 2);
    assert.equal(readFileSync(join(cwd, TASKS), "utf8"), tasks.replaceAll("- [ ]", "- [x]"));
    assert.equal(git(cwd, "status", "--porcelain", "--", DIR), "");
    assert.deepEqual(events.filter((e) => e.event === "phase.ticked").map((e) => e.phase), ["1", "2"]);
    assert.equal(events.filter((e) => e.event === "station.rejected").length, 0);
  });
}

test("after a failed tick, a phase whose accepted commit was dropped is built again", async () => {
  const { cwd, jobs, again } = await go({ git: fullDisk });
  git(cwd, "reset", "-q", "--hard", "HEAD~1");
  await again();
  assert.equal(jobs.filter((j) => j.station === "fx-build" && j.prompt.includes("The filter's logic")).length >= 2, true);
});
