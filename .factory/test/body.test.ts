import { test } from "node:test";
import assert from "node:assert/strict";
import { describe } from "../src/body.ts";
import type { Event } from "../src/log.ts";
import { parseProfile } from "../src/profile.ts";
import type { Work } from "../src/work.ts";

const base = { name: "t", defaultBranch: "dev", gate: { phase: ["node --test"], whole: ["node --test", "node lint.ts"] } };
const profile = parseProfile({ ...base, test: { files: "\\.test\\.ts$", command: "node --test {files}" } });
const work: Work = {
  title: "Keep the gate honest",
  brief: "",
  phases: [
    { id: "1", title: "one", detail: "", proof: "test" },
    { id: "2", title: "two", detail: "", proof: "none" },
  ],
};

let n = 0;
const e = (event: string, fields: Record<string, unknown> = {}): Event =>
  ({ ts: `2026-12-13T10:00:${String(n++ % 60).padStart(2, "0")}.000Z`, issue: "7", line: "bugfix", event, ...fields });

const build = (phase: string, why: string, extra: Record<string, unknown> = {}): Event[] => [
  e("station.started", { station: "fx-build", phase, attempt: 1, model: "sonnet" }),
  e("station.checked", { station: "fx-build", phase, attempt: 1, ok: true, failed: [], skipped: [], ...extra }),
  e("station.finished", { station: "fx-build", phase, status: "done", why, exitCode: 0, seconds: 60, costUsd: 0.5, attempt: 1 }),
];

const full: Event[] = [
  e("run.started", { branch: "fx/7" }),
  ...build("1", "the gate reads its steps", { proof: { files: ["test/gate.test.ts"], exitCode: 1, greenExitCode: 0 } }),
  ...build("2", "the prose names the gate"),
  e("station.started", { station: "fx-converge", attempt: 1, model: "opus", before: "abc" }),
  e("step.started", { station: "fx-converge", step: "review", round: 1, attempt: 1, model: "opus" }),
  e("step.finished", { station: "fx-converge", step: "review", round: 1, attempt: 1, model: "opus", exitCode: 0, seconds: 30, costUsd: 1.25, ok: true }),
  e("step.finished", { station: "fx-converge", step: "fix", round: 1, attempt: 1, model: "sonnet", exitCode: 0, seconds: 20, costUsd: 0.25, ok: true }),
  e("station.finished", {
    station: "fx-converge", status: "done", why: "1 round: 1 fixed, 1 noted", attempt: 1,
    data: { findings: [
      { round: 1, id: "F1", class: "must-fix", where: "src/gate.ts:3", what: "a red | step passes", verdict: "fixed", note: "" },
      { round: 1, id: "F2", class: "can-wait", where: "src/gate.ts:9", what: "a long name", verdict: "noted", note: "" },
    ] },
  }),
  e("gate.started", { tier: "whole", head: "0123456789abcdef" }),
  e("gate.step", { tier: "whole", step: "node --test", status: "ok", exitCode: 0, seconds: 12.4 }),
  e("gate.step", { tier: "whole", step: "node lint.ts", status: "ok", exitCode: 0, seconds: 0.6 }),
  e("gate.finished", { tier: "whole", ok: true, clean: true, red: 0, notRun: 0 }),
];

test("the title is the phase's for a one-phase work order that is no change, else the work order's", () => {
  const one: Work = { ...work, phases: [{ id: "1", title: "Fix: Keep the gate honest", detail: "", proof: "test" }] };
  const spec = { folder: "openspec/changes/gate", phases: [{ id: "1", title: "Fix: Keep the gate honest", ticked: true }] };
  const cases: [string, Work, typeof spec | undefined, string][] = [
    ["a bugfix", one, undefined, "Fix: Keep the gate honest"],
    ["a change of one phase", one, spec, "Keep the gate honest"],
    ["two phases", work, undefined, "Keep the gate honest"],
    ["no phase", { ...work, phases: [] }, undefined, "Keep the gate honest"],
  ];
  for (const [name, w, s, title] of cases) {
    assert.equal(describe({ issue: "7", events: full, work: w, profile, spec: s }).title, title, name);
  }
});

