// `fx gate`, run as a child process from a temporary copy of .factory whose profile names small real commands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, symlinkSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeGhOnPath } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

fakeGhOnPath();
delete process.env.FX_PROFILE;

const FACTORY = fileURLToPath(new URL("..", import.meta.url));
const temp = () => scratch("fx-gate-cli-");

// A copy of .factory with this gate, and a clean git repository to run it in.
function setup(gate: Record<string, string[]>) {
  const home = temp();
  cpSync(FACTORY, join(home, ".factory"), { recursive: true });
  const profile = JSON.parse(readFileSync(join(FACTORY, "test", "fixtures", "profile.json"), "utf8"));
  writeFileSync(join(home, ".factory", "profile.json"), JSON.stringify({ ...profile, gate }));
  const repo = temp();
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  git("init", "-q", "-b", "dev");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  writeFileSync(join(repo, ".gitignore"), ".tmp\n");
  git("add", ".");
  git("commit", "-qm", "first");
  const fx = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(home, ".factory", "fx.ts"), ...args, "--cwd", repo], { encoding: "utf8" });
    return { code: r.status, out: r.stdout.split("\n").slice(0, -1), err: r.stderr };
  };
  return { home, repo, fx, head: git("rev-parse", "HEAD").trim() };
}

const ok = { phase: ["true", "echo fine"], whole: ["true"] };
const mixed = { phase: ["true", "sh -c 'echo boom; exit 1'", "no-such-command-fx"], whole: ["true"] };

test("a green tier prints the ok lines and exits 0", () => {
  const { fx, head } = setup(ok);
  const r = fx("gate", "phase");
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out[0], `gate phase at ${head.slice(0, 7)} (clean)`);
  assert.match(r.out[1], /^  ok {8}\d+\.\ds {2}true$/);
  assert.match(r.out[2], /^  ok {8}\d+\.\ds {2}echo fine$/);
  assert.equal(r.out[3], "gate phase: ok (2 ok)");
  assert.equal(r.out.length, 4);
});

test("a red step prints the tail of its output, a missing command is NOT RUN, and the exit is 5", () => {
  const { fx, head } = setup(mixed);
  const r = fx("gate", "phase");
  assert.equal(r.code, 5);
  assert.equal(r.out[0], `gate phase at ${head.slice(0, 7)} (clean)`);
  assert.match(r.out[1], /^  ok {8}\d+\.\ds {2}true$/);
  assert.match(r.out[2], /^  RED {7}\d+\.\ds {2}sh -c 'echo boom; exit 1'$/);
  assert.equal(r.out[3], "            | boom");
  assert.match(r.out[4], /^  NOT RUN {9}no-such-command-fx$/);
  assert.equal(r.out[5], "gate phase: red (1 red, 1 not run, 1 ok)");
  assert.equal(r.out.length, 6);
});

test("a red step shows only the last 20 lines of its output", () => {
  const { fx } = setup({ phase: ["sh -c 'seq 1 30; exit 1'"], whole: ["true"] });
  const out = fx("gate", "phase").out;
  const shown = out.filter((l) => l.startsWith("            | "));
  assert.equal(shown.length, 20);
  assert.equal(shown[0], "            | 11");
  assert.equal(shown[19], "            | 30");
});

test("with no red step, a not-run one makes the last line say not run", () => {
  const { fx } = setup({ phase: ["true", "no-such-command-fx"], whole: ["true"] });
  const r = fx("gate", "phase");
  assert.equal(r.code, 5);
  assert.equal(r.out.at(-1), "gate phase: not run (1 not run, 1 ok)");
});

test("a dirty tree shows (not clean) and the record says so", () => {
  const { fx, repo } = setup(ok);
  writeFileSync(join(repo, "stray.txt"), "x\n");
  const r = fx("gate", "phase");
  assert.match(r.out[0], /\(not clean\)$/);
  assert.equal(r.code, 0, "the steps are what decide the exit code");
  assert.equal(JSON.parse(readFileSync(join(repo, ".tmp/factory/gate/phase.json"), "utf8")).clean, false);
});

test("another tier of the profile runs by its name", () => {
  const { fx } = setup({ ...ok, secrets: ["true"] });
  assert.equal(fx("gate", "secrets").out.at(-1), "gate secrets: ok (1 ok)");
});

