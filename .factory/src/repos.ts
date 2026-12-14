import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";

export type Repos = { home?: string; issues?: string };

export async function reposOf(o: { git: Git; cwd: string; profile: Profile }): Promise<Repos> {
  const home = await o.git.originRepo(o.cwd);
  return { home, issues: o.profile.issues ?? home };
}

export const forked = ({ home, issues }: Repos = {}): boolean => home !== undefined && issues?.toLowerCase() !== home.toLowerCase();
