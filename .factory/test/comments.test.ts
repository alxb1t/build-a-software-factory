import { test } from "node:test";
import assert from "node:assert/strict";
import { comments, DEFAULT_ALLOW } from "../src/comments.ts";

const found = (path: string, text: string, line = 2, allow = DEFAULT_ALLOW) => comments([{ path, line, text }], allow).length === 1;

const table: [string, string, boolean][] = [
  ["a.ts", "// a comment", true],
  ["a.ts", "    // indented", true],
  ["a.ts", "/* opening", true],
  ["a.ts", " * inside a block", true],
  ["a.ts", " *", true],
  ["a.ts", " */", true],
  ["a.ts", "/** doc */", true],
  ["a.ts", "*bold", false],
  ["a.ts", "const a = 1; // after code", false],
  ["a.ts", "const url = 'http://x';", false],
  ["a.ts", "", false],
  ["a.ts", "// @ts-expect-error", false],
  ["a.ts", "// eslint-disable-next-line no-console", false],
  ["a.ts", "/* c8 ignore next */", false],
  ["a.ts", "// prettier-ignore", false],
  ["a.ts", "// biome-ignore lint: x", false],
  ["a.tsx", "// c", true], ["a.mts", "// c", true], ["a.cts", "// c", true], ["a.js", "// c", true], ["a.jsx", "// c", true],
  ["a.mjs", "// c", true], ["a.cjs", "// c", true], ["a.css", "/* c */", true], ["a.scss", "// c", true], ["a.less", "// c", true],
  ["a.go", "// c", true], ["A.java", "// c", true], ["a.kt", "// c", true], ["a.swift", "// c", true], ["a.c", "// c", true],
  ["a.h", "// c", true], ["a.cc", "// c", true], ["a.cpp", "// c", true], ["a.rs", "/// c", true], ["a.php", "// c", true],
  ["a.py", "# a comment", true],
  ["a.py", "    # indented", true],
  ["a.py", "x = 1  # after code", false],
  ["a.py", "x = 1  # noqa", false],
  ["a.py", "# type: ignore", false],
  ["a.sh", "# c", true], ["a.bash", "# c", true], ["a.zsh", "# c", true], ["a.rb", "# c", true],
  ["a.yml", "# c", true], ["a.yaml", "# c", true], ["a.toml", "# c", true],
  ["Makefile", "# c", true], ["sub/Dockerfile", "# c", true],
  ["a.py", "// not a comment here", false],
  ["a.ts", "# not a comment here", false],
  ["README.md", "# A heading", false],
  ["notes.txt", "// anything", false],
  ["Makefile.am", "# c", false],
];

for (const [path, text, expected] of table) {
  test(`${JSON.stringify(text)} in ${path} is ${expected ? "" : "not "}a comment`, () => {
    assert.equal(found(path, text), expected);
  });
}

test("a #! on line 1 is not a comment, a # on line 1 is, and a #! further down is", () => {
  assert.equal(found("run.sh", "#!/bin/sh", 1), false);
  assert.equal(found("run.sh", "# hello", 1), true);
  assert.equal(found("run.sh", "#!/bin/sh", 3), true);
});

test("the allow list is plain substrings, not patterns", () => {
  assert.equal(found("a.ts", "// keep-this", 2, ["keep-this"]), false);
  assert.equal(found("a.ts", "// keep.this", 2, ["keep-this"]), true);
  assert.equal(found("a.ts", "// a.b", 2, ["a.c"]), true);
});

test("the default allow list holds the directives tools read", () => {
  assert.deepEqual(DEFAULT_ALLOW, ["prettier-ignore", "eslint-disable", "eslint-enable", "@ts-expect-error", "@ts-ignore", "@ts-nocheck",
    "biome-ignore", "c8 ignore", "v8 ignore", "istanbul ignore", "noqa", "type: ignore"]);
});

test("comments returns the comment lines in the order given", () => {
  const lines = [{ path: "a.ts", line: 1, text: "let a;" }, { path: "a.ts", line: 2, text: "// b" }, { path: "b.py", line: 4, text: "# c" }];
  assert.deepEqual(comments(lines, DEFAULT_ALLOW), [lines[1], lines[2]]);
});
