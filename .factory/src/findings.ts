import { existsSync, readFileSync } from "node:fs";

export type Finding = { id: string; where: string; what: string; shows: string; ran: boolean; class: "must-fix" | "can-wait" };
export type Verdict = { id: string; verdict: "fixed" | "rejected" | "needs-decision"; note: string };

const FINDING_KEYS = ["id", "where", "what", "shows", "ran", "class"];
const VERDICT_KEYS = ["id", "verdict", "note"];
const CLASSES = ["must-fix", "can-wait"];
const VERDICTS = ["fixed", "rejected", "needs-decision"];

export function readFindings(path: string): Finding[] {
  const fail = (problem: string): never => {
    throw new Error(`${path}: ${problem}`);
  };
  if (!existsSync(path)) fail("no findings file");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    fail("not JSON");
  }
  if (!Array.isArray(raw)) fail("not a list");

  const seen = new Set<string>();
  return (raw as unknown[]).map((item, i) => {
    let name = `item ${i + 1}`;
    if (!isObject(item)) return fail(`${name}: not an object`);
    if (typeof item.id === "string") name += ` (${item.id})`;
    const unknown = Object.keys(item).find((key) => !FINDING_KEYS.includes(key));
    if (unknown) fail(`${name}: unknown key ${unknown}`);
    if (typeof item.id !== "string" || !/^F[1-9][0-9]*$/.test(item.id)) fail(`${name}: id is not F1, F2, ...`);
    if (seen.has(item.id as string)) fail(`${name}: repeated id`);
    seen.add(item.id as string);
    for (const key of ["where", "what", "shows"]) if (!isText(item[key])) fail(`${name}: ${key} is not a non-empty string`);
    if (typeof item.ran !== "boolean") fail(`${name}: ran is not true or false`);
    if (!CLASSES.includes(item.class as string)) fail(`${name}: class is not ${CLASSES.join(" or ")}`);
    return item as Finding;
  });
}

export function readVerdicts(data: unknown, findings: Finding[]): Verdict[] {
  const list = isObject(data) ? data.verdicts : undefined;
  if (!Array.isArray(list)) throw new Error("data.verdicts is not a list");

  const waiting = new Set(findings.map((f) => f.id));
  const seen = new Set<string>();
  const verdicts = list.map((item: unknown, i) => {
    if (!isObject(item)) throw new Error(`verdict item ${i + 1}: not an object`);
    const { id } = item;
    if (typeof id !== "string") throw new Error(`verdict item ${i + 1}: no id`);
    const fail = (problem: string): never => {
      throw new Error(`verdict ${id}: ${problem}`);
    };
    const unknown = Object.keys(item).find((key) => !VERDICT_KEYS.includes(key));
    if (unknown) fail(`unknown key ${unknown}`);
    if (seen.has(id)) fail("more than one verdict");
    if (!waiting.delete(id)) fail("not handed to the fixer");
    seen.add(id);
    if (!VERDICTS.includes(item.verdict as string)) fail(`verdict is not one of ${VERDICTS.join(", ")}`);
    if (typeof item.note !== "string") fail("note is not a string");
    if (item.verdict !== "fixed" && !isText(item.note)) fail(`note is empty for ${item.verdict}`);
    return item as Verdict;
  });
  const [missing] = waiting;
  if (missing !== undefined) throw new Error(`${missing}: no verdict`);
  return verdicts;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}
