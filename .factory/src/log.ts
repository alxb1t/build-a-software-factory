// The event log: JSON lines, appended. Only the script writes it.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkIssue } from "./check.ts";

export type Event = { ts: string; issue: string; line: string; event: string; [field: string]: unknown };

/** Where events go. A run may have several; the file sink is the one that is read back. */
export type Sink = { write(event: Event): void };

export type Log = (event: string, fields: Record<string, unknown>) => void;

export function logPath(cwd: string, issue: string): string {
  return join(cwd, ".tmp", "factory", "runs", `${checkIssue(issue)}.jsonl`);
}

export function fileSink(path: string): Sink {
  return {
    write(event) {
      mkdirSync(dirname(path), { recursive: true });
      // A last line cut short by a failed write must not swallow this event.
      const text = existsSync(path) ? readFileSync(path, "utf8") : "";
      const torn = text !== "" && !text.endsWith("\n");
      appendFileSync(path, (torn ? "\n" : "") + JSON.stringify(event) + "\n");
    },
  };
}

const warned = new Set<string>();

/** The events of a log. A line that is not an event is skipped, with one warning for each file and line. */
export function readEvents(path: string): Event[] {
  if (!existsSync(path)) return [];
  const events: Event[] = [];
  readFileSync(path, "utf8").split("\n").forEach((text, i) => {
    if (!text) return;
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {}
    if (typeof event === "object" && event !== null && typeof (event as Event).event === "string") {
      events.push(event as Event);
    } else if (!warned.has(`${path}:${i + 1}`)) {
      warned.add(`${path}:${i + 1}`);
      console.error(`fx: skipping line ${i + 1} of ${path}: it is not an event`);
    }
  });
  return events;
}

/** A function that stamps an event and hands it to every sink. A sink that throws never fails the run. */
export function openLog(run: { issue: string; line: string; clock: () => Date; sinks: Sink[] }): Log {
  return (event, fields) => {
    const stamped: Event = { ts: run.clock().toISOString(), issue: run.issue, line: run.line, event, ...fields };
    for (const sink of run.sinks) {
      try {
        sink.write(stamped);
      } catch (error) {
        console.error(`fx: a log sink failed on ${event}: ${(error as Error).message}`);
      }
    }
  };
}
