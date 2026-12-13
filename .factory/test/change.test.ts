import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readChange } from "../src/change.ts";
import { logPath, readEvents } from "../src/log.ts";
import { exec } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import type { GitHub } from "../src/ports/github.ts";
import type { StationRunner } from "../src/ports/claude.ts";
import { parseProfile } from "../src/profile.ts";
import { run } from "../src/run.ts";
import { tick } from "../src/tasks.ts";
import { noPullRequests } from "./fake-gh.ts";

const DIR = "openspec/changes";
const ID = "menu-filter";

const proposal = "# Filter the menu\n\n## Why\n\nGuests want to see one category.\n";
const spec = "## ADDED Requirements\n\n### Requirement: A category filter\n";
const tasks = `## 1. The filter's logic
model: sonnet
- [ ] 1.1 A failing test, in src/lib/filter.test.ts
- [ ] 1.2 The filter, in src/lib/filter.ts

## 2. The chips on the page
proof: none
- [ ] 2.1 The chips
`;

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function change(cwd: string) {
  const root = join(cwd, DIR, ID);
  write(join(root, "proposal.md"), proposal);
  write(join(root, "specs", "menu", "spec.md"), spec);
  write(join(root, "specs", "chips", "spec.md"), spec.replace("category filter", "chip"));
  write(join(root, "tasks.md"), tasks);
  return root;
}

test("a change reads as a work order: the proposal's title, the proposal and its specs as the brief, the tasks as phases", () => {
  const cwd = mkdtempSync(join(tmpdir(), "fx-change-"));
  change(cwd);
  const chips = spec.replace("category filter", "chip");
  assert.deepEqual(readChange(cwd, DIR, ID), {
    title: "Filter the menu",
    brief: [proposal.trim(), `${DIR}/${ID}/specs/chips/spec.md`, chips.trim(), `${DIR}/${ID}/specs/menu/spec.md`, spec.trim()].join("\n\n"),
    phases: [
      { id: "1", title: "The filter's logic", model: "sonnet", proof: "test", detail: "- [ ] 1.1 A failing test, in src/lib/filter.test.ts\n- [ ] 1.2 The filter, in src/lib/filter.ts" },
      { id: "2", title: "The chips on the page", proof: "none", detail: "- [ ] 2.1 The chips" },
    ],
  });
});

for (const missing of ["proposal.md", "tasks.md"]) {
  test(`a change with no ${missing} is an error that names it`, () => {
    const cwd = mkdtempSync(join(tmpdir(), "fx-change-"));
    rmSync(join(change(cwd), missing));
    assert.throws(() => readChange(cwd, DIR, ID), (e: Error) => e.message.includes(join(cwd, DIR, ID, missing)));
  });
}

test("a proposal with no '# ' heading is an error that names it", () => {
  const cwd = mkdtempSync(join(tmpdir(), "fx-change-"));
  write(join(change(cwd), "proposal.md"), "## Why\n");
  assert.throws(() => readChange(cwd, DIR, ID), (e: Error) => e.message.includes(join(cwd, DIR, ID, "proposal.md")));
});

const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, models: { "fx-build": "sonnet" } });
const github: GitHub = { ...noPullRequests, issue: async () => ({ title: "Filter the menu", body: "By category." }) };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-change-run-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function fakeClock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

function cutRun(onBuild: (cwd: string, phase: string | undefined) => void = () => {}) {
  const cwd = repo();
  const prompts: { station: string; prompt: string }[] = [];
  let phase = 0;
  const runner: StationRunner = async (job) => {
    prompts.push({ station: job.station, prompt: job.prompt });
    if (job.station === "fx-cut") {
      change(cwd);
      const accepted = { ts: "2026-12-13T10:00:00.000Z", issue: "7", line: "feature", event: "cut.accepted", change: ID, phases: 2 };
      appendFileSync(logPath(cwd, "7"), JSON.stringify(accepted) + "\n");
    }
    if (job.station === "fx-build") onBuild(cwd, String(++phase));
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1 };
  };
  const go = () => run({ issue: "7", line: "feature", profile, runner, sinks: [], clock: fakeClock(), cwd, github, git: realGit, exec, checks: false });
  const events = () => readEvents(logPath(cwd, "7"));
  return { cwd, prompts, go, events };
}

test("a run with cut.accepted in its log builds fx-build phase by phase from the change", async () => {
  const { prompts, go, events } = cutRun();
  assert.deepEqual(await go(), { kind: "done" });
  const builds = events().filter((e) => e.event === "station.started" && e.station === "fx-build");
  assert.deepEqual(builds.map((e) => [e.phase, e.model]), [["1", "sonnet"], ["2", "sonnet"]]);
  const read = events().filter((e) => e.event === "work.read");
  assert.equal(read.length, 1);
  assert.deepEqual(read[0].phases, [{ id: "1", title: "The filter's logic", model: "sonnet", proof: "test" }, { id: "2", title: "The chips on the page", proof: "none" }]);
  const first = prompts.find((p) => p.station === "fx-build")!.prompt;
  assert.match(first, /Station: fx-build, phase 1: The filter's logic/);
  assert.match(first, /- \[ \] 1\.2 The filter, in src\/lib\/filter\.ts/);
  assert.match(first, /### Work order: Filter the menu/);
  assert.match(first, /openspec\/changes\/menu-filter\/specs\/menu\/spec\.md\n\n## ADDED Requirements/);
});

test("a ticked box does not change the change's work order: the run goes on", async () => {
  const { go, events } = cutRun((cwd, phase) => {
    const path = join(cwd, DIR, ID, "tasks.md");
    writeFileSync(path, tick(readFileSync(path, "utf8"), phase!));
  });
  assert.deepEqual(await go(), { kind: "done" });
  assert.deepEqual(events().filter((e) => e.event === "station.finished" && e.station === "fx-build").map((e) => [e.phase, e.status]), [["1", "done"], ["2", "done"]]);
});

test("an edited task's text changes the change's work order: the run halts, naming the change's folder", async () => {
  const { cwd, go } = cutRun((cwd) => {
    const path = join(cwd, DIR, ID, "tasks.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("The chips\n", "The chips, in blue\n"));
  });
  const d = await go();
  assert.equal(d.kind, "halt");
  assert.deepEqual(d.kind === "halt" && [d.station, d.why], ["fx-build", "the work order changed since the run read it"]);
  const needs = d.kind === "halt" ? d.needs : "";
  assert.ok(needs.includes(join(cwd, DIR, ID)), needs);
  assert.ok(needs.includes(logPath(cwd, "7")), needs);
});

test("an edited spec changes the change's work order too", async () => {
  const { go } = cutRun((cwd) => writeFileSync(join(cwd, DIR, ID, "specs", "menu", "spec.md"), "changed\n"));
  const d = await go();
  assert.deepEqual(d.kind === "halt" && d.why, "the work order changed since the run read it");
});
