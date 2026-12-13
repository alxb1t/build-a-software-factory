import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acceptedChange, tasksOf } from "./change.ts";
import { logPath, readEvents, type Log } from "./log.ts";
import { PHASED, type Outcome } from "./next.ts";
import type { Git } from "./ports/git.ts";
import { tick } from "./tasks.ts";

type Where = { git: Git; cwd: string; issue: string; profile: { spec: { dir: string } } };

export async function tickPhase(o: Where, log: Log, phase: string): Promise<string | undefined> {
  const change = acceptedChange(o.cwd, o.issue);
  if (change === undefined) return undefined;
  const path = tasksOf(o.profile.spec.dir, change);
  try {
    const text = readFileSync(join(o.cwd, path), "utf8");
    const ticked = tick(text, phase);
    if (ticked !== text) writeFileSync(join(o.cwd, path), ticked);
    const head = ticked === text ? await o.git.head(o.cwd) : await o.git.commitFile(o.cwd, path, `Tick phase ${phase} of ${change}`);
    log("phase.ticked", { station: PHASED, phase, change, head });
    return undefined;
  } catch (error) {
    log("tick.failed", { station: PHASED, phase, change, head: await o.git.head(o.cwd) });
    return `the tick of phase ${phase} could not be written or committed: ${(error as Error).message}`;
  }
}

export async function finishTick(o: Where, log: Log, phase: string): Promise<Outcome | undefined> {
  const last = readEvents(logPath(o.cwd, o.issue)).findLast((e) => (e.event === "tick.failed" || e.event === "phase.ticked") && e.phase === phase);
  if (last?.event !== "tick.failed" || !(await o.git.isAncestor(o.cwd, String(last.head), "HEAD"))) return undefined;
  const why = await tickPhase(o, log, phase);
  return why === undefined
    ? { station: PHASED, phase, status: "done", why: "ticked the phase whose checks had already passed" }
    : { station: PHASED, phase, status: "halt", why, data: { needs: "fix the cause, then fx resume" } };
}
