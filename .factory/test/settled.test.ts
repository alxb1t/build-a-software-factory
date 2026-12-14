import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { appendAnswer } from "../src/answers.ts";
import { fileSink, logPath } from "../src/log.ts";
import { answersPath, planPath } from "../src/planning.ts";
import { settledPlan } from "../src/settled.ts";
import { scratch } from "./scratch.ts";

const PLAN = [
  "# Plan: Filter the menu", "", "## Facts", "", "- the menu is in src/menu.ts", "",
  "## Decisions", "",
  "- D1 Chips: one row (from the issue)",
  "- D2 Default: all of them (answered)",
  "- D3 Order: as listed (answered)",
  "- D4 Empty: every dish (recommended)",
  "- D5 Colour: grey (answered)", "",
  "## Open", "",
].join("\n");

function run(o: { settled: boolean }) {
  const cwd = scratch("fx-settled-");
  mkdirSync(dirname(planPath(cwd, "7")), { recursive: true });
  writeFileSync(planPath(cwd, "7"), PLAN);
  const q = (n: number) => ({ n, question: `q${n}`, recommended: "r", why: "w" });
  appendAnswer(answersPath(cwd, "7"), q(2), "all of them", "person");
  appendAnswer(answersPath(cwd, "7"), q(3), "as listed", "recommended");
  const sink = fileSink(logPath(cwd, "7"));
  sink.write({ ts: "t", issue: "7", line: "planned", event: "plan.asked", round: 1, questions: 2 });
  if (o.settled) sink.write({ ts: "t", issue: "7", line: "planned", event: "plan.settled", decisions: 5, rounds: 2 });
  return cwd;
}

test("a settled plan is read with who decided each point: the issue, a person or the recommended answer", () => {
  const plan = settledPlan(run({ settled: true }), "7");
  assert.deepEqual(plan?.facts, ["the menu is in src/menu.ts"]);
  assert.deepEqual(plan?.decisions.map((d) => [d.n, d.by]), [[1, "the issue"], [2, "a person"], [3, "recommended"], [4, "recommended"], [5, "a person"]]);
  assert.equal(plan?.rounds, 2);
});

test("a plan that was never settled is no plan", () => {
  assert.equal(settledPlan(run({ settled: false }), "7"), undefined);
  assert.equal(settledPlan(scratch("fx-settled-"), "7"), undefined);
});
