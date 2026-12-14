import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.ts";
import { commentSink } from "../src/comment.ts";
import { fileSink, logPath, openLog, readEvents } from "../src/log.ts";
import { realGitHub } from "../src/ports/github.ts";
import { parseProfile } from "../src/profile.ts";
import { recordingGh } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

process.env.FX_PROFILE = fileURLToPath(new URL("fixtures/profile.json", import.meta.url));

const profile = (comment?: boolean) => parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, ...(comment === undefined ? {} : { comment }) });

const checkout = () => scratch("fx-comment-");

function start(cwd: string, o: { issue?: string; comment?: boolean } = {}) {
  const issue = o.issue ?? "5";
  const sink = commentSink({ cwd, issue, profile: profile(o.comment), github: realGitHub });
  const log = openLog({ issue, line: "bugfix", clock: () => new Date("2026-12-13T10:00:00Z"), sinks: [fileSink(logPath(cwd, issue)), sink] });
  return { sink, log };
}

const posted = { stdout: JSON.stringify({ id: 77 }) };

test("the first event posts a comment and every later one updates that same comment", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  const { sink, log } = start(cwd);
  log("run.started", { branch: "fx/5" });
  log("work.read", { phases: [{ id: "1" }, { id: "2" }] });
  log("station.started", { station: "fx-build", phase: "1", attempt: 1 });
  log("station.finished", { station: "fx-build", phase: "1", status: "done", why: "the clock | keeps\ntime", costUsd: 0.5, seconds: 3, attempt: 1 });
  log("release.pr", { number: 1, url: "https://github.com/o/r/pull/1", opened: true });
  log("halt", { station: "fx-build", why: "the gate is red", needs: "a fix" });
  await sink.flush();

  const made = calls();
  assert.equal(made.length, 3);
  assert.deepEqual(made[0].args.slice(0, 4), ["api", "repos/{owner}/{repo}/issues/5/comments", "-X", "POST"]);
  for (const call of made.slice(1)) assert.deepEqual(call.args.slice(0, 4), ["api", "repos/{owner}/{repo}/issues/comments/77", "-X", "PATCH"]);
  assert.match(made[0].files.body, /^\*\*bugfix\*\*: running\n/);
  const body = made[2].files.body;
  assert.match(body, /^\*\*bugfix\*\*: halted: the gate is red\n/);
  assert.ok(body.includes("| fx-build 1 | done | the clock \\| keeps time |"), body);
  assert.ok(body.includes("| fx-build 2 | - |"), body);
  assert.ok(body.includes("| fx-release | - |"), body);
  assert.ok(body.includes("Pull request: https://github.com/o/r/pull/1"), body);
  assert.ok(body.includes("Cost so far: $0.50"), body);
  assert.deepEqual(readEvents(logPath(cwd, "5")).filter((e) => e.event === "comment.posted").map((e) => e.id), [77]);
});

test("the state is waiting on a wait and done on run.finished", async (t) => {
  const calls = recordingGh(t, posted);
  const { sink, log } = start(checkout());
  log("wait", { station: "fx-plan", who: "person", why: "scope?" });
  log("run.finished", {});
  await sink.flush();
  assert.deepEqual(calls().map((c) => c.files.body.split("\n")[0]), ["**bugfix**: waiting", "**bugfix**: done"]);
});

test("an issue that is not a number posts nothing", async (t) => {
  const calls = recordingGh(t, posted);
  const { sink, log } = start(checkout(), { issue: "644-release" });
  log("run.started", {});
  await sink.flush();
  assert.deepEqual(calls(), []);
});

test("comment: false in the profile posts nothing", async (t) => {
  const calls = recordingGh(t, posted);
  const { sink, log } = start(checkout(), { comment: false });
  log("run.started", {});
  await sink.flush();
  assert.deepEqual(calls(), []);
});

test("a comment key that is not true or false is an error", () => {
  assert.throws(() => parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, comment: "no" }), /comment must be true or false/);
});

