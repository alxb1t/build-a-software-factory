import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { acceptedChange, changeBytes, changeDir } from "./change.ts";
import { logPath, readEvents, type Log } from "./log.ts";
import { currentWork, workPath } from "./order.ts";

type Where = { cwd: string; issue: string; profile: { spec: { dir: string } } };

export const CHANGED = { why: "the work order changed since the run read it" };

export function changedNeeds(o: Where): string {
  const change = acceptedChange(o.cwd, o.issue);
  const files = change === undefined ? "work.md and brief.md" : `the change in ${changeDir(o.cwd, o.profile.spec.dir, change)}`;
  return `put ${files} back as they were, or delete ${logPath(o.cwd, o.issue)} to start the run anew`;
}

function hash(o: Where): string {
  const change = acceptedChange(o.cwd, o.issue);
  const work = workPath(o.cwd, o.issue);
  const bytes = (path: string) => (existsSync(path) ? readFileSync(path) : "");
  const parts = change === undefined ? [bytes(work), bytes(join(dirname(work), "brief.md"))] : changeBytes(o.cwd, o.profile.spec.dir, change);
  const h = createHash("sha256");
  parts.forEach((part, i) => {
    if (i > 0) h.update("\0");
    h.update(part);
  });
  return h.digest("hex");
}

export function noteWork(o: Where, log: Log): void {
  if (readEvents(logPath(o.cwd, o.issue)).some((e) => e.event === "work.read")) return;
  const work = currentWork(o.cwd, o.issue, o.profile.spec.dir);
  if (!work) return;
  const phases = work.phases.map(({ id, title, model, proof }) => ({ id, title, ...(model ? { model } : {}), proof }));
  log("work.read", { phases, hash: hash(o) });
}

export function changed(o: Where): boolean {
  const read = readEvents(logPath(o.cwd, o.issue)).find((e) => e.event === "work.read");
  return read !== undefined && read.hash !== hash(o);
}
