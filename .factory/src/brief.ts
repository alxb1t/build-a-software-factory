import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const briefPath = (work: string) => join(dirname(work), "brief.md");

export function readBrief(work: string, above: string): string {
  const path = briefPath(work);
  if (!existsSync(path)) return above;
  const text = readFileSync(path, "utf8");
  return above === "" ? text : `${above}\n\n${text}`;
}

export function writeBrief(work: string, body: string): void {
  mkdirSync(dirname(work), { recursive: true });
  writeFileSync(briefPath(work), body);
}
