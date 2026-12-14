import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { changedCoverageOf, type CoverageFile, lineCoverageOf, lineHits, parseDiff, readChanges, sizeOf } from "../changed-lines.js";
import { CONFIG, type Scratch, scratchRepo } from "./scratch.js";

const DIFF = [
  "diff --git a/src/a/one.ts b/src/a/one.ts",
  "index 1111111..2222222 100644",
  "--- a/src/a/one.ts",
  "+++ b/src/a/one.ts",
  "@@ -3 +3,2 @@ export const x = 1;",
  "-old",
  "+new",
  "+newer",
  "@@ -10,2 +11,0 @@",
  "-gone",
  "-gone too",
  "@@ -20,0 +20,2 @@",
  "+added at 20",
  "+++ starts like a file name",
  "diff --git a/src/a/moved.ts b/src/a/renamed.ts",
  "similarity index 90%",
  "rename from src/a/moved.ts",
  "rename to src/a/renamed.ts",
  "index 3333333..4444444 100644",
  "--- a/src/a/moved.ts",
  "+++ b/src/a/renamed.ts",
  "@@ -1 +1 @@",
  "-before",
  "+after",
  "diff --git a/src/a/dead.ts b/src/a/dead.ts",
  "deleted file mode 100644",
  "index 5555555..0000000",
  "--- a/src/a/dead.ts",
  "+++ /dev/null",
  "@@ -1,2 +0,0 @@",
  "-a",
  "-b",
  "diff --git a/src/a/fresh.ts b/src/a/fresh.ts",
  "new file mode 100644",
  "index 0000000..6666666",
  "--- /dev/null",
  "+++ b/src/a/fresh.ts",
  "@@ -0,0 +1,3 @@",
  "+a",
  "+b",
  "+c",
].join("\n");

describe("parseDiff, on `git diff -U0 -M`", () => {
  const changes = parseDiff(DIFF);

  it("reads the lines a hunk adds, one or several, by their number at the new side", () => {
    expect(changes.added.get("src/a/one.ts")).toEqual([3, 4, 20, 21]);
  });

  it("reads the lines a hunk removes at the old side, and none from a hunk that removes nothing", () => {
    expect(changes.removed.get("src/a/one.ts")).toEqual([3, 10, 11]);
  });

  it("keeps a renamed file's lines under its new name and says what it was called", () => {
    expect(changes.added.get("src/a/renamed.ts")).toEqual([1]);
    expect(changes.removed.get("src/a/moved.ts")).toEqual([1]);
    expect(changes.renamedFrom.get("src/a/renamed.ts")).toBe("src/a/moved.ts");
  });

  it("reads a deleted file's lines as removed and a new file's as added", () => {
    expect(changes.removed.get("src/a/dead.ts")).toEqual([1, 2]);
    expect(changes.added.has("src/a/dead.ts")).toBe(false);
    expect(changes.added.get("src/a/fresh.ts")).toEqual([1, 2, 3]);
  });
});

const file = (statements: [number, number][]): CoverageFile => ({
  statementMap: Object.fromEntries(statements.map(([line], index) => [String(index), { start: { line }, end: { line } }])),
  s: Object.fromEntries(statements.map(([, hits], index) => [String(index), hits])),
});

describe("lineHits", () => {
  it("gives a line the most hits of the statements that start on it", () => {
    expect(
      lineHits(
        file([
          [2, 0],
          [2, 5],
          [3, 0],
        ]),
      ),
    ).toEqual(
      new Map([
        [2, 5],
        [3, 0],
      ]),
    );
  });
});

describe("changedCoverageOf", () => {
  const coverage = {
    "/work/src/a/one.ts": file([
      [3, 4],
      [4, 0],
      [20, 1],
    ]),
    "/work/src/a/Two.tsx": file([[1, 0]]),
  };
  const added = new Map([
    ["src/a/one.ts", [3, 4, 5, 20]],
    ["src/a/Two.tsx", [1]],
    ["src/a/__tests__/one.test.ts", [1, 2]],
    ["src/a/types.d.ts", [1]],
    ["src/a/README.md", [1]],
  ]);
  const result = changedCoverageOf(added, coverage, "/work", CONFIG);

  it("counts the changed lines a statement starts on, and ignores a line none starts on", () => {
    expect(result.files.find((entry) => entry.file === "src/a/one.ts")).toEqual({ file: "src/a/one.ts", changed: 3, covered: 2, uncovered: [4] });
  });

  it("sums the files", () => {
    expect(result.lines).toEqual({ total: 4, covered: 2, pct: 50 });
  });

  it("leaves out a test file, a declaration file and a file of another kind", () => {
    expect(result.files.map((entry) => entry.file)).toEqual(["src/a/Two.tsx", "src/a/one.ts"]);
  });

  it("counts a changed file the coverage does not know as having no statement to cover", () => {
    expect(changedCoverageOf(new Map([["src/a/three.ts", [1, 2]]]), coverage, "/work", CONFIG).lines).toEqual({ total: 0, covered: 0, pct: 100 });
  });
});

