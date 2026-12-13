import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Finding } from "../src/findings.ts";
import { fix } from "../src/fix.ts";
import type { Event } from "../src/log.ts";
import { openLog } from "../src/log.ts";
import type { StationJob, StationResult } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), "fx-fix-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  const base = git(cwd, "rev-parse", "HEAD");
  writeFileSync(join(cwd, "a.txt"), "the change\n");
  git(cwd, "add", "a.txt");
  git(cwd, "commit", "-qm", "Add a.txt");
  return { cwd, base };
}

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

const profile = parseProfile({
  name: "t", defaultBranch: "main", gate: { phase: ["test ! -e red.txt"], whole: ["true"] },
  models: { "fx-fix": "fix-model", "fx-build": "build-model", escalate: "big-model" }, attempts: 2,
});
const github = { issue: async () => ({ title: "T", body: "" }) };

const finding = (id: string): Finding => ({ id, where: `src/${id}.ts:1`, what: `problem ${id}`, shows: `a test that shows ${id}`, ran: true, class: "must-fix" });

const commit = (cwd: string, file: string) => {
  writeFileSync(join(cwd, file), `${file}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", `Add ${file}`);
};

type Act = (job: StationJob, attempt: number) => { verdicts?: unknown; outcome?: object; result?: Partial<StationResult> } | void;

async function go(act: Act, findings = [finding("F1"), finding("F2")], p = profile) {
  const { cwd, base } = repo();
  const head = git(cwd, "rev-parse", "HEAD");
  const jobs: StationJob[] = [];
  const events: Event[] = [];
  const runner = async (job: StationJob): Promise<StationResult> => {
    jobs.push(job);
    assert.ok(!existsSync(job.outcomePath), "the outcome file of an earlier attempt is deleted");
    const { verdicts, outcome = {}, result = {} } = act(job, jobs.length) ?? {};
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done", why: "fixed", data: { verdicts }, ...outcome }));
    return { exitCode: 0, seconds: 3, ...result };
  };
  const o = { issue: "7", line: "bugfix", profile: p, runner, sinks: [{ write: (e: Event) => events.push(e) }], clock: clock(), cwd, github, git: realGit, exec, checks: true };
  const verdicts = await fix(o, openLog(o), { at: { branch: "main", base }, round: 1, findings });
  return { cwd, head, jobs, events, verdicts };
}

const named = (events: Event[], name: string) => events.filter((e) => e.event === name);
const clean = (cwd: string) => git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory") === "";
const fixed = (...ids: string[]) => ids.map((id) => ({ id, verdict: "fixed", note: "" }));

test("every finding fixed with a commit comes back fixed, on the fix model, with the findings in full", async () => {
  const { cwd, head, jobs, events, verdicts } = await go((job) => {
    commit(job.cwd, "fix.txt");
    return { verdicts: fixed("F1", "F2") };
  });
  assert.deepEqual(verdicts, fixed("F1", "F2"));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].station, "fx-fix");
  assert.equal(jobs[0].model, "fix-model");
  const prompt = jobs[0].prompt;
  assert.match(prompt, /^# Fix\n/);
  const section = prompt.split("### Findings to fix\n\n")[1];
  for (const id of ["F1", "F2"]) for (const text of [`src/${id}.ts:1`, `problem ${id}`, `a test that shows ${id}`]) assert.ok(section.includes(text), text);
  assert.match(prompt, /commit all your work/);
  assert.match(prompt, /test ! -e red\.txt/);
  assert.notEqual(git(cwd, "rev-parse", "HEAD"), head);
  const [started] = named(events, "step.started");
  assert.deepEqual({ ...started, ts: undefined }, { ts: undefined, issue: "7", line: "bugfix", event: "step.started", station: "fx-converge", step: "fix", round: 1, attempt: 1, model: "fix-model" });
  const [finished] = named(events, "step.finished");
  assert.deepEqual([finished.station, finished.step, finished.round, finished.attempt, finished.exitCode, finished.seconds, finished.ok], ["fx-converge", "fix", 1, 1, 0, 3, true]);
  const [done] = named(events, "converge.fixed");
  assert.deepEqual([done.round, done.verdicts, done.head], [1, fixed("F1", "F2"), git(cwd, "rev-parse", "HEAD")]);
});

test("the fix model falls back to the build model", async () => {
  const p = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, models: { "fx-build": "build-model" } });
  const { jobs } = await go(() => ({ verdicts: [{ id: "F1", verdict: "rejected", note: "not a fault" }] }), [finding("F1")], p);
  assert.equal(jobs[0].model, "build-model");
});

test("a rejected finding with a note and no commit is accepted", async () => {
  const { cwd, head, jobs, verdicts } = await go(() => ({ verdicts: [{ id: "F1", verdict: "rejected", note: "the input cannot be empty" }] }), [finding("F1")]);
  assert.deepEqual(verdicts, [{ id: "F1", verdict: "rejected", note: "the input cannot be empty" }]);
  assert.equal(jobs.length, 1);
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
});

test("a fixer that leaves the tree dirty is handed back and then succeeds on the escalation model", async () => {
  const { cwd, jobs, events, verdicts } = await go((job, attempt) => {
    if (attempt === 1) writeFileSync(join(job.cwd, "loose.txt"), "loose\n");
    else {
      git(job.cwd, "add", "loose.txt");
      git(job.cwd, "commit", "-qm", "Add loose.txt");
    }
    return { verdicts: fixed("F1", "F2") };
  });
  assert.deepEqual(verdicts, fixed("F1", "F2"));
  assert.equal(jobs.length, 2);
  assert.equal(jobs[1].model, "big-model");
  assert.match(jobs[1].prompt, /rejected[\s\S]*clean: the station left uncommitted changes/);
  assert.ok(clean(cwd));
  assert.ok(existsSync(join(cwd, "loose.txt")));
  assert.deepEqual(named(events, "step.finished").map((e) => e.ok), [false, true]);
});

test("a fixer that turns the gate red twice is dropped and its findings are open", async () => {
  const { cwd, head, jobs, events, verdicts } = await go((job, attempt) => {
    if (attempt === 1) commit(job.cwd, "red.txt");
    else commit(job.cwd, "more.txt");
    return { verdicts: fixed("F1", "F2") };
  });
  assert.equal(jobs.length, 2);
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
  assert.ok(clean(cwd));
  assert.equal(verdicts.length, 2);
  assert.deepEqual(verdicts.map((v) => [v.id, v.verdict]), [["F1", "open"], ["F2", "open"]]);
  for (const v of verdicts) assert.match(v.note, /gate: the gate's phase tier is not ok/);
  const [done] = named(events, "converge.fixed");
  assert.deepEqual(done.verdicts.map(({ id, verdict }: { id: string; verdict: string }) => ({ id, verdict })), [{ id: "F1", verdict: "open" }, { id: "F2", verdict: "open" }]);
  assert.equal(done.head, head);
});

test("verdicts missing for a finding are a failure, handed back with the reason", async () => {
  const { jobs, verdicts } = await go((job, attempt) => {
    commit(job.cwd, `fix-${attempt}.txt`);
    return { verdicts: fixed("F1") };
  });
  assert.equal(jobs.length, 2);
  assert.match(jobs[1].prompt, /F2: no verdict/);
  assert.deepEqual(verdicts.map((v) => [v.id, v.verdict]), [["F1", "open"], ["F2", "open"]]);
  assert.match(verdicts[1].note, /F2: no verdict/);
});

test("a finding called fixed with no new commit is a failure", async () => {
  const { jobs, verdicts } = await go(() => ({ verdicts: fixed("F1") }), [finding("F1")]);
  assert.equal(jobs.length, 2);
  assert.match(jobs[1].prompt, /a finding is called fixed but there is no new commit/);
  assert.deepEqual(verdicts, [{ id: "F1", verdict: "open", note: "a finding is called fixed but there is no new commit" }]);
});

test("a failed process or an outcome that is not done hands the job back", async () => {
  const exited = await go(() => ({ verdicts: fixed("F1"), result: { exitCode: 1 } }), [finding("F1")]);
  assert.equal(exited.jobs.length, 2);
  assert.equal(exited.verdicts[0].verdict, "open");
  const halted = await go(() => ({ outcome: { status: "halt", why: "cannot fix" } }), [finding("F1")]);
  assert.equal(halted.jobs.length, 2);
  assert.deepEqual(halted.verdicts, [{ id: "F1", verdict: "open", note: "cannot fix" }]);
});

test("the profile's rules are in the fix's input", async () => {
  const { jobs } = await go((job) => {
    commit(job.cwd, "fix.txt");
    return { verdicts: fixed("F1", "F2") };
  }, undefined, { ...profile, rules: ["keep it small"] });
  assert.ok(jobs[0].prompt.includes("### Rules of this repository\n\n- keep it small"));
});