test("the description holds every section in order, built from the events", () => {
  const { body } = describe({ issue: "7", events: full, work, profile });
  assert.equal(body, [
    "Refs #7",
    "",
    "## What it does",
    "",
    "- the gate reads its steps",
    "- the prose names the gate",
    "",
    "## How it was checked",
    "",
    "- Phase 1: test/gate.test.ts, red without the change (exit 1), green with it",
    "- Every phase passed: clean, commit, branch, attribution, comments, gate",
    "",
    "## Review",
    "",
    "1 round: 1 fixed, 1 noted",
    "",
    "| Round | Id | Class | What | Verdict |",
    "| --- | --- | --- | --- | --- |",
    "| 1 | F1 | must-fix | a red \\| step passes | fixed |",
    "| 1 | F2 | can-wait | a long name | noted |",
    "",
    "## The gate",
    "",
    "Head `0123456`, clean.",
    "",
    "| Step | Status | Seconds |",
    "| --- | --- | --- |",
    "| `node --test` | ok | 12.4 |",
    "| `node lint.ts` | ok | 0.6 |",
    "",
    "## The run",
    "",
    "| Station | Phase or step | Model | Seconds | Cost |",
    "| --- | --- | --- | --- | --- |",
    "| fx-build | 1 | sonnet | 60 | $0.50 |",
    "| fx-build | 2 | sonnet | 60 | $0.50 |",
    "| fx-converge | review 1 | opus | 30 | $1.25 |",
    "| fx-converge | fix 1 | sonnet | 20 | $0.25 |",
    "",
    "Total: 4 model processes, 170 seconds, $2.50.",
  ].join("\n") + "\n");
});

test("the link word comes from the profile's pr.link, and a non-numeric issue has no link line", () => {
  const fixes = parseProfile({ ...base, pr: { link: "Fixes" } });
  const cases: [string, typeof profile, string | undefined][] = [
    ["7", profile, "Refs #7"],
    ["7", fixes, "Fixes #7"],
    ["644-release", fixes, undefined],
  ];
  for (const [issue, p, first] of cases) {
    const { body } = describe({ issue, events: full, work, profile: p });
    const line = body.split("\n")[0];
    if (first === undefined) assert.equal(line, "## What it does", issue);
    else assert.equal(line, first, issue);
  }
});

test("a section with nothing to show is left out", () => {
  const cases: [string, Event[], string[]][] = [
    ["no events", [], []],
    ["a build only", build("1", "did it"), ["## What it does", "## How it was checked", "## The run"]],
    ["a gate only", full.slice(-4), ["## The gate"]],
    ["a phase gate is not the whole gate", full.slice(-4).map((x) => ({ ...x, tier: "phase" })), []],
    ["a halted build says nothing of what it does", [e("station.finished", { station: "fx-build", phase: "1", status: "halt", why: "stuck", exitCode: 0, seconds: 5 })], ["## The run"]],
  ];
  for (const [name, events, sections] of cases) {
    const { body } = describe({ issue: "x", events, work, profile });
    assert.deepEqual(body.split("\n").filter((l) => l.startsWith("## ")), sections, name);
  }
});

test("each model process is counted once: a rejected attempt, and a spent one whose finish repeats its rejection", () => {
  const events: Event[] = [
    e("station.started", { station: "fx-build", phase: "1", attempt: 1, model: "sonnet" }),
    e("station.rejected", { station: "fx-build", phase: "1", attempt: 1, why: "gate: red", exitCode: 0, seconds: 10, costUsd: 0.1 }),
    e("station.started", { station: "fx-build", phase: "1", attempt: 2, model: "opus" }),
    e("station.rejected", { station: "fx-build", phase: "1", attempt: 2, why: "gate: red", exitCode: 0, seconds: 20, costUsd: 0.2, models: ["claude-opus"] }),
    e("station.finished", { station: "fx-build", phase: "1", status: "halt", why: "gate: red", exitCode: 0, seconds: 20, attempt: 2 }),
    e("station.started", { station: "fx-converge", attempt: 1, model: "opus" }),
    e("station.finished", { station: "fx-converge", status: "halt", why: "no review", attempt: 1 }),
  ];
  const { body } = describe({ issue: "x", events, work, profile });
  const run = body.slice(body.indexOf("## The run"));
  assert.equal(run, [
    "## The run",
    "",
    "| Station | Phase or step | Model | Seconds | Cost |",
    "| --- | --- | --- | --- | --- |",
    "| fx-build | 1 | sonnet | 10 | $0.10 |",
    "| fx-build | 1 | opus | 20 | $0.20 |",
    "",
    "Total: 2 model processes, 30 seconds, $0.30.",
  ].join("\n") + "\n");
});

test("the run's table names the model asked for, not those reported, and leaves the cell empty when none was asked", () => {
  const events: Event[] = [
    e("station.started", { station: "fx-build", phase: "1", attempt: 1, model: "sonnet" }),
    e("station.finished", { station: "fx-build", phase: "1", status: "done", why: "w", seconds: 1, attempt: 1, models: ["claude-haiku", "claude-sonnet"] }),
    e("step.started", { station: "fx-converge", step: "review", round: 1, attempt: 1, model: "opus" }),
    e("step.finished", { station: "fx-converge", step: "review", round: 1, attempt: 1, model: "opus", seconds: 2, models: ["claude-opus"] }),
    e("station.started", { station: "fx-simplify", attempt: 1 }),
    e("station.finished", { station: "fx-simplify", status: "done", why: "lean", seconds: 3, attempt: 1, models: ["claude-haiku"] }),
  ];
  const { body } = describe({ issue: "x", events, work, profile });
  assert.deepEqual(body.split("\n").filter((l) => l.startsWith("| fx-")), [
    "| fx-build | 1 | sonnet | 1 | - |",
    "| fx-converge | review 1 | opus | 2 | - |",
    "| fx-simplify |  |  | 3 | - |",
  ]);
});

