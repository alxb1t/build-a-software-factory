import { appendAnswer, readAnswers, unanswered, type By } from "./answers.ts";
import type { Log } from "./log.ts";
import type { Decision } from "./next.ts";
import type { Question } from "./planfile.ts";
import { answersPath, PLAN, planRound, readPlan, toAsk, type Where } from "./planning.ts";
import type { Person } from "./ports/person.ts";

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

export function notWaiting(issue: string, d: Decision): string {
  const on = d.kind === "wait" ? `it waits on ${d.station ?? d.who}` : d.kind === "halt" ? `it is halted at ${d.station ?? "its start"}` : "it waits on nothing";
  return `issue ${issue} does not wait on ${PLAN}: ${on}`;
}
