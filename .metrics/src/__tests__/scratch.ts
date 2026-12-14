import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { Config } from "../config.js";
import { TOOL_DIR } from "../repo.js";

/** A folder of its own outside the repository, for a test's files: nothing a test writes lands in the checkout. */
export interface Scratch {
  root: string;
  /** Writes a file, by its path from the root, making its folders. */
  write(file: string, text: string): void;
  git(...args: string[]): string;
  /** Commits everything, at the given time when one is named (an ISO date); returns the commit. */
  commit(message: string, date?: string): string;
  remove(): void;
}

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

export const scratch = (): Scratch => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "metrics-test-")));
  const git = (args: string[], date?: string): string =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...GIT_ENV, ...(date === undefined ? {} : { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }) },
    }).trim();
  return {
    root,
    write(file, text) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    },
    git: (...args) => git(args),
    commit(message, date) {
      git(["add", "-A"]);
      git(["commit", "-q", "--allow-empty", "-m", message], date);
      return git(["rev-parse", "HEAD"]);
    },
    remove() {
      rmSync(root, { recursive: true, force: true });
    },
  };
};

/** A scratch folder that is a git repository on the branch `main`. */
export const scratchRepo = (): Scratch => {
  const made = scratch();
  made.git("init", "-q", "-b", "main");
  return made;
};

/** The config of a scratch project: its code under `src/`, read as TypeScript, its tests run by the vitest at its root. */
export const CONFIG: Config = { code: ["src"], testFile: "(^|/)__tests__/|\\.test\\.(ts|tsx)$", extensions: [".ts", ".tsx"], vitest: "." };

/**
 * A scratch repository that can run its tests, with the vitest of this package through a link to its installed
 * dependencies. It holds a small project: a module with a test of four cases (one passes, one fails, one is skipped, one
 * is to do), a module no test loads, and a helper outside the measured folder.
 */
export const scratchProject = (): Scratch => {
  const made = scratchRepo();
  symlinkSync(join(TOOL_DIR, "node_modules"), join(made.root, "node_modules"));
  made.write(".gitignore", "node_modules\n.cache/\n.metrics/out/\n");
  made.write("metrics.config.json", `${JSON.stringify(CONFIG, null, 2)}\n`);
  made.write("package.json", `${JSON.stringify({ name: "scratch", private: true, type: "module" })}\n`);
  // Its cache stays in the scratch folder: by default it would go through the link into this checkout.
  made.write(
    "vitest.config.ts",
    'import { defineConfig } from "vitest/config";\n\nexport default defineConfig({ cacheDir: ".cache", test: { include: ["src/**/*.test.ts"] } });\n',
  );
  made.write(
    "src/a/logic.ts",
    [
      "export const used = (n: number): number => {", // 1
      "  if (n > 0) {", //                               2
      "    return n;", //                                3
      "  }", //                                          4
      "  return 0;", //                                  5
      "};", //                                           6
      "", //                                             7
      "export const unused = (): number => {", //        8
      "  return 1;", //                                  9
      "};", //                                          10
    ].join("\n") + "\n",
  );
  made.write(
    "src/a/__tests__/logic.test.ts",
    [
      'import { expect, it } from "vitest";',
      "",
      'import { helper } from "../../../tools/helper.js";',
      'import { used } from "../logic.js";',
      "",
      'it("passes", () => {',
      "  expect(used(1)).toBe(1);",
      "  expect(helper()).toBe(1);",
      "});",
      'it("fails", () => {',
      "  expect(used(2)).toBe(3);",
      "});",
      'it.skip("is skipped", () => {});',
      'it.todo("is to do");',
    ].join("\n") + "\n",
  );
  made.write("tools/helper.ts", "export const helper = (): number => 1;\n");
  made.write("src/x/main.ts", "export const main = (): number => {\n  return 2;\n};\n");
  return made;
};
