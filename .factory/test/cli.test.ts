import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readAnswers } from "../src/answers.ts";
import { main, show, type Terminal } from "../src/cli.ts";
import type { Ask, Person } from "../src/ports/person.ts";
import { workPath } from "../src/order.ts";
import { writeWork } from "../src/work.ts";
import { fakeGhOnPath, recordingGh } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

fakeGhOnPath();

const FX = fileURLToPath(new URL("../fx.ts", import.meta.url));
const FIXTURE = fileURLToPath(new URL("fixtures/profile.json", import.meta.url));
process.env.FX_PROFILE = FIXTURE;

// A git repository on the profile's default branch with one empty commit: the target checkout.
function repo(): string {
  const cwd = scratch("fx-cli-");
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

const bare = (line: string) => line.replace(/^\d+:\d\d /, "");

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
  assert.equal(r.out[0], "0:00 fx: issue 1 on line bugfix");
  assert.match(r.out.at(-1)!, /^\d+:\d\d done in \d+s, \$0\.00$/);
  assert.deepEqual((await fx("next", "1", "--line", "bugfix")).out, ["done"]);
  assert.deepEqual((await fx("next", "1")).out, ["done"], "the line is read from the log when not given");
  assert.ok(!readFileSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl"), "utf8").includes("station.checked"), "a stub is not checked");
});

test("a stub halt exits 3, status shows it, resume and run finish the line", async () => {
  const { fx } = setup();
  const halted = await fx("run", "1", "--line", "bugfix", "--stub-halt", "fx-converge");
  assert.equal(halted.code, 3);
  assert.match(bare(halted.out.at(-1)!), /^halt fx-converge: stub — needs: /);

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
  assert.equal(bare(done.out[0]), "fx: issue 1 on line bugfix, going on");
  assert.match(bare(done.out.at(-1)!), /^done in /);
});

