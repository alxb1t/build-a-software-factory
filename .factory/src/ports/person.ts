import { createInterface, type Interface } from "node:readline";
import { named } from "../asked.ts";

export type PlanAsk = { id: number; question: string; recommended: string; why: string };
export type StationAsk = { station: string; phase?: string; question: string };
export type Ask = PlanAsk | StationAsk;

export type Person = { ask(question: Ask): Promise<string>; close(): void };

export function terminalPerson(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Person {
  let open: { rl: Interface; lines: AsyncIterator<string> } | undefined;
  const start = () => {
    const rl = createInterface({ input, terminal: false });
    return { rl, lines: rl[Symbol.asyncIterator]() };
  };
  return {
    async ask(q) {
      open ??= start();
      output.write(asking(q));
      const line = await open.lines.next();
      if (line.done) throw new Error(`no answer to ${"id" in q ? `Q${q.id}` : q.station}: the input ended`);
      return line.value;
    },
    close() {
      open?.rl.close();
      open = undefined;
    },
  };
}

function asking(q: Ask): string {
  if ("id" in q) return `\nQ${q.id} ${q.question}\nRecommended: ${q.recommended}\nWhy: ${q.why}\nYour answer (Enter takes the recommended one): `;
  return `\n${named(q)} asks:\n${q.question}\nYour answer (Enter: go on with the answer you proposed): `;
}
