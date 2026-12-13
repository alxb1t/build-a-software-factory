import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkIssue } from "./check.ts";
import { keep } from "./keep.ts";
import { logPath, type Log } from "./log.ts";
import type { Exec } from "./ports/exec.ts";
import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";
import { restore } from "./restore.ts";

export type EvidenceResult = { title: string; text: string } | { title: string; why: string };

type Context = { cwd: string; issue: string; profile: Profile; exec: Exec; git: Git };

const KEEP_BYTES = 16 * 1024 * 1024;

export async function runEvidence(o: Context, log: Log, branch: string): Promise<EvidenceResult[]> {
  const dir = join(o.cwd, ".tmp", "factory", "runs", checkIssue(o.issue));
  const results: EvidenceResult[] = [];
  for (const [i, { title, command }] of (o.profile.evidence ?? []).entries()) {
    mkdirSync(dir, { recursive: true });
    const head = await o.git.head(o.cwd);
    const putBack = keep([logPath(o.cwd, o.issue), dir]);
    const ran = await o.exec({ command, cwd: o.cwd, timeoutSeconds: o.profile.gateStepTimeoutMinutes * 60, keepBytes: KEEP_BYTES, apart: true });
    putBack();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `evidence-${i + 1}.md`), ran.output);
    writeFileSync(join(dir, `evidence-${i + 1}.log`), ran.errors ?? "");
    const changed = (await o.git.head(o.cwd)) !== head || (await o.git.currentBranch(o.cwd)) !== branch || !(await o.git.isClean(o.cwd));
    if (changed) await restore(o.git, o.cwd, branch, head);
    const text = ran.output.trim();
    const why = changed ? "it changed the checkout" : reason(ran.exitCode, text);
    results.push(why === undefined ? { title, text } : { title, why });
    log("evidence.ran", { title, ok: why === undefined, exitCode: ran.exitCode, seconds: ran.seconds, chars: why === undefined ? text.length : 0, ...(why === undefined ? {} : { why }) });
  }
  return results;
}

function reason(exitCode: number, text: string): string | undefined {
  if (exitCode === 124) return "it timed out";
  if (exitCode === 127) return "the command does not exist";
  if (exitCode !== 0) return `exit ${exitCode}`;
  if (text === "") return "it printed nothing";
  return undefined;
}
