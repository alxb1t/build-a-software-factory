import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { logPath, readEvents } from "./log.ts";
import { readTasks, unticked } from "./tasks.ts";
import type { Work } from "./work.ts";

export const CHANGE_ID = /^[a-z0-9][a-z0-9-]*$/;
export const changeDir = (cwd: string, dir: string, id: string) => join(cwd, dir, id);
export const folderOf = (dir: string, id: string) => posix.join(dir, id);
export const tasksOf = (dir: string, id: string) => posix.join(dir, id, "tasks.md");

export function acceptedChange(cwd: string, issue: string): string | undefined {
  const change = readEvents(logPath(cwd, issue)).findLast((e) => e.event === "cut.accepted")?.change;
  return typeof change === "string" ? change : undefined;
}

function read(path: string): string {
  if (!existsSync(path)) throw new Error(`${path}: missing from the change`);
  return readFileSync(path, "utf8");
}

export function specFiles(cwd: string, dir: string, id: string): string[] {
  const root = join(changeDir(cwd, dir, id), "specs");
  if (!existsSync(root)) return [];
  return readdirSync(root).sort().map((name) => join(dir, id, "specs", name, "spec.md")).filter((path) => existsSync(join(cwd, path)));
}

function phasesOf(cwd: string, dir: string, id: string) {
  const path = join(cwd, tasksOf(dir, id));
  return readTasks(read(path), path);
}

export function readChange(cwd: string, dir: string, id: string): Work {
  const proposalPath = join(changeDir(cwd, dir, id), "proposal.md");
  const proposal = read(proposalPath);
  const title = proposal.match(/^# (.+)$/m)?.[1].trim();
  if (!title) throw new Error(`${proposalPath}: no title, '# <title>'`);
  const brief = [proposal.trim(), ...specFiles(cwd, dir, id).flatMap((path) => [path, read(join(cwd, path)).trim()])].join("\n\n");
  const phases = phasesOf(cwd, dir, id).map(({ id, title, model, proof, boxes }) => ({
    id, title, ...(model ? { model } : {}), proof, detail: boxes.map((b) => `- [${b.ticked ? "x" : " "}] ${b.id} ${b.text}`).join("\n"),
  }));
  return { title, brief, phases };
}

export function changeBytes(cwd: string, dir: string, id: string): string[] {
  const root = changeDir(cwd, dir, id);
  const bytes = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return [bytes(join(root, "proposal.md")), ...specFiles(cwd, dir, id).flatMap((path) => [path, bytes(join(cwd, path))]), unticked(bytes(join(root, "tasks.md")))];
}

export type Spec = { folder: string; phases: { id: string; title: string; ticked: boolean }[] };

export function specOf(cwd: string, issue: string, dir: string): Spec | undefined {
  const id = acceptedChange(cwd, issue);
  if (id === undefined) return undefined;
  const phases = phasesOf(cwd, dir, id).map((p) => ({ id: p.id, title: p.title, ticked: p.boxes.every((b) => b.ticked) }));
  return { folder: folderOf(dir, id), phases };
}
