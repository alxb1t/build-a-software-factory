// One station run: its prompt built, the runner called, the outcome read and logged.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accept, checksFor, noChangeChecks } from "./accept.ts";
import { acceptedChange } from "./change.ts";
import { startedFrom } from "./before.ts";
import type { Where } from "./branch.ts";
import { checkIssue, checkStation } from "./check.ts";
import { converge } from "./converge.ts";
import { CUT, cutChecks, cutInput } from "./cut.ts";
import { answersTo, askedPath, readAsked } from "./asked.ts";
import { buildInput } from "./input.ts";
import { keepOrDrop, SIMPLIFY } from "./simplify.ts";
import { logPath, type Log } from "./log.ts";
import { PHASED, type Outcome } from "./next.ts";
import { currentWork } from "./order.ts";
import { changed, CHANGED, changedNeeds } from "./plan.ts";
import { PLAN, planChecks, planInput, planRound, settle } from "./planning.ts";
import { readOutcome } from "./outcome.ts";
import { release, RELEASE } from "./release.ts";
import { restore } from "./restore.ts";
import { fetchSources, type Listed } from "./sources.ts";
import { CONVERGE } from "./review.ts";
import { phaseGate } from "./step.ts";
import { finishTick, tickPhase } from "./tick.ts";
import type { StationResult } from "./ports/claude.ts";
import type { RunOptions } from "./run.ts";
import type { Phase, Work } from "./work.ts";

const STATIONS_DIR = fileURLToPath(new URL("../stations/", import.meta.url));

export type Call = { name: string; model?: string; phase?: string; manual: boolean; at: Where };

export async function runStation(o: RunOptions, log: Log, call: Call): Promise<Outcome> {
  const { name } = call;
  const mark = { ...(call.phase === undefined ? {} : { phase: call.phase }), ...(call.manual ? { manual: true } : {}) };
  const tag = { station: name, ...(call.phase === undefined ? {} : { phase: call.phase }) };
  if (changed(o)) {
    log("station.finished", { station: name, status: "halt", why: CHANGED.why, data: { needs: changedNeeds(o) }, ...mark });
    return { station: name, status: "halt", why: CHANGED.why, data: { needs: changedNeeds(o) }, ...(call.phase === undefined ? {} : { phase: call.phase }) };
  }
  if (name === CONVERGE && o.checks) return converge(o, log, call, mark);
  if (name === RELEASE && o.checks) return release(o, log, call, mark);
  const finished = name === PHASED && call.phase !== undefined && o.checks ? await finishTick(o, log, call.phase) : undefined;
  if (finished) {
    log("station.finished", { station: name, status: finished.status, why: finished.why, data: finished.data, ...mark });
    return finished;
  }
  const work = currentWork(o.cwd, o.issue, o.profile.spec.dir);
  const phase = call.phase === undefined ? undefined : work?.phases.find((p) => p.id === call.phase);
  const checks = !o.checks ? [] : name === CUT ? cutChecks(o.profile) : name === PLAN ? planChecks : checksFor(name, o.profile, phase, acceptedChange(o.cwd, o.issue) !== undefined);
  const first = name === PLAN ? undefined : startedFrom(logPath(o.cwd, o.issue), name, call.phase);
  const before = checks.length > 0 ? first ?? await o.git.head(o.cwd) : "";
  const sources = name === PLAN ? await fetchSources(o, log) : [];
  let rejected: string | undefined;
  let spent = false;

  for (let attempt = 1; ; attempt++) {
    const model = attempt > 1 && o.profile.models.escalate ? o.profile.models.escalate : call.model;
    log("station.started", { station: name, ...mark, attempt, model, ...(before ? { before } : {}) });
    const round = name === PLAN ? planRound(o) : 0;
    let { outcome, result } = await once(o, call, { model, work, phase, sources }, checks.map((c) => c.rule), rejected);

    const check = async () => {
      const gate = phaseGate(o);
      const after = await o.git.head(o.cwd);
      const noChange = name === PHASED && outcome.data?.noChange === true;
      const { failed, skipped, notes } = await accept(noChange ? noChangeChecks : checks, { git: o.git, exec: o.exec, cwd: o.cwd, issue: o.issue, profile: o.profile, before, after, branch: call.at.branch, gate, phase, data: outcome.data });
      log("station.checked", { ...tag, attempt, ok: failed.length === 0, failed, skipped, ...notes, ...(noChange ? { noChange } : {}) });
      if (name === CUT && failed.length === 0) log("cut.accepted", { change: outcome.data?.change, phases: notes.phases });
      return failed;
    };
    if (name === SIMPLIFY && checks.length > 0) outcome = await keepOrDrop(o, log, call.at.branch, before, outcome, outcome.status === "done" ? await check() : []);
    else if ((outcome.status === "done" || (name === PLAN && outcome.status === "ask")) && checks.length > 0) {
      const failed = await check();
      if (failed.length > 0) {
        rejected = failed.map((f) => `${f.check}: ${f.why}`).join("\n");
        if (name === PLAN) await restore(o.git, o.cwd, call.at.branch, before);
        log("station.rejected", { ...tag, attempt, why: rejected, ...result });
        if (attempt < o.profile.attempts) continue;
        outcome = { station: name, status: "halt", why: rejected.replaceAll("\n", "; "), data: { needs: "fix the cause, then fx resume" } };
        spent = true;
      } else if (name === PLAN) {
        outcome = settle(o, log, round);
      } else if (name === PHASED && call.phase !== undefined) {
        const why = await tickPhase(o, log, call.phase);
        if (why !== undefined) outcome = { station: name, status: "halt", why, data: { needs: "fix the cause, then fx resume" } };
      }
    }

    const { costUsd, tokensIn, tokensOut, cacheRead, cacheWrite, ...unbilled } = result;
    log("station.finished", { station: name, status: outcome.status, why: outcome.why, ...(spent ? unbilled : result), data: outcome.data, ...mark, attempt });
    return { ...outcome, ...(call.phase === undefined ? {} : { phase: call.phase }) };
  }
}

