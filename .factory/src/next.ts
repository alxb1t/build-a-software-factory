// What happens next on a run: facts in, one decision out.
// Pure: it reads no file, runs no process and reads no clock.
import { LINES } from "./lines.ts";

/** What a station leaves behind: one JSON file the script reads. */
export type Outcome = {
  station: string;
  status: "done" | "halt" | "ask";
  why?: string;
  data?: Record<string, unknown>;
  /** Set by the script from the event, never by the model. */
  phase?: string;
};

/** What `next` is given. Later iterations add sources (git, the pull request). */
export interface Facts {
  line: string;
  /** The run's station outcomes so far, in order, read back from the event log. */
  history: Outcome[];
  /** The work order's phases, empty when there is none. */
  phases: { id: string; model?: string }[];
  /** Where the work order is, for the halt that asks for one. */
  work?: string;
}

export type Decision =
  | { kind: "station"; station: string; phase?: string; model?: string }
  | { kind: "wait"; who: string; why: string; station?: string }
  | { kind: "halt"; why: string; needs: string; station?: string } // a person must act; `needs` says what
  | { kind: "done" };

export function next(facts: Facts, models: Record<string, string>): Decision {
  const stations = LINES[facts.line];
  if (!stations) {
    return { kind: "halt", why: `unknown line: ${facts.line}`, needs: `a line that exists: ${Object.keys(LINES).join(", ")}` };
  }

  const station = stations.find((s) => !isDone(facts, s));
  if (!station) return { kind: "done" };
  if (station === PHASED) return nextPhase(facts, models);

  const latest = facts.history.findLast((o) => o.station === station);
  const model = models[station];
  return stopped(station, latest) ?? (model ? { kind: "station", station, model } : { kind: "station", station });
}

export const PHASED = "fx-build";

function isDone(facts: Facts, station: string): boolean {
  if (station !== PHASED) return facts.history.some((o) => o.station === station && o.status === "done");
  return facts.phases.length > 0 && facts.phases.every((p) => phaseDone(facts, p.id));
}

function phaseDone(facts: Facts, id: string): boolean {
  return facts.history.some((o) => o.station === PHASED && o.phase === id && o.status === "done");
}

function nextPhase(facts: Facts, models: Record<string, string>): Decision {
  const phase = facts.phases.find((p) => !phaseDone(facts, p.id));
  if (!phase) return { kind: "halt", station: PHASED, why: "no work order", needs: `a work order at ${facts.work ?? "the run's work.md"}` };
  const latest = facts.history.findLast((o) => o.station === PHASED && o.phase === phase.id);
  const model = phase.model ?? models[PHASED];
  return stopped(PHASED, latest) ?? { kind: "station", station: PHASED, phase: phase.id, ...(model ? { model } : {}) };
}

function stopped(station: string, latest: Outcome | undefined): Decision | undefined {
  if (latest?.status === "halt") {
    const needs = typeof latest.data?.needs === "string" ? latest.data.needs : "a person to clear the cause, then fx resume";
    return { kind: "halt", station, why: latest.why ?? "halted", needs };
  }
  if (latest?.status === "ask") return { kind: "wait", station, who: "person", why: latest.why ?? "a question" };
  return undefined;
}
