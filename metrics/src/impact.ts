import type { ChangedCoverage, Covered, LineChanges, Size } from "./changed-lines.js";
import { type Config, splitSources } from "./config.js";
import type { FileMetrics, FunctionMetrics } from "./functions.js";
import { LIMITS, type Totals } from "./static.js";

/** The most functions or files the block lists; the rest are counted. */
const LISTED = 20;

/** What one tree holds of its production functions and files. */
export interface Tree {
  functions: FunctionMetrics[];
  files: FileMetrics[];
}

export interface FunctionValues {
  length: number;
  cognitive: number;
  cyclomatic: number;
}
export interface FileValues {
  codeLines: number;
  functions: number;
  cognitive: number;
}

export interface TouchedFunction {
  /** The file at head, or at base for a function that is deleted with its file. */
  file: string;
  name: string;
  before: FunctionValues | null;
  after: FunctionValues | null;
}
export interface TouchedFile {
  file: string;
  before: FileValues | null;
  after: FileValues | null;
}
export interface Touched {
  functions: TouchedFunction[];
  files: TouchedFile[];
}

const valuesOfFunction = (item: FunctionMetrics | undefined): FunctionValues | null =>
  item === undefined ? null : { length: item.length, cognitive: item.cognitive, cyclomatic: item.cyclomatic };
const valuesOfFile = (item: FileMetrics | undefined): FileValues | null =>
  item === undefined ? null : { codeLines: item.codeLines, functions: item.functions, cognitive: item.cognitive };

/** The function with the fewest lines that holds the line: a line in a nested function is not also in the one around it. */
const innermost = (functions: readonly FunctionMetrics[], line: number): FunctionMetrics | undefined =>
  functions.reduce<FunctionMetrics | undefined>(
    (best, item) => (item.line <= line && line <= item.endLine && (best === undefined || item.endLine - item.line < best.endLine - best.line) ? item : best),
    undefined,
  );

interface Keyed {
  keys: Map<string, FunctionMetrics>;
  byFunction: Map<FunctionMetrics, string>;
}

/** A function by its file (as head names it), its name and its place among the functions of that name in the file. */
const keyed = (functions: readonly FunctionMetrics[], fileAtHead: (file: string) => string): Keyed => {
  const seen = new Map<string, number>();
  const keys = new Map<string, FunctionMetrics>();
  const byFunction = new Map<FunctionMetrics, string>();
  for (const item of [...functions].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    const where = `${fileAtHead(item.file)}\0${item.name}`;
    const place = seen.get(where) ?? 0;
    seen.set(where, place + 1);
    keys.set(`${where}\0${place}`, item);
    byFunction.set(item, `${where}\0${place}`);
  }
  return { keys, byFunction };
};

/**
 * The production functions and files a change touched, with their values at base and at head. A line added to a
 * function, or removed from it, touches it; a function is paired with its earlier self by file (through a rename),
 * name and place among the functions of that name. Test files are left out. The longest comes first.
 */
export const touchedOf = (changes: LineChanges, base: Tree, head: Tree, config: Config): Touched => {
  const renamedTo = new Map([...changes.renamedFrom].map(([to, from]) => [from, to]));
  const atHead = (file: string): string => renamedTo.get(file) ?? file;
  const atBase = (file: string): string => changes.renamedFrom.get(file) ?? file;
  const production = new Set(splitSources([...changes.added.keys(), ...changes.removed.keys()].map(atHead), config).production);

  const headKeys = keyed(head.functions, (file) => file);
  const baseKeys = keyed(base.functions, atHead);
  const touchedKeys = new Set<string>();
  const mark = ({ byFunction }: Keyed, item: FunctionMetrics): void => {
    const key = byFunction.get(item);
    if (key !== undefined) touchedKeys.add(key);
  };
  for (const file of production) {
    const inHead = head.functions.filter((item) => item.file === file);
    for (const line of changes.added.get(file) ?? []) {
      const found = innermost(inHead, line);
      if (found !== undefined) mark(headKeys, found);
    }
    const oldFile = atBase(file);
    const inBase = base.functions.filter((item) => item.file === oldFile);
    for (const line of changes.removed.get(oldFile) ?? []) {
      const found = innermost(inBase, line);
      if (found !== undefined) mark(baseKeys, found);
    }
  }
  const functions: TouchedFunction[] = [...touchedKeys].map((key) => {
    const after = headKeys.keys.get(key);
    const before = baseKeys.keys.get(key);
    return {
      file: after?.file ?? atHead(before?.file ?? ""),
      name: (after ?? before)?.name ?? "",
      before: valuesOfFunction(before),
      after: valuesOfFunction(after),
    };
  });
  functions.sort(
    (a, b) =>
      (b.after?.length ?? 0) - (a.after?.length ?? 0) ||
      (b.before?.length ?? 0) - (a.before?.length ?? 0) ||
      a.file.localeCompare(b.file) ||
      a.name.localeCompare(b.name),
  );

  const files: TouchedFile[] = [...production].map((file) => ({
    file,
    before: valuesOfFile(base.files.find((item) => item.file === atBase(file))),
    after: valuesOfFile(head.files.find((item) => item.file === file)),
  }));
  files.sort((a, b) => (b.after?.codeLines ?? 0) - (a.after?.codeLines ?? 0) || a.file.localeCompare(b.file));
  return { functions, files };
};

