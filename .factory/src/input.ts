// What a station is handed: the whole prompt text, built from its parts and nothing else.
import { CHANGE_ID } from "./change.ts";
import type { PlanInput } from "./planning.ts";
import { SIMPLIFY } from "./simplify.ts";
import type { Listed } from "./sources.ts";
export type InputParts = {
  prose: string;
  issue: string;
  line: string;
  station: string;
  phase?: { id: string; title: string; detail: string; proof?: "test" | "none" };
  work?: { title: string; brief: string };
  branch: string;
  base: string;
  from?: string;
  gate: string[];
  rules: string[];
  repoRules?: string[];
  rejected?: string;
  cut?: { brief: string; dir: string; held: string[]; plan?: string };
  plan?: PlanInput;
  answered?: { question: string; answer: string }[];
  extra?: string[];
  outcomePath: string;
};

const source = (s: Listed) => `${s.name}: ${s.about}; ${s.missing ? `not available: \`${s.where}\` does not exist` : `read \`${s.where}\``}`;

export function buildInput(p: InputParts): string {
  const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
  return [
    p.prose.trim(),
    "## Input",
    `Run: issue ${p.issue} on line ${p.line}`,
    p.phase ? `Station: ${p.station}, phase ${p.phase.id}: ${p.phase.title}` : `Station: ${p.station}`,
    p.phase?.detail,
    p.phase?.proof && (p.phase.proof === "test" ? "Proof: this phase needs a test that fails without its change" : "Proof: none, this phase needs no test"),
    p.work && `### Work order: ${p.work.title}`,
    p.work?.brief,
    p.cut && `### The issue\n\n${p.cut.brief.trim()}`,
    p.cut?.plan && `### The plan a person settled\n\n${p.cut.plan.trim()}\n\nBuild what the decisions say; where a decision and the issue differ, the decision holds.`,
    p.cut && `The change goes in \`${p.cut.dir}/<id>/\`: proposal.md, tasks.md and at least one specs/<capability>/spec.md. Its id matches \`${CHANGE_ID.source}\`; name it in the outcome's \`data.change\`.`,
    p.cut && `### What each phase will be held to\n\n${list(p.cut.held)}\n\nWrite no task that asks a builder to break one of these: a task that asks for a comment, for example, makes its phase fail.`,
    p.plan && `### The issue\n\n${p.plan.brief.trim()}`,
    p.plan && `### Sources\n\n${list(["the issue: above", "the code: the checkout", ...(p.plan.sources ?? []).map(source)])}`,
    p.plan && `Write the plan to \`${p.plan.path}\`, and change no other file.`,
    p.plan?.plan && `### The plan so far\n\n${p.plan.plan.trim()}`,
    p.plan?.answers && `### The answers so far\n\n${p.plan.answers.trim()}`,
    p.plan && `Round ${p.plan.round} of ${p.plan.rounds}`,
    p.plan && p.plan.round === p.plan.rounds && "This is the last round: ask nothing more. Settle every open point by its recommended answer, with the source `recommended`, and leave Open empty.",
    p.answered && p.answered.length > 0 && `### A person answered your question\n\n${p.answered.map((a) => `Question: ${a.question}\nAnswer: ${a.answer}`).join("\n\n")}\n\nThis is a decision: build on it, and do not ask it again.`,
    `Base commit: ${p.base}\nBranch: ${p.branch}`,
    p.station === SIMPLIFY && `The change to simplify starts from commit ${p.from ?? p.base}: git diff ${p.from ?? p.base}..HEAD`,
    ...(p.extra ?? []),
    `### Checks you can run, the same the script runs\n\n${list(p.gate.map((c) => `\`${c}\``))}`,
    p.rules.length > 0 && `### Rules the script holds the result to\n\n${list(p.rules)}`,
    p.repoRules && p.repoRules.length > 0 && `### Rules of this repository\n\n${list(p.repoRules)}`,
    p.rejected && `### Your last attempt was rejected\n\n${p.rejected}\n\nFix what is listed, then finish the job.`,
    "### Outcome",
    `When the job is finished, or you cannot go on, write one JSON object to \`${p.outcomePath}\`:`,
    `{"station": "${p.station}", "status": "done" | "halt" | "ask", "why": "<one line>", "data": {}}`,
    "Use halt when a person must act, and ask when you need a person's answer. Write nothing else there.",
  ].filter((part) => typeof part === "string" && part !== "").join("\n\n");
}
