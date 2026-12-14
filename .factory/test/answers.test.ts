import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendAnswer, readAnswers, unanswered } from "../src/answers.ts";
import type { PlanFile } from "../src/planfile.ts";
import { scratch } from "./scratch.ts";

const q3 = { n: 3, question: "Is the chosen category kept in the URL?", recommended: "no", why: "issue 16" };
const q5 = { n: 5, question: "Does a chip show a count?", recommended: "yes", why: "the grid counts" };

test("no answers.md reads as no answers", () => {
  assert.deepEqual(readAnswers(join(scratch("answers-"), "answers.md")), []);
});

test("each answer is appended as one block and read back as the list", () => {
  const path = join(scratch("answers-"), "answers.md");
  appendAnswer(path, q3, "yes, as ?category=", "person");
  appendAnswer(path, q5, "yes", "recommended");
  assert.equal(readFileSync(path, "utf8"), [
    "### Q3 Is the chosen category kept in the URL?",
    "Answer: yes, as ?category=",
    "By: person",
    "",
    "### Q5 Does a chip show a count?",
    "Answer: yes",
    "By: recommended",
    "",
    "",
  ].join("\n"));
  assert.deepEqual(readAnswers(path), [
    { n: 3, question: "Is the chosen category kept in the URL?", answer: "yes, as ?category=", by: "person" },
    { n: 5, question: "Does a chip show a count?", answer: "yes", by: "recommended" },
  ]);
});

test("an answer over several lines is written on one", () => {
  const path = join(scratch("answers-"), "answers.md");
  appendAnswer(path, q3, "  yes,\nas a query\r\n parameter  ", "person");
  assert.deepEqual(readAnswers(path).map((a) => a.answer), ["yes, as a query parameter"]);
});

test("an empty answer is refused, nothing is written", () => {
  const path = join(scratch("answers-"), "answers.md");
  assert.throws(() => appendAnswer(path, q3, " \n ", "person"), /Q3.*empty/);
  assert.deepEqual(readAnswers(path), []);
});

test("a question answered twice: the later block holds", () => {
  const path = join(scratch("answers-"), "answers.md");
  appendAnswer(path, q3, "no", "recommended");
  appendAnswer(path, q5, "yes", "person");
  appendAnswer(path, q3, "yes", "person");
  assert.deepEqual(readAnswers(path), [
    { n: 3, question: "Is the chosen category kept in the URL?", answer: "yes", by: "person" },
    { n: 5, question: "Does a chip show a count?", answer: "yes", by: "person" },
  ]);
});

test("\\r\\n reads the same as \\n", () => {
  const path = join(scratch("answers-"), "answers.md");
  writeFileSync(path, "### Q3 Kept?\r\nAnswer: no\r\nBy: person\r\n");
  assert.deepEqual(readAnswers(path), [{ n: 3, question: "Kept?", answer: "no", by: "person" }]);
});

const errors: [string, string, RegExp][] = [
  ["text before a block", "hello\n### Q3 Kept?\nAnswer: no\nBy: person\n", /answers\.md:1: .*hello/],
  ["a heading that is no question", "### Kept?\nAnswer: no\nBy: person\n", /answers\.md:1: .*question/],
  ["a block without Answer", "### Q3 Kept?\nBy: person\n", /answers\.md:1: .*Q3 has no 'Answer:'/],
  ["a block with an empty Answer", "### Q3 Kept?\nAnswer: \nBy: person\n", /answers\.md:2: .*Q3 has an empty 'Answer:'/],
  ["a block without By", "### Q3 Kept?\nAnswer: no\n", /answers\.md:1: .*Q3 has no 'By:'/],
  ["a block with an unknown By", "### Q3 Kept?\nAnswer: no\nBy: model\n", /answers\.md:3: .*person or recommended/],
  ["a line after By", "### Q3 Kept?\nAnswer: no\nBy: person\nmore\n", /answers\.md:4: .*more/],
];

for (const [name, text, message] of errors) {
  test(`answers.md is unreadable with ${name}`, () => {
    const path = join(scratch("answers-"), "answers.md");
    writeFileSync(path, text);
    assert.throws(() => readAnswers(path), message);
  });
}

const plan = (open: PlanFile["open"]): PlanFile => ({ title: "T", facts: [], decisions: [], open });

test("the unanswered questions are the open ones with no answer, by number", () => {
  const answers = [{ n: 3, question: "worded otherwise", answer: "no", by: "person" as const }];
  assert.deepEqual(unanswered(plan([q3, q5]), answers), [q5]);
  assert.deepEqual(unanswered(plan([q3, q5]), []), [q3, q5]);
  assert.deepEqual(unanswered(plan([q3]), answers), []);
  assert.deepEqual(unanswered(plan([]), answers), []);
});
