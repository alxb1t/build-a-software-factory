import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";

import type { CoverageReport } from "./changed-lines.js";
import type { Config } from "./config.js";
import { ensureDir } from "./repo.js";

export interface SuiteRun {
  tests: number;
  failed: number;
  skipped: number;
  todo: number;
  /** The run's wall-clock time with coverage on, to a tenth of a second. Noisy: a few tenths either way mean nothing. */
  seconds: number;
  /** vitest's `coverage-final.json`: each file's statements and how often each ran. */
  coverage: CoverageReport;
}

/** The part of vitest's JSON report the block reads. */
export interface VitestReport {
  numTotalTests: number;
  numFailedTests: number;
  numPendingTests: number;
  numTodoTests: number;
}

/**
 * Runs the tests of the tree at `root` once, with the vitest of the folder the config names, from that folder, with
 * v8 coverage over the measured folders, and reads its two reports from `out`. A failing test does not stop the
 * reports: the run says how many failed. Null, and the reason told to `log`, when the config names no vitest or the
 * run left no report.
 */
export const runSuite = (root: string, config: Config, out: string, log: (line: string) => void = () => {}): SuiteRun | null => {
  if (config.vitest === undefined) return null;
  const cwd = join(root, config.vitest);
  const vitest = join(cwd, "node_modules", ".bin", "vitest");
  if (!existsSync(vitest)) {
    log(`no coverage: ${relative(root, vitest)} is missing (install the dependencies of ${config.vitest})`);
    return null;
  }
  const coverageDir = join(out, "coverage");
  const report = join(out, "vitest.json");
  rmSync(coverageDir, { recursive: true, force: true });
  rmSync(report, { force: true });
  ensureDir(out);
  const started = Date.now();
  // Every file of the measured folders is in the report, a file no test loads with no statement run.
  const include = config.code.flatMap((folder) => config.extensions.map((extension) => `--coverage.include=${relative(cwd, join(root, folder))}/**/*${extension}`));
  const run = spawnSync(
    vitest,
    [
      "run",
      "--coverage",
      "--coverage.provider=v8",
      "--coverage.reportOnFailure",
      "--coverage.reporter=json",
      `--coverage.reportsDirectory=${coverageDir}`,
      ...include,
      "--reporter=json",
      `--outputFile=${report}`,
    ],
    { cwd, stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", maxBuffer: 512 * 1024 * 1024 },
  );
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  const finalJson = join(coverageDir, "coverage-final.json");
  if (!existsSync(finalJson) || !existsSync(report)) {
    const said = (run.error?.message ?? run.stderr ?? "").trim().split("\n").slice(0, 8).join(" | ");
    log(`no coverage: the test run left no report (vitest exited ${run.status ?? run.signal}${said === "" ? "" : `, and said ${said}`})`);
    return null;
  }
  const counts = JSON.parse(readFileSync(report, "utf8")) as VitestReport;
  return {
    tests: counts.numTotalTests,
    failed: counts.numFailedTests,
    skipped: counts.numPendingTests,
    todo: counts.numTodoTests,
    seconds,
    coverage: JSON.parse(readFileSync(finalJson, "utf8")) as CoverageReport,
  };
};
