import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import type { StationRunner } from "../src/ports/claude.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { resume, run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } });
const github = { issue: async () => ({ title: "T", body: "" }) };

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-before-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

test("a phase is judged against where it first started, through rejections, a halt and a resume", async () => {
  const cwd = repo();
  const c = clock();
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "test" }] });
  let builds = 0;
  const runner: StationRunner = async (job) => {
    if (job.station === "fx-build") {
      const n = ++builds;
      const bad = n <= 2;
      writeFileSync(join(job.cwd, `f${n}.ts`), bad ? "// why\nexport {};\n" : "export {};\n");
      git(job.cwd, "add", "-A");
      git(job.cwd, "commit", "-qm", bad ? `Build ${n}\n\nCo-Authored-By: Someone <s@example.com>` : `Build ${n}`);
    }
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1 };
  };
  const go = () => run({ issue: "5", line: "bugfix", profile, runner, sinks: [], clock: c, cwd, github, git: realGit, exec, checks: true });
  const start = git(cwd, "rev-parse", "HEAD");

  assert.equal((await go()).kind, "halt");
  resume({ issue: "5", cwd, clock: c });
  assert.equal((await go()).kind, "halt");

  const checked = readEvents(logPath(cwd, "5")).filter((e) => e.event === "station.checked");
  assert.deepEqual(checked.map((e) => e.attempt), [1, 2, 1, 2]);
  for (const e of checked) assert.deepEqual((e.failed as { check: string }[]).map((f) => f.check), ["attribution", "comments"], `attempt ${e.attempt}`);
  const started = readEvents(logPath(cwd, "5")).filter((e) => e.event === "station.started");
  assert.deepEqual(started.map((e) => e.before), [start, start, start, start]);
});
