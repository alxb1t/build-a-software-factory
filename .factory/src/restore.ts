import type { Git } from "./ports/git.ts";

export class TreeLost extends Error {}

export async function restore(git: Git, cwd: string, branch: string, sha: string): Promise<void> {
  const lost = (why: string) => new TreeLost(`the tree could not be put back at ${sha} in ${cwd}${why}`);
  try {
    await git.putOnBranch(cwd, branch, sha);
    await git.removeUntracked(cwd);
    if (!(await git.isClean(cwd)) || (await git.head(cwd)) !== sha || (await git.currentBranch(cwd)) !== branch) throw lost("");
  } catch (error) {
    throw error instanceof TreeLost ? error : lost(`: ${(error as Error).message}`);
  }
}
