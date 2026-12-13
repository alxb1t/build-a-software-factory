import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { scanSuppressions } from "../suppressions.js";
import { type Scratch, scratch } from "./scratch.js";

let tree: Scratch;
beforeEach(() => {
  tree = scratch();
});
afterEach(() => {
  tree.remove();
});

describe("scanSuppressions", () => {
  it("counts each kind of comment that switches a check off, over all the files", () => {
    tree.write(
      "a.ts",
      [
        "// eslint-disable-next-line no-console",
        "console.log(1);",
        "/* eslint-disable */",
        "const a = 1; // eslint-disable-line",
        "// @ts-ignore",
        "//@ts-expect-error: wrong on purpose",
        "/* @ts-expect-error */",
      ].join("\n"),
    );
    tree.write("b.ts", "// @ts-nocheck\n//   eslint-disable-next-line\n");
    expect(scanSuppressions(["a.ts", "b.ts"], tree.root)).toEqual({ eslintDisable: 4, tsIgnore: 1, tsExpectError: 2, tsNoCheck: 1, total: 8 });
  });

  it("does not count the comment that switches a check back on, or the words outside a comment", () => {
    tree.write("a.ts", ["/* eslint-enable */", 'const rule = "eslint-disable";', "const text = `@ts-ignore`;", "// see ts-ignore in the docs"].join("\n"));
    expect(scanSuppressions(["a.ts"], tree.root)).toEqual({ eslintDisable: 0, tsIgnore: 0, tsExpectError: 0, tsNoCheck: 0, total: 0 });
  });

  it("is all zeros for no files", () => {
    expect(scanSuppressions([], tree.root).total).toBe(0);
  });
});
