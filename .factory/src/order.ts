// Where a run's work order comes from: the file, or for a bugfix its issue on GitHub.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { briefPath, writeBrief } from "./brief.ts";
import { acceptedChange, readChange } from "./change.ts";
import { checkIssue } from "./check.ts";
import { cuts, LINES } from "./lines.ts";
import type { GitHub } from "./ports/github.ts";
import { SPEC_DIR } from "./profile.ts";
import { readWork, writeWork, type Work } from "./work.ts";

export function workPath(cwd: string, issue: string): string {
  return join(cwd, ".tmp", "factory", "runs", checkIssue(issue), "work.md");
}

const fromIssuePath = (work: string) => join(dirname(work), "work.from-issue");

const hashOfWorkAndBrief = (work: string) =>
  createHash("sha256").update(JSON.stringify([work, briefPath(work)].map((file) => (existsSync(file) ? readFileSync(file, "utf8") : null)))).digest("hex");

export const stillAsWrittenFromIssue = (work: string) =>
  existsSync(fromIssuePath(work)) && readFileSync(fromIssuePath(work), "utf8") === hashOfWorkAndBrief(work);

export function currentWork(cwd: string, issue: string, dir: string): Work | undefined {
  const change = acceptedChange(cwd, issue);
  if (change !== undefined) return readChange(cwd, dir, change);
  return existsSync(workPath(cwd, issue)) ? readWork(workPath(cwd, issue)) : undefined;
}

export async function prepareWork(o: { cwd: string; issue: string; line: string; github: GitHub; resumed?: boolean; dir?: string; repo?: string }): Promise<Work | undefined> {
  if (!LINES[o.line]?.includes("fx-build")) return undefined;
  const path = workPath(o.cwd, o.issue);
  const current = currentWork(o.cwd, o.issue, o.dir ?? SPEC_DIR);
  if (current) return current;
  const numbered = /^\d+$/.test(o.issue);

  if (cuts(o.line)) {
    if (!numbered || (o.resumed && existsSync(briefPath(path)))) return undefined;
    const { title, body } = await askIssue(o, path);
    writeFromIssue(path, `# ${title}\n${body}`);
    return undefined;
  }
  if (o.line !== "bugfix") return undefined;

  if (!numbered) throw needed(path, `issue ${o.issue} is not a number to ask GitHub for`);
  const { title, body } = await askIssue(o, path);
  writeWork(path, { title, brief: "", phases: [{ id: "1", title: `Fix: ${title}`, detail: "", proof: "test" }] });
  writeFromIssue(path, body);
  return readWork(path);
}

function writeFromIssue(path: string, brief: string): void {
  writeBrief(path, brief);
  writeFileSync(fromIssuePath(path), hashOfWorkAndBrief(path));
}

const needed = (path: string, why: string) => new Error(`a work order is needed at ${path}: ${why}`);

async function askIssue(o: { cwd: string; issue: string; github: GitHub; repo?: string }, path: string): Promise<{ title: string; body: string }> {
  const asked = await o.github.issue(o.cwd, Number(o.issue), o.repo).catch((error: Error) => {
    throw needed(path, error.message);
  });
  return { title: asked.title.replace(/\s+/g, " ").trim() || `Issue ${o.issue}`, body: asked.body };
}