test("a process with no cost shows none, and the total says the cost is partial", () => {
  const events: Event[] = [
    e("station.started", { station: "fx-simplify", attempt: 1, model: "sonnet" }),
    e("station.finished", { station: "fx-simplify", status: "done", why: "lean already", exitCode: 0, seconds: 4, attempt: 1 }),
  ];
  const { body } = describe({ issue: "x", events, work, profile });
  assert.match(body, /\| fx-simplify \|  \| sonnet \| 4 \| - \|/);
  assert.match(body, /Total: 1 model process, 4 seconds, \$0\.00 \(1 without a cost\)\./);
});

test("the gate shows the last whole tier only, and says when it was not clean", () => {
  const events: Event[] = [
    ...full.slice(-4),
    e("gate.started", { tier: "whole", head: "fedcba9876543210" }),
    e("gate.step", { tier: "whole", step: "node --test", status: "red", exitCode: 1, seconds: 3 }),
    e("gate.finished", { tier: "whole", ok: false, clean: false, red: 1, notRun: 0 }),
  ];
  const { body } = describe({ issue: "x", events, work, profile });
  assert.match(body, /Head `fedcba9`, not clean\./);
  assert.match(body, /\| `node --test` \| red \| 3\.0 \|/);
  assert.doesNotMatch(body, /0123456/);
});

test("the description holds no attribution line", () => {
  const { body } = describe({ issue: "7", events: full, work, profile });
  assert.doesNotMatch(body, /co-authored-by|generated (with|by)/i);
});

test("pr.link is Refs or Fixes, Refs by default", () => {
  assert.equal(parseProfile(base).pr.link, "Refs");
  assert.equal(parseProfile({ ...base, pr: { link: "Fixes" } }).pr.link, "Fixes");
  for (const bad of [{ link: "Closes" }, { link: 1 }, { other: "x" }, "Refs"]) {
    assert.throws(() => parseProfile({ ...base, pr: bad }), /pr/, JSON.stringify(bad));
  }
});

