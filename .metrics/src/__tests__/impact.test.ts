import { describe, expect, it } from "vitest";

import type { LineChanges } from "../changed-lines.js";
import type { FileMetrics, FunctionMetrics } from "../functions.js";
import { type BlockInput, renderBlock, renderNoChange, rowsOf, runsOf, type Side, touchedOf, type Tree } from "../impact.js";
import type { Totals } from "../static.js";
import { CONFIG } from "./scratch.js";

const fn = (file: string, name: string, line: number, endLine: number, length: number, extra: Partial<FunctionMetrics> = {}): FunctionMetrics => ({
  file,
  name,
  line,
  endLine,
  length,
  cognitive: 1,
  cognitiveTotal: 1,
  cyclomatic: 1,
  depth: 0,
  params: 0,
  nested: false,
  ...extra,
});
const file = (name: string, codeLines: number, cognitive = 1): FileMetrics => ({
  file: name,
  lines: codeLines,
  codeLines,
  functions: 1,
  cognitive,
  explicitAny: 0,
});
const tree = (functions: FunctionMetrics[], files: FileMetrics[], hotspots: string[] = []): Tree => ({ functions, files, hotspots: new Set(hotspots) });
const changes = (added: Record<string, number[]>, removed: Record<string, number[]> = {}, renamedFrom: Record<string, string> = {}): LineChanges => ({
  added: new Map(Object.entries(added)),
  removed: new Map(Object.entries(removed)),
  renamedFrom: new Map(Object.entries(renamedFrom)),
});

describe("touchedOf", () => {
  const base = tree(
    [
      fn("src/a/x.ts", "outer", 1, 20, 18),
      fn("src/a/x.ts", "inner", 5, 10, 5, { nested: true }),
      fn("src/a/x.ts", "gone", 30, 40, 9),
    ],
    [file("src/a/x.ts", 40), file("src/a/y.ts", 5)],
  );
  const head = tree(
    [
      fn("src/a/x.ts", "outer", 1, 26, 24),
      fn("src/a/x.ts", "inner", 5, 10, 5, { nested: true }),
      fn("src/a/x.ts", "fresh", 40, 249, 200, { cognitive: 30 }),
    ],
    [file("src/a/x.ts", 250, 31), file("src/a/y.ts", 5)],
  );
  const touched = touchedOf(changes({ "src/a/x.ts": [3, 22, 41, 42], "src/a/z.test.ts": [1] }, { "src/a/x.ts": [31] }), base, head, CONFIG);

  it("lists the innermost function a changed line is in, once, with its values before and after", () => {
    const outer = touched.functions.find((entry) => entry.name === "outer");
    expect(outer).toMatchObject({ file: "src/a/x.ts", before: { length: 18 }, after: { length: 24 } });
    expect(touched.functions.find((entry) => entry.name === "inner")).toBeUndefined();
  });

  it("lists a function the change adds with no values before, and its length after", () => {
    expect(touched.functions.find((entry) => entry.name === "fresh")).toMatchObject({ before: null, after: { length: 200, cognitive: 30 } });
  });

  it("lists a function the change deletes with no values after", () => {
    expect(touched.functions.find((entry) => entry.name === "gone")).toMatchObject({ before: { length: 9 }, after: null });
  });

  it("lists the longest first, and leaves a file of tests out", () => {
    expect(touched.functions.map((entry) => entry.name)).toEqual(["fresh", "outer", "gone"]);
    expect(touched.files.map((entry) => entry.file)).toEqual(["src/a/x.ts"]);
  });

  it("lists the file with its lines and complexity before and after", () => {
    expect(touched.files[0]).toEqual({
      file: "src/a/x.ts",
      before: { codeLines: 40, functions: 1, cognitive: 1 },
      after: { codeLines: 250, functions: 1, cognitive: 31 },
      hotspot: false,
    });
  });

  it("says a file is a hotspot when it is among the head's top hotspots, or the base's when the change deletes it", () => {
    const result = touchedOf(
      changes({ "src/a/hot.ts": [1] }, { "src/a/gone.ts": [1] }),
      tree([], [file("src/a/hot.ts", 5), file("src/a/gone.ts", 5)], ["src/a/gone.ts"]),
      tree([], [file("src/a/hot.ts", 6)], ["src/a/hot.ts"]),
      CONFIG,
    );
    expect(result.files.map((entry) => [entry.file, entry.hotspot])).toEqual([
      ["src/a/hot.ts", true],
      ["src/a/gone.ts", true],
    ]);
  });

  it("pairs a function of a renamed file with the one it had", () => {
    const renamedBase = tree([fn("src/a/old.ts", "run", 1, 5, 4)], [file("src/a/old.ts", 5)]);
    const renamedHead = tree([fn("src/a/new.ts", "run", 1, 6, 5)], [file("src/a/new.ts", 6)]);
    const result = touchedOf(
      changes({ "src/a/new.ts": [2] }, { "src/a/old.ts": [2] }, { "src/a/new.ts": "src/a/old.ts" }),
      renamedBase,
      renamedHead,
      CONFIG,
    );
    expect(result.functions).toHaveLength(1);
    expect(result.functions[0]).toMatchObject({ file: "src/a/new.ts", name: "run", before: { length: 4 }, after: { length: 5 } });
  });

  it("tells two functions of one name apart by their place", () => {
    const twinsBase = tree([fn("src/a/t.ts", "go", 1, 5, 4), fn("src/a/t.ts", "go", 10, 20, 9)], [file("src/a/t.ts", 20)]);
    const twinsHead = tree([fn("src/a/t.ts", "go", 1, 5, 4), fn("src/a/t.ts", "go", 10, 24, 13)], [file("src/a/t.ts", 24)]);
    const result = touchedOf(changes({ "src/a/t.ts": [22] }, { "src/a/t.ts": [18] }), twinsBase, twinsHead, CONFIG);
    expect(result.functions).toHaveLength(1);
    expect(result.functions[0]).toMatchObject({ before: { length: 9 }, after: { length: 13 } });
  });
});

