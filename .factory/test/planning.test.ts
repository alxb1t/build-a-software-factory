import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildInput, type InputParts } from "../src/input.ts";
import { LINES } from "../src/lines.ts";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import { answersPath, planPath } from "../src/planning.ts";
import type { StationJob, StationRunner } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import type { GitHub } from "../src/ports/github.ts";
import { parseProfile } from "../src/profile.ts";
import { resume, run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";
import { fakeGhOnPath, noPullRequests, withOrigin } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

fakeGhOnPath();

const root = fileURLToPath(new URL("..", import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(branch = "main"): string {
  const cwd = scratch("fx-plan-");
  git(cwd, "init", "-q", "-b", branch);
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function fakeClock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

const github: GitHub = { ...noPullRequests, issue: async () => ({ title: "Filter the menu", body: "Guests want one category." }) };

const question = (n: number) => `### Q${n} Which category is the default?\nRecommended: all of them\nWhy: nobody misses a dish\n`;
const asking = (...ns: number[]) => `# Plan: Filter the menu\n\n## Facts\n\n- guests want one category, from the issue\n\n## Decisions\n\n- D1 Chips: one row (from the issue)\n\n## Open\n\n${ns.map(question).join("\n")}`;
const settled = (...decisions: string[]) => `# Plan: Filter the menu\n\n## Facts\n\n- guests want one category, from the issue\n\n## Decisions\n\n- D1 Chips: one row (from the issue)\n${decisions.map((d) => `${d}\n`).join("")}\n## Open\n`;

type Round = (cwd: string, job: StationJob) => void | "ask";

function setup(rounds: Round[], more: Record<string, unknown> = {}) {
  const cwd = withOrigin(repo());
  const jobs: StationJob[] = [];
  const runner: StationRunner = async (job) => {
    jobs.push(job);
    if (job.station === "fx-plan") {
      const n = jobs.filter((j) => j.station === "fx-plan").length;
      const status = rounds[Math.min(n, rounds.length) - 1](cwd, job) ?? "done";
      writeFileSync(job.outcomePath, JSON.stringify({ station: "fx-plan", status, why: "1 fact" }));
    } else writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "ask", why: "stop here" }));
    return { exitCode: 0, seconds: 1 };
  };
  const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, models: { "fx-plan": "opus", "fx-cut": "opus" }, ...more });
  const go = () => run({ issue: "7", line: "planned", profile, runner, sinks: [], clock: fakeClock(), cwd, github, git: realGit, exec, checks: true });
  const events = () => readEvents(logPath(cwd, "7"));
  return { cwd, jobs, go, events };
}

const writes = (text: string): Round => (cwd) => {
  mkdirSync(dirname(planPath(cwd, "7")), { recursive: true });
  writeFileSync(planPath(cwd, "7"), text);
};

test("the line planned is fx-plan, then the stations of feature in their order", () => {
  assert.deepEqual(LINES.planned, ["fx-plan", ...LINES.feature]);
});

