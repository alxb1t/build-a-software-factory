import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accept, checksFor, FIX, type Check } from "./accept.ts";
import type { Where } from "./branch.ts";
import { checkIssue } from "./check.ts";
import { readVerdicts, type Finding, type Verdict } from "./findings.ts";
import { buildInput } from "./input.ts";
import type { Log } from "./log.ts";
import { currentWork } from "./order.ts";
import { restore } from "./restore.ts";
import { CONVERGE } from "./review.ts";
import type { RunOptions } from "./run.ts";
import { doneOutcome, logFinished, phaseGate, ranStep, type Ran } from "./step.ts";

const PROSE = fileURLToPath(new URL(`../stations/${FIX}.md`, import.meta.url));
const NO_COMMIT = "a finding is called fixed but there is no new commit";

export type FixVerdict = { id: string; verdict: Verdict["verdict"] | "open"; note: string };

export async function fix(o: RunOptions, log: Log, call: { at: Where; round: number; findings: Finding[] }): Promise<FixVerdict[]> {
  const { at, round, findings } = call;
  const outcomePath = join(o.cwd, ".tmp", "factory", "runs", checkIssue(o.issue), `${FIX}.outcome.json`);
  const work = currentWork(o.cwd, o.issue, o.profile.spec.dir);
  const checks = checksFor(FIX, o.profile);
  const before = await o.git.head(o.cwd);
  let rejected: string | undefined;

  for (let attempt = 1; ; attempt++) {
    mkdirSync(dirname(outcomePath), { recursive: true });
    rmSync(outcomePath, { force: true });
    const model = attempt > 1 && o.profile.models.escalate ? o.profile.models.escalate : o.profile.models[FIX] ?? o.profile.models["fx-build"];
    const step = { station: CONVERGE, step: "fix", round, attempt, model };
    log("step.started", step);
    const prompt = buildInput({
      prose: readFileSync(PROSE, "utf8"), issue: o.issue, line: o.line, station: FIX, work, ...at,
      gate: o.profile.gate.phase, rules: checks.map((c) => c.rule), repoRules: o.profile.rules, rejected, outcomePath,
      extra: [`### Findings to fix\n\n${findings.map(full).join("\n")}`],
    });
    const result = await ranStep(o, { station: FIX, prompt, model, outcomePath });
    const { why, verdicts } = await judge(o, { at, before, findings, checks, outcomePath, result });
    logFinished(log, step, result, why);
    if (why === undefined) return finish(o, log, round, verdicts);
    if (attempt >= o.profile.attempts) {
      await restore(o.git, o.cwd, at.branch, before);
      return finish(o, log, round, findings.map((f) => ({ id: f.id, verdict: "open", note: why })));
    }
    rejected = why;
  }
}

type Judged = { why: string; verdicts?: undefined } | { why: undefined; verdicts: FixVerdict[] };
type Given = { at: Where; before: string; findings: Finding[]; checks: Check[]; outcomePath: string; result: Ran };

async function judge(o: RunOptions, g: Given): Promise<Judged> {
  const { result } = g;
  const done = doneOutcome(result, "fixer", FIX, g.outcomePath);
  if ("why" in done) return { why: done.why };
  const { outcome } = done;
  const after = await o.git.head(o.cwd);
  const { failed } = await accept(g.checks, { git: o.git, exec: o.exec, cwd: o.cwd, issue: o.issue, profile: o.profile, before: g.before, after, branch: g.at.branch, gate: phaseGate(o) });
  const problems = failed.map((f) => `${f.check}: ${f.why}`);
  let verdicts: Verdict[] = [];
  try {
    verdicts = readVerdicts(outcome.data, g.findings);
  } catch (error) {
    problems.push((error as Error).message);
  }
  if (after === g.before && verdicts.some((v) => v.verdict === "fixed")) problems.push(NO_COMMIT);
  return problems.length > 0 ? { why: problems.join("\n") } : { why: undefined, verdicts };
}

async function finish(o: RunOptions, log: Log, round: number, verdicts: FixVerdict[]): Promise<FixVerdict[]> {
  log("converge.fixed", { round, head: await o.git.head(o.cwd), verdicts });
  return verdicts;
}

function full(f: Finding): string {
  return `- ${f.id}, ${f.class}, ${f.where}: ${f.what}. Shows: ${f.shows}. The reviewer ran it: ${f.ran ? "yes" : "no"}.`;
}
