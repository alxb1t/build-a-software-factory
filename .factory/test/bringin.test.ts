import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { bringIn } from "../src/bringin.ts";
import { realGit } from "../src/ports/git.ts";
import { parseProfile } from "../src/profile.ts";
import { scratch } from "./scratch.ts";

const profile = parseProfile({ name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } });
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function commit(dir: string, file: string, text: string, message = file): string {
  writeFileSync(join(dir, file), text);
  git(dir, "add", file);
  git(dir, "commit", "-qm", message);
  return git(dir, "rev-parse", "HEAD");
}

function clone(origin: string): string {
  const dir = scratch("fx-bringin-");
  git(dir, "clone", "-q", origin, ".");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  return dir;
}

function setup() {
  const origin = scratch("fx-bringin-origin-");
  git(origin, "init", "-q", "--bare", "-b", "main");
  const dir = clone(origin);
  git(dir, "switch", "-qc", "main");
  commit(dir, "a.txt", "a\n");
  git(dir, "push", "-q", "origin", "main");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-qc", "fx/5");
  const mine = commit(dir, "b.txt", "b\n");
  return { origin, dir, base, mine };
}

function moveOrigin(origin: string, file: string, text: string): string {
  const other = clone(origin);
  const sha = commit(other, file, text);
  git(other, "push", "-q", "origin", "main");
  return sha;
}

function bring(dir: string, base: string) {
  const events: { event: string; fields: Record<string, unknown> }[] = [];
  const log = (event: string, fields: Record<string, unknown>) => events.push({ event, fields });
  return { events, done: bringIn({ git: realGit, cwd: dir, profile, log }, { branch: "fx/5", base }) };
}

test("when origin/<default> has not moved there is nothing to bring in and no event", async () => {
  const { dir, base, mine } = setup();
  const { events, done } = bring(dir, base);
  assert.deepEqual(await done, { ok: true, moved: "nothing", head: mine });
  assert.equal(git(dir, "rev-parse", "HEAD"), mine);
  assert.deepEqual(events, []);
});

test("a branch never pushed is rebased: the run's commits sit on top of the remote's, and branch.rebased links the old head to the new", async () => {
  const { origin, dir, base, mine } = setup();
  const onto = moveOrigin(origin, "c.txt", "c\n");
  const { events, done } = bring(dir, base);
  const result = await done;
  const newHead = git(dir, "rev-parse", "HEAD");
  assert.deepEqual(result, { ok: true, moved: "rebased", head: newHead });
  assert.notEqual(newHead, mine);
  assert.equal(git(dir, "rev-parse", "HEAD~1"), onto);
  assert.equal(git(dir, "log", "-1", "--format=%s"), "b.txt");
  assert.equal(git(dir, "branch", "--show-current"), "fx/5");
  assert.deepEqual(events, [{ event: "branch.rebased", fields: { onto, oldHead: mine, newHead } }]);
});

test("a pushed branch gets the default branch merged in, and the earlier commits keep their ids", async () => {
  const { origin, dir, base, mine } = setup();
  git(dir, "push", "-q", "-u", "origin", "fx/5");
  const onto = moveOrigin(origin, "c.txt", "c\n");
  const { events, done } = bring(dir, base);
  const result = await done;
  const newHead = git(dir, "rev-parse", "HEAD");
  assert.deepEqual(result, { ok: true, moved: "merged", head: newHead });
  assert.equal(git(dir, "rev-parse", "HEAD^1"), mine);
  assert.equal(git(dir, "rev-parse", "HEAD^2"), onto);
  assert.deepEqual(events, [{ event: "branch.merged", fields: { onto, oldHead: mine, newHead } }]);
});

for (const pushed of [false, true]) {
  test(`a conflict ${pushed ? "in a merge" : "in a rebase"} fails with the paths and leaves HEAD and the tree as they were`, async () => {
    const { origin, dir, base, mine } = setup();
    if (pushed) git(dir, "push", "-q", "-u", "origin", "fx/5");
    moveOrigin(origin, "b.txt", "theirs\n");
    const { events, done } = bring(dir, base);
    assert.deepEqual(await done, { ok: false, why: "the default branch moved and does not merge cleanly: b.txt" });
    assert.equal(git(dir, "rev-parse", "HEAD"), mine);
    assert.equal(git(dir, "branch", "--show-current"), "fx/5");
    assert.equal(git(dir, "status", "--porcelain"), "");
    assert.deepEqual(events, []);
  });
}

test("a fetch that fails is a failure", async () => {
  const { dir, base, mine } = setup();
  git(dir, "remote", "set-url", "origin", join(scratch("fx-bringin-"), "no-such-remote"));
  const { events, done } = bring(dir, base);
  assert.deepEqual(await done, { ok: false, why: "the default branch could not be fetched" });
  assert.equal(git(dir, "rev-parse", "HEAD"), mine);
  assert.deepEqual(events, []);
});

test("a fetch that was stopped at its time limit fails the bring-in with the limit's text, so the release halts with it", async () => {
  const { dir, base } = setup();
  const stopped: typeof realGit = { ...realGit, fetch: async (_cwd, _branch, opts) => { opts?.stopped?.("git fetch was stopped after 30 seconds"); return false; } };
  const done = bringIn({ git: stopped, cwd: dir, profile, log: () => {} }, { branch: "fx/5", base });
  assert.deepEqual(await done, { ok: false, why: "git fetch was stopped after 30 seconds" });
});
