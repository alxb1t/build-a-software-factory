import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ImpactError, readConfig, splitSources } from "../config.js";
import { defaultBranch, sourceFiles } from "../repo.js";
import { CONFIG, type Scratch, scratch, scratchRepo } from "./scratch.js";

const TESTS = ["src/core/__tests__/a.test.ts", "src/core/__tests__/helper.ts", "src/core/graph/__tests__/deep/fixture.ts", "src/web/main.test.ts", "src/web/Card.test.tsx"];
const PRODUCTION = ["src/core/a.ts", "src/core/testing.ts", "src/core/test-utils/build.ts", "src/web/contest.ts", "src/web/Card.tsx", "src/other/tests/a.ts"];

describe("splitSources", () => {
  it("takes a file under __tests__ and a *.test.ts or *.test.tsx file for a test, as the config's pattern says", () => {
    const found = splitSources([...TESTS, ...PRODUCTION], CONFIG);
    expect(found.tests).toEqual([...TESTS].sort());
    expect(found.production).toEqual([...PRODUCTION].sort());
  });

  it("keeps the files of the config's extensions alone, without declaration files, once each, in order", () => {
    const found = splitSources(["src/core/types.d.ts", "src/core/package.json", "src/web/page.html", "src/web/style.css", "", "src/b.ts", "src/a.ts", "src/a.ts"], CONFIG);
    expect(found).toEqual({ production: ["src/a.ts", "src/b.ts"], tests: [] });
  });

  it("reads only the extensions the config names", () => {
    expect(splitSources(["src/Card.tsx", "src/a.ts"], { ...CONFIG, extensions: [".ts"] }).production).toEqual(["src/a.ts"]);
  });
});

describe("readConfig", () => {
  let tree: Scratch;
  beforeEach(() => {
    tree = scratch();
  });
  afterEach(() => {
    tree.remove();
  });

  it("reads the folders, the test pattern, the extensions and the vitest folder", () => {
    tree.write("metrics.config.json", JSON.stringify(CONFIG));
    expect(readConfig(tree.root)).toEqual(CONFIG);
  });

  it("needs no vitest folder", () => {
    const { vitest: _vitest, ...rest } = CONFIG;
    tree.write("metrics.config.json", JSON.stringify(rest));
    expect(readConfig(tree.root)).toEqual(rest);
  });

  it("reads the tsconfig when the config names one", () => {
    tree.write("metrics.config.json", JSON.stringify({ ...CONFIG, tsconfig: "app/tsconfig.json" }));
    expect(readConfig(tree.root)).toEqual({ ...CONFIG, tsconfig: "app/tsconfig.json" });
  });

  it("says what is missing or wrong", () => {
    expect(() => readConfig(tree.root)).toThrow(ImpactError);
    expect(() => readConfig(tree.root)).toThrow("metrics.config.json is missing");
    tree.write("metrics.config.json", JSON.stringify({ ...CONFIG, code: [] }));
    expect(() => readConfig(tree.root)).toThrow('"code" must list');
    tree.write("metrics.config.json", JSON.stringify({ ...CONFIG, testFile: 3 }));
    expect(() => readConfig(tree.root)).toThrow('"testFile" must be');
    tree.write("metrics.config.json", JSON.stringify({ ...CONFIG, extensions: "ts" }));
    expect(() => readConfig(tree.root)).toThrow('"extensions" must list');
    tree.write("metrics.config.json", JSON.stringify({ ...CONFIG, vitest: false }));
    expect(() => readConfig(tree.root)).toThrow('"vitest" must be');
    tree.write("metrics.config.json", JSON.stringify({ ...CONFIG, tsconfig: 1 }));
    expect(() => readConfig(tree.root)).toThrow('"tsconfig" must be');
  });
});

describe("in a repository", () => {
  let repo: Scratch;
  beforeEach(() => {
    repo = scratchRepo();
  });
  afterEach(() => {
    repo.remove();
  });

  it("lists the files of the measured folders: the tracked ones still there, and the new ones git does not ignore", () => {
    repo.write(".gitignore", "src/ignored.ts\n");
    repo.write("src/a/a.ts", "export const a = 1;\n");
    repo.write("src/a/__tests__/a.test.ts", "export {};\n");
    repo.write("src/x/Main.tsx", "export {};\n");
    repo.write("src/a/types.d.ts", "export {};\n");
    repo.write("tools/script.ts", "export {};\n");
    repo.write("root.ts", "export {};\n");
    repo.commit("tracked");
    repo.write("src/a/untracked.ts", "export {};\n");
    repo.write("src/ignored.ts", "export {};\n");
    repo.git("rm", "-q", "src/x/Main.tsx");
    expect(sourceFiles(repo.root, CONFIG)).toEqual({ production: ["src/a/a.ts", "src/a/untracked.ts"], tests: ["src/a/__tests__/a.test.ts"] });
  });

  it("is empty for a repository with none", () => {
    repo.write("readme.md", "nothing to measure\n");
    repo.commit("docs");
    expect(sourceFiles(repo.root, CONFIG)).toEqual({ production: [], tests: [] });
  });

  it("names the default branch as the remote does, and origin/main when the remote names none", () => {
    repo.commit("first");
    expect(defaultBranch(repo.root)).toBe("origin/main");
    repo.git("update-ref", "refs/remotes/origin/trunk", "HEAD");
    repo.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    expect(defaultBranch(repo.root)).toBe("origin/trunk");
  });
});
