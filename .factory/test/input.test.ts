import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInput, type InputParts } from "../src/input.ts";

const parts: InputParts = {
  prose: "# fx-build\n\nBuild one phase, test first.\n",
  issue: "12",
  line: "bugfix",
  station: "fx-build",
  phase: { id: "2", title: "Add the port", detail: "Give the scheduler a clock." },
  work: { title: "Make the clock injectable", brief: "The scheduler reads the wall clock." },
  branch: "fx/12",
  base: "a".repeat(40),
  gate: ["pnpm check", "pnpm test"],
  rules: ["leave the tree clean", "make a new commit"],
  outcomePath: "/r/.tmp/factory/runs/12/fx-build.outcome.json",
};

const order = (text: string, ...pieces: string[]) => {
  const at = pieces.map((p) => text.indexOf(p));
  assert.ok(at.every((i) => i >= 0), `missing: ${pieces.filter((_, i) => at[i] < 0).join(" | ")}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, "in this order");
};

test("the input is the prose, then ## Input with the run, the phase, the work order, the base and branch, the gate, the rules, and last the outcome", () => {
  const text = buildInput(parts);
  assert.ok(text.startsWith("# fx-build\n\nBuild one phase, test first.\n\n## Input\n"));
  order(text,
    "issue 12 on line bugfix",
    "fx-build, phase 2: Add the port", "Give the scheduler a clock.",
    "Make the clock injectable", "The scheduler reads the wall clock.",
    `Base commit: ${"a".repeat(40)}`, "Branch: fx/12",
    "- `pnpm check`", "- `pnpm test`",
    "- leave the tree clean", "- make a new commit",
    "`/r/.tmp/factory/runs/12/fx-build.outcome.json`", '{"station": "fx-build", "status": "done" | "halt" | "ask"');
  assert.ok(!text.includes("rejected"), "a first attempt carries no rejection");
});

test("a second attempt carries what was rejected, after the rules and before the outcome", () => {
  const text = buildInput({ ...parts, rejected: "clean: the station left uncommitted changes" });
  order(text, "- make a new commit", "clean: the station left uncommitted changes", "`/r/.tmp/factory/runs/12/fx-build.outcome.json`");
});

test("a station with no phase, no work order and no rules says only what it has", () => {
  const text = buildInput({ ...parts, station: "fx-release", phase: undefined, work: undefined, rules: [] }).split("## Input")[1];
  assert.match(text, /Station: fx-release\n/);
  assert.ok(!text.includes("phase"));
  assert.ok(!text.includes("Work order"));
  assert.ok(!text.includes("Rules"));
});

test("the input is the same text for the same parts", () => {
  assert.equal(buildInput(parts), buildInput({ ...parts }));
});

test("fx-build is told whether its phase needs a test", () => {
  assert.match(buildInput({ ...parts, phase: { ...parts.phase!, proof: "test" } }), /Proof: this phase needs a test that fails without its change\n/);
  assert.match(buildInput({ ...parts, phase: { ...parts.phase!, proof: "none" } }), /Proof: none, this phase needs no test\n/);
});

test("fx-simplify is told the commit its change starts from", () => {
  const text = buildInput({ ...parts, station: "fx-simplify", phase: undefined });
  assert.ok(text.includes(`The change to simplify starts from commit ${"a".repeat(40)}: git diff ${"a".repeat(40)}..HEAD`));
  assert.ok(!buildInput(parts).includes("The change to simplify"));
});

test("fx-simplify is told from, not the base, when the run knows where it started", () => {
  const from = "b".repeat(40);
  const text = buildInput({ ...parts, station: "fx-simplify", phase: undefined, from });
  assert.ok(text.includes(`The change to simplify starts from commit ${from}: git diff ${from}..HEAD`));
  assert.ok(text.includes(`Base commit: ${"a".repeat(40)}`));
});

test("a repository's rules are listed for every station, after the script's own and before what was rejected", () => {
  const repoRules = ["keep it small", "no new dependency"];
  const text = buildInput({ ...parts, repoRules, rejected: "gate: red" });
  order(text, "- make a new commit", "### Rules of this repository\n\n- keep it small\n- no new dependency", "gate: red");
  assert.match(buildInput({ ...parts, rules: [], repoRules }), /### Rules of this repository/);
  assert.ok(!buildInput({ ...parts, repoRules: [] }).includes("Rules of this repository"));
});
