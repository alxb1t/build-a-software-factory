import { fileSink, logPath, type Log } from "./log.ts";
import { runGate } from "./gate.ts";
import { readOutcome } from "./outcome.ts";
import type { Outcome } from "./next.ts";
import type { StationResult } from "./ports/claude.ts";
import type { RunOptions } from "./run.ts";

export type Ran = StationResult & { why?: string };
export type Step = { station: string; step: string; round: number; attempt: number; model: string | undefined };

export const phaseGate = (o: RunOptions) => () => runGate({ tier: "phase", profile: o.profile, cwd: o.cwd, exec: o.exec, git: o.git, clock: o.clock,
  sinks: [fileSink(logPath(o.cwd, o.issue)), ...o.sinks], issue: o.issue, line: o.line });

export function ranStep(o: RunOptions, call: { station: string; prompt: string; model: string | undefined; outcomePath: string }): Promise<Ran> {
  return o.runner({ ...call, cwd: o.cwd, tools: o.profile.tools, onActivity: o.activity })
    .catch((error: Error) => ({ exitCode: 1, seconds: 0, isError: true, why: `the runner failed: ${error.message}` }));
}

export function doneOutcome(result: Ran, who: string, station: string, outcomePath: string): { why: string } | { outcome: Outcome } {
  if (result.why !== undefined) return { why: result.why };
  if (result.exitCode !== 0) return { why: `the ${who}'s process failed (exit code ${result.exitCode})` };
  if (result.isError) return { why: "the model run reported an error" };
  const outcome = readOutcome(outcomePath, station);
  if (outcome.status !== "done") return { why: outcome.why ?? `the ${who} ended ${outcome.status}` };
  return { outcome };
}

export function logFinished(log: Log, step: Step, result: Ran, why: string | undefined): void {
  log("step.finished", { ...step, ...result, ok: why === undefined, ...(why === undefined ? {} : { why }) });
}
