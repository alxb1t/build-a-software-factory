import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type FunctionMetrics, type FunctionScan, joinReports, type Report, scanFunctions } from "../functions.js";
import { SHAPE_RULE } from "../lint.js";
import { type Scratch, scratch } from "./scratch.js";

let tree: Scratch;
beforeEach(() => {
  tree = scratch();
});
afterEach(() => {
  tree.remove();
});

const FILE = "src/a/sample.ts";
/**
 * Scans one file with the given text; the lines are joined, with a newline at the end. Every scan here must join whole:
 * each function with its name and one cyclomatic complexity.
 */
const scanOf = async (lines: string[]): Promise<FunctionScan> => {
  tree.write(FILE, `${lines.join("\n")}\n`);
  const scan = await scanFunctions([FILE], tree.root);
  expect(scan.misjoined).toBe(0);
  return scan;
};
const byName = (scan: FunctionScan, name: string): FunctionMetrics => {
  const found = scan.functions.filter((fn) => fn.name === name);
  if (found.length !== 1) throw new Error(`${found.length} functions are named ${name}: ${scan.functions.map((fn) => fn.name).join(", ")}`);
  return found[0]!;
};
const names = (scan: FunctionScan): string[] => scan.functions.map((fn) => fn.name);

describe("scanFunctions: one function", () => {
  it("measures its place, length, both complexities, depth and parameters", async () => {
    const scan = await scanOf([
      "// header comment", //                                  1
      'import { other } from "./other.js";', //                2
      "", //                                                    3
      "/** Doc. */", //                                         4
      "export function plain(a: number, b: number): number {", // 5
      "  // a comment line", //                                 6
      "", //                                                    7
      "  if (a > b) {", //                                      8
      "    return a;", //                                       9
      "  }", //                                                10
      "  return other(b);", //                                 11
      "}", //                                                  12
    ]);
    expect(scan.functions).toEqual([
      {
        file: FILE,
        name: "plain",
        line: 5,
        endLine: 12,
        // Lines 5 to 12 without the comment and the blank line.
        length: 6,
        // One `if`, not nested.
        cognitive: 1,
        cognitiveTotal: 1,
        // One path, and one more for the `if`.
        cyclomatic: 2,
        depth: 1,
        params: 2,
        nested: false,
      },
    ]);
    expect(scan.files).toEqual([{ file: FILE, lines: 12, codeLines: 7, functions: 1, cognitive: 1, explicitAny: 0 }]);
    expect(scan.parseErrors).toEqual([]);
    expect(scan.outsideFunctions).toBe(0);
  });

  it("gives a function with nothing in it a length of 1, a cyclomatic complexity of 1 and zeros", async () => {
    const scan = await scanOf(["export const nothing = (): void => {};"]);
    expect(scan.functions).toEqual([
      { file: FILE, name: "nothing", line: 1, endLine: 1, length: 1, cognitive: 0, cognitiveTotal: 0, cyclomatic: 1, depth: 0, params: 0, nested: false },
    ]);
  });

  it("counts cognitive complexity by nesting and cyclomatic complexity by branches", async () => {
    const scan = await scanOf([
      "export function walk(items: number[], limit: number): number {", // 1
      "  let found = 0;", //                                              2
      "  for (const item of items) {", //                                 3   cognitive +1
      "    if (item > limit && item % 2 === 0) {", //                     4   cognitive +2 (nested once) +1 (the &&)
      "      while (found < item) {", //                                  5   cognitive +3 (nested twice)
      "        found += 1;", //                                           6
      "      }", //                                                       7
      "    } else {", //                                                  8   cognitive +1
      "      found -= 1;", //                                             9
      "    }", //                                                        10
      "  }", //                                                          11
      "  return found > 0 ? found : 0;", //                              12   cognitive +1
      "}", //                                                            13
    ]);
    const walk = byName(scan, "walk");
    expect(walk.cognitive).toBe(9);
    // One path, then: for, if, &&, while, the conditional.
    expect(walk.cyclomatic).toBe(6);
    expect(walk.depth).toBe(3);
    expect(walk.length).toBe(13);
  });
});

