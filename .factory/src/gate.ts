// The gate: the checks a target names in its profile, run by the script and never by a model.
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UsageError } from "./check.ts";
import { openLog, type Sink } from "./log.ts";
import type { Exec } from "./ports/exec.ts";
import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";

export type StepStatus = "ok" | "red" | "not-run";

export type GateResult = {
  tier: string;
  at: string;
  /** HEAD's sha when the gate started. */
  head: string;
  /** The tree was clean at the start and at the end, and HEAD did not move. */
  clean: boolean;
  /** Every step is ok. */
  ok: boolean;
  /** `log` is the step's whole output, a file relative to the checkout; `tail` is its last 64 KB, kept in memory for the command and left out of the record. */
  steps: { step: string; status: StepStatus; exitCode: number; seconds: number; log: string; tail: string }[];
};

export type GateRun = {
  tier: string;
  profile: Profile;
  cwd: string;
  exec: Exec;
  git: Git;
  clock: () => Date;
  /** Events are written only when all of sinks, issue and line are given. */
  sinks?: Sink[];
  issue?: string;
  line?: string;
};

/** Runs every step of the tier, past a red one, and writes the record to `.tmp/factory/gate/<tier>.json`. */
export async function runGate(run: GateRun): Promise<GateResult> {
  const { tier, profile, cwd, exec, git, clock } = run;
  if (!Object.hasOwn(profile.gate, tier)) throw new UsageError(`unknown gate tier: ${tier} (one of ${Object.keys(profile.gate).join(", ")})`);
  // Git is asked first: a folder that is no repository gets nothing created in it.
  const at = clock().toISOString();
  const head = await git.head(cwd).catch(() => {
    throw new UsageError(`not a git repository with a commit: ${cwd}`);
  });
  // The tree's cleanliness is asked of the whole folder, so the folder must be the repository's top level.
  const top = await git.topLevel(cwd);
  if (realpathSync(top) !== realpathSync(cwd)) throw new UsageError(`the gate runs at the top level of a repository: ${cwd} is inside ${top}`);
  const log = run.sinks && run.issue && run.line ? openLog({ issue: run.issue, line: run.line, clock, sinks: run.sinks }) : () => {};

  const dir = join(cwd, ".tmp", "factory", "gate");
  // The old record goes with the old logs: a gate that is interrupted leaves no record.
  rmSync(join(dir, `${tier}.json`), { force: true });
  rmSync(join(dir, tier), { recursive: true, force: true });
  mkdirSync(join(dir, tier), { recursive: true });

  let clean = await git.isClean(cwd);
  log("gate.started", { tier, head });

  const steps: GateResult["steps"] = [];
  for (const [i, step] of profile.gate[tier].entries()) {
    const logFile = join(".tmp", "factory", "gate", tier, `${i + 1}.log`);
    mkdirSync(join(cwd, ".tmp", "factory", "gate", tier), { recursive: true });
    const { exitCode, seconds, output } = await exec({ command: step, cwd, timeoutSeconds: profile.gateStepTimeoutMinutes * 60, outputFile: join(cwd, logFile) });
    // A step that deleted `.tmp` took its log with it: what is left is the tail.
    if (!existsSync(join(cwd, logFile))) put(join(cwd, logFile), output);
    const status: StepStatus = exitCode === 0 ? "ok" : exitCode === 127 ? "not-run" : "red";
    steps.push({ step, status, exitCode, seconds, log: logFile, tail: output });
    log("gate.step", { tier, step, status, exitCode, seconds });
  }

  clean = clean && (await git.isClean(cwd)) && (await git.head(cwd)) === head;
  const result: GateResult = { tier, at, head, clean, ok: steps.every((s) => s.status === "ok"), steps };
  const record = { ...result, steps: steps.map(({ tail, ...rest }) => rest) };
  put(join(dir, `${tier}.json`), JSON.stringify(record, null, 2) + "\n");
  log("gate.finished", {
    tier, ok: result.ok, clean, red: steps.filter((s) => s.status === "red").length, notRun: steps.filter((s) => s.status === "not-run").length,
  });
  return result;
}

/** A step may delete `.tmp`: the folder is made again before each write. */
function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
