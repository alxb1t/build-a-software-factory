import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFindings, readVerdicts, type Finding } from "../src/findings.ts";

const temp = () => mkdtempSync(join(tmpdir(), "fx-findings-"));

function file(content: string): string {
  const path = join(temp(), "findings.json");
  writeFileSync(path, content);
  return path;
}

const finding = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, where: "src/a.ts:3", what: "drops the last item", shows: "a list of two", ran: true, class: "must-fix", ...over });

const without = (key: string) => Object.fromEntries(Object.entries(finding("F1")).filter(([k]) => k !== key));

test("a findings file is read as the list it holds", () => {
  const list = [finding("F1"), finding("F12", { ran: false, class: "can-wait" })];
  assert.deepEqual(readFindings(file(JSON.stringify(list))), list);
});

test("an empty list of findings is fine", () => {
  assert.deepEqual(readFindings(file("[]")), []);
});

function refused(path: string, ...names: RegExp[]): void {
  assert.throws(() => readFindings(path), (e: Error) => e.message.startsWith(`${path}: `) && names.every((n) => n.test(e.message)));
}

test("a missing findings file is an error that names it", () => {
  refused(join(temp(), "findings.json"), /no findings file/);
});

test("findings that are not JSON, or not a list, are an error that names the file", () => {
  refused(file("[oops"), /not JSON/);
  refused(file(JSON.stringify({ findings: [] })), /not a list/);
});

const bad: [string, unknown, RegExp[]][] = [
  ["that is not an object", "F2", [/item 2/, /not an object/]],
  ["that is a list", [], [/item 2/, /not an object/]],
  ["with an unknown key", finding("F2", { severity: "high" }), [/F2/, /unknown key severity/]],
  ["with no id", without("id"), [/item 2/, /id/]],
  ["with an id of F0", finding("F0"), [/item 2/, /F0/, /id/]],
  ["with an id that has a leading zero", finding("F02"), [/item 2/, /F02/]],
  ["with an id in lower case", finding("f2"), [/item 2/, /f2/]],
  ["with an id that is a number", finding("F2", { id: 2 }), [/item 2/, /id/]],
  ...["where", "what", "shows"].flatMap((key): [string, unknown, RegExp[]][] => [
    [`with no ${key}`, { ...without(key), id: "F2" }, [/F2/, new RegExp(key)]],
    [`with an empty ${key}`, finding("F2", { [key]: "" }), [/F2/, new RegExp(key)]],
    [`with a ${key} that is not text`, finding("F2", { [key]: 3 }), [/F2/, new RegExp(key)]],
  ]),
  ["with no ran", { ...without("ran"), id: "F2" }, [/F2/, /ran/]],
  ["with a ran that is not a boolean", finding("F2", { ran: "yes" }), [/F2/, /ran/]],
  ["with no class", { ...without("class"), id: "F2" }, [/F2/, /class/]],
  ["with another class", finding("F2", { class: "nit" }), [/F2/, /class/]],
  ["that repeats an id", finding("F1"), [/item 2/, /F1/, /repeated/]],
];

for (const [name, item, names] of bad) {
  test(`a finding ${name} is an error that names the file and the finding`, () => {
    refused(file(JSON.stringify([finding("F1"), item])), ...names);
  });
}

const handed = [finding("F1"), finding("F2")] as Finding[];
const verdict = (id: string, over: Record<string, unknown> = {}) => ({ id, verdict: "fixed", note: "", ...over });

test("one verdict for each finding handed over is read, a fixed one with an empty note", () => {
  const verdicts = [verdict("F2", { verdict: "rejected", note: "not a fault" }), verdict("F1")];
  assert.deepEqual(readVerdicts({ verdicts }, handed), verdicts);
  const decide = [verdict("F1", { verdict: "needs-decision", note: "which one?" }), verdict("F2", { note: "done in a1b2" })];
  assert.deepEqual(readVerdicts({ verdicts: decide, commits: 1 }, handed), decide);
});

test("no findings handed over take an empty list of verdicts", () => {
  assert.deepEqual(readVerdicts({ verdicts: [] }, []), []);
});

test("verdicts that are not a list are an error", () => {
  for (const data of [undefined, null, {}, { verdicts: "fixed" }, { verdicts: { F1: "fixed" } }]) {
    assert.throws(() => readVerdicts(data, handed), /data\.verdicts is not a list/);
  }
});

const wrong: [string, unknown[], RegExp][] = [
  ["a finding with no verdict", [verdict("F1")], /F2.*no verdict/],
  ["two verdicts for one finding", [verdict("F1"), verdict("F2"), verdict("F1")], /F1.*more than one/],
  ["a verdict for an id that was not handed over", [verdict("F1"), verdict("F2"), verdict("F3")], /F3.*not handed/],
  ["a verdict that is not an object", [verdict("F1"), "F2"], /item 2.*not an object/],
  ["a verdict with no id", [verdict("F1"), { verdict: "fixed", note: "" }], /item 2.*id/],
  ["a verdict with an unknown key", [verdict("F1"), verdict("F2", { commit: "a1" })], /F2.*unknown key commit/],
  ["another verdict", [verdict("F1"), verdict("F2", { verdict: "wontfix" })], /F2.*verdict/],
  ["a verdict with no note", [verdict("F1"), { id: "F2", verdict: "fixed" }], /F2.*note/],
  ["a note that is not text", [verdict("F1"), verdict("F2", { note: 1 })], /F2.*note/],
  ["a rejection with no reason", [verdict("F1"), verdict("F2", { verdict: "rejected" })], /F2.*note/],
  ["a needed decision with a blank note", [verdict("F1"), verdict("F2", { verdict: "needs-decision", note: "  " })], /F2.*note/],
];

for (const [name, verdicts, error] of wrong) {
  test(`${name} is an error that names it`, () => {
    assert.throws(() => readVerdicts({ verdicts }, handed), error);
  });
}
