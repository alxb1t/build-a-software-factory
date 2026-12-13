import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

import type { CodeSet } from "./config.js";
import { bin, ensureDir } from "./repo.js";

export interface Clone {
  lines: number;
  a: string;
  b: string;
}

export interface Duplication {
  /** Lines jscpd read: it skips files too small to hold a clone. */
  lines: number;
  duplicatedLines: number;
  percentage: number;
  clones: number;
  /** The longest clones, each as `file:first-last` on both sides. */
  largest: Clone[];
}

export interface Side {
  name: string;
  start: number;
  end: number;
}

export interface Report {
  statistics: { total: { lines: number; duplicatedLines: number; percentage: number; clones: number } };
  duplicates: { lines: number; firstFile: Side; secondFile: Side }[];
}

/** jscpd's report as the block reads it; a clone's place is `file:first-last`, the file from `root`. */
export const duplicationOf = (report: Report, root: string): Duplication => {
  const place = (side: Side): string => `${isAbsolute(side.name) ? relative(root, side.name) : side.name}:${side.start}-${side.end}`;
  const { lines, duplicatedLines, percentage, clones } = report.statistics.total;
  const largest = report.duplicates
    .map((clone) => ({ lines: clone.lines, a: place(clone.firstFile), b: place(clone.secondFile) }))
    .sort((x, y) => y.lines - x.lines || x.a.localeCompare(y.a) || x.b.localeCompare(y.b))
    .slice(0, 10);
  return { lines, duplicatedLines, percentage: Math.round(percentage * 100) / 100, clones, largest };
};

/**
 * Exact copies among the given files, by jscpd with its defaults (50 tokens and 5 lines at least), each file read in the
 * language of its extension. `root` is the tree
 * the files are read from, `out` the folder its report goes to.
 */
export const scanDuplication = (set: CodeSet, files: readonly string[], root: string, out: string): Duplication => {
  // With no file named, jscpd would read the whole folder it runs in.
  if (files.length === 0) return { lines: 0, duplicatedLines: 0, percentage: 0, clones: 0, largest: [] };
  const output = ensureDir(join(out, `duplication-${set}`));
  execFileSync(bin("jscpd"), [...files, "--absolute", "--reporters", "json", "--output", output, "--silent"], {
    cwd: root,
    stdio: "ignore",
  });
  // jscpd names a file by its real path.
  return duplicationOf(JSON.parse(readFileSync(join(output, "jscpd-report.json"), "utf8")) as Report, realpathSync(root));
};
