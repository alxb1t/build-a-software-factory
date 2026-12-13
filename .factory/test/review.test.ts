import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Event } from "../src/log.ts";
import { openLog } from "../src/log.ts";
import type { StationJob, StationResult } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { review, type Earlier } from "../src/review.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(extra?: (cwd: string) => void) {
  const cwd = mkdtempSync(join(tmpdir(), "fx-review-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  const base = git(cwd, "rev-parse", "HEAD");
  writeFileSync(join(cwd, "other.txt"), "other work\n");
  git(cwd, "add", "other.txt");
  git(cwd, "commit", "-qm", "Other work");
  const from = git(cwd, "rev-parse", "HEAD");
  writeFileSync(join(cwd, "a.txt"), "the change under review\n");
  git(cwd, "add", "a.txt");
  git(cwd, "commit", "-qm", "Add a.txt");
  extra?.(cwd);
  return { cwd, base, from };
}

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, models: { "fx-converge": "rev-model" }, attempts: 2 });
const github = { issue: async () => ({ title: "T", body: "" }) };

const finding = (id: string, cls: "must-fix" | "can-wait") => ({ id, where: `src/${id}.ts:1`, what: `problem ${id}`, shows: "a test", ran: true, class: cls });

type Act = (job: StationJob, findingsPath: string, attempt: number) => { findings?: unknown; text?: string; outcome?: object; result?: Partial<StationResult> } | void;

async function go(act: Act, round = 1, earlier: Earlier[] = [], extra?: (cwd: string) => void) {
  const { cwd, base, from } = repo(extra);
  const head = git(cwd, "rev-parse", "HEAD");
  const jobs: StationJob[] = [];
  const events: Event[] = [];
  const findingsPath = join(cwd, ".tmp", "factory", "runs", "7", `findings-${round}.json`);
  const runner = async (job: StationJob): Promise<StationResult> => {
    jobs.push(job);
    assert.ok(!existsSync(findingsPath), "the findings file of an earlier attempt is deleted");
    assert.ok(!existsSync(job.outcomePath), "the outcome file of an earlier attempt is deleted");
    const { findings, text, outcome = {}, result = {} } = act(job, findingsPath, jobs.length) ?? {};
    if (text !== undefined) writeFileSync(findingsPath, text);
    else if (findings !== undefined) writeFileSync(findingsPath, JSON.stringify(findings));
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done", why: "reviewed", ...outcome }));
    return { exitCode: 0, seconds: 2, costUsd: 0.5, tokensIn: 10, tokensOut: 20, ...result };
  };
  const o = { issue: "7", line: "bugfix", profile, runner, sinks: [{ write: (e: Event) => events.push(e) }], clock: clock(), cwd, github, git: realGit, exec, checks: true };
  const result = await review(o, openLog(o), { at: { branch: "main", base, from }, round, earlier });
  return { cwd, head, jobs, events, result, findingsPath, from };
}

const named = (events: Event[], name: string) => events.filter((e) => e.event === name);
const clean = (cwd: string) => git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory") === "";

