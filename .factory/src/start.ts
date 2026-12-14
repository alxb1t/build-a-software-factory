import { existsSync } from "node:fs";
import { acceptedChange } from "./change.ts";
import { UsageError } from "./check.ts";
import { CUT } from "./cut.ts";
import { cuts } from "./lines.ts";
import { startBranch, type Where } from "./branch.ts";
import { undoKilled } from "./bringin.ts";
import { putBack } from "./interrupted.ts";
import { logPath, readEvents, type Log } from "./log.ts";
import { prepareWork, workPath } from "./order.ts";
import { reposOf } from "./repos.ts";
import type { RunOptions } from "./run.ts";

export async function begin(o: RunOptions & { phase?: string }, log: Log): Promise<Where> {
  await undoKilled(o, log);
  await putBack(o, log);
  const started = readEvents(logPath(o.cwd, o.issue)).find((e) => e.event === "run.started");
  const branch = typeof started?.branch === "string" && started.branch !== "" ? started.branch : undefined;
  const first = async () => {
    refuseWorkBeforeCut(o);
    const work = await prepareWork({ ...o, resumed: started !== undefined, dir: o.profile.spec.dir, repo: (await reposOf(o)).issues });
    if (o.phase !== undefined && !work?.phases.some((p) => p.id === o.phase)) throw new UsageError(`no phase ${o.phase} in the work order ${workPath(o.cwd, o.issue)}`);
  };
  const at = await startBranch(o, first, started && { branch, line: o.line });
  const from = started?.from;
  return { ...at, from: typeof from === "string" && from !== "" ? from : at.base };
}

function refuseWorkBeforeCut(o: RunOptions): void {
  const path = workPath(o.cwd, o.issue);
  if (!o.checks || !cuts(o.line) || acceptedChange(o.cwd, o.issue) !== undefined || !existsSync(path)) return;
  throw new UsageError(`the ${o.line} line's work order is the change ${CUT} writes from the issue: delete ${path}`);
}

export async function logStart(o: RunOptions, log: Log, at: Where): Promise<Where> {
  const from = await o.git.head(o.cwd);
  log("run.started", { profile: o.profile.name, ...at, from });
  return { ...at, from };
}
