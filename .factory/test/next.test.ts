import { test } from "node:test";
import assert from "node:assert/strict";
import { next, type Decision, type Facts, type Outcome } from "../src/next.ts";

const models = { "fx-build": "sonnet", "fx-converge": "opus" };
const done = (station: string): Outcome => station === "fx-build" ? { station, status: "done", phase: "1" } : { station, status: "done" };
const one = [{ id: "1" }];

type Row = { name: string; facts: Facts; want: Decision };

const rows: Row[] = [
  // bugfix
  { name: "bugfix: a new run starts at fx-build with its model",
    facts: { line: "bugfix", history: [], phases: one },
    want: { kind: "station", station: "fx-build", phase: "1", model: "sonnet" } },
  { name: "bugfix: after build comes simplify",
    facts: { line: "bugfix", history: [done("fx-build")], phases: one },
    want: { kind: "station", station: "fx-simplify" } },
  { name: "bugfix: after simplify comes converge",
    facts: { line: "bugfix", history: [done("fx-build"), done("fx-simplify")], phases: one },
    want: { kind: "station", station: "fx-converge", model: "opus" } },
  { name: "bugfix: a station the profile names no model for has none",
    facts: { line: "bugfix", history: [done("fx-build"), done("fx-simplify"), done("fx-converge")], phases: one },
    want: { kind: "station", station: "fx-release" } },
  { name: "bugfix: every station done is done",
    facts: { line: "bugfix", history: [done("fx-build"), done("fx-simplify"), done("fx-converge"), done("fx-release")], phases: one },
    want: { kind: "done" } },
  { name: "bugfix: a halt outcome is a halt, with the station's needs",
    facts: { line: "bugfix", history: [done("fx-build"), done("fx-simplify"),
      { station: "fx-converge", status: "halt", why: "tests red", data: { needs: "a fix to the flaky test" } }], phases: one },
    want: { kind: "halt", station: "fx-converge", why: "tests red", needs: "a fix to the flaky test" } },
  { name: "bugfix: a halt with no needs asks a person to look and resume",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "halt", why: "no outcome", phase: "1" }], phases: one },
    want: { kind: "halt", station: "fx-build", why: "no outcome", needs: "a person to clear the cause, then fx resume" } },
  { name: "bugfix: an ask outcome is a wait on a person",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "ask", why: "which branch?", phase: "1" }], phases: one },
    want: { kind: "wait", station: "fx-build", who: "person", why: "which branch?" } },
  { name: "bugfix: a station run again after a halt goes by its latest outcome",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "halt", why: "x", phase: "1" }, done("fx-build")], phases: one },
    want: { kind: "station", station: "fx-simplify" } },
  { name: "bugfix: outcomes of stations not on the line are ignored",
    facts: { line: "bugfix", history: [{ station: "fx-plan", status: "halt", why: "x" }], phases: one },
    want: { kind: "station", station: "fx-build", phase: "1", model: "sonnet" } },
  // feature
  { name: "feature: a new run starts at fx-cut",
    facts: { line: "feature", history: [], phases: one },
    want: { kind: "station", station: "fx-cut" } },
  { name: "feature: after cut comes build",
    facts: { line: "feature", history: [done("fx-cut")], phases: one },
    want: { kind: "station", station: "fx-build", phase: "1", model: "sonnet" } },
  { name: "feature: the first station in line order without done wins, whatever the history's order",
    facts: { line: "feature", history: [done("fx-build")], phases: one },
    want: { kind: "station", station: "fx-cut" } },
  { name: "feature: a halt at cut is a halt",
    facts: { line: "feature", history: [{ station: "fx-cut", status: "halt", why: "no brief" }], phases: one },
    want: { kind: "halt", station: "fx-cut", why: "no brief", needs: "a person to clear the cause, then fx resume" } },
  { name: "feature: an ask at cut is a wait",
    facts: { line: "feature", history: [{ station: "fx-cut", status: "ask", why: "scope?" }], phases: one },
    want: { kind: "wait", station: "fx-cut", who: "person", why: "scope?" } },
  { name: "feature: every station done is done",
    facts: { line: "feature", history: ["fx-cut", "fx-build", "fx-simplify", "fx-converge", "fx-release"].map(done), phases: one },
    want: { kind: "done" } },
  // phases
  { name: "fx-build with no phases halts: there is no work order",
    facts: { line: "bugfix", history: [], phases: [], work: "/r/.tmp/factory/runs/5/work.md" },
    want: { kind: "halt", station: "fx-build", why: "no work order", needs: "a work order at /r/.tmp/factory/runs/5/work.md" } },
  { name: "feature: fx-build with no phases halts after cut",
    facts: { line: "feature", history: [done("fx-cut")], phases: [] },
    want: { kind: "halt", station: "fx-build", why: "no work order", needs: "a work order at the run's work.md" } },
  { name: "fx-build runs its first phase with the phase's own model",
    facts: { line: "bugfix", history: [], phases: [{ id: "a", model: "haiku" }, { id: "b" }] },
    want: { kind: "station", station: "fx-build", phase: "a", model: "haiku" } },
  { name: "fx-build runs the first phase with no done outcome, with the profile's model when the phase names none",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "done", phase: "a" }], phases: [{ id: "a", model: "haiku" }, { id: "b" }] },
    want: { kind: "station", station: "fx-build", phase: "b", model: "sonnet" } },
  { name: "a phase is done by its own outcome only: phase b done leaves a next",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "done", phase: "b" }], phases: [{ id: "a" }, { id: "b" }] },
    want: { kind: "station", station: "fx-build", phase: "a", model: "sonnet" } },
  { name: "a done fx-build outcome with no phase does not count for a phase",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "done" }], phases: one },
    want: { kind: "station", station: "fx-build", phase: "1", model: "sonnet" } },
  { name: "fx-build is done when every phase is done, then simplify",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "done", phase: "a" }, { station: "fx-build", status: "done", phase: "b" }], phases: [{ id: "a" }, { id: "b" }] },
    want: { kind: "station", station: "fx-simplify" } },
  { name: "a halt of the next phase is a halt with its needs",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "done", phase: "a" },
      { station: "fx-build", status: "halt", why: "gate red", phase: "b", data: { needs: "fix the cause, then fx resume" } }], phases: [{ id: "a" }, { id: "b" }] },
    want: { kind: "halt", station: "fx-build", why: "gate red", needs: "fix the cause, then fx resume" } },
  { name: "an ask of the next phase is a wait",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "ask", why: "which file?", phase: "a" }], phases: [{ id: "a" }, { id: "b" }] },
    want: { kind: "wait", station: "fx-build", who: "person", why: "which file?" } },
  { name: "a halt of another phase than the next does not stop the run",
    facts: { line: "bugfix", history: [{ station: "fx-build", status: "halt", why: "x", phase: "zz" }], phases: [{ id: "a" }] },
    want: { kind: "station", station: "fx-build", phase: "a", model: "sonnet" } },
  // unknown
  { name: "an unknown line is a halt",
    facts: { line: "hotfix", history: [], phases: one },
    want: { kind: "halt", why: "unknown line: hotfix", needs: "a line that exists: bugfix, feature, planned" } },
];

for (const row of rows) {
  test(row.name, () => assert.deepEqual(next(row.facts, models), row.want));
}
