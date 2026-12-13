import { dollars, oneLine, processes, table, totalCost } from "./body.ts";
import { LINES } from "./lines.ts";
import { fileSink, logPath, readEvents, type Event, type Sink } from "./log.ts";
import { PHASED } from "./next.ts";
import type { GitHub } from "./ports/github.ts";
import type { Profile } from "./profile.ts";

export const COMMENT_POSTED = "comment.posted";

export type CommentSink = Sink & { flush(): Promise<void> };

const UPDATES = ["run.started", "station.finished", "halt", "wait", "run.finished"];

export function commentSink(o: { cwd: string; issue: string; profile: Profile; github: GitHub }): CommentSink {
  const on = /^\d+$/.test(o.issue) && o.profile.comment !== false;
  let id: number | undefined;
  let queue = Promise.resolve();

  async function keep(body: string, event: Event): Promise<void> {
    const path = logPath(o.cwd, o.issue);
    id ??= readEvents(path).findLast((e) => e.event === COMMENT_POSTED)?.id as number | undefined;
    if (id !== undefined) return o.github.updateComment(o.cwd, id, body);
    id = await o.github.postComment(o.cwd, Number(o.issue), body);
    fileSink(path).write({ ts: event.ts, issue: event.issue, line: event.line, event: COMMENT_POSTED, id });
  }

  return {
    write(event) {
      if (!on || !UPDATES.includes(event.event)) return;
      const body = render(event.line, readEvents(logPath(o.cwd, o.issue)));
      queue = queue.then(() => keep(body, event)).catch((error: Error) => console.error(`fx: the issue comment failed: ${error.message}`));
    },
    flush: () => queue,
  };
}

function render(line: string, events: Event[]): string {
  const url = events.findLast((e) => e.event === "release.pr")?.url;
  return [
    `**${line}**: ${state(events)}`,
    "",
    ...table(["Station", "Status", "Why"], rows(line, events)),
    "",
    ...(url ? [`Pull request: ${url}`] : []),
    `Cost so far: ${dollars(totalCost(processes(events)))}`,
  ].join("\n") + "\n";
}

function state(events: Event[]): string {
  const last = events.findLast((e) => ["halt", "wait", "run.finished", "run.started", "halt.cleared"].includes(e.event) || (e.event === "station.started" && !e.manual));
  if (last?.event === "halt") return `halted: ${oneLine(String(last.why))}`;
  if (last?.event === "wait") return "waiting";
  return last?.event === "run.finished" ? "done" : "running";
}

function rows(line: string, events: Event[]): unknown[][] {
  const finished = events.filter((e) => e.event === "station.finished" && !e.manual);
  const phases = (events.find((e) => e.event === "work.read")?.phases ?? []) as { id: string }[];
  return (LINES[line] ?? []).flatMap((station) => {
    const ids = station === PHASED && phases.length > 0 ? phases.map((p) => p.id) : [undefined];
    return ids.map((id) => {
      const last = finished.findLast((e) => e.station === station && (id === undefined || e.phase === id));
      return [id === undefined ? station : `${station} ${id}`, last?.status ?? "-", last?.why];
    });
  });
}