/** The whole project on one side: the totals of both sets, and what its test run gave, when it had one. */
export interface Side {
  production: Totals;
  tests: Totals;
  /** The line coverage of production code. */
  coverage: Covered | null;
  suite: { tests: number; failed: number } | null;
}

export interface Row {
  label: string;
  base: number | null;
  head: number | null;
  /** Head less base, to two places; null when either side was not measured. */
  difference: number | null;
  unit: "" | "%";
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Each total of the whole project at base and at head. */
export const rowsOf = (base: Side, head: Side): Row[] => {
  const row = (label: string, value: (side: Side) => number | null | undefined, unit: Row["unit"] = ""): Row => {
    const before = value(base) ?? null;
    const after = value(head) ?? null;
    return { label, base: before, head: after, difference: before === null || after === null ? null : round(after - before), unit };
  };
  return [
    row("Production lines of code", (side) => side.production.codeLines),
    row("Production files", (side) => side.production.files),
    row("Production functions", (side) => side.production.functions),
    row("Longest function (lines)", (side) => side.production.longestFunction),
    row(`Functions over ${LIMITS.functionLength} lines`, (side) => side.production.functionsOverLength),
    row("Highest cognitive complexity", (side) => side.production.highestCognitive),
    row(`Functions over cognitive complexity ${LIMITS.cognitive}`, (side) => side.production.functionsOverCognitive),
    row(`Functions over cyclomatic complexity ${LIMITS.cyclomatic}`, (side) => side.production.functionsOverCyclomatic),
    row(`Files over ${LIMITS.fileLength} lines`, (side) => side.production.filesOverLength),
    row("Duplicated production lines", (side) => side.production.duplication.percentage, "%"),
    row("Clones in production code", (side) => side.production.duplication.clones),
    row("Suppression comments in production code", (side) => side.production.suppressions),
    row("Explicit `any` in production code", (side) => side.production.explicitAny),
    row("Line coverage of production code", (side) => side.coverage?.pct, "%"),
    row("Test files", (side) => side.tests.files),
    row("Test lines of code", (side) => side.tests.codeLines),
    row("Test lines for each production line", (side) => (side.production.codeLines === 0 ? 0 : round(side.tests.codeLines / side.production.codeLines))),
    row("Duplicated test lines", (side) => side.tests.duplication.percentage, "%"),
    row("Suppression comments in tests", (side) => side.tests.suppressions),
    row("Explicit `any` in tests", (side) => side.tests.explicitAny),
    row("Tests", (side) => side.suite?.tests),
    row("Failing tests", (side) => side.suite?.failed),
  ];
};

const shown = (value: number | null, unit: Row["unit"]): string => (value === null ? "n/a" : `${value}${unit}`);
const signed = (value: number | null, unit: Row["unit"]): string => (value === null ? "" : `${value > 0 ? "+" : ""}${value}${unit}`);
/** A value before and after: one number when it did not move, "new" or "removed" when one side has none. */
const moved = (before: number | undefined, after: number | undefined): string => {
  if (before === undefined) return `${after ?? ""} (new)`;
  if (after === undefined) return `${before} → removed`;
  return before === after ? String(after) : `${before} → ${after}`;
};
const same = <T extends object>(before: T | null, after: T | null): boolean => before !== null && after !== null && JSON.stringify(before) === JSON.stringify(after);
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
/** Line numbers in order as runs: 1-4, 9, 12-13. */
export const runsOf = (lines: readonly number[]): string => {
  const runs: [number, number][] = [];
  for (const line of lines) {
    const last = runs.at(-1);
    if (last !== undefined && line === last[1] + 1) last[1] = line;
    else runs.push([line, line]);
  }
  return runs.map(([from, to]) => (from === to ? String(from) : `${from}-${to}`)).join(", ");
};

export interface BlockInput {
  base: string;
  head: string;
  defaultBranch: string;
  /** The measured folders held uncommitted changes, which were measured with the head. */
  dirty: boolean;
  size: { production: Size; tests: Size };
  /** Null when the tests were not run. */
  changedCoverage: ChangedCoverage | null;
  sides: { base: Side; head: Side };
  touched: Touched;
}

/** The lead: the few numbers a listener reads at a glance. */
const leadOf = ({ size, changedCoverage, sides, touched }: BlockInput): string[] => {
  const lines: string[] = [];
  if (changedCoverage === null) lines.push("- **Changed lines covered by tests:** not measured (no test run)");
  else if (size.production.added === 0) lines.push("- **Changed lines covered by tests:** none to cover (no production line added or changed)");
  else if (changedCoverage.lines.total === 0) lines.push("- **Changed lines covered by tests:** none to cover (no changed production line holds a statement)");
  else {
    const { total, covered, pct } = changedCoverage.lines;
    lines.push(`- **Changed lines covered by tests: ${pct}%** (${covered} of ${plural(total, "line")})`);
    const missed = changedCoverage.files.filter((file) => file.uncovered.length > 0);
    for (const file of missed.slice(0, 5)) lines.push(`  - not run by a test: \`${file.file}\` line${file.uncovered.length === 1 ? "" : "s"} ${runsOf(file.uncovered)}`);
    if (missed.length > 5) lines.push(`  - and ${plural(missed.length - 5, "more file")}`);
  }
  if (touched.functions.length === 0) lines.push("- **Complexity of the functions touched:** no function touched");
  else {
    const before = touched.functions.reduce((sum, item) => sum + (item.before?.cognitive ?? 0), 0);
    const after = touched.functions.reduce((sum, item) => sum + (item.after?.cognitive ?? 0), 0);
    lines.push(`- **Complexity of the functions touched: ${before} → ${after}** (cognitive complexity, summed over ${plural(touched.functions.length, "function")})`);
  }
  const duplication = { before: sides.base.production.duplication.percentage, after: sides.head.production.duplication.percentage };
  lines.push(
    duplication.before === duplication.after
      ? `- **Duplicated production lines: ${duplication.after}%**, unchanged`
      : `- **Duplicated production lines: ${duplication.before}% → ${duplication.after}%**`,
  );
  lines.push(
    `- **Size: +${size.production.added} -${size.production.removed} production lines, +${size.tests.added} -${size.tests.removed} test lines**`,
  );
  return lines;
};

/** The block for a pull request's description, as markdown. */
export const renderBlock = (input: BlockInput): string => {
  const { base, head, defaultBranch, dirty, sides, touched } = input;
  const rows = rowsOf(sides.base, sides.head).filter((row) => row.base !== row.head);
  const lines = [
    "### Change impact",
    "",
    `Head \`${head.slice(0, 7)}\`${dirty ? " with uncommitted changes" : ""} against \`${base.slice(0, 7)}\`, its merge base with \`${defaultBranch}\`. Nothing here is a gate.`,
    "",
    ...leadOf(input),
    "",
    "#### The whole project",
    "",
  ];
  if (rows.length === 0) lines.push("No total moved.");
  else {
    lines.push(
      "| metric | before | after | difference |",
      "|---|---:|---:|---:|",
      ...rows.map((row) => `| ${row.label} | ${shown(row.base, row.unit)} | ${shown(row.head, row.unit)} | ${signed(row.difference, row.unit)} |`),
    );
  }
  lines.push("", "#### What the change touched", "");
  if (touched.functions.length === 0 && touched.files.length === 0) {
    lines.push("The change touches no production function or file.");
    return `${lines.join("\n")}\n`;
  }
  const functions = touched.functions.filter((item) => !same(item.before, item.after));
  const files = touched.files.filter((item) => !same(item.before, item.after));
  const unmoved = [
    ...touched.functions.filter((item) => !functions.includes(item)).map((item) => `\`${item.name}\` in \`${item.file}\``),
    ...touched.files.filter((item) => !files.includes(item)).map((item) => `\`${item.file}\``),
  ];
  if (functions.length + files.length > 0) lines.push("Before → after, lines of code and complexity.", "");
  if (functions.length > 0) {
    lines.push(
      "| function | file | lines | cognitive | cyclomatic |",
      "|---|---|---:|---:|---:|",
      ...functions
        .slice(0, LISTED)
        .map(
          (item) =>
            `| \`${item.name}\` | \`${item.file}\` | ${moved(item.before?.length, item.after?.length)} | ${moved(item.before?.cognitive, item.after?.cognitive)} | ${moved(item.before?.cyclomatic, item.after?.cyclomatic)} |`,
        ),
      "",
    );
    if (functions.length > LISTED) lines.push(`And ${plural(functions.length - LISTED, "more function")}.`, "");
  }
  if (files.length > 0) {
    lines.push(
      "| file | lines of code | functions | cognitive |",
      "|---|---:|---:|---:|",
      ...files
        .slice(0, LISTED)
        .map(
          (item) =>
            `| \`${item.file}\` | ${moved(item.before?.codeLines, item.after?.codeLines)} | ${moved(item.before?.functions, item.after?.functions)} | ${moved(item.before?.cognitive, item.after?.cognitive)} |`,
        ),
      "",
    );
    if (files.length > LISTED) lines.push(`And ${plural(files.length - LISTED, "more file")}.`, "");
  }
  if (unmoved.length > LISTED) unmoved.splice(LISTED, unmoved.length, `${unmoved.length - LISTED} more`);
  if (unmoved.length > 0) lines.push(`Touched, with no number moved: ${unmoved.join(", ")}.`);
  return `${lines.join("\n").trimEnd()}\n`;
};

/** The block when the change touches no measured file: one line. */
export const renderNoChange = (config: Config): string =>
  `**Change impact:** the change touches no ${config.extensions.map((extension) => `\`${extension}\``).join(" or ")} file under ${config.code.map((folder) => `\`${folder}\``).join(", ")}.\n`;
