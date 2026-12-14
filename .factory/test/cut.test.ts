import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UsageError } from "../src/check.ts";
import { cutInput } from "../src/cut.ts";
import { logPath, readEvents, type Event } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import { planPath } from "../src/planning.ts";
import { writeWork } from "../src/work.ts";
import type { StationJob, StationRunner } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import type { GitHub } from "../src/ports/github.ts";
import { parseProfile } from "../src/profile.ts";
import { run } from "../src/run.ts";
import { noPullRequests, withOrigin } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

const DIR = "openspec/changes";
const PLAN = "# Plan: Filter the menu\n\n## Facts\n\n- the menu is one list, in src/menu.ts\n\n## Decisions\n\n- D1 Chips or a select: chips (from the issue)\n- D2 Empty category: every dish (recommended)\n\n## Open\n";
const ID = "menu-filter";
const tasks = "## 1. The filter's logic\n- [ ] 1.1 A failing test\n- [ ] 1.2 The filter\n\n## 2. The chips\nproof: none\n- [ ] 2.1 The chips\n";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function repo(): string {
  const cwd = scratch("fx-cut-");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return withOrigin(cwd);
}

function fakeClock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

type Cut = { spec?: boolean; tasks?: string; source?: boolean; name?: string };

function cut(cwd: string, c: Cut = {}): string {
  const root = join(cwd, DIR, ID);
  write(join(root, "proposal.md"), "# Filter the menu\n\n## Why\n\nOne category.\n");
  if (c.spec !== false) write(join(root, "specs", "menu", "spec.md"), "## ADDED Requirements\n");
  write(join(root, "tasks.md"), c.tasks ?? tasks);
  if (c.source) write(join(cwd, "src", "filter.ts"), "export const filter = 1;\n");
  git(cwd, "add", "-A", "--", DIR, ...(c.source ? ["src"] : []));
  git(cwd, "commit", "-q", "--allow-empty", "-m", "Cut the change");
  return c.name ?? ID;
}

const github: GitHub = { ...noPullRequests, issue: async () => ({ title: "Filter the menu", body: "Guests want one category." }) };

function setup(cuts: Cut[], spec: Record<string, unknown> = {}, more: Record<string, unknown> = {}, line = "feature") {
  const cwd = repo();
  const jobs: StationJob[] = [];
  const runner: StationRunner = async (job) => {
    jobs.push(job);
    if (job.station === "fx-plan") {
      writeFileSync(planPath(cwd, "7"), PLAN);
      writeFileSync(job.outcomePath, JSON.stringify({ station: "fx-plan", status: "done" }));
    } else if (job.station === "fx-cut") {
      const n = jobs.filter((j) => j.station === "fx-cut").length;
      const change = cut(cwd, cuts[Math.min(n, cuts.length) - 1]);
      writeFileSync(job.outcomePath, JSON.stringify({ station: "fx-cut", status: "done", data: { change } }));
    } else writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "ask", why: "stop here" }));
    return { exitCode: 0, seconds: 1 };
  };
  const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, models: { "fx-cut": "opus", "fx-build": "sonnet" }, spec: { dir: DIR, ...spec }, ...more });
  const go = () => run({ issue: "7", line, profile, runner, sinks: [], clock: fakeClock(), cwd, github, git: realGit, exec, checks: true });
  const events = () => readEvents(logPath(cwd, "7"));
  return { cwd, jobs, go, events };
}

const checked = (events: Event[]) => events.filter((e) => e.event === "station.checked" && e.station === "fx-cut").map((e) => ({ failed: e.failed, skipped: e.skipped }));

