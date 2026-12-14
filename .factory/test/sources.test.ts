import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { accept } from "../src/accept.ts";
import { buildInput, type InputParts } from "../src/input.ts";
import { logPath, readEvents } from "../src/log.ts";
import { planChecks, planPath } from "../src/planning.ts";
import { readPlanFile } from "../src/planfile.ts";
import type { StationJob, StationRunner } from "../src/ports/claude.ts";
import { exec, type Exec, type ExecJob } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import type { GitHub } from "../src/ports/github.ts";
import { parseProfile } from "../src/profile.ts";
import { run } from "../src/run.ts";
import { fetchSources, sourcesDir } from "../src/sources.ts";
import { fakeGhOnPath, noPullRequests, withOrigin } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

fakeGhOnPath();

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const valid = { name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } };
const withSources = (sources: unknown) => parseProfile({ ...valid, plan: { sources } });

function repo(): string {
  const cwd = scratch("fx-sources-");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  writeFileSync(join(cwd, ".gitignore"), ".tmp/\n");
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src", "menu.ts"), "export {};\n");
  writeFileSync(join(cwd, "src", "chips.ts"), "export {};\n");
  git(cwd, "add", ".");
  git(cwd, "commit", "-qm", "first");
  return cwd;
}

test("plan.sources is a list of named commands or paths, each with what it holds, and is left out unless given", () => {
  assert.deepEqual(parseProfile(valid).plan, { rounds: 3 });
  const sources = [
    { name: "open issues", about: "the other open issues; read when the issue touches one", command: "gh issue list --search {issue}" },
    { name: "decisions", about: "the owner's decisions", path: "docs/decisions.md" },
  ];
  assert.deepEqual(withSources(sources).plan, { rounds: 3, sources });
});

test("a bad plan source is refused with a message that names the entry", () => {
  const ok = { name: "decisions", about: "the decisions", path: "docs/decisions.md" };
  const bad: [unknown, RegExp][] = [
    [{}, /plan\.sources must be a list/],
    [[1], /plan\.sources entry 1 must be an object/],
    [[{ ...ok, extra: 1 }], /plan\.sources entry 1: unknown key: extra/],
    [[{ name: "d", about: "a" }], /plan\.sources entry 1: give exactly one of command and path/],
    [[{ ...ok, command: "cat x" }], /plan\.sources entry 1: give exactly one of command and path/],
    [[{ ...ok, name: "" }], /plan\.sources entry 1: name must be a non-empty string/],
    [[{ ...ok, about: undefined }], /plan\.sources entry 1: about must be a non-empty string/],
    [[{ ...ok, about: "two\nlines" }], /plan\.sources entry 1: about must be on one line/],
    [[{ ...ok, name: "a/b" }], /plan\.sources entry 1: name must be a few plain words/],
    [[ok, ok], /plan\.sources entry 2: name must be unique: decisions/],
    [[{ ...ok, name: "the issue" }], /plan\.sources entry 1: name must not be the issue or the code/],
    [[{ ...ok, name: "the code" }], /plan\.sources entry 1: name must not be the issue or the code/],
    [[{ ...ok, path: "/etc/passwd" }], /plan\.sources entry 1: path must be a path inside the repository, with no "\.\.": \/etc\/passwd/],
    [[{ ...ok, path: "docs/../../x" }], /plan\.sources entry 1: path must be a path inside the repository/],
    [[{ name: "d", about: "a", command: "" }], /plan\.sources entry 1: command must be a non-empty string/],
  ];
  for (const [sources, message] of bad) assert.throws(() => withSources(sources), message, JSON.stringify(sources));
});

async function fetched(sources: unknown[], spy?: Exec, issue = "7") {
  const cwd = repo();
  const profile = parseProfile({ ...valid, gateStepTimeoutMinutes: 0.02, plan: { sources } });
  const events: { event: string; fields: Record<string, unknown> }[] = [];
  const jobs: ExecJob[] = [];
  const listed = await fetchSources({ cwd, issue, profile, exec: (job) => (jobs.push(job), (spy ?? exec)(job)) }, (event, fields) => events.push({ event, fields }));
  const file = (name: string) => readFileSync(join(sourcesDir(cwd, issue), name), "utf8");
  return { cwd, listed, events, jobs, file };
}

test("a command source is run in the checkout, {issue} replaced, and its output written under the run's sources", async () => {
  const s = await fetched([{ name: "open issues", about: "the others", command: "echo issue {issue}; pwd" }]);
  assert.equal(s.jobs[0].command, "echo issue 7; pwd");
  assert.equal(s.jobs[0].cwd, s.cwd);
  assert.equal(s.jobs[0].timeoutSeconds, 0.02 * 60);
  const path = join(sourcesDir(s.cwd, "7"), "1-open-issues.txt");
  assert.equal(sourcesDir(s.cwd, "7"), join(s.cwd, ".tmp", "factory", "runs", "7", "sources"));
  assert.match(s.file("1-open-issues.txt"), /^issue 7\n/);
  assert.deepEqual(s.listed, [{ name: "open issues", about: "the others", where: path }]);
  assert.deepEqual(s.events.map((e) => [e.event, e.fields.name, e.fields.ok, typeof e.fields.seconds, e.fields.chars]),
    [["plan.source", "open issues", true, "number", s.file("1-open-issues.txt").length]]);
});

