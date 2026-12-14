import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { By } from "./answers.ts";
import { workPath } from "./order.ts";

export type Asked = { station: string; phase?: string; question: string; answer: string; by: By };

export const PROPOSED = "Go on with the answer you proposed.";

export const askedPath = (cwd: string, issue: string) => join(dirname(workPath(cwd, issue)), "asked.md");

export const named = (a: { station: string; phase?: string }) => `${a.station}${a.phase === undefined ? "" : ` phase ${a.phase}`}`;

const oneLine = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");

const HEADING = /^### (\S+)(?: phase (\S+))?$/;
const FIELDS = ["Question", "Answer", "By"] as const;

export function appendAsked(path: string, a: Asked): void {
  const answer = oneLine(a.answer);
  if (!answer) throw new Error(`${named(a)} has an empty answer`);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `### ${named(a)}\nQuestion: ${oneLine(a.question)}\nAnswer: ${answer}\nBy: ${a.by}\n\n`);
}

export function readAsked(path: string): Asked[] {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").replaceAll("\r\n", "\n").split("\n").map((text, i) => ({ text, n: i + 1 })).filter((l) => l.text.trim());
  const fail = (n: number, problem: string): never => {
    throw new Error(`${path}:${n}: ${problem}`);
  };
  const asked: Asked[] = [];
  for (let i = 0; i < lines.length; i += 4) {
    const head = lines[i];
    const heading = head.text.match(HEADING) ?? fail(head.n, `not a station, '### <station>' or '### <station> phase <id>': '${head.text}'`);
    const values = FIELDS.map((field, k) => {
      const line = lines[i + 1 + k] ?? fail(lines.at(-1)!.n, `${heading[1]} has no '${field}:' line`);
      const value = line.text.startsWith(`${field}:`) ? line.text.slice(field.length + 1).trim() : fail(line.n, `${heading[1]} has no '${field}:' line`);
      return value || fail(line.n, `${heading[1]} has an empty '${field}:'`);
    });
    const [question, answer, by] = values;
    if (by !== "person" && by !== "recommended") fail(lines[i + 3].n, `${heading[1]} 'By:' is ${JSON.stringify(by)}, not person or recommended`);
    asked.push({ station: heading[1], ...(heading[2] === undefined ? {} : { phase: heading[2] }), question, answer, by: by as By });
  }
  return asked;
}

export function answersTo(asked: Asked[], station: string, phase: string | undefined): { question: string; answer: string }[] {
  return asked.filter((a) => a.station === station && a.phase === phase).map(({ question, answer }) => ({ question, answer }));
}
