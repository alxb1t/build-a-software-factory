import { dollars, oneLine, processes, table, totalCost } from "./body.ts";
import { LINES } from "./lines.ts";
import { fileSink, logPath, readEvents, type Event, type Sink } from "./log.ts";
import { PHASED } from "./next.ts";
import { PLAN } from "./planning.ts";
import type { GitHub } from "./ports/github.ts";
import type { Profile } from "./profile.ts";
import { forked, type Repos } from "./repos.ts";

export const COMMENT_POSTED = "comment.posted";

export type CommentSink = Sink & { flush(): Promise<void> };

const UPDATES = ["run.started", "station.finished", "halt", "wait", "run.finished"];

export function commentSink(o: { cwd: string; issue: string; profile: Profile; github: GitHub; repos?: Repos }): CommentSink {
  const wanted = /^\d+$/.test(o.issue) && o.profile.comment !== false;
  const on = wanted && !forked(o.repos);
  const repo = o.repos?.home;
  let untold = wanted && !on;
  let id: number | undefined;
  let queue = Promise.resolve();

  async function keep(body: string, event: Event): Promise<void> {
    const path = logPath(o.cwd, o.issue);
    id ??= readEvents(path).findLast((e) => e.event === COMMENT_POSTED)?.id as number | undefined;
    if (id !== undefined) return o.github.updateComment(o.cwd, id, body, repo);
    id = await o.github.postComment(o.cwd, Number(o.issue), body, repo);
    fileSink(path).write({ ts: event.ts, issue: event.issue, line: event.line, event: COMMENT_POSTED, id });
  }

  return {
    write(event) {
      if (!UPDATES.includes(event.event)) return;
      if (untold) console.error(`fx: no comment on the issue: it lives in ${o.repos?.issues}, not in this repository`);
      untold = false;
      if (!on) return;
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
    ...openQuestions(events),
    ...(url ? [`Pull request: ${url}`] : []),
    `Cost so far: ${dollars(totalCost(processes(events)))}`,
  ].join("\n") + "\n";
}

type Asked = { id: unknown; question: unknown; recommended: unknown };

function openQuestions(events: Event[]): string[] {
  const last = events.findLast((e) => ["halt", "wait", "run.finished", "run.started", "halt.cleared", "station.started"].includes(e.event));
  if (last?.event !== "wait" || last.station !== PLAN) return [];
  const asked = events.findLast((e) => e.event === "station.finished" && e.station === PLAN && e.status === "ask");
  const questions = (asked?.data as { questions?: Asked[] } | undefined)?.questions ?? [];
  if (questions.length === 0) return [];
  return ["Open questions:", "", ...questions.flatMap((q) => [`- Q${q.id} ${oneLine(String(q.question))}`, `  Recommended: ${oneLine(String(q.recommended))}`]), ""];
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
