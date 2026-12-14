// The checks after fx-build, driven through `run` with a fake runner that really commits in a temporary repository.
import { test } from "node:test";
import { openingPullRequests, withOrigin } from "./fake-gh.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { logPath, readEvents, type Event } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import { stubRunner, type StationJob, type StationRunner } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";
import { accept, commit as commitCheck, type Check, type Context } from "../src/accept.ts";
import { scratch } from "./scratch.ts";

const noFindings = (job: { prompt: string }) => {
  const path = /Write the findings to `([^`]+)`/.exec(job.prompt)?.[1];
  if (path !== undefined) writeFileSync(path, "[]");
};

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(): string {
  const cwd = scratch("fx-accept-");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function fakeClock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

const base = { name: "t", defaultBranch: "main", gate: { phase: ["test ! -e red.txt"], whole: ["true"] }, models: { "fx-build": "sonnet" } };
const github = { ...openingPullRequests, issue: async () => ({ title: "T", body: "" }) };

// What one attempt of the fake station does in the checkout, before it writes its `done`.
type Act = (cwd: string, job: StationJob) => void;
const commit = (file: string, message = `Add ${file}`): Act => (cwd) => {
  writeFileSync(join(cwd, file), `${file}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", message);
};
const dirty: Act = (cwd) => writeFileSync(join(cwd, "loose.txt"), "x\n");
const nothing: Act = () => {};

// A runner that does the next act on each fx-build attempt (the last one repeating), records those jobs, and leaves done.
function acting(...acts: Act[]) {
  const jobs: StationJob[] = [];
  const runner: StationRunner = async (job) => {
    if (job.station === "fx-build") {
      acts[Math.min(jobs.length, acts.length - 1)](job.cwd, job);
      jobs.push(job);
    }
    noFindings(job);
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1 };
  };
  return { jobs, runner };
}

function setup(profile: Record<string, unknown> = base, phases = ["1"]) {
  const cwd = repo();
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: phases.map((id) => ({ id, title: `P${id}`, detail: "", proof: "test" as const })) });
  const go = (runner: StationRunner, checks = true) =>
    run({ issue: "5", line: "bugfix", profile: parseProfile(profile), runner, sinks: [], clock: fakeClock(), cwd: withOrigin(cwd), github, git: realGit, exec, checks });
  const events = () => readEvents(logPath(cwd, "5"));
  const build = () => events().filter((e) => e.station === "fx-build" || (e.event.startsWith("gate.") && e.tier === "phase"))
    .map((e) => e.event === "station.finished" ? `${e.event} ${e.status}` : e.event);
  return { cwd, go, events, build };
}

const checked = (events: Event[]) => events.filter((e) => e.event === "station.checked" && e.station === "fx-build");

test("a good phase passes every check, the gate runs on its commit, and fx-build is done", async () => {
  const { cwd, go, build, events } = setup();
  const { runner } = acting(commit("a.txt"));
  assert.equal((await go(runner)).kind, "done");
  assert.deepEqual(build(), ["station.started", "gate.started", "gate.step", "gate.finished", "station.checked", "station.finished done"]);
  const [c] = checked(events());
  assert.deepEqual({ phase: c.phase, attempt: c.attempt, ok: c.ok, failed: c.failed }, { phase: "1", attempt: 1, ok: true, failed: [] });
  assert.equal(events().find((e) => e.event === "gate.started")!.head, git(cwd, "rev-parse", "HEAD"));
});

test("two phases: each is built, checked and gated in turn", async () => {
  const { go, events } = setup(base, ["1", "2"]);
  const { runner } = acting(commit("a.txt"), commit("b.txt"));
  assert.equal((await go(runner)).kind, "done");
  assert.deepEqual(checked(events()).map((e) => [e.phase, e.ok]), [["1", true], ["2", true]]);
});

test("a phase that leaves the tree dirty is rejected, then halts after the last attempt", async () => {
  const { go, build, events } = setup();
  const { jobs, runner } = acting(dirty);
  const d = await go(runner);
  assert.deepEqual(d, { kind: "halt", station: "fx-build", why: "clean: the station left uncommitted changes; commit: the station made no commit",
    needs: "fix the cause, then fx resume" });
  assert.equal(jobs.length, 2, "the profile's default is two attempts");
  assert.deepEqual(build().filter((e) => !e.startsWith("gate.")), [
    "station.started", "station.checked", "station.rejected",
    "station.started", "station.checked", "station.rejected", "station.finished halt", "halt"]);
  const rejected = events().filter((e) => e.event === "station.rejected");
  assert.deepEqual(rejected.map((e) => [e.phase, e.attempt]), [["1", 1], ["1", 2]]);
  assert.match(String(rejected[0].why), /^clean: the station left uncommitted changes\n/);
  assert.deepEqual(checked(events())[0].failed, [
    { check: "clean", why: "the station left uncommitted changes" },
    { check: "commit", why: "the station made no commit" }]);
  assert.deepEqual(checked(events())[0].skipped, ["gate"]);
  assert.ok(!events().some((e) => e.event === "gate.started"), "the gate is not run on a dirty tree");
});

