import { readAnswers, unanswered } from "./answers.ts";
import { dollars, oneLine, processes, table, totalCost } from "./body.ts";
import { LIMIT } from "./fit.ts";
import { LINES } from "./lines.ts";
import { fileSink, logPath, readEvents, type Event, type Sink } from "./log.ts";
import { PHASED } from "./next.ts";
import type { PlanFile } from "./planfile.ts";
import { answersPath, PLAN, readPlan } from "./planning.ts";
import type { GitHub } from "./ports/github.ts";
import type { Profile } from "./profile.ts";
import { forked, type Repos } from "./repos.ts";
import { decidedBy } from "./settled.ts";

export const COMMENT_POSTED = "comment.posted";

export type CommentSink = Sink & { flush(): Promise<void> };

const UPDATES = ["run.started", "station.finished", "halt", "wait", "run.finished", "plan.asked", "plan.answered", "plan.settled"];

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
      const body = render(o, event.line, readEvents(logPath(o.cwd, o.issue)));
      queue = queue.then(() => keep(body, event)).catch((error: Error) => console.error(`fx: the issue comment failed: ${error.message}`));
    },
    flush: () => queue,
  };
}

type Where = { cwd: string; issue: string; profile: Profile };

function render(o: Where, line: string, events: Event[]): string {
  const url = events.findLast((e) => e.event === "release.pr")?.url;
  const stands = events.findLast(ofPlan);
  const round = stands && roundOf(stands);
  const plan = round === undefined ? undefined : readable(o);
  const body = (kept: number) => [
    `**${line}**: ${state(events)}`,
    "",
    ...table(["Station", "Status", "Why"], rows(line, events)),
    "",
    ...(plan ? planSection(o, events, plan, Number(round), kept) : openQuestions(events)),
    ...(url ? [`Pull request: ${url}`] : []),
    `Cost so far: ${dollars(totalCost(processes(events)))}`,
  ].join("\n") + "\n";
  let kept = plan?.facts.length ?? 0;
  let text = body(kept);
  while (text.length > LIMIT && kept > 0) text = body(--kept);
  return text;
}

const ofPlan = (e: Event) => ["plan.asked", "plan.settled"].includes(e.event) || (["station.started", "station.finished"].includes(e.event) && e.station === PLAN);

function roundOf(e: Event): unknown {
  if (e.event === "station.finished") return (e.data as { round?: unknown } | undefined)?.round;
  return e.round ?? e.rounds;
}

function asking(events: Event[]): boolean {
  const last = events.findLast((e) => e.event === "halt" || ofPlan(e));
  return last?.event === "plan.asked" || (last?.event === "station.finished" && last.status === "ask");
}

function readable(o: Where): PlanFile | undefined {
  try {
    return readPlan(o.cwd, o.issue);
  } catch {
    return undefined;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function planSection(o: Where, events: Event[], plan: PlanFile, round: number, kept: number): string[] {
  const answers = readAnswers(answersPath(o.cwd, o.issue));
  const settled = events.findLast((e) => e.event === "plan.settled");
  const open = asking(events) ? unanswered(plan, answers) : [];
  const left = plan.facts.length - kept;
  return [
    "### The plan",
    "",
    settled ? `Settled in ${plural(Number(settled.rounds), "round")}` : `Round ${round} of ${o.profile.plan.rounds}`,
    "",
    ...(plan.decisions.length === 0 ? [] : [...table(["Point", "Decision", "By"], plan.decisions.map((d) => [d.point, d.answer, decidedBy(d, answers)])), ""]),
    ...(open.length === 0 ? [] : [
      "**Open**",
      "",
      ...open.flatMap((q) => [`- Q${q.n} ${oneLine(q.question)}`, `  Recommended: ${oneLine(q.recommended)}`, `  Why: ${oneLine(q.why)}`]),
      "",
      `Answer with fx answer ${o.issue}, in the checkout the run is in.`,
      "",
    ]),
    ...(plan.facts.length === 0 ? [] : [
      `<details><summary>${plural(plan.facts.length, "fact")}</summary>`,
      "",
      ...plan.facts.slice(0, kept).map((f) => `- ${oneLine(f)}`),
      ...(left === 0 ? [] : [`(${plural(left, "fact")} left out: the comment would pass GitHub's limit; the whole plan is in the run's files)`]),
      "",
      "</details>",
      "",
    ]),
  ];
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
