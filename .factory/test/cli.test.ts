import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { main, show } from "../src/cli.ts";
import { workPath } from "../src/order.ts";
import { writeWork } from "../src/work.ts";
import { fakeGhOnPath } from "./fake-gh.ts";

fakeGhOnPath();

const FX = fileURLToPath(new URL("../fx.ts", import.meta.url));
const FIXTURE = fileURLToPath(new URL("fixtures/profile.json", import.meta.url));
process.env.FX_PROFILE = FIXTURE;

// A git repository on the profile's default branch with one empty commit: the target checkout.
function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "fx-cli-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd });
  git("init", "-q", "-b", "dev");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("commit", "-q", "--allow-empty", "-m", "first");
  return cwd;
}

function setup() {
  const cwd = repo();
  const fx = async (...args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([...args, "--cwd", cwd], { out: (s) => out.push(s), err: (s) => err.push(s) });
    return { code, out, err };
  };
  return { cwd, fx };
}

// A hand-written work order for issue 1 with these phase ids.
function withWork(cwd: string, ...ids: string[]) {
  writeWork(workPath(cwd, "1"), { title: "T", brief: "B", phases: ids.map((id) => ({ id, title: `Phase ${id}`, detail: "", proof: "test" as const })) });
}

test("decisions print as one plain line each", () => {
  assert.equal(show({ kind: "station", station: "fx-build", model: "sonnet" }), "station fx-build model=sonnet");
  assert.equal(show({ kind: "station", station: "fx-release" }), "station fx-release");
  assert.equal(show({ kind: "station", station: "fx-build", phase: "2", model: "opus" }), "station fx-build phase=2 model=opus");
  assert.equal(show({ kind: "halt", station: "fx-converge", why: "red", needs: "a fix" }), "halt fx-converge: red — needs: a fix");
  assert.equal(show({ kind: "halt", why: "unknown line: x", needs: "a line" }), "halt: unknown line: x — needs: a line");
  assert.equal(show({ kind: "wait", station: "fx-plan", who: "person", why: "scope?" }), "wait fx-plan on person: scope?");
  assert.equal(show({ kind: "done" }), "done");
});

test("next prints the decision and changes nothing", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1");
  assert.deepEqual(await fx("next", "1", "--line", "bugfix"), { code: 0, out: ["station fx-build phase=1 model=sonnet"], err: [] });
  const status = await fx("status", "1");
  assert.match(status.out.join("\n"), /no run/);
});

test("run --stub walks bugfix to done, then next says done", async () => {
  const { cwd, fx } = setup();
  const r = await fx("run", "1", "--line", "bugfix", "--stub");
  assert.equal(r.code, 0);
  assert.equal(r.out.at(-1), "done");
  assert.deepEqual((await fx("next", "1", "--line", "bugfix")).out, ["done"]);
  assert.deepEqual((await fx("next", "1")).out, ["done"], "the line is read from the log when not given");
  assert.ok(!readFileSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl"), "utf8").includes("station.checked"), "a stub is not checked");
});

test("a stub halt exits 3, status shows it, resume and run finish the line", async () => {
  const { fx } = setup();
  const halted = await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  assert.equal(halted.code, 3);
  assert.match(halted.out.at(-1)!, /^halt fx-converge: stub — needs: /);

  const status = await fx("status", "1");
  assert.equal(status.code, 0);
  assert.match(status.out.join("\n"), /fx-build 1\s+done/);
  assert.match(status.out.join("\n"), /fx-converge\s+halt/);
  assert.match(status.out.join("\n"), /halt fx-converge/);

  assert.equal((await fx("run", "1", "--line", "bugfix", "--stub")).code, 3, "still halted before resume");
  const resumed = await fx("resume", "1");
  assert.equal(resumed.code, 0);
  const done = await fx("run", "1", "--stub");
  assert.equal(done.code, 0);
  assert.equal(done.out.at(-1), "done");
});

test("station runs one station by hand and logs it", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1");
  const r = await fx("station", "fx-build", "1", "--line", "bugfix", "--stub");
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, ["fx-build 1: done (stub)"]);
  assert.match((await fx("status", "1")).out.join("\n"), /fx-build 1\s+done/);
});

test("usage errors exit 2", async () => {
  const { fx } = setup();
  for (const args of [[], ["fly"], ["next"], ["run", "1", "--line", "bugfix", "--colour"], ["station", "fx-build"]]) {
    const r = await fx(...args);
    assert.equal(r.code, 2, `fx ${args.join(" ")}`);
    assert.ok(r.err.length > 0);
  }
});

