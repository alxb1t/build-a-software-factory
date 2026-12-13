import { test } from "node:test";
import { openingPullRequests, withOrigin } from "./fake-gh.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checksFor } from "../src/accept.ts";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import type { StationRunner } from "../src/ports/claude.ts";
import { exec, type Exec } from "../src/ports/exec.ts";
import { realGit, type Git } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { testCommand } from "../src/proof.ts";
import { run } from "../src/run.ts";
import { writeWork } from "../src/work.ts";

const noFindings = (job: { prompt: string }) => {
  const path = /Write the findings to `([^`]+)`/.exec(job.prompt)?.[1];
  if (path !== undefined) writeFileSync(path, "[]");
};

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const NODE_TEST_UNNESTED = "env -u NODE_TEST_CONTEXT node --test";
const LIB = "export const two = () => 2;\n";
const LIB_TEST = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { two } from './lib.mjs';\ntest('two', () => assert.equal(two(), 2));\n";
const ALONE_TEST = "import { test } from 'node:test';\ntest('alone', () => {});\n";

function repo(files: Record<string, string> = {}): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-proof-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  writeFileSync(join(cwd, ".gitignore"), "ignored.log\n");
  for (const [file, text] of Object.entries(files)) writeFileSync(join(cwd, file), text);
  git(cwd, "add", ".");
  git(cwd, "commit", "-qm", "first");
  return cwd;
}

const base = { name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, test: { files: "\\.test\\.mjs$", command: `${NODE_TEST_UNNESTED} {files}` } };
const github = { ...openingPullRequests, issue: async () => ({ title: "T", body: "" }) };

function clock() {
  let t = Date.parse("2026-12-13T10:00:00.000Z");
  return () => new Date((t += 1000));
}

const committing = (act: (cwd: string) => void): StationRunner => async (job) => {
  if (job.station === "fx-build") {
    act(job.cwd);
    git(job.cwd, "add", "-A");
    git(job.cwd, "commit", "-qm", "Build");
  }
  noFindings(job);
  writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
  return { exitCode: 0, seconds: 1 };
};

const files = (f: Record<string, string>) => (cwd: string) => { for (const [file, text] of Object.entries(f)) writeFileSync(join(cwd, file), text); };

type Options = { profile?: object; proof?: "test" | "none"; files?: Record<string, string>; git?: Git; exec?: Exec; runner?: StationRunner };

async function go(act: (cwd: string) => void, o: Options = {}) {
  const cwd = repo(o.files);
  writeWork(workPath(cwd, "5"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: o.proof ?? "test" }] });
  const decision = await run({ issue: "5", line: "bugfix", profile: parseProfile(o.profile ?? base), runner: o.runner ?? committing(act), sinks: [], clock: clock(),
    cwd: withOrigin(cwd), github, git: o.git ?? realGit, exec: o.exec ?? exec, checks: true });
  const checked = readEvents(logPath(cwd, "5")).filter((e) => e.event === "station.checked" && e.station === "fx-build");
  return { cwd, decision, checked: checked[0] };
}

const one = { ...base, attempts: 1 };

test("a good phase: its new test is red on the base, and the tree is back at the new HEAD afterwards", async () => {
  const { cwd, decision, checked } = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: one });
  assert.equal(decision.kind, "done");
  assert.deepEqual(checked.failed, []);
  assert.deepEqual(checked.proof, { files: ["lib.test.mjs"], exitCode: 1, greenExitCode: 0 });
  assert.equal(git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "");
  assert.equal(readFileSync(join(cwd, "lib.mjs"), "utf8"), LIB);
});

test("a phase that changed no test file fails the proof", async () => {
  const { checked } = await go(files({ "lib.mjs": LIB }), { profile: one });
  assert.deepEqual(checked.failed, [{ check: "proof", why: "the phase changed no test file" }]);
  assert.equal(checked.proof, undefined);
});

test("a new test that passes without the change fails the proof", async () => {
  const { checked } = await go(files({ "lib.mjs": LIB, "alone.test.mjs": ALONE_TEST }), { profile: one });
  assert.deepEqual(checked.failed, [{ check: "proof", why: "the new tests pass without the change: alone.test.mjs" }]);
  assert.deepEqual(checked.proof, { files: ["alone.test.mjs"], exitCode: 0 });
});

test("a test command that does not exist, or runs out of time, could not be run on the base", async () => {
  const missing = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: { ...one, test: { files: "\\.test\\.mjs$", command: "no-such-tool-fx {files}" } } });
  assert.deepEqual(missing.checked.failed, [{ check: "proof", why: "the tests could not be run on the base: exit 127" }]);
  const slow: Exec = async (job) => job.command.includes("node --test") ? { exitCode: 124, seconds: 1, output: "" } : exec(job);
  const timedOut = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: one, exec: slow });
  assert.deepEqual(timedOut.checked.failed, [{ check: "proof", why: "the tests could not be run on the base: exit 124" }]);
});

test("the test run is given the gate's step timeout", async () => {
  const seen: number[] = [];
  const spy: Exec = async (job) => { if (job.command.includes("node --test")) seen.push(job.timeoutSeconds); return exec(job); };
  await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: { ...one, gateStepTimeoutMinutes: 3 }, exec: spy });
  assert.deepEqual(seen, [180, 180]);
});

test("what the test run leaves behind is removed, what git ignores is kept, and the tree is clean at the new HEAD", async () => {
  const command = `touch left.txt ignored.log; mkdir -p d; touch d/x; ${NODE_TEST_UNNESTED} {files}`;
  const { cwd, decision, checked } = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: { ...one, test: { files: "\\.test\\.mjs$", command } } });
  assert.equal(decision.kind, "done");
  assert.deepEqual(checked.proof, { files: ["lib.test.mjs"], exitCode: 1, greenExitCode: 0 });
  assert.equal(existsSync(join(cwd, "left.txt")), false);
  assert.equal(existsSync(join(cwd, "d")), false);
  assert.equal(existsSync(join(cwd, "ignored.log")), true);
  assert.ok(existsSync(logPath(cwd, "5")), "the factory's own folder is kept");
});

test("a change that deletes and renames files is taken back to the base for the test run, then put back", async () => {
  const seen = join(mkdtempSync(join(tmpdir(), "fx-proof-seen-")), "ls.txt");
  const command = `[ -e '${seen}' ] || ls > '${seen}'; ${NODE_TEST_UNNESTED} {files}`;
  const act = (cwd: string) => {
    git(cwd, "mv", "old.mjs", "lib.mjs");
    git(cwd, "rm", "-q", "gone.txt");
    writeFileSync(join(cwd, "kept.txt"), "changed\n");
    writeFileSync(join(cwd, "lib.test.mjs"), LIB_TEST);
  };
  const { cwd, decision, checked } = await go(act, { profile: { ...one, test: { files: "\\.test\\.mjs$", command } }, files: { "old.mjs": LIB, "gone.txt": "g\n", "kept.txt": "kept\n" } });
  assert.equal(decision.kind, "done");
  assert.deepEqual(readFileSync(seen, "utf8").trim().split("\n"), ["gone.txt", "kept.txt", "lib.test.mjs", "old.mjs"]);
  assert.deepEqual(checked.proof, { files: ["lib.test.mjs"], exitCode: 1, greenExitCode: 0 });
  assert.equal(readFileSync(join(cwd, "kept.txt"), "utf8"), "changed\n");
  assert.equal(existsSync(join(cwd, "gone.txt")), false);
  assert.equal(existsSync(join(cwd, "old.mjs")), false);
  assert.equal(git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "");
});

test("a modified test file is kept as changed for the test run", async () => {
  const act = (cwd: string) => {
    writeFileSync(join(cwd, "lib.mjs"), LIB);
    writeFileSync(join(cwd, "lib.test.mjs"), LIB_TEST);
  };
  const { checked } = await go(act, { profile: one, files: { "lib.test.mjs": ALONE_TEST } });
  assert.deepEqual(checked.failed, []);
  assert.deepEqual(checked.proof, { files: ["lib.test.mjs"], exitCode: 1, greenExitCode: 0 });
});

test("a phase whose proof is none has no proof check", async () => {
  const { decision, checked } = await go(files({ "lib.mjs": LIB }), { profile: one, proof: "none" });
  assert.equal(decision.kind, "done");
  assert.equal(checked.proof, undefined);
});

test("a step of the proof that throws fails the check, and the tree is still put back", async () => {
  const throwing: Exec = async (job) => { if (job.command.includes("node --test")) throw new Error("boom"); return exec(job); };
  const { cwd, checked } = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: one, exec: throwing });
  assert.deepEqual(checked.failed, [{ check: "proof", why: "the check failed: boom" }]);
  assert.equal(readFileSync(join(cwd, "lib.mjs"), "utf8"), LIB);
  assert.equal(git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "");
});

test("when the tree cannot be put back at the new HEAD, the run stops with an error", async () => {
  const stuck: Git = { ...realGit, putOnBranch: async () => {} };
  await assert.rejects(go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: one, git: stuck }), /the tree could not be put back at [0-9a-f]{40}/);
});

test("the proof depends on a clean tree and a new commit: after a phase with no commit it is skipped", async () => {
  const idle: StationRunner = async (job) => {
    writeFileSync(job.outcomePath, JSON.stringify({ station: job.station, status: "done" }));
    return { exitCode: 0, seconds: 1 };
  };
  const { checked } = await go(() => {}, { profile: one, runner: idle });
  assert.deepEqual(checked.failed, [{ check: "commit", why: "the station made no commit" }]);
  assert.deepEqual(checked.skipped, ["proof", "gate"]);
});

test("fx-build's checks run in this order, the proof only with the profile's test key", () => {
  const names = (raw: object, proof: "test" | "none" = "test") => checksFor("fx-build", parseProfile(raw), { id: "1", proof }).map((c) => c.name);
  assert.deepEqual(names(base), ["clean", "commit", "branch", "attribution", "comments", "proof", "gate"]);
  assert.deepEqual(names(base, "none"), ["clean", "commit", "branch", "attribution", "comments", "gate"]);
  const { test: _, ...noTest } = base;
  assert.deepEqual(names(noTest), ["clean", "commit", "branch", "attribution", "comments", "gate"]);
});

test("the test command gets the test files, each in single quotes, a quote in a name escaped", () => {
  assert.equal(testCommand("node --test {files}", ["a.test.ts", "it's b.test.ts"]), "node --test 'a.test.ts' 'it'\\''s b.test.ts'");
});

test("a test command that switches branch does not move the other branch: the tree is back on the run's branch", async () => {
  const command = "if [ -e .tmp/factory/ran ]; then exit 0; fi; touch .tmp/factory/ran; git switch -qf main; false {files}";
  const { cwd, decision, checked } = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: { ...one, test: { files: "\\.test\\.mjs$", command } } });
  assert.equal(decision.kind, "done");
  assert.deepEqual(checked.failed, []);
  assert.equal(git(cwd, "rev-parse", "main"), git(cwd, "rev-list", "--max-parents=0", "HEAD"));
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Build");
  assert.equal(readFileSync(join(cwd, "lib.mjs"), "utf8"), LIB);
});

test("a test command that detaches HEAD and deletes the run's branch: the tree is put back on the recreated branch, with one attempt of the model", async () => {
  const command = "if [ -e .tmp/factory/ran ]; then exit 0; fi; touch .tmp/factory/ran; git switch -q --detach; git branch -D fx/5 -q; false {files}";
  const jobs: string[] = [];
  const runner: StationRunner = async (job) => { jobs.push(job.station); return committing(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }))(job); };
  const { cwd, decision, checked } = await go(() => {}, { profile: { ...base, test: { files: "\\.test\\.mjs$", command } }, runner });
  assert.equal(decision.kind, "done");
  assert.deepEqual(checked.failed, []);
  assert.equal(jobs.filter((j) => j === "fx-build").length, 1);
  assert.equal(git(cwd, "branch", "--show-current"), "fx/5");
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "Build");
  assert.equal(git(cwd, "status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "");
});

test("a tree that cannot be put back stops the run with the tree-lost error whatever git said, and no second attempt starts", async () => {
  const jobs: string[] = [];
  const runner: StationRunner = async (job) => { jobs.push(job.station); return committing(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }))(job); };
  const broken: Git = { ...realGit, putOnBranch: async () => { throw new Error("git checkout failed: no such branch"); } };
  await assert.rejects(go(() => {}, { profile: base, runner, git: broken }), /the tree could not be put back at [0-9a-f]{40}/);
  assert.deepEqual(jobs, ["fx-build"]);
});

test("a test command that always fails fails the proof: the new tests do not pass with the change either", async () => {
  const { checked } = await go(files({ "lib.mjs": LIB, "lib.test.mjs": LIB_TEST }), { profile: { ...one, test: { files: "\\.test\\.mjs$", command: "false {files}" } } });
  assert.deepEqual(checked.failed, [{ check: "proof", why: "the new tests do not pass with the change either: exit 1" }]);
  assert.deepEqual(checked.proof, { files: ["lib.test.mjs"], exitCode: 1, greenExitCode: 1 });
});