describe("scanFunctions: the name", () => {
  it("is the function's own, or that of the binding, member, property, target or parameter that holds it", async () => {
    const scan = await scanOf([
      "export function declared(): void {}",
      "export const arrow = (): void => {};",
      "export const typed: (a: number) => number = (a) => a * 2;",
      "export const asyncArrow = async (): Promise<void> => {};",
      "const expression = function (): void {};",
      "const outerName = function innerName(): void {};",
      "let later: () => void;",
      "later = () => {};",
      "const box: { run?: () => void } = {};",
      "box.run = () => {};",
      "export function withDefault(fallback = () => 1): number {",
      "  return fallback();",
      "}",
      "export const table = {",
      "  property: () => 1,",
      "  method() {",
      "    return 2;",
      "  },",
      "  get reader() {",
      "    return 3;",
      "  },",
      '  "quoted key": () => 4,',
      "};",
      "export class Thing {",
      "  field = (): number => 5;",
      "  constructor(readonly size: number) {}",
      "  grow(): number {",
      "    return this.size;",
      "  }",
      "  static make(): Thing {",
      "    return new Thing(1);",
      "  }",
      "  #hidden(): void {}",
      '  ["computed" + 1](): void {}',
      "  get value(): number {",
      "    return this.size;",
      "  }",
      "}",
      "export default expression ?? later ?? box ?? outerName;",
    ]);
    expect(names(scan)).toEqual([
      "declared",
      "arrow",
      "typed",
      "asyncArrow",
      "expression",
      "innerName",
      "later",
      "run",
      "withDefault",
      "fallback",
      "property",
      "method",
      "reader",
      "quoted key",
      "field",
      "constructor",
      "grow",
      "make",
      "#hidden",
      '["computed" + 1]',
      "value",
    ]);
  });

  it("is the binding's when the function starts on the line after it", async () => {
    const scan = await scanOf(["export const compose =", "  <A, B, C>(f: (a: A) => B, g: (b: B) => C) =>", "  (a: A): C =>", "    g(f(a));"]);
    expect(names(scan)).toEqual(["compose", "(anonymous)"]);
  });

  it("is (anonymous) for a function handed to a call, returned, chosen by a condition or called at once", async () => {
    const scan = await scanOf([
      "declare const it: (title: string, body: () => void) => void;",
      'it("a title", () => {});',
      "export const curried = (a: number) => (b: number) => a + b;",
      "export const chosen = Math.random() > 0.5 ? () => 1 : () => 2;",
      "(function () {})();",
      "export default function () {}",
    ]);
    expect(names(scan)).toEqual(["(anonymous)", "curried", "(anonymous)", "(anonymous)", "(anonymous)", "(anonymous)", "(anonymous)"]);
  });

  it("does not take a function type or an overload for a function", async () => {
    const scan = await scanOf([
      "export type Handler = (a: number, b: number) => void;",
      "export interface Shape {",
      "  area(scale: number): number;",
      "}",
      "export function pick(a: string): string;",
      "export function pick(a: number): number;",
      "export function pick(a: unknown): unknown {",
      "  return a;",
      "}",
      "export abstract class Base {",
      "  abstract run(): void;",
      "}",
    ]);
    expect(scan.functions.map((fn) => [fn.name, fn.line, fn.params])).toEqual([["pick", 7, 1]]);
  });
});