test("a command source's output is cut to its last 200,000 characters", async () => {
  const long = "a".repeat(10) + "b".repeat(200_000);
  const s = await fetched([{ name: "big", about: "x", command: "x" }], async () => ({ exitCode: 0, seconds: 0, output: long }));
  assert.equal(s.file("1-big.txt"), "b".repeat(200_000));
  assert.equal(s.events[0].fields.chars, 200_000);
  assert.ok((s.jobs[0].keepBytes ?? 0) >= 800_000);
});

test("a command source that fails or times out leaves a file that says it is not available, and the next is still run", async () => {
  const s = await fetched([
    { name: "broken", about: "x", command: "echo half; exit 3" },
    { name: "slow", about: "x", command: "sleep 5" },
    { name: "ok", about: "x", command: "echo fine" },
  ]);
  assert.equal(s.file("1-broken.txt"), "not available: exit 3");
  assert.equal(s.file("2-slow.txt"), "not available: it timed out");
  assert.equal(s.file("3-ok.txt"), "fine\n");
  assert.deepEqual(s.events.map((e) => [e.fields.name, e.fields.ok, e.fields.chars]), [["broken", false, 0], ["slow", false, 0], ["ok", true, 5]]);
});

test("a path source is not copied, only checked to exist, and no command is run for it", async () => {
  const s = await fetched([
    { name: "menu", about: "the menu code", path: "src/menu.ts" },
    { name: "gone", about: "nothing", path: "docs/gone.md" },
  ]);
  assert.deepEqual(s.jobs, []);
  assert.deepEqual(s.listed, [
    { name: "menu", about: "the menu code", where: "src/menu.ts" },
    { name: "gone", about: "nothing", where: "docs/gone.md", missing: true },
  ]);
  assert.deepEqual(s.events.map((e) => [e.fields.name, e.fields.ok]), [["menu", true], ["gone", false]]);
});

const parts = (sources?: { name: string; about: string; where: string; missing?: boolean }[]): InputParts => ({
  prose: "# Plan", issue: "7", line: "planned", station: "fx-plan", branch: "fx/7", base: "b".repeat(40), gate: [], rules: [], outcomePath: "/o.json",
  plan: { brief: "B", path: "/r/plan.md", round: 1, rounds: 3, ...(sources ? { sources } : {}) },
});