test("station runs one station by hand and logs it", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1");
  const r = await fx("station", "fx-build", "1", "--line", "bugfix", "--stub");
  assert.equal(r.code, 0);
  assert.deepEqual(r.out.map(bare).slice(-2), ["fx-build 1 done in 0s: stub", "fx-build 1: done (stub)"]);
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

test("a usage error is the problem and one line that points to fx help", async () => {
  const { fx } = setup();
  for (const [args, problem] of [[["fly"], "unknown command: fly"], [["next"], "next needs an issue"]] as const) {
    const r = await fx(...args);
    assert.equal(r.code, 2);
    assert.deepEqual(r.err, [`fx: ${problem}\nfx help shows the usage`]);
    assert.deepEqual(r.out, []);
  }
  for (const args of [["next", "1", "--colour"], ["next", "1", "--line"]]) {
    const r = await fx(...args);
    assert.equal(r.code, 2);
    const lines = r.err.join("\n").split("\n");
    assert.equal(lines.length, 2, args.join(" "));
    assert.match(lines[0], /^fx: /);
    assert.equal(lines[1], "fx help shows the usage");
  }
});

test("fx help, --help and -h print the usage text to standard output and exit 0", async () => {
  const { fx } = setup();
  for (const word of ["help", "--help", "-h"]) {
    const r = await fx(word);
    assert.equal(r.code, 0, word);
    assert.match(r.out.join("\n"), /^usage:\n  fx next /, word);
    assert.match(r.out.join("\n"), /fx help, --help, -h/, word);
    assert.deepEqual(r.err, [], word);
  }
});

test("fx with no command prints the problem and the usage text, and exits 2", async () => {
  const { fx } = setup();
  const r = await fx();
  assert.equal(r.code, 2);
  assert.match(r.err.join("\n"), /^fx: no command\nusage:\n  fx next /);
  assert.deepEqual(r.out, []);
});

test("the README lists fx help among the commands", () => {
  const readme = readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");
  assert.match(readme, /^node \.factory\/fx\.ts help +.*--help.*-h/m);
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
  assert.match(bare(r.out.at(-1)!), /^done in /);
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
  const dir = scratch("fx-broken-");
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
  const dir = scratch("fx-named-");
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
  const other = realpathSync(scratch("fx-none-"));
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
  const bin = askingClaude(scratch("fx-bin-"));
  const fx = (status: string, ...args: string[]) =>
    spawnSync(process.execPath, [FX, ...args, "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: bin, FX_FAKE_STATUS: status } });

  const asked = fx("ask", "run", "1", "--line", "bugfix");
  assert.equal(asked.status, 4);
  assert.match(asked.stdout, /wait fx-build on person: which file\?; fx answer 1 answers it \(in \d+s, \$0\.00\)\n$/);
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
  assert.deepEqual(r.out.map(bare).filter((l) => / done/.test(l)).slice(0, 2), ["fx-build 1 done in 0s: stub", "fx-build 2 done in 0s: stub"]);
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
  assert.equal(bare(r.out.at(-1)!).replace(/ \(in .*\)$/, ""), `halt fx-build: no work order — needs: a work order at ${workPath(cwd, "1")}`);
});

test("station fx-build --phase runs that phase by hand; --phase is for station fx-build only", async () => {
  const { cwd, fx } = setup();
  withWork(cwd, "1", "2");
  const two = await fx("station", "fx-build", "1", "--line", "bugfix", "--phase", "2", "--stub");
  assert.deepEqual({ ...two, out: two.out.map(bare).at(-1) }, { code: 0, out: "fx-build 2: done (stub)", err: [] });
  assert.deepEqual((await fx("next", "1", "--line", "bugfix")).out, ["station fx-build phase=1 model=sonnet"], "phase 2 out of turn is manual");
  for (const args of [["station", "fx-converge", "1", "--phase", "1"], ["run", "1", "--phase", "1"], ["next", "1", "--phase", "1"], ["station", "fx-build", "1", "--phase", "9"]]) {
    assert.equal((await fx(...args, "--line", "bugfix", "--stub")).code, 2, args.join(" "));
  }
});

test("run prints each rejected attempt as it goes, then the halt", () => {
  const { cwd } = setup();
  withWork(cwd, "1");
  const bin = join(scratch("fx-bin-"), "loose-claude.sh");
  writeFileSync(bin, `#!/bin/sh
touch loose.txt
path=$(cat | grep -o '[^\`]*fx-build.outcome.json' | head -1)
echo '{"station": "fx-build", "status": "done"}' > "$path"
echo '{"type": "result"}'
`);
  chmodSync(bin, 0o755);
  const r = spawnSync(process.execPath, [FX, "run", "1", "--line", "bugfix", "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: bin } });
  assert.equal(r.status, 3, r.stderr);
  const out = r.stdout.split("\n").map(bare);
  const rejected = out.filter((l) => l.includes("rejected"));
  assert.match(rejected[0], /^fx-build 1 rejected on attempt 1: clean: the station left uncommitted changes; commit: the station made no commit$/);
  assert.match(rejected[1], /^fx-build 1 rejected on attempt 2: /);
  assert.ok(out.indexOf(rejected[0]) < out.indexOf(rejected[1]) && out.indexOf(rejected[1]) < out.length - 2, "each as it goes, before the end");
  assert.match(out.at(-2)!, /^halt fx-build: clean: the station left uncommitted changes; .* — needs: fix the cause, then fx resume \(in \d+s, \$0\.00\)$/);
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
  assert.deepEqual({ ...r, out: r.out.map(bare).at(-1) }, { code: 0, out: "fx-build 1: done (stub)", err: [] });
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

const planQuestions = [
  { id: 2, question: "Which category is the default?", recommended: "all of them", why: "nobody misses a dish" },
  { id: 3, question: "Which order?", recommended: "by name", why: "guests scan names" },
];

function planningClaude(dir: string): string {
  const bin = join(dir, "planning-claude.mjs");
  const asking = `# Plan: Filter\n\n## Facts\n\n- guests want one category, from the issue\n\n## Decisions\n\n- D1 Chips: one row (from the issue)\n\n## Open\n\n${planQuestions.map((q) => `### Q${q.id} ${q.question}\nRecommended: ${q.recommended}\nWhy: ${q.why}\n`).join("\n")}`;
  const settled = "# Plan: Filter\n\n## Facts\n\n- guests want one category, from the issue\n\n## Decisions\n\n- D1 Chips: one row (from the issue)\n- D2 Default: all (SOURCE2)\n- D3 Order: by name (SOURCE3)\n\n## Open\n";
  writeFileSync(bin, `#!/usr/bin/env node
import { basename, dirname, join } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const path = readFileSync(0, "utf8").match(/\`([^\`]+\\.outcome\\.json)\`/)[1];
const station = basename(path).replace(".outcome.json", "");
if (station === "fx-plan") {
  const answers = join(dirname(path), "answers.md");
  const source = (by) => (by === "person" ? "answered" : "recommended");
  const settled = () => [...readFileSync(answers, "utf8").matchAll(/^### Q(\\d+) .*\\nAnswer: .*\\nBy: (\\w+)$/gm)].reduce((text, [, n, by]) => text.replace("SOURCE" + n, source(by)), ${JSON.stringify(settled)});
  writeFileSync(join(dirname(path), "plan.md"), existsSync(answers) ? settled() : ${JSON.stringify(asking)});
  writeFileSync(path, JSON.stringify({ station, status: "done", why: "read the issue" }));
} else writeFileSync(path, JSON.stringify({ station, status: "ask", why: "stop here" }));
process.stdout.write(JSON.stringify({ type: "result" }));
`);
  chmodSync(bin, 0o755);
  return bin;
}

function fakePerson(...typed: string[]): Person & { asked: Ask[]; closedAfter: number[] } {
  const asked: Ask[] = [];
  const closedAfter: number[] = [];
  return { asked, closedAfter, ask: async (q) => (asked.push(q), typed.shift() ?? ""), close: () => void closedAfter.push(asked.length) };
}

const tty = (person: Person, stdin = true, stdout = true): Terminal => ({ person, stdin, stdout });

function planned(t: { after: (f: () => void) => void }) {
  const cwd = repo();
  const bin = planningClaude(scratch("fx-bin-"));
  const before = process.env.FX_CLAUDE_BIN;
  process.env.FX_CLAUDE_BIN = bin;
  t.after(() => {
    if (before === undefined) delete process.env.FX_CLAUDE_BIN;
    else process.env.FX_CLAUDE_BIN = before;
  });
  const fx = async (terminal: Terminal, ...args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([...args, "--cwd", cwd], { out: (s) => out.push(s), err: (s) => err.push(s) }, terminal);
    return { code, out, err };
  };
  const events = () => readFileSync(join(cwd, ".tmp", "factory", "runs", "1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const answers = () => readAnswers(join(cwd, ".tmp", "factory", "runs", "1", "answers.md"));
  return { cwd, fx, events, answers };
}

const nobody = () => tty(fakePerson(), false, false);

test("run not at a terminal stops at the plan's questions with exit 4, its last line naming fx answer", async (t) => {
  const s = planned(t);
  for (const terminal of [nobody(), tty(fakePerson(), true, false), tty(fakePerson(), false, true)]) {
    const r = await s.fx(terminal, "run", "1", "--line", "planned");
    assert.equal(r.code, 4);
    assert.match(bare(r.out.at(-1)!), /^wait fx-plan on person: .*fx answer 1 \(in \d+s, \$0\.00\)$/);
    assert.deepEqual((terminal.person as ReturnType<typeof fakePerson>).asked, []);
  }
});

test("answer asks each open question, writes what is typed and the recommended answer for an empty line, logs plan.answered and clears the wait", async (t) => {
  const s = planned(t);
  await s.fx(nobody(), "run", "1", "--line", "planned");
  const person = fakePerson("  by price ", "");
  const r = await s.fx(tty(person), "answer", "1");
  assert.deepEqual(r, { code: 0, out: ["issue 1: 2 answers written; fx run goes on with round 2"], err: [] });
  assert.deepEqual(person.asked, planQuestions);
  assert.deepEqual(person.closedAfter, [2]);
  assert.deepEqual(s.answers().map((a) => [a.n, a.answer, a.by]), [[2, "by price", "person"], [3, "by name", "recommended"]]);
  const answered = s.events().filter((e) => e.event === "plan.answered");
  assert.deepEqual(answered.map((e) => e.answers), [[{ id: 2, by: "person" }, { id: 3, by: "recommended" }]]);
  assert.ok(!JSON.stringify(answered).includes("by price"), "the answer's text is in answers.md, not the log");
  assert.deepEqual(s.events().at(-1)?.event, "halt.cleared");
  const goes = await s.fx(nobody(), "run", "1");
  assert.equal(goes.code, 4);
  assert.match(bare(goes.out.at(-1)!), /^wait fx-cut on person: stop here; fx answer 1 answers it \(in \d+s, \$0\.00\)$/);
  assert.equal(s.events().findLast((e) => e.event === "station.finished" && e.station === "fx-plan")?.why, "settled: 3 decisions in 2 rounds");
});

test("answer --recommended, or with an input that is not a terminal, asks nobody and takes every recommended answer", async (t) => {
  for (const [terminal, flags] of [[tty(fakePerson("typed")), ["--recommended"]], [tty(fakePerson("typed"), false, true), []]] as const) {
    const s = planned(t);
    await s.fx(nobody(), "run", "1", "--line", "planned");
    const r = await s.fx(terminal, "answer", "1", ...flags);
    assert.equal(r.code, 0, r.err.join("\n"));
    assert.equal(r.out.at(-1), "issue 1: 2 answers written; fx run goes on with round 2");
    assert.deepEqual((terminal.person as ReturnType<typeof fakePerson>).asked, []);
    assert.deepEqual(s.answers().map((a) => [a.n, a.answer, a.by]), [[2, "all of them", "recommended"], [3, "by name", "recommended"]]);
  }
});

test("answer asks only the open questions that have no answer yet", async (t) => {
  const s = planned(t);
  await s.fx(nobody(), "run", "1", "--line", "planned");
  writeFileSync(join(s.cwd, ".tmp", "factory", "runs", "1", "answers.md"), "### Q2 Which category is the default?\nAnswer: soups\nBy: person\n\n");
  const person = fakePerson("by price");
  const r = await s.fx(tty(person), "answer", "1");
  assert.equal(r.out.at(-1), "issue 1: 1 answers written; fx run goes on with round 2");
  assert.deepEqual(person.asked.map((q) => q.id), [3]);
  assert.deepEqual(s.answers().map((a) => a.answer), ["soups", "by price"]);
});

test("answer on a run that waits on no question is a usage error that says where it stands", async (t) => {
  const s = planned(t);
  const none = await s.fx(nobody(), "answer", "1");
  assert.equal(none.code, 2);
  assert.match(none.err.join("\n"), /issue 1 has no run/);
  await s.fx(nobody(), "run", "1", "--line", "planned");
  await s.fx(nobody(), "answer", "1");
  await s.fx(nobody(), "run", "1");
  const atCut = await s.fx(nobody(), "answer", "1");
  assert.equal(atCut.code, 0, "a run that waits on fx-cut's question is answered too");

  const { fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub");
  const done = await fx("answer", "1");
  assert.equal(done.code, 2);
  assert.match(done.err[0], /^fx: issue 1 waits on no question: it waits on nothing\n/);
  for (const args of [["answer"], ["status", "1", "--recommended"], ["run", "1", "--line", "bugfix", "--recommended"]]) {
    const r = await fx(...args);
    assert.equal(r.code, 2, `fx ${args.join(" ")}`);
  }
  assert.match((await fx()).err.join("\n"), /fx answer <issue> \[--recommended\]/);
});

test("run at a terminal asks the plan's questions there and goes on with the next round in the same call", async (t) => {
  const s = planned(t);
  const person = fakePerson("", "by price");
  const r = await s.fx(tty(person), "run", "1", "--line", "planned");
  assert.equal(r.code, 3);
  assert.match(bare(r.out.at(-1)!), /^halt fx-cut: fx-cut asked three times/);
  const cutAsk = { station: "fx-cut", question: "stop here" };
  assert.deepEqual(person.asked, [...planQuestions, cutAsk, cutAsk]);
  assert.deepEqual(person.closedAfter, [2, 3, 4]);
  assert.deepEqual(s.answers().map((a) => [a.n, a.answer, a.by]), [[2, "all of them", "recommended"], [3, "by price", "person"]]);
  const seen = s.events().filter((e) => ["station.finished", "plan.answered", "halt.cleared"].includes(e.event)).map((e) => [e.event, e.station, e.status]);
  assert.deepEqual(seen, [
    ["station.finished", "fx-plan", "ask"],
    ["plan.answered", undefined, undefined],
    ["halt.cleared", "fx-plan", undefined],
    ["station.finished", "fx-plan", "done"],
    ["station.finished", "fx-cut", "ask"],
    ["halt.cleared", "fx-cut", undefined],
    ["station.finished", "fx-cut", "ask"],
    ["halt.cleared", "fx-cut", undefined],
    ["station.finished", "fx-cut", "ask"],
  ]);
  assert.equal(s.events().findLast((e) => e.event === "station.finished" && e.station === "fx-plan")?.why, "settled: 3 decisions in 2 rounds");
});

test("status on a run that waits on fx-plan lists the open questions under its rows, each with its recommended answer", async (t) => {
  const s = planned(t);
  await s.fx(nobody(), "run", "1", "--line", "planned");
  const out = (await s.fx(nobody(), "status", "1")).out;
  const at = out.findIndex((l) => l.includes("Q2 Which category is the default?"));
  assert.ok(at > out.findIndex((l) => /^ {2}fx-release/.test(l)), out.join("\n"));
  assert.deepEqual(out.slice(at - 1), [
    "  open questions:",
    "    Q2 Which category is the default?",
    "       Recommended: all of them",
    "    Q3 Which order?",
    "       Recommended: by name",
    "next: wait fx-plan on person: 2 questions: fx answer 1",
  ]);
  writeFileSync(join(s.cwd, ".tmp", "factory", "runs", "1", "answers.md"), "### Q2 Which category is the default?\nAnswer: soups\nBy: person\n\n");
  const later = (await s.fx(nobody(), "status", "1")).out.join("\n");
  assert.ok(!later.includes("Q2"));
  assert.match(later, /Q3 Which order\?/);
});

test("run at a terminal prints its lines in colour and leaves no alive line behind", async () => {
  const { cwd } = setup();
  const written: string[] = [];
  let stopped = 0;
  const screen = { write: (s: string) => void written.push(s), timer: { every: () => () => void stopped++ }, colour: true };
  const out: string[] = [];
  const code = await main(["run", "1", "--line", "bugfix", "--stub", "--cwd", cwd], { out: (s) => out.push(s), err: () => {} }, { ...tty(fakePerson()), screen });
  assert.equal(code, 0);
  assert.equal(out[0], "\x1b[2m0:00\x1b[0m fx: issue 1 on line bugfix");
  assert.ok(out.some((l) => l.includes("\x1b[1;36mfx-build 1\x1b[0m \x1b[32mdone\x1b[0m")), out.join("\n"));
  assert.ok(written.some((w) => w.includes("fx-build 1") && w.includes(" working 0:0")), written.join("|"));
  assert.equal(written.at(-1), "\r\x1b[2K");
  assert.ok(stopped >= 1);
});

test("run prints what the model does between the station's start and its end", () => {
  const { cwd } = setup();
  const bin = join(scratch("fx-bin-"), "busy-claude.mjs");
  writeFileSync(bin, `#!/usr/bin/env node
import { basename, join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
const path = readFileSync(0, "utf8").match(/\`([^\`]+\\.json)\`/)[1];
const tool = (name, input) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
console.log(tool("Read", { file_path: join(process.cwd(), "app/src/lib/sort.ts") }));
console.log(tool("Bash", { command: "npm test" }));
writeFileSync(path, JSON.stringify({ station: basename(path).replace(".outcome.json", ""), status: "halt", why: "stop here" }));
console.log(JSON.stringify({ type: "result" }));
`);
  chmodSync(bin, 0o755);
  const r = spawnSync(process.execPath, [FX, "run", "1", "--line", "bugfix", "--cwd", cwd], { encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: bin } });
  assert.equal(r.status, 3, r.stderr);
  const out = r.stdout.split("\n").map(bare);
  const started = out.findIndex((l) => /^fx-build( 1)? started/.test(l));
  const read = out.indexOf("    · Read app/src/lib/sort.ts");
  const ended = out.findIndex((l) => /^fx-build( 1)? halt/.test(l));
  assert.ok(started >= 0 && started < read && read + 1 < ended, out.join("\n"));
  assert.equal(out[read + 1], "    · Bash npm test");
});

test("what goes to stderr mid-station, from the model process or the factory, erases the alive line first and draws it again after", async (t) => {
  const { cwd } = setup();
  const bin = join(scratch("fx-noisy-"), "claude");
  writeFileSync(bin, `#!/bin/sh
cat >/dev/null
echo "claude warning on stderr" >&2
echo '{"type":"result"}'
`);
  chmodSync(bin, 0o755);
  const before = process.env.FX_CLAUDE_BIN;
  process.env.FX_CLAUDE_BIN = bin;
  t.after(() => void (before === undefined ? delete process.env.FX_CLAUDE_BIN : (process.env.FX_CLAUDE_BIN = before)));
  recordingGh(t, { stdout: `{"title":"T","body":"B"}` });
  const seen: string[] = [];
  t.mock.method(console, "error", (text: string) => void seen.push(text));
  const screen = { write: (text: string) => void seen.push(text), timer: { every: () => () => {} }, colour: false };
  const person: Person = { ask: async () => "", close: () => {} };

  await main(["station", "fx-build", "1", "--line", "bugfix", "--cwd", cwd], { out: () => {}, err: () => {} }, { person, stdin: false, stdout: true, screen });

  for (const stderr of [/^claude warning on stderr$/, /^fx: the issue comment failed: /]) {
    const at = seen.findIndex((s) => stderr.test(s));
    assert.notEqual(at, -1, `${stderr} in ${JSON.stringify(seen)}`);
    if (seen.slice(0, at).some((s) => s.includes(" working "))) assert.equal(seen[at - 1], "\r\x1b[2K", `erased before ${seen[at]}`);
  }
  const at = seen.indexOf("claude warning on stderr");
  assert.match(seen[at + 1], / working \d/);
});

function answeredClaude(dir: string, always = false): string {
  const bin = join(dir, "answered-claude.mjs");
  writeFileSync(bin, `#!/usr/bin/env node
import { basename, dirname, join } from "node:path";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const prompt = readFileSync(0, "utf8");
const path = prompt.match(/\`([^\`]+\\.outcome\\.json)\`/)[1];
const station = basename(path).replace(".outcome.json", "");
appendFileSync(join(dirname(path), "prompts.txt"), "=== " + station + "\\n" + prompt + "\\n");
const answered = ${always ? "false" : 'prompt.includes("### A person answered your question")'};
const outcome = station !== "fx-build" ? { station, status: "halt", why: "stop here" }
  : answered ? { station, status: "done", why: "built", data: { noChange: true } } : { station, status: "ask", why: "which file? I would take src/b.ts" };
writeFileSync(path, JSON.stringify(outcome));
process.stdout.write(JSON.stringify({ type: "result" }));
`);
  chmodSync(bin, 0o755);
  return bin;
}

function asking(t: { after: (f: () => void) => void }, always = false) {
  const s = planned(t);
  process.env.FX_CLAUDE_BIN = answeredClaude(scratch("fx-bin-"), always);
  const runs = join(s.cwd, ".tmp", "factory", "runs");
  const asked = () => readFileSync(join(runs, "1", "asked.md"), "utf8");
  const prompts = () => readFileSync(join(runs, "1", "prompts.txt"), "utf8").split("=== ").filter(Boolean);
  return { ...s, runs, asked, prompts };
}

const buildAsk = { station: "fx-build", phase: "1", question: "which file? I would take src/b.ts" };
const block = (answer: string, by: string) => `### fx-build phase 1\nQuestion: which file? I would take src/b.ts\nAnswer: ${answer}\nBy: ${by}\n\n`;
const PROPOSED = "Go on with the answer you proposed.";

test("answer on a build phase's question asks it at the terminal, writes the typed answer to asked.md, logs station.answered and clears the wait", async (t) => {
  const s = asking(t);
  assert.equal((await s.fx(nobody(), "run", "1", "--line", "bugfix")).code, 4);
  const person = fakePerson("  src/a.ts,\n not b ");
  const r = await s.fx(tty(person), "answer", "1");
  assert.deepEqual(r, { code: 0, out: ["issue 1: answer written; fx run goes on with fx-build phase 1"], err: [] });
  assert.deepEqual(person.asked, [buildAsk]);
  assert.deepEqual(person.closedAfter, [1]);
  assert.equal(s.asked(), block("src/a.ts, not b", "person"));
  const answered = s.events().filter((e) => e.event === "station.answered");
  assert.deepEqual(answered.map(({ station, phase, by }) => ({ station, phase, by })), [{ station: "fx-build", phase: "1", by: "person" }]);
  assert.ok(!JSON.stringify(answered).includes("src/a.ts"), "the answer's text is in asked.md, not the log");
  assert.equal(s.events().at(-1)?.event, "halt.cleared");
});

test("answer to a station takes the proposed answer for an empty line, --recommended or an input that is not a terminal, and --say's text asking nobody", async (t) => {
  const cases: [Terminal, string[], string, string][] = [
    [tty(fakePerson("")), [], PROPOSED, "recommended"],
    [tty(fakePerson("typed")), ["--recommended"], PROPOSED, "recommended"],
    [tty(fakePerson("typed"), false, true), [], PROPOSED, "recommended"],
    [tty(fakePerson("typed")), ["--say", "take src/c.ts"], "take src/c.ts", "person"],
    [nobody(), ["--say", "take src/c.ts"], "take src/c.ts", "person"],
  ];
  for (const [terminal, flags, answer, by] of cases) {
    const s = asking(t);
    await s.fx(nobody(), "run", "1", "--line", "bugfix");
    const r = await s.fx(terminal, "answer", "1", ...flags);
    assert.equal(r.code, 0, r.err.join("\n"));
    const asked = (terminal.person as ReturnType<typeof fakePerson>).asked;
    assert.equal(asked.length, flags.length === 0 && terminal.stdin ? 1 : 0, `asked with ${flags.join(" ")}`);
    assert.equal(s.asked(), block(answer, by));
  }
});

test("answer's usage errors: --say on a plan's questions, --say with --recommended or empty, --say off answer, and a run that waits on nothing", async (t) => {
  const p = planned(t);
  await p.fx(nobody(), "run", "1", "--line", "planned");
  const onPlan = await p.fx(nobody(), "answer", "1", "--say", "soups");
  assert.equal(onPlan.code, 2);
  assert.match(onPlan.err[0], /^fx: --say answers a station's one question: fx-plan has several\n/);
  assert.equal(existsSync(join(p.cwd, ".tmp", "factory", "runs", "1", "answers.md")), false);

  const s = asking(t);
  await s.fx(nobody(), "run", "1", "--line", "bugfix");
  for (const args of [["answer", "1", "--say", "x", "--recommended"], ["answer", "1", "--say", " "], ["status", "1", "--say", "x"], ["run", "1", "--say", "x"]]) {
    const r = await s.fx(nobody(), ...args);
    assert.equal(r.code, 2, `fx ${args.join(" ")}`);
  }
  assert.equal(existsSync(join(s.runs, "1", "asked.md")), false);
  assert.match((await s.fx(nobody())).err.join("\n"), /fx answer <issue> \[--recommended\] \[--say <text>\]/);

  const { fx } = setup();
  await fx("run", "1", "--line", "bugfix", "--stub");
  const done = await fx("answer", "1");
  assert.equal(done.code, 2);
  assert.match(done.err[0], /^fx: issue 1 waits on no question: it waits on nothing\n/);
});

test("a station's next prompt holds the person's answers to it and its phase, the latest last, and none given to another", async (t) => {
  const s = asking(t);
  await s.fx(nobody(), "run", "1", "--line", "bugfix");
  writeFileSync(join(s.runs, "1", "asked.md"), "### fx-cut\nQuestion: scope?\nAnswer: all of it\nBy: person\n\n### fx-build phase 2\nQuestion: which test?\nAnswer: the cli one\nBy: person\n\n");
  await s.fx(nobody(), "answer", "1", "--say", "take src/c.ts");
  const r = await s.fx(nobody(), "run", "1");
  assert.equal(r.code, 3, r.out.join("\n"));
  const built = s.prompts().filter((p) => p.startsWith("fx-build"));
  assert.equal(built.length, 2);
  assert.ok(!built[0].includes("A person answered"));
  assert.match(built[1], /### A person answered your question\n\nQuestion: which file\? I would take src\/b\.ts\nAnswer: take src\/c\.ts\n\nThis is a decision: build on it, and do not ask it again\./);
  for (const other of ["scope?", "all of it", "which test?", "the cli one"]) assert.ok(!built[1].includes(other), other);
  assert.equal(s.events().findLast((e) => e.event === "station.finished" && e.station === "fx-build")?.status, "done");
});

test("run at a terminal answers a build phase's question there and goes on to the phase's done in the same call", async (t) => {
  const s = asking(t);
  const person = fakePerson("take src/c.ts");
  const r = await s.fx(tty(person), "run", "1", "--line", "bugfix");
  assert.equal(r.code, 3, r.out.join("\n"));
  assert.deepEqual(person.asked, [buildAsk]);
  assert.equal(s.asked(), block("take src/c.ts", "person"));
  const seen = s.events().filter((e) => ["station.finished", "station.answered", "halt.cleared"].includes(e.event)).map((e) => [e.event, e.station, e.phase, e.status]);
  assert.deepEqual(seen.slice(0, 4), [
    ["station.finished", "fx-build", "1", "ask"],
    ["station.answered", "fx-build", "1", undefined],
    ["halt.cleared", "fx-build", undefined, undefined],
    ["station.finished", "fx-build", "1", "done"],
  ]);
});

test("run not at a terminal stops at a station's question with exit 4, its last line naming fx answer", async (t) => {
  const s = asking(t);
  const r = await s.fx(tty(fakePerson(), false, true), "run", "1", "--line", "bugfix");
  assert.equal(r.code, 4);
  assert.match(bare(r.out.at(-1)!), /^wait fx-build on person: which file\? I would take src\/b\.ts; fx answer 1 answers it \(in \d+s, \$0\.00\)$/);
});

test("a station that asks a third time in one run is not asked again: the run halts, and fx resume lets it try once more", async (t) => {
  const s = asking(t, true);
  const person = fakePerson("a", "b", "c");
  const r = await s.fx(tty(person), "run", "1", "--line", "bugfix");
  assert.equal(r.code, 3);
  assert.equal(person.asked.length, 2);
  const needs = "settle it by hand in the work order and start the run anew, or fx resume to let it try once more";
  assert.match(bare(r.out.at(-1)!), new RegExp(`^halt fx-build: fx-build asked three times — needs: ${needs.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(in`));
  assert.equal((await s.fx(nobody(), "answer", "1")).code, 2);
  await s.fx(nobody(), "resume", "1");
  const again = await s.fx(tty(person), "run", "1");
  assert.equal(again.code, 3);
  assert.equal(person.asked.length, 2);
  assert.equal(s.events().filter((e) => e.event === "station.finished" && e.status === "ask").length, 4);
});

test("status on a run that waits on a station shows its question under the rows and that fx answer answers it", async (t) => {
  const s = asking(t);
  await s.fx(nobody(), "run", "1", "--line", "bugfix");
  const out = (await s.fx(nobody(), "status", "1")).out;
  assert.deepEqual(out.slice(-4), [
    "  question from fx-build phase 1:",
    "    which file? I would take src/b.ts",
    "  fx answer 1 answers it",
    "next: wait fx-build on person: which file? I would take src/b.ts",
  ]);
  assert.ok(out.findIndex((l) => l.startsWith("  question from")) > out.findIndex((l) => /^ {2}fx-release/.test(l)));
});