describe("scanFunctions: the parameters", () => {
  it("counts the function's own, not those of a function type in its signature or its body", async () => {
    const scan = await scanOf([
      "export function run(callback: (a: number, b: number, c: number) => void): void {",
      "  const local: (x: number, y: number) => number = (x, y) => x + y;",
      "  callback(local(1, 2), 2, 3);",
      "}",
      "export const typedArrow = (make: () => (p: string, q: string) => void, n: number, m: number): void => {",
      "  make()(String(n), String(m));",
      "};",
    ]);
    expect(scan.functions.map((fn) => [fn.name, fn.params])).toEqual([
      ["run", 1],
      ["local", 2],
      ["typedArrow", 3],
    ]);
  });

  it("counts a rest parameter, a destructured one and a constructor's properties as one each", async () => {
    const scan = await scanOf([
      "export const rest = (first: number, ...others: number[]): number => first + others.length;",
      "export const destructured = ({ a, b }: { a: number; b: number }, [c]: number[]): number => a + b + (c ?? 0);",
      "export const defaulted = (a = 1, b = 2, c = 3): number => a + b + c;",
      "export class Point {",
      "  constructor(",
      "    private readonly x: number,",
      "    public y: number,",
      "    z: number,",
      "  ) {",
      "    void z;",
      "  }",
      "}",
    ]);
    expect(scan.functions.map((fn) => [fn.name, fn.params])).toEqual([
      ["rest", 2],
      ["destructured", 2],
      ["defaulted", 3],
      ["constructor", 3],
    ]);
  });

  it("counts as the lint rule max-params does: a `this: void` annotation is no parameter, another `this` is one", async () => {
    const scan = await scanOf([
      "export function free(this: void, a: number): number {",
      "  return a;",
      "}",
      "export function bound(this: Window, a: number): number {",
      "  return a;",
      "}",
    ]);
    expect(scan.functions.map((fn) => [fn.name, fn.params])).toEqual([
      ["free", 1],
      ["bound", 2],
    ]);
  });

  it("counts an overloaded function's implementation, once", async () => {
    const scan = await scanOf([
      "export class Reader {",
      "  read(a: string): void;",
      "  read(a: number, b?: number): void;",
      "  read(a: unknown, b?: unknown): void {",
      "    void a;",
      "    void b;",
      "  }",
      "}",
      "declare function declared(a: number, b: number, c: number): void;",
      "export const use = (): void => declared(1, 2, 3);",
    ]);
    expect(scan.functions.map((fn) => [fn.name, fn.params])).toEqual([
      ["read", 2],
      ["use", 0],
    ]);
    expect(scan.outsideFunctions).toBe(0);
  });
});

describe("scanFunctions: functions inside functions", () => {
  const NESTED = [
    "export const outer = (items: number[]): number[] => {", // 1
    "  const inner = (n: number): number => {", //             2
    "    if (n > 0) {", //                                     3   inner: cognitive +1
    "      for (const item of items) {", //                    4   inner: +2
    "        if (item === n) return item;", //                 5   inner: +3
    "      }", //                                              6
    "    }", //                                                7
    "    return 0;", //                                        8
    "  };", //                                                 9
    "  if (items.length === 0) return [];", //                10   outer: +1
    "  return items.map((item) => inner(item));", //          11
    "};", //                                                  12
  ];

  it("counts a function's length with the functions declared in it, and its complexity without them", async () => {
    const scan = await scanOf(NESTED);
    expect(byName(scan, "outer")).toMatchObject({ line: 1, endLine: 12, length: 12, cognitive: 1, cyclomatic: 2, depth: 1, params: 1, nested: false });
    expect(byName(scan, "inner")).toMatchObject({ line: 2, endLine: 9, length: 8, cognitive: 6, cyclomatic: 4, depth: 3, params: 1, nested: true });
    expect(byName(scan, "(anonymous)")).toMatchObject({ line: 11, endLine: 11, length: 1, cognitive: 0, cyclomatic: 1, depth: 0, params: 1, nested: true });
  });

  it("adds up a function's own cognitive complexity and that of every function declared in it", async () => {
    const scan = await scanOf(NESTED);
    expect(byName(scan, "outer").cognitiveTotal).toBe(7);
    expect(byName(scan, "inner").cognitiveTotal).toBe(6);
    // The file's value is the sum of the functions' own, so nothing is counted twice.
    expect(scan.files[0]?.cognitive).toBe(7);
  });

  it("gives each of two functions on one line its own values, however tightly they are written", async () => {
    const scan = await scanOf([
      "export const loose = (a: number, b: number) => (c: number) => (c > a ? b : c);",
      "export const tight=(a:number,b:number)=>(c:number)=>c>a?b:c;",
    ]);
    const rows = scan.functions.map((fn) => [fn.name, fn.params, fn.cyclomatic, fn.cognitive, fn.nested]);
    expect(rows).toEqual([
      ["loose", 2, 1, 0, false],
      ["(anonymous)", 1, 2, 1, true],
      ["tight", 2, 1, 0, false],
      ["(anonymous)", 1, 2, 1, true],
    ]);
  });
});

