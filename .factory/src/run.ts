// The driver: read the facts from the log, ask `next`, do what it says, log it, repeat.
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { answerPlan, answerStation, waitingOn, waitsOnPlan } from "./answering.ts";
import { checkLine, checkLogLine, checkStation } from "./check.ts";
import { COMMENT_POSTED } from "./comment.ts";
import { loadFacts } from "./facts.ts";
import { fileSink, logPath, openLog, readEvents, type Event, type Log, type Sink } from "./log.ts";
import { next, PHASED, type Decision, type Outcome } from "./next.ts";
import type { StationRunner } from "./ports/claude.ts";
import type { Exec } from "./ports/exec.ts";
import type { Git } from "./ports/git.ts";
import type { GitHub } from "./ports/github.ts";
import type { Person } from "./ports/person.ts";
import type { Profile } from "./profile.ts";
import { interrupted, putBack } from "./interrupted.ts";
import { noteWork } from "./plan.ts";
import { begin, logStart } from "./start.ts";
import { runStation } from "./station.ts";

export type RunOptions = {
  issue: string;
  line: string;
  profile: Profile;
  runner: StationRunner;
  /** Sinks besides the log file, which is always written: the run is read back from it. */
  sinks: Sink[];
  clock: () => Date;
  /** The target checkout. */
  cwd: string;
  github: GitHub;
  git: Git;
  exec: Exec;
  checks: boolean;
  person?: Person;
  activity?: (text: string) => void;
};

export async function run(o: RunOptions): Promise<Decision> {
  checkLine(o.line);
  return withLock(o, () => walk(o));
}

async function walk(o: RunOptions): Promise<Decision> {
  const path = logPath(o.cwd, o.issue);
  const startedOn = readEvents(path).find((e) => e.event === "run.started")?.line;
  checkLogLine(o.issue, o.line, startedOn);
  const log = openLog({ ...o, sinks: [fileSink(path), ...o.sinks] });
  let at = await begin(o, log);
  if (!startedOn) at = await logStart(o, log, at);

  for (;;) {
    noteWork(o, log);
    const events = readEvents(path);
    const facts = loadFacts(o.cwd, o.issue, o.line, events, o.profile.spec.dir);
    const decision = next(facts, o.profile.models);
    if (decision.kind === "station") {
      await runStation(o, log, { name: decision.station, model: decision.model, phase: decision.phase, manual: false, at });
      logged(path, decision.station);
      continue;
    }
    if (o.person && waitsOnPlan(decision)) {
      await answerPlan({ ...o, person: o.person }, log);
      continue;
    }
    const asked = o.person ? waitingOn(facts, decision) : undefined;
    if (asked) {
      await answerStation(o, asked, log);
      continue;
    }

    conclude(log, events, decision);
    return decision;
  }
}

/** The run stops here (halt, wait or done): log it, unless the log already ends this way. */
function conclude(log: Log, events: Event[], decision: Exclude<Decision, { kind: "station" }>): void {
  const [event, fields] = ending(decision);
  // A gate's events and a manual run's change nothing about where the run stands.
  const last = events.findLast((e) => !e.event.startsWith("gate.") && !e.manual && e.event !== "tree.restored" && e.event !== "work.read" && e.event !== COMMENT_POSTED);
  // Started again on a run that already ended this way: say so, log nothing new.
  if (last?.event !== event || last.why !== fields.why) log(event, fields);
}

/**
 * Run one station by hand (`fx station`). The station `next` names is one step of `run`, with the same events;
 * any other station is a manual run, which leaves the run's standing as it was.
 */
export async function runOneStation(o: RunOptions & { station: string; phase?: string }): Promise<Outcome> {
  checkLine(o.line);
  checkStation(o.station);
  return withLock(o, () => stepByHand(o));
}

