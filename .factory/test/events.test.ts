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
import { run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } });

async function go(commits: boolean) {
  const cwd = mkdtempSync(join(tmpdir(), "fx-events-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "none" }] });
  let n = 0;
  const runner: StationRunner = async (job) => {
    if (commits && job.station === "fx-build") {
      writeFileSync(join(job.cwd, "a.txt"), "a\n");
      git(job.cwd, "add", "-A");
      git(job.cwd, "commit", "-qm", "Build");
    }
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1, costUsd: 0.5 + ++n, tokensIn: 10, tokensOut: 4 };
  };
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  await run({ issue: "5", line: "bugfix", profile, runner, sinks: [], clock: () => new Date((t += 1000)), cwd, github: { issue: async () => ({ title: "T", body: "" }) }, git: realGit, exec, checks: true });
  return readEvents(logPath(cwd, "5"));
}

test("station.finished carries the attempt", async () => {
  const finished = (await go(true)).filter((e) => e.event === "station.finished" && e.station === "fx-build");
  assert.deepEqual(finished.map((e) => [e.status, e.attempt]), [["done", 1]]);
});

test("a halt after the attempts were used carries no cost and no tokens: they are on the station.rejected events", async () => {
  const events = await go(false);
  const rejected = events.filter((e) => e.event === "station.rejected");
  assert.deepEqual(rejected.map((e) => [e.attempt, e.costUsd, e.tokensIn, e.tokensOut]), [[1, 1.5, 10, 4], [2, 2.5, 10, 4]]);
  const halted = events.find((e) => e.event === "station.finished" && e.station === "fx-build")!;
  assert.equal(halted.status, "halt");
  assert.equal(halted.attempt, 2);
  for (const field of ["costUsd", "tokensIn", "tokensOut", "cacheRead", "cacheWrite"]) assert.equal(field in halted, false, field);
});
