import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeBlock } from "../pr-block.js";
import { bin, TOOL_DIR } from "../repo.js";
import { type Scratch, scratchProject } from "./scratch.js";

/** Runs the command in the project, as `npm --prefix .metrics run impact` runs it. */
const run = (project: Scratch): { status: number | null; stdout: string; stderr: string } => {
  const done = spawnSync(bin("tsx"), [join(TOOL_DIR, "src", "block.ts")], { cwd: project.root, encoding: "utf8" });
  return { status: done.status, stdout: done.stdout, stderr: done.stderr };
};

/** A function of 200 lines of code: the line it opens on, 197 statements, the return, the closing brace. */
const BIG =
  [
    "export const big = (n: number): number => {",
    "  let total = n;",
    ...Array.from({ length: 196 }, (_, index) => `  total += ${index + 1};`),
    "  return total;",
    "};",
  ].join("\n") + "\n";

describe("the impact command, on a branch that adds a function of 200 lines and changes another", () => {
  let project: Scratch;
  let block: ReturnType<typeof run>;
  let base: string;
  beforeAll(() => {
    project = scratchProject();
    base = project.commit("first", "2026-05-01T12:00:00Z");
    project.git("update-ref", "refs/remotes/origin/main", "HEAD");
    project.git("checkout", "-q", "-b", "fx/9");
    project.write("src/a/big.ts", BIG);
    project.write("src/a/logic.ts", project.git("show", "HEAD:src/a/logic.ts").replace("    return n;\n", "    const doubled = n * 2;\n    return doubled;\n") + "\n");
    project.commit("second", "2026-05-02T12:00:00Z");
    block = run(project);
  });
  afterAll(() => {
    project.remove();
  });

  it("exits 0, writes only the block on stdout, and says its steps on stderr", () => {
    expect(block.status).toBe(0);
    expect(block.stdout.startsWith("Head `")).toBe(true);
    expect(block.stderr).toContain(`measuring the base ${base.slice(0, 7)}`);
    expect(block.stderr).toContain("tests with coverage:");
  });

  it("names the base and the head", () => {
    expect(block.stdout).toContain(`Head \`${project.git("rev-parse", "HEAD").slice(0, 7)}\` against \`${base.slice(0, 7)}\`, its merge base with \`origin/main\`.`);
  });

  it("leads with the changed lines the tests ran: the two in `used` ran, the 199 of `big` did not, as a run", () => {
    expect(block.stdout).toContain("- **Changed lines covered by tests: 1%** (2 of 201 lines)\n  - not run by a test: `src/a/big.ts` lines 1-199\n");
    expect(block.stdout).toContain("- **Size: +202 -1 production lines, +0 -0 test lines**");
  });

  it("moves the totals: the production lines, the functions, the longest function, and the coverage", () => {
    expect(block.stdout).toContain("| Production lines of code | 12 | 213 | +201 |");
    expect(block.stdout).toContain("| Production functions | 3 | 4 | +1 |");
    expect(block.stdout).toContain("| Functions over 150 lines | 0 | 1 | +1 |");
    expect(block.stdout).toContain("| Longest function (lines) | 6 | 200 | +194 |");
    // At base 4 of the 8 lines of `logic.ts` and `main.ts` ran; at head 5 of 208, with the 199 lines of `big` that none ran.
    expect(block.stdout).toContain("| Line coverage of production code | 50% | 2.4% | -47.6% |");
    expect(block.stdout).toContain("| Tests | 4 | 4 | — |");
    expect(block.stdout).toContain("| Tests skipped or to do | 2 | 2 | — |");
    expect(block.stdout).toMatch(/\| Test suite time, with coverage \| [\d.]+ s \| [\d.]+ s \| /u);
    expect(block.stdout).toContain("| Coverage of the changed lines | n/a | 1% |  |");
  });

  it("leaves the coupling rows out, as the config names no tsconfig", () => {
    expect(block.stdout).not.toContain("**Coupling**");
  });

  it("marks whether a touched file is a hotspot, and says the two commits are too little history to name them", () => {
    expect(block.stdout).toContain("| `src/a/logic.ts` | 9 → 10 | 2 | 1 | no |");
    expect(block.stdout).toContain("Too little history to name hotspots: 2 commits changed the code in the 90 days before the head's commit, and it takes 5.");
  });

  it("lists the new function with its length, and the changed one before and after", () => {
    expect(block.stdout).toContain("| `big` | `src/a/big.ts` | 200 (new) | 0 (new) | 1 (new) |");
    expect(block.stdout).toContain("| `used` | `src/a/logic.ts` | 6 → 7 | 1 | 2 |");
    expect(block.stdout).not.toContain("`unused`");
  });

  it("leaves no checkout of the base behind, and nothing in the repository that git would track", () => {
    expect(project.git("worktree", "list").split("\n")).toHaveLength(1);
    expect(project.git("status", "--porcelain")).toBe("");
  });

  it("gives the same block from the function the command calls, but for the suite's time, which is never the same twice", async () => {
    const untimed = (text: string): string => text.replace(/\| Test suite time, with coverage \|.*\|\n/u, "");
    expect(untimed(await makeBlock({ root: project.root }))).toBe(untimed(block.stdout));
  });

  it("measures an uncommitted change with the head, and says so", () => {
    project.write("src/x/extra.ts", "export const extra = (): number => 1;\n");
    try {
      const dirty = run(project);
      expect(dirty.status).toBe(0);
      expect(dirty.stdout).toContain("with uncommitted changes against");
      expect(dirty.stdout).toContain("| Production files | 2 | 4 | +2 |");
    } finally {
      rmSync(join(project.root, "src/x/extra.ts"));
    }
  });
});