test("--issue writes the gate's events into that issue's run log, with the run's line", () => {
  const { fx, repo, head } = setup(mixed);
  assert.equal(fx("run", "7", "--line", "bugfix", "--stub").code, 0);
  assert.equal(fx("gate", "phase", "--issue", "7").code, 5);
  const events = readFileSync(join(repo, ".tmp/factory/runs/7.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const gate = events.filter((e) => e.event.startsWith("gate."));
  assert.deepEqual(gate.map((e) => e.event), ["gate.started", "gate.step", "gate.step", "gate.step", "gate.finished"]);
  assert.ok(gate.every((e) => e.issue === "7" && e.line === "bugfix"));
  assert.equal(gate[0].head, head);
  assert.deepEqual(gate.slice(1, 4).map((e) => e.status), ["ok", "red", "not-run"]);
  assert.deepEqual([gate[4].red, gate[4].notRun, gate[4].ok], [1, 1, false]);
  // The run is not moved by a gate event.
  assert.equal(fx("next", "7").out[0], "done");
});

test("without --issue no run log is written", () => {
  const { fx, repo } = setup(ok);
  fx("gate", "phase");
  assert.throws(() => readFileSync(join(repo, ".tmp/factory/runs/7.jsonl")));
});

test("usage errors exit 2 and run no step", () => {
  const { fx, repo } = setup({ phase: ["touch ran"], whole: ["touch ran"] });
  fx("run", "7", "--line", "bugfix", "--stub");
  const bad: string[][] = [
    ["gate"],                                  // no tier
    ["gate", "nope"],                          // unknown tier
    ["gate", "phase", "--issue"],              // no value
    ["gate", "phase", "--issue", "../x"],      // not an issue name
    ["gate", "phase", "--issue", "99"],        // an issue with no run
    ["gate", "phase", "extra"],                // a stray argument
  ];
  for (const args of bad) {
    const r = fx(...args);
    assert.equal(r.code, 2, args.join(" "));
    assert.match(r.err, /^fx: .+\nfx help shows the usage\n$/);
  }
  assert.throws(() => readFileSync(join(repo, "ran")), "nothing ran");
});

test("fx usage lists the gate command", () => {
  const { fx } = setup(ok);
  assert.match(fx("help").out.join("\n"), /fx gate <tier> \[--issue <issue>\]/);
});

const eventsOf = (repo: string, issue: string) =>
  readFileSync(join(repo, `.tmp/factory/runs/${issue}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("a halt, a gate with --issue, then resume: the run is still halted, and run finishes", () => {
  const { fx } = setup(ok);
  assert.equal(fx("run", "8", "--line", "bugfix", "--stub-halt", "fx-converge").code, 3);
  assert.equal(fx("gate", "phase", "--issue", "8").code, 0);
  const resumed = fx("resume", "8");
  assert.equal(resumed.code, 0, resumed.err);
  assert.equal(fx("run", "8", "--line", "bugfix", "--stub").code, 0);
});

test("a gate with --issue on a finished run adds no second run.finished", () => {
  const { fx, repo } = setup(ok);
  fx("run", "8", "--line", "bugfix", "--stub");
  fx("gate", "phase", "--issue", "8");
  assert.equal(fx("run", "8", "--line", "bugfix", "--stub").code, 0);
  assert.equal(eventsOf(repo, "8").filter((e) => e.event === "run.finished").length, 1);
});

test("a gate with --issue is refused while a run holds the issue's lock, and runs no step", () => {
  const { fx, repo } = setup({ phase: ["touch ran"], whole: ["true"] });
  fx("run", "8", "--line", "bugfix", "--stub");
  writeFileSync(join(repo, ".tmp/factory/runs/8.lock"), String(process.pid));
  const r = fx("gate", "phase", "--issue", "8");
  assert.equal(r.code, 1);
  assert.match(r.err, /issue 8 is already running/);
  assert.throws(() => readFileSync(join(repo, "ran")), "nothing ran");
});

test("in a repository that does not ignore .tmp the gate's own files leave the tree clean", () => {
  const { fx, repo } = setup(ok);
  execFileSync("git", ["rm", "-q", ".gitignore"], { cwd: repo });
  execFileSync("git", ["commit", "-qm", "no ignore"], { cwd: repo });
  assert.match(fx("gate", "phase").out[0], /\(clean\)$/);
  assert.match(fx("gate", "phase").out[0], /\(clean\)$/, "the second gate sees the first one's files");
});

test("a --cwd that is not a repository with a commit, or does not exist, is a usage error and creates nothing", () => {
  const { home } = setup(ok);
  const empty = temp();
  const bare = temp();
  execFileSync("git", ["init", "-q"], { cwd: bare });
  const missing = join(temp(), "nowhere");
  for (const dir of [empty, bare, missing]) {
    const r = spawnSync(process.execPath, [join(home, ".factory", "fx.ts"), "gate", "phase", "--cwd", dir], { encoding: "utf8" });
    assert.equal(r.status, 2, dir);
    assert.ok(r.stderr.includes(dir), "the message names the folder");
    assert.equal(existsSync(join(dir, ".tmp")), false, "nothing is created");
  }
});

test("the usage text has the exit codes, 5 for a gate that is not ok", () => {
  const { fx } = setup(ok);
  assert.match(fx("help").out.join("\n"), /exit codes: .*5 gate not ok/);
});

test("the CLI exits when its step is done, though a process in its own session still holds the pipe", () => {
  const { fx } = setup({ phase: [`perl -e 'use POSIX; if (fork()==0){POSIX::setsid(); sleep 21; exit 0}' ; echo esc`], whole: ["true"] });
  const t0 = Date.now();
  const g = fx("gate", "phase");
  const seconds = (Date.now() - t0) / 1000;
  spawnSync("pkill", ["-f", "sleep 21"]);
  assert.equal(g.code, 0, g.err);
  assert.ok(seconds < 3, `fx took ${seconds}s to exit`);
});

test("a --cwd that is a subfolder of a repository is a usage error naming it and the top level, and creates nothing; a symlink to the top level is fine", () => {
  const { home, repo } = setup(ok);
  mkdirSync(join(repo, "sub"));
  writeFileSync(join(repo, "stray.txt"), "x\n");
  const sub = join(repo, "sub");
  const r = spawnSync(process.execPath, [join(home, ".factory", "fx.ts"), "gate", "phase", "--cwd", sub], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout);
  assert.ok(r.stderr.includes(sub) && r.stderr.includes(realpathSync(repo)), r.stderr);
  assert.equal(existsSync(join(sub, ".tmp")), false);
  const link = join(temp(), "link");
  symlinkSync(repo, link);
  const l = spawnSync(process.execPath, [join(home, ".factory", "fx.ts"), "gate", "phase", "--cwd", link], { encoding: "utf8" });
  assert.equal(l.status, 0, l.stderr);
});

test("the record on disk holds no tail, and a red step's last lines are still printed", () => {
  const { fx, repo } = setup({ phase: ["echo fine", "sh -c 'echo boom; exit 1'"], whole: ["true"] });
  const r = fx("gate", "phase");
  assert.ok(r.out.includes("            | boom"));
  const record = JSON.parse(readFileSync(join(repo, ".tmp", "factory", "gate", "phase.json"), "utf8"));
  assert.equal(record.steps.length, 2);
  for (const step of record.steps) assert.equal("tail" in step, false);
});

test("SIGTERM stops the CLI with exit 143 and kills the step it was running", async () => {
  const { home, repo } = setup({ phase: ["sleep 31.7"], whole: ["true"] });
  const child = spawn(process.execPath, [join(home, ".factory", "fx.ts"), "gate", "phase", "--cwd", repo], { stdio: "ignore" });
  const exited = new Promise<number | null>((done) => child.on("exit", done));
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(spawnSync("pgrep", ["-f", "sleep 31.7"]).status, 0, "the step is running");
  child.kill("SIGTERM");
  assert.equal(await exited, 143);
  await new Promise((done) => setTimeout(done, 200));
  const left = spawnSync("pgrep", ["-f", "sleep 31.7"]);
  if (left.status === 0) spawnSync("pkill", ["-f", "sleep 31.7"]);
  assert.equal(left.status, 1, "the step is gone");
});

test("SIGINT stops the CLI with exit 130", async () => {
  const { home, repo } = setup({ phase: ["sleep 31.8"], whole: ["true"] });
  const child = spawn(process.execPath, [join(home, ".factory", "fx.ts"), "gate", "phase", "--cwd", repo], { stdio: "ignore" });
  const exited = new Promise<number | null>((done) => child.on("exit", done));
  await new Promise((done) => setTimeout(done, 1500));
  child.kill("SIGINT");
  assert.equal(await exited, 130);
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(spawnSync("pgrep", ["-f", "sleep 31.8"]).status, 1, "the step is gone");
});
