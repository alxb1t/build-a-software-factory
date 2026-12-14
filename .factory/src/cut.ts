import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readBrief } from "./brief.ts";
import { attribution, branch, checksFor, clean, commit, type Check, type Context } from "./accept.ts";
import { CHANGE_ID, changeDir, folderOf, specFiles } from "./change.ts";
import { PHASED } from "./next.ts";
import { workPath } from "./order.ts";
import type { Profile } from "./profile.ts";
import { planText, settledPlan } from "./settled.ts";
import { readTasks } from "./tasks.ts";

export const CUT = "fx-cut";

const id = (c: Context) => String(c.data?.change);
const root = (c: Context) => changeDir(c.cwd, c.profile.spec.dir, id(c));

const change: Check = {
  name: "change",
  rule: `name the change in the outcome's data.change, an id matching ${CHANGE_ID.source}, whose folder holds proposal.md, tasks.md and at least one specs/<capability>/spec.md`,
  run: async (c) => {
    if (typeof c.data?.change !== "string" || !CHANGE_ID.test(c.data.change)) return `data.change is not a change id matching ${CHANGE_ID.source}: ${JSON.stringify(c.data?.change)}`;
    const missing = ["proposal.md", "tasks.md"].filter((name) => !existsSync(join(root(c), name)));
    if (specFiles(c.cwd, c.profile.spec.dir, id(c)).length === 0) missing.push("specs/<capability>/spec.md");
    return missing.length === 0 ? undefined : `${join(c.profile.spec.dir, id(c))} lacks ${missing.join(", ")}`;
  },
};

const tasks: Check = {
  name: "tasks",
  needs: ["change"],
  rule: "tasks.md reads as phases and boxes, and no box is ticked",
  run: async (c) => {
    const path = join(root(c), "tasks.md");
    const phases = readTasks(readFileSync(path, "utf8"), path);
    const ticked = phases.flatMap((p) => p.boxes).filter((b) => b.ticked).map((b) => b.id);
    c.note("phases", phases.length);
    return ticked.length === 0 ? undefined : `tasks.md has ticked boxes: ${ticked.join(", ")}`;
  },
};

const onlyTheChange: Check = {
  name: "only-the-change",
  needs: ["change"],
  rule: "change no file outside the change's folder: a cut writes no code and no test",
  run: async (c) => {
    const inside = `${folderOf(c.profile.spec.dir, id(c))}/`;
    const outside = (await c.git.changes(c.cwd, c.before, c.after)).map((f) => f.path).filter((path) => !path.startsWith(inside));
    return outside.length === 0 ? undefined : `the cut changed files outside ${inside}: ${outside.slice(0, 5).join(", ")}`;
  },
};

const validate = (command: string): Check => ({
  name: "validate",
  needs: ["change"],
  rule: `the change passes \`${command}\``,
  run: async (c) => {
    const r = await c.exec({ command: command.replaceAll("{change}", id(c)), cwd: c.cwd, timeoutSeconds: c.profile.gateStepTimeoutMinutes * 60 });
    if (r.exitCode === 127) return "the spec's validate command could not be run";
    return r.exitCode === 0 ? undefined : `the spec's validate command failed (exit code ${r.exitCode}): ${r.output.trim().split("\n").slice(-5).join("\n")}`;
  },
});

export function cutChecks(profile: Profile): Check[] {
  const common = [clean, commit, branch, ...(profile.commit.attribution ? [] : [attribution])];
  return [...common, change, tasks, onlyTheChange, ...(profile.spec.validate ? [validate(profile.spec.validate)] : [])];
}

export function cutInput(o: { cwd: string; issue: string; profile: Profile }): { brief: string; dir: string; held: string[]; plan?: string } {
  const held = checksFor(PHASED, o.profile, { id: "", proof: "test" }, true).map((c) => c.rule);
  const plan = settledPlan(o.cwd, o.issue);
  return { brief: readBrief(workPath(o.cwd, o.issue), ""), dir: o.profile.spec.dir, held, ...(plan ? { plan: planText(plan) } : {}) };
}