test("the usage text names fx-converge among the stations the script checks", async () => {
  const { fx } = setup();
  assert.match((await fx()).err.join("\n"), /check fx-build, fx-simplify and fx-converge themselves/);
});

test("run without --stub uses the real runner, its binary from FX_CLAUDE_BIN", async () => {
  // The real runner is reached only through FX_CLAUDE_BIN; pointing it at a missing binary halts the station.
  const { cwd } = setup();
  const r = spawnSync(process.execPath, [FX, "run", "1", "--line", "bugfix", "--cwd", cwd], {
    encoding: "utf8",
    env: { ...process.env, FX_CLAUDE_BIN: join(cwd, "no-such-claude") },
  });
  assert.equal(r.status, 3);
  assert.match(r.stdout, /halt fx-build: the station wrote no outcome \(exit code 127\)/);
});

test("resume on a run that is not halted exits 1 and says why", async () => {
  const { fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub");
  const r = await fx("resume", "1");
  assert.equal(r.code, 1);
  assert.match(r.err.join(""), /not halted/);
});

test("fx.ts is the entry and exits with the decision's code", () => {
  const { cwd } = setup();
  const r = spawnSync(process.execPath, [FX, "next", "1", "--line", "nope", "--cwd", cwd], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown line: nope/);
});

test("a --line that is not the log's line is a usage error in every command, before anything runs or is logged", async () => {
  const { cwd, fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  const path = join(cwd, ".tmp", "factory", "runs", "1.jsonl");
  const before = readFileSync(path, "utf8");
  for (const args of [["next", "1"], ["run", "1", "--stub"], ["station", "fx-build", "1", "--stub"], ["station", "fx-cut", "1", "--stub"], ["status", "1"], ["resume", "1"]]) {
    const r = await fx(...args, "--line", "feature");
    assert.equal(r.code, 2, args.join(" "));
    assert.match(r.err[0], /issue 1 is on line bugfix/);
    assert.equal((await fx(...args, "--line", "nope")).code, 2, `${args.join(" ")} on an unknown line`);
  }
  assert.equal(readFileSync(path, "utf8"), before);
});

test("station refuses a halted run, prints what next prints and exits 3, until resume", async () => {
  const { cwd, fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  const lines = () => readFileSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl"), "utf8").split("\n").length;
  const before = lines();
  const r = await fx("station", "fx-converge", "1", "--stub");
  assert.equal(r.code, 3);
  assert.deepEqual(r.out, (await fx("next", "1")).out);
  assert.equal(lines(), before, "nothing was run or logged");
  await fx("resume", "1");
  assert.equal((await fx("station", "fx-converge", "1", "--stub")).code, 0);
});

test("station on the next station halts and resumes like a step of run", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1");
  const r = await fx("station", "fx-build", "1", "--line", "bugfix", "--stub-halt", "fx-build");
  assert.equal(r.code, 3);
  assert.match((await fx("next", "1")).out[0], /^halt fx-build: stub/);
  assert.equal((await fx("resume", "1")).code, 0, "the halt was logged, so resume works");
});

test("station with a name that is not on the run's line is a usage error and logs nothing", async () => {
  const { cwd, fx } = setup();
  for (const name of ["fx-cut", "nope"]) {
    const r = await fx("station", name, "1", "--line", "bugfix", "--stub");
    assert.equal(r.code, 2, name);
  }
  assert.equal(existsSync(join(cwd, ".tmp")), false);
});

test("station out of order is a manual run: the run's standing does not change", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1");
  const r = await fx("station", "fx-release", "1", "--line", "bugfix", "--stub");
  assert.equal(r.code, 0);
  assert.deepEqual((await fx("next", "1", "--line", "bugfix")).out, ["station fx-build phase=1 model=sonnet"], "no run.started: the line is not tied");
  assert.equal((await fx("next", "1")).code, 0);
});

test("status rows leave manual runs out, like next: a manual halt after a finished run shows nothing", async () => {
  const { fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub");
  assert.equal((await fx("station", "fx-build", "1", "--stub-halt", "fx-build")).code, 3);
  const out = (await fx("status", "1")).out.join("\n");
  assert.match(out, /fx-build 1\s+done/);
  assert.match(out, /next: done/);
});

test("an issue or station name that would escape the runs folder is a usage error and writes nothing", async () => {
  const { cwd, fx } = setup();
  for (const args of [["run", "../../../escaped", "--line", "bugfix", "--stub"], ["station", "../README", "5", "--line", "bugfix", "--stub"],
    ["status", "../../x"], ["station", "fx-build", "a/b", "--line", "bugfix", "--stub"]]) {
    assert.equal((await fx(...args)).code, 2, args.join(" "));
  }
  assert.deepEqual(readdirSync(cwd), [".git"]);
});

test("a garbage line and a null line in the middle do not stop status, and warn once", async (t) => {
  const warn = t.mock.method(console, "error", () => {});
  const { cwd, fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub");
  const path = join(cwd, ".tmp", "factory", "runs", "1.jsonl");
  const lines = readFileSync(path, "utf8").split("\n");
  lines[1] = "garbage";
  lines[2] = "null";
  writeFileSync(path, lines.join("\n"));
  const r = await fx("status", "1");
  assert.equal(r.code, 0);
  assert.equal(r.err.length, 0);
  assert.equal(warn.mock.callCount(), 2, "one warning for each bad line");
});

test("a torn last line: resume is not lost, and run finishes the line", async () => {
  const { cwd, fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  const path = join(cwd, ".tmp", "factory", "runs", "1.jsonl");
  writeFileSync(path, readFileSync(path, "utf8") + '{"event": "sta');
  assert.equal((await fx("resume", "1")).code, 0);
  assert.equal(readFileSync(path, "utf8").split("\n").filter((l) => l.includes("halt.cleared")).length, 1);
  const r = await fx("run", "1", "--stub");
  assert.equal(r.code, 0);
  assert.equal(r.out.at(-1), "done");
});

test("run with an unknown line is exit 2 and the issue can still be run on a real line", async () => {
  const { cwd, fx } = setup();
  assert.equal((await fx("run", "1", "--line", "bugfx", "--stub")).code, 2);
  assert.equal(existsSync(join(cwd, ".tmp")), false);
  assert.equal((await fx("run", "1", "--line", "bugfix", "--stub")).code, 0);
});

test("a run already going on the issue is exit 1; next and status take no lock", async () => {
  const { cwd, fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  writeFileSync(join(cwd, ".tmp", "factory", "runs", "1.lock"), String(process.pid));
  const r = await fx("run", "1", "--stub");
  assert.equal(r.code, 1);
  assert.deepEqual(r.err, [`fx: issue 1 is already running (pid ${process.pid})`]);
  assert.equal((await fx("next", "1")).code, 3);
  assert.equal((await fx("status", "1")).code, 0);
});

test("a broken profile does not turn a usage error into exit 1; it is exit 1 naming the profile once the arguments are good", () => {
  const dir = mkdtempSync(join(tmpdir(), "fx-broken-"));
  cpSync(fileURLToPath(new URL("..", import.meta.url)), join(dir, ".factory"), { recursive: true });
  writeFileSync(join(dir, ".factory", "profile.json"), "{ nope");
  const fx = (...args: string[]) => spawnSync(process.execPath, [join(dir, ".factory", "fx.ts"), ...args, "--cwd", dir], { encoding: "utf8", env: { ...process.env, FX_PROFILE: "" } });
  assert.equal(fx().status, 2);
  assert.equal(fx("next").status, 2);
  assert.equal(fx("next", "1").status, 0, "an issue with no run reads no profile");
  const r = fx("next", "1", "--line", "bugfix");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^fx: .*profile\.json/);
  assert.equal(r.stderr.trim().split("\n").length, 1, "one line, no stack");
});

test("FX_PROFILE names the profile in place of the one beside fx.ts; a path that does not exist is the error a missing profile.json is, naming it", () => {
  const dir = mkdtempSync(join(tmpdir(), "fx-named-"));
  cpSync(fileURLToPath(new URL("..", import.meta.url)), join(dir, ".factory"), { recursive: true });
  writeFileSync(join(dir, ".factory", "profile.json"), "{ nope");
  const { cwd } = setup();
  writeWork(workPath(cwd, "1"), { title: "T", brief: "", phases: [{ id: "1", title: "A", detail: "", proof: "test" }] });
  const fx = (profile: string | undefined) => spawnSync(process.execPath, [join(dir, ".factory", "fx.ts"), "next", "1", "--line", "bugfix", "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_PROFILE: profile } });
  const named = fx(FIXTURE);
  assert.equal(named.status, 0, named.stderr);
  assert.equal(named.stdout.trim(), "station fx-build phase=1 model=sonnet");
  const empty = fx("");
  assert.equal(empty.status, 1);
  assert.ok(empty.stderr.includes(join(dir, ".factory", "profile.json")), empty.stderr);
  const missing = join(dir, "no-such-profile.json");
  const other = realpathSync(mkdtempSync(join(tmpdir(), "fx-none-")));
  cpSync(fileURLToPath(new URL("..", import.meta.url)), join(other, ".factory"), { recursive: true });
  const shipped = join(other, ".factory", "profile.json");
  rmSync(shipped);
  const noneBeside = spawnSync(process.execPath, [join(other, ".factory", "fx.ts"), "next", "1", "--line", "bugfix", "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_PROFILE: "" } });
  const gone = fx(missing);
  assert.equal(noneBeside.status, 1);
  assert.equal(gone.status, 1);
  assert.equal(gone.stderr.replaceAll(missing, "<path>"), noneBeside.stderr.replaceAll(shipped, "<path>"));
});

test("the usage text says FX_PROFILE names the profile", async () => {
  const { fx } = setup();
  assert.match((await fx()).err.join("\n"), /FX_PROFILE/);
});

// A fake `claude` that leaves the outcome named by FX_FAKE_STATUS (and a question as its why).
function askingClaude(dir: string): string {
  const bin = join(dir, "fake-claude.mjs");
  writeFileSync(bin, `#!/usr/bin/env node
import { basename } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
const path = readFileSync(0, "utf8").match(/\`([^\`]+\\.json)\`/)[1];
const station = basename(path).replace(".outcome.json", "");
writeFileSync(path, JSON.stringify({ station, status: process.env.FX_FAKE_STATUS, why: "which file?" }));
process.stdout.write(JSON.stringify({ type: "result" }));
`);
  chmodSync(bin, 0o755);
  return bin;
}

test("the exit codes: wait is 4 from run and from station, halt is 3, a thrown error is 1", () => {
  const { cwd } = setup();
  const bin = askingClaude(mkdtempSync(join(tmpdir(), "fx-bin-")));
  const fx = (status: string, ...args: string[]) =>
    spawnSync(process.execPath, [FX, ...args, "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: bin, FX_FAKE_STATUS: status } });

  const asked = fx("ask", "run", "1", "--line", "bugfix");
  assert.equal(asked.status, 4);
  assert.match(asked.stdout, /wait fx-build on person: which file\?\n$/);
  const next = fx("ask", "next", "1").stdout;
  for (const name of ["fx-build", "fx-release"]) {
    const refused = fx("done", "station", name, "1");
    assert.equal(refused.status, 4, "a waiting run is not touched by hand");
    assert.equal(refused.stdout, next);
  }
  fx("done", "resume", "1");
  assert.equal(fx("ask", "station", "fx-build", "1").status, 4, "the next station, asking");
  fx("done", "resume", "1");
  assert.equal(fx("halt", "station", "fx-release", "1").status, 3, "a manual run exits by its own outcome");
  assert.equal(fx("halt", "station", "fx-build", "1").status, 3);
  assert.match(fx("done", "next", "1").stdout, /^halt fx-build: which file\?/);

  writeFileSync(join(cwd, ".tmp", "factory", "runs", "2.jsonl"), "garbage\nmore\n");
  assert.equal(fx("done", "status", "2").status, 0, "a damaged log is skipped, not fatal");
});

test("status shows fx-build one row a phase, and the run prints each phase as it finishes", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1", "2");
  const r = await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  assert.deepEqual(r.out.slice(0, 2), ["  fx-build 1: done (stub)", "  fx-build 2: done (stub)"]);
  assert.deepEqual((await fx("status", "1")).out.slice(1, 5),
    ["  fx-build 1   done (stub)", "  fx-build 2   done (stub)", "  fx-simplify  done (stub)", "  fx-converge  halt (stub)"]);
});

test("status shows a phase not yet run as -, and fx-build with no work order as one row", async () => {
  const { cwd, fx } = setup();
  await fx("run", "2", "--line", "feature", "--stub");
  assert.deepEqual((await fx("status", "2")).out.slice(2, 3), ["  fx-build     -"]);
  writeWork(workPath(cwd, "2"), { title: "T", brief: "", phases: [{ id: "1", title: "A", detail: "", proof: "test" }, { id: "2", title: "B", detail: "", proof: "test" }] });
  assert.deepEqual((await fx("status", "2")).out.slice(2, 4), ["  fx-build 1   -", "  fx-build 2   -"]);
});

test("a feature run with no work order halts at fx-build with exit 3, naming the path", async () => {
  const { cwd, fx } = setup();
  const r = await fx("run", "1", "--line", "feature", "--stub");
  assert.equal(r.code, 3);
  assert.equal(r.out.at(-1), `halt fx-build: no work order — needs: a work order at ${workPath(cwd, "1")}`);
});

test("station fx-build --phase runs that phase by hand; --phase is for station fx-build only", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1", "2");
  assert.deepEqual(await fx("station", "fx-build", "1", "--line", "bugfix", "--phase", "2", "--stub"), { code: 0, out: ["fx-build 2: done (stub)"], err: [] });
  assert.deepEqual((await fx("next", "1", "--line", "bugfix")).out, ["station fx-build phase=1 model=sonnet"], "phase 2 out of turn is manual");
  for (const args of [["station", "fx-converge", "1", "--phase", "1"], ["run", "1", "--phase", "1"], ["next", "1", "--phase", "1"], ["station", "fx-build", "1", "--phase", "9"]]) {
    assert.equal((await fx(...args, "--line", "bugfix", "--stub")).code, 2, args.join(" "));
  }
});

test("run prints each rejected attempt as it goes, then the halt", () => {
  const { cwd } = setup();
  withWork(cwd, "1");
  const bin = join(mkdtempSync(join(tmpdir(), "fx-bin-")), "loose-claude.sh");
  writeFileSync(bin, `#!/bin/sh
touch loose.txt
path=$(cat | grep -o '[^\`]*fx-build.outcome.json' | head -1)
echo '{"station": "fx-build", "status": "done"}' > "$path"
echo '{"type": "result"}'
`);
  chmodSync(bin, 0o755);
  const r = spawnSync(process.execPath, [FX, "run", "1", "--line", "bugfix", "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: bin } });
  assert.equal(r.status, 3, r.stderr);
  const out = r.stdout.split("\n");
  assert.match(out[0], /^  fx-build 1: rejected on attempt 1 \(clean: the station left uncommitted changes; commit: the station made no commit\)$/);
  assert.match(out[1], /^  fx-build 1: rejected on attempt 2 /);
  assert.match(out.at(-2)!, /^halt fx-build: clean: the station left uncommitted changes; .* — needs: fix the cause, then fx resume$/);
});

test("station on a dirty tree is a usage error that leaves the person's edit and file where they are", () => {
  const { cwd } = setup();
  withWork(cwd, "1");
  writeFileSync(join(cwd, "a.txt"), "one\n");
  execFileSync("git", ["add", "a.txt"], { cwd });
  execFileSync("git", ["commit", "-qm", "Add a"], { cwd });
  writeFileSync(join(cwd, "a.txt"), "edited\n");
  writeFileSync(join(cwd, "mine.txt"), "mine\n");
  const r = spawnSync(process.execPath, [FX, "station", "fx-simplify", "1", "--line", "bugfix", "--cwd", cwd], {
    encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: join(cwd, "no-such-claude") },
  });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /not clean/);
  assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "edited\n");
  assert.equal(readFileSync(join(cwd, "mine.txt"), "utf8"), "mine\n");
  assert.equal(existsSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl")), false);
});

test("station as the first command on an issue starts the run like run does: the work order, the branch, run.started, then the phase", async () => {
  const { cwd, fx } = setup();
  const r = await fx("station", "fx-build", "1", "--line", "bugfix", "--stub");
  assert.deepEqual(r, { code: 0, out: ["fx-build 1: done (stub)"], err: [] });
  assert.match(readFileSync(workPath(cwd, "1"), "utf8"), /^# Issue 1\n/);
  assert.equal(execFileSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8" }).trim(), "fx/1");
  const events = readFileSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).event);
  assert.deepEqual(events.slice(0, 3), ["run.started", "work.read", "station.started"]);
});

test("a --phase the work order does not have is a usage error before any branch is switched", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1");
  const r = await fx("station", "fx-build", "1", "--line", "bugfix", "--phase", "9", "--stub");
  assert.equal(r.code, 2);
  assert.match(r.err.join("\n"), /no phase 9 in the work order/);
  assert.equal(execFileSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8" }).trim(), "dev");
  assert.equal(existsSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl")), false);
});

test("next on an issue with no run and no line prints one line, reads nothing else and exits 0", async () => {
  const { cwd, fx } = setup();
  assert.deepEqual(await fx("next", "1"), { code: 0, out: ["no run: fx run 1 --line <line> starts it"], err: [] });
  assert.equal(existsSync(join(cwd, ".tmp")), false);
});
