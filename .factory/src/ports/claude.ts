// The station runner port: one station, one fresh `claude -p` process.
import { writeFileSync } from "node:fs";
import { spawnAndCollect } from "./exec.ts";

export type StationJob = {
  station: string;
  prompt: string;
  model?: string;
  cwd: string;
  outcomePath: string;
  tools: { allow: string[]; deny: string[] };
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

/** The result is the last thing printed, and may be long: a long final message, or the whole array form. */
const KEEP_BYTES = 64 * 1024 * 1024;

export type StationRunner = (job: StationJob) => Promise<StationResult>;

/** The real runner. The binary is `FX_CLAUDE_BIN`, `claude` by default. A process that outlives `timeoutSeconds` is killed: exit code 124. */
export function claudeRunner(env: Record<string, string | undefined> = process.env, timeoutSeconds = 1800): StationRunner {
  return async (job) => {
    const args = ["-p", "--output-format", "json"];
    if (job.model) args.push("--model", job.model);
    args.push("--permission-mode", "acceptEdits", "--allowedTools", ...job.tools.allow);
    if (job.tools.deny.length > 0) args.push("--disallowedTools", ...job.tools.deny);

    const { exitCode, seconds, stdout } = await spawnAndCollect(env.FX_CLAUDE_BIN || "claude", args, job.cwd, timeoutSeconds, undefined, KEEP_BYTES, job.prompt);
    return { exitCode, seconds, ...usage(stdout) };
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

/** The fields the CLI's JSON result carries. The output is one object, or an array whose last `result` entry counts. */
function usage(stdout: string): Usage {
  // The result is the last thing printed, on the last line.
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    try {
      parsed = JSON.parse(stdout.trimEnd().split("\n").at(-1)!);
    } catch {
      return { isError: true };
    }
  }
  const result = Array.isArray(parsed) ? parsed.findLast((e) => e?.type === "result") : parsed;
  if (typeof result !== "object" || result === null) return { isError: true };
  const out: Usage = { isError: result.is_error === true };
  if (typeof result.total_cost_usd === "number") out.costUsd = result.total_cost_usd;
  if (typeof result.usage?.input_tokens === "number") out.tokensIn = result.usage.input_tokens;
  if (typeof result.usage?.output_tokens === "number") out.tokensOut = result.usage.output_tokens;
  if (typeof result.usage?.cache_read_input_tokens === "number") out.cacheRead = result.usage.cache_read_input_tokens;
  if (typeof result.usage?.cache_creation_input_tokens === "number") out.cacheWrite = result.usage.cache_creation_input_tokens;
  if (result.modelUsage && typeof result.modelUsage === "object") out.models = Object.keys(result.modelUsage);
  return out;
}
