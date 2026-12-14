import { appendAnswer, readAnswers, unanswered, type By } from "./answers.ts";
import { appendAsked, askedPath, named, PROPOSED } from "./asked.ts";
import type { Log } from "./log.ts";
import type { Decision, Facts } from "./next.ts";
import type { Question } from "./planfile.ts";
import { answersPath, PLAN, planRound, readPlan, toAsk, type Where } from "./planning.ts";
import type { Person, StationAsk } from "./ports/person.ts";

export const waitsOnPlan = (d: Decision): boolean => d.kind === "wait" && d.station === PLAN;

export function openQuestions(cwd: string, issue: string): Question[] {
  return unanswered(readPlan(cwd, issue), readAnswers(answersPath(cwd, issue)));
}

export async function answerPlan(o: Where & { person?: Person }, log: Log): Promise<string> {
  const given: { id: number; by: By }[] = [];
  try {
    for (const q of openQuestions(o.cwd, o.issue)) {
      const typed = o.person ? (await o.person.ask(toAsk(q))).trim() : "";
      const by: By = typed ? "person" : "recommended";
      appendAnswer(answersPath(o.cwd, o.issue), q, typed || q.recommended, by);
      given.push({ id: q.n, by });
    }
  } finally {
    o.person?.close();
  }
  log("plan.answered", { answers: given });
  log("halt.cleared", { station: PLAN });
  return `issue ${o.issue}: ${given.length} answers written; fx run goes on with round ${planRound(o)}`;
}

export function waitingOn(facts: Facts, d: Decision): StationAsk | undefined {
  if (d.kind !== "wait" || d.station === undefined || d.station === PLAN) return undefined;
  const phase = facts.history.findLast((o) => o.station === d.station && o.status === "ask")?.phase;
  return { station: d.station, ...(phase === undefined ? {} : { phase }), question: d.why };
}

export async function answerStation(o: { cwd: string; issue: string; person?: Person; say?: string }, asked: StationAsk, log: Log): Promise<string> {
  let typed = o.say ?? "";
  if (o.say === undefined && o.person) {
    try {
      typed = await o.person.ask(asked);
    } finally {
      o.person.close();
    }
  }
  const by: By = typed.trim() ? "person" : "recommended";
  appendAsked(askedPath(o.cwd, o.issue), { ...asked, answer: by === "person" ? typed : PROPOSED, by });
  log("station.answered", { station: asked.station, phase: asked.phase, by });
  log("halt.cleared", { station: asked.station });
  return `issue ${o.issue}: answer written; fx run goes on with ${named(asked)}`;
}

export function notWaiting(issue: string, d: Decision): string {
  const on = d.kind === "halt" ? `it is halted at ${d.station ?? "its start"}` : "it waits on nothing";
  return `issue ${issue} waits on no question: ${on}`;
}
