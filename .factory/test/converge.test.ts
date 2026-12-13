import { test } from "node:test";
import { openingPullRequests, withOrigin } from "./fake-gh.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.ts";
import { logPath, readEvents, type Event } from "../src/log.ts";
import type { StationJob, StationResult } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { resume, run, runOneStation } from "../src/run.ts";

process.env.FX_PROFILE = fileURLToPath(new URL("fixtures/profile.json", import.meta.url));

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-converge-"));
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

const github = { ...openingPullRequests, issue: async () => ({ title: "The clock drifts", body: "By a minute a day." }) };

const profileWith = (rounds: number) => parseProfile({
  name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] },
  models: { "fx-build": "build-model", "fx-converge": "rev-model", "fx-fix": "fix-model" }, attempts: 2, converge: { rounds },
});

const finding = (id: string, cls: "must-fix" | "can-wait") => ({ id, where: `src/${id}.ts:1`, what: `problem ${id}`, shows: "a test", ran: true, class: cls });

type Verdicts = { id: string; verdict: string; note: string }[];
type Script = { reviews: (ReturnType<typeof finding>[] | "fail")[]; fixes: (Verdicts | "fail")[] };

const findingsPath = (job: StationJob) => /Write the findings to `([^`]+)`/.exec(job.prompt)?.[1];

function commit(cwd: string, file: string) {
  writeFileSync(join(cwd, file), `${file}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", `Add ${file}`);
}

function fakeRunner(script: Script) {
  const jobs: StationJob[] = [];
  let reviews = 0;
  let fixes = 0;
  const runner = async (job: StationJob): Promise<StationResult> => {
    jobs.push(job);
    const done = (data?: object) => writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done", why: "ok", ...(data ? { data } : {}) }));
    if (job.station === "fx-build") {
      commit(job.cwd, "build.txt");
      done();
    } else if (job.station === "fx-converge") {
      const given = script.reviews[reviews++];
      if (given === "fail") return { exitCode: 1, seconds: 1 };
      writeFileSync(findingsPath(job)!, JSON.stringify(given));
      done();
    } else if (job.station === "fx-fix") {
      const given = script.fixes[fixes++];
      if (given === "fail") return { exitCode: 1, seconds: 1 };
      if (given.some((v) => v.verdict === "fixed")) commit(job.cwd, `fix-${fixes}.txt`);
      done({ verdicts: given });
    } else done();
    return { exitCode: 0, seconds: 1 };
  };
  return { jobs, runner };
}

async function walk(script: Script, rounds = 2) {
  const cwd = repo();
  const { jobs, runner } = fakeRunner(script);
  const o = { issue: "5", line: "bugfix", profile: profileWith(rounds), runner, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks: true };
  const decision = await run(o);
  const events = readEvents(logPath(cwd, "5"));
  const converge = events.findLast((e) => e.event === "station.finished" && e.station === "fx-converge");
  return { cwd, o, jobs, decision, events, converge, steps: jobs.map((j) => j.station).filter((s) => s === "fx-converge" || s === "fx-fix") };
}

const fixed = (...ids: string[]) => ids.map((id) => ({ id, verdict: "fixed", note: "" }));
const row = (round: number, f: ReturnType<typeof finding>, verdict: string, note = "") => ({ round, id: f.id, class: f.class, where: f.where, what: f.what, verdict, note });

async function statusOf(cwd: string): Promise<string[]> {
  const out: string[] = [];
  await main(["status", "5", "--cwd", cwd], { out: (s) => out.push(s), err: () => {} });
  return out;
}

test("no findings in round 1: one review, no fix, the station done with no findings, shown by status", async () => {
  const { cwd, decision, steps, converge } = await walk({ reviews: [[]], fixes: [] });
  assert.deepEqual(decision, { kind: "done" });
  assert.deepEqual(steps, ["fx-converge"]);
  assert.equal(converge!.status, "done");
  assert.equal(converge!.why, "1 round: no findings");
  assert.deepEqual((converge!.data as { findings: unknown[] }).findings, []);
  assert.ok((await statusOf(cwd)).includes("  fx-converge  done (1 round: no findings)"));
});

