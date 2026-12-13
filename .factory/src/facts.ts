// The facts `next` is given: the history read back from the event log, the phases from the work order.
import type { Event } from "./log.ts";
import type { Facts, Outcome } from "./next.ts";
import { currentWork, workPath } from "./order.ts";
import { SPEC_DIR } from "./profile.ts";

export function readFacts(line: string, events: Event[], phases: Facts["phases"] = [], work?: string): Facts {
  let history: Outcome[] = [];
  for (const e of events) {
    // A station run by hand out of turn (manual) does not change where the run stands.
    if (e.event === "station.finished" && !e.manual) history.push(outcomeOf(e));
    // A person cleared the halt: the halted (or asking) station is run again.
    if (e.event === "halt.cleared") history = history.filter((o) => o.status === "done");
  }
  return work === undefined ? { line, history, phases } : { line, history, phases, work };
}

export function loadFacts(cwd: string, issue: string, line: string, events: Event[], dir = SPEC_DIR): Facts {
  const path = workPath(cwd, issue);
  const read = events.find((e) => e.event === "work.read");
  const listed = read ? (read.phases as { id: string; model?: string }[]) : currentWork(cwd, issue, dir)?.phases ?? [];
  const phases = listed.map(({ id, model }) => (model ? { id, model } : { id }));
  return readFacts(line, events, phases, path);
}

function outcomeOf(e: Event): Outcome {
  const outcome: Outcome = { station: String(e.station), status: e.status as Outcome["status"] };
  if (typeof e.why === "string") outcome.why = e.why;
  if (e.data && typeof e.data === "object") outcome.data = e.data as Record<string, unknown>;
  if (typeof e.phase === "string") outcome.phase = e.phase;
  return outcome;
}
