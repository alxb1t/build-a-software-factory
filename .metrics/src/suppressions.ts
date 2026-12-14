import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Suppressions {
  eslintDisable: number;
  tsIgnore: number;
  tsExpectError: number;
  tsNoCheck: number;
  total: number;
}

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

/** Comments that switch a check off, counted in the text of the given files. */
export const scanSuppressions = (files: readonly string[], root: string): Suppressions => {
  const found = { eslintDisable: 0, tsIgnore: 0, tsExpectError: 0, tsNoCheck: 0, total: 0 };
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    found.eslintDisable += count(text, /(?:\/\/|\/\*)\s*eslint-disable/gu);
    found.tsIgnore += count(text, /(?:\/\/|\/\*)\s*@ts-ignore/gu);
    found.tsExpectError += count(text, /(?:\/\/|\/\*)\s*@ts-expect-error/gu);
    found.tsNoCheck += count(text, /(?:\/\/|\/\*)\s*@ts-nocheck/gu);
  }
  found.total = found.eslintDisable + found.tsIgnore + found.tsExpectError + found.tsNoCheck;
  return found;
};
