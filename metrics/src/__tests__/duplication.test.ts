import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { duplicationOf, type Report, scanDuplication } from "../duplication.js";
import { type Scratch, scratch } from "./scratch.js";

const side = (name: string, start: number, end: number): Report["duplicates"][number]["firstFile"] => ({ name, start, end });
const report = (duplicates: Report["duplicates"], total: Partial<Report["statistics"]["total"]> = {}): Report => ({
  statistics: { total: { lines: 0, duplicatedLines: 0, percentage: 0, clones: duplicates.length, ...total } },
  duplicates,
});

describe("duplicationOf", () => {
  it("takes the totals from jscpd's report, the percentage to two places", () => {
    const found = duplicationOf(report([], { lines: 59_339, duplicatedLines: 631, percentage: 1.0633816, clones: 41 }), "/work/repo");
    expect(found).toEqual({ lines: 59_339, duplicatedLines: 631, percentage: 1.06, clones: 41, largest: [] });
  });

  it("names a clone's two places by the file's path from the root and its first and last line", () => {
    const found = duplicationOf(
      report([{ lines: 12, firstFile: side("/work/repo/src/a/one.ts", 4, 15), secondFile: side("src/a/two.ts", 2, 13) }]),
      "/work/repo",
    );
    expect(found.largest).toEqual([{ lines: 12, a: "src/a/one.ts:4-15", b: "src/a/two.ts:2-13" }]);
  });

  it("keeps the ten longest clones, the longest first, and two of one length in the order of their places", () => {
    const clones = Array.from({ length: 12 }, (_, index) => ({
      lines: index === 11 ? 5 : 5 + index,
      firstFile: side(`/r/f${String(index).padStart(2, "0")}.ts`, 1, 9),
      secondFile: side("/r/other.ts", 1, 9),
    }));
    const found = duplicationOf(report(clones), "/r");
    expect(found.clones).toBe(12);
    expect(found.largest.map((clone) => clone.lines)).toEqual([15, 14, 13, 12, 11, 10, 9, 8, 7, 6]);
    const shortest = duplicationOf(report(clones.slice(0, 1).concat(clones.slice(11))), "/r");
    expect(shortest.largest.map((clone) => clone.a)).toEqual(["f00.ts:1-9", "f11.ts:1-9"]);
  });
});

describe("scanDuplication", () => {
  let tree: Scratch;
  beforeEach(() => {
    tree = scratch();
  });
  afterEach(() => {
    tree.remove();
  });

  /** Twelve lines of code: enough tokens and lines for jscpd to read as a clone when they are written twice. */
  const block = (name: string): string[] => [
    `export const ${name} = (items: number[], limit: number): number[] => {`,
    "  const kept: number[] = [];",
    "  for (const item of items) {",
    "    if (item > limit && item % 2 === 0) {",
    "      kept.push(item * 2);",
    "    } else if (item < 0) {",
    "      kept.push(-item);",
    "    }",
    "  }",
    "  kept.sort((a, b) => a - b);",
    "  return kept.filter((value, index) => kept.indexOf(value) === index);",
    "};",
  ];
  const other = [
    "export interface Shape {",
    "  width: number;",
    "  height: number;",
    "}",
    "export class Painter {",
    "  private readonly shapes = new Map<string, Shape>();",
    "  add(name: string, shape: Shape): void {",
    "    this.shapes.set(name, shape);",
    "  }",
    "  area(name: string): number {",
    "    const shape = this.shapes.get(name);",
    "    return shape === undefined ? 0 : shape.width * shape.height;",
    "  }",
    "}",
  ];
  const FILES = ["src/a/one.ts", "src/a/two.ts", "src/b/other.ts"];
  const writeAll = (): void => {
    tree.write(FILES[0]!, `${block("same").join("\n")}\n`);
    tree.write(FILES[1]!, `${["// The same twelve lines, one line lower.", ...block("same")].join("\n")}\n`);
    tree.write(FILES[2]!, `${other.join("\n")}\n`);
  };

  it("finds the lines written twice, and says where", () => {
    writeAll();
    const found = scanDuplication("production", FILES, tree.root, join(tree.root, "out"));
    expect(found.clones).toBe(1);
    expect(found.largest).toEqual([{ lines: 12, a: "src/a/one.ts:1-12", b: "src/a/two.ts:2-13" }]);
    expect(found.duplicatedLines).toBe(12);
    // The three files have 12, 13 and 14 lines.
    expect(found.lines).toBe(39);
    expect(found.percentage).toBe(30.77);
  });

  it("reads a .tsx file too, as a language of its own: it finds a copy between two .tsx files, not between a .ts and a .tsx file", () => {
    writeAll();
    tree.write("src/a/Three.tsx", `${["export const view = <p>same</p>;", ...block("same")].join("\n")}\n`);
    tree.write("src/a/Four.tsx", `${block("same").join("\n")}\n`);
    const found = scanDuplication("production", [FILES[0]!, "src/a/Three.tsx", "src/a/Four.tsx"], tree.root, join(tree.root, "out"));
    expect(found.largest).toEqual([{ lines: 12, a: "src/a/Four.tsx:1-12", b: "src/a/Three.tsx:2-13" }]);
  });

  it("finds none where nothing is written twice", () => {
    writeAll();
    const found = scanDuplication("production", [FILES[0]!, FILES[2]!], tree.root, join(tree.root, "out"));
    expect(found).toMatchObject({ clones: 0, duplicatedLines: 0, percentage: 0, largest: [] });
  });

  it("reads only the files it is given, not the folder it runs in", () => {
    writeAll();
    const found = scanDuplication("production", [FILES[0]!], tree.root, join(tree.root, "out"));
    expect(found.clones).toBe(0);
  });

  it("is all zeros for no files, and does not read the folder then", () => {
    writeAll();
    expect(scanDuplication("tests", [], tree.root, join(tree.root, "out"))).toEqual({ lines: 0, duplicatedLines: 0, percentage: 0, clones: 0, largest: [] });
  });

  it("names the files from the root when the root is given by a link to it", () => {
    writeAll();
    const links = mkdtempSync(join(tmpdir(), "metrics-test-link-"));
    try {
      const link = join(links, "repo");
      symlinkSync(tree.root, link);
      const found = scanDuplication("production", FILES, link, join(tree.root, "out"));
      expect(found.largest[0]?.a).toBe("src/a/one.ts:1-12");
    } finally {
      rmSync(links, { recursive: true, force: true });
    }
  });
});