test("a round's input lists its sources: the issue, the code, then each of the profile's with what it holds and where to read it", () => {
  const text = buildInput(parts([
    { name: "open issues", about: "the other open issues", where: "/r/sources/1-open-issues.txt" },
    { name: "decisions", about: "the owner's decisions", where: "docs/decisions.md" },
    { name: "gone", about: "nothing", where: "docs/gone.md", missing: true },
  ]));
  assert.match(text, /### Sources\n\n- the issue: above\n- the code: the checkout\n- open issues: the other open issues; read `\/r\/sources\/1-open-issues\.txt`\n- decisions: the owner's decisions; read `docs\/decisions\.md`\n- gone: nothing; not available: `docs\/gone\.md` does not exist/);
  assert.match(buildInput(parts()), /### Sources\n\n- the issue: above\n- the code: the checkout\n\n/);
});

function planRepo(facts: string[], sources: unknown[] = []) {
  const cwd = repo();
  mkdirSync(dirname(planPath(cwd, "7")), { recursive: true });
  writeFileSync(planPath(cwd, "7"), `# Plan: T\n\n## Facts\n\n${facts.map((f) => `- ${f}\n`).join("")}\n## Decisions\n\n## Open\n`);
  const profile = parseProfile({ ...valid, plan: { sources } });
  return { cwd, profile };
}

async function factsCheck(facts: string[], sources: unknown[] = []) {
  const { cwd, profile } = planRepo(facts, sources);
  const head = git(cwd, "rev-parse", "HEAD");
  const { failed } = await accept(planChecks, { git: realGit, exec, cwd, issue: "7", profile, before: head, after: head, branch: "main", gate: async () => { throw new Error("no gate"); } });
  return failed.filter((f) => f.check === "facts").map((f) => f.why)[0];
}

test("a plan's facts read as their text and where each is from", () => {
  const plan = readPlanFile("# Plan: T\n## Facts\n- a, in `src/a.ts:12`, b.ts and c.ts:3-9\n- b, from open issues\n- the menu is in src/menu.ts\n## Decisions\n## Open\n", "plan.md");
  assert.deepEqual(plan.facts, ["a, in `src/a.ts:12`, b.ts and c.ts:3-9", "b, from open issues", "the menu is in src/menu.ts"]);
  assert.deepEqual(plan.cited, [
    { line: 3, text: "a", origin: { in: ["src/a.ts", "b.ts", "c.ts"] } },
    { line: 4, text: "b", origin: { from: "open issues" } },
    { line: 5, text: "the menu is in src/menu.ts" },
  ]);
});

test("a fact's files listed with a comma before the and are each read", () => {
  const plan = readPlanFile("# Plan: T\n## Facts\n- a, in a.ts, b.ts, and c.ts\n## Decisions\n## Open\n", "plan.md");
  assert.deepEqual(plan.cited[0].origin, { in: ["a.ts", "b.ts", "c.ts"] });
});

test("a path in backticks with its line outside them names the path", () => {
  const plan = readPlanFile("# Plan: T\n## Facts\n- a, in `app/src/lib/sort.ts`:12\n- b, in `app/src/lib/sort.ts`:12-20\n## Decisions\n## Open\n", "plan.md");
  assert.deepEqual(plan.cited.map((f) => f.origin), [{ in: ["app/src/lib/sort.ts"] }, { in: ["app/src/lib/sort.ts"] }]);
});

test("the facts check passes a fact in a file that exists, in several, with a line or in backticks, and from the issue or a source", async () => {
  assert.equal(await factsCheck([
    "the menu, in src/menu.ts",
    "both, in src/menu.ts, src/chips.ts and `src/menu.ts:3-9`",
    "a line, in `src/chips.ts:4`",
    "guests want it, from the issue",
    "a decision, from decisions",
  ], [{ name: "decisions", about: "x", path: "src/menu.ts" }]), undefined);
});

test("the facts check names the line of a fact with no origin, a missing file or an unknown source", async () => {
  const why = await factsCheck(["the menu is in src/menu.ts", "gone, in src/gone.ts", "other, from the wiki", "fine, in src/menu.ts", "outside, in ../x.ts"]);
  assert.equal(why, [
    "line 5: 'the menu is in src/menu.ts' ends with no ', in <file>' or ', from <source>'",
    "line 6: no file src/gone.ts in the checkout",
    "line 7: no source named 'the wiki': name the issue or a source of the list",
    "line 9: ../x.ts is not a path inside the checkout",
  ].join("; "));
});

test("the facts check names at most five facts", async () => {
  const why = await factsCheck(["a", "b", "c", "d", "e", "f", "g"]);
  assert.equal(why?.split("; ").length, 5);
  assert.match(why ?? "", /line 9: 'e'.*and 2 more$/);
});

const github: GitHub = { ...noPullRequests, issue: async () => ({ title: "Filter the menu", body: "Guests want one category." }) };

test("a round whose plan cites a missing file is handed back on facts, after the sources were fetched, and the next one settles", async () => {
  const cwd = withOrigin(repo());
  const jobs: StationJob[] = [];
  const plans = [
    "# Plan: T\n\n## Facts\n\n- the menu, in src/missing.ts\n\n## Decisions\n\n## Open\n",
    "# Plan: T\n\n## Facts\n\n- the menu, in src/menu.ts\n- one category, from the issue\n- found, from open issues\n\n## Decisions\n\n## Open\n",
  ];
  const runner: StationRunner = async (job) => {
    jobs.push(job);
    if (job.station === "fx-plan") writeFileSync(planPath(cwd, "7"), plans[jobs.length - 1]);
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: job.station === "fx-plan" ? "done" : "ask", why: "x" }));
    return { exitCode: 0, seconds: 1 };
  };
  const profile = parseProfile({ ...valid, models: { "fx-plan": "opus" }, plan: { sources: [{ name: "open issues", about: "the others", command: "echo seven {issue}" }] } });
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  const d = await run({ issue: "7", line: "planned", profile, runner, sinks: [], clock: () => new Date((t += 1000)), cwd, github, git: realGit, exec, checks: true });
  assert.deepEqual(d, { kind: "wait", who: "person", station: "fx-cut", why: "x" });
  const source = join(sourcesDir(cwd, "7"), "1-open-issues.txt");
  assert.equal(readFileSync(source, "utf8"), "seven 7\n");
  assert.ok(jobs[0].prompt.includes(`- open issues: the others; read \`${source}\``));
  assert.match(jobs[1].prompt, /### Your last attempt was rejected\n\nfacts: line 5: no file src\/missing\.ts in the checkout/);
  const events = readEvents(logPath(cwd, "7"));
  assert.equal(events.filter((e) => e.event === "plan.source").length, 1);
  assert.ok(existsSync(planPath(cwd, "7")));
});
