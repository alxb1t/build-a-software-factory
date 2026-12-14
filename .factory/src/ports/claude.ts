// The station runner port: one station, one fresh `claude -p` process.
import { realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, relative } from "node:path";
import { spawnAndCollect } from "./exec.ts";

export type StationJob = {
  station: string;
  prompt: string;
  model?: string;
  cwd: string;
  outcomePath: string;
  tools: { allow: string[]; deny: string[] };
  onActivity?: (text: string) => void;
};

export type StationResult = {
  exitCode: number;
  seconds: number;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  /** Input tokens read from and written to the prompt cache; `tokensIn` is the plain input only. */
  cacheRead?: number;
  cacheWrite?: number;
  models?: string[];
  /** The result JSON said `is_error`, or none could be read. */
  isError?: boolean;
};

/** The output is kept whole for the old forms, one object or an array, which a fake may still print, and may be long. */
const KEEP_BYTES = 64 * 1024 * 1024;

export type StationRunner = (job: StationJob) => Promise<StationResult>;

/** The real runner. The binary is `FX_CLAUDE_BIN`, `claude` by default. A process that outlives `timeoutSeconds` is killed: exit code 124. */
export function claudeRunner(env: Record<string, string | undefined> = process.env, timeoutSeconds = 1800): StationRunner {
  return async (job) => {
    const args = ["-p", "--output-format", "stream-json", "--verbose"];
    if (job.model) args.push("--model", job.model);
    args.push("--permission-mode", "acceptEdits", "--allowedTools", ...job.tools.allow);
    if (job.tools.deny.length > 0) args.push("--disallowedTools", ...job.tools.deny);

    let streamed: Record<string, any> | undefined;
    const onLine = (line: string) => {
      const entry = parse(line);
      if (entry?.type === "result") streamed = entry;
      if (entry?.type !== "assistant" || !job.onActivity) return;
      try {
        for (const text of activities(entry, job.cwd)) job.onActivity(text);
      } catch {}
    };
    const { exitCode, seconds, stdout } = await spawnAndCollect(env.FX_CLAUDE_BIN || "claude", args, job.cwd, timeoutSeconds, undefined, KEEP_BYTES, job.prompt, false, onLine, (line) => console.error(line));
    return { exitCode, seconds, ...usage(streamed ?? whole(stdout)) };
  };
}

/** A runner that calls no model: it writes `done`, or `halt` at the named station. */
export function stubRunner(options: { haltAt?: string } = {}): StationRunner {
  return async (job) => {
    const status = job.station === options.haltAt ? "halt" : "done";
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status, why: "stub" }));
    return { exitCode: 0, seconds: 0 };
  };
}

type Usage = Omit<StationResult, "exitCode" | "seconds">;

function parse(line: string): Record<string, any> | undefined {
  try {
    const parsed = JSON.parse(line);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function whole(stdout: string): Record<string, any> | undefined {
  try {
    const parsed = JSON.parse(stdout);
    return Array.isArray(parsed) ? parsed.findLast((e) => e?.type === "result") : parsed?.type === "result" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

function activities(entry: Record<string, any>, cwd: string): string[] {
  const content = entry.message?.content;
  if (!Array.isArray(content)) return [];
  return content.filter((b) => b?.type === "tool_use" && isText(b.name)).map((b) => activity(b.name, b.input ?? {}, cwd));
}

function activity(name: string, input: Record<string, unknown>, cwd: string): string {
  if (["Read", "Edit", "Write"].includes(name) && isText(input.file_path)) return `${name} ${inside(input.file_path, cwd)}`;
  if (name === "Bash" && isText(input.command)) {
    const first = input.command.split("\n")[0];
    return `Bash ${first.length > 80 ? `${first.slice(0, 80)}…` : first}`;
  }
  if ((name === "Glob" || name === "Grep") && isText(input.pattern)) return `${name} ${input.pattern}`;
  return name;
}

function inside(path: string, cwd: string): string {
  for (const base of [cwd, real(cwd)]) {
    const rel = relative(base, path);
    if (!rel.startsWith("..") && !isAbsolute(rel)) return rel;
  }
  return path;
}

function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** The fields the CLI's result carries; no result is an error. */
function usage(result: Record<string, any> | undefined): Usage {
  if (!result) return { isError: true };
  const out: Usage = { isError: result.is_error === true };
  if (typeof result.total_cost_usd === "number") out.costUsd = result.total_cost_usd;
  if (typeof result.usage?.input_tokens === "number") out.tokensIn = result.usage.input_tokens;
  if (typeof result.usage?.output_tokens === "number") out.tokensOut = result.usage.output_tokens;
  if (typeof result.usage?.cache_read_input_tokens === "number") out.cacheRead = result.usage.cache_read_input_tokens;
  if (typeof result.usage?.cache_creation_input_tokens === "number") out.cacheWrite = result.usage.cache_creation_input_tokens;
  if (result.modelUsage && typeof result.modelUsage === "object") out.models = Object.keys(result.modelUsage);
  return out;
}
