import type { Config } from "./config.js";
import { type Coupling, scanCoupling } from "./coupling.js";
import { type Duplication, scanDuplication } from "./duplication.js";
import { type FileMetrics, type FunctionMetrics, type FunctionScan, scanFunctions } from "./functions.js";
import { sourceFiles } from "./repo.js";
import { scanSuppressions, type Suppressions } from "./suppressions.js";

/** The lines the counts "over the limit" are drawn at. They gate nothing; cognitive 15 is SonarJS's own default. */
export const LIMITS = { functionLength: 150, fileLength: 800, cognitive: 15, cyclomatic: 20 } as const;

/** The totals of one set of files, production code or tests. */
export interface Totals {
  files: number;
  /** Lines of code: blank lines and comments are skipped. */
  codeLines: number;
  functions: number;
  longestFunction: number;
  functionsOverLength: number;
  highestCognitive: number;
  functionsOverCognitive: number;
  functionsOverCyclomatic: number;
  filesOverLength: number;
  duplication: Duplication;
  suppressions: number;
  explicitAny: number;
}

/** What reading one tree gives: the totals of both sets, and the functions and files of its production code. */
export interface Measured {
  production: Totals;
  tests: Totals;
  functions: FunctionMetrics[];
  files: FileMetrics[];
  /** Files the parser refused: their functions are missing. Empty in a measure that is to be trusted. */
  parseErrors: string[];
  /** The production imports; undefined when the config names no tsconfig, null when dependency-cruiser failed. */
  coupling: Coupling | null | undefined;
  /** Why a measure is missing, a line each. */
  notes: string[];
}

const sum = <T>(items: readonly T[], value: (item: T) => number): number => items.reduce((total, item) => total + value(item), 0);
const max = (values: readonly number[]): number => values.reduce((highest, value) => Math.max(highest, value), 0);

/** One set's totals, from its scans. */
export const totalsOf = (scan: FunctionScan, duplication: Duplication, suppressions: Suppressions): Totals => ({
  files: scan.files.length,
  codeLines: sum(scan.files, (file) => file.codeLines),
  functions: scan.functions.length,
  longestFunction: max(scan.functions.map((fn) => fn.length)),
  functionsOverLength: scan.functions.filter((fn) => fn.length > LIMITS.functionLength).length,
  highestCognitive: max(scan.functions.map((fn) => fn.cognitive)),
  functionsOverCognitive: scan.functions.filter((fn) => fn.cognitive > LIMITS.cognitive).length,
  functionsOverCyclomatic: scan.functions.filter((fn) => fn.cyclomatic > LIMITS.cyclomatic).length,
  filesOverLength: scan.files.filter((file) => file.codeLines > LIMITS.fileLength).length,
  duplication,
  suppressions: suppressions.total,
  explicitAny: sum(scan.files, (file) => file.explicitAny),
});

/** Every metric that needs no test run, of the working tree at `root`; the tools' reports go to `out`. */
export const measureTree = async (root: string, config: Config, out: string, log: (line: string) => void = () => {}): Promise<Measured> => {
  const step = async <T>(label: string, run: () => T | Promise<T>): Promise<T> => {
    const started = Date.now();
    const result = await run();
    log(`${label}: ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return result;
  };
  const files = sourceFiles(root, config);
  const production = await step("functions, production", () => scanFunctions(files.production, root));
  const tests = await step("functions, tests", () => scanFunctions(files.tests, root));
  const duplication = await step("duplication", () => ({
    production: scanDuplication("production", files.production, root, out),
    tests: scanDuplication("tests", files.tests, root, out),
  }));
  const notes: string[] = [];
  let coupling: Coupling | null | undefined;
  if (config.tsconfig !== undefined) {
    coupling = await step("coupling", () => {
      try {
        return scanCoupling(root, config, files.production);
      } catch (error) {
        notes.push(`no coupling: ${(error as Error).message}`);
        return null;
      }
    });
  }
  return {
    production: totalsOf(production, duplication.production, scanSuppressions(files.production, root)),
    tests: totalsOf(tests, duplication.tests, scanSuppressions(files.tests, root)),
    functions: production.functions,
    files: production.files,
    parseErrors: [...production.parseErrors, ...tests.parseErrors],
    coupling,
    notes,
  };
};