test("a check whose dependency failed is skipped and named, and the checks after it still run", async () => {
  const seen: string[] = [];
  const check = (name: string, why?: string, needs?: string[]): Check => ({ name, rule: name, needs, run: async () => { seen.push(name); return why; } });
  const result = await accept([check("a", "bad"), check("b", undefined, ["a"]), check("c"), check("d", undefined, ["b"]), check("e", undefined, ["c"])], {} as Context);
  assert.deepEqual(result, { failed: [{ check: "a", why: "bad" }], skipped: ["b", "d"], notes: {} });
  assert.deepEqual(seen, ["a", "c", "e"]);
});

test("a phase that makes no commit is rejected for it", async () => {
  const { go, events } = setup();
  await go(acting(nothing).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "commit", why: "the station made no commit" }]);
});

test("a phase that rewrites history is rejected for it", async () => {
  const { cwd, go, events } = setup();
  commit("old.txt")(cwd, {} as StationJob);
  const rewrite: Act = (dir) => { git(dir, "reset", "-q", "--hard", "HEAD~1"); commit("new.txt")(dir, {} as StationJob); };
  await go(acting(rewrite).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "commit", why: "the station rewrote history" }]);
});

test("a phase that leaves the run's branch is rejected for it", async () => {
  const { go, events } = setup();
  const away: Act = (dir) => { git(dir, "switch", "-qc", "elsewhere"); commit("a.txt")(dir, {} as StationJob); };
  await go(acting(away).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "branch", why: "the station left branch fx/5 for elsewhere" }]);
});

test("a commit whose message carries an attribution line is rejected, in any case and after a symbol", async () => {
  for (const line of ["Co-Authored-By: A Model <m@example.com>", "co-authored-by: x", "🤖 Generated with a tool", "Generated by a model"]) {
    const { go, events } = setup();
    await go(acting(commit("a.txt", `Add a\n\n${line}`)).runner);
    assert.deepEqual(checked(events())[0].failed, [{ check: "attribution", why: `a commit message carries an attribution line: ${line}` }], line);
  }
});

test("an attribution line is allowed when the profile allows it, and a line that only mentions generation is never one", async () => {
  const allowed = setup({ ...base, commit: { attribution: true } });
  assert.equal((await allowed.go(acting(commit("a.txt", "Add a\n\nCo-Authored-By: x")).runner)).kind, "done");
  const plain = setup();
  assert.equal((await plain.go(acting(commit("a.txt", "Add a\n\nThe generated files are kept.")).runner)).kind, "done");
});

test("a phase whose commit turns the gate red is rejected for it", async () => {
  const { go, events } = setup();
  await go(acting(commit("red.txt")).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "gate", why: "the gate's phase tier is not ok: test ! -e red.txt" }]);
});

test("a phase rejected once and then good is done; the second attempt is told why, with the escalation model", async () => {
  const { go, events } = setup({ ...base, models: { "fx-build": "sonnet", escalate: "opus" } });
  const { jobs, runner } = acting(dirty, (cwd) => { git(cwd, "add", "loose.txt"); git(cwd, "commit", "-qm", "Add loose"); });
  assert.equal((await go(runner)).kind, "done");
  assert.deepEqual(jobs.map((j) => j.model), ["sonnet", "opus"]);
  assert.ok(!jobs[0].prompt.includes("rejected"));
  assert.match(jobs[1].prompt, /rejected[^]*clean: the station left uncommitted changes/);
  assert.deepEqual(checked(events()).map((e) => [e.attempt, e.ok]), [[1, false], [2, true]]);
  assert.equal(events().filter((e) => e.event === "station.finished" && e.station === "fx-build").length, 1);
});

test("the profile's attempts bound the tries; one attempt halts at once", async () => {
  const { go } = setup({ ...base, attempts: 1 });
  const { jobs, runner } = acting(dirty);
  assert.equal((await go(runner)).kind, "halt");
  assert.equal(jobs.length, 1);
});

test("the prompt states the rules the script holds the station to", async () => {
  const { go } = setup();
  const { jobs, runner } = acting(commit("a.txt"));
  await go(runner);
  for (const rule of ["uncommitted", "new commit", "branch", "attribution", "gate"]) assert.match(jobs[0].prompt, new RegExp(`### Rules[^]*${rule}`), rule);
});

test("a station that does not end done, and the stations after fx-simplify, get no checks", async () => {
  const { go, events } = setup();
  const halting: StationRunner = async (job) => {
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: job.station === "fx-build" ? "halt" : "done", why: "stuck" }));
    return { exitCode: 0, seconds: 1 };
  };
  assert.equal((await go(halting)).kind, "halt");
  assert.deepEqual(events().filter((e) => e.event === "station.checked"), []);
  const good = setup();
  await good.go(acting(commit("a.txt")).runner);
  assert.deepEqual(good.events().filter((e) => e.event === "station.checked").map((e) => e.station), ["fx-build", "fx-simplify"]);
});

test("with checks off, as under --stub, nothing is checked and no station.checked is written", async () => {
  const { go, events } = setup();
  assert.equal((await go(stubRunner(), false)).kind, "done");
  assert.deepEqual(checked(events()), []);
});

