import { describe } from "./body.ts";
import { specOf } from "./change.ts";
import type { Where } from "./branch.ts";
import { bringIn } from "./bringin.ts";
import { runEvidence, type EvidenceResult } from "./evidence.ts";
import { runGate } from "./gate.ts";
import { fileSink, logPath, readEvents, type Log } from "./log.ts";
import type { Outcome } from "./next.ts";
import { currentWork } from "./order.ts";
import type { PullRequest } from "./ports/github.ts";
import { reposOf } from "./repos.ts";
import type { RunOptions } from "./run.ts";
import { settledPlan } from "./settled.ts";

export const RELEASE = "fx-release";

const NEEDS = "fix the cause, then fx resume";

export async function release(o: RunOptions, log: Log, call: { at: Where }, mark: Record<string, unknown>): Promise<Outcome> {
  log("station.started", { station: RELEASE, ...mark, attempt: 1 });
  const outcome = await steps(o, log, call.at).catch((error: Error) => halt(error.message));
  log("station.finished", { station: RELEASE, status: outcome.status, why: outcome.why, data: outcome.data, ...mark, attempt: 1 });
  return outcome;
}

const halt = (why: string, needs = NEEDS): Outcome => ({ station: RELEASE, status: "halt", why, data: { needs } });

async function steps(o: RunOptions, log: Log, at: Where): Promise<Outcome> {
  if ((await o.git.changes(o.cwd, at.from ?? at.base, "HEAD")).length === 0) {
    return halt("nothing to release: no phase changed anything", "close the issue if it is already fixed, or change the work order and start the run anew");
  }
  const brought = await bringIn({ git: o.git, cwd: o.cwd, profile: o.profile, log }, at);
  if (!brought.ok) return halt(brought.why);

  const gate = await runGate({ tier: "whole", profile: o.profile, cwd: o.cwd, exec: o.exec, git: o.git, clock: o.clock,
    sinks: [fileSink(logPath(o.cwd, o.issue)), ...o.sinks], issue: o.issue, line: o.line });
  const notOk = gate.steps.filter((s) => s.status !== "ok").map((s) => `${s.step} (${s.status})`);
  if (notOk.length > 0) return halt(`the whole gate is not ok: ${notOk.join(", ")}`);
  if (!gate.clean || gate.head !== brought.head) return halt("the whole gate did not run on a clean tree at HEAD");

  const evidence = await runEvidence(o, log, at.branch);
  await o.git.push(o.cwd, at.branch);
  log("release.pushed", { branch: at.branch, head: brought.head });

  const pr = await pullRequest(o, at.branch, evidence);
  log("release.pr", pr);

  if (o.profile.merge === "auto") return halt("merge: auto is not built yet");
  return { station: RELEASE, status: "done", why: pr.url, data: { pr: { number: pr.number, url: pr.url } } };
}

async function pullRequest(o: RunOptions, branch: string, evidence: EvidenceResult[]): Promise<PullRequest & { opened: boolean }> {
  const work = currentWork(o.cwd, o.issue, o.profile.spec.dir) ?? { title: `Issue ${o.issue}`, brief: "", phases: [] };
  const repos = await reposOf(o);
  const { title, body } = describe({ issue: o.issue, events: readEvents(logPath(o.cwd, o.issue)), work, profile: o.profile, spec: specOf(o.cwd, o.issue, o.profile.spec.dir), plan: settledPlan(o.cwd, o.issue), evidence, repos });
  const open = await o.github.pullRequestOf(o.cwd, branch, repos.home);
  if (open) {
    await o.github.updatePullRequest(o.cwd, open.number, { title, body }, repos.home);
    return { ...open, opened: false };
  }
  return { ...(await o.github.openPullRequest(o.cwd, { base: o.profile.defaultBranch, head: branch, title, body }, repos.home)), opened: true };
}
