import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.ts";
import { fakeGhOnPath, recordingGh } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

fakeGhOnPath();
process.env.FX_PROFILE = fileURLToPath(new URL("fixtures/profile.json", import.meta.url));

const bare = (line: string) => line.replace(/^\d+:\d\d /, "");

function setup() {
  const origin = scratch("fx-again-origin-");
  execFileSync("git", ["init", "-q", "--bare", "-b", "dev", origin]);
  const cwd = scratch("fx-again-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "dev");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("commit", "-q", "--allow-empty", "-m", "first");
  git("remote", "add", "origin", origin);
  git("push", "-q", "origin", "dev");
  const remote = (...args: string[]) => execFileSync("git", args, { cwd: origin, encoding: "utf8" }).trim();
  const fx = async (...args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([...args, "--cwd", cwd], { out: (s) => out.push(s), err: (s) => err.push(s) });
    return { code, out: out.map(bare), err };
  };
  const log = join(cwd, ".tmp", "factory", "runs", "1.jsonl");
  const events = () => readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const remoteHas = (branch: string) => spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { cwd: origin }).status === 0;
  return { cwd, origin, git, remote, fx, log, events, remoteHas };
}

async function earlierRun(s: ReturnType<typeof setup>) {
  assert.equal((await s.fx("run", "1", "--line", "bugfix", "--stub")).code, 0);
  appendFileSync(s.log, JSON.stringify({ ts: "2026-01-01T00:00:00.000Z", issue: "1", line: "bugfix", event: "comment.posted", id: 77 }) + "\n");
  mkdirSync(join(s.cwd, ".tmp", "factory", "runs", "1"), { recursive: true });
  writeFileSync(join(s.cwd, ".tmp", "factory", "runs", "1", "old.txt"), "old");
  s.git("commit", "-q", "--allow-empty", "-m", "the earlier run's work");
  const old = s.git("rev-parse", "HEAD");
  s.git("push", "-q", "origin", "fx/1");
  return old;
}

test("--again deletes the run's branch on origin and here, starts the log anew from the default branch, and keeps the comment's id", async () => {
  const s = setup();
  const old = await earlierRun(s);
  s.git("switch", "-q", "dev");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.deepEqual(r.out.slice(0, 4), ["fx: issue 1 on line bugfix, started over", "  removed origin's fx/1", "  removed the branch fx/1", "  removed the earlier run's log"]);
  assert.equal(s.remoteHas("fx/1"), false);
  assert.equal(s.git("branch", "--show-current"), "fx/1");
  assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", old, "fx/1"], { cwd: s.cwd }).status, 1, "the new branch does not hold the earlier run's work");
  const events = s.events();
  assert.deepEqual({ event: events[0].event, id: events[0].id }, { event: "comment.posted", id: 77 });
  assert.equal(events[1].event, "run.started");
  assert.equal(events.filter((e) => e.event === "run.started").length, 1);
  assert.equal(existsSync(join(s.cwd, ".tmp", "factory", "runs", "1", "old.txt")), false);
  assert.equal(existsSync(join(s.cwd, ".tmp", "factory", "runs", "1.lock")), false);
});

test("--again while the checkout is on the run's branch switches to the default branch before deleting it", async () => {
  const s = setup();
  const old = await earlierRun(s);
  assert.equal(s.git("branch", "--show-current"), "fx/1");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.ok(r.out.includes("  removed the branch fx/1"));
  assert.equal(s.git("branch", "--show-current"), "fx/1");
  assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", old, "fx/1"], { cwd: s.cwd }).status, 1);
});

test("--again with no earlier run changes nothing and the run simply starts", async () => {
  const s = setup();
  s.git("push", "-q", "origin", "dev:fx/1");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.equal(r.out[0], "fx: issue 1 on line bugfix");
  assert.ok(!r.out.some((l) => l.startsWith("  removed")));
  assert.equal(s.remoteHas("fx/1"), true);
});

test("--again on a run begun on a branch that is not the factory's is a usage error that says to delete the log by hand", async () => {
  const s = setup();
  s.git("switch", "-qc", "mine");
  assert.equal((await s.fx("run", "1", "--line", "bugfix", "--stub")).code, 0);
  const before = readFileSync(s.log, "utf8");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 2);
  assert.match(r.err[0], /mine/);
  assert.match(r.err[0], /delete .*1\.jsonl.* by hand/);
  assert.equal(readFileSync(s.log, "utf8"), before);
  assert.equal(s.git("branch", "--show-current"), "mine");
});

test("a remote that refuses the delete stops --again with exit 1 and leaves everything as it was", async () => {
  const s = setup();
  await earlierRun(s);
  s.git("switch", "-q", "dev");
  s.remote("config", "receive.denyDeletes", "true");
  const before = readFileSync(s.log, "utf8");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 1);
  assert.equal(r.err.length, 1);
  assert.match(r.err[0], /^fx: the branch fx\/1 on origin could not be deleted: /);
  assert.equal(s.remoteHas("fx/1"), true);
  assert.equal(s.git("branch", "--list", "fx/1"), "fx/1");
  assert.equal(readFileSync(s.log, "utf8"), before);
  assert.equal(existsSync(join(s.cwd, ".tmp", "factory", "runs", "1", "old.txt")), true);
});

test("--again on a dirty tree is refused before anything is deleted", async () => {
  const s = setup();
  await earlierRun(s);
  writeFileSync(join(s.cwd, "edit.txt"), "mine");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 2);
  assert.equal(s.remoteHas("fx/1"), true);
  assert.ok(existsSync(s.log));
});

