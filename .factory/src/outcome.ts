// A station leaves one outcome file; the script reads and checks it. A station's "done" is a
// claim in a file, never the fact: a missing or malformed file is a halt.
import { existsSync, readFileSync } from "node:fs";
import type { Outcome } from "./next.ts";

const STATUSES = ["done", "halt", "ask"];
const KEYS = ["station", "status", "why", "data"];

export function readOutcome(path: string, station: string): Outcome {
  if (!existsSync(path)) return halt(station);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return halt(station, "not JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return halt(station, "not an object");

  const o = raw as Record<string, unknown>;
  const unknown = Object.keys(o).find((key) => !KEYS.includes(key));
  if (unknown) return halt(station, `unknown key ${unknown}`);
  if (o.station !== station) return halt(station, `it is for station ${String(o.station)}`);
  if (!STATUSES.includes(o.status as string)) return halt(station, `status ${JSON.stringify(o.status)} is not done, halt or ask`);
  if (o.why !== undefined && typeof o.why !== "string") return halt(station, "why is not text");
  if (o.data !== undefined && (typeof o.data !== "object" || o.data === null || Array.isArray(o.data))) {
    return halt(station, "data is not an object");
  }
  const noChange = (o.data as Record<string, unknown> | undefined)?.noChange;
  if (noChange !== undefined && typeof noChange !== "boolean") return halt(station, "data.noChange is not true or false");
  return o as Outcome;
}

function halt(station: string, problem?: string): Outcome {
  const why = problem ? `the station wrote no outcome: ${problem}` : "the station wrote no outcome";
  return { station, status: "halt", why };
}
