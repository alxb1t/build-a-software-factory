import { spawnSync } from "node:child_process";
import { basename, dirname, join, relative } from "node:path";

import type { Config } from "./config.js";
import { bin } from "./repo.js";

/** How the production modules import each other. */
export interface Coupling {
  modules: number;
  /** Modules that are in an import cycle with other measured modules. */
  cycles: number;
  /** The mean number of measured modules a module imports, to two places. */
  meanFanOut: number;
}

/** The part of dependency-cruiser's JSON report that is read. */
export interface Cruise {
  modules: { source: string; dependencies: { resolved: string; circular?: boolean }[] }[];
}

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * The coupling in a dependency-cruiser report whose paths are from the root. Only imports between the production
 * modules count: a package, a test or a stylesheet is left out. A module imported twice (a type and a value) counts once.
 */
export const couplingOf = (report: Cruise, production: ReadonlySet<string>): Coupling => {
  const measured = report.modules.filter((module) => production.has(module.source));
  const fanOuts = measured.map((module) => new Set(module.dependencies.map((dependency) => dependency.resolved).filter((file) => production.has(file))).size);
  const imports = fanOuts.reduce((sum, fanOut) => sum + fanOut, 0);
  return {
    modules: measured.length,
    cycles: measured.filter((module) => module.dependencies.some((dependency) => dependency.circular === true && production.has(dependency.resolved))).length,
    meanFanOut: measured.length === 0 ? 0 : round(imports / measured.length),
  };
};

/**
 * The import graph of the production files of the tree at `root`, by dependency-cruiser, which resolves the aliases of
 * the tsconfig the config names. It runs from the tsconfig's folder, as TypeScript reads the tsconfig's paths from
 * there, and type-only imports count. Null when the config names no tsconfig.
 */
export const scanCoupling = (root: string, config: Config, production: readonly string[]): Coupling | null => {
  if (config.tsconfig === undefined) return null;
  const tsconfig = join(root, config.tsconfig);
  const cwd = dirname(tsconfig);
  const folders = config.code.map((folder) => relative(cwd, join(root, folder)) || ".");
  const run = spawnSync(
    bin("depcruise"),
    [...folders, "--no-config", "--ts-config", basename(tsconfig), "--ts-pre-compilation-deps", "--do-not-follow", "node_modules", "--no-progress", "--output-type", "json"],
    { cwd, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 },
  );
  if (run.stdout.trim() === "") throw new Error(`dependency-cruiser printed no report: ${run.stderr.trim().split("\n").slice(0, 4).join(" | ")}`);
  const report = JSON.parse(run.stdout) as Cruise;
  // dependency-cruiser names a file from the folder it ran in; the block names it from the root.
  const fromRoot = (path: string): string => relative(root, join(cwd, path));
  const modules = report.modules.map((module) => ({
    source: fromRoot(module.source),
    dependencies: module.dependencies.map((dependency) => ({ ...dependency, resolved: fromRoot(dependency.resolved) })),
  }));
  return couplingOf({ modules }, new Set(production));
};
