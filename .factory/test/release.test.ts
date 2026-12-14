import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import type { StationJob, StationResult } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { realGitHub, type GitHub } from "../src/ports/github.ts";
import { parseProfile } from "../src/profile.ts";
import { resume, run, runOneStation } from "../src/run.ts";
import { writeWork } from "../src/work.ts";
import { pullRequestGh } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const profileWith = (whole: string[], merge = "none") => parseProfile({
  name: "t", defaultBranch: "main", gate: { phase: ["true"], whole }, merge,
  models: { "fx-build": "b", "fx-converge": "r" }, converge: { rounds: 1 },
});

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

function clone(origin: string): string {
  const dir = scratch("fx-release-");
  git(dir, "clone", "-q", origin, ".");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  return dir;
}

function commit(dir: string, file: string, text: string): string {
  writeFileSync(join(dir, file), text);
  git(dir, "add", file);
  git(dir, "commit", "-qm", `Add ${file}`);
  return git(dir, "rev-parse", "HEAD");
}

function moveOrigin(origin: string, file: string, text: string): string {
  const other = clone(origin);
  const sha = commit(other, file, text);
  git(other, "push", "-q", "origin", "main");
  return sha;
}

function setup() {
  const origin = scratch("fx-release-origin-");
  git(origin, "init", "-q", "--bare", "-b", "main");
  const seed = clone(origin);
  git(seed, "switch", "-qc", "main");
  commit(seed, "a.txt", "a\n");
  git(seed, "push", "-q", "origin", "main");
  const cwd = clone(origin);
  writeWork(workPath(cwd, "5"), { title: "Keep the clock on time", brief: "", phases: [{ id: "1", title: "one", detail: "", proof: "none" }] });
  return { origin, cwd };
}

const finding = { id: "F1", where: "src/clock.ts:1", what: "the drift is not logged", shows: "a day's run", ran: true, class: "can-wait" };

function runner(beforeReview: () => void = () => {}) {
  return async (job: StationJob): Promise<StationResult> => {
    if (job.station === "fx-release") throw new Error("fx-release runs no model");
    if (job.station === "fx-build") commit(job.cwd, "build.txt", "mine\n");
    if (job.station === "fx-converge") {
      beforeReview();
      writeFileSync(/Write the findings to `([^`]+)`/.exec(job.prompt)![1], JSON.stringify([finding]));
    }
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done", why: "the clock keeps time" }));
    return { exitCode: 0, seconds: 1 };
  };
}

function options(cwd: string, o: { whole?: string[]; merge?: string; beforeReview?: () => void } = {}) {
  return { issue: "5", line: "bugfix", profile: profileWith(o.whole ?? ["true"], o.merge), runner: runner(o.beforeReview), sinks: [], clock: clock(),
    cwd, github: realGitHub, git: realGit, exec, checks: true };
}

const events = (cwd: string) => readEvents(logPath(cwd, "5"));
const remoteHead = (origin: string) => git(origin, "for-each-ref", "--format=%(objectname)", "refs/heads/fx/5");
const release = (cwd: string) => events(cwd).findLast((e) => e.event === "station.finished" && e.station === "fx-release")!;

test("a clean run brings in, gates, pushes and opens a pull request whose description holds the review's findings and the gate", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  assert.deepEqual(await run(options(cwd)), { kind: "done" });
  const head = git(cwd, "rev-parse", "HEAD");
  assert.equal(remoteHead(origin), head);
  const [pr] = gh.prs();
  assert.equal(gh.prs().length, 1);
  assert.deepEqual({ base: pr.base, head: pr.head, title: pr.title }, { base: "main", head: "fx/5", title: "one" });
  assert.match(pr.body, /^Refs #5\n/);
  assert.ok(pr.body.includes("| 1 | F1 | can-wait | the drift is not logged | noted |"));
  assert.ok(pr.body.includes(`## The gate\n\nHead \`${head.slice(0, 7)}\`, clean.`));
  const finished = release(cwd);
  assert.equal(finished.status, "done");
  assert.equal(finished.why, pr.url);
  assert.deepEqual(finished.data, { pr: { number: 1, url: pr.url } });
  const e = events(cwd);
  assert.deepEqual(e.find((x) => x.event === "release.pushed")!.branch, "fx/5");
  assert.equal(e.find((x) => x.event === "release.pushed")!.head, head);
  const opened = e.find((x) => x.event === "release.pr")!;
  assert.deepEqual({ number: opened.number, url: opened.url, opened: opened.opened }, { number: 1, url: pr.url, opened: true });
  assert.ok(e.some((x) => x.event === "gate.finished" && x.tier === "whole"));
});