test("--again is a flag of run only", async () => {
  const s = setup();
  for (const args of [["next", "1", "--line", "bugfix"], ["status", "1"], ["station", "fx-build", "1", "--line", "bugfix", "--stub"], ["resume", "1"]]) {
    const r = await s.fx(...args, "--again");
    assert.equal(r.code, 2, args.join(" "));
    assert.match(r.err[0], /^fx: --again is for run only/);
  }
});

test("a run whose branch no longer exists says that --again starts it over", async () => {
  const s = setup();
  await earlierRun(s);
  s.git("switch", "-q", "dev");
  s.git("branch", "-qD", "fx/1");
  const r = await s.fx("run", "1", "--line", "bugfix", "--stub");
  assert.equal(r.code, 2);
  assert.equal(r.err[0].split("\n")[0], "fx: the run's branch fx/1 no longer exists: fx run 1 --line bugfix --again starts it over");
});

test("the usage text names --again in the line of run and says what it removes", async () => {
  const s = setup();
  const text = (await s.fx()).err.join("\n");
  assert.match(text, /fx run <issue> --line <line> \[--again\]/);
  assert.match(text, /--again removes the earlier run's log and its branch, here and on origin, which closes a pull request still open from it/);
});

test("--again on an issue whose run is still going is refused as a run is, and deletes nothing", async () => {
  const s = setup();
  await earlierRun(s);
  writeFileSync(join(s.cwd, ".tmp", "factory", "runs", "1.lock"), String(process.pid));
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 1);
  assert.deepEqual(r.err, [`fx: issue 1 is already running (pid ${process.pid})`]);
  assert.equal(s.remoteHas("fx/1"), true);
  assert.ok(existsSync(s.log));
});

test("--again keeps the run folder's work.md and brief.md, so a hand-written work order of a non-numbered issue starts over", async () => {
  const s = setup();
  const folder = join(s.cwd, ".tmp", "factory", "runs", "x-again");
  const work = "# Mine\n\n## Phase 1: Do it\n\nBy hand.\n";
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "work.md"), work);
  writeFileSync(join(folder, "brief.md"), "my brief\n");
  const first = await s.fx("run", "x-again", "--line", "bugfix", "--stub");
  assert.equal(first.code, 0, first.err.join("\n"));
  writeFileSync(join(folder, "old.txt"), "old");
  s.git("switch", "-q", "dev");
  const r = await s.fx("run", "x-again", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.equal(readFileSync(join(folder, "work.md"), "utf8"), work);
  assert.equal(readFileSync(join(folder, "brief.md"), "utf8"), "my brief\n");
  assert.equal(existsSync(join(folder, "old.txt")), false);
});

test("--again takes a run folder with a work order and no log as no earlier run, and leaves origin's branch", async () => {
  const s = setup();
  s.git("push", "-q", "origin", "dev:fx/1");
  const folder = join(s.cwd, ".tmp", "factory", "runs", "1");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "work.md"), "# Mine\n\n## Phase 1: Do it\n\nBy hand.\n");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.equal(r.out[0], "fx: issue 1 on line bugfix");
  assert.equal(s.remoteHas("fx/1"), true);
});

test("--again on a numbered issue removes the run folder, work.md and brief.md too, so the issue is read anew", async (t) => {
  const s = setup();
  const path = process.env.PATH;
  recordingGh(t, { stdout: JSON.stringify({ title: "Old", body: "From the old text." }) });
  await earlierRun(s);
  process.env.PATH = path;
  const folder = join(s.cwd, ".tmp", "factory", "runs", "1");
  assert.match(readFileSync(join(folder, "work.md"), "utf8"), /From the old text|^# Old$/m);
  s.git("switch", "-q", "dev");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.match(readFileSync(join(folder, "work.md"), "utf8"), /^# Issue 1$/m);
  assert.doesNotMatch(readFileSync(join(folder, "work.md"), "utf8"), /From the old text/);
  assert.equal(readFileSync(join(folder, "brief.md"), "utf8").trim(), "The body of issue 1.");
  assert.equal(existsSync(join(folder, "old.txt")), false);
});

test("--again on a numbered issue keeps a work.md and brief.md written by hand, which the script did not write from the issue", async () => {
  const s = setup();
  const folder = join(s.cwd, ".tmp", "factory", "runs", "1");
  const work = "# Mine\n\n## Phase 1: Do it\n\nBy hand.\n\n## Phase 2: And this\n\nAlso by hand.\n";
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "work.md"), work);
  writeFileSync(join(folder, "brief.md"), "my brief\n");
  await earlierRun(s);
  s.git("switch", "-q", "dev");
  const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.equal(readFileSync(join(folder, "work.md"), "utf8"), work);
  assert.equal(readFileSync(join(folder, "brief.md"), "utf8"), "my brief\n");
  assert.equal(existsSync(join(folder, "old.txt")), false);
});

for (const [edited, other] of [["work.md", "brief.md"], ["brief.md", "work.md"]]) {
  test(`--again on a numbered issue keeps both files when a person rewrote ${edited} over the one the script wrote, ${other} untouched`, async () => {
    const s = setup();
    await earlierRun(s);
    const folder = join(s.cwd, ".tmp", "factory", "runs", "1");
    const untouched = readFileSync(join(folder, other), "utf8");
    const mine = "# Mine\n\n## Phase 1: Do it\n\nBy hand.\n\n## Phase 2: More\n\nAlso by hand.\n";
    writeFileSync(join(folder, edited), mine);
    s.git("switch", "-q", "dev");
    const r = await s.fx("run", "1", "--line", "bugfix", "--again", "--stub");
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(readFileSync(join(folder, edited), "utf8"), mine);
    assert.equal(readFileSync(join(folder, other), "utf8"), untouched);
  });
}
