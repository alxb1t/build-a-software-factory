import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Duplication } from "../duplication.js";
import type { FileMetrics, FunctionMetrics, FunctionScan } from "../functions.js";
import { measureTree, totalsOf } from "../static.js";
import type { Suppressions } from "../suppressions.js";
import { CONFIG, type Scratch, scratchRepo } from "./scratch.js";

const fn = (name: string, over: Partial<FunctionMetrics> = {}): FunctionMetrics => ({
  file: "src/a.ts",
  name,
  line: 1,
  endLine: 1,
  length: 1,
  cognitive: 0,
  cognitiveTotal: 0,
  cyclomatic: 1,
  depth: 0,
  params: 0,
  nested: false,
  ...over,
});
const file = (name: string, over: Partial<FileMetrics> = {}): FileMetrics => ({ file: name, lines: 10, codeLines: 8, functions: 0, cognitive: 0, explicitAny: 0, ...over });
const scan = (files: FileMetrics[], functions: FunctionMetrics[] = []): FunctionScan => ({ functions, files, parseErrors: [], outsideFunctions: 0, misjoined: 0 });
const NO_COPIES: Duplication = { lines: 0, duplicatedLines: 0, percentage: 0, clones: 0, largest: [] };
const NONE: Suppressions = { eslintDisable: 0, tsIgnore: 0, tsExpectError: 0, tsNoCheck: 0, total: 0 };

describe("totalsOf", () => {
  it("sums the files, the lines of code and the explicit any, by lines of code and not by lines", () => {
    const found = totalsOf(scan([file("src/a.ts", { lines: 100, codeLines: 80, explicitAny: 2 }), file("src/b.ts", { lines: 50, codeLines: 20, explicitAny: 1 })]), NO_COPIES, NONE);
    expect(found).toMatchObject({ files: 2, codeLines: 100, explicitAny: 3 });
  });

  it("counts the functions over each limit (150 lines, cognitive 15, cyclomatic 20) and gives the highest", () => {
    const functions = [
      fn("short", { length: 10 }),
      fn("atTheLimits", { length: 150, cognitive: 15, cyclomatic: 20 }),
      fn("overTheLimits", { length: 151, cognitive: 16, cyclomatic: 21 }),
      fn("huge", { length: 3000, cognitive: 600, cyclomatic: 500 }),
    ];
    expect(totalsOf(scan([file("src/a.ts")], functions), NO_COPIES, NONE)).toMatchObject({
      functions: 4,
      longestFunction: 3000,
      functionsOverLength: 2,
      highestCognitive: 600,
      functionsOverCognitive: 2,
      functionsOverCyclomatic: 2,
    });
  });

  it("counts the files over 800 lines of code", () => {
    const files = [file("src/a.ts", { lines: 2000, codeLines: 800 }), file("src/b.ts", { lines: 900, codeLines: 801 }), file("src/c.ts")];
    expect(totalsOf(scan(files), NO_COPIES, NONE).filesOverLength).toBe(1);
  });

  it("hands on the duplication and the number of suppression comments, and is all zeros for no files", () => {
    const copies: Duplication = { lines: 10, duplicatedLines: 5, percentage: 50, clones: 1, largest: [] };
    expect(totalsOf(scan([]), copies, { ...NONE, eslintDisable: 2, total: 2 })).toEqual({
      files: 0,
      codeLines: 0,
      functions: 0,
      longestFunction: 0,
      functionsOverLength: 0,
      highestCognitive: 0,
      functionsOverCognitive: 0,
      functionsOverCyclomatic: 0,
      filesOverLength: 0,
      duplication: copies,
      suppressions: 2,
      explicitAny: 0,
    });
  });
});

describe("measureTree", () => {
  let repo: Scratch;
  beforeEach(() => {
    repo = scratchRepo();
    repo.write(
      "src/a/logic.ts",
      [
        'import { helper } from "./helper.js";', //                        1
        "", //                                                              2
        "// eslint-disable-next-line complexity", //                        3
        "export function decide(value: number, limit: any): number {", //   4
        "  if (value > limit) {", //                                        5
        "    return helper(value);", //                                     6
        "  }", //                                                           7
        "  return 0;", //                                                   8
        "}", //                                                             9
      ].join("\n") + "\n",
    );
    repo.write("src/a/helper.ts", "export const helper = (value: number): number => value * 2;\n");
    repo.write("src/a/__tests__/logic.test.ts", ['import { decide } from "../logic.js";', "", "decide(1, 2);", "decide(3, 4);"].join("\n") + "\n");
    repo.write(
      "src/x/Main.tsx",
      [
        'import { decide } from "../a/logic.js";', //                       1
        "", //                                                              2
        "export function Main({ n }: { n: number }) {", //                   3
        "  return <p className={decide(n, 2) > 0 ? \"big\" : \"small\"}>{n}</p>;", // 4
        "}", //                                                             5
      ].join("\n") + "\n",
    );
    repo.write("docs/notes.ts", "export const notMeasured = (): number => 1;\n");
    repo.commit("first");
  });
  afterEach(() => {
    repo.remove();
  });

  it("measures a tree from end to end: the functions of .ts and .tsx files, the files, the suppressions, the tests apart", async () => {
    const steps: string[] = [];
    const out = join(repo.root, "reports");
    const found = await measureTree(repo.root, CONFIG, out, (line) => steps.push(line.replace(/: .*/u, "")));

    expect(found.parseErrors).toEqual([]);
    expect(found.production).toMatchObject({ files: 3, codeLines: 12, functions: 3, longestFunction: 6, highestCognitive: 1, suppressions: 1, explicitAny: 1 });
    expect(found.functions.find((item) => item.name === "decide")).toMatchObject({ file: "src/a/logic.ts", length: 6, cognitive: 1, cyclomatic: 2, params: 2 });
    expect(found.functions.find((item) => item.name === "Main")).toMatchObject({ file: "src/x/Main.tsx", length: 3, cognitive: 1, cyclomatic: 2, params: 1 });
    expect(found.files.map((item) => item.file)).toEqual(["src/a/helper.ts", "src/a/logic.ts", "src/x/Main.tsx"]);
    expect(found.tests).toMatchObject({ files: 1, codeLines: 3, functions: 0 });

    expect(steps).toEqual(["functions, production", "functions, tests", "duplication"]);
    expect(existsSync(join(out, "duplication-production", "jscpd-report.json"))).toBe(true);
  });

  it("leaves coupling out when the config names no tsconfig, measures it when it does, and says why when it cannot", async () => {
    const out = join(repo.root, "reports");
    expect((await measureTree(repo.root, CONFIG, out)).coupling).toBeUndefined();
    repo.write("tsconfig.json", JSON.stringify({ compilerOptions: { jsx: "react-jsx", strict: true }, include: ["src"] }));
    // `Main.tsx` imports `logic.ts`, which imports `helper.ts`: two imports over three modules; the test's import does not count.
    expect(await measureTree(repo.root, { ...CONFIG, tsconfig: "tsconfig.json" }, out)).toMatchObject({ coupling: { modules: 3, cycles: 0, meanFanOut: 0.67 }, notes: [] });
    const missing = await measureTree(repo.root, { ...CONFIG, tsconfig: "missing.json" }, out);
    expect(missing.coupling).toBeNull();
    expect(missing.notes).toEqual([expect.stringMatching(/^no coupling: dependency-cruiser printed no report/u)]);
  });

  it("gives the same result twice", async () => {
    const out = join(repo.root, "reports");
    expect(await measureTree(repo.root, CONFIG, out)).toEqual(await measureTree(repo.root, CONFIG, out));
  });
});