test("a second run of the station updates the pull request and opens no second one; the default branch moved before the first push is rebased, after it merged", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  let first = "";
  await run(options(cwd, { beforeReview: () => { first = moveOrigin(origin, "c.txt", "c\n"); } }));
  assert.equal(git(cwd, "rev-parse", "HEAD~1"), first, "rebased: the run's commit sits on the moved default branch");
  assert.equal(git(cwd, "rev-list", "--merges", "--count", "HEAD"), "0");
  assert.equal(remoteHead(origin), git(cwd, "rev-parse", "HEAD"));
  const pushedFirst = git(cwd, "rev-parse", "HEAD");

  const second = moveOrigin(origin, "d.txt", "d\n");
  const o = await runOneStation({ ...options(cwd), station: "fx-release" });
  assert.equal(o.status, "done");
  assert.equal(git(cwd, "rev-parse", "HEAD^1"), pushedFirst, "merged: the pushed commits keep their ids");
  assert.equal(git(cwd, "rev-parse", "HEAD^2"), second);
  assert.equal(remoteHead(origin), git(cwd, "rev-parse", "HEAD"));
  assert.equal(gh.prs().length, 1);
  assert.ok(gh.prs()[0].body.includes(`Head \`${git(cwd, "rev-parse", "--short=7", "HEAD")}\``));
  assert.equal(gh.calls().filter((c) => c.args[0] === "pr" && c.args[1] === "create").length, 1);
  const prs = events(cwd).filter((x) => x.event === "release.pr");
  assert.deepEqual(prs.map((x) => x.opened), [true, false]);
});

test("a conflict with the moved default branch halts the station and pushes nothing", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  const d = await run(options(cwd, { beforeReview: () => { moveOrigin(origin, "build.txt", "theirs\n"); } }));
  assert.equal(d.kind, "halt");
  assert.match(release(cwd).why as string, /does not merge cleanly: build\.txt/);
  assert.deepEqual(release(cwd).data, { needs: "fix the cause, then fx resume" });
  assert.equal(remoteHead(origin), "");
  assert.deepEqual(gh.calls(), []);
});

test("a red whole gate halts naming the step that is not ok and pushes nothing", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  const d = await run(options(cwd, { whole: ["true", "exit 3"] }));
  assert.equal(d.kind, "halt");
  assert.match(release(cwd).why as string, /whole gate.*exit 3/);
  assert.doesNotMatch(release(cwd).why as string, /true/);
  assert.equal(remoteHead(origin), "");
  assert.deepEqual(gh.calls(), []);
});

test("a failing gh halts after the push with what gh printed; resume and run then open the pull request", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  gh.fail(true);
  const d = await run(options(cwd));
  assert.equal(d.kind, "halt");
  assert.match(release(cwd).why as string, /HTTP 502: the server is down/);
  assert.equal(remoteHead(origin), git(cwd, "rev-parse", "HEAD"));
  assert.deepEqual(gh.prs(), []);

  gh.fail(false);
  resume({ issue: "5", cwd, clock: clock() });
  assert.deepEqual(await run(options(cwd)), { kind: "done" });
  assert.equal(gh.prs().length, 1);
  assert.equal(release(cwd).why, gh.prs()[0].url);
});

test("merge auto is not built yet: the station halts after the pull request", async (t) => {
  const gh = pullRequestGh(t);
  const { cwd } = setup();
  const d = await run(options(cwd, { merge: "auto" }));
  assert.equal(d.kind, "halt");
  assert.equal(release(cwd).why, "merge: auto is not built yet");
  assert.equal(gh.prs().length, 1);
});

const killedDuringBringIn = async (stop: (cwd: string) => void, pushed: boolean) => {
  const { origin, cwd } = setup();
  let theirs = "";
  const stopped = async (dir: string) => { stop(dir); throw new Error("killed"); };
  await run({ ...options(cwd, { beforeReview: () => {
    if (pushed) git(cwd, "push", "-q", "-u", "origin", "fx/5");
    theirs = moveOrigin(origin, "c.txt", "c\n");
  } }), git: { ...realGit, rebaseOnto: stopped, mergeIn: stopped } });
  const log = logPath(cwd, "5");
  const lines = readFileSync(log, "utf8").split("\n");
  const started = lines.findLastIndex((l) => l.includes('"station.started"') && l.includes('"fx-release"'));
  writeFileSync(log, `${lines.slice(0, started + 1).join("\n")}\n`);
  return { origin, cwd, theirs };
};

const stops = {
  rebase: (cwd: string) => assert.throws(() => git(cwd, "rebase", "-q", "-x", "false", "origin/main")),
  merge: (cwd: string) => { git(cwd, "merge", "-q", "--no-ff", "--no-commit", "origin/main"); },
};

for (const [name, stop] of Object.entries(stops)) {
  test(`a ${name} left stopped by a killed release is undone by the next run, which releases`, async (t) => {
    pullRequestGh(t);
    const { origin, cwd, theirs } = await killedDuringBringIn(stop, name === "merge");
    assert.deepEqual(await run(options(cwd)), { kind: "done" });
    assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
    assert.equal(git(cwd, "merge-base", "HEAD", theirs), theirs);
    assert.equal(remoteHead(origin), git(cwd, "rev-parse", "HEAD"));
    assert.ok(events(cwd).some((e) => e.event === "branch.restored"));
  });
}

