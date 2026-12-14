import { readFileSync } from "node:fs";
import { extname, relative } from "node:path";

import { ESLint, type Linter } from "eslint";

import { ANONYMOUS, lintConfig, readShape, SHAPE_RULE } from "./lint.js";

/**
 * One function as the lint rules measured it. `length` holds the functions declared inside it; `cognitive` and
 * `cyclomatic` are the function's own, what its inner functions hold is counted in them, so the values of a file add
 * up without counting anything twice. `cognitiveTotal` is ours: the function's own value plus that of every function
 * declared inside it.
 */
export interface FunctionMetrics {
  file: string;
  name: string;
  line: number;
  endLine: number;
  /** Lines of code: blank lines and comments are skipped. */
  length: number;
  cognitive: number;
  cognitiveTotal: number;
  cyclomatic: number;
  depth: number;
  params: number;
  /** Declared inside another function. */
  nested: boolean;
}

export interface FileMetrics {
  file: string;
  lines: number;
  /** Lines of code: blank lines and comments are skipped. */
  codeLines: number;
  functions: number;
  /** The sum of its functions' cognitive complexity. */
  cognitive: number;
  explicitAny: number;
}

export interface FunctionScan {
  functions: FunctionMetrics[];
  files: FileMetrics[];
  /** Files the parser refused; their functions are missing from the scan. */
  parseErrors: string[];
  /** Values a rule reported outside every function (a class field's initializer, a static block). */
  outsideFunctions: number;
  /**
   * Functions whose reports did not join one to one: no name, no cyclomatic complexity, or two of a value. None,
   * unless a lint rule changes where it reports; the values of such a function are not to be trusted.
   */
  misjoined: number;
}

/** One report of a lint rule: what `ESLint.lintFiles` gives for each, as far as the join reads it. */
export type Report = Pick<Linter.LintMessage, "ruleId" | "message" | "line" | "column" | "endLine" | "endColumn">;

interface Position {
  line: number;
  column: number;
}

interface Measured extends FunctionMetrics {
  start: Position;
  end: Position;
  named: boolean;
  cyclomaticReports: number;
  cognitiveReports: number;
}

const number = (message: string, pattern: RegExp): number => Number(pattern.exec(message)?.[1] ?? 0);
/** The count a rule ends its message with: "... has too many lines (12). Maximum allowed is 0." */
const counted = (message: string): number => number(message, /\((\d+)\)\. Maximum allowed/u);
const notAfter = (a: Position, b: Position): boolean => a.line < b.line || (a.line === b.line && a.column <= b.column);
const contains = (fn: Measured, at: Position): boolean => notAfter(fn.start, at) && notAfter(at, fn.end);
const span = (fn: Measured): number => (fn.end.line - fn.start.line) * 100_000 + (fn.end.column - fn.start.column);
const place = (at: Position): string => `${at.line}:${at.column}`;

/**
 * Joins one file's reports into one row a function. `max-lines-per-function` reports a function's whole range and the
 * shape rule its name and its parameters at the same place; the other rules report at its head or inside it, and are
 * given to the innermost function that holds the place. A value reported outside every function (a class field's
 * initializer, a block at the top of a module) is counted and left out.
 */