test("fx run --line planned --stub walks the whole line", () => {
  const target = repo("dev");
  writeWork(workPath(target, "1"), { title: "T", brief: "", phases: [{ id: "1", title: "A", detail: "", proof: "test" }] });
  const env = { ...process.env, FX_PROFILE: join(root, "test", "fixtures", "profile.json"), FX_CLAUDE_BIN: "/nonexistent/claude" };
  const r = spawnSync(process.execPath, [join(root, "fx.ts"), "run", "1", "--line", "planned", "--stub", "--cwd", target], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  const finished = readEvents(logPath(target, "1")).filter((e) => e.event === "station.finished").map((e) => e.station);
  assert.deepEqual(finished, ["fx-plan", "fx-cut", "fx-build", "fx-simplify", "fx-converge", "fx-release"]);
});

test("a planned run fetches the issue into brief.md and refuses a work.md before the cut, as feature does", async () => {
  const s = setup([writes(asking(2))]);
  await s.go();
  assert.equal(readFileSync(join(dirname(workPath(s.cwd, "7")), "brief.md"), "utf8"), "# Filter the menu\nGuests want one category.");
  const other = setup([writes(settled())]);
  writeWork(workPath(other.cwd, "7"), { title: "T", brief: "", phases: [{ id: "1", title: "A", detail: "", proof: "test" }] });
  await assert.rejects(other.go(), /work order is the change fx-cut writes/);
});

const parts = (plan: InputParts["plan"]): InputParts => ({
  prose: "# Plan", issue: "7", line: "planned", station: "fx-plan", branch: "fx/7", base: "b".repeat(40), gate: [], rules: [], outcomePath: "/o.json", plan,
});

test("a first round is given the issue, the plan file to write and its round, and no plan or answers", () => {
  const text = buildInput(parts({ brief: "# Filter\nOne category.", path: "/r/plan.md", round: 1, rounds: 3 }));
  assert.match(text, /### The issue\n\n# Filter\nOne category\./);
  assert.match(text, /`\/r\/plan\.md`/);
  assert.match(text, /Round 1 of 3/);
  assert.ok(!text.includes("The plan so far"));
  assert.ok(!text.includes("The answers so far"));
  assert.ok(!text.includes("last round"));
});

test("a middle round is given the plan so far and the answers so far", () => {
  const text = buildInput(parts({ brief: "B", path: "/r/plan.md", plan: "# Plan: X", answers: "### Q1 Which?\nAnswer: all\nBy: person", round: 2, rounds: 3 }));
  assert.match(text, /### The plan so far\n\n# Plan: X/);
  assert.match(text, /### The answers so far\n\n### Q1 Which\?\nAnswer: all/);
  assert.match(text, /Round 2 of 3/);
  assert.ok(!text.includes("last round"));
});

test("the last round is told to ask nothing more and settle every open point by its recommended answer", () => {
  const text = buildInput(parts({ brief: "B", path: "/r/plan.md", plan: "# Plan: X", round: 3, rounds: 3 }));
  assert.match(text, /Round 3 of 3/);
  assert.match(text, /This is the last round: ask nothing more\. Settle every open point by its recommended answer, with the source `recommended`, and leave Open empty\./);
});

test("plan.rounds is a whole number from 1 to 5 and defaults to 3", () => {
  const valid = { name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } };
  assert.deepEqual(parseProfile(valid).plan, { rounds: 3 });
  for (const rounds of [1, 5]) assert.deepEqual(parseProfile({ ...valid, plan: { rounds } }).plan, { rounds });
  for (const rounds of [0, 6, 1.5, "2"]) assert.throws(() => parseProfile({ ...valid, plan: { rounds } }), /plan\.rounds/);
  assert.throws(() => parseProfile({ ...valid, plan: { turns: 1 } }), /unknown key: plan\.turns/);
});

const failedChecks = (events: ReturnType<typeof readEvents>) =>
  events.filter((e) => e.event === "station.checked" && e.station === "fx-plan").map((e) => (e.failed as { check: string }[]).map((f) => f.check));

async function rejectedOn(round: Round, check: string) {
  const s = setup([round]);
  const head = git(s.cwd, "rev-parse", "HEAD");
  const d = await s.go();
  assert.equal(d.kind, "halt");
  assert.equal(d.kind === "halt" && d.station, "fx-plan");
  assert.deepEqual(failedChecks(s.events()).map((f) => f[0]), [check, check]);
  assert.equal(s.events().filter((e) => e.event === "station.rejected" && e.station === "fx-plan").length, 2);
  assert.match(s.jobs[1].prompt, new RegExp(`### Your last attempt was rejected\\n\\n${check}: `));
  assert.equal(git(s.cwd, "rev-parse", "HEAD"), head);
  assert.equal(git(s.cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "");
  return s;
}

test("a round that commits is rejected on unmoved, and the commit is taken back before the hand-back and the halt", async () => {
  await rejectedOn((cwd, job) => {
    writes(settled())(cwd, job);
    git(cwd, "commit", "-q", "--allow-empty", "-m", "a commit");
  }, "unmoved");
});

test("a round that leaves a file in the tree is rejected on clean, and the file is removed", async () => {
  const s = await rejectedOn((cwd, job) => {
    writes(settled())(cwd, job);
    writeFileSync(join(cwd, "stray.txt"), "x");
  }, "clean");
  assert.ok(!existsSync(join(s.cwd, "stray.txt")));
});

test("a round with no plan file, or one that does not read, is rejected on plan", async () => {
  await rejectedOn(() => {}, "plan");
  await rejectedOn(writes("no title\n"), "plan");
});

test("a round that leaves an answered question open, or drops it from Decisions, is rejected on answered", async () => {
  for (const text of [asking(2), settled()]) {
    const again = setup([writes(text)]);
    mkdirSync(dirname(answersPath(again.cwd, "7")), { recursive: true });
    writeFileSync(answersPath(again.cwd, "7"), "### Q2 Which category is the default?\nAnswer: all\nBy: person\n\n");
    const d = await again.go();
    assert.equal(d.kind, "halt");
    assert.deepEqual(failedChecks(again.events()).map((f) => f[0]), ["answered", "answered"]);
  }
});

test("a decision made from an answer carries the source its By names, or the round is rejected on answered", async () => {
  for (const [by, wrong, right] of [["recommended", "answered", "recommended"], ["person", "recommended", "answered"], ["person", "from the issue", "answered"]]) {
    const again = setup([writes(settled(`- D2 Default: all (${wrong})`))]);
    mkdirSync(dirname(answersPath(again.cwd, "7")), { recursive: true });
    writeFileSync(answersPath(again.cwd, "7"), `### Q2 Which category is the default?\nAnswer: all\nBy: ${by}\n\n`);
    const d = await again.go();
    assert.equal(d.kind, "halt");
    assert.deepEqual(failedChecks(again.events()).map((f) => f[0]), ["answered", "answered"]);
    assert.ok(again.jobs[1].prompt.includes(`D2 has the source '${wrong}', and should have '${right}'`), by);
  }
});

test("a settled plan ends the station done, logs plan.settled and goes on to the cut", async () => {
  const s = setup([writes(settled())]);
  const d = await s.go();
  const plan = s.events().find((e) => e.event === "station.finished" && e.station === "fx-plan");
  assert.equal(plan?.status, "done");
  assert.equal(plan?.why, "settled: 1 decisions in 1 rounds");
  assert.deepEqual(s.events().filter((e) => e.event === "plan.settled").map((e) => [e.decisions, e.rounds]), [[1, 1]]);
  assert.deepEqual(d, { kind: "wait", who: "person", station: "fx-cut", why: "stop here" });
  assert.equal(s.jobs[0].model, "opus");
});

test("open questions before the last round make the station ask, with each question, and the run waits", async () => {
  const s = setup([writes(asking(2, 3))]);
  const d = await s.go();
  assert.deepEqual(d, { kind: "wait", who: "person", station: "fx-plan", why: "2 questions: fx answer 7" });
  const plan = s.events().find((e) => e.event === "station.finished" && e.station === "fx-plan");
  assert.equal(plan?.status, "ask");
  assert.deepEqual((plan?.data as { questions: unknown[] }).questions, [2, 3].map((id) => ({ id, question: "Which category is the default?", recommended: "all of them", why: "nobody misses a dish" })));
  assert.equal(s.events().filter((e) => e.event === "plan.asked").length, 1);
});

test("open questions in the last round halt the run, naming the plan file", async () => {
  const s = setup([writes(asking(2))], { plan: { rounds: 1 } });
  const d = await s.go();
  assert.equal(d.kind, "halt");
  assert.equal(d.kind === "halt" && d.why, "the plan is not settled after 1 rounds");
  assert.equal(d.kind === "halt" && d.needs, `answer the open questions in ${planPath(s.cwd, "7")} by hand and fx resume, or start the run anew`);
  assert.match(s.jobs[0].prompt, /This is the last round/);
});

test("a run asks two questions, and started again after the answers and the cleared wait, settles and goes on to the cut", async () => {
  const s = setup([writes(asking(2, 3)), writes(settled("- D2 Default: all (answered)", "- D3 Order: by price (answered)"))]);
  assert.equal((await s.go()).kind, "wait");
  writeFileSync(answersPath(s.cwd, "7"), "### Q2 Which category is the default?\nAnswer: all\nBy: person\n\n### Q3 Which category is the default?\nAnswer: by price\nBy: person\n\n");
  resume({ issue: "7", cwd: s.cwd, clock: fakeClock() });
  const d = await s.go();
  assert.deepEqual(d, { kind: "wait", who: "person", station: "fx-cut", why: "stop here" });
  const plans = s.jobs.filter((j) => j.station === "fx-plan");
  assert.match(plans[0].prompt, /Round 1 of 3/);
  assert.match(plans[1].prompt, /Round 2 of 3/);
  assert.match(plans[1].prompt, /### The answers so far\n\n### Q2/);
  assert.match(plans[1].prompt, /### The plan so far\n\n# Plan: Filter the menu/);
  assert.equal(s.events().findLast((e) => e.event === "station.finished" && e.station === "fx-plan")?.why, "settled: 3 decisions in 2 rounds");
});

test("a commit made on the branch while the run waited on the questions is kept by the next round", async () => {
  const s = setup([writes(asking(2)), writes(settled("- D2 Default: all (answered)"))]);
  assert.equal((await s.go()).kind, "wait");
  writeFileSync(join(s.cwd, "mine.txt"), "mine");
  git(s.cwd, "add", "mine.txt");
  git(s.cwd, "commit", "-qm", "mine");
  const mine = git(s.cwd, "rev-parse", "HEAD");
  writeFileSync(answersPath(s.cwd, "7"), "### Q2 Which category is the default?\nAnswer: all\nBy: person\n\n");
  resume({ issue: "7", cwd: s.cwd, clock: fakeClock() });
  assert.equal((await s.go()).kind, "wait");
  assert.equal(git(s.cwd, "rev-parse", "HEAD"), mine);
  assert.deepEqual(failedChecks(s.events()), [[], []]);
});

test("a round whose model says ask is counted and judged by the plan file, so plan.rounds still ends the questions", async () => {
  const s = setup([(cwd, job) => {
    writes(asking(2))(cwd, job);
    return "ask";
  }], { plan: { rounds: 2 } });
  const first = await s.go();
  assert.deepEqual(first, { kind: "wait", who: "person", station: "fx-plan", why: "1 questions: fx answer 7" });
  writeFileSync(answersPath(s.cwd, "7"), "");
  resume({ issue: "7", cwd: s.cwd, clock: fakeClock() });
  const second = await s.go();
  assert.equal(second.kind === "halt" && second.why, "the plan is not settled after 2 rounds");
  assert.match(s.jobs[1].prompt, /Round 2 of 2/);
});
