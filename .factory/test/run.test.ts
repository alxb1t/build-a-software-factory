import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { UsageError } from "../src/check.ts";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { run, runOneStation, resume } from "../src/run.ts";
import { logPath, readEvents, type Event } from "../src/log.ts";
import { stubRunner, type StationRunner } from "../src/ports/claude.ts";
import { parseProfile } from "../src/profile.ts";
import { loadFacts } from "../src/facts.ts";
import { next } from "../src/next.ts";
import { workPath } from "../src/order.ts";
import type { GitHub } from "../src/ports/github.ts";
import { noPullRequests } from "./fake-gh.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { readWork, writeWork } from "../src/work.ts";

const profile = parseProfile({
  name: "t",
  defaultBranch: "main",
  gate: { phase: ["true"], whole: ["true"] },
  models: { "fx-build": "sonnet", "fx-converge": "opus" },
});

// A fake clock: one second later on every reading.
function fakeClock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

// A fake GitHub port: every issue is the same one.
const github: GitHub = { ...noPullRequests, issue: async () => ({ title: "The clock drifts", body: "By a minute a day." }) };

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

// A git repository on main with one commit: the target checkout.
function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-run-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function setup() {
  const cwd = repo();
  const clock = fakeClock();
  const events = () => readEvents(logPath(cwd, "5"));
  const go = (line: string, runner: StationRunner = stubRunner(), port: GitHub = github) =>
    run({ issue: "5", line, profile, runner, sinks: [], clock, cwd, github: port, git: realGit, exec, checks: false });
  return { cwd, clock, events, go };
}

// A hand-written work order for issue 5 with these phase ids.
function withWork(cwd: string, ...ids: string[]) {
  writeWork(workPath(cwd, "5"), { title: "T", brief: "B", phases: ids.map((id) => ({ id, title: `Phase ${id}`, detail: "", proof: "test" as const })) });
}

const names = (events: Event[]) => events.map((e) => (e.station ? `${e.event} ${e.station}` : e.event));

// A runner that writes whatever outcome it is handed for a station, and records the jobs it got.
function scripted(outcomes: Record<string, object | null>) {
  const jobs: string[] = [];
  const runner: StationRunner = async (job) => {
    jobs.push(job.station);
    const o = outcomes[job.station] ?? { station: job.station, status: "done" };
    if (outcomes[job.station] !== null) writeFileSync(job.outcomePath, JSON.stringify(o));
    return { exitCode: 0, seconds: 2, costUsd: 0.5, tokensIn: 10, tokensOut: 4, models: ["m"] };
  };
  return { jobs, runner };
}

test("a clean walk of bugfix runs its four stations and logs every step", async () => {
  const { go, events } = setup();
  assert.deepEqual(await go("bugfix"), { kind: "done" });
  assert.deepEqual(names(events()), [
    "run.started", "work.read",
    "station.started fx-build", "station.finished fx-build",
    "station.started fx-simplify", "station.finished fx-simplify",
    "station.started fx-converge", "station.finished fx-converge",
    "station.started fx-release", "station.finished fx-release",
    "run.finished",
  ]);
  const e = events();
  assert.equal(e[0].ts, "2026-12-13T10:00:01.000Z");
  assert.equal(e[2].model, "sonnet");
  assert.deepEqual(e.map((x) => [x.issue, x.line]).filter(([i, l]) => i !== "5" || l !== "bugfix"), []);
});

test("a clean walk of feature runs its five stations in order", async () => {
  const { cwd, go, events } = setup();
  withWork(cwd, "1");
  assert.deepEqual(await go("feature"), { kind: "done" });
  assert.deepEqual(events().filter((e) => e.event === "station.finished").map((e) => e.station),
    ["fx-cut", "fx-build", "fx-simplify", "fx-converge", "fx-release"]);
});

