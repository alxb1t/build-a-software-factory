import type { FileMetrics } from "./functions.js";
import { gitIn } from "./repo.js";

/** How far back a file's commits are counted, from the measured commit. */
export const CHURN_DAYS = 90;
/** How many hotspots the block names: a file is a hotspot when it is among them. */
export const HOTSPOT_COUNT = 5;
/** Fewer commits than this in the window, and the history is too short to name hotspots. */
export const HOTSPOT_MIN_COMMITS = 5;

export interface Churn {
  commits: number;
  /** Lines added plus lines deleted. */
  changedLines: number;
}

export interface Hotspot {
  file: string;
  /** Commits that changed the file in the window. */
  commits: number;
  cognitive: number;
  /** commits × cognitive. */
  score: number;
}

export interface Hotspots {
  /** Commits in the window that changed the measured folders. */
  commits: number;
  /** The files with a score above 0, the highest first. */
  ranked: Hotspot[];
}

/**
 * Reads `git log --numstat -z`, newest commit first: `added<tab>deleted<tab>path` for a changed file, and
 * `added<tab>deleted<tab>` followed by the old and the new path for a renamed one. A file's changes under an earlier
 * name are counted under the name it has last, so a moved file keeps its history.
 */
export const parseNumstat = (log: string): Map<string, Churn> => {
  const churn = new Map<string, Churn>();
  /** An earlier name of a file, and the name it has at the newest commit. */
  const lastName = new Map<string, string>();
  const fields = log.split("\0");
  for (let index = 0; index < fields.length; index += 1) {
    const [added, deleted, path] = (fields[index] ?? "").replace(/^\s+/u, "").split("\t");
    if (added === undefined || deleted === undefined || path === undefined) continue;
    let file: string;
    if (path === "") {
      const from = fields[index + 1];
      const to = fields[index + 2];
      index += 2;
      if (from === undefined || to === undefined) continue;
      file = lastName.get(to) ?? to;
      lastName.set(from, file);
    } else {
      file = lastName.get(path) ?? path;
    }
    const entry = churn.get(file) ?? { commits: 0, changedLines: 0 };
    entry.commits += 1;
    // A binary file's counts are "-".
    entry.changedLines += (Number(added) || 0) + (Number(deleted) || 0);
    churn.set(file, entry);
  }
  return churn;
};

/** The start of the window: 90 days before the commit's own date, so the same commit gives the same numbers whenever it is measured. */
const windowStart = (root: string, commit: string): string => {
  const until = new Date(gitIn(root, "log", "-1", "--format=%cI", commit));
  return new Date(until.getTime() - CHURN_DAYS * 24 * 60 * 60 * 1000).toISOString();
};

/** How often each file of the folders changed in the 90 days before the commit, merges left out. */
export const scanChurn = (root: string, commit: string, folders: readonly string[]): Map<string, Churn> =>
  parseNumstat(gitIn(root, "log", commit, "--no-merges", `--since=${windowStart(root, commit)}`, "--numstat", "-M", "-z", "--format=", "--", ...folders));

/** The files ranked by commits in the window times cognitive complexity; a file with a score of 0 is left out. */
export const hotspotsOf = (files: readonly FileMetrics[], churn: ReadonlyMap<string, Churn>): Hotspot[] =>
  files
    .map((file) => {
      const commits = churn.get(file.file)?.commits ?? 0;
      return { file: file.file, commits, cognitive: file.cognitive, score: commits * file.cognitive };
    })
    .filter((hotspot) => hotspot.score > 0)
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));

/** The hotspots of the production files at the commit, and how many commits the window holds. */
export const scanHotspots = (root: string, commit: string, folders: readonly string[], files: readonly FileMetrics[]): Hotspots => ({
  commits: Number(gitIn(root, "rev-list", "--count", "--no-merges", `--since=${windowStart(root, commit)}`, commit, "--", ...folders)),
  ranked: hotspotsOf(files, scanChurn(root, commit, folders)),
});

/** The files a block calls hotspots: the top few, or none when the history is too short to say. */
export const topHotspots = (hotspots: Hotspots): Hotspot[] => (hotspots.commits < HOTSPOT_MIN_COMMITS ? [] : hotspots.ranked.slice(0, HOTSPOT_COUNT));