const write = (file: string, text: string): Act => (cwd) => {
  mkdirSync(dirname(join(cwd, file)), { recursive: true });
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", `Add ${file}`);
};

test("a phase that adds a comment is rejected, naming its place", async () => {
  const { go, events } = setup();
  await go(acting(write("src/a.ts", "let a = 1;\n// a comment\n")).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "comments", why: "the change adds a comment: src/a.ts:2" }]);
});

test("a comment failure names five places and how many more there are", async () => {
  const { go, events } = setup();
  await go(acting(write("a.py", Array.from({ length: 8 }, (_, i) => `# ${i}`).join("\n") + "\n")).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "comments", why: "the change adds a comment: a.py:1, a.py:2, a.py:3, a.py:4, a.py:5 and 3 more" }]);
});

test("a comment the change only keeps, a directive, and a comment in a file of no known kind pass", async () => {
  const { cwd, go } = setup();
  commit("old.ts")(cwd, {} as StationJob);
  write("old.ts", "// old\n")(cwd, {} as StationJob);
  const act: Act = (dir) => {
    writeFileSync(join(dir, "old.ts"), "// old\nlet b;\n// @ts-expect-error\n");
    writeFileSync(join(dir, "notes.md"), "# Notes\n// x\n");
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "More");
  };
  assert.equal((await go(acting(act).runner)).kind, "done");
});

test("a phase that rewords a comment already there passes, and one that adds a comment beside it fails naming its lines", async () => {
  const reword = setup();
  write("src/a.ts", "let a = 1;\n// old words\n")(reword.cwd, {} as StationJob);
  assert.equal((await reword.go(acting(write("src/a.ts", "let a = 1;\n// new words\n")).runner)).kind, "done");
  const more = setup();
  write("src/a.ts", "let a = 1;\n// old words\n")(more.cwd, {} as StationJob);
  await more.go(acting(write("src/a.ts", "let a = 1;\n// new words\n// and more\n")).runner);
  assert.deepEqual(checked(more.events())[0].failed, [{ check: "comments", why: "the change adds a comment: src/a.ts:2, src/a.ts:3" }]);
});

test("with comments.forbid false the check is not in the list", async () => {
  const { go, events } = setup({ ...base, comments: { forbid: false } });
  assert.equal((await go(acting(write("a.ts", "// a comment\n")).runner)).kind, "done");
  assert.ok(!JSON.stringify(checked(events())).includes("comments"));
});

test("the prompt states the comment rule", async () => {
  const { go } = setup();
  const { jobs, runner } = acting(commit("a.txt"));
  await go(runner);
  assert.match(jobs[0].prompt, /### Rules[^]*no comment/);
});

function sayingNoChange(...acts: Act[]) {
  const jobs: StationJob[] = [];
  const runner: StationRunner = async (job) => {
    let data: object | undefined;
    if (job.station === "fx-build") {
      acts[Math.min(jobs.length, acts.length - 1)](job.cwd, job);
      jobs.push(job);
      data = { noChange: true };
    }
    noFindings(job);
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done", why: "the code already does it", ...(data ? { data } : {}) }));
    return { exitCode: 0, seconds: 1 };
  };
  return { jobs, runner };
}

test("a phase that says nothing changed, on an unmoved HEAD and a clean tree, is done after clean and branch alone", async () => {
  const { go, events } = setup({ ...base, test: { files: "\\.test\\.ts$", command: "node --test {files}" } });
  await go(sayingNoChange(nothing).runner);
  assert.equal(events().find((e) => e.event === "station.finished" && e.station === "fx-build")!.status, "done");
  const [c] = checked(events());
  assert.deepEqual({ ok: c.ok, failed: c.failed, skipped: c.skipped, noChange: c.noChange }, { ok: true, failed: [], skipped: [], noChange: true });
  assert.ok(!events().some((e) => e.event === "gate.started" && e.tier === "phase"), "the gate has nothing to look at");
  assert.ok(!("proof" in c), "the proof has nothing to look at");
});

test("a phase that says nothing changed but leaves the tree dirty is rejected on clean", async () => {
  const { go, events } = setup();
  await go(sayingNoChange(dirty).runner);
  assert.deepEqual(checked(events())[0].failed, [{ check: "clean", why: "the station left uncommitted changes" }]);
});

test("a phase that says nothing changed but made a commit is rejected on no-change and handed back", async () => {
  const { go, events } = setup();
  const { jobs, runner } = sayingNoChange(commit("a.txt"), nothing);
  await go(runner);
  assert.equal(jobs.length, 2);
  assert.deepEqual(checked(events())[0].failed, [{ check: "no-change", why: "the outcome says nothing changed, but there is a new commit" }]);
  assert.match(jobs[1].prompt, /rejected[^]*no-change: the outcome says nothing changed, but there is a new commit/);
});

test("the build's commit rule allows no commit for a phase that needs no change", () => {
  assert.equal(commitCheck.rule, "end on at least one new commit on top of where the branch stood, unless the phase needs no change and your outcome says so with data.noChange; do not amend, rebase or reset what was there");
});