test("a review's findings come back and are logged, one event each, on the converge model", async () => {
  const { jobs, events, result, findingsPath, from } = await go(() => ({ findings: [finding("F1", "must-fix"), finding("F2", "can-wait"), finding("F3", "must-fix")] }));
  assert.deepEqual(result, { findings: [finding("F1", "must-fix"), finding("F2", "can-wait"), finding("F3", "must-fix")] });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].station, "fx-converge");
  assert.equal(jobs[0].model, "rev-model");
  const prompt = jobs[0].prompt;
  assert.match(prompt, /^# Review\n/);
  assert.match(prompt, /- added a\.txt/);
  assert.doesNotMatch(prompt, /other\.txt|the change under review/);
  assert.match(prompt, new RegExp(`git diff ${from}\\.\\.HEAD`));
  assert.match(prompt, /Round 1 of 2/);
  assert.ok(prompt.includes(findingsPath));
  assert.doesNotMatch(prompt, /Earlier findings/);
  const [started] = named(events, "step.started");
  assert.deepEqual({ ...started, ts: undefined }, { ts: undefined, issue: "7", line: "bugfix", event: "step.started", station: "fx-converge", step: "review", round: 1, attempt: 1, model: "rev-model" });
  const [finished] = named(events, "step.finished");
  assert.deepEqual([finished.station, finished.step, finished.round, finished.attempt, finished.model, finished.exitCode, finished.seconds, finished.costUsd, finished.tokensIn, finished.tokensOut, finished.ok], ["fx-converge", "review", 1, 1, "rev-model", 0, 2, 0.5, 10, 20, true]);
  const [reviewed] = named(events, "converge.reviewed");
  assert.deepEqual([reviewed.round, reviewed.mustFix, reviewed.canWait], [1, 2, 1]);
  assert.deepEqual(named(events, "finding").map((e) => [e.round, e.id, e.class, e.where, e.what]), [
    [1, "F1", "must-fix", "src/F1.ts:1", "problem F1"],
    [1, "F2", "can-wait", "src/F2.ts:1", "problem F2"],
    [1, "F3", "must-fix", "src/F3.ts:1", "problem F3"],
  ]);
});

test("an empty list of findings is a review with nothing to fix", async () => {
  const { result, events } = await go(() => ({ findings: [] }));
  assert.deepEqual(result, { findings: [] });
  const [reviewed] = named(events, "converge.reviewed");
  assert.deepEqual([reviewed.mustFix, reviewed.canWait], [0, 0]);
  assert.deepEqual(named(events, "finding"), []);
});

test("a reviewer that edits a file is undone and tried again with the reason", async () => {
  const { cwd, head, jobs, events, result } = await go((job, _p, attempt) => {
    if (attempt === 1) writeFileSync(join(job.cwd, "a.txt"), "edited by the reviewer\n");
    return { findings: [] };
  });
  assert.deepEqual(result, { findings: [] });
  assert.equal(jobs.length, 2);
  assert.match(jobs[1].prompt, /rejected[\s\S]*the reviewer changed the checkout/);
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
  assert.ok(clean(cwd));
  assert.deepEqual(named(events, "step.finished").map((e) => e.ok), [false, true]);
  assert.equal(named(events, "converge.reviewed").length, 1);
});

test("a reviewer that commits is undone, and after the last attempt the failure comes back", async () => {
  const { cwd, head, jobs, events, result } = await go((job) => {
    writeFileSync(join(job.cwd, "b.txt"), "b\n");
    git(job.cwd, "add", "b.txt");
    git(job.cwd, "commit", "-qm", "Add b.txt");
    return { findings: [] };
  });
  assert.deepEqual(result, { failed: "the reviewer changed the checkout" });
  assert.equal(jobs.length, 2);
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
  assert.ok(clean(cwd));
  assert.deepEqual(named(events, "converge.reviewed"), []);
});

test("a findings file that does not parse is tried again and then fails with the error's text", async () => {
  const { jobs, result, findingsPath } = await go(() => ({ text: "not json" }));
  assert.equal(jobs.length, 2);
  assert.deepEqual(result, { failed: `${findingsPath}: not JSON` });
  assert.ok(jobs[1].prompt.includes(`${findingsPath}: not JSON`));
});

test("a failed process or an outcome that is not done is a failed review", async () => {
  const exited = await go(() => ({ findings: [], result: { exitCode: 1 } }));
  assert.equal(exited.jobs.length, 2);
  assert.ok("failed" in exited.result);
  const halted = await go(() => ({ findings: [], outcome: { status: "halt", why: "cannot read the change" } }));
  assert.ok("failed" in halted.result && halted.result.failed.includes("cannot read the change"));
});