describe("lineCoverageOf", () => {
  const coverage = {
    "/work/src/a.ts": file([
      [1, 1],
      [2, 0],
      [2, 3],
      [5, 0],
    ]),
    "/work/src/b.ts": file([[1, 0]]),
  };

  it("counts the lines a statement starts on, over the files named, and those a test ran", () => {
    expect(lineCoverageOf(["src/a.ts", "src/b.ts"], coverage, "/work")).toEqual({ total: 4, covered: 2, pct: 50 });
    expect(lineCoverageOf(["src/a.ts"], coverage, "/work")).toEqual({ total: 3, covered: 2, pct: 66.67 });
  });

  it("calls nothing to cover fully covered, and skips a file the report does not know", () => {
    expect(lineCoverageOf(["src/none.ts"], coverage, "/work")).toEqual({ total: 0, covered: 0, pct: 100 });
  });
});

describe("sizeOf", () => {
  it("counts the lines added and removed in production code and in tests, and nothing else", () => {
    const changes = parseDiff(DIFF);
    changes.added.set("src/a/__tests__/one.test.ts", [1, 2, 3]);
    changes.removed.set("src/a/One.test.tsx", [7]);
    changes.added.set("src/a/notes.md", [1]);
    // one.ts: +4 -3; renamed.ts: +1; moved.ts: -1; dead.ts: -2; fresh.ts: +3.
    expect(sizeOf(changes, CONFIG)).toEqual({ production: { added: 8, removed: 6 }, tests: { added: 3, removed: 1 } });
  });
});

describe("readChanges, in a repository", () => {
  let repo: Scratch;
  let base: string;
  beforeAll(() => {
    repo = scratchRepo();
    repo.write("src/a/logic.ts", "export const a = 1;\nexport const b = 2;\n");
    repo.write("src/a/gone.ts", "export const gone = 1;\n");
    base = repo.commit("base");
    repo.write("src/a/logic.ts", "export const a = 1;\nexport const b = 3;\nexport const c = 4;\n");
    repo.write("src/a/gone.ts", "export const gone = 1;\n// moved\n");
    repo.commit("branch");
    repo.git("mv", "src/a/gone.ts", "src/a/there.ts");
    repo.write("src/a/untracked.ts", "export const u = 1;\nexport const v = 2;\n");
    repo.write("notes/ignored.ts", "export const n = 1;\n");
  });
  afterAll(() => {
    repo.remove();
  });

  it("reads what the working tree changed since the base: committed lines, a staged rename and a file git does not track yet", () => {
    const changes = readChanges(repo.root, base, ["src"]);
    expect(changes.added.get("src/a/logic.ts")).toEqual([2, 3]);
    expect(changes.added.get("src/a/there.ts")).toEqual([2]);
    expect(changes.renamedFrom.get("src/a/there.ts")).toBe("src/a/gone.ts");
    expect(changes.added.get("src/a/untracked.ts")).toEqual([1, 2]);
  });

  it("reads the same lines whatever prefixes the user's git config gives a diff", () => {
    repo.git("config", "diff.mnemonicPrefix", "true");
    try {
      expect(readChanges(repo.root, base, ["src"]).added.get("src/a/logic.ts")).toEqual([2, 3]);
      repo.git("config", "diff.noprefix", "true");
      expect(readChanges(repo.root, base, ["src"]).added.get("src/a/logic.ts")).toEqual([2, 3]);
    } finally {
      repo.git("config", "--unset", "diff.mnemonicPrefix");
      repo.git("config", "--unset", "diff.noprefix");
    }
  });

  it("reads nothing outside the measured folders", () => {
    expect([...readChanges(repo.root, base, ["src"]).added.keys()].some((name) => name.startsWith("notes/"))).toBe(false);
  });
});
