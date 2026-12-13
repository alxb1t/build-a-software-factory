import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Where } from "./branch.ts";
import { checkIssue } from "./check.ts";
import { readFindings, type Finding } from "./findings.ts";
import type { FixVerdict } from "./fix.ts";
import { buildInput } from "./input.ts";
import type { Log } from "./log.ts";
import { currentWork } from "./order.ts";
import type { Change } from "./ports/git.ts";
import { restore } from "./restore.ts";
import type { RunOptions } from "./run.ts";
import { doneOutcome, logFinished, ranStep, type Ran } from "./step.ts";

export const CONVERGE = "fx-converge";
const PROSE = fileURLToPath(new URL(`../stations/${CONVERGE}.md`, import.meta.url));
const MAX_FILES = 200;
const CHANGED = "the reviewer changed the checkout";

export type Earlier = { round: number; finding: Finding; verdict?: FixVerdict };
export type Review = { findings: Finding[] } | { failed: string };

export async function review(o: RunOptions, log: Log, call: { at: Where; round: number; earlier: Earlier[] }): Promise<Review> {
  const { at, round } = call;
  const dir = join(o.cwd, ".tmp", "factory", "runs", checkIssue(o.issue));
  const outcomePath = join(dir, `${CONVERGE}.outcome.json`);
  const findingsPath = join(dir, `findings-${round}.json`);
  const model = o.profile.models[CONVERGE];
  const from = at.from ?? at.base;
  let files: Change[];
  try {
    files = await o.git.changes(o.cwd, from, "HEAD");
  } catch (error) {
    return { failed: (error as Error).message };
  }
  const work = currentWork(o.cwd, o.issue, o.profile.spec.dir);
  let rejected: string | undefined;

  for (let attempt = 1; ; attempt++) {
    mkdirSync(dirname(findingsPath), { recursive: true });
    rmSync(outcomePath, { force: true });
    rmSync(findingsPath, { force: true });
    const step = { station: CONVERGE, step: "review", round, attempt, model };
    log("step.started", step);
    const head = await o.git.head(o.cwd);
    const prompt = buildInput({
      prose: readFileSync(PROSE, "utf8"), issue: o.issue, line: o.line, station: CONVERGE, work, ...at,
      gate: o.profile.gate.phase, rules: ["change nothing in the checkout: no edit, no commit, no new file"], repoRules: o.profile.rules, rejected, outcomePath,
      extra: [
        `### The change under review\n\nRead it with: git diff ${from}..HEAD\n\n${files.length} changed file${files.length === 1 ? "" : "s"}:\n${files.slice(0, MAX_FILES).map((c) => `- ${c.status} ${c.path}`).join("\n")}${files.length > MAX_FILES ? `\nand ${files.length - MAX_FILES} more` : ""}`,
        `Round ${round} of ${o.profile.converge.rounds}`,
        `Write the findings to \`${findingsPath}\`.`,
        ...(call.earlier.length > 0 ? [`### Earlier findings and what became of them\n\n${call.earlier.map(line).join("\n")}`] : []),
      ],
    });
    const result = await ranStep(o, { station: CONVERGE, prompt, model, outcomePath });
    const failure = await judge(o, at.branch, head, outcomePath, result);
    let findings: Finding[] = [];
    let why = failure;
    if (why === undefined) {
      try {
        findings = readFindings(findingsPath);
      } catch (error) {
        why = (error as Error).message;
      }
    }
    logFinished(log, step, result, why);
    if (why === undefined) {
      log("converge.reviewed", { round, mustFix: count(findings, "must-fix"), canWait: count(findings, "can-wait") });
      for (const f of findings) log("finding", { round, id: f.id, class: f.class, where: f.where, what: f.what });
      return { findings };
    }
    if (attempt >= o.profile.attempts) return { failed: why };
    rejected = why;
  }
}

async function judge(o: RunOptions, branch: string, head: string, outcomePath: string, result: Ran): Promise<string | undefined> {
  const moved = (await o.git.head(o.cwd)) !== head || (await o.git.currentBranch(o.cwd)) !== branch || !(await o.git.isClean(o.cwd));
  if (moved) await restore(o.git, o.cwd, branch, head);
  const done = doneOutcome(result, "reviewer", CONVERGE, outcomePath);
  if ("why" in done) return done.why;
  return moved ? CHANGED : undefined;
}

function line({ round, finding: f, verdict: v }: Earlier): string {
  return `- round ${round} ${f.id}, ${f.class}, ${f.where}: ${f.what}. Verdict: ${v ? [v.verdict, v.note].filter((t) => t !== "").join(", ") : "none, not handed to the fixer"}`;
}

const count = (findings: Finding[], cls: Finding["class"]) => findings.filter((f) => f.class === cls).length;