describe("scanFunctions: classes", () => {
  it("measures a method, an accessor, a constructor and a field that holds a function", async () => {
    const scan = await scanOf([
      "export class Counter {", //                               1
      "  private total = 0;", //                                 2
      "  check = (value: number, low: number): number => {", //  3
      "    if (value > low && value < 10) {", //                 4
      "      return value;", //                                  5
      "    }", //                                                6
      "    return 0;", //                                        7
      "  };", //                                                 8
      "  constructor(private readonly step: number) {}", //      9
      "  add(times: number, twice: boolean): number {", //      10
      "    for (let index = 0; index < times; index += 1) {", // 11
      "      this.total += twice ? this.step * 2 : this.step;", // 12
      "    }", //                                               13
      "    return this.total;", //                              14
      "  }", //                                                 15
      "  get value(): number {", //                             16
      "    return this.total;", //                              17
      "  }", //                                                 18
      "}", //                                                   19
    ]);
    expect(byName(scan, "check")).toMatchObject({ line: 3, endLine: 8, length: 6, cognitive: 2, cyclomatic: 3, depth: 1, params: 2, nested: false });
    expect(byName(scan, "constructor")).toMatchObject({ line: 9, endLine: 9, length: 1, cognitive: 0, cyclomatic: 1, depth: 0, params: 1 });
    expect(byName(scan, "add")).toMatchObject({ line: 10, endLine: 15, length: 6, cognitive: 3, cyclomatic: 3, depth: 1, params: 2, nested: false });
    expect(byName(scan, "value")).toMatchObject({ line: 16, endLine: 18, length: 3, cognitive: 0, cyclomatic: 1, depth: 0, params: 0 });
    expect(scan.functions).toHaveLength(4);
  });

  it("counts a field's initializer apart: its complexity is no function's", async () => {
    const scan = await scanOf([
      "export class Settings {",
      "  size = Math.random() > 0.5 ? 1 : 2;",
      "  run = (flag: boolean): number => (flag ? 1 : 2);",
      "}",
      "export function make(): object {",
      "  return class {",
      "    limit = Math.random() > 0.5 ? 10 : 20;",
      "  };",
      "}",
    ]);
    // The initializers of `size`, `run` and `limit`.
    expect(scan.outsideFunctions).toBe(3);
    expect(byName(scan, "run").cyclomatic).toBe(2);
    // The class in `make` does not hand its field's complexity to the function around it.
    expect(byName(scan, "make").cyclomatic).toBe(1);
  });
});

