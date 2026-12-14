import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkIssue } from "./check.ts";
import type { Log } from "./log.ts";
import type { Exec } from "./ports/exec.ts";
import type { Profile } from "./profile.ts";

export type Listed = { name: string; about: string; where: string; missing?: boolean };

type Context = { cwd: string; issue: string; profile: Profile; exec: Exec };

const KEEP_CHARS = 200_000;

export const sourcesDir = (cwd: string, issue: string) => join(cwd, ".tmp", "factory", "runs", checkIssue(issue), "sources");

export async function fetchSources(o: Context, log: Log): Promise<Listed[]> {
  const listed: Listed[] = [];
  const dir = sourcesDir(o.cwd, o.issue);
  for (const [i, source] of (o.profile.plan.sources ?? []).entries()) {
    const { name, about } = source;
    if ("path" in source) {
      const there = existsSync(join(o.cwd, source.path));
      log("plan.source", { name, ok: there, seconds: 0, chars: 0 });
      listed.push({ name, about, where: source.path, ...(there ? {} : { missing: true }) });
      continue;
    }
    const ran = await o.exec({ command: source.command.replaceAll("{issue}", o.issue), cwd: o.cwd, timeoutSeconds: o.profile.gateStepTimeoutMinutes * 60, keepBytes: KEEP_CHARS * 4 });
    const why = reason(ran.exitCode);
    const text = why === undefined ? ran.output.slice(-KEEP_CHARS) : `not available: ${why}`;
    const where = join(dir, `${i + 1}-${name.replaceAll(" ", "-")}.txt`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(where, text);
    log("plan.source", { name, ok: why === undefined, seconds: ran.seconds, chars: why === undefined ? text.length : 0 });
    listed.push({ name, about, where });
  }
  return listed;
}

function reason(exitCode: number): string | undefined {
  if (exitCode === 124) return "it timed out";
  if (exitCode === 127) return "the command does not exist";
  return exitCode === 0 ? undefined : `exit ${exitCode}`;
}