test("must-fix findings fixed, then a clean second review: every finding with what became of it", async () => {
  const f1 = finding("F1", "must-fix");
  const f2 = finding("F2", "can-wait");
  const f3 = finding("F3", "must-fix");
  const { decision, steps, converge, events } = await walk({ reviews: [[f1, f2, f3], []], fixes: [fixed("F1", "F3")] });
  assert.deepEqual(decision, { kind: "done" });
  assert.deepEqual(steps, ["fx-converge", "fx-fix", "fx-converge"]);
  assert.equal(converge!.why, "2 rounds: 2 fixed, 1 noted");
  assert.deepEqual((converge!.data as { findings: unknown[] }).findings, [row(1, f1, "fixed"), row(1, f2, "noted"), row(1, f3, "fixed")]);
  const started = events.filter((e: Event) => e.station === "fx-converge" && e.event === "station.started");
  assert.equal(started.length, 1);
  assert.equal(started[0].model, "rev-model");
});

test("a rejected finding is shown to the second review with its note", async () => {
  const f1 = finding("F1", "must-fix");
  const f2 = finding("F2", "must-fix");
  const later = finding("F1", "can-wait");
  const { jobs, converge } = await walk({ reviews: [[f1, f2], [later]], fixes: [[{ id: "F1", verdict: "fixed", note: "" }, { id: "F2", verdict: "rejected", note: "the input cannot be empty" }]] });
  const second = jobs.filter((j) => j.station === "fx-converge")[1].prompt;
  assert.match(second, /Round 2 of 2/);
  assert.ok(second.includes("- round 1 F2, must-fix, src/F2.ts:1: problem F2. Verdict: rejected, the input cannot be empty"));
  assert.ok(second.includes("- round 1 F1, must-fix, src/F1.ts:1: problem F1. Verdict: fixed"));
  assert.equal(converge!.why, "2 rounds: 1 fixed, 1 rejected, 1 noted");
  assert.deepEqual((converge!.data as { findings: unknown[] }).findings, [
    row(1, f1, "fixed"), row(1, f2, "rejected", "the input cannot be empty"), row(2, later, "noted"),
  ]);
});

