import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { Check } from "./accept.ts";
import { readAnswers } from "./answers.ts";
import { readBrief } from "./brief.ts";
import { logPath, readEvents, type Log } from "./log.ts";
import type { Outcome } from "./next.ts";
import { workPath } from "./order.ts";
import { readPlanFile, type Fact, type Question } from "./planfile.ts";
import type { Ask } from "./ports/person.ts";
import type { PlanSource } from "./profile.ts";
import type { Listed } from "./sources.ts";

export const PLAN = "fx-plan";

export type PlanInput = { brief: string; path: string; plan?: string; answers?: string; round: number; rounds: number; sources?: Listed[] };

export type Where = { cwd: string; issue: string; profile: { plan: { rounds: number; sources?: PlanSource[] } } };

export const planPath = (cwd: string, issue: string) => join(dirname(workPath(cwd, issue)), "plan.md");
export const answersPath = (cwd: string, issue: string) => join(dirname(workPath(cwd, issue)), "answers.md");

const text = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

export function planRound(o: Where): number {
  const finished = readEvents(logPath(o.cwd, o.issue))
    .filter((e) => e.event === "station.finished" && e.station === PLAN && !e.manual && typeof (e.data as { round?: unknown } | undefined)?.round === "number");
  return Math.min(finished.length + 1, o.profile.plan.rounds);
}

export function planInput(o: Where, sources: Listed[] = []): PlanInput {
  const plan = text(planPath(o.cwd, o.issue));
  const answers = text(answersPath(o.cwd, o.issue));
  return {
    brief: readBrief(workPath(o.cwd, o.issue), ""), path: planPath(o.cwd, o.issue),
    ...(plan === undefined ? {} : { plan }), ...(answers === undefined ? {} : { answers }),
    round: planRound(o), rounds: o.profile.plan.rounds, sources,
  };
}

export const readPlan = (cwd: string, issue: string) => readPlanFile(readFileSync(planPath(cwd, issue), "utf8"), planPath(cwd, issue));

const unmoved: Check = {
  name: "unmoved",
  rule: "make no commit: HEAD stays where it was",
  run: async (c) => (c.after === c.before ? undefined : "the round moved HEAD: a plan makes no commit"),
};

const untouched: Check = {
  name: "clean",
  rule: "change no file in the repository: leave no uncommitted change and no untracked file",
  run: async (c) => ((await c.git.isClean(c.cwd)) ? undefined : "the round left changes in the tree"),
};

const plan: Check = {
  name: "plan",
  rule: "write the plan file named above, in the form of a plan: '# Plan: <title>', then '## Facts', '## Decisions' and '## Open'",
  run: async (c) => {
    if (!existsSync(planPath(c.cwd, c.issue))) return `no plan file at ${planPath(c.cwd, c.issue)}`;
    readPlan(c.cwd, c.issue);
    return undefined;
  },
};

const answered: Check = {
  name: "answered",
  needs: ["plan"],
  rule: "every answered question is a decision under its number, with the source `answered` for 'By: person' and `recommended` for 'By: recommended', and is not open any more",
  run: async (c) => {
    const read = readPlan(c.cwd, c.issue);
    const answers = readAnswers(answersPath(c.cwd, c.issue));
    const left = answers
      .filter((a) => !read.decisions.some((d) => d.n === a.n) || read.open.some((q) => q.n === a.n))
      .map((a) => `Q${a.n}`);
    if (left.length > 0) return `answered but not a decision under its number: ${left.join(", ")}`;
    const wrong = answers.flatMap((a) => {
      const source = a.by === "person" ? "answered" : "recommended";
      return read.decisions.filter((d) => d.n === a.n && d.source !== source).map((d) => `D${d.n} has the source '${d.source}', and should have '${source}'`);
    });
    return wrong.length === 0 ? undefined : wrong.join("; ");
  },
};

const MAX_NAMED = 5;

function originProblems(f: Fact, cwd: string, sources: string[]): string[] {
  if (!f.origin) return [`'${f.text}' ends with no ', in <file>' or ', from <source>'`];
  if ("from" in f.origin) return sources.includes(f.origin.from) ? [] : [`no source named '${f.origin.from}': name the issue or a source of the list`];
  return f.origin.in.flatMap((file) => {
    if (isAbsolute(file) || file.split("/").includes("..")) return [`${file} is not a path inside the checkout`];
    return existsSync(join(cwd, file)) ? [] : [`no file ${file} in the checkout`];
  });
}

const facts: Check = {
  name: "facts",
  needs: ["plan"],
  rule: "every fact ends with where it is from: ', in <file>' for a file of the checkout, or ', from <source>' for the issue or a source of the list",
  run: async (c) => {
    const sources = ["the issue", ...(c.profile.plan.sources ?? []).map((s) => s.name)];
    const found = readPlan(c.cwd, c.issue).cited.flatMap((f) => originProblems(f, c.cwd, sources).map((p) => `line ${f.line}: ${p}`));
    if (found.length === 0) return undefined;
    return `${found.slice(0, MAX_NAMED).join("; ")}${found.length > MAX_NAMED ? ` and ${found.length - MAX_NAMED} more` : ""}`;
  },
};

export const planChecks: Check[] = [unmoved, untouched, plan, facts, answered];

export const toAsk = (q: Question): Ask => ({ id: q.n, question: q.question, recommended: q.recommended, why: q.why });

export function settle(o: Where, log: Log, round: number): Outcome {
  const read = readPlan(o.cwd, o.issue);
  if (read.open.length === 0) {
    log("plan.settled", { decisions: read.decisions.length, rounds: round });
    return { station: PLAN, status: "done", why: `settled: ${read.decisions.length} decisions in ${round} rounds`, data: { round } };
  }
  if (round < o.profile.plan.rounds) {
    const questions = read.open.map(toAsk);
    log("plan.asked", { round, questions: questions.length });
    return { station: PLAN, status: "ask", why: `${questions.length} questions: fx answer ${o.issue}`, data: { round, questions } };
  }
  const needs = `answer the open questions in ${planPath(o.cwd, o.issue)} by hand and fx resume, or start the run anew`;
  return { station: PLAN, status: "halt", why: `the plan is not settled after ${o.profile.plan.rounds} rounds`, data: { round, needs } };
}