test("the second round's input lists the earlier findings and what became of them", async () => {
  const earlier: Earlier[] = [
    { round: 1, finding: finding("F1", "must-fix"), verdict: { id: "F1", verdict: "fixed", note: "added a guard" } },
    { round: 1, finding: finding("F2", "can-wait") },
    { round: 1, finding: finding("F3", "must-fix"), verdict: { id: "F3", verdict: "rejected", note: "the input cannot be empty" } },
    { round: 2, finding: finding("F1", "can-wait") },
  ];
  const { jobs } = await go(() => ({ findings: [] }), 2, earlier);
  const prompt = jobs[0].prompt;
  assert.match(prompt, /Round 2 of 2/);
  const section = prompt.split("### Earlier findings and what became of them\n\n")[1].split("\n\n")[0];
  assert.deepEqual(section.split("\n"), [
    "- round 1 F1, must-fix, src/F1.ts:1: problem F1. Verdict: fixed, added a guard",
    "- round 1 F2, can-wait, src/F2.ts:1: problem F2. Verdict: none, not handed to the fixer",
    "- round 1 F3, must-fix, src/F3.ts:1: problem F3. Verdict: rejected, the input cannot be empty",
    "- round 2 F1, can-wait, src/F1.ts:1: problem F1. Verdict: none, not handed to the fixer",
  ]);
});

test("a change that adds a 2 MB file is reviewed: the input names the command and the files, not the diff", async () => {
  const { jobs, result } = await go(() => ({ findings: [] }), 1, [], (cwd) => {
    writeFileSync(join(cwd, "big.bin"), "0123456789abcdef\n".repeat(2 * 1024 * 1024 / 17));
    git(cwd, "add", "big.bin");
    git(cwd, "commit", "-qm", "Add big.bin");
  });
  assert.deepEqual(result, { findings: [] });
  assert.ok(jobs[0].prompt.length < 20000);
  assert.match(jobs[0].prompt, /- added big\.bin/);
});

test("the input lists the changed files with their status, at most 200, and says how many more", async () => {
  const { jobs } = await go(() => ({ findings: [] }), 1, [], (cwd) => {
    for (let i = 0; i < 205; i++) writeFileSync(join(cwd, `f${String(i).padStart(3, "0")}.txt`), "x\n");
    git(cwd, "rm", "-q", "other.txt");
    writeFileSync(join(cwd, "a.txt"), "changed\n");
    git(cwd, "add", "-A");
    git(cwd, "commit", "-qm", "Many");
  });
  const prompt = jobs[0].prompt;
  assert.match(prompt, /207 changed files:/);
  assert.equal(prompt.split("\n").filter((l) => /^- (added|modified|deleted) /.test(l)).length, 200);
  assert.match(prompt, /\nand 7 more\n/);
  assert.match(prompt, /- added a\.txt/);
});

test("a reviewer that switches to another branch is put back on the run's branch and tried again", async () => {
  const { cwd, head, jobs, result } = await go((job, _p, attempt) => {
    if (attempt === 1) git(job.cwd, "switch", "-qc", "elsewhere");
    return { findings: [] };
  });
  assert.deepEqual(result, { findings: [] });
  assert.equal(jobs.length, 2);
  assert.match(jobs[1].prompt, /rejected[\s\S]*the reviewer changed the checkout/);
  assert.equal(git(cwd, "branch", "--show-current"), "main");
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
});

test("the profile's rules are in the review's input", async () => {
  const { cwd, base, from } = repo();
  const jobs: StationJob[] = [];
  const runner = async (job: StationJob): Promise<StationResult> => {
    jobs.push(job);
    writeFileSync(join(cwd, ".tmp", "factory", "runs", "7", "findings-1.json"), "[]");
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1 };
  };
  const o = { issue: "7", line: "bugfix", profile: { ...profile, rules: ["keep it small"] }, runner, sinks: [], clock: clock(), cwd, github, git: realGit, exec, checks: true };
  await review(o, openLog(o), { at: { branch: "main", base, from }, round: 1, earlier: [] });
  assert.ok(jobs[0].prompt.includes("### Rules of this repository\n\n- keep it small"));
});
