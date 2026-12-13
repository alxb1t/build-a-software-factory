import { test } from "node:test";
import assert from "node:assert/strict";
import { readTasks, tick, unticked } from "../src/tasks.ts";

const two = `# Tasks

- [ ] a box before the first phase is not a task

## 1. The filter's logic
model: sonnet
- [ ] 1.1 A failing test, in src/lib/filter.test.ts
- [x] 1.2 The filter, in src/lib/filter.ts

## 2. The chips on the page
model: opus
proof: none

Some prose.

- [ ] 2.1 The chips
  - [X] 2.2 Their styles
`;

const crlf = (text: string) => text.replaceAll("\n", "\r\n");

test("tasks.md reads as its phases, each with its keys and boxes; the text before the first is ignored", () => {
  assert.deepEqual(readTasks(two, "tasks.md"), [
    { id: "1", title: "The filter's logic", model: "sonnet", proof: "test", boxes: [
      { id: "1.1", text: "A failing test, in src/lib/filter.test.ts", ticked: false },
      { id: "1.2", text: "The filter, in src/lib/filter.ts", ticked: true },
    ] },
    { id: "2", title: "The chips on the page", model: "opus", proof: "none", boxes: [
      { id: "2.1", text: "The chips", ticked: false },
      { id: "2.2", text: "Their styles", ticked: true },
    ] },
  ]);
});

test("a phase with no keys has proof test and no model; \\r\\n reads the same", () => {
  const text = "## 3. Do it\nproof: test\n- [ ] 3.1 It\n\n## 4. Then\n- [ ] 4.1 That\n";
  const phases = [
    { id: "3", title: "Do it", proof: "test", boxes: [{ id: "3.1", text: "It", ticked: false }] },
    { id: "4", title: "Then", proof: "test", boxes: [{ id: "4.1", text: "That", ticked: false }] },
  ];
  assert.deepEqual(readTasks(text, "tasks.md"), phases);
  assert.deepEqual(readTasks(crlf(text), "tasks.md"), phases);
});

const errors: [string, string, RegExp][] = [
  ["no phase", "# Tasks\n\n- [ ] 1.1 It\n", /:3: .*no phase/],
  ["a phase with no title", "## 1.\n- [ ] 1.1 It\n", /:1: .*title/],
  ["a phase with no box", "## 1. A\n\n## 2. B\n- [ ] 2.1 It\n", /:1: .*phase 1 has no box/],
  ["a last phase with no box", "## 1. A\n- [ ] 1.1 It\n## 2. B\nprose\n", /:3: .*phase 2 has no box/],
  ["a box of another phase", "## 1. A\n- [ ] 2.1 It\n", /:2: .*2\.1.*phase 1/],
  ["a box with no number", "## 1. A\n- [ ] It\n", /:2: .*box/],
  ["a repeated phase id", "## 1. A\n- [ ] 1.1 It\n## 1. B\n- [ ] 1.2 It\n", /:3: .*duplicate phase id: 1/],
  ["a repeated box id", "## 1. A\n- [ ] 1.1 It\n- [ ] 1.1 Again\n", /:3: .*duplicate box id: 1\.1/],
  ["an unknown key", "## 1. A\ncolour: red\n- [ ] 1.1 It\n", /:2: .*unknown key.*colour/],
  ["a bad proof", "## 1. A\nproof: maybe\n- [ ] 1.1 It\n", /:2: .*proof/],
  ["an empty model", "## 1. A\nmodel:\n- [ ] 1.1 It\n", /:2: .*model/],
];

for (const [name, text, error] of errors) {
  test(`${name} is an error that names the file and the line`, () => {
    assert.throws(() => readTasks(text, "a/tasks.md"), (e: Error) => e.message.startsWith("a/tasks.md:") && error.test(e.message));
  });
}

const ticks: [string, string, string, string][] = [
  ["ticks every box of the phase and no other", two, "1", two.replace("- [ ] 1.1", "- [x] 1.1")],
  ["ticks an indented box and leaves a ticked one as it was", two, "2", two.replace("- [ ] 2.1", "- [x] 2.1")],
  ["keeps \\r\\n line endings", crlf(two), "1", crlf(two).replace("- [ ] 1.1", "- [x] 1.1")],
  ["keeps a missing last newline", "## 1. A\n- [ ] 1.1 It, not - [ ] this", "1", "## 1. A\n- [x] 1.1 It, not - [ ] this"],
];

for (const [name, text, id, expected] of ticks) {
  test(`tick ${name}`, () => assert.equal(tick(text, id), expected));
}

test("tick of a phase that is not there is an error that names it", () => {
  assert.throws(() => tick(two, "3"), /no phase 3/);
});

test("unticked unticks every box and changes nothing else, so a tick is not a changed work order", () => {
  const bare = two.replace("- [x] 1.2", "- [ ] 1.2").replace("- [X] 2.2", "- [ ] 2.2");
  assert.equal(unticked(two), bare);
  assert.equal(unticked(tick(crlf(two), "1")), crlf(bare));
});