test("a merge of another branch begun after a killed release is left alone", async (t) => {
  pullRequestGh(t);
  const { cwd } = await killedDuringBringIn(() => {}, false);
  git(cwd, "switch", "-qc", "theirs", "HEAD~1");
  commit(cwd, "d.txt", "d\n");
  git(cwd, "switch", "-q", "fx/5");
  git(cwd, "merge", "-q", "--no-ff", "--no-commit", "theirs");
  await assert.rejects(run(options(cwd)), /the tree is not clean/);
  assert.equal(git(cwd, "rev-parse", "--verify", "MERGE_HEAD"), git(cwd, "rev-parse", "theirs"));
});

test("the evidence runs after the whole gate and before the push, and its text is a section of the description", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  const seen = join(scratch("fx-release-seen-"), "remote.txt");
  const command = `git ls-remote origin refs/heads/fx/5 > ${seen}; echo '- build.txt'`;
  const profile = parseProfile({ ...profileWith(["true"]), evidence: [{ title: "Change impact", command }] });
  assert.deepEqual(await run({ ...options(cwd), profile }), { kind: "done" });
  assert.equal(readFileSync(seen, "utf8"), "", "the branch is not pushed yet when the evidence runs");
  assert.equal(remoteHead(origin), git(cwd, "rev-parse", "HEAD"));
  assert.ok(gh.prs()[0].body.includes("## Change impact\n\n- build.txt\n\n## The run"));
  const order = events(cwd).map((e) => e.event).filter((e) => ["gate.finished", "evidence.ran", "release.pushed"].includes(e));
  assert.deepEqual(order.slice(-3), ["gate.finished", "evidence.ran", "release.pushed"]);
});

test("an evidence command that cleans ignored files does not stop the release or empty the description", async (t) => {
  const gh = pullRequestGh(t);
  const { cwd } = setup();
  writeFileSync(join(cwd, ".git", "info", "exclude"), ".tmp/\n");
  const profile = parseProfile({ ...profileWith(["true"]), evidence: [{ title: "Change impact", command: "git clean -fdxq; echo '- build.txt'" }] });
  assert.deepEqual(await run({ ...options(cwd), profile }), { kind: "done" });
  const [pr] = gh.prs();
  assert.equal(pr.title, "one");
  for (const part of ["## What it does", "## The gate", "## Change impact\n\n- build.txt", "## The run"]) assert.ok(pr.body.includes(part), part);
});

test("in a fork the issue is read from the repository of the issues and the pull request is opened in the fork, against its default branch", async () => {
  const { origin, cwd } = setup();
  rmSync(workPath(cwd, "5"));
  const asked: unknown[][] = [];
  const github: GitHub = {
    issue: async (...a) => { asked.push(["issue", ...a.slice(1)]); return { title: "The clock drifts", body: "By a minute." }; },
    pullRequestOf: async (...a) => { asked.push(["pullRequestOf", ...a.slice(1)]); return undefined; },
    openPullRequest: async (_cwd, pr, repo) => { asked.push(["openPullRequest", pr.base, pr.head, pr.body.split("\n")[0], repo]); return { number: 4, url: "https://github.com/me/clinic/pull/4" }; },
    updatePullRequest: async () => { throw new Error("no update expected"); },
    postComment: async () => { throw new Error("no comment expected"); },
    updateComment: async () => { throw new Error("no comment expected"); },
  };
  const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, issues: "acme/clinic",
    models: { "fx-build": "b", "fx-converge": "r" }, converge: { rounds: 1 } });
  const o = { ...options(cwd), profile, github, git: { ...realGit, originRepo: async () => "me/clinic" } };
  assert.deepEqual(await run(o), { kind: "done" });
  assert.deepEqual(asked, [
    ["issue", 5, "acme/clinic"],
    ["pullRequestOf", "fx/5", "me/clinic"],
    ["openPullRequest", "main", "fx/5", "Refs acme/clinic#5", "me/clinic"],
  ]);
  assert.equal(remoteHead(origin), git(cwd, "rev-parse", "HEAD"));
});

test("a run whose branch holds no change against where it started halts before the push and opens no pull request", async (t) => {
  const gh = pullRequestGh(t);
  const { origin, cwd } = setup();
  const nothing = async (job: StationJob): Promise<StationResult> => {
    if (job.station === "fx-converge") writeFileSync(/Write the findings to `([^`]+)`/.exec(job.prompt)![1], "[]");
    const data = job.station === "fx-build" ? { data: { noChange: true } } : {};
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done", why: "the clock already keeps time", ...data }));
    return { exitCode: 0, seconds: 1 };
  };
  const d = await run({ ...options(cwd), runner: nothing });
  assert.equal(d.kind, "halt");
  assert.equal(release(cwd).why, "nothing to release: no phase changed anything");
  assert.deepEqual(release(cwd).data, { needs: "close the issue if it is already fixed, or change the work order and start the run anew" });
  assert.equal(remoteHead(origin), "");
  assert.deepEqual(gh.calls(), []);
});
