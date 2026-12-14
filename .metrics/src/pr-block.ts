import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { changedCoverageOf, lineCoverageOf, readChanges, sizeOf } from "./changed-lines.js";
import { type Config, ImpactError, readConfig, splitSources } from "./config.js";
import { scanHotspots, topHotspots } from "./hotspots.js";
import { renderBlock, renderNoChange, type Side, touchedOf } from "./impact.js";
import { defaultBranch, gitIn, outDir, ROOT } from "./repo.js";
import { measureTree } from "./static.js";
import { runSuite } from "./suite.js";

export interface BlockOptions {
  /** The repository; the one the command runs in, by default. */
  root?: string;
  /** Told each step, for standard error. */
  log?: (line: string) => void;
}

/** Runs `use` on a checkout of `commit` in a folder of its own, and takes the folder away. */
const withCheckout = async <T>(root: string, commit: string, use: (dir: string) => Promise<T>): Promise<T> => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "metrics-base-")));
  gitIn(root, "worktree", "add", "--detach", dir, commit);
  try {
    return await use(dir);
  } finally {
    try {
      gitIn(root, "worktree", "remove", "--force", dir);
    } catch {
      rmSync(dir, { recursive: true, force: true });
      gitIn(root, "worktree", "prune");
    }
  }
};

/**
 * The whole project of the working tree at `root`: its totals, its functions and files, its hotspots at `commit` (the
 * commit the tree is checked out at), and its test run.
 */
const measureSide = async (root: string, commit: string, config: Config, out: string, log: (line: string) => void) => {
  const measured = await measureTree(root, config, out, log);
  if (measured.parseErrors.length > 0) log(`the parser refused ${measured.parseErrors.join(", ")}: their functions are not counted`);
  const hotspots = scanHotspots(root, commit, config.code, measured.files);
  const notes = [...measured.notes];
  const suite = runSuite(root, config, out, (line) => {
    notes.push(line);
    log(line);
  });
  if (suite !== null) log(`tests with coverage: ${suite.seconds.toFixed(1)}s`);
  if (suite === null && config.vitest === undefined) notes.push('no test run: the config names no "vitest"');
  const side: Side = {
    production: measured.production,
    tests: measured.tests,
    coverage: suite === null ? null : lineCoverageOf(splitSources(measured.files.map((file) => file.file), config).production, suite.coverage, root),
    suite: suite === null ? null : { tests: suite.tests, failed: suite.failed, skipped: suite.skipped, todo: suite.todo, seconds: suite.seconds },
    coupling: measured.coupling,
    notes,
  };
  const top = new Set(topHotspots(hotspots).map((hotspot) => hotspot.file));
  return { side, hotspots, tree: { functions: measured.functions, files: measured.files, hotspots: top }, coverage: suite?.coverage ?? null };
};

/**
 * The block for a pull request, as markdown: what the working tree changes since its merge base with the default
 * branch. The head is measured where it is, the base in a checkout of its own; each runs its own tests with coverage
 * when the config names a vitest. Nothing is written into the repository but the tools' reports, under `.metrics/out/`.
 */
export const makeBlock = async ({ root = ROOT, log = () => {} }: BlockOptions = {}): Promise<string> => {
  const config = readConfig(root);
  const trunk = defaultBranch(root);
  let base: string;
  try {
    base = gitIn(root, "merge-base", "HEAD", trunk);
  } catch {
    throw new ImpactError(`no merge base with ${trunk}: fetch the default branch`);
  }
  const head = gitIn(root, "rev-parse", "HEAD");
  const changes = readChanges(root, base, config.code);
  const changed = splitSources([...changes.added.keys(), ...changes.removed.keys()], config);
  if (changed.production.length === 0 && changed.tests.length === 0) return renderNoChange(config);

  const out = outDir(root);
  log("measuring the head");
  const headSide = await measureSide(root, head, config, out, log);
  log(`measuring the base ${base.slice(0, 7)}`);
  const baseSide = await withCheckout(root, base, async (dir) => {
    // The base runs its tests with the dependencies the head installed.
    const modules = config.vitest === undefined ? null : join(config.vitest, "node_modules");
    if (modules !== null && existsSync(join(root, modules)) && existsSync(join(dir, config.vitest ?? "", "package.json"))) {
      symlinkSync(join(root, modules), join(dir, modules));
    }
    return measureSide(dir, base, config, join(out, "base"), log);
  });
  return renderBlock({
    base,
    head,
    defaultBranch: trunk,
    dirty: gitIn(root, "status", "--porcelain", "--", ...config.code) !== "",
    size: sizeOf(changes, config),
    changedCoverage: headSide.coverage === null ? null : changedCoverageOf(changes.added, headSide.coverage, root, config),
    sides: { base: baseSide.side, head: headSide.side },
    touched: touchedOf(changes, baseSide.tree, headSide.tree, config),
    hotspots: headSide.hotspots,
  });
};