test("a good cut is accepted and the run goes on to fx-build phase 1 of the change", async () => {
  const { jobs, go, events } = setup([{}]);
  const d = await go();
  assert.deepEqual(d, { kind: "wait", who: "person", station: "fx-build", why: "stop here" });
  const accepted = events().filter((e) => e.event === "cut.accepted");
  assert.deepEqual(accepted.map((e) => [e.change, e.phases]), [[ID, 2]]);
  assert.equal(events().filter((e) => e.event === "work.read").length, 1);
  const build = events().find((e) => e.event === "station.started" && e.station === "fx-build");
  assert.equal(build?.phase, "1");
  const prompt = jobs[0].prompt;
  assert.equal(jobs[0].station, "fx-cut");
  assert.equal(jobs[0].model, "opus");
  assert.match(prompt, /# Filter the menu\nGuests want one category\./);
  assert.match(prompt, /openspec\/changes\/<id>\//);
  assert.match(prompt, /\^\[a-z0-9\]\[a-z0-9-\]\*\$/);
  assert.match(jobs[1].prompt, /Station: fx-build, phase 1: The filter's logic/);
});

async function rejected(cuts: Cut[], spec: Record<string, unknown> = {}) {
  const s = setup(cuts, spec);
  const d = await s.go();
  assert.equal(d.kind, "halt");
  assert.equal(d.kind === "halt" && d.station, "fx-cut");
  assert.equal(s.events().filter((e) => e.event === "cut.accepted").length, 0);
  assert.equal(s.events().filter((e) => e.event === "station.rejected" && e.station === "fx-cut").length, 2);
  return checked(s.events())[0];
}

test("a cut with no spec file is rejected on the change check, and what depends on it is skipped", async () => {
  const c = await rejected([{ spec: false }]);
  assert.deepEqual((c.failed as { check: string }[]).map((f) => f.check), ["change"]);
  assert.deepEqual(c.skipped, ["tasks", "only-the-change"]);
});

test("a cut with a ticked box is rejected on the tasks check", async () => {
  const c = await rejected([{ tasks: tasks.replace("- [ ] 1.2", "- [x] 1.2") }]);
  assert.deepEqual((c.failed as { check: string }[]).map((f) => f.check), ["tasks"]);
});

test("a cut whose tasks.md does not read is rejected on the tasks check", async () => {
  const c = await rejected([{ tasks: "## 1. Nothing\n" }]);
  assert.deepEqual((c.failed as { check: string }[]).map((f) => f.check), ["tasks"]);
});

test("a cut that also edits a source file is rejected: a cut writes no code", async () => {
  const c = await rejected([{ source: true }]);
  const failed = c.failed as { check: string; why: string }[];
  assert.deepEqual(failed.map((f) => f.check), ["only-the-change"]);
  assert.match(failed[0].why, /src\/filter\.ts/);
});

test("a cut whose validate command fails is rejected on the validate check", async () => {
  const c = await rejected([{}], { validate: "test {change} = other" });
  assert.deepEqual((c.failed as { check: string }[]).map((f) => f.check), ["validate"]);
});

test("a validate command that cannot be run fails as such", async () => {
  const c = await rejected([{}], { validate: "fx-no-such-command-anywhere {change}" });
  assert.deepEqual(c.failed, [{ check: "validate", why: "the spec's validate command could not be run" }]);
});

test("a validate command that passes, with the change's id put in, accepts the cut", async () => {
  const { go, events } = setup([{}], { validate: `test {change} = ${ID}` });
  assert.equal((await go()).kind, "wait");
  assert.deepEqual(checked(events()), [{ failed: [], skipped: [] }]);
});

test("a cut that names a change that is not there is rejected on the change check", async () => {
  const c = await rejected([{ name: "other-change" }], { validate: "true {change}" });
  assert.deepEqual((c.failed as { check: string }[]).map((f) => f.check), ["change"]);
  assert.deepEqual(c.skipped, ["tasks", "only-the-change", "validate"]);
});

test("a cut whose id is not a change id is rejected on the change check", async () => {
  const c = await rejected([{ name: "../escape" }]);
  assert.deepEqual((c.failed as { check: string }[]).map((f) => f.check), ["change"]);
});

test("a cut rejected once and then good is accepted on the second attempt", async () => {
  const { jobs, go, events } = setup([{ spec: false }, {}]);
  assert.equal((await go()).kind, "wait");
  assert.equal(events().filter((e) => e.event === "station.rejected" && e.station === "fx-cut").length, 1);
  assert.deepEqual(events().filter((e) => e.event === "cut.accepted").map((e) => e.change), [ID]);
  assert.match(jobs[1].prompt, /Your last attempt was rejected\n\nchange: /);
});

test("a work.md left in the run folder stops a feature run before anything is read from it, and names it", async () => {
  const { cwd, jobs, go, events } = setup([{}]);
  writeWork(workPath(cwd, "7"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "none" }] });
  await assert.rejects(go(), (e: Error) => e instanceof UsageError && e.message.includes(`delete ${workPath(cwd, "7")}`));
  assert.equal(jobs.length, 0);
  assert.deepEqual(events(), []);
  rmSync(workPath(cwd, "7"));
  assert.equal((await go()).kind, "wait");
  assert.match(jobs[0].prompt, /Guests want one category\./);
});

test("a work.md that appears after the change is accepted does not stop the run", async () => {
  const { cwd, go } = setup([{}]);
  await go();
  writeWork(workPath(cwd, "7"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "none" }] });
  assert.equal((await go()).kind, "wait");
});

