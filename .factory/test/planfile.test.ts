import { test } from "node:test";
import assert from "node:assert/strict";
import { readPlanFile } from "../src/planfile.ts";

const full = `# Plan: Category chips on the menu

## Facts
- The menu is filtered in \`app/src/lib/menu.ts\`, by search only
- Issue 16 keeps search, sort and page in the URL

## Decisions
- D1 Where the chips sit: above the grid, under the search (from the issue)
- D2 More than one category at once: no, one at a time (answered)
- D4 The label: the category's name: as written (recommended)

## Open
### Q3 Is the chosen category kept in the URL?
Recommended: no
Why: issue 16 puts search, sort and page in the URL and can take the category with it

### Q5 Does a chip show a count?
Recommended: yes, the number of dishes
Why: the grid already counts them
`;

const crlf = (text: string) => text.replaceAll("\n", "\r\n");

test("a plan reads as its title, facts, decisions and open questions", () => {
  assert.deepEqual(readPlanFile(full, "plan.md"), {
    title: "Category chips on the menu",
    facts: [
      "The menu is filtered in `app/src/lib/menu.ts`, by search only",
      "Issue 16 keeps search, sort and page in the URL",
    ],
    cited: [
      { line: 4, text: "The menu is filtered in `app/src/lib/menu.ts`, by search only" },
      { line: 5, text: "Issue 16 keeps search, sort and page in the URL" },
    ],
    decisions: [
      { n: 1, point: "Where the chips sit", answer: "above the grid, under the search", source: "from the issue" },
      { n: 2, point: "More than one category at once", answer: "no, one at a time", source: "answered" },
      { n: 4, point: "The label", answer: "the category's name: as written", source: "recommended" },
    ],
    open: [
      { n: 3, question: "Is the chosen category kept in the URL?", recommended: "no", why: "issue 16 puts search, sort and page in the URL and can take the category with it" },
      { n: 5, question: "Does a chip show a count?", recommended: "yes, the number of dishes", why: "the grid already counts them" },
    ],
  });
});

test("\\r\\n reads the same as \\n", () => {
  assert.deepEqual(readPlanFile(crlf(full), "plan.md"), readPlanFile(full, "plan.md"));
});

test("every section may be empty", () => {
  assert.deepEqual(readPlanFile("# Plan: Nothing yet\n\n## Facts\n\n## Decisions\n\n## Open\n", "plan.md"), {
    title: "Nothing yet", facts: [], cited: [], decisions: [], open: [],
  });
});

test("five open questions are allowed", () => {
  const questions = [1, 2, 3, 4, 5].map((n) => `### Q${n} Question ${n}?\nRecommended: a\nWhy: b\n`).join("\n");
  const plan = readPlanFile(`# Plan: T\n## Facts\n## Decisions\n## Open\n${questions}`, "plan.md");
  assert.deepEqual(plan.open.map((q) => q.n), [1, 2, 3, 4, 5]);
});

const head = "# Plan: T\n## Facts\n## Decisions\n";
const q = (n: number) => `### Q${n} Question ${n}?\nRecommended: a\nWhy: b\n`;

