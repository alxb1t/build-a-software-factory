import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The file, at the root of the measured repository, that says what is measured. */
export const CONFIG_FILE = "metrics.config.json";

/** What `metrics.config.json` says. */
export interface Config {
  /** The folders whose code is measured, as paths from the root. */
  code: string[];
  /** A regular expression that says, of a path from the root, that the file is a test. */
  testFile: string;
  /** The extensions of the files that are read, each with its dot. A declaration file (`.d.ts`) is never read. */
  extensions: string[];
  /** The folder whose own vitest runs the tests, with coverage. Without it the block has no coverage. */
  vitest?: string;
  /** The tsconfig whose paths resolve the code's imports, from the root. Without it the block has no coupling. */
  tsconfig?: string;
}

/** A fault the person running the command can mend: the command prints it and exits 1. */
export class ImpactError extends Error {}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string");

/** Reads and checks the config of the repository at `root`. */
export const readConfig = (root: string): Config => {
  const path = join(root, CONFIG_FILE);
  if (!existsSync(path)) throw new ImpactError(`${CONFIG_FILE} is missing at the root of ${root}: it names the code to measure`);
  const config = JSON.parse(readFileSync(path, "utf8")) as Partial<Config>;
  if (!isStrings(config.code)) throw new ImpactError(`${CONFIG_FILE}: "code" must list the folders to measure`);
  if (typeof config.testFile !== "string") throw new ImpactError(`${CONFIG_FILE}: "testFile" must be a regular expression`);
  if (!isStrings(config.extensions)) throw new ImpactError(`${CONFIG_FILE}: "extensions" must list the extensions to read, such as ".ts"`);
  if (config.vitest !== undefined && typeof config.vitest !== "string") throw new ImpactError(`${CONFIG_FILE}: "vitest" must be a folder`);
  if (config.tsconfig !== undefined && typeof config.tsconfig !== "string") throw new ImpactError(`${CONFIG_FILE}: "tsconfig" must be a file`);
  return {
    code: config.code,
    testFile: config.testFile,
    extensions: config.extensions,
    ...(config.vitest === undefined ? {} : { vitest: config.vitest }),
    ...(config.tsconfig === undefined ? {} : { tsconfig: config.tsconfig }),
  };
};

export type CodeSet = "production" | "tests";

export interface SourceFiles {
  production: string[];
  tests: string[];
}

/** The paths of the measured kinds of file, declaration files left out, split into production code and tests, each in order. */
export const splitSources = (paths: readonly string[], config: Config): SourceFiles => {
  const testFile = new RegExp(config.testFile, "u");
  const code = [...new Set(paths)].filter((file) => config.extensions.some((extension) => file.endsWith(extension)) && !file.endsWith(".d.ts")).sort();
  return { production: code.filter((file) => !testFile.test(file)), tests: code.filter((file) => testFile.test(file)) };
};