describe("the impact command, on other changes", () => {
  let project: Scratch;
  beforeAll(() => {
    project = scratchProject();
    project.commit("first", "2026-05-01T12:00:00Z");
    project.git("update-ref", "refs/remotes/origin/main", "HEAD");
  });
  afterAll(() => {
    project.remove();
  });

  it("says in one line that nothing measured changed, and exits 0, on a branch that changes no code", () => {
    project.git("checkout", "-q", "-b", "docs");
    project.write("README.md", "Words.\n");
    project.write("tools/helper.ts", "export const helper = (): number => 2;\n");
    project.commit("docs");
    const quiet = run(project);
    expect(quiet.status).toBe(0);
    expect(quiet.stdout).toBe("**Change impact:** the change touches no `.ts` or `.tsx` file under `src`.\n");
    expect(quiet.stderr).toBe("");
    project.git("checkout", "-q", "main");
  });

  it("covers no changed production line on a branch that adds a test alone", () => {
    project.git("checkout", "-q", "-b", "test-only");
    project.write("src/x/__tests__/main.test.ts", 'import { expect, it } from "vitest";\n\nimport { main } from "../main.js";\n\nit("is two", () => {\n  expect(main()).toBe(2);\n});\n');
    project.commit("test");
    const only = run(project);
    expect(only.status).toBe(0);
    expect(only.stdout).toContain("- **Changed lines covered by tests:** none to cover (no production line added or changed)");
    expect(only.stdout).toContain("- **Complexity of the functions touched:** no function touched");
    expect(only.stdout).toContain("- **Size: +0 -0 production lines, +7 -0 test lines**");
    expect(only.stdout).toContain("| Tests | 4 | 5 | +1 |");
    expect(only.stdout).toContain("The change touches no production function or file.");
    project.git("checkout", "-q", "main");
  });

  it("stops with a message and exits 1 when the repository has no config", () => {
    project.git("checkout", "-q", "-b", "no-config");
    project.git("rm", "-q", "metrics.config.json");
    project.commit("drop the config");
    const missing = run(project);
    expect(missing.status).toBe(1);
    expect(missing.stdout).toBe("");
    expect(missing.stderr).toContain("impact: metrics.config.json is missing");
    project.git("checkout", "-q", "main");
  });
});
