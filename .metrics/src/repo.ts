import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { type Config, type SourceFiles, splitSources } from "./config.js";

/** The repository the command runs in, by its root: every path in the block is relative to it. */
export const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
/** This package, wherever it is: its tools are its own dependencies. */
export const TOOL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
/** What a run leaves: the tools' own reports. Git-ignored. */
export const outDir = (root: string): string => join(root, ".metrics", "out");
/** A tool this package depends on, by the name of its binary. */
export const bin = (name: string): string => join(TOOL_DIR, "node_modules", ".bin", name);

const BIG = 512 * 1024 * 1024;
/** What git prints in the repository at `root`. */
export const gitIn = (root: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: BIG, stdio: ["ignore", "pipe", "pipe"] }).trim();
export const ensureDir = (dir: string): string => {
  mkdirSync(dir, { recursive: true });
  return dir;
};

/** The measured files of the working tree at `root`: the tracked ones that are there, and the new ones git does not ignore. */
export const sourceFiles = (root: string, config: Config): SourceFiles =>
  splitSources(
    gitIn(root, "ls-files", "--cached", "--others", "--exclude-standard", "--", ...config.code)
      .split("\n")
      .filter((file) => file !== "" && existsSync(join(root, file))),
    config,
  );

/** The default branch as the remote names it, and `origin/main` when it names none. */
export const defaultBranch = (root: string): string => {
  try {
    return gitIn(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  } catch {
    return "origin/main";
  }
};
