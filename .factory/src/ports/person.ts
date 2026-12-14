import { createInterface, type Interface } from "node:readline";

export type Ask = { id: number; question: string; recommended: string; why: string };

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
      output.write(`\nQ${q.id} ${q.question}\nRecommended: ${q.recommended}\nWhy: ${q.why}\nYour answer (Enter takes the recommended one): `);
      const line = await open.lines.next();
      if (line.done) throw new Error(`no answer to Q${q.id}: the input ended`);
      return line.value;
    },
    close() {
      open?.rl.close();
      open = undefined;
    },
  };
}