async function stepByHand(o: RunOptions & { station: string; phase?: string }): Promise<Outcome> {
  const path = logPath(o.cwd, o.issue);
  const log = openLog({ ...o, sinks: [fileSink(path), ...o.sinks] });
  const startedOn = readEvents(path).find((e) => e.event === "run.started")?.line;
  checkLogLine(o.issue, o.line, startedOn);
  let at = await begin(o, log);
  const events = readEvents(path);
  const facts = loadFacts(o.cwd, o.issue, o.line, events, o.profile.spec.dir);
  const decision = next(facts, o.profile.models);
  const phase = o.station !== PHASED ? undefined : o.phase ?? (decision.kind === "station" && decision.station === PHASED ? decision.phase : facts.phases[0]?.id);
  const manual = !(decision.kind === "station" && decision.station === o.station && decision.phase === phase);
  // A manual run on an issue with no run does not tie it to this line.
  if (!startedOn && !manual) at = await logStart(o, log, at);
  if (startedOn || !manual) noteWork(o, log);

  const model = facts.phases.find((p) => p.id === phase)?.model ?? o.profile.models[o.station];
  const outcome = await runStation(o, log, { name: o.station, model, phase, manual, at });
  logged(path, o.station);
  if (!manual) {
    const after = readEvents(path);
    const d = next(loadFacts(o.cwd, o.issue, o.line, after, o.profile.spec.dir), o.profile.models);
    if (d.kind !== "station") conclude(log, after, d);
  }
  return outcome;
}

/** A station's own `station.finished` must be the log's last event, or the log cannot be written and a loop would repeat it. */
function logged(path: string, name: string): void {
  const last = readEvents(path).findLast((e) => e.event !== COMMENT_POSTED);
  if (last?.event !== "station.finished" || last.station !== name) throw new Error(`the event log could not be written: ${path}`);
}

/** One run at a time on an issue: `<issue>.lock` holds the process id; a lock whose process is gone is stale. */
export async function withLock<T>(o: { issue: string; cwd: string }, work: () => Promise<T>): Promise<T> {
  const path = logPath(o.cwd, o.issue).replace(/\.jsonl$/, ".lock");
  mkdirSync(dirname(path), { recursive: true });
  for (;;) {
    // The lock appears with its content, or not at all: the pid goes to a file beside it, which is linked into place.
    const temporary = `${path}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, String(process.pid));
      linkSync(temporary, path);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const text = readFileSync(path, "utf8");
      if (alive(text)) throw new Error(`issue ${o.issue} is already running (pid ${text})`);
      rmSync(path, { force: true });
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  try {
    return await work();
  } finally {
    rmSync(path, { force: true });
  }
}

/** A lock is stale when it holds no process id or that process is gone (ESRCH); any other error means it lives. */
function alive(text: string): boolean {
  if (!/^[1-9]\d*$/.test(text)) return false;
  try {
    process.kill(Number(text), 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export async function putTreeBack(o: { issue: string; cwd: string; clock: () => Date; git: Git }): Promise<void> {
  if (!interrupted(o.cwd, o.issue)) return;
  const path = logPath(o.cwd, o.issue);
  const line = readEvents(path).at(-1)?.line ?? "";
  await withLock(o, () => putBack(o, openLog({ issue: o.issue, line, clock: o.clock, sinks: [fileSink(path)] })));
}

/** A person cleared what stopped the run: the halted (or asking) station is run again. */
export function resume(o: { issue: string; cwd: string; clock: () => Date }): void {
  const path = logPath(o.cwd, o.issue);
  const events = readEvents(path);
  if (events.length === 0) throw new Error(`issue ${o.issue} has no run`);
  const { line } = events.at(-1)!;
  // Where the run stands, not what the log's last line is: a gate's events come after a halt.
  const decision = next(loadFacts(o.cwd, o.issue, line, events), {});
  if (decision.kind !== "halt" && decision.kind !== "wait") throw new Error(`issue ${o.issue} is not halted`);
  openLog({ issue: o.issue, line, clock: o.clock, sinks: [fileSink(path)] })("halt.cleared", { station: decision.station });
}

function ending(d: Exclude<Decision, { kind: "station" }>): [string, Record<string, unknown>] {
  if (d.kind === "halt") return ["halt", { station: d.station, why: d.why, needs: d.needs }];
  if (d.kind === "wait") return ["wait", { station: d.station, who: d.who, why: d.why }];
  return ["run.finished", {}];
}
