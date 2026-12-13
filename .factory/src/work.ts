// The work order: one markdown file a run, its title, its brief and the phases fx-build goes through.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { readBrief } from "./brief.ts";

export type Phase = { id: string; title: string; detail: string; model?: string; proof: "test" | "none" };
export type Work = { title: string; brief: string; phases: Phase[] };

const HEADING = /^## Phase\b/;

export function readWork(path: string): Work {
  if (!existsSync(path)) throw new Error(`${path}: no work order`);
  const lines = readFileSync(path, "utf8").replaceAll("\r\n", "\n").replace(/\s+$/, "").split("\n");
  const fail = (n: number, problem: string): never => {
    throw new Error(`${path}:${n}: ${problem}`);
  };

  const title = lines[0].match(/^# (.*)$/)?.[1].trim();
  if (!title) fail(1, "the first line must be the title, '# <title>'");
  let i = 1;
  const brief: string[] = [];
  while (i < lines.length && !HEADING.test(lines[i])) brief.push(lines[i++]);
  if (i === lines.length) fail(lines.length, "no phase: a work order needs at least one '## Phase <id>: <title>'");

  const phases: Phase[] = [];
  while (i < lines.length) {
    const n = i + 1;
    const heading = lines[i++].match(/^## Phase ([^\s:]*):(.*)$/);
    if (!heading) fail(n, "not a phase heading, '## Phase <id>: <title>'");
    const [, id, rawTitle] = heading!;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) fail(n, `not a phase id: ${JSON.stringify(id)}`);
    if (phases.some((p) => p.id === id)) fail(n, `duplicate phase id: ${id}`);
    if (!rawTitle.trim()) fail(n, `phase ${id} has no title`);
    const phase: Phase = { id, title: rawTitle.trim(), detail: "", proof: "test" };

    for (let key; i < lines.length && (key = lines[i].match(/^([a-z]+):(.*)$/)); i++) {
      const [, name, value] = key;
      if (name === "model" && value.trim()) phase.model = value.trim();
      else if (name === "proof" && (value.trim() === "test" || value.trim() === "none")) phase.proof = value.trim() as Phase["proof"];
      else if (name === "model" || name === "proof") fail(i + 1, `bad ${name}: ${JSON.stringify(value.trim())}${name === "proof" ? " (test or none)" : ""}`);
      else fail(i + 1, `unknown key: ${name} (model or proof)`);
    }

    const detail: string[] = [];
    while (i < lines.length && !HEADING.test(lines[i])) detail.push(lines[i++]);
    phase.detail = detail.join("\n").trim();
    phases.push(phase);
  }
  return { title: title!, brief: readBrief(path, brief.join("\n").trim()), phases };
}

export function writeWork(path: string, work: Work): void {
  const phases = work.phases.map((p) =>
    [`## Phase ${p.id}: ${p.title}`, ...(p.model ? [`model: ${p.model}`] : []), `proof: ${p.proof}`, ...(p.detail ? [p.detail] : [])].join("\n"));
  const text = [`# ${work.title}`, ...(work.brief ? [work.brief] : []), ...phases].join("\n\n") + "\n";
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