const totals = (over: Partial<Totals> = {}): Totals => ({
  files: 10,
  codeLines: 1000,
  functions: 100,
  longestFunction: 300,
  functionsOverLength: 2,
  highestCognitive: 90,
  functionsOverCognitive: 5,
  functionsOverCyclomatic: 1,
  filesOverLength: 1,
  duplication: { lines: 1000, duplicatedLines: 15, percentage: 1.5, clones: 8, largest: [] },
  suppressions: 4,
  explicitAny: 0,
  ...over,
});
const side = (over: Partial<Side> = {}): Side => ({
  production: totals(),
  tests: totals({ files: 5, codeLines: 2000 }),
  coverage: { total: 500, covered: 450, pct: 90 },
  suite: { tests: 50, failed: 0, skipped: 2, todo: 1, seconds: 4.2 },
  coupling: { modules: 10, cycles: 0, meanFanOut: 1.5 },
  notes: [],
  ...over,
});

describe("rowsOf", () => {
  it("sets each total of the two sides side by side with the difference, head less base", () => {
    const rows = rowsOf(side(), side({ production: totals({ codeLines: 1210, functionsOverLength: 3, longestFunction: 200 }) }));
    expect(rows.find((row) => row.label === "Production lines of code")).toEqual({ group: "Size", label: "Production lines of code", base: 1000, head: 1210, difference: 210, unit: "" });
    expect(rows.find((row) => row.label === "Functions over 150 lines")).toMatchObject({ base: 2, head: 3, difference: 1 });
    expect(rows.find((row) => row.label === "Longest function (lines)")).toMatchObject({ base: 300, head: 200, difference: -100 });
    expect(rows.find((row) => row.label === "Test lines for each production line")).toMatchObject({ base: 2, head: 1.65, difference: -0.35 });
  });

  it("keeps every row, in the order of their groups, the limits in the labels", () => {
    const rows = rowsOf(side(), side());
    expect([...new Set(rows.map((row) => row.group))]).toEqual(["Size", "Complexity", "Duplication", "Coupling", "Hygiene", "Tests"]);
    expect(rows.map((row) => row.label)).toContain("Functions over cognitive complexity 15");
    expect(rows.map((row) => row.label)).toContain("Files over 800 lines");
    expect(rows).toHaveLength(27);
  });

  it("gives coupling, the tests skipped or to do, and the suite's time", () => {
    const head = side({ coupling: { modules: 11, cycles: 2, meanFanOut: 1.64 }, suite: { tests: 52, failed: 1, skipped: 0, todo: 1, seconds: 4.5 } });
    const rows = rowsOf(side(), head);
    expect(rows.find((row) => row.label === "Modules in an import cycle")).toMatchObject({ base: 0, head: 2, difference: 2 });
    expect(rows.find((row) => row.label === "Mean fan-out (modules a module imports)")).toMatchObject({ base: 1.5, head: 1.64, difference: 0.14 });
    expect(rows.find((row) => row.label === "Tests skipped or to do")).toMatchObject({ base: 3, head: 1, difference: -2 });
    expect(rows.find((row) => row.label === "Test suite time, with coverage")).toMatchObject({ base: 4.2, head: 4.5, difference: 0.3, unit: " s" });
  });

  it("gives the coverage of the changed lines at head alone", () => {
    expect(rowsOf(side(), side(), 75).find((row) => row.label === "Coverage of the changed lines")).toMatchObject({ base: null, head: 75, difference: null });
  });

  it("leaves the coupling rows out when neither side has coupling configured, and n/a when it was not measured", () => {
    expect(rowsOf(side({ coupling: undefined }), side({ coupling: undefined })).some((row) => row.group === "Coupling")).toBe(false);
    expect(rowsOf(side(), side({ coupling: null })).find((row) => row.label === "Modules in an import cycle")).toMatchObject({ base: 0, head: null });
  });

  it("leaves a value a side did not measure empty, and its difference with it", () => {
    const rows = rowsOf(side({ coverage: null, suite: null }), side());
    expect(rows.find((row) => row.label === "Line coverage of production code")).toMatchObject({ base: null, head: 90, difference: null, unit: "%" });
    expect(rows.find((row) => row.label === "Tests")).toMatchObject({ base: null, head: 50, difference: null });
  });

  it("rounds a difference to two places", () => {
    const head = side({ production: totals({ duplication: { lines: 1000, duplicatedLines: 16, percentage: 1.57, clones: 8, largest: [] } }) });
    expect(rowsOf(side(), head).find((row) => row.label === "Duplicated production lines")).toMatchObject({ difference: 0.07 });
  });
});

