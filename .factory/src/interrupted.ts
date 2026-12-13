import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkIssue, UsageError } from "./check.ts";
import type { Log } from "./log.ts";
import type { Git } from "./ports/git.ts";

const markerPath = (cwd: string, issue: string) => join(cwd, ".tmp", "factory", "runs", checkIssue(issue), "restore.json");

export const interrupted = (cwd: string, issue: string): boolean => existsSync(markerPath(cwd, issue));

type Marker = { branch: string; sha: string; files: string[] };

export function mark(cwd: string, issue: string, branch: string, sha: string, files: string[]): void {
  const path = markerPath(cwd, issue);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify({ branch, sha, files }));
  renameSync(`${path}.tmp`, path);
}

export function unmark(cwd: string, issue: string): void {
  rmSync(markerPath(cwd, issue), { force: true });
}

function readMarker(cwd: string, issue: string): Marker {
  const path = markerPath(cwd, issue);
  let marker: Partial<Marker> | null;
  try {
    marker = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    marker = null;
  }
  const { branch, sha, files } = marker ?? {};
  if (typeof branch !== "string" || typeof sha !== "string" || !Array.isArray(files) || !files.every((f) => typeof f === "string")) {
    throw new UsageError(`the marker of an interrupted proof cannot be used: ${path}: put the tree in order and delete it`);
  }
  return { branch, sha, files };
}

export function markerProblem(cwd: string, issue: string): string | undefined {
  try {
    readMarker(cwd, issue);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

export async function putBack(o: { git: Git; cwd: string; issue: string }, log: Log): Promise<void> {
  if (!interrupted(o.cwd, o.issue)) return;
  const { branch, sha, files } = readMarker(o.cwd, o.issue);
  if ((await o.git.currentBranch(o.cwd)) !== branch || (await o.git.head(o.cwd)) !== sha) {
    throw new UsageError(`an interrupted proof left a marker but the checkout has moved since: ${markerPath(o.cwd, o.issue)}: put the tree in order and delete the marker`);
  }
  await o.git.restoreFiles(o.cwd, files);
  unmark(o.cwd, o.issue);
  log("tree.restored", { sha });
}