test("a run with a change carries ## The spec after the first line: the change's folder and each phase, ticked or not", () => {
  const spec = { folder: "openspec/changes/menu-filter", phases: [{ id: "1", title: "The filter's logic", ticked: true }, { id: "2", title: "The chips", ticked: false }] };
  const { body } = describe({ issue: "7", events: full, work, profile, spec });
  assert.equal(body.split("\n## What it does")[0], [
    "Refs #7",
    "",
    "## The spec",
    "",
    "`openspec/changes/menu-filter/`",
    "",
    "- Phase 1, The filter's logic: ticked",
    "- Phase 2, The chips: not ticked",
    "",
  ].join("\n"));
  assert.doesNotMatch(describe({ issue: "7", events: full, work, profile }).body, /## The spec/);
});

test("each evidence entry is a section after the gate and before the run, in order, its text as it is", () => {
  const evidence = [{ title: "Change impact", text: "- a.txt\n- b.txt" }, { title: "Bundle size", text: "| a | 1 |" }];
  const { body } = describe({ issue: "7", events: full, work, profile, evidence });
  const gate = body.indexOf("## The gate");
  const impact = body.indexOf("## Change impact\n\n- a.txt\n- b.txt\n\n## Bundle size\n\n| a | 1 |\n\n## The run");
  assert.ok(gate >= 0 && impact > gate);
  assert.equal(body, describe({ issue: "7", events: full, work, profile }).body.replace("\n\n## The run",
    "\n\n## Change impact\n\n- a.txt\n- b.txt\n\n## Bundle size\n\n| a | 1 |\n\n## The run"));
});

test("an evidence entry without text says it was not available and why", () => {
  const { body } = describe({ issue: "7", events: full, work, profile, evidence: [{ title: "Change impact", why: "exit 1" }] });
  assert.ok(body.includes("## Change impact\n\nNot available: exit 1.\n\n## The run"));
});

const CUT = "(cut: the description would pass GitHub's limit; the whole text is in the run's files)";

test("an evidence text of 200,000 characters is cut to keep the description within 65,000, every other section whole", () => {
  const whole = describe({ issue: "7", events: full, work, profile }).body;
  const huge = Array.from({ length: 4000 }, (_, i) => `line ${String(i).padStart(4, "0")} ${"x".repeat(39)}`).join("\n");
  assert.equal(huge.length, 200_000 - 1);
  const { body } = describe({ issue: "7", events: full, work, profile, evidence: [{ title: "Small", text: "- kept" }, { title: "Huge", text: huge }] });
  assert.ok(body.length <= 65_000, String(body.length));
  assert.ok(body.length > 60_000, String(body.length));
  const [before, after] = whole.split("\n\n## The run");
  assert.ok(body.startsWith(`${before}\n\n## Small\n\n- kept\n\n## Huge\n\nline 0000 `));
  assert.ok(body.endsWith(`\n${CUT}\n\n## The run${after}`));
  assert.equal(body.split(CUT).length, 2);
});

test("when the evidence cut to nothing is still too long, the run's table is cut and its total kept", () => {
  const many: Event[] = Array.from({ length: 2000 }, (_, i) =>
    e("step.finished", { station: "fx-converge", step: "review", round: i, attempt: 1, model: "opus", seconds: 1, costUsd: 0.01 }));
  const { body } = describe({ issue: "7", events: [...full, ...many], work, profile, evidence: [{ title: "Huge", text: "y".repeat(100_000) }] });
  assert.ok(body.length <= 65_000, String(body.length));
  assert.ok(body.includes(`## Huge\n\n${CUT}\n\n## The run\n\n| Station |`));
  assert.ok(body.includes(`\n${CUT}\n\nTotal: 2004 model processes`));
  assert.ok(body.includes("## The gate\n\nHead `0123456`, clean."));
});

test("the link line names the repository of the issues when it is not the home repository, always with Refs", () => {
  const fixes = parseProfile({ ...base, pr: { link: "Fixes" } });
  const first = (p: typeof profile, repos?: { home?: string; issues?: string }) => describe({ issue: "7", events: full, work, profile: p, repos }).body.split("\n")[0];
  assert.equal(first(fixes, { home: "acme/clinic", issues: "acme/clinic" }), "Fixes #7");
  assert.equal(first(fixes, {}), "Fixes #7");
  assert.equal(first(fixes, { home: "me/clinic", issues: "acme/clinic" }), "Refs acme/clinic#7");
  assert.equal(first(profile, { home: "me/clinic", issues: "acme/clinic" }), "Refs acme/clinic#7");
  assert.equal(first(fixes, { issues: "acme/clinic" }), "Fixes #7");
});

test("a phase that needed no change is listed under How it was checked with its why, not under What it does, and not counted in Every phase passed", () => {
  const events = [
    e("run.started", { branch: "fx/7" }),
    ...build("1", "the gate reads its steps", { proof: { files: ["test/gate.test.ts"], exitCode: 1, greenExitCode: 0 } }),
    ...build("2", "the prose already names the gate", { noChange: true }),
  ];
  const { body } = describe({ issue: "7", events, work, profile });
  assert.ok(body.includes([
    "## What it does",
    "",
    "- the gate reads its steps",
    "",
    "## How it was checked",
    "",
    "- Phase 1: test/gate.test.ts, red without the change (exit 1), green with it",
    "- Phase 2: nothing to change: the prose already names the gate",
    "- Every phase passed: clean, commit, branch, attribution, comments, proof, gate",
  ].join("\n")), body);
});

test("a settled plan puts a table of its decisions after the spec, with who decided each and the rounds", () => {
  const spec = { folder: "openspec/changes/gate", phases: [{ id: "1", title: "one", ticked: true }] };
  const plan = {
    facts: ["the gate is a list"],
    decisions: [
      { n: 1, point: "Where", answer: "in gate.ts", source: "from the issue" as const, by: "the issue" as const },
      { n: 2, point: "Red | green", answer: "both", source: "answered" as const, by: "a person" as const },
      { n: 3, point: "Order", answer: "as listed", source: "answered" as const, by: "recommended" as const },
    ],
    rounds: 2,
  };
  const { body } = describe({ issue: "7", events: full, work, profile, spec, plan });
  const decisions = body.slice(body.indexOf("## The spec"), body.indexOf("## What it does"));
  assert.equal(decisions, [
    "## The spec",
    "",
    "`openspec/changes/gate/`",
    "",
    "- Phase 1, one: ticked",
    "",
    "## Decisions",
    "",
    "| Point | Decision | By |",
    "| --- | --- | --- |",
    "| Where | in gate.ts | the issue |",
    "| Red \\| green | both | a person |",
    "| Order | as listed | recommended |",
    "",
    "2 rounds of questions",
    "",
    "",
  ].join("\n"));
  const one = describe({ issue: "7", events: full, work, profile, spec, plan: { ...plan, rounds: 1 } }).body;
  assert.ok(one.includes("\n1 round of questions\n"), one);
});

test("no plan, no Decisions section", () => {
  const { body } = describe({ issue: "7", events: full, work, profile });
  assert.ok(!body.includes("## Decisions"));
});
