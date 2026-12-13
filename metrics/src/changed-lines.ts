import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type Config, splitSources } from "./config.js";
import { gitIn } from "./repo.js";

/** The lines a change added (numbered at the new side) and removed (numbered at the old side), by file. */
export interface LineChanges {
  added: Map<string, number[]>;
  removed: Map<string, number[]>;
  /** A renamed file's new name, and the name it had. */
  renamedFrom: Map<string, string>;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;
const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, index) => from + index);
const push = (map: Map<string, number[]>, file: string, lines: number[]): void => {
  if (lines.length > 0) map.set(file, [...(map.get(file) ?? []), ...lines]);
};

/** Reads the text `git diff -U0 -M` prints. A hunk's count is 1 when it is left out and 0 when it adds or removes nothing. */
export const parseDiff = (diff: string): LineChanges => {
  const changes: LineChanges = { added: new Map(), removed: new Map(), renamedFrom: new Map() };
  let oldName = "";
  let newName = "";
  let renamed = "";
  // A removed line that starts with "-- " reads as a "--- " line: the file names are read only in a file's header.
  let header = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) header = true;
    else if (header && line.startsWith("--- ")) oldName = line.startsWith("--- a/") ? line.slice(6) : "";
    else if (header && line.startsWith("+++ ")) newName = line.startsWith("+++ b/") ? line.slice(6) : "";
    else if (line.startsWith("rename from ")) renamed = line.slice(12);
    else if (line.startsWith("rename to ")) changes.renamedFrom.set(line.slice(10), renamed);
    else {
      const hunk = HUNK.exec(line);
      if (hunk === null) continue;
      header = false;
      push(changes.removed, oldName, range(Number(hunk[1]), hunk[2] === undefined ? 1 : Number(hunk[2])));
      push(changes.added, newName, range(Number(hunk[3]), hunk[4] === undefined ? 1 : Number(hunk[4])));
    }
  }
  return changes;
};

/**
 * What the working tree of the repository at `root` changes in the given folders since `base`: the commits, what is
 * staged or not, and the files git does not track yet (whose every line is added).
 */
export const readChanges = (root: string, base: string, folders: readonly string[]): LineChanges => {
  const changes = parseDiff(
    gitIn(root, "-c", "core.quotePath=false", "diff", "-U0", "-M", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", base, "--", ...folders),
  );
  for (const file of gitIn(root, "ls-files", "--others", "--exclude-standard", "--", ...folders)
    .split("\n")
    .filter((name) => name !== "")) {
    const lines = readFileSync(join(root, file), "utf8").split("\n");
    push(changes.added, file, range(1, lines.length - (lines.at(-1) === "" ? 1 : 0)));
  }
  return changes;
};

/** Lines added and removed, as a diff counts them. */
export interface Size {
  added: number;
  removed: number;
}

/** How many lines the change adds and removes in production code and in tests. */
export const sizeOf = (changes: LineChanges, config: Config): { production: Size; tests: Size } => {
  const count = (map: ReadonlyMap<string, number[]>, files: readonly string[]): number => files.reduce((sum, file) => sum + (map.get(file)?.length ?? 0), 0);
  const added = splitSources([...changes.added.keys()], config);
  const removed = splitSources([...changes.removed.keys()], config);
  return {
    production: { added: count(changes.added, added.production), removed: count(changes.removed, removed.production) },
    tests: { added: count(changes.added, added.tests), removed: count(changes.removed, removed.tests) },
  };
};

/** The part of istanbul's `coverage-final.json` a file's lines are read from. */
export interface CoverageFile {
  statementMap: Record<string, { start: { line: number } }>;
  s: Record<string, number>;
}
/** `coverage-final.json`: a file by its absolute path. */
export type CoverageReport = Readonly<Record<string, CoverageFile>>;

/** How often each line that a statement starts on was run: the most hits of the statements that start there. */
export const lineHits = (file: CoverageFile): Map<number, number> => {
  const hits = new Map<number, number>();
  for (const [id, statement] of Object.entries(file.statementMap)) {
    hits.set(statement.start.line, Math.max(hits.get(statement.start.line) ?? 0, file.s[id] ?? 0));
  }
  return hits;
};

export interface Covered {
  total: number;
  covered: number;
  pct: number;
}

const covered = (counted: number, ran: number): Covered => ({ total: counted, covered: ran, pct: counted === 0 ? 100 : Math.round((ran / counted) * 10_000) / 100 });

/**
 * The share of the lines of the given files that the tests ran, as istanbul counts lines: a line counts when a
 * statement starts on it. A file the report does not know has no line to count.
 */
export const lineCoverageOf = (files: readonly string[], coverage: CoverageReport, root: string): Covered => {
  let total = 0;
  let ran = 0;
  for (const file of files) {
    const known = coverage[`${root}/${file}`];
    if (known === undefined) continue;
    for (const hits of lineHits(known).values()) {
      total += 1;
      if (hits > 0) ran += 1;
    }
  }
  return covered(total, ran);
};

export interface ChangedFileCoverage {
  file: string;
  /** Changed lines a statement starts on. */
  changed: number;
  covered: number;
  /** The changed lines no test ran. */
  uncovered: number[];
}

export interface ChangedCoverage {
  lines: Covered;
  files: ChangedFileCoverage[];
}

/**
 * The share of the changed production lines the tests ran. Only a line a statement starts on counts: a comment, a blank
 * line and a type are not code a test could run. A test file, a declaration file and a file of another kind are left out.
 */
export const changedCoverageOf = (added: ReadonlyMap<string, number[]>, coverage: CoverageReport, root: string, config: Config): ChangedCoverage => {
  const files: ChangedFileCoverage[] = [];
  for (const file of splitSources([...added.keys()], config).production) {
    const known = coverage[`${root}/${file}`];
    const hits = known === undefined ? new Map<number, number>() : lineHits(known);
    const counted = (added.get(file) ?? []).filter((line) => hits.has(line));
    if (counted.length === 0) continue;
    const uncovered = counted.filter((line) => (hits.get(line) ?? 0) === 0);
    files.push({ file, changed: counted.length, covered: counted.length - uncovered.length, uncovered });
  }
  const total = files.reduce((sum, entry) => sum + entry.changed, 0);
  return { lines: covered(total, files.reduce((sum, entry) => sum + entry.covered, 0)), files };
};
