import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startBranch } from "../src/branch.ts";
import { UsageError } from "../src/check.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";

const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } });
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

// A repository on main with two commits.
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "fx-branch-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  git(dir, "commit", "-q", "--allow-empty", "-m", "first");
  git(dir, "commit", "-q", "--allow-empty", "-m", "second");
  return dir;
}

const start = (cwd: string, p = profile, run?: { branch?: string }) => startBranch({ git: realGit, cwd, profile: p, issue: "5" }, async () => {}, run);

test("on the default branch a run creates fx/<issue> and works there; the base is HEAD's merge base with the default branch", async () => {
  const dir = repo();
  assert.deepEqual(await start(dir), { branch: "fx/5", base: git(dir, "rev-parse", "HEAD"), fetched: false });
  assert.equal(git(dir, "branch", "--show-current"), "fx/5");
});

test("on the default branch with fx/<issue> already there, a run switches to it", async () => {
  const dir = repo();
  git(dir, "switch", "-qc", "fx/5");
  git(dir, "commit", "-q", "--allow-empty", "-m", "on the branch");
  const tip = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "main");
  await start(dir);
  assert.equal(git(dir, "rev-parse", "HEAD"), tip);
});

test("on any other branch a run stays where it is", async () => {
  const dir = repo();
  git(dir, "switch", "-qc", "mine");
  assert.equal((await start(dir)).branch, "mine");
  assert.equal(git(dir, "branch", "--show-current"), "mine");
});

test("the profile's branchPrefix names the branch", async () => {
  const dir = repo();
  const p = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, branchPrefix: "bot/" });
  assert.equal((await start(dir, p)).branch, "bot/5");
});

test("the base is the merge base with origin/<default> when that ref exists", async () => {
  const dir = repo();
  const first = git(dir, "rev-parse", "HEAD~1");
  git(dir, "update-ref", "refs/remotes/origin/main", first);
  assert.equal((await start(dir)).base, first);
});

test("a folder that is no repository, a subfolder, a dirty tree and a default branch that is nowhere are usage errors that say which", async () => {
  const none = mkdtempSync(join(tmpdir(), "fx-branch-none-"));
  await assert.rejects(start(none), (e: Error) => e instanceof UsageError && /not a git repository/.test(e.message));

  const top = repo();
  mkdirSync(join(top, "sub"));
  await assert.rejects(start(join(top, "sub")), (e: Error) => e instanceof UsageError && /top level/.test(e.message));

  const dirty = repo();
  writeFileSync(join(dirty, "new.txt"), "x\n");
  await assert.rejects(start(dirty), (e: Error) => e instanceof UsageError && /not clean/.test(e.message));
  assert.equal(git(dirty, "branch", "--show-current"), "main", "nothing was switched");

  const elsewhere = repo();
  git(elsewhere, "branch", "-qm", "main", "trunk");
  await assert.rejects(start(elsewhere), (e: Error) => e instanceof UsageError && /main/.test(e.message));
});

test("the factory's own folder does not make the tree dirty", async () => {
  const dir = repo();
  mkdirSync(join(dir, ".tmp", "factory", "runs"), { recursive: true });
  writeFileSync(join(dir, ".tmp", "factory", "runs", "5.jsonl"), "{}\n");
  assert.equal((await start(dir)).branch, "fx/5");
});

test("a detached HEAD is a usage error, and nothing is switched", async () => {
  const dir = repo();
  git(dir, "checkout", "-q", "--detach");
  await assert.rejects(start(dir), (e: Error) => e instanceof UsageError && /detached HEAD/.test(e.message));
  await assert.rejects(start(dir, profile, { branch: "fx/5" }), (e: Error) => e instanceof UsageError && /detached HEAD/.test(e.message));
  assert.equal(git(dir, "branch", "--show-current"), "");
});

test("a run that has started goes on on its own branch, from wherever the checkout is", async () => {
  const dir = repo();
  git(dir, "switch", "-qc", "fx/5");
  git(dir, "commit", "-q", "--allow-empty", "-m", "on the branch");
  const tip = git(dir, "rev-parse", "HEAD");
  for (const elsewhere of ["main", "mine"]) {
    git(dir, "switch", "-qC", elsewhere, "main");
    assert.equal((await start(dir, profile, { branch: "fx/5" })).branch, "fx/5", elsewhere);
    assert.equal(git(dir, "rev-parse", "HEAD"), tip);
  }
  assert.equal(git(dir, "branch", "--list", "fx/*", "--format=%(refname:short)"), "fx/5");
});

