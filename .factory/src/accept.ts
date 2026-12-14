// What the script checks itself after a station: one small function a check, the list for each station as data.
import { addedComments } from "./comments.ts";
import type { GateResult } from "./gate.ts";
import type { Exec } from "./ports/exec.ts";
import type { Git } from "./ports/git.ts";
import type { Profile } from "./profile.ts";
import { proof } from "./proof.ts";
import { acceptedChange, tasksOf } from "./change.ts";
import { TreeLost } from "./restore.ts";
import { SIMPLIFY } from "./simplify.ts";

export type Failure = { check: string; why: string };
export type Context = {
  git: Git; exec: Exec; cwd: string; issue: string; profile: Profile; before: string; after: string; branch: string; gate: () => Promise<GateResult>;
  phase?: { id: string; proof: "test" | "none" };
  data?: Record<string, unknown>;
  note: (key: string, value: unknown) => void;
};
export type Check = { name: string; rule: string; needs?: string[]; run: (c: Context) => Promise<string | undefined> };
export type Checked = { failed: Failure[]; skipped: string[]; notes: Record<string, unknown> };

export const FIX = "fx-fix";

const ATTRIBUTION = /^[^A-Za-z0-9]*(co-authored-by:|generated (by|with))/i;

export const clean: Check = {
  name: "clean",
  rule: "commit all your work: leave no uncommitted change and no untracked file",
  run: async (c) => ((await c.git.isClean(c.cwd)) ? undefined : "the station left uncommitted changes"),
};

const history: Check = {
  name: "history",
  rule: "do not amend, rebase or reset what was there",
  run: async (c) => ((await c.git.isAncestor(c.cwd, c.before, c.after)) ? undefined : "the station rewrote history"),
};

export const commit: Check = {
  name: "commit",
  rule: "end on at least one new commit on top of where the branch stood, unless the phase needs no change and your outcome says so with data.noChange; do not amend, rebase or reset what was there",
  run: async (c) => {
    if (c.after === c.before) return "the station made no commit";
    return history.run(c);
  },
};

export const branch: Check = {
  name: "branch",
  rule: "stay on the branch named above",
  run: async (c) => {
    const now = await c.git.currentBranch(c.cwd);
    return now === c.branch ? undefined : `the station left branch ${c.branch} for ${now || "a detached HEAD"}`;
  },
};

export const attribution: Check = {
  name: "attribution",
  rule: "no attribution line in a commit message: no Co-Authored-By, no Generated with or by",
  run: async (c) => {
    const lines = (await c.git.messagesSince(c.cwd, c.before)).flatMap((m) => m.split("\n"));
    const found = lines.find((l) => ATTRIBUTION.test(l));
    return found === undefined ? undefined : `a commit message carries an attribution line: ${found}`;
  },
};

const comments: Check = {
  name: "comments",
  rule: "add no comment: a reason that matters goes into a test's name or the commit message; a comment that is already there may be reworded or removed",
  run: async (c) => {
    const added = await c.git.added(c.cwd, c.before, c.after);
    const removed = await c.git.removed(c.cwd, c.before, c.after);
    const found = addedComments(added, removed, c.profile.comments.allow).map((l) => `${l.path}:${l.line}`);
    if (found.length === 0) return undefined;
    return `the change adds a comment: ${found.slice(0, 5).join(", ")}${found.length > 5 ? ` and ${found.length - 5} more` : ""}`;
  },
};

const gate: Check = {
  name: "gate",
  needs: ["clean", "commit"],
  rule: "the gate's checks listed above pass on your last commit",
  run: async (c) => {
    const r = await c.gate();
    const problems = [
      r.ok ? "" : `the gate's phase tier is not ok: ${r.steps.filter((s) => s.status !== "ok").map((s) => s.step).join(", ")}`,
      r.clean ? "" : "the gate's phase tier ran on a tree that is not clean",
      r.head === c.after ? "" : `the gate's phase tier ran on ${r.head}, not on the new HEAD ${c.after}`,
    ];
    return problems.filter((p) => p !== "").join("; ") || undefined;
  },
};

const tasksKept: Check = {
  name: "tasks-kept",
  rule: "leave tasks.md of the run's change exactly as it was: do not tick, untick or edit it",
  run: async (c) => {
    const change = acceptedChange(c.cwd, c.issue);
    if (change === undefined) return undefined;
    const path = tasksOf(c.profile.spec.dir, change);
    return (await c.git.changes(c.cwd, c.before, c.after)).some((f) => f.path === path) ? `the station changed ${path}` : undefined;
  },
};

const unmoved: Check = {
  name: "no-change",
  rule: "an outcome that says nothing changed ends on the commit it started from",
  run: async (c) => (c.after === c.before ? undefined : "the outcome says nothing changed, but there is a new commit"),
};

export const noChangeChecks: Check[] = [unmoved, clean, branch];

const gateWhenMoved: Check = { ...gate, needs: ["clean", "history"], run: async (c) => (c.after === c.before ? undefined : gate.run(c)) };

export function checksFor(station: string, profile: Profile, phase?: Context["phase"], change = false): Check[] {
  const common = [branch, ...(profile.commit.attribution ? [] : [attribution]), ...(profile.comments.forbid ? [comments] : [])];
  if (station === SIMPLIFY || station === FIX) return [clean, history, ...common, tasksKept, gateWhenMoved];
  if (station !== "fx-build") return [];
  const proven = profile.test !== undefined && phase?.proof === "test";
  return [clean, commit, ...common, ...(change ? [tasksKept] : []), ...(proven ? [proof] : []), gate];
}

export async function accept(checks: Check[], c: Omit<Context, "note">): Promise<Checked> {
  const result: Checked = { failed: [], skipped: [], notes: {} };
  const note = (key: string, value: unknown) => { result.notes[key] = value; };
  for (const check of checks) {
    if (check.needs?.some((n) => result.failed.some((f) => f.check === n) || result.skipped.includes(n))) {
      result.skipped.push(check.name);
      continue;
    }
    const why = await check.run({ ...c, note }).catch((error: Error) => {
      if (error instanceof TreeLost) throw error;
      return `the check failed: ${error.message}`;
    });
    if (why !== undefined) result.failed.push({ check: check.name, why });
  }
  return result;
}
