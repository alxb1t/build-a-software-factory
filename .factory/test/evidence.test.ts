import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEvidence } from "../src/evidence.ts";
import { exec, type Exec, type ExecJob } from "../src/ports/exec.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile, type Evidence } from "../src/profile.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), "fx-evidence-"));
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.email", "t@example.com");
  git(cwd, "config", "user.name", "t");
  writeFileSync(join(cwd, ".gitignore"), ".tmp/\n");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", ".");
  git(cwd, "commit", "-qm", "first");
  git(cwd, "switch", "-qc", "fx/7");
  return { cwd, head: git(cwd, "rev-parse", "HEAD") };
}

async function go(evidence: Evidence[], options: { exec?: Exec } = {}) {
  const { cwd, head } = repo();
  const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, evidence });
  const events: { event: string; fields: Record<string, unknown> }[] = [];
  const jobs: ExecJob[] = [];
  const spy: Exec = (job) => {
    jobs.push(job);
    return (options.exec ?? exec)(job);
  };
  const results = await runEvidence({ cwd, issue: "7", profile, exec: spy, git: realGit }, (event, fields) => events.push({ event, fields }), "fx/7");
  const runs = join(cwd, ".tmp", "factory", "runs", "7");
  return { cwd, head, results, events, jobs, runs };
}

const one = (command: string): Evidence[] => [{ title: "Report", command }];

test("a command that prints markdown: its trimmed standard output is the text", async () => {
  const { results, events } = await go(one("printf '\\n## Impact\\n\\n- a.txt\\n\\n'"));
  assert.deepEqual(results, [{ title: "Report", text: "## Impact\n\n- a.txt" }]);
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "evidence.ran");
  assert.deepEqual({ ...events[0].fields, seconds: 0 }, { title: "Report", ok: true, exitCode: 0, seconds: 0, chars: 18 });
  assert.equal(typeof events[0].fields.seconds, "number");
});

test("each command runs in the checkout with the gate's step timeout, standard error apart, written to evidence files", async () => {
  const { results, jobs, cwd, runs } = await go(one("echo '# out'; echo oops >&2"));
  assert.deepEqual(results, [{ title: "Report", text: "# out" }]);
  assert.deepEqual(jobs, [{ command: "echo '# out'; echo oops >&2", cwd, timeoutSeconds: 600, keepBytes: 16 * 1024 * 1024, apart: true }]);
  assert.equal(readFileSync(join(runs, "evidence-1.md"), "utf8"), "# out\n");
  assert.equal(readFileSync(join(runs, "evidence-1.log"), "utf8"), "oops\n");
});

test("a command that exits 1 has no text, the reason is its exit code", async () => {
  const { results, events } = await go(one("echo partial; exit 1"));
  assert.deepEqual(results, [{ title: "Report", why: "exit 1" }]);
  assert.equal(events[0].fields.ok, false);
  assert.equal(events[0].fields.exitCode, 1);
  assert.equal(events[0].fields.chars, 0);
  assert.equal(events[0].fields.why, "exit 1");
});

test("a command that prints nothing, or only blanks, has no text", async () => {
  const { results } = await go([{ title: "A", command: "true" }, { title: "B", command: "printf '  \\n'" }]);
  assert.deepEqual(results, [{ title: "A", why: "it printed nothing" }, { title: "B", why: "it printed nothing" }]);
});

test("a command that does not exist: exit 127 is named as such", async () => {
  const { results } = await go(one("fx-no-such-command-here"));
  assert.deepEqual(results, [{ title: "Report", why: "the command does not exist" }]);
});

test("a command that runs past its timeout has no text", async () => {
  const short: Exec = (job) => exec({ ...job, timeoutSeconds: 1 });
  const { results, events } = await go(one("echo early; sleep 5"), { exec: short });
  assert.deepEqual(results, [{ title: "Report", why: "it timed out" }]);
  assert.equal(events[0].fields.exitCode, 124);
});

test("a command that leaves an untracked file: the tree is put back and the text is dropped", async () => {
  const { results, cwd, head, events } = await go(one("echo left > left.txt; echo '# fine'"));
  assert.deepEqual(results, [{ title: "Report", why: "it changed the checkout" }]);
  assert.equal(existsSync(join(cwd, "left.txt")), false);
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
  assert.equal(git(cwd, "status", "--porcelain"), "");
  assert.equal(events[0].fields.ok, false);
  assert.equal(events[0].fields.why, "it changed the checkout");
});

test("a command that commits: HEAD is put back on the run's branch and the text is dropped", async () => {
  const { results, cwd, head } = await go(one("echo b > b.txt && git add b.txt && git commit -qm sneaky && echo '# fine'"));
  assert.deepEqual(results, [{ title: "Report", why: "it changed the checkout" }]);
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
  assert.equal(git(cwd, "branch", "--show-current"), "fx/7");
  assert.equal(existsSync(join(cwd, "b.txt")), false);
});

test("a command that switches the branch: the run's branch is put back", async () => {
  const { results, cwd, head } = await go(one("git switch -qc elsewhere && echo '# fine'"));
  assert.deepEqual(results, [{ title: "Report", why: "it changed the checkout" }]);
  assert.equal(git(cwd, "branch", "--show-current"), "fx/7");
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);
});

test("two commands, the first failing: the second still runs, each with its own files", async () => {
  const { results, events, runs } = await go([{ title: "First", command: "exit 3" }, { title: "Second", command: "echo '## second'" }]);
  assert.deepEqual(results, [{ title: "First", why: "exit 3" }, { title: "Second", text: "## second" }]);
  assert.deepEqual(events.map((e) => [e.event, e.fields.title]), [["evidence.ran", "First"], ["evidence.ran", "Second"]]);
  assert.equal(readFileSync(join(runs, "evidence-2.md"), "utf8"), "## second\n");
  assert.equal(existsSync(join(runs, "evidence-1.log")), true);
});

test("no evidence in the profile: nothing runs", async () => {
  const { results, jobs } = await go([]);
  assert.deepEqual(results, []);
  assert.equal(jobs.length, 0);
});

for (const [name, ending, expected] of [
  ["prints", "echo '# fine'", { title: "Report", text: "# fine" }],
  ["fails", "exit 1", { title: "Report", why: "exit 1" }],
] as const) {
  test(`a command that removes .tmp and then ${name} does not stop the evidence`, async () => {
    const { results, runs } = await go(one(`rm -rf .tmp; ${ending}`));
    assert.deepEqual(results, [expected]);
    assert.equal(existsSync(join(runs, "evidence-1.md")), true);
  });
}

test("a command that removes .tmp: the run's event log and files are put back", async () => {
  const first = "echo '# first'";
  const { results, runs } = await go([{ title: "First", command: first }, { title: "Wipe", command: "mkdir -p .tmp/factory/runs/7 && echo log > .tmp/factory/runs/7.jsonl && echo work > .tmp/factory/runs/7/work.md && echo '# seeded'" }, { title: "Last", command: "rm -rf .tmp; echo '# last'" }]);
  assert.equal(results.length, 3);
  assert.equal(readFileSync(`${runs}.jsonl`, "utf8"), "log\n");
  assert.equal(readFileSync(join(runs, "work.md"), "utf8"), "work\n");
  assert.equal(readFileSync(join(runs, "evidence-1.md"), "utf8"), "# first\n");
});
