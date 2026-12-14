// The branch a run works on, chosen at the start of fx run, and the base its work is measured from.
import { realpathSync } from "node:fs";
import { UsageError } from "./check.ts";
import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";

export type Where = { branch: string; base: string; fetched?: boolean; from?: string };

type On = { git: Git; cwd: string; profile: Profile; issue: string };

export async function startBranch(o: On, first: () => Promise<unknown> = async () => {}, run?: { branch?: string; line?: string }): Promise<Where> {
  const now = await checkTree(o);
  if (run?.branch !== undefined && run.branch !== now && !(await o.git.hasRef(o.cwd, `refs/heads/${run.branch}`))) {
    throw new UsageError(`the run's branch ${run.branch} no longer exists: fx run ${o.issue} --line ${run.line} --again starts it over`);
  }
  await first();
  const fetched = await settle(o, now, run);
  return { ...(await where(o)), ...(fetched === undefined ? {} : { fetched }) };
}

export async function checkTree(o: { git: Git; cwd: string }): Promise<string> {
  const top = await o.git.topLevel(o.cwd).catch(() => {
    throw new UsageError(`not a git repository: ${o.cwd}`);
  });
  if (realpathSync(top) !== realpathSync(o.cwd)) throw new UsageError(`fx run works at the top level of a repository: ${o.cwd} is inside ${top}`);
  const dirty = await o.git.dirtyPaths(o.cwd);
  if (dirty.length > 0) throw new UsageError(`the tree is not clean: ${dirty.slice(0, 3).join(", ")}`);
  const now = await o.git.currentBranch(o.cwd);
  if (now === "") throw new UsageError(`${o.cwd} is on a detached HEAD: switch to a branch first`);
  return now;
}

async function settle(o: On, now: string, run?: { branch?: string }): Promise<boolean | undefined> {
  const { defaultBranch, branchPrefix } = o.profile;
  if (run) {
    if (run.branch !== undefined && run.branch !== now) await o.git.switchTo(o.cwd, run.branch);
    return undefined;
  }
  if (now !== defaultBranch && !now.startsWith(branchPrefix)) return undefined;
  const fetched = await o.git.fetch(o.cwd, defaultBranch);
  const remote = `origin/${defaultBranch}`;
  const from = (await o.git.hasRef(o.cwd, remote)) ? remote : defaultBranch;
  if (!(await o.git.hasRef(o.cwd, from))) throw new UsageError(`the default branch ${defaultBranch} is needed in ${o.cwd}`);
  await o.git.switchTo(o.cwd, `${branchPrefix}${o.issue}`, from);
  return fetched;
}

export async function where(o: On): Promise<Where> {
  const branch = await o.git.currentBranch(o.cwd);
  const remote = `origin/${o.profile.defaultBranch}`;
  const ref = (await o.git.hasRef(o.cwd, remote)) ? remote : o.profile.defaultBranch;
  const base = await o.git.mergeBase(o.cwd, "HEAD", ref).catch(() => {
    throw new UsageError(`no merge base of HEAD with ${ref} in ${o.cwd}: the default branch ${o.profile.defaultBranch} is needed`);
  });
  return { branch, base };
}