describe("scanFunctions: the file", () => {
  it("counts the lines, and the lines of code without blank lines and comments", async () => {
    const scan = await scanOf([
      "/**",
      " * A block comment.",
      " */",
      "",
      "export const a = 1; // a trailing comment",
      "",
      "// a line comment",
      "export const b = 2;",
    ]);
    expect(scan.files).toEqual([{ file: FILE, lines: 8, codeLines: 2, functions: 0, cognitive: 0, explicitAny: 0 }]);
  });

  it("counts a file's lines whether or not it ends with a newline, and an empty file as none", async () => {
    tree.write("src/a/ends.ts", "export const a = 1;\nexport const b = 2;\n");
    tree.write("src/a/open.ts", "export const a = 1;\nexport const b = 2;");
    tree.write("src/a/empty.ts", "");
    const scan = await scanFunctions(["src/a/ends.ts", "src/a/open.ts", "src/a/empty.ts"], tree.root);
    expect(scan.files.map((file) => [file.file, file.lines, file.codeLines])).toEqual([
      ["src/a/empty.ts", 0, 0],
      ["src/a/ends.ts", 2, 2],
      ["src/a/open.ts", 2, 2],
    ]);
  });

  it("counts every explicit any, in a function or not", async () => {
    const scan = await scanOf(["export const loose: any = 1;", "export function pass(value: any): any {", "  return value as any;", "}"]);
    expect(scan.files[0]?.explicitAny).toBe(4);
  });

  it("measures a function that switches the lint rules off like any other", async () => {
    const scan = await scanOf([
      "/* eslint-disable */",
      "// eslint-disable-next-line complexity, max-lines-per-function, sonarjs/cognitive-complexity",
      "export function hidden(a: any): number {",
      "  if (a) {",
      "    return 1;",
      "  }",
      "  return 2;",
      "}",
    ]);
    expect(byName(scan, "hidden")).toMatchObject({ length: 6, cognitive: 1, cyclomatic: 2, depth: 1, params: 1 });
    expect(scan.files[0]?.explicitAny).toBe(1);
  });

  it("names a file the parser refuses, and still measures the others", async () => {
    tree.write("src/a/broken.ts", "export const = ;\n");
    tree.write("src/a/fine.ts", "export const fine = (): number => 1;\n");
    const scan = await scanFunctions(["src/a/broken.ts", "src/a/fine.ts"], tree.root);
    expect(scan.parseErrors).toEqual(["src/a/broken.ts"]);
    expect(names(scan)).toEqual(["fine"]);
    expect(scan.files.map((file) => file.file)).toEqual(["src/a/broken.ts", "src/a/fine.ts"]);
  });

  it("lists the files in order and each function under its own file", async () => {
    tree.write("src/b/z.ts", "export const last = (): number => 1;\n");
    tree.write("src/a/a.ts", "export const first = (): number => 1;\nexport const second = (): number => 2;\n");
    const scan = await scanFunctions(["src/b/z.ts", "src/a/a.ts"], tree.root);
    expect(scan.files.map((file) => [file.file, file.functions])).toEqual([
      ["src/a/a.ts", 2],
      ["src/b/z.ts", 1],
    ]);
    expect(scan.functions.filter((fn) => fn.file === "src/a/a.ts").map((fn) => fn.name)).toEqual(["first", "second"]);
  });

  it("reads JSX in a .tsx file, and a type assertion in a .ts file beside it", async () => {
    tree.write(
      "src/a/Card.tsx",
      [
        "export function Card({ title, tags }: { title: string; tags: string[] }) {",
        "  return (",
        "    <div>",
        "      <h2>{title}</h2>",
        "      {tags.length > 0 ? <ul>{tags.map((tag) => <li key={tag}>{tag}</li>)}</ul> : null}",
        "    </div>",
        "  );",
        "}",
      ].join("\n") + "\n",
    );
    tree.write("src/a/cast.ts", "export const cast = (value: unknown): number => <number>value;\n");
    const scan = await scanFunctions(["src/a/Card.tsx", "src/a/cast.ts"], tree.root);
    expect(scan.parseErrors).toEqual([]);
    expect(scan.misjoined).toBe(0);
    expect(byName(scan, "Card")).toMatchObject({ file: "src/a/Card.tsx", line: 1, endLine: 8, length: 8, cognitive: 1, cyclomatic: 2, params: 1 });
    expect(names(scan)).toEqual(["Card", "(anonymous)", "cast"]);
  });

  it("is empty for no files", async () => {
    expect(await scanFunctions([], tree.root)).toEqual({ functions: [], files: [], parseErrors: [], outsideFunctions: 0, misjoined: 0 });
  });
});

describe("scanFunctions: every function is whole", () => {
  it("gives every function of a mixed file a length, a cyclomatic complexity of 1 or more and a total not below its own", async () => {
    const scan = await scanOf([
      "export class Queue<T> {",
      "  private items: T[] = [];",
      "  push = (item: T): void => {",
      "    this.items.push(item);",
      "  };",
      "  drain(each: (item: T) => void): void {",
      "    this.items.forEach((item) => {",
      "      try {",
      "        each(item);",
      "      } catch {",
      "        this.items = this.items.filter((kept) => kept !== item);",
      "      }",
      "    });",
      "  }",
      "}",
      "export async function* pages(load: (page: number) => Promise<string[]>): AsyncGenerator<string> {",
      "  for (let page = 0; ; page += 1) {",
      "    const rows = await load(page);",
      "    if (rows.length === 0) return;",
      "    yield* rows;",
      "  }",
      "}",
      "export const compose =",
      "  <A, B, C>(f: (a: A) => B, g: (b: B) => C) =>",
      "  (a: A): C =>",
      "    g(f(a));",
    ]);
    // push, drain and its two callbacks, pages, compose and the function it returns.
    expect(scan.functions.length).toBe(7);
    for (const fn of scan.functions) {
      expect(fn.length, fn.name).toBeGreaterThanOrEqual(1);
      expect(fn.cyclomatic, fn.name).toBeGreaterThanOrEqual(1);
      expect(fn.cognitiveTotal, fn.name).toBeGreaterThanOrEqual(fn.cognitive);
      expect(fn.endLine, fn.name).toBeGreaterThanOrEqual(fn.line);
    }
  });
});

