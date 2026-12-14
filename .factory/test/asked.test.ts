import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answersTo, appendAsked, readAsked } from "../src/asked.ts";
import { buildInput } from "../src/input.ts";
import { scratch } from "./scratch.ts";

test("no asked.md reads as no answers", () => {
  assert.deepEqual(readAsked(join(scratch("asked-"), "asked.md")), []);
});

test("each answer to a station is one block, with its phase when it has one, read back in order", () => {
  const path = join(scratch("asked-"), "asked.md");
  appendAsked(path, { station: "fx-build", phase: "2", question: "which file?\nsrc/a.ts or src/b.ts", answer: " src/b.ts ", by: "person" });
  appendAsked(path, { station: "fx-cut", question: "scope?", answer: "Go on with the answer you proposed.", by: "recommended" });
  assert.equal(readFileSync(path, "utf8"), [
    "### fx-build phase 2",
    "Question: which file? src/a.ts or src/b.ts",
    "Answer: src/b.ts",
    "By: person",
    "",
    "### fx-cut",
    "Question: scope?",
    "Answer: Go on with the answer you proposed.",
    "By: recommended",
    "",
    "",
  ].join("\n"));
  assert.deepEqual(readAsked(path), [
    { station: "fx-build", phase: "2", question: "which file? src/a.ts or src/b.ts", answer: "src/b.ts", by: "person" },
    { station: "fx-cut", question: "scope?", answer: "Go on with the answer you proposed.", by: "recommended" },
  ]);
});

test("an empty answer to a station is refused, nothing is written", () => {
  const path = join(scratch("asked-"), "asked.md");
  assert.throws(() => appendAsked(path, { station: "fx-cut", question: "scope?", answer: " \n", by: "person" }), /fx-cut.*empty/);
  assert.deepEqual(readAsked(path), []);
});

for (const [name, text, message] of [
  ["a heading that is no station", "### \nQuestion: q\nAnswer: a\nBy: person\n", /asked\.md:1: /],
  ["a block without Answer", "### fx-cut\nQuestion: q\nBy: person\n", /asked\.md:3: .*'Answer:'/],
  ["a block with an unknown By", "### fx-cut\nQuestion: q\nAnswer: a\nBy: model\n", /asked\.md:4: .*person or recommended/],
  ["a block cut short", "### fx-cut\nQuestion: q\n", /asked\.md:2: .*'Answer:'/],
] as const) {
  test(`asked.md is unreadable with ${name}`, () => {
    const path = join(scratch("asked-"), "asked.md");
    writeFileSync(path, text);
    assert.throws(() => readAsked(path), message);
  });
}

test("the answers to a station are those to it and its phase alone, the latest last", () => {
  const all = [
    { station: "fx-build", phase: "1", question: "q1", answer: "a1", by: "person" as const },
    { station: "fx-build", phase: "2", question: "q2", answer: "a2", by: "person" as const },
    { station: "fx-cut", question: "q3", answer: "a3", by: "person" as const },
    { station: "fx-build", phase: "1", question: "q4", answer: "a4", by: "recommended" as const },
  ];
  assert.deepEqual(answersTo(all, "fx-build", "1"), [{ question: "q1", answer: "a1" }, { question: "q4", answer: "a4" }]);
  assert.deepEqual(answersTo(all, "fx-cut", undefined), [{ question: "q3", answer: "a3" }]);
  assert.deepEqual(answersTo(all, "fx-fix", undefined), []);
});

const parts = { prose: "Build.", issue: "1", line: "bugfix", station: "fx-build", branch: "b", base: "abc", gate: ["true"], rules: [], outcomePath: "/o.json" };

test("a station's input holds the answers a person gave it, as a decision not to ask again", () => {
  const text = buildInput({ ...parts, answered: [{ question: "which file?", answer: "src/b.ts" }, { question: "and the test?", answer: "beside it" }] });
  assert.match(text, /### A person answered your question\n\nQuestion: which file\?\nAnswer: src\/b\.ts\n\nQuestion: and the test\?\nAnswer: beside it\n\nThis is a decision: build on it, and do not ask it again\./);
  assert.ok(!buildInput({ ...parts, answered: [] }).includes("A person answered"));
  assert.ok(!buildInput(parts).includes("A person answered"));
});