test("a run whose own branch no longer exists is a usage error, and no new branch is cut", async () => {
  const dir = repo();
  await assert.rejects(start(dir, profile, { branch: "mine" }), (e: Error) => e instanceof UsageError && /mine/.test(e.message) && /no longer exists/.test(e.message));
  assert.equal(git(dir, "branch", "--show-current"), "main");
  assert.equal(git(dir, "branch", "--list", "fx/*"), "");
});

test("a new run started on another run's branch begins from the default branch", async () => {
  const dir = repo();
  git(dir, "switch", "-qc", "fx/7");
  git(dir, "commit", "-q", "--allow-empty", "-m", "the other run's work");
  const answer = await start(dir);
  assert.equal(answer.branch, "fx/5");
  assert.equal(git(dir, "branch", "--show-current"), "fx/5");
  assert.equal(git(dir, "rev-parse", "HEAD"), git(dir, "rev-parse", "main"));
  assert.equal(answer.base, git(dir, "rev-parse", "main"));
});

test("a tree that is not clean is named by its first three paths, and nothing is said about committing", async () => {
  const dir = repo();
  for (const name of ["d.txt", "b.txt", "a.txt", "c.txt"]) writeFileSync(join(dir, name), "x\n");
  await assert.rejects(start(dir), (e: Error) => e instanceof UsageError && e.message === "the tree is not clean: a.txt, b.txt, c.txt");
});

function withOrigin(): { dir: string; ahead: string } {
  const dir = repo();
  const origin = mkdtempSync(join(tmpdir(), "fx-branch-origin-"));
  git(origin, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "push", "-q", "origin", "main");
  const other = mkdtempSync(join(tmpdir(), "fx-branch-other-"));
  git(other, "clone", "-q", origin, ".");
  git(other, "config", "user.email", "t@example.com");
  git(other, "config", "user.name", "t");
  git(other, "commit", "-q", "--allow-empty", "-m", "third");
  git(other, "push", "-q", "origin", "main");
  return { dir, ahead: git(other, "rev-parse", "HEAD") };
}

test("a new run is cut from origin/<default> after a fetch, and the local default branch does not move", async () => {
  const { dir, ahead } = withOrigin();
  const local = git(dir, "rev-parse", "main");
  assert.deepEqual(await start(dir), { branch: "fx/5", base: ahead, fetched: true });
  assert.equal(git(dir, "rev-parse", "HEAD"), ahead);
  assert.equal(git(dir, "rev-parse", "main"), local);
  assert.equal(git(dir, "for-each-ref", "--format=%(upstream)", "refs/heads/fx/5"), "", "the new branch tracks nothing");
});

test("a new run started on another run's branch is cut from origin/<default> too", async () => {
  const { dir, ahead } = withOrigin();
  git(dir, "switch", "-qc", "fx/7");
  git(dir, "commit", "-q", "--allow-empty", "-m", "the other run's work");
  assert.deepEqual(await start(dir), { branch: "fx/5", base: ahead, fetched: true });
});

test("with no remote the fetch fails, which is no error: the branch starts at the local default and fetched is false", async () => {
  const dir = repo();
  const answer = await start(dir);
  assert.equal(answer.fetched, false);
  assert.equal(git(dir, "rev-parse", "HEAD"), git(dir, "rev-parse", "main"));
});

test("a run started on any other branch, or already begun, tries no fetch and carries no fetched", async () => {
  const { dir } = withOrigin();
  git(dir, "switch", "-qc", "mine");
  assert.deepEqual(Object.keys(await start(dir)), ["branch", "base"]);
  assert.equal(git(dir, "rev-parse", "origin/main"), git(dir, "rev-parse", "main"), "no fetch moved the remote ref");
  assert.deepEqual(Object.keys(await start(dir, profile, { branch: "mine" })), ["branch", "base"]);
});