describe("joinReports", () => {
  const SOURCE = "export const a = (n: number): number => n;\n";
  const report = (ruleId: string, message: string, line: number, column: number, endLine: number, endColumn: number): Report => ({
    ruleId,
    message,
    line,
    column,
    endLine,
    endColumn,
  });
  /** What the rules report of the one function in `SOURCE`: its range, its shape, and its complexity at its arrow. */
  const range = report("max-lines-per-function", "Arrow function has too many lines (1). Maximum allowed is 0.", 1, 18, 1, 42);
  const shape = report(SHAPE_RULE, "1 a", 1, 18, 1, 42);
  const complexity = report("complexity", "Arrow function has a complexity of 1. Maximum allowed is 0.", 1, 38, 1, 40);
  const lines = report("max-lines", "File has too many lines (1). Maximum allowed is 0.", 1, 1, 1, 42);

  it("joins one function's reports into one row", () => {
    const joined = joinReports("src/a/a.ts", SOURCE, [lines, range, shape, complexity]);
    expect(joined.functions).toEqual([
      {
        file: "src/a/a.ts",
        name: "a",
        line: 1,
        endLine: 1,
        length: 1,
        cognitive: 0,
        cognitiveTotal: 0,
        cyclomatic: 1,
        depth: 0,
        params: 1,
        nested: false,
      },
    ]);
    expect(joined.file).toEqual({ file: "src/a/a.ts", lines: 1, codeLines: 1, functions: 1, cognitive: 0, explicitAny: 0 });
    expect(joined).toMatchObject({ outsideFunctions: 0, misjoined: 0 });
  });

  it("reads a name with spaces in it whole", () => {
    const joined = joinReports("a.ts", SOURCE, [range, report(SHAPE_RULE, "12 quoted name with (3) in it", 1, 18, 1, 42), complexity]);
    expect(joined.functions[0]).toMatchObject({ name: "quoted name with (3) in it", params: 12, length: 1 });
  });

  it("says so when a function got no cyclomatic complexity", () => {
    expect(joinReports("a.ts", SOURCE, [range, shape]).misjoined).toBe(1);
  });

  it("says so when a function got two", () => {
    const second = report("complexity", "Arrow function has a complexity of 7. Maximum allowed is 0.", 1, 38, 1, 40);
    expect(joinReports("a.ts", SOURCE, [range, shape, complexity, second]).misjoined).toBe(1);
  });

  it("says so when a function got two cognitive complexities, or no name", () => {
    const cognitive = report(
      "sonarjs/cognitive-complexity",
      "Refactor this function to reduce its Cognitive Complexity from 3 to the 0 allowed.",
      1,
      38,
      1,
      40,
    );
    expect(joinReports("a.ts", SOURCE, [range, shape, complexity, cognitive]).misjoined).toBe(0);
    expect(joinReports("a.ts", SOURCE, [range, shape, complexity, cognitive, cognitive]).misjoined).toBe(1);
    expect(joinReports("a.ts", SOURCE, [range, complexity]).misjoined).toBe(1);
    expect(joinReports("a.ts", SOURCE, [range, complexity]).functions[0]?.name).toBe("(anonymous)");
  });

  it("counts a value reported where no function is, and gives it to none", () => {
    const stray = report("complexity", "Function has a complexity of 9. Maximum allowed is 0.", 5, 1, 5, 9);
    const deep = report("max-depth", "Blocks are nested too deeply (2). Maximum allowed is 0.", 7, 1, 9, 2);
    const joined = joinReports("a.ts", SOURCE, [range, shape, complexity, stray, deep]);
    expect(joined.outsideFunctions).toBe(2);
    expect(joined.functions[0]).toMatchObject({ cyclomatic: 1, depth: 0 });
    expect(joined.misjoined).toBe(0);
  });

  it("is empty for a file with no reports", () => {
    expect(joinReports("a.ts", "", [])).toEqual({
      functions: [],
      file: { file: "a.ts", lines: 0, codeLines: 0, functions: 0, cognitive: 0, explicitAny: 0 },
      outsideFunctions: 0,
      misjoined: 0,
    });
  });
});
