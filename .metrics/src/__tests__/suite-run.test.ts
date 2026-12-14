import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lineCoverageOf } from "../changed-lines.js";
import { runSuite, type SuiteRun } from "../suite.js";
import { CONFIG, type Scratch, scratch, scratchProject } from "./scratch.js";

describe("runSuite, in a project of two modules and four test cases", () => {
  let project: Scratch;
  let out: string;
  let ran: SuiteRun | null;
  const said: string[] = [];
  beforeAll(() => {
    project = scratchProject();
    out = join(project.root, ".metrics/out");
    ran = runSuite(project.root, CONFIG, out, (line) => said.push(line));
  });
  afterAll(() => {
    project.remove();
  });

  it("counts the cases, those that failed, the one skipped and the one to do, and times the run", () => {
    expect(ran).toMatchObject({ tests: 4, failed: 1, skipped: 1, todo: 1 });
    expect(ran?.seconds).toBeGreaterThan(0);
    expect(said).toEqual([]);
  });

  it("reports the coverage although a test failed, and leaves its report in the folder given", () => {
    expect(existsSync(join(out, "coverage/coverage-final.json"))).toBe(true);
    expect(existsSync(join(out, "vitest.json"))).toBe(true);
  });

  it("covers the measured folder alone: no test file, nothing outside it", () => {
    expect(Object.keys(ran?.coverage ?? {}).map((path) => path.slice(project.root.length + 1))).toEqual(["src/a/logic.ts", "src/x/main.ts"]);
  });

  it("counts a file no test loads as not covered", () => {
    expect(lineCoverageOf(["src/x/main.ts"], ran?.coverage ?? {}, project.root)).toEqual({ total: 2, covered: 0, pct: 0 });
  });

  it("counts the lines a test ran: the function it called, less the branch it did not take, and not the body it never called", () => {
    // Statements start on lines 1, 2, 3, 5, 8 and 9 of `logic.ts`: 5 is the branch not taken, 9 the body of the function
    // never called. Line 8 ran: it declares that function when the module loads.
    expect(lineCoverageOf(["src/a/logic.ts"], ran?.coverage ?? {}, project.root)).toEqual({ total: 6, covered: 4, pct: 66.67 });
  });
});

describe("runSuite, when there is nothing to run", () => {
  it("gives nothing when the config names no vitest", () => {
    const { vitest: _vitest, ...noVitest } = CONFIG;
    expect(runSuite("/nowhere", noVitest, "/nowhere/out")).toBeNull();
  });

  it("gives nothing, and says why, when the folder has no vitest installed", () => {
    const bare = scratch();
    const said: string[] = [];
    try {
      expect(runSuite(bare.root, CONFIG, join(bare.root, "out"), (line) => said.push(line))).toBeNull();
      expect(said).toEqual(["no coverage: node_modules/.bin/vitest is missing (install the dependencies of .)"]);
    } finally {
      bare.remove();
    }
  });

  it("gives nothing, and says what vitest said, when the run cannot start", () => {
    const project = scratchProject();
    const said: string[] = [];
    try {
      project.write("vitest.config.ts", "export default { this is not valid };\n");
      expect(runSuite(project.root, CONFIG, join(project.root, ".metrics/out"), (line) => said.push(line))).toBeNull();
      expect(said.join("\n")).toMatch(/no coverage: the test run left no report \(vitest exited 1, and said .*vitest\.config/su);
    } finally {
      project.remove();
    }
  });
});