test("a failing gh is reported and does not stop the run", async (t) => {
  const calls = recordingGh(t, { stderr: "HTTP 502", code: 1 });
  const said = t.mock.method(console, "error", () => {});
  const cwd = checkout();
  const { sink, log } = start(cwd);
  log("run.started", {});
  log("run.finished", {});
  await sink.flush();
  assert.equal(calls().length, 2);
  assert.match(String(said.mock.calls[0].arguments[0]), /HTTP 502/);
  assert.ok(!readEvents(logPath(cwd, "5")).some((e) => e.event === "comment.posted"));
});

test("a second process of the same run updates the comment the first one posted", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  const first = start(cwd);
  first.log("run.started", {});
  await first.sink.flush();
  const second = start(cwd);
  second.log("run.finished", {});
  await second.sink.flush();
  assert.deepEqual(calls().map((c) => c.args[3]), ["POST", "PATCH"]);
});

test("fx run and fx station keep the issue's comment, a stub run does not", async (t) => {
  const calls = recordingGh(t, { stdout: JSON.stringify({ id: 77, title: "T", body: "B" }) });
  t.mock.method(console, "error", () => {});
  const bin = process.env.FX_CLAUDE_BIN;
  process.env.FX_CLAUDE_BIN = "false";
  t.after(() => { if (bin === undefined) delete process.env.FX_CLAUDE_BIN; else process.env.FX_CLAUDE_BIN = bin; });
  const repo = () => {
    const cwd = checkout();
    const git = (...args: string[]) => execFileSync("git", args, { cwd });
    git("init", "-q", "-b", "dev");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("commit", "-q", "--allow-empty", "-m", "first");
    return cwd;
  };
  const quiet = { out: () => {}, err: () => {} };
  const comments = () => calls().filter((c) => c.args[0] === "api");

  await main(["run", "1", "--line", "bugfix", "--stub", "--cwd", repo()], quiet);
  assert.deepEqual(comments(), []);
  assert.equal(await main(["run", "1", "--line", "bugfix", "--cwd", repo()], quiet), 3);
  assert.match(comments().at(-1)!.files.body, /^\*\*bugfix\*\*: halted: /);
  const before = comments().length;
  assert.equal(await main(["station", "fx-build", "2", "--line", "bugfix", "--cwd", repo()], quiet), 3);
  assert.ok(comments().length > before);
});

test("an issue in another repository than this one gets no comment, and stderr says so once", async (t) => {
  const calls = recordingGh(t, posted);
  const said = t.mock.method(console, "error", () => {});
  const cwd = checkout();
  const sink = commentSink({ cwd, issue: "5", profile: profile(), github: realGitHub, repos: { home: "me/clinic", issues: "acme/clinic" } });
  const log = openLog({ issue: "5", line: "bugfix", clock: () => new Date("2026-12-13T10:00:00Z"), sinks: [fileSink(logPath(cwd, "5")), sink] });
  log("run.started", {});
  log("run.finished", {});
  await sink.flush();
  assert.deepEqual(calls(), []);
  assert.deepEqual(said.mock.calls.map((c) => c.arguments[0]), ["fx: no comment on the issue: it lives in acme/clinic, not in this repository"]);
});

test("an issue in this repository is commented on in it by name", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  const sink = commentSink({ cwd, issue: "5", profile: profile(), github: realGitHub, repos: { home: "acme/clinic", issues: "acme/clinic" } });
  const log = openLog({ issue: "5", line: "bugfix", clock: () => new Date("2026-12-13T10:00:00Z"), sinks: [fileSink(logPath(cwd, "5")), sink] });
  log("run.started", {});
  log("run.finished", {});
  await sink.flush();
  assert.deepEqual(calls().map((c) => c.args[1]), ["repos/acme/clinic/issues/5/comments", "repos/acme/clinic/issues/comments/77"]);
});

function planned(cwd: string) {
  const sink = commentSink({ cwd, issue: "5", profile: profile(), github: realGitHub });
  const log = openLog({ issue: "5", line: "planned", clock: () => new Date("2026-12-13T10:00:00Z"), sinks: [fileSink(logPath(cwd, "5")), sink] });
  return { sink, log };
}

const QUESTIONS = [
  { id: 1, question: "Which category is the default?", recommended: "all of them", why: "nobody misses a dish" },
  { id: 2, question: "Chips or a select?", recommended: "chips", why: "one tap" },
];

