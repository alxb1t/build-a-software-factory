import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { FileMetrics } from "../functions.js";
import { CHURN_DAYS, hotspotsOf, parseNumstat, scanChurn, scanHotspots, topHotspots } from "../hotspots.js";
import { type Scratch, scratchRepo } from "./scratch.js";

/** `git log --numstat -z` as git prints it: fields end with a NUL, and a renamed file is three fields. */
const log = (...fields: string[]): string => fields.map((field) => `${field}\0`).join("");
const file = (name: string, cognitive: number): FileMetrics => ({ file: name, lines: 10, codeLines: 8, functions: 1, cognitive, explicitAny: 0 });

describe("parseNumstat", () => {
  it("counts a file's commits and its added and deleted lines", () => {
    const churn = parseNumstat(log("3\t1\tsrc/a.ts", "10\t0\tsrc/b.ts", "0\t7\tsrc/a.ts"));
    expect(Object.fromEntries(churn)).toEqual({ "src/a.ts": { commits: 2, changedLines: 11 }, "src/b.ts": { commits: 1, changedLines: 10 } });
  });

  it("counts a renamed file's earlier changes under its last name", () => {
    // Newest first: a change under the new name, the rename with two changed lines, then two changes under the old name.
    const churn = parseNumstat(log("4\t0\tsrc/new.ts", "1\t1\t", "src/old.ts", "src/new.ts", "5\t5\tsrc/old.ts", "8\t0\tsrc/old.ts"));
    expect(Object.fromEntries(churn)).toEqual({ "src/new.ts": { commits: 4, changedLines: 24 } });
  });

  it("follows a file through two renames", () => {
    const churn = parseNumstat(log("0\t0\t", "b.ts", "c.ts", "0\t0\t", "a.ts", "b.ts", "2\t0\ta.ts"));
    expect(Object.fromEntries(churn)).toEqual({ "c.ts": { commits: 3, changedLines: 2 } });
  });

  it("keeps a new file apart from an older one that had its name before a rename", () => {
    const churn = parseNumstat(log("6\t0\ta.ts", "0\t0\t", "a.ts", "b.ts", "3\t0\ta.ts"));
    expect(Object.fromEntries(churn)).toEqual({ "a.ts": { commits: 1, changedLines: 6 }, "b.ts": { commits: 2, changedLines: 3 } });
  });

  it("counts a binary file's commit with no lines, and is empty for an empty log", () => {
    expect(Object.fromEntries(parseNumstat(log("-\t-\tsrc/logo.png")))).toEqual({ "src/logo.png": { commits: 1, changedLines: 0 } });
    expect(parseNumstat("").size).toBe(0);
  });
});

describe("hotspotsOf", () => {
  it("ranks the files by commits times cognitive complexity, and leaves out a file that scores 0", () => {
    const churn = new Map([
      ["src/hot.ts", { commits: 12, changedLines: 700 }],
      ["src/busy.ts", { commits: 10, changedLines: 200 }],
      ["src/flat.ts", { commits: 30, changedLines: 90 }],
    ]);
    expect(hotspotsOf([file("src/busy.ts", 4), file("src/hot.ts", 10), file("src/flat.ts", 0), file("src/still.ts", 50)], churn)).toEqual([
      { file: "src/hot.ts", commits: 12, cognitive: 10, score: 120 },
      { file: "src/busy.ts", commits: 10, cognitive: 4, score: 40 },
    ]);
  });
});

describe("topHotspots", () => {
  const ranked = Array.from({ length: 7 }, (_, index) => ({ file: `src/f${index}.ts`, commits: 7 - index, cognitive: 1, score: 7 - index }));

  it("names the top five", () => {
    expect(topHotspots({ commits: 20, ranked }).map((hotspot) => hotspot.file)).toEqual(["src/f0.ts", "src/f1.ts", "src/f2.ts", "src/f3.ts", "src/f4.ts"]);
  });

  it("names none when the window holds fewer than five commits", () => {
    expect(topHotspots({ commits: 4, ranked })).toEqual([]);
  });
});

describe("scanChurn and scanHotspots, in a repository", () => {
  let repo: Scratch;
  const commits: Record<string, string> = {};

  beforeAll(() => {
    repo = scratchRepo();
    // Before the window of every commit measured below but the first.
    repo.write("src/old.ts", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n");
    repo.write("src/main.ts", "start\n");
    repo.write("docs/readme.md", "docs\n");
    commits["first"] = repo.commit("first", "2026-01-01T12:00:00Z");

    repo.write("src/old.ts", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\n");
    commits["edit"] = repo.commit("edit", "2026-03-10T12:00:00Z");

    repo.git("mv", "src/old.ts", "src/new.ts");
    repo.write("src/main.ts", "start\nmore\n");
    commits["rename"] = repo.commit("rename", "2026-04-01T12:00:00Z");

    repo.write("src/new.ts", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nten\neleven\n");
    repo.write("docs/readme.md", "docs\nmore docs\n");
    commits["rework"] = repo.commit("rework", "2026-05-01T12:00:00Z");

    repo.git("checkout", "-q", "-b", "side");
    repo.write("src/side.ts", "a\nb\nc\n");
    commits["side"] = repo.commit("side", "2026-05-10T12:00:00Z");
    repo.git("checkout", "-q", "main");
    repo.write("src/main.ts", "start\nmore\nlast\n");
    commits["main"] = repo.commit("main", "2026-06-01T12:00:00Z");
    repo.git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "merge", "-q", "--no-ff", "--no-commit", "side");
    commits["merge"] = repo.commit("merge", "2026-06-02T12:00:00Z");
  });
  afterAll(() => {
    repo.remove();
  });

  it("counts the changes of the 90 days before the measured commit, a moved file under its last name, merges and other folders left out", () => {
    expect(CHURN_DAYS).toBe(90);
    // 2 June less 90 days is 4 March: the first commit is out.
    expect(Object.fromEntries(scanChurn(repo.root, commits["merge"]!, ["src"]))).toEqual({
      "src/new.ts": { commits: 3, changedLines: 4 },
      "src/main.ts": { commits: 2, changedLines: 2 },
      "src/side.ts": { commits: 1, changedLines: 3 },
    });
  });

  it("ends the window at the measured commit's own date, so an older commit gives what was true then", () => {
    expect(Object.fromEntries(scanChurn(repo.root, commits["first"]!, ["src"]))).toEqual({
      "src/old.ts": { commits: 1, changedLines: 8 },
      "src/main.ts": { commits: 1, changedLines: 1 },
    });
  });

  it("counts the commits of the window that changed the folders, and ranks the files", () => {
    // edit, rename, rework, side and main; not the merge, not the first.
    const found = scanHotspots(repo.root, commits["merge"]!, ["src"], [file("src/new.ts", 2), file("src/main.ts", 5), file("src/side.ts", 0)]);
    expect(found).toEqual({
      commits: 5,
      ranked: [
        { file: "src/main.ts", commits: 2, cognitive: 5, score: 10 },
        { file: "src/new.ts", commits: 3, cognitive: 2, score: 6 },
      ],
    });
  });
});
