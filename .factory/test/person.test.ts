import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { terminalPerson } from "../src/ports/person.ts";

const question = { id: 2, question: "Which category is the default?", recommended: "all of them", why: "nobody misses a dish" };

function terminal() {
  const input = new PassThrough();
  const output = new PassThrough();
  let printed = "";
  output.on("data", (chunk) => (printed += chunk));
  return { input, output, printed: () => printed };
}

test("the terminal person prints the question, its recommended answer, its reason and the prompt, and returns the line typed", async () => {
  const t = terminal();
  const answer = terminalPerson(t.input, t.output).ask(question);
  t.input.write("by price\n");
  assert.equal(await answer, "by price");
  assert.equal(t.printed(), "\nQ2 Which category is the default?\nRecommended: all of them\nWhy: nobody misses a dish\nYour answer (Enter takes the recommended one): ");
});

test("the terminal person returns an empty line as empty, and asks again on the same input", async () => {
  const t = terminal();
  const person = terminalPerson(t.input, t.output);
  const first = person.ask(question);
  t.input.write("\n");
  assert.equal(await first, "");
  const second = person.ask({ ...question, id: 3 });
  t.input.write("soups\n");
  assert.equal(await second, "soups");
});

test("the terminal person fails when the input ends before an answer", async () => {
  const t = terminal();
  const answer = terminalPerson(t.input, t.output).ask(question);
  t.input.end();
  await assert.rejects(answer, /no answer to Q2: the input ended/);
});

test("lines typed ahead of the questions answer them in order, on one interface until close", { timeout: 2000 }, async () => {
  const t = terminal();
  const person = terminalPerson(t.input, t.output);
  t.input.write("by price\n\nsoups\n");
  const answers: string[] = [];
  for (const id of [2, 3, 4]) {
    answers.push(await person.ask({ ...question, id }));
    await new Promise((resolve) => setImmediate(resolve));
  }
  person.close();
  assert.deepEqual(answers, ["by price", "", "soups"]);
});

test("the terminal person puts a station's question with its station and phase, and the prompt to go on with the proposed answer", async () => {
  const t = terminal();
  const answer = terminalPerson(t.input, t.output).ask({ station: "fx-build", phase: "2", question: "which file? I would take src/b.ts" });
  t.input.write("src/a.ts\n");
  assert.equal(await answer, "src/a.ts");
  assert.equal(t.printed(), "\nfx-build phase 2 asks:\nwhich file? I would take src/b.ts\nYour answer (Enter: go on with the answer you proposed): ");
  const cut = terminal();
  const asked = terminalPerson(cut.input, cut.output).ask({ station: "fx-cut", question: "scope?" });
  cut.input.end();
  await assert.rejects(asked, /no answer to fx-cut: the input ended/);
  assert.match(cut.printed(), /^\nfx-cut asks:\nscope\?\n/);
});