test("on the line planned fx-plan is a row, and while the run waits on it the open questions stand under the table with their recommended answers", async (t) => {
  const calls = recordingGh(t, posted);
  const { sink, log } = planned(checkout());
  log("run.started", {});
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("station.finished", { station: "fx-plan", status: "ask", why: "2 questions: fx answer 5", data: { round: 1, questions: QUESTIONS }, attempt: 1 });
  log("wait", { station: "fx-plan", who: "person", why: "2 questions: fx answer 5" });
  await sink.flush();
  const body = calls().at(-1)!.files.body;
  assert.match(body, /^\*\*planned\*\*: waiting\n/);
  assert.ok(body.includes("| fx-plan | ask | 2 questions: fx answer 5 |\n| fx-cut | - |"), body);
  const under = body.slice(body.indexOf("| fx-release | - |"));
  assert.ok(under.includes([
    "",
    "Open questions:",
    "",
    "- Q1 Which category is the default?",
    "  Recommended: all of them",
    "- Q2 Chips or a select?",
    "  Recommended: chips",
    "",
  ].join("\n")), body);
});

test("once the plan's questions are answered and the run goes on, they leave the comment", async (t) => {
  const calls = recordingGh(t, posted);
  const { sink, log } = planned(checkout());
  log("station.finished", { station: "fx-plan", status: "ask", why: "2 questions", data: { round: 1, questions: QUESTIONS }, attempt: 1 });
  log("wait", { station: "fx-plan", who: "person", why: "2 questions" });
  log("halt.cleared", { station: "fx-plan" });
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("station.finished", { station: "fx-plan", status: "done", why: "settled: 3 decisions in 2 rounds", data: { round: 2 }, attempt: 1 });
  await sink.flush();
  const body = calls().at(-1)!.files.body;
  assert.ok(body.includes("| fx-plan | done | settled: 3 decisions in 2 rounds |"), body);
  assert.ok(!body.includes("Open questions"), body);
});

test("a wait on another station than fx-plan lists no questions", async (t) => {
  const calls = recordingGh(t, posted);
  const { sink, log } = planned(checkout());
  log("station.finished", { station: "fx-cut", status: "ask", why: "scope?", data: { questions: QUESTIONS }, attempt: 1 });
  log("wait", { station: "fx-cut", who: "person", why: "scope?" });
  await sink.flush();
  assert.ok(!calls().at(-1)!.files.body.includes("Open questions"));
});

const PLAN_FILE = [
  "# Plan: The menu's filter",
  "",
  "## Facts",
  "",
  "- The menu lists dishes, in src/menu.ts",
  "- A person asked for a filter, from the issue",
  "",
  "## Decisions",
  "",
  "- D1 Where the filter sits: above the list (from the issue)",
  "",
  "## Open",
  "",
  "### Q2 Which category is the default?",
  "Recommended: all of them",
  "Why: nobody misses a dish",
  "### Q3 Chips or a select?",
  "Recommended: chips",
  "Why: one tap",
].join("\n");

const SETTLED_FILE = [
  "# Plan: The menu's filter",
  "",
  "## Facts",
  "",
  "- The menu lists dishes, in src/menu.ts",
  "- A person asked for a filter, from the issue",
  "",
  "## Decisions",
  "",
  "- D1 Where the filter sits: above the list (from the issue)",
  "- D2 The default category: soups (answered)",
  "- D3 Chips or a select: chips (recommended)",
  "",
  "## Open",
].join("\n");

const runDir = (cwd: string) => join(cwd, ".tmp", "factory", "runs", "5");

function writePlan(cwd: string, text: string, answers?: string) {
  mkdirSync(runDir(cwd), { recursive: true });
  writeFileSync(join(runDir(cwd), "plan.md"), text);
  if (answers !== undefined) writeFileSync(join(runDir(cwd), "answers.md"), answers);
}

const planOf = (body: string) => body.slice(body.indexOf("### The plan"), body.indexOf("Cost so far"));

