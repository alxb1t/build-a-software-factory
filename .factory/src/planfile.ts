export type Source = "from the issue" | "answered" | "recommended";
export type Decision = { n: number; point: string; answer: string; source: Source };
export type Question = { n: number; question: string; recommended: string; why: string };
export type Origin = { in: string[] } | { from: string };
export type Fact = { line: number; text: string; origin?: Origin };
export type PlanFile = { title: string; facts: string[]; cited: Fact[]; decisions: Decision[]; open: Question[] };

const SECTIONS = ["Facts", "Decisions", "Open"] as const;
const MAX_OPEN = 5;

const TITLE = /^# Plan:(.*)$/;
const SECTION = /^## (.*)$/;
const FACT = /^- (\S.*)$/;
const DECISION = /^- D(\d+) (\S.*?): (\S.*) \((from the issue|answered|recommended)\)$/;
const QUESTION = /^### Q(\d+) (\S.*)$/;
const RECOMMENDED = /^Recommended:(.*)$/;
const WHY = /^Why:(.*)$/;

type Pending = { question: Question; line: number; wants: "Recommended" | "Why" };

export function readPlanFile(text: string, path: string): PlanFile {
  const lines = text.replaceAll("\r\n", "\n").replace(/\s+$/, "").split("\n");
  const fail = (n: number, problem: string): never => {
    throw new Error(`${path}:${n}: ${problem}`);
  };

  const first = lines.findIndex((line) => line.trim());
  const title = first === 0 ? lines[0].match(TITLE)?.[1].trim() : undefined;
  if (!title) fail(1, "no title: the first line must be '# Plan: <title>'");

  const plan: PlanFile = { title: title as string, facts: [], cited: [], decisions: [], open: [] };
  const used = new Map<number, string>();
  let section = -1;
  let pending: Pending | undefined;
  const settle = () => {
    if (!pending) return;
    fail(pending.line, `Q${pending.question.n} has no '${pending.wants}:' line`);
  };
  const number = (n: number, id: number, kind: "D" | "Q") => {
    const other = used.get(id);
    if (other) fail(n, `number ${id} is used twice: ${other} and ${kind}${id}`);
    used.set(id, `${kind}${id}`);
  };

  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    if (i === 0 || !line.trim()) continue;

    const heading = line.match(SECTION);
    if (heading) {
      settle();
      const expected = SECTIONS[section + 1];
      if (!expected) fail(n, `'${line}' after '## Open': the plan has no more sections`);
      if (heading[1].trim() !== expected) fail(n, `expected '## ${expected}' here, found '${line}'`);
      section += 1;
      continue;
    }

    const name = SECTIONS[section];
    if (name === undefined) fail(n, `'${line}' before '## Facts'`);
    if (name === "Facts") {
      const fact = line.match(FACT) ?? fail(n, `not a fact, '- <text>': '${line}'`);
      plan.facts.push(fact[1].trim());
      plan.cited.push(cite(fact[1].trim(), n));
    } else if (name === "Decisions") {
      const decision = line.match(DECISION) ?? fail(n, `not a decision, '- D<n> <point>: <answer> (from the issue|answered|recommended)': '${line}'`);
      const [, id, point, answer, source] = decision;
      number(n, Number(id), "D");
      plan.decisions.push({ n: Number(id), point: point.trim(), answer: answer.trim(), source: source as Source });
    } else if (line.startsWith("#")) {
      settle();
      const question = line.match(QUESTION) ?? fail(n, `not a question, '### Q<n> <question>': '${line}'`);
      const id = Number(question[1]);
      number(n, id, "Q");
      if (plan.open.length === MAX_OPEN) fail(n, `more than five open questions: Q${id} is the sixth`);
      pending = { question: { n: id, question: question[2].trim(), recommended: "", why: "" }, line: n, wants: "Recommended" };
    } else if (pending?.wants === "Recommended") {
      const value = line.match(RECOMMENDED) ?? fail(pending.line, `Q${pending.question.n} has no 'Recommended:' line`);
      if (!value[1].trim()) fail(n, `Q${pending.question.n} has an empty 'Recommended:'`);
      pending.question.recommended = value[1].trim();
      pending.wants = "Why";
    } else if (pending?.wants === "Why") {
      const value = line.match(WHY) ?? fail(pending.line, `Q${pending.question.n} has no 'Why:' line`);
      if (!value[1].trim()) fail(n, `Q${pending.question.n} has an empty 'Why:'`);
      pending.question.why = value[1].trim();
      plan.open.push(pending.question);
      pending = undefined;
    } else {
      fail(n, `not part of a question: '${line}'`);
    }
  }
  settle();
  if (section < SECTIONS.length - 1) fail(lines.length, `no '## ${SECTIONS[section + 1]}' section`);
  return plan;
}

const IN = ", in ";
const FROM = ", from ";

function cite(fact: string, line: number): Fact {
  const at = Math.max(fact.lastIndexOf(IN), fact.lastIndexOf(FROM));
  if (at < 0) return { line, text: fact };
  const text = fact.slice(0, at);
  if (fact.startsWith(FROM, at)) return { line, text, origin: { from: fact.slice(at + FROM.length).trim() } };
  const files = fact.slice(at + IN.length).split(/,? and |, /).map(file).filter((f) => f !== "");
  return files.length === 0 ? { line, text: fact } : { line, text, origin: { in: files } };
}

const LINES = /:\d+(-\d+)?$/;

const file = (named: string) => named.trim().replace(LINES, "").replace(/^`(.*)`$/, "$1").replace(LINES, "");
