import { existsSync } from "node:fs";
import { readAnswers, type Answer } from "./answers.ts";
import { logPath, readEvents } from "./log.ts";
import type { Decision } from "./planfile.ts";
import { answersPath, planPath, readPlan } from "./planning.ts";

export type DecidedBy = "the issue" | "a person" | "recommended";
export type Settled = { facts: string[]; decisions: (Decision & { by: DecidedBy })[]; rounds: number };

export function decidedBy(d: Decision, answers: Answer[]): DecidedBy {
  const answer = answers.find((a) => a.n === d.n);
  if (answer) return answer.by === "person" ? "a person" : "recommended";
  return d.source === "from the issue" ? "the issue" : d.source === "answered" ? "a person" : "recommended";
}

export function settledPlan(cwd: string, issue: string): Settled | undefined {
  const settled = readEvents(logPath(cwd, issue)).findLast((e) => e.event === "plan.settled");
  if (!settled || !existsSync(planPath(cwd, issue))) return undefined;
  const plan = readPlan(cwd, issue);
  const answers = readAnswers(answersPath(cwd, issue));
  return { facts: plan.facts, decisions: plan.decisions.map((d) => ({ ...d, by: decidedBy(d, answers) })), rounds: Number(settled.rounds) };
}

export function planText(s: Settled): string {
  return [
    "Facts:", "", ...s.facts.map((f) => `- ${f}`), "",
    "Decisions:", "", ...s.decisions.map((d) => `- D${d.n} ${d.point}: ${d.answer} (${d.source})`),
  ].join("\n");
}