test("while the plan has open questions the comment shows the round, the decisions, each open question with its recommended answer and why, how to answer, and the facts folded", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, PLAN_FILE);
  const { sink, log } = planned(cwd);
  log("run.started", {});
  log("station.finished", { station: "fx-plan", status: "ask", why: "2 questions: fx answer 5", data: { round: 1, questions: QUESTIONS }, attempt: 1 });
  log("plan.asked", { round: 1, questions: 2 });
  await sink.flush();
  const body = calls().at(-1)!.files.body;
  assert.ok(body.indexOf("| fx-release | - |") < body.indexOf("### The plan"), body);
  assert.equal(planOf(body), [
    "### The plan",
    "",
    "Round 1 of 3",
    "",
    "| Point | Decision | By |",
    "| --- | --- | --- |",
    "| Where the filter sits | above the list | the issue |",
    "",
    "**Open**",
    "",
    "- Q2 Which category is the default?",
    "  Recommended: all of them",
    "  Why: nobody misses a dish",
    "- Q3 Chips or a select?",
    "  Recommended: chips",
    "  Why: one tap",
    "",
    "Answer with fx answer 5, in the checkout the run is in.",
    "",
    "<details><summary>2 facts</summary>",
    "",
    "- The menu lists dishes, in src/menu.ts",
    "- A person asked for a filter, from the issue",
    "",
    "</details>",
    "",
    "",
  ].join("\n"));
  assert.ok(!body.includes("Open questions:"), body);
});

test("once the answers are written the comment shows no open question and no line on how to answer", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, PLAN_FILE, "### Q2 Which category is the default?\nAnswer: soups\nBy: person\n\n### Q3 Chips or a select?\nAnswer: chips\nBy: recommended\n\n");
  const { sink, log } = planned(cwd);
  log("plan.asked", { round: 1, questions: 2 });
  log("plan.answered", { answers: [{ id: 2, by: "person" }, { id: 3, by: "recommended" }] });
  await sink.flush();
  const plan = planOf(calls().at(-1)!.files.body);
  assert.ok(plan.startsWith("### The plan\n\nRound 1 of 3\n"), plan);
  assert.ok(!plan.includes("**Open**"), plan);
  assert.ok(!plan.includes("fx answer"), plan);
});

test("a settled plan says in how many rounds, and each decision says who took it as the pull request does", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, SETTLED_FILE, "### Q2 Which category is the default?\nAnswer: soups\nBy: person\n\n### Q3 Chips or a select?\nAnswer: chips\nBy: recommended\n\n");
  const { sink, log } = planned(cwd);
  log("plan.asked", { round: 1, questions: 2 });
  log("plan.settled", { decisions: 3, rounds: 2 });
  await sink.flush();
  const plan = planOf(calls().at(-1)!.files.body);
  assert.ok(plan.startsWith([
    "### The plan",
    "",
    "Settled in 2 rounds",
    "",
    "| Point | Decision | By |",
    "| --- | --- | --- |",
    "| Where the filter sits | above the list | the issue |",
    "| The default category | soups | a person |",
    "| Chips or a select | chips | recommended |",
    "",
    "<details><summary>2 facts</summary>",
  ].join("\n")), plan);
  assert.ok(!plan.includes("**Open**"), plan);
});

test("a run with no plan file, or one that does not read, has no plan section", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  const { sink, log } = planned(cwd);
  log("run.started", {});
  await sink.flush();
  writePlan(cwd, "not a plan");
  log("plan.asked", { round: 1, questions: 2 });
  await sink.flush();
  for (const call of calls()) assert.ok(!call.files.body.includes("### The plan"), call.files.body);
});

test("plan.asked, plan.answered and plan.settled each update the comment", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, PLAN_FILE);
  const { sink, log } = planned(cwd);
  log("plan.asked", { round: 1, questions: 2 });
  log("plan.answered", { answers: [] });
  log("plan.settled", { decisions: 1, rounds: 2 });
  await sink.flush();
  assert.deepEqual(calls().map((c) => c.args[3]), ["POST", "PATCH", "PATCH"]);
  assert.match(calls().at(-1)!.files.body, /Settled in 2 rounds/);
});

