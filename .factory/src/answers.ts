import { appendFileSync, existsSync, readFileSync } from "node:fs";
import type { PlanFile, Question } from "./planfile.ts";

export type By = "person" | "recommended";
export type Answer = { n: number; question: string; answer: string; by: By };

const QUESTION = /^### Q(\d+) (\S.*)$/;
const ANSWER = /^Answer:(.*)$/;
const BY = /^By:(.*)$/;

type Pending = { answer: Answer; line: number; wants: "Answer" | "By" };

export function appendAnswer(path: string, question: Question, text: string, by: By): void {
  const answer = text.split(/\s+/).filter(Boolean).join(" ");
  if (!answer) throw new Error(`Q${question.n} has an empty answer`);
  appendFileSync(path, `### Q${question.n} ${question.question}\nAnswer: ${answer}\nBy: ${by}\n\n`);
}

export function readAnswers(path: string): Answer[] {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").replaceAll("\r\n", "\n").split("\n");
  const fail = (n: number, problem: string): never => {
    throw new Error(`${path}:${n}: ${problem}`);
  };

  const answers = new Map<number, Answer>();
  let pending: Pending | undefined;
  const settle = () => {
    if (pending) fail(pending.line, `Q${pending.answer.n} has no '${pending.wants}:' line`);
  };

  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    if (!line.trim()) continue;
    if (line.startsWith("#")) {
      settle();
      const question = line.match(QUESTION) ?? fail(n, `not a question, '### Q<n> <question>': '${line}'`);
      pending = { answer: { n: Number(question[1]), question: question[2].trim(), answer: "", by: "person" }, line: n, wants: "Answer" };
    } else if (pending?.wants === "Answer") {
      const value = line.match(ANSWER) ?? fail(pending.line, `Q${pending.answer.n} has no 'Answer:' line`);
      if (!value[1].trim()) fail(n, `Q${pending.answer.n} has an empty 'Answer:'`);
      pending.answer.answer = value[1].trim();
      pending.wants = "By";
    } else if (pending?.wants === "By") {
      const value = line.match(BY) ?? fail(pending.line, `Q${pending.answer.n} has no 'By:' line`);
      const by = value[1].trim();
      if (by !== "person" && by !== "recommended") fail(n, `Q${pending.answer.n} 'By:' is ${JSON.stringify(by)}, not person or recommended`);
      pending.answer.by = by as By;
      answers.set(pending.answer.n, pending.answer);
      pending = undefined;
    } else {
      fail(n, `not part of an answer: '${line}'`);
    }
  }
  settle();
  return [...answers.values()];
}

export function unanswered(plan: PlanFile, answers: Answer[]): Question[] {
  return plan.open.filter((question) => !answers.some((answer) => answer.n === question.n));
}