describe("renderBlock", () => {
  const touched = touchedOf(
    changes({ "src/a/x.ts": [41, 60], "src/a/y.ts": [2] }),
    tree([fn("src/a/y.ts", "same", 1, 3, 3)], [file("src/a/x.ts", 40), file("src/a/y.ts", 3)]),
    tree([fn("src/a/x.ts", "fresh", 40, 249, 200, { cognitive: 7 }), fn("src/a/y.ts", "same", 1, 3, 3)], [file("src/a/x.ts", 250, 7), file("src/a/y.ts", 3)]),
    CONFIG,
  );
  const input: BlockInput = {
    base: "abcdef1234",
    head: "1234567abc",
    defaultBranch: "origin/main",
    dirty: false,
    size: { production: { added: 211, removed: 3 }, tests: { added: 40, removed: 0 } },
    changedCoverage: { lines: { total: 4, covered: 3, pct: 75 }, files: [{ file: "src/a/x.ts", changed: 4, covered: 3, uncovered: [60] }] },
    sides: { base: side(), head: side({ production: totals({ codeLines: 1210 }) }) },
    touched,
    hotspots: {
      commits: 30,
      ranked: Array.from({ length: 6 }, (_, index) => ({ file: `src/a/h${index}.ts`, commits: 6 - index, cognitive: 10, score: (6 - index) * 10 })),
    },
  };
  const text = renderBlock(input);

  it("starts with the head, the base and the default branch, with no heading of its own", () => {
    expect(text.startsWith("Head `1234567` against `abcdef1`")).toBe(true);
    expect(text).toContain("Head `1234567` against `abcdef1`, its merge base with `origin/main`.");
    expect(renderBlock({ ...input, dirty: true })).toContain("Head `1234567` with uncommitted changes against");
  });

  it("leads with the changed lines covered, the complexity of the functions touched, the duplication and the size", () => {
    expect(text).toContain("- **Changed lines covered by tests: 75%** (3 of 4 lines)\n  - not run by a test: `src/a/x.ts` line 60\n");
    expect(text).toContain("- **Complexity of the functions touched: 1 → 8** (cognitive complexity, summed over 2 functions)");
    expect(text).toContain("- **Duplicated production lines: 1.5%**, unchanged");
    expect(text).toContain("- **Size: +211 -3 production lines, +40 -0 test lines**");
  });

  it("says when the changed lines were not measured, or hold nothing to cover", () => {
    expect(renderBlock({ ...input, changedCoverage: null })).toContain("**Changed lines covered by tests:** not measured");
    expect(renderBlock({ ...input, changedCoverage: { lines: { total: 0, covered: 0, pct: 100 }, files: [] } })).toContain("none to cover");
  });

  it("shows every total, a moved one with the sign of the difference and one that did not move with a dash, under its group", () => {
    expect(text).toContain("| metric | before | after | difference |\n|---|---:|---:|---:|\n| **Size** | | | |\n| Production files | 10 | 10 | — |\n| Production lines of code | 1000 | 1210 | +210 |");
    expect(text).toContain("| **Coupling** | | | |\n| Modules in an import cycle | 0 | 0 | — |");
    expect(text).toContain("| Test suite time, with coverage | 4.2 s | 4.2 s | — |");
    expect(text).toContain("| Coverage of the changed lines | n/a | 75% |  |");
  });

  it("says under the table why a value is n/a, a line each", () => {
    const failed = renderBlock({ ...input, sides: { base: side({ notes: ["no coverage: vitest is missing"] }), head: side() } });
    expect(failed).toContain("- n/a before: no coverage: vitest is missing\n- Coverage of the changed lines is n/a before: the base has no changed lines.");
  });

  it("lists a function added, and names a function touched with nothing moved instead of giving it a row", () => {
    expect(text).toContain("| `fresh` | `src/a/x.ts` | 200 (new) | 7 (new) | 1 (new) |");
    expect(text).toContain("| `src/a/x.ts` | 40 → 250 | 1 | 1 → 7 | no |");
    expect(text).not.toContain("| `same` |");
    expect(text).toContain("Touched, with no number moved: `same` in `src/a/y.ts`, `src/a/y.ts`.");
  });

  it("says plainly when the change touches no production function", () => {
    expect(renderBlock({ ...input, touched: { functions: [], files: [] } })).toContain("The change touches no production function or file.");
  });

  it("never leaves two blank lines in a row", () => {
    const moved = { functions: touched.functions.filter((item) => item.name !== "same"), files: touched.files.filter((item) => item.file !== "src/a/y.ts") };
    expect(renderBlock({ ...input, touched: moved })).not.toContain("\n\n\n");
  });

  it("lists the head's top five hotspots", () => {
    expect(text).toContain(
      "#### Hotspots\n\nThe top 5 files by commits in the 90 days before the head's commit times cognitive complexity.\n\n| file | commits | cognitive | commits × cognitive |\n|---|---:|---:|---:|\n| `src/a/h0.ts` | 6 | 10 | 60 |",
    );
    expect(text).toContain("| `src/a/h4.ts` | 2 | 10 | 20 |\n");
    expect(text).not.toContain("h5.ts");
  });

  it("says in one line when the history is too short to name hotspots", () => {
    expect(renderBlock({ ...input, hotspots: { commits: 3, ranked: input.hotspots.ranked } })).toContain(
      "#### Hotspots\n\nToo little history to name hotspots: 3 commits changed the code in the 90 days before the head's commit, and it takes 5.\n",
    );
  });

  it("lists at most 20 functions and says how many more there are", () => {
    const many = Array.from({ length: 25 }, (_, index) => fn("src/a/m.ts", `f${index}`, index * 10 + 1, index * 10 + 5, 4));
    const result = touchedOf(changes({ "src/a/m.ts": many.map((entry) => entry.line + 1) }), tree([], [file("src/a/m.ts", 5)]), tree(many, [file("src/a/m.ts", 50)]), CONFIG);
    expect(renderBlock({ ...input, touched: result })).toContain("And 5 more functions.");
  });
});

describe("runsOf", () => {
  it("writes line numbers in order as runs", () => {
    expect(runsOf([1, 2, 3, 4, 9, 12, 13])).toBe("1-4, 9, 12-13");
    expect(runsOf([7])).toBe("7");
    expect(runsOf([])).toBe("");
  });
});

describe("renderNoChange", () => {
  it("says in one line that no measured file changed", () => {
    expect(renderNoChange({ ...CONFIG, code: ["app/src", "lib"] })).toBe("**Change impact:** the change touches no `.ts` or `.tsx` file under `app/src`, `lib`.\n");
  });
});