async function once(o: RunOptions, call: Call, given: { model: string | undefined; work: Work | undefined; phase: Phase | undefined; sources: Listed[] }, rules: string[], rejected?: string): Promise<{ outcome: Outcome; result: StationResult }> {
  const { name } = call;
  const outcomePath = join(o.cwd, ".tmp", "factory", "runs", checkIssue(o.issue), `${checkStation(name)}.outcome.json`);
  mkdirSync(dirname(outcomePath), { recursive: true });
  rmSync(outcomePath, { force: true }); // an outcome left by an earlier attempt is not this one's
  const prosePath = join(STATIONS_DIR, `${name}.md`);
  if (!existsSync(prosePath) && name !== RELEASE) return { outcome: { station: name, status: "halt", why: `no station prose at ${prosePath}` }, result: { exitCode: 0, seconds: 0 } };

  let result: StationResult = { exitCode: 0, seconds: 0 };
  try {
    const prompt = buildInput({
      prose: existsSync(prosePath) ? readFileSync(prosePath, "utf8") : "", issue: o.issue, line: o.line, station: name,
      phase: given.phase, work: given.work, ...call.at, ...(name === CUT ? { cut: cutInput(o) } : {}), ...(name === PLAN ? { plan: planInput(o, given.sources) } : {}),
      answered: answersTo(readAsked(askedPath(o.cwd, o.issue)), name, call.phase), gate: o.profile.gate.phase, rules, repoRules: o.profile.rules, rejected, outcomePath,
    });
    result = await o.runner({ station: name, prompt, model: given.model, cwd: o.cwd, outcomePath, tools: o.profile.tools, onActivity: o.activity });
    let outcome = readOutcome(outcomePath, name);
    if (outcome.status === "halt") outcome.why ??= "the station halted with no reason";
    if (result.exitCode !== 0 || result.isError) outcome = failed(outcome, result, o.profile.stationTimeoutMinutes);
    return { outcome, result };
  } catch (error) {
    return { outcome: { station: name, status: "halt", why: `the runner failed: ${(error as Error).message}` }, result };
  }
}

/** The process failed or the model reported an error: whatever the outcome file says, the station halts. */
function failed(outcome: Outcome, result: StationResult, timeoutMinutes: number): Outcome {
  const timedOut = result.exitCode === 124;
  const code = result.exitCode !== 0 ? ` (exit code ${result.exitCode})` : "";
  if (outcome.status === "halt" && !timedOut) return { ...outcome, why: `${outcome.why}${code}` };
  const why = timedOut
    ? `the station timed out after ${timeoutMinutes} minutes`
    : result.exitCode !== 0 ? `the station's process failed${code}` : "the model run reported an error";
  return { station: outcome.station, status: "halt", why, data: { ...outcome.data, outcomeStatus: outcome.status } };
}
