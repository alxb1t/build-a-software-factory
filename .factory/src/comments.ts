import type { Line } from "./ports/git.ts";

export const DEFAULT_ALLOW = ["prettier-ignore", "eslint-disable", "eslint-enable", "@ts-expect-error", "@ts-ignore", "@ts-nocheck",
  "biome-ignore", "c8 ignore", "v8 ignore", "istanbul ignore", "noqa", "type: ignore"];

const SLASH = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "css", "scss", "less", "go", "java", "kt", "swift", "c", "h", "cc", "cpp", "rs", "php"];
const HASH = ["sh", "bash", "zsh", "py", "rb", "yml", "yaml", "toml"];
const HASH_NAMES = ["Makefile", "Dockerfile"];

function family(path: string): "slash" | "hash" | undefined {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (HASH_NAMES.includes(name)) return "hash";
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (SLASH.includes(extension)) return "slash";
  if (HASH.includes(extension)) return "hash";
  return undefined;
}

function isComment({ path, line, text }: Line): boolean {
  const trimmed = text.trim();
  const kind = family(path);
  if (kind === "slash") return /^(\/\/|\/\*|\*\/|\*( |$))/.test(trimmed);
  if (kind === "hash") return trimmed.startsWith("#") && !(line === 1 && trimmed.startsWith("#!"));
  return false;
}

export function comments(lines: Line[], allow: string[]): Line[] {
  return lines.filter((l) => isComment(l) && !allow.some((a) => l.text.includes(a)));
}

export function addedComments(added: Line[], removed: Line[], allow: string[]): Line[] {
  const gone = comments(removed, allow);
  const found = comments(added, allow);
  const inFile = (lines: Line[], path: string) => lines.filter((l) => l.path === path).length;
  return found.filter((l) => inFile(found, l.path) > inFile(gone, l.path));
}
