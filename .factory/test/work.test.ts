import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readWork, writeWork, type Work } from "../src/work.ts";

const temp = () => mkdtempSync(join(tmpdir(), "fx-work-"));

function file(text: string): string {
  const path = join(temp(), "work.md");
  writeFileSync(path, text);
  return path;
}

const two = `# Make the clock injectable

The scheduler reads the wall clock directly.
Tests cannot pin it.

## Phase 1: Add a clock port
model: opus
Give the scheduler a clock parameter.

Keep the default the wall clock.

## Phase 2-docs: Say so in the README
proof: none
One paragraph.
`;

test("a work order reads as its title, brief and phases, each with its keys and detail", () => {
  assert.deepEqual(readWork(file(two)), {
    title: "Make the clock injectable",
    brief: "The scheduler reads the wall clock directly.\nTests cannot pin it.",
    phases: [
      { id: "1", title: "Add a clock port", model: "opus", proof: "test",
        detail: "Give the scheduler a clock parameter.\n\nKeep the default the wall clock." },
      { id: "2-docs", title: "Say so in the README", proof: "none", detail: "One paragraph." },
    ],
  });
});

test("a phase with no keys and no detail is a phase; the brief may be empty", () => {
  assert.deepEqual(readWork(file("# T\n\n## Phase a.b_c: Do it\n")), {
    title: "T", brief: "", phases: [{ id: "a.b_c", title: "Do it", proof: "test", detail: "" }],
  });
});

test("a key line after the detail has begun is detail, not a key", () => {
  const work = readWork(file("# T\n\n## Phase 1: Do it\nFirst the detail.\nmodel: still detail\n"));
  assert.equal(work.phases[0].model, undefined);
  assert.equal(work.phases[0].detail, "First the detail.\nmodel: still detail");
});

const errors: [string, string, RegExp][] = [
  ["no title", "The brief.\n\n## Phase 1: Do it\n", /:1: .*title/],
  ["an empty title", "# \n\n## Phase 1: Do it\n", /:1: .*title/],
  ["no phase", "# T\n\nOnly a brief.\n", /:3: .*no phase/],
  ["a phase with no title", "# T\n\n## Phase 1:\n", /:3: .*title/],
  ["a bad phase heading", "# T\n\n## Phase one two\n", /:3: .*phase heading/],
  ["a bad id", "# T\n\n## Phase -x: Do it\n", /:3: .*id/],
  ["a duplicate id", "# T\n\n## Phase 1: A\n\n## Phase 1: B\n", /:5: .*duplicate.*1/],
  ["an unknown key", "# T\n\n## Phase 1: A\ncolour: red\n", /:4: .*unknown key.*colour/],
  ["a bad proof", "# T\n\n## Phase 1: A\nproof: maybe\n", /:4: .*proof/],
  ["an empty model", "# T\n\n## Phase 1: A\nmodel:\n", /:4: .*model/],
];

for (const [name, text, error] of errors) {
  test(`${name} is an error that names the file and the line`, () => {
    const path = file(text);
    assert.throws(() => readWork(path), (e: Error) => e.message.startsWith(`${path}:`) && error.test(e.message));
  });
}

test("a missing file is an error that names it", () => {
  const path = join(temp(), "work.md");
  assert.throws(() => readWork(path), new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("writeWork writes the same form readWork reads, making the folder", () => {
  const work: Work = {
    title: "Fix: the clock",
    brief: "It drifts.\n\nSee the log.",
    phases: [
      { id: "1", title: "Fix: the clock", proof: "test", detail: "" },
      { id: "2", title: "Docs", model: "haiku", proof: "none", detail: "Say so." },
    ],
  };
  const path = join(temp(), "runs", "7", "work.md");
  writeWork(path, work);
  assert.deepEqual(readWork(path), work);
  assert.equal(readFileSync(path, "utf8"),
    "# Fix: the clock\n\nIt drifts.\n\nSee the log.\n\n## Phase 1: Fix: the clock\nproof: test\n\n## Phase 2: Docs\nmodel: haiku\nproof: none\nSay so.\n");
});

test("work.md read with \\r\\n line endings is the same work order", () => {
  assert.deepEqual(readWork(file(two.replaceAll("\n", "\r\n"))), readWork(file(two)));
});

test("the brief is the text before the first phase, then brief.md when it exists, which is never parsed", () => {
  const path = file("# T\n\nAbove.\n\n## Phase 1: Do it\n");
  const extra = "## Phase 2: not a phase\nmodel:\n\nBelow.\n";
  writeFileSync(join(path, "..", "brief.md"), extra);
  assert.deepEqual(readWork(path), { title: "T", brief: `Above.\n\n${extra}`, phases: [{ id: "1", title: "Do it", proof: "test", detail: "" }] });
  writeFileSync(path, "# T\n\n## Phase 1: Do it\n");
  assert.equal(readWork(path).brief, extra);
});