test("fx answer updates the issue's comment with the answers written", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  execFileSync("git", ["init", "-q", "-b", "dev"], { cwd });
  writePlan(cwd, PLAN_FILE);
  const log = openLog({ issue: "5", line: "planned", clock: () => new Date("2026-12-13T10:00:00Z"), sinks: [fileSink(logPath(cwd, "5"))] });
  log("run.started", { branch: "fx/5" });
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("station.finished", { station: "fx-plan", status: "ask", why: "2 questions: fx answer 5", data: { round: 1, questions: QUESTIONS }, attempt: 1 });
  log("plan.asked", { round: 1, questions: 2 });
  log("wait", { station: "fx-plan", who: "person", why: "2 questions: fx answer 5" });
  const quiet = { out: () => {}, err: () => {} };
  assert.equal(await main(["answer", "5", "--recommended", "--cwd", cwd], quiet), 0);
  const comments = calls().filter((c) => c.args[0] === "api");
  assert.equal(comments.length, 1);
  assert.ok(!planOf(comments[0].files.body).includes("**Open**"), comments[0].files.body);
});

test("a plan too long for a comment loses its facts first, with a line that says how many were left out", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  const facts = Array.from({ length: 400 }, (_, i) => `- Fact ${i} ${"x".repeat(200)}, from the issue`);
  writePlan(cwd, PLAN_FILE.replace("- A person asked for a filter, from the issue", facts.join("\n")));
  const { sink, log } = planned(cwd);
  log("plan.asked", { round: 1, questions: 2 });
  await sink.flush();
  const body = calls().at(-1)!.files.body;
  assert.ok(body.length <= 65_000, String(body.length));
  assert.ok(body.includes("<details><summary>401 facts</summary>"), body.slice(0, 2000));
  const left = body.match(/\((\d+) facts left out: the comment would pass GitHub's limit; the whole plan is in the run's files\)/);
  assert.ok(left, body.slice(-500));
  const shown = (body.match(/^- Fact \d+ /gm) ?? []).length;
  assert.equal(shown + 1 + Number(left[1]), 401);
  assert.ok(Number(left[1]) > 0);
  assert.ok(body.includes("- Q3 Chips or a select?"), "the open questions stay");
  assert.ok(body.includes("Cost so far:"), "the rest of the comment stays");
});

test("a plan the checks rejected is not shown on the issue, neither its questions nor its facts nor how to answer", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, PLAN_FILE);
  const { sink, log } = planned(cwd);
  log("run.started", {});
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("station.finished", { station: "fx-plan", status: "halt", why: "facts: no file", data: { needs: "fix the cause" }, attempt: 1 });
  log("halt", { why: "facts: no file" });
  await sink.flush();
  for (const call of calls()) {
    assert.ok(!call.files.body.includes("### The plan"), call.files.body);
    assert.ok(!call.files.body.includes("fx answer 5, in"), call.files.body);
  }
});

test("a second round's plan the checks rejected does not stand on the issue as round 1's", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, PLAN_FILE);
  const { sink, log } = planned(cwd);
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("plan.asked", { round: 1, questions: 2 });
  log("station.finished", { station: "fx-plan", status: "ask", why: "2 questions", data: { round: 1, questions: QUESTIONS }, attempt: 1 });
  log("plan.answered", { answers: [] });
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("station.finished", { station: "fx-plan", status: "halt", why: "facts: no file", data: { needs: "fix the cause" }, attempt: 1 });
  await sink.flush();
  const body = calls().at(-1)!.files.body;
  assert.ok(!body.includes("### The plan"), body);
});

test("a plan not settled after its last round shows as that round's, with no question to answer through fx answer", async (t) => {
  const calls = recordingGh(t, posted);
  const cwd = checkout();
  writePlan(cwd, PLAN_FILE);
  const { sink, log } = planned(cwd);
  log("plan.asked", { round: 2, questions: 2 });
  log("station.started", { station: "fx-plan", attempt: 1 });
  log("station.finished", { station: "fx-plan", status: "halt", why: "the plan is not settled after 3 rounds", data: { round: 3, needs: "answer by hand" }, attempt: 1 });
  log("halt", { why: "the plan is not settled after 3 rounds" });
  await sink.flush();
  const plan = planOf(calls().at(-1)!.files.body);
  assert.ok(plan.startsWith("### The plan\n\nRound 3 of 3\n"), plan);
  assert.ok(!plan.includes("**Open**"), plan);
  assert.ok(!plan.includes("fx answer"), plan);
});