export const joinReports = (
  file: string,
  source: string,
  reports: readonly Report[],
): { functions: FunctionMetrics[]; file: FileMetrics; outsideFunctions: number; misjoined: number } => {
  const sourceLines = source.split("\n");
  const shapes = new Map(reports.filter((report) => report.ruleId === SHAPE_RULE).map((report) => [place(report), readShape(report.message)] as const));
  const measured: Measured[] = reports
    .filter((report) => report.ruleId === "max-lines-per-function")
    .map((report) => {
      const shape = shapes.get(place(report));
      return {
        file,
        name: shape?.name ?? ANONYMOUS,
        line: report.line,
        endLine: report.endLine ?? report.line,
        length: counted(report.message),
        cognitive: 0,
        cognitiveTotal: 0,
        cyclomatic: 0,
        depth: 0,
        params: shape?.params ?? 0,
        nested: false,
        start: { line: report.line, column: report.column },
        end: { line: report.endLine ?? report.line, column: report.endColumn ?? report.column },
        named: shape !== undefined,
        cyclomaticReports: 0,
        cognitiveReports: 0,
      };
    });
  const innermost = (at: Position, except?: Measured): Measured | undefined =>
    measured.filter((fn) => fn !== except && contains(fn, at)).sort((a, b) => span(a) - span(b))[0];
  for (const fn of measured) fn.nested = innermost(fn.start, fn) !== undefined;

  let codeLines = 0;
  let explicitAny = 0;
  let outsideFunctions = 0;
  for (const report of reports) {
    const start = { line: report.line, column: report.column };
    const end = { line: report.endLine ?? report.line, column: report.endColumn ?? report.column };
    switch (report.ruleId) {
      case "max-lines":
        codeLines = counted(report.message);
        break;
      case "@typescript-eslint/no-explicit-any":
        explicitAny += 1;
        break;
      case "complexity":
      case "sonarjs/cognitive-complexity": {
        // A class field's initializer and a static block have a complexity of their own, which is no function's.
        if (/^Class (field initializer|static block)/u.test(report.message)) {
          outsideFunctions += 1;
          break;
        }
        // Reported at the function's head. An arrow function's head is its arrow, inside it and before its body. Any
        // other head starts at the name or the key, which for a method is before the function's own range, and ends
        // at the parameters, inside it.
        const atArrow = end.line === start.line && (sourceLines[start.line - 1] ?? "").slice(start.column - 1, end.column - 1) === "=>";
        const fn = innermost(atArrow ? start : end);
        if (fn === undefined) {
          outsideFunctions += 1;
        } else if (report.ruleId === "complexity") {
          fn.cyclomatic = number(report.message, /complexity of (\d+)/u);
          fn.cyclomaticReports += 1;
        } else {
          fn.cognitive = number(report.message, /from (\d+) to/u);
          fn.cognitiveReports += 1;
        }
        break;
      }
      case "max-depth": {
        const fn = innermost(start);
        if (fn === undefined) outsideFunctions += 1;
        else fn.depth = Math.max(fn.depth, counted(report.message));
        break;
      }
      default:
        break;
    }
  }

  for (const fn of measured) {
    fn.cognitiveTotal = measured.filter((inner) => contains(fn, inner.start) && contains(fn, inner.end)).reduce((sum, inner) => sum + inner.cognitive, 0);
  }
  // Every function has a name report and one cyclomatic complexity (it is 1 at least); a cognitive complexity of 0 is not reported.
  const misjoined = measured.filter((fn) => !fn.named || fn.cyclomaticReports !== 1 || fn.cognitiveReports > 1).length;
  const functions = measured.map(({ start: _start, end: _end, named: _named, cyclomaticReports: _cyclomatic, cognitiveReports: _cognitive, ...fn }) => fn);
  return {
    functions,
    file: {
      file,
      lines: source === "" ? 0 : sourceLines.length - (source.endsWith("\n") ? 1 : 0),
      codeLines,
      functions: functions.length,
      cognitive: functions.reduce((sum, fn) => sum + fn.cognitive, 0),
      explicitAny,
    },
    outsideFunctions,
    misjoined,
  };
};

/**
 * Runs the metrics' lint config on the files (every threshold 0, so each rule reports each function with its value)
 * and joins each file's reports. `root` is the tree the files are read from.
 */
export const scanFunctions = async (files: readonly string[], root: string): Promise<FunctionScan> => {
  const scan: FunctionScan = { functions: [], files: [], parseErrors: [], outsideFunctions: 0, misjoined: 0 };
  // ESLint refuses an empty list of files.
  if (files.length === 0) return scan;
  const eslint = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: lintConfig([...new Set(files.map((file) => extname(file)))]), warnIgnored: false });
  for (const result of await eslint.lintFiles([...files])) {
    const file = relative(root, result.filePath);
    if (result.messages.some((message) => message.fatal === true)) scan.parseErrors.push(file);
    const joined = joinReports(file, readFileSync(result.filePath, "utf8"), result.messages);
    scan.functions.push(...joined.functions);
    scan.files.push(joined.file);
    scan.outsideFunctions += joined.outsideFunctions;
    scan.misjoined += joined.misjoined;
  }
  scan.files.sort((a, b) => a.file.localeCompare(b.file));
  return scan;
};
