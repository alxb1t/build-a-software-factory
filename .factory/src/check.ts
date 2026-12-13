// What a name must be before it goes into a file path. A bad one is a usage error: nothing is touched.
import { LINES } from "./lines.ts";

export class UsageError extends Error {}

export function checkIssue(issue: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(issue)) {
    throw new UsageError(`not an issue name: ${JSON.stringify(issue)}`);
  }
  return issue;
}

export function checkStation(name: string): string {
  if (!Object.values(LINES).some((stations) => stations.includes(name))) throw new UsageError(`not a station of any line: ${JSON.stringify(name)}`);
  return name;
}

export function checkLine(line: string): string {
  if (!(line in LINES)) throw new UsageError(`unknown line: ${line} (one of ${Object.keys(LINES).join(", ")})`);
  return line;
}

/** The log's line wins: a run that started on one line is not touched on another. */
export function checkLogLine(issue: string, line: string, startedOn: string | undefined): void {
  if (startedOn && startedOn !== line) throw new UsageError(`issue ${issue} is on line ${startedOn}`);
}