test("a fixer dropped leaves its findings open, shows them so to the next review, and the station is still done", async () => {
  const f1 = finding("F1", "must-fix");
  const { jobs, decision, converge } = await walk({ reviews: [[f1], []], fixes: ["fail", "fail"] });
  assert.deepEqual(decision, { kind: "done" });
  assert.equal(converge!.status, "done");
  assert.equal(converge!.why, "2 rounds: 1 open");
  const [only] = (converge!.data as { findings: { verdict: string; note: string }[] }).findings;
  assert.equal(only.verdict, "open");
  assert.match(only.note, /the fixer's process failed/);
  assert.match(jobs.filter((j) => j.station === "fx-converge")[1].prompt, /- round 1 F1, must-fix, src\/F1\.ts:1: problem F1\. Verdict: open, the fixer's process failed/);
});

test("a review that cannot be had halts the station; resume, then run starts it again at round 1", async () => {
  const f1 = finding("F1", "must-fix");
  const cwd = repo();
  const { jobs, runner } = fakeRunner({ reviews: ["fail", "fail", [f1], []], fixes: [fixed("F1")] });
  const o = { issue: "5", line: "bugfix", profile: profileWith(2), runner, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks: true };
  const halted = await run(o);
  assert.equal(halted.kind, "halt");
  assert.deepEqual(halted, { kind: "halt", station: "fx-converge", why: "the reviewer's process failed (exit code 1)", needs: "fix the cause, then fx resume" });
  resume({ issue: "5", cwd, clock: o.clock });
  assert.deepEqual(await run(o), { kind: "done" });
  const reviews = jobs.filter((j) => j.station === "fx-converge").map((j) => /Round (\d) of/.exec(j.prompt)![1]);
  assert.deepEqual(reviews, ["1", "1", "1", "2"]);
  const converge = readEvents(logPath(cwd, "5")).findLast((e) => e.event === "station.finished" && e.station === "fx-converge");
  assert.equal(converge!.why, "2 rounds: 1 fixed");
});

test("converge.rounds 1 gives one review and one fix, and no review after the fix", async () => {
  const f1 = finding("F1", "must-fix");
  const { steps, converge } = await walk({ reviews: [[f1]], fixes: [fixed("F1")] }, 1);
  assert.deepEqual(steps, ["fx-converge", "fx-fix"]);
  assert.equal(converge!.why, "1 round: 1 fixed");
});

test("a station run by hand with no run.started reviews from the run's base, not from the current HEAD", async () => {
  const cwd = repo();
  const { jobs, runner } = fakeRunner({ reviews: [[], []], fixes: [] });
  const o = { issue: "5", line: "bugfix", station: "fx-converge", profile: profileWith(2), runner, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks: true };
  await runOneStation(o);
  commit(cwd, "by-hand.txt");
  await runOneStation(o);
  const prompt = jobs.filter((j) => j.station === "fx-converge")[1].prompt;
  assert.match(prompt, /- added by-hand\.txt/);
  assert.equal(readEvents(logPath(cwd, "5")).some((e) => e.event === "run.started"), false);
});

test("a commit an interrupted fix left is dropped when the station is run again", async () => {
  const f1 = finding("F1", "must-fix");
  const cwd = repo();
  const { runner } = fakeRunner({ reviews: [[f1], []], fixes: [] });
  let stopped!: () => void;
  const interrupted = new Promise<void>((resolve) => (stopped = resolve));
  const first: typeof runner = async (job) => {
    if (job.station !== "fx-fix") return runner(job);
    writeFileSync(join(job.cwd, "left.ts"), "// a comment\nexport const x = 1;\n");
    git(job.cwd, "add", "left.ts");
    git(job.cwd, "commit", "-qm", "Add left.ts\n\nCo-Authored-By: Claude <noreply@anthropic.com>");
    stopped();
    return new Promise(() => {});
  };
  const o = { issue: "5", line: "bugfix", profile: profileWith(2), runner: first, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks: true };
  void run(o);
  await interrupted;
  const left = git(cwd, "rev-parse", "HEAD");
  rmSync(logPath(cwd, "5").replace(/\.jsonl$/, ".lock"));

  const again = await run({ ...o, runner });
  assert.equal(again.kind, "done");
  assert.equal(git(cwd, "log", "--format=%s", "-n", "3").includes("Add left.ts"), false);
  assert.equal(existsSync(join(cwd, "left.ts")), false);
  const events = readEvents(logPath(cwd, "5"));
  assert.deepEqual(events.filter((e) => e.event === "converge.dropped").map((e) => [e.dropped, e.head]), [[left, git(cwd, "rev-parse", "HEAD")]]);
  const converge = events.findLast((e) => e.event === "station.finished" && e.station === "fx-converge");
  assert.equal(converge!.status, "done");
});

test("after a halt in round 2 and a resume, round 1 is not run again and its findings and verdicts stay in the record", async () => {
  const f1 = finding("F1", "must-fix");
  const f2 = finding("F2", "can-wait");
  const cwd = repo();
  const { jobs, runner } = fakeRunner({ reviews: [[f1, f2], "fail", "fail", []], fixes: [[{ id: "F1", verdict: "rejected", note: "the input cannot be empty" }]] });
  const o = { issue: "5", line: "bugfix", profile: profileWith(3), runner, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks: true };
  assert.equal((await run(o)).kind, "halt");
  resume({ issue: "5", cwd, clock: o.clock });
  assert.deepEqual(await run(o), { kind: "done" });
  const rounds = jobs.filter((j) => j.station === "fx-converge").map((j) => /Round (\d) of/.exec(j.prompt)![1]);
  assert.deepEqual(rounds, ["1", "2", "2", "2"]);
  assert.match(jobs.filter((j) => j.station === "fx-converge").at(-1)!.prompt, /- round 1 F1, must-fix, .*Verdict: rejected, the input cannot be empty/);
  const converge = readEvents(logPath(cwd, "5")).findLast((e) => e.event === "station.finished" && e.station === "fx-converge");
  assert.equal(converge!.why, "2 rounds: 1 rejected, 1 noted");
  assert.deepEqual((converge!.data as { findings: unknown[] }).findings, [row(1, f1, "rejected", "the input cannot be empty"), row(1, f2, "noted")]);
});

test("when every allowed round is already finished, the station ends done at once with their record", async () => {
  const f1 = finding("F1", "must-fix");
  const cwd = repo();
  const { jobs, runner } = fakeRunner({ reviews: [[f1]], fixes: [fixed("F1")] });
  const o = { issue: "5", line: "bugfix", profile: profileWith(1), runner, sinks: [], clock: clock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks: true };
  const log = logPath(cwd, "5");
  assert.deepEqual(await run(o), { kind: "done" });
  const events = readEvents(log);
  const keep = events.slice(0, events.findIndex((e) => e.event === "station.finished" && e.station === "fx-converge"));
  writeFileSync(log, keep.map((e) => `${JSON.stringify(e)}\n`).join(""));
  const steps = () => jobs.filter((j) => j.station === "fx-converge" || j.station === "fx-fix").length;
  const count = steps();
  assert.deepEqual(await run(o), { kind: "done" });
  assert.equal(steps(), count);
  const converge = readEvents(log).findLast((e) => e.event === "station.finished" && e.station === "fx-converge");
  assert.equal(converge!.why, "1 round: 1 fixed");
});
