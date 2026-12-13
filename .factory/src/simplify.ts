import type { Failure } from "./accept.ts";
import type { Log } from "./log.ts";
import type { Outcome } from "./next.ts";
import type { Git } from "./ports/git.ts";
import { restore } from "./restore.ts";

export const SIMPLIFY = "fx-simplify";

export async function keepOrDrop(o: { git: Git; cwd: string }, log: Log, branch: string, before: string, outcome: Outcome, failed: Failure[]): Promise<Outcome> {
  const why = outcome.status === "done" ? failed.map((f) => `${f.check}: ${f.why}`) : [outcome.why ?? `the station ended ${outcome.status}`];
  if (why.length === 0) return outcome;
  await restore(o.git, o.cwd, branch, before);
  log("simplify.dropped", { station: outcome.station, why: why.join("\n") });
  return { station: outcome.station, status: "done", why: `nothing kept: ${why[0]}` };
}