test("station.finished carries the status, why, seconds and what the runner reports", async () => {
  const { cwd, clock, events } = setup();
  const { runner } = scripted({});
  await run({ issue: "5", line: "bugfix", profile, runner, sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  const f = events().find((e) => e.event === "station.finished")!;
  assert.deepEqual(
    { status: f.status, seconds: f.seconds, tokensIn: f.tokensIn, tokensOut: f.tokensOut, costUsd: f.costUsd, models: f.models },
    { status: "done", seconds: 2, tokensIn: 10, tokensOut: 4, costUsd: 0.5, models: ["m"] });
});

test("the runner is given the prompt built from the station's prose and the run, the model, the target checkout, an outcome path and the tools", async () => {
  const { cwd, clock } = setup();
  const seen: Parameters<StationRunner>[0][] = [];
  const runner: StationRunner = async (job) => { seen.push(job); return stubRunner()(job); };
  await run({ issue: "5", line: "bugfix", profile, runner, sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  const { prompt } = seen[0];
  assert.match(prompt, /^# Build\n/);
  for (const piece of ["## Input", "issue 5 on line bugfix", "fx-build, phase 1: Fix: The clock drifts", "### Work order: The clock drifts",
    "Proof: this phase needs a test", "By a minute a day.", `Base commit: ${git(cwd, "rev-parse", "main")}`, "Branch: fx/5", "- `true`", `\`${seen[0].outcomePath}\``]) {
    assert.ok(prompt.includes(piece), piece);
  }
  assert.equal(seen[0].model, "sonnet");
  assert.equal(seen[0].cwd, cwd);
  assert.ok(seen[0].outcomePath.startsWith(join(cwd, ".tmp", "factory")));
  assert.deepEqual(seen[0].tools, profile.tools);
  assert.match(seen[1].prompt, /^# Simplify\n[^]*Station: fx-simplify\n/);
});

test("a halt stops the run and logs the halt with its station, why and needs", async () => {
  const { go, events } = setup();
  const d = await go("bugfix", stubRunner({ haltAt: "fx-converge" }));
  assert.deepEqual(d, { kind: "halt", station: "fx-converge", why: "stub", needs: "a person to clear the cause, then fx resume" });
  assert.deepEqual(names(events()).slice(-2), ["station.finished fx-converge", "halt fx-converge"]);
  assert.equal(events().at(-1)!.needs, "a person to clear the cause, then fx resume");
});

test("a halted run stays halted: running it again runs no station and logs nothing new", async () => {
  const { go, events } = setup();
  await go("bugfix", stubRunner({ haltAt: "fx-converge" }));
  const before = events().length;
  const { jobs, runner } = scripted({});
  assert.equal((await go("bugfix", runner)).kind, "halt");
  assert.deepEqual(jobs, []);
  assert.equal(events().length, before);
});

test("after resume the halted station runs again and the line finishes", async () => {
  const { cwd, clock, go, events } = setup();
  await go("bugfix", stubRunner({ haltAt: "fx-converge" }));
  resume({ issue: "5", cwd, clock });
  assert.equal(events().at(-1)!.event, "halt.cleared");
  const { jobs, runner } = scripted({});
  assert.deepEqual(await go("bugfix", runner), { kind: "done" });
  assert.deepEqual(jobs, ["fx-converge", "fx-release"]);
});

test("resume on a run that is not halted is an error", async () => {
  const { cwd, clock, go } = setup();
  assert.throws(() => resume({ issue: "5", cwd, clock }), /no run/);
  await go("bugfix");
  assert.throws(() => resume({ issue: "5", cwd, clock }), /not halted/);
});

test("an ask becomes a wait on a person, logged, and stays until cleared", async () => {
  const { go, events } = setup();
  const { runner } = scripted({ "fx-build": { station: "fx-build", status: "ask", why: "which file?" } });
  assert.deepEqual(await go("bugfix", runner), { kind: "wait", station: "fx-build", who: "person", why: "which file?" });
  assert.equal(events().at(-1)!.event, "wait");
  assert.equal(events().at(-1)!.who, "person");
});

test("a station that writes no outcome halts the run", async () => {
  const { go, events } = setup();
  const { runner } = scripted({ "fx-build": null });
  const d = await go("bugfix", runner);
  assert.equal(d.kind, "halt");
  assert.match((d as { why: string }).why, /the station wrote no outcome/);
  assert.equal(events().find((e) => e.event === "station.finished")!.status, "halt");
});

test("a stale outcome from an earlier attempt is not read as this one's", async () => {
  const { cwd, clock, go } = setup();
  await go("bugfix", stubRunner({ haltAt: "fx-build" }));
  resume({ issue: "5", cwd, clock });
  const { runner } = scripted({ "fx-build": null });
  const d = await go("bugfix", runner);
  assert.equal(d.kind, "halt");
  assert.match((d as { why: string }).why, /no outcome/);
});

test("a runner that throws halts the run instead of crashing it", async () => {
  const { go } = setup();
  const d = await go("bugfix", async () => { throw new Error("spawn failed"); });
  assert.equal(d.kind, "halt");
  assert.match((d as { why: string }).why, /spawn failed/);
});

test("a second run on a finished log runs nothing and logs nothing", async () => {
  const { go, events } = setup();
  await go("bugfix");
  const before = events().length;
  const { jobs, runner } = scripted({});
  assert.deepEqual(await go("bugfix", runner), { kind: "done" });
  assert.deepEqual(jobs, []);
  assert.equal(events().length, before);
});

test("a run started on one line is not continued on another", async () => {
  const { cwd, go } = setup();
  await go("bugfix", stubRunner({ haltAt: "fx-build" }));
  await assert.rejects(go("feature"), (e: Error) => e instanceof UsageError && /issue 5 is on line bugfix/.test(e.message));
  await assert.rejects(
    runOneStation({ issue: "5", line: "feature", station: "fx-cut", profile, runner: stubRunner(), sinks: [], clock: fakeClock(), cwd, github, git: realGit, exec, checks: false }),
    (e: Error) => e instanceof UsageError && /issue 5 is on line bugfix/.test(e.message),
  );
});

test("extra sinks get every event, and a throwing one does not fail the run", async (t) => {
  t.mock.method(console, "error", () => {});
  const { cwd, clock } = setup();
  const seen: Event[] = [];
  const sinks = [{ write: () => { throw new Error("no network"); } }, { write: (e: Event) => seen.push(e) }];
  assert.deepEqual(await run({ issue: "5", line: "bugfix", profile, runner: stubRunner(), sinks, clock, cwd, github, git: realGit, exec, checks: false }), { kind: "done" });
  assert.equal(seen.length, 11);
});

test("runOneStation runs one station by hand, logged like any other, even one already done", async () => {
  const { cwd, clock, go, events } = setup();
  await go("bugfix");
  const o = await runOneStation({ issue: "5", line: "bugfix", station: "fx-converge", profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  assert.equal(o.status, "done");
  assert.deepEqual(names(events()).slice(-2), ["station.started fx-converge", "station.finished fx-converge"]);
  assert.equal(events().at(-2)!.model, "opus");
});

test("runOneStation refuses a station that is not on any line, and an issue that would escape", async () => {
  const { cwd, clock } = setup();
  const one = (issue: string, station: string) =>
    runOneStation({ issue, line: "bugfix", station, profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  await assert.rejects(one("5", "../README"), /station/);
  await assert.rejects(one("5", "fx-nothing"), /station/);
  await assert.rejects(one("../x", "fx-build"), /issue/);
  await assert.rejects(run({ issue: "../x", line: "bugfix", profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false }), /issue/);
});

test("a station whose process exits non-zero halts the run whatever its outcome file says", async () => {
  const { go, events } = setup();
  const runner: StationRunner = async (job) => {
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 3, seconds: 1 };
  };
  const d = await go("bugfix", runner);
  assert.equal(d.kind, "halt");
  assert.match((d as { why: string }).why, /exit code 3/);
  const f = events().find((e) => e.event === "station.finished")!;
  assert.equal(f.status, "halt");
  assert.deepEqual(f.data, { outcomeStatus: "done" });
});

test("a station whose result says is_error halts the run whatever its outcome file says", async () => {
  const { go, events } = setup();
  const runner: StationRunner = async (job) => {
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "ask", why: "q", data: { a: 1 } }));
    return { exitCode: 0, seconds: 1, isError: true };
  };
  const d = await go("bugfix", runner);
  assert.equal(d.kind, "halt");
  assert.match((d as { why: string }).why, /error/);
  assert.deepEqual(events().find((e) => e.event === "station.finished")!.data, { a: 1, outcomeStatus: "ask" });
});

test("runOneStation on the station next names is one step of run: a halt is logged too, and resume works", async () => {
  const { cwd, clock, events } = setup();
  withWork(cwd, "1");
  const o = await runOneStation({ issue: "5", line: "bugfix", station: "fx-build", profile, runner: stubRunner({ haltAt: "fx-build" }), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  assert.equal(o.status, "halt");
  assert.deepEqual(names(events()), ["run.started", "work.read", "station.started fx-build", "station.finished fx-build", "halt fx-build"]);
  resume({ issue: "5", cwd, clock });
});

test("runOneStation on another station of the line is manual: its events say so and the standing is unchanged", async () => {
  const { cwd, clock, events } = setup();
  withWork(cwd, "1");
  await runOneStation({ issue: "5", line: "bugfix", station: "fx-release", profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  assert.deepEqual(events().filter((e) => e.station).map((e) => e.manual), [true, true]);
  assert.deepEqual(next(loadFacts(cwd, "5", "bugfix", events()), {}), { kind: "station", station: "fx-build", phase: "1" });
});

test("a manual station on a fresh issue writes no run.started, and a later run on any line starts normally", async () => {
  const { cwd, clock, events, go } = setup();
  withWork(cwd, "1");
  await runOneStation({ issue: "5", line: "bugfix", station: "fx-release", profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  assert.deepEqual(events().map((e) => e.event), ["station.started", "station.finished"]);
  assert.ok(events().every((e) => e.issue === "5" && e.line === "bugfix" && e.manual === true));
  assert.deepEqual(await go("feature"), { kind: "done" });
  assert.equal(events().find((e) => e.event === "run.started")?.line, "feature");
});

test("run on an unknown line is a usage error before anything is logged", async () => {
  const { cwd, go } = setup();
  await assert.rejects(go("bugfx"), UsageError);
  assert.equal(existsSync(logPath(cwd, "5")), false);
  assert.deepEqual(await go("bugfix"), { kind: "done" }, "the issue is not stuck");
});

const lockOf = (cwd: string) => logPath(cwd, "5").replace(/\.jsonl$/, ".lock");

test("a run holds <issue>.lock while it goes and removes it at the end, also when it throws", async () => {
  const { cwd, go } = setup();
  let seen = "";
  await go("bugfix", async (job) => { seen = readFileSync(lockOf(cwd), "utf8"); return stubRunner()(job); });
  assert.equal(seen, String(process.pid));
  assert.equal(existsSync(lockOf(cwd)), false);

  const { cwd: bad, go: goBad } = setup();
  mkdirSync(dirname(logPath(bad, "5")), { recursive: true });
  mkdirSync(logPath(bad, "5")); // a log that cannot be read
  await assert.rejects(goBad("bugfix"), /EISDIR/);
  assert.equal(existsSync(lockOf(bad)), false);
});

test("a second run on the same issue is refused while the first lives, and leaves its lock alone", async () => {
  const { cwd, go, events } = setup();
  mkdirSync(dirname(lockOf(cwd)), { recursive: true });
  writeFileSync(lockOf(cwd), String(process.pid));
  await assert.rejects(go("bugfix"), new RegExp(`^Error: issue 5 is already running \\(pid ${process.pid}\\)$`));
  await assert.rejects(runOneStation({ issue: "5", line: "bugfix", station: "fx-build", profile, runner: stubRunner(), sinks: [], clock: fakeClock(), cwd, github, git: realGit, exec, checks: false }), /already running/);
  assert.equal(readFileSync(lockOf(cwd), "utf8"), String(process.pid));
  assert.deepEqual(events(), []);
});

test("a lock whose process is gone is stale and is replaced", async () => {
  const { cwd, go } = setup();
  const dead = spawnSync(process.execPath, ["-e", ""]).pid!;
  mkdirSync(dirname(lockOf(cwd)), { recursive: true });
  writeFileSync(lockOf(cwd), String(dead));
  assert.deepEqual(await go("bugfix"), { kind: "done" });
  assert.equal(existsSync(lockOf(cwd)), false);
});

test("a lock with no process id in it is stale and is replaced", async () => {
  for (const content of ["", "abc", "0", "-5", "1.5"]) {
    const { cwd, go } = setup();
    mkdirSync(dirname(lockOf(cwd)), { recursive: true });
    writeFileSync(lockOf(cwd), content);
    assert.deepEqual(await go("bugfix"), { kind: "done" }, JSON.stringify(content));
  }
});

test("a lock held by a live process of another user is not stale", async () => {
  const { cwd, go } = setup();
  mkdirSync(dirname(lockOf(cwd)), { recursive: true });
  writeFileSync(lockOf(cwd), "1"); // init: alive, and not ours to signal (EPERM)
  await assert.rejects(go("bugfix"), /already running \(pid 1\)/);
  assert.equal(readFileSync(lockOf(cwd), "utf8"), "1");
});

test("the lock is made whole in one step and leaves no temporary file", async () => {
  const { cwd, go } = setup();
  let files: string[] = [];
  await go("bugfix", async (job) => { files = readdirSync(dirname(lockOf(cwd))); return stubRunner()(job); });
  assert.ok(files.includes("5.lock"));
  assert.deepEqual(readdirSync(dirname(lockOf(cwd))).filter((f) => f.includes("lock")), []);
});

test("a halt outcome with no why gets a plain text, never undefined", async () => {
  for (const [exitCode, why] of [[1, "the station halted with no reason (exit code 1)"], [0, "the station halted with no reason"]] as const) {
    const { go, events } = setup();
    const runner: StationRunner = async (job) => {
      writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "halt" }));
      return { exitCode, seconds: 1 };
    };
    const d = await go("bugfix", runner);
    assert.equal((d as { why: string }).why, why);
    assert.equal(events().find((e) => e.event === "station.finished")!.why, why);
  }
});

test("when station.started is written but station.finished is not, the driver stops with an error instead of looping", async (t) => {
  t.mock.method(console, "error", () => {});
  const { cwd, go } = setup();
  const jobs: string[] = [];
  const runner: StationRunner = async (job) => {
    jobs.push(job.station);
    chmodSync(logPath(cwd, "5"), 0o444); // the next append fails
    return stubRunner()(job);
  };
  await assert.rejects(go("bugfix", runner), new RegExp(`the event log could not be written: .*5\\.jsonl`));
  assert.deepEqual(jobs, ["fx-build"], "the station is not run again");
});

test("exit code 124 halts the station with the timeout in the text", async () => {
  const { cwd, clock } = setup();
  const runner: StationRunner = async (job) => {
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 124, seconds: 120 };
  };
  const slow = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, stationTimeoutMinutes: 2 });
  const d = await run({ issue: "5", line: "bugfix", profile: slow, runner, sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  assert.equal((d as { why: string }).why, "the station timed out after 2 minutes");
});

test("station.finished carries the cache tokens when the runner reports them", async () => {
  const { go, events } = setup();
  await go("bugfix", async (job) => ({ ...(await stubRunner()(job)), cacheRead: 9, cacheWrite: 3 }));
  const f = events().find((e) => e.event === "station.finished")!;
  assert.deepEqual([f.cacheRead, f.cacheWrite], [9, 3]);
});

test("a bugfix run with no work order writes one from its issue before the first station", async () => {
  const { cwd, go } = setup();
  await go("bugfix");
  assert.equal(readWork(workPath(cwd, "5")).phases[0].title, "Fix: The clock drifts");
});

test("a bugfix run whose work order cannot be had is an error, and nothing is logged", async () => {
  const { cwd, go } = setup();
  const failing: GitHub = { ...noPullRequests, issue: async () => { throw new Error("gh: not logged in"); } };
  await assert.rejects(go("bugfix", stubRunner(), failing), /a work order is needed at .*work\.md: gh: not logged in/);
  assert.equal(existsSync(logPath(cwd, "5")), false);
  assert.equal(git(cwd, "branch", "--show-current"), "main", "a failing gh leaves the checkout on the branch it was on");
});

test("fx-build runs once a phase, in order, each start and finish carrying its phase and the phase's model", async () => {
  const { cwd, go, events } = setup();
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: [
    { id: "1", title: "A", detail: "", proof: "test", model: "haiku" }, { id: "2", title: "B", detail: "", proof: "none" }] });
  assert.deepEqual(await go("bugfix"), { kind: "done" });
  const build = events().filter((e) => e.station === "fx-build").map((e) => [e.event, e.phase, e.model ?? e.status]);
  assert.deepEqual(build, [
    ["station.started", "1", "haiku"], ["station.finished", "1", "done"],
    ["station.started", "2", "sonnet"], ["station.finished", "2", "done"],
  ]);
  assert.equal(events().find((e) => e.station === "fx-converge")!.phase, undefined, "a station with no phases carries none");
});

test("a feature run with no work order halts at fx-build, naming the path it needs", async () => {
  const { cwd, go } = setup();
  assert.deepEqual(await go("feature"), { kind: "halt", station: "fx-build", why: "no work order", needs: `a work order at ${workPath(cwd, "5")}` });
  assert.equal(existsSync(workPath(cwd, "5")), false);
});

test("a halted phase halts the run; after resume the same phase runs again and the next follows", async () => {
  const { cwd, clock, go, events } = setup();
  withWork(cwd, "1", "2");
  const { runner } = scripted({ "fx-build": { station: "fx-build", status: "halt", why: "stuck" } });
  assert.equal((await go("bugfix", runner)).kind, "halt");
  resume({ issue: "5", cwd, clock });
  await go("bugfix");
  assert.deepEqual(events().filter((e) => e.event === "station.finished" && e.station === "fx-build").map((e) => [e.phase, e.status]),
    [["1", "halt"], ["1", "done"], ["2", "done"]]);
});

test("a run starts on fx/<issue> from the default branch, and run.started carries the branch and the base", async () => {
  const { cwd, go, events } = setup();
  const base = git(cwd, "rev-parse", "HEAD");
  await go("bugfix");
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
  const started = events()[0];
  assert.deepEqual([started.event, started.branch, started.base, started.fetched], ["run.started", "fx/5", base, false]);
});

test("a run on a dirty tree is a usage error, and nothing is logged or switched", async () => {
  const { cwd, go } = setup();
  writeFileSync(join(cwd, "new.txt"), "x\n");
  await assert.rejects(go("bugfix"), (e: Error) => e instanceof UsageError && /not clean/.test(e.message));
  assert.equal(existsSync(logPath(cwd, "5")), false);
  assert.equal(git(cwd, "branch", "--show-current"), "main");
});

test("runOneStation runs the named phase of fx-build: the next one counts, any other is manual, and one not in the work order is a usage error", async () => {
  const { cwd, clock, events } = setup();
  withWork(cwd, "1", "2");
  const one = (phase?: string) =>
    runOneStation({ issue: "5", line: "bugfix", station: "fx-build", phase, profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  await one("2");
  assert.deepEqual(events().filter((e) => e.event === "station.finished").map((e) => [e.phase, e.manual]), [["2", true]]);
  await one("1");
  await one();
  assert.deepEqual(events().filter((e) => e.event === "station.finished").map((e) => [e.phase, e.manual]), [["2", true], ["1", undefined], ["2", undefined]]);
  await assert.rejects(one("9"), (e: Error) => e instanceof UsageError && /no phase 9 in the work order/.test(e.message));
});

test("a run first started by station logs run.started with the branch and the base, like run", async () => {
  const { cwd, clock, events } = setup();
  withWork(cwd, "1");
  const base = git(cwd, "rev-parse", "HEAD");
  await runOneStation({ issue: "5", line: "bugfix", station: "fx-build", profile, runner: stubRunner(), sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  const started = events()[0];
  assert.deepEqual([started.event, started.branch, started.base], ["run.started", "fx/5", base]);
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
});

test("station on a dirty tree is a usage error: nothing is run, logged or switched", async () => {
  const { cwd, clock } = setup();
  withWork(cwd, "1");
  writeFileSync(join(cwd, "new.txt"), "x\n");
  const jobs: string[] = [];
  const runner: StationRunner = async (job) => { jobs.push(job.station); return stubRunner()(job); };
  await assert.rejects(
    runOneStation({ issue: "5", line: "bugfix", station: "fx-simplify", profile, runner, sinks: [], clock, cwd, github, git: realGit, exec, checks: false }),
    (e: Error) => e instanceof UsageError && /not clean/.test(e.message));
  assert.deepEqual(jobs, []);
  assert.equal(existsSync(logPath(cwd, "5")), false);
  assert.equal(git(cwd, "branch", "--show-current"), "main");
});

test("an issue body with phase headings and keys adds no phase and breaks nothing: it reaches the station unchanged", async () => {
  const { cwd, clock, events } = setup();
  const body = "Steps.\r\n## Phase 1: repro\n## Phase 2: sneaky\nmodel: opus\nproof: none\n";
  const prompts: string[] = [];
  const runner: StationRunner = async (job) => { prompts.push(job.prompt); return stubRunner()(job); };
  const d = await run({ issue: "5", line: "bugfix", profile, runner, sinks: [], clock, cwd, github: { issue: async () => ({ title: "T", body }) }, git: realGit, exec, checks: false });
  assert.deepEqual(d, { kind: "done" });
  assert.deepEqual(readWork(workPath(cwd, "5")).phases.map((p) => [p.id, p.proof]), [["1", "test"]]);
  assert.deepEqual(events().filter((e) => e.event === "station.started" && e.station === "fx-build").map((e) => e.phase), ["1"]);
  assert.ok(prompts[0].includes(body));
});

test("a work order that does not parse is an error before run.started is logged and before the branch is switched", async () => {
  const { cwd, go } = setup();
  mkdirSync(dirname(workPath(cwd, "5")), { recursive: true });
  writeFileSync(workPath(cwd, "5"), "# T\n\n## Phase 1: A\ncolour: red\n");
  await assert.rejects(go("bugfix"), /unknown key/);
  assert.equal(existsSync(logPath(cwd, "5")), false);
  assert.equal(git(cwd, "branch", "--show-current"), "main");
});

test("a run logs work.read once, with the phases and a hash of the work order files", async () => {
  const { cwd, go, events } = setup();
  withWork(cwd, "1", "2");
  await go("bugfix");
  const read = events().filter((e) => e.event === "work.read");
  assert.equal(read.length, 1);
  assert.deepEqual(read[0].phases, [{ id: "1", title: "Phase 1", proof: "test" }, { id: "2", title: "Phase 2", proof: "test" }]);
  assert.match(String(read[0].hash), /^[0-9a-f]{64}$/);
  assert.deepEqual(names(events()).slice(0, 3), ["run.started", "work.read", "station.started fx-build"]);
});

test("a station that rewrites the work order halts the run before the next station, and the phase it removed is still to do", async () => {
  const { cwd, clock, go, events } = setup();
  withWork(cwd, "1", "2");
  const runner: StationRunner = async (job) => {
    if (job.station === "fx-build") withWork(cwd, "1");
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1 };
  };
  const d = await go("bugfix", runner);
  assert.deepEqual(d, { kind: "halt", station: "fx-build", why: "the work order changed since the run read it", needs: `put work.md and brief.md back as they were, or delete ${logPath(cwd, "5")} to start the run anew` });
  assert.deepEqual(events().filter((e) => e.event === "station.started").map((e) => e.phase), ["1"]);
  assert.deepEqual(loadFacts(cwd, "5", "bugfix", events()).phases.map((p) => p.id), ["1", "2"]);
  withWork(cwd, "1", "2");
  resume({ issue: "5", cwd, clock });
  assert.deepEqual(await go("bugfix"), { kind: "done" });
  assert.deepEqual(events().filter((e) => e.event === "station.finished" && e.station === "fx-build").map((e) => [e.phase, e.status]), [["1", "done"], ["2", "halt"], ["2", "done"]]);
});

test("a run halted on its branch goes on there when the checkout was left on another branch", async () => {
  const { cwd, clock, go } = setup();
  await go("bugfix", stubRunner({ haltAt: "fx-converge" }));
  resume({ issue: "5", cwd, clock });
  git(cwd, "switch", "-qc", "elsewhere", "main");
  assert.deepEqual(await go("bugfix"), { kind: "done" });
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
  assert.equal(git(cwd, "branch", "--list", "fx/*", "--format=%(refname:short)"), "fx/5");
});

function onAWorkedBranch() {
  const s = setup();
  const base = git(s.cwd, "rev-parse", "HEAD");
  git(s.cwd, "switch", "-qc", "mine");
  git(s.cwd, "commit", "-q", "--allow-empty", "-m", "work that was there before the run");
  return { ...s, base, head: git(s.cwd, "rev-parse", "HEAD") };
}

const prompting = () => {
  const prompts: Record<string, string> = {};
  const runner: StationRunner = async (job) => { prompts[job.station] = job.prompt; return stubRunner()(job); };
  return { prompts, runner };
};

test("a run on a branch that holds other work logs from as that branch's head, and fx-simplify starts from it", async () => {
  const { go, events, base, head } = onAWorkedBranch();
  const { prompts, runner } = prompting();
  await go("bugfix", runner);
  assert.deepEqual([events()[0].base, events()[0].from], [base, head]);
  assert.ok(prompts["fx-simplify"].includes(`git diff ${head}..HEAD`));
});

test("a run given its own branch logs from equal to the base", async () => {
  const { cwd, go, events } = setup();
  const base = git(cwd, "rev-parse", "HEAD");
  await go("bugfix");
  assert.deepEqual([events()[0].base, events()[0].from], [base, base]);
});

test("a run going on keeps the from it logged, however far HEAD has moved, and one that logged none falls back to the base", async () => {
  const { cwd, clock, events, base, head } = onAWorkedBranch();
  const { prompts, runner } = prompting();
  const one = (station: string) =>
    runOneStation({ issue: "5", line: "bugfix", station, profile, runner, sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  await one("fx-build");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "built");
  await one("fx-simplify");
  assert.ok(prompts["fx-simplify"].includes(`git diff ${head}..HEAD`));

  const path = logPath(cwd, "5");
  writeFileSync(path, events().map(({ from: _, ...e }) => `${JSON.stringify(e)}\n`).join(""));
  await one("fx-simplify");
  assert.ok(prompts["fx-simplify"].includes(`git diff ${base}..HEAD`));
});

test("the profile's rules reach every station's prompt", async () => {
  const { cwd, clock } = setup();
  const { prompts, runner } = prompting();
  await run({ issue: "5", line: "bugfix", profile: { ...profile, rules: ["keep it small"] }, runner, sinks: [], clock, cwd, github, git: realGit, exec, checks: false });
  assert.equal(Object.keys(prompts).length, 4);
  for (const prompt of Object.values(prompts)) assert.ok(prompt.includes("### Rules of this repository\n\n- keep it small"));
});
