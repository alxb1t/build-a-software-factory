import { readEvents } from "./log.ts";

export function startedFrom(path: string, station: string, phase?: string): string | undefined {
  let before: string | undefined;
  for (const e of readEvents(path)) {
    if (e.station !== station || e.phase !== phase || e.manual) continue;
    if (e.event === "station.started" && before === undefined && typeof e.before === "string") before = e.before;
    if (e.event === "station.finished" && e.status === "done") before = undefined;
  }
  return before;
}
