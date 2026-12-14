import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { checkTree } from "./branch.ts";
import { briefPath } from "./brief.ts";
import { UsageError } from "./check.ts";
import { COMMENT_POSTED } from "./comment.ts";
import { fileSink, logPath, readEvents } from "./log.ts";
import { stillAsWrittenFromIssue, workPath } from "./order.ts";
import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";

export async function startOver(o: { git: Git; cwd: string; profile: Profile; issue: string }): Promise<string[] | undefined> {
  const path = logPath(o.cwd, o.issue);
  const folder = path.replace(/\.jsonl$/, "");
  if (!existsSync(path)) return undefined;
  const events = readEvents(path);
  const { branchPrefix, defaultBranch } = o.profile;
  const branch = `${branchPrefix}${o.issue}`;
  const was = events.find((e) => e.event === "run.started")?.branch;
  if (typeof was === "string" && was !== "" && !was.startsWith(branchPrefix)) {
    throw new UsageError(`the earlier run of issue ${o.issue} was on the branch ${was}, which is not the factory's to delete: delete the run's log ${path} by hand to start it over`);
  }
  await checkTree(o);

  const removed: string[] = [];
  const gone = await o.git.deleteRemoteBranch(o.cwd, branch).catch((error: Error) => {
    throw new Error(`the branch ${branch} on origin could not be deleted: ${error.message}`);
  });
  if (gone) removed.push(`removed origin's ${branch}`);
  if (await o.git.hasRef(o.cwd, `refs/heads/${branch}`)) {
    if ((await o.git.currentBranch(o.cwd)) === branch) await o.git.switchTo(o.cwd, defaultBranch);
    await o.git.deleteBranch(o.cwd, branch);
    removed.push(`removed the branch ${branch}`);
  }
  const comment = events.findLast((e) => e.event === COMMENT_POSTED);
  rmSync(path, { force: true });
  const work = workPath(o.cwd, o.issue);
  const kept = stillAsWrittenFromIssue(work) ? [] : [work, briefPath(work)].map((file) => basename(file));
  for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    if (!kept.includes(name)) rmSync(join(folder, name), { recursive: true, force: true });
  }
  if (comment) fileSink(path).write(comment);
  removed.push("removed the earlier run's log");
  return removed;
}