for (const dir of [`${DIR}/`, `./${DIR}`, `./${DIR}//`]) {
  test(`with spec.dir written ${dir} a good cut is accepted`, async () => {
    const { go, events } = setup([{}], { dir });
    assert.equal((await go()).kind, "wait");
    assert.deepEqual(checked(events()), [{ failed: [], skipped: [] }]);
  });
}

const HELD = "### What each phase will be held to";
const COMMENTS_RULE = "add no comment: a reason that matters goes into a test's name or the commit message; a comment that is already there may be reworded or removed";

test("the cut is told the rules fx-build's phases are held to, the comments rule among them, and that no task may ask to break one", async () => {
  const { jobs, go } = setup([{}]);
  await go();
  const section = jobs[0].prompt.split(HELD)[1]?.split("\n\nBase commit")[0] ?? "";
  assert.ok(section.includes(`- ${COMMENTS_RULE}`));
  assert.ok(section.includes("- stay on the branch named above"));
  assert.ok(section.trim().endsWith("Write no task that asks a builder to break one of these: a task that asks for a comment, for example, makes its phase fail."));
});

test("a profile that allows comments tells the cut no comments rule", async () => {
  const { jobs, go } = setup([{}], {}, { comments: { forbid: false } });
  await go();
  assert.ok(jobs[0].prompt.includes(HELD));
  assert.ok(!jobs[0].prompt.includes(COMMENTS_RULE));
});

test("the build's input gains no held-to section and keeps its own rules", async () => {
  const { jobs, go } = setup([{}]);
  await go();
  assert.equal(jobs[1].station, "fx-build");
  assert.ok(!jobs[1].prompt.includes(HELD));
  assert.match(jobs[1].prompt, /### Rules the script holds the result to\n\n[^#]*- add no comment: /);
});

const SETTLED = "### The plan a person settled";

test("on a planned run the cut is given the settled plan's facts and decisions, and told the decisions hold over the issue", async () => {
  const { jobs, go, events } = setup([{}], {}, { models: { "fx-plan": "opus", "fx-cut": "opus", "fx-build": "sonnet" } }, "planned");
  await go();
  assert.ok(events().some((e) => e.event === "plan.settled"));
  const cutJob = jobs.find((j) => j.station === "fx-cut")!;
  const section = cutJob.prompt.split(SETTLED)[1]?.split("\n\nThe change goes in")[0] ?? "";
  assert.equal(section, [
    "",
    "",
    "Facts:",
    "",
    "- the menu is one list, in src/menu.ts",
    "",
    "Decisions:",
    "",
    "- D1 Chips or a select: chips (from the issue)",
    "- D2 Empty category: every dish (recommended)",
    "",
    "Build what the decisions say; where a decision and the issue differ, the decision holds.",
  ].join("\n"));
});

test("on a feature run the cut's input holds no plan, even when a plan file lies in the run's folder", async () => {
  const { cwd, jobs, go } = setup([{}]);
  write(planPath(cwd, "7"), PLAN);
  await go();
  assert.ok(!jobs[0].prompt.includes(SETTLED));
  assert.deepEqual(Object.keys(cutInput({ cwd, issue: "7", profile: parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } }) })), ["brief", "dir", "held"]);
});
