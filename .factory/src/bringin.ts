import type { Where } from "./branch.ts";
import { logPath, readEvents, type Log } from "./log.ts";
import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";

export type BroughtIn = { ok: true; moved: "nothing" | "rebased" | "merged"; head: string } | { ok: false; why: string };

type On = { git: Git; cwd: string; profile: Profile; log: Log };

export async function bringIn(o: On, at: Pick<Where, "branch" | "base">): Promise<BroughtIn> {
  const remote = `origin/${o.profile.defaultBranch}`;
  let why = "the default branch could not be fetched";
  if (!(await o.git.fetch(o.cwd, o.profile.defaultBranch, { stopped: (text) => (why = text) })) || !(await o.git.hasRef(o.cwd, remote))) {
    return { ok: false, why };
  }
  const oldHead = await o.git.head(o.cwd);
  if (await o.git.isAncestor(o.cwd, remote, "HEAD")) return { ok: true, moved: "nothing", head: oldHead };
  const onto = await o.git.mergeBase(o.cwd, remote, remote);
  const pushed = await o.git.isPushed(o.cwd, at.branch);
  const conflicts = pushed ? await o.git.mergeIn(o.cwd, remote) : await o.git.rebaseOnto(o.cwd, remote);
  if (conflicts.length > 0) return { ok: false, why: `the default branch moved and does not merge cleanly: ${conflicts.join(", ")}` };
  const newHead = await o.git.head(o.cwd);
  o.log(pushed ? "branch.merged" : "branch.rebased", { onto, oldHead, newHead });
  return { ok: true, moved: pushed ? "merged" : "rebased", head: newHead };
}

export async function undoKilled(o: Omit<On, "log"> & { issue: string }, log: Log): Promise<void> {
  const events = readEvents(logPath(o.cwd, o.issue));
  const last = events.findLast((e) => e.station === "fx-release" && (e.event === "station.started" || e.event === "station.finished"));
  const branch = events.find((e) => e.event === "run.started")?.branch;
  if (last?.event !== "station.started" || typeof branch !== "string") return;
  if (await o.git.abortStopped(o.cwd, branch, `origin/${o.profile.defaultBranch}`)) log("branch.restored", { branch });
}