const errors: [string, string, RegExp][] = [
  ["no title", "## Facts\n## Decisions\n## Open\n", /plan\.md:1: .*no title/],
  ["an empty title", "# Plan:\n## Facts\n## Decisions\n## Open\n", /plan\.md:1: .*no title/],
  ["text before the title", "hello\n# Plan: T\n## Facts\n## Decisions\n## Open\n", /plan\.md:1: .*no title/],
  ["an empty file", "", /plan\.md:1: .*no title/],
  ["no Facts section", "# Plan: T\n## Decisions\n## Open\n", /plan\.md:2: .*'## Facts'/],
  ["no Decisions section", "# Plan: T\n## Facts\n## Open\n", /plan\.md:3: .*'## Decisions'/],
  ["no Open section", "# Plan: T\n## Facts\n## Decisions\n- D1 A: b (answered)\n", /plan\.md:4: .*no '## Open'/],
  ["the sections out of order", "# Plan: T\n## Facts\n## Open\n## Decisions\n", /plan\.md:3: .*'## Decisions'/],
  ["an unknown section", "# Plan: T\n## Facts\n## Notes\n## Decisions\n## Open\n", /plan\.md:3: .*'## Decisions'/],
  ["a section twice", "# Plan: T\n## Facts\n## Decisions\n## Open\n## Open\n", /plan\.md:5: .*## Open/],
  ["text between the title and Facts", "# Plan: T\nprose\n## Facts\n## Decisions\n## Open\n", /plan\.md:2: .*prose/],
  ["a fact that is no bullet", "# Plan: T\n## Facts\nThe menu\n## Decisions\n## Open\n", /plan\.md:3: .*fact/],
  ["an empty fact", "# Plan: T\n## Facts\n- \n## Decisions\n## Open\n", /plan\.md:3: .*fact/],
  ["a decision with no id", `# Plan: T\n## Facts\n## Decisions\n- Where: above (answered)\n## Open\n`, /plan\.md:4: .*decision/],
  ["a decision with no answer", `${head}- D1 Where (answered)\n## Open\n`, /plan\.md:4: .*decision/],
  ["a decision with no source", `${head}- D1 Where: above\n## Open\n`, /plan\.md:4: .*decision/],
  ["a decision with an unknown source", `${head}- D1 Where: above (guessed)\n## Open\n`, /plan\.md:4: .*decision/],
  ["a decision that is no bullet", `${head}D1 Where: above (answered)\n## Open\n`, /plan\.md:4: .*decision/],
  ["a question with no id", `${head}## Open\n### Where?\nRecommended: a\nWhy: b\n`, /plan\.md:5: .*question/],
  ["a question with no text", `${head}## Open\n### Q1\nRecommended: a\nWhy: b\n`, /plan\.md:5: .*question/],
  ["a question without Recommended", `${head}## Open\n### Q1 Where?\nWhy: b\n`, /plan\.md:5: .*Q1 has no 'Recommended:'/],
  ["a question with an empty Recommended", `${head}## Open\n### Q1 Where?\nRecommended:  \nWhy: b\n`, /plan\.md:6: .*Q1 has an empty 'Recommended:'/],
  ["a question at the end without Recommended", `${head}## Open\n### Q1 Where?\n`, /plan\.md:5: .*Q1 has no 'Recommended:'/],
  ["a question without Why", `${head}## Open\n### Q1 Where?\nRecommended: a\n\n${q(2)}`, /plan\.md:5: .*Q1 has no 'Why:'/],
  ["a question with an empty Why", `${head}## Open\n### Q1 Where?\nRecommended: a\nWhy:\n`, /plan\.md:7: .*Q1 has an empty 'Why:'/],
  ["Why before Recommended", `${head}## Open\n### Q1 Where?\nWhy: b\nRecommended: a\n`, /plan\.md:5: .*Q1 has no 'Recommended:'/],
  ["a line after Why", `${head}## Open\n### Q1 Where?\nRecommended: a\nWhy: b\nmore\n`, /plan\.md:8: .*more/],
  ["text in Open before a question", `${head}## Open\nprose\n${q(1)}`, /plan\.md:5: .*prose/],
  ["a decision id used twice", `${head}- D1 A: b (answered)\n- D1 C: d (answered)\n## Open\n`, /plan\.md:5: .*1 is used twice/],
  ["a question id used twice", `${head}## Open\n${q(1)}${q(1)}`, /plan\.md:8: .*1 is used twice/],
  ["a decision and a question on one number", `${head}- D2 A: b (answered)\n## Open\n${q(2)}`, /plan\.md:6: .*2 is used twice.*D2.*Q2/],
  ["more than five open questions", `${head}## Open\n${[1, 2, 3, 4, 5, 6].map(q).join("")}`, /plan\.md:20: .*more than five open questions/],
];

for (const [name, text, message] of errors) {
  test(`a plan is unreadable with ${name}`, () => {
    assert.throws(() => readPlanFile(text, "plan.md"), message);
  });
}
