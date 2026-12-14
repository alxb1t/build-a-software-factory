import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { added, changes, removed, currentBranch, fetch, gitEnv, githubRepo, hasRef, head, isAncestor, isClean, mergeBase, mergeIn, messagesSince, originRepo, push, rebaseOnto, isPushed, switchTo, topLevel } from "../src/ports/git.ts";
import { scratch } from "./scratch.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

// A repository with one commit and a .gitignore that ignores `ignored.log`.
function repo(): string {
  const dir = scratch("fx-git-");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  writeFileSync(join(dir, ".gitignore"), "ignored.log\n");
  writeFileSync(join(dir, "a.txt"), "a\n");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "first");
  return dir;
}

test("head is the full sha of HEAD", async () => {
  const dir = repo();
  const sha = await head(dir);
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(sha, git(dir, "rev-parse", "HEAD"));
});

test("a fresh repository is clean", async () => {
  assert.equal(await isClean(repo()), true);
});

test("a changed tracked file makes it dirty", async () => {
  const dir = repo();
  writeFileSync(join(dir, "a.txt"), "changed\n");
  assert.equal(await isClean(dir), false);
});

test("an untracked file makes it dirty, one in a new directory too", async () => {
  const dir = repo();
  writeFileSync(join(dir, "new.txt"), "x\n");
  assert.equal(await isClean(dir), false);
  const other = repo();
  mkdirSync(join(other, "sub"));
  writeFileSync(join(other, "sub", "new.txt"), "x\n");
  assert.equal(await isClean(other), false);
});

test("a staged change makes it dirty", async () => {
  const dir = repo();
  writeFileSync(join(dir, "b.txt"), "b\n");
  git(dir, "add", "b.txt");
  assert.equal(await isClean(dir), false);
});

test("an ignored file does not", async () => {
  const dir = repo();
  writeFileSync(join(dir, "ignored.log"), "noise\n");
  assert.equal(await isClean(dir), true);
});

test("a commit moves head", async () => {
  const dir = repo();
  const before = await head(dir);
  writeFileSync(join(dir, "a.txt"), "two\n");
  git(dir, "commit", "-qam", "second");
  assert.notEqual(await head(dir), before);
});

test("a tree with thousands of untracked files in several folders is dirty, not an error", async () => {
  const dir = repo();
  for (let d = 0; d < 5; d++) {
    const sub = join(dir, `${"folder-".repeat(10)}${d}`);
    mkdirSync(sub);
    for (let i = 0; i < 1500; i++) writeFileSync(join(sub, `${"file-".repeat(20)}${i}.txt`), "x\n");
  }
  assert.equal(await isClean(dir), false);
});

test("the factory's own folder never makes a tree dirty, the rest of .tmp does", async () => {
  const dir = repo();
  mkdirSync(join(dir, ".tmp/factory/gate"), { recursive: true });
  writeFileSync(join(dir, ".tmp/factory/gate/phase.json"), "{}\n");
  assert.equal(await isClean(dir), true);
  writeFileSync(join(dir, ".tmp/other.txt"), "x\n");
  assert.equal(await isClean(dir), false);
});

test("topLevel is the repository's top folder, from the top or from a subfolder", async () => {
  const dir = repo();
  mkdirSync(join(dir, "sub"));
  assert.equal(realpathSync(await topLevel(dir)), realpathSync(dir));
  assert.equal(realpathSync(await topLevel(join(dir, "sub"))), realpathSync(dir));
});

test("currentBranch is the name of the branch checked out", async () => {
  assert.equal(await currentBranch(repo()), "main");
});

test("switchTo creates the branch at HEAD and switches to it, or switches to it when it exists", async () => {
  const dir = repo();
  const first = await head(dir);
  await switchTo(dir, "fx/5");
  assert.equal(await currentBranch(dir), "fx/5");
  assert.equal(await head(dir), first);
  writeFileSync(join(dir, "a.txt"), "on the branch\n");
  git(dir, "commit", "-qam", "on fx/5");
  const onBranch = await head(dir);
  await switchTo(dir, "main");
  await switchTo(dir, "fx/5");
  assert.equal(await head(dir), onBranch);
});

test("hasRef says whether a ref names a commit", async () => {
  const dir = repo();
  assert.equal(await hasRef(dir, "main"), true);
  assert.equal(await hasRef(dir, "origin/main"), false);
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(await hasRef(dir, "origin/main"), true);
});

test("mergeBase is where two branches parted; isAncestor says whether one commit is behind another", async () => {
  const dir = repo();
  const first = await head(dir);
  git(dir, "switch", "-qc", "side");
  git(dir, "commit", "-q", "--allow-empty", "-m", "side");
  const side = await head(dir);
  git(dir, "switch", "-q", "main");
  git(dir, "commit", "-q", "--allow-empty", "-m", "main");
  assert.equal(await mergeBase(dir, "side", "main"), first);
  assert.equal(await isAncestor(dir, first, side), true);
  assert.equal(await isAncestor(dir, side, "main"), false);
  await assert.rejects(isAncestor(dir, "nope", "main"), /git merge-base failed/);
});

test("messagesSince is the whole message of every commit after a sha, newest first", async () => {
  const dir = repo();
  const first = await head(dir);
  assert.deepEqual(await messagesSince(dir, first), []);
  git(dir, "commit", "-q", "--allow-empty", "-m", "Two", "-m", "The body.");
  git(dir, "commit", "-q", "--allow-empty", "-m", "Three");
  assert.deepEqual(await messagesSince(dir, first), ["Three", "Two\n\nThe body."]);
});

test("changes lists each changed file with its status, a rename as a delete and an add", async () => {
  const dir = repo();
  writeFileSync(join(dir, "b.txt"), "b\n");
  writeFileSync(join(dir, "gone.txt"), "gone\n");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "second");
  const before = await head(dir);
  writeFileSync(join(dir, "a.txt"), "changed\n");
  writeFileSync(join(dir, "new file.txt"), "new\n");
  git(dir, "rm", "-q", "gone.txt");
  git(dir, "mv", "b.txt", "c.txt");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "third");
  assert.deepEqual(await changes(dir, before, await head(dir)), [
    { path: "a.txt", status: "modified" },
    { path: "b.txt", status: "deleted" },
    { path: "c.txt", status: "added" },
    { path: "gone.txt", status: "deleted" },
    { path: "new file.txt", status: "added" },
  ]);
  assert.deepEqual(await changes(dir, before, before), []);
});

test("added is every line the change added, with its file and its line number in the new file, and no removed line", async () => {
  const dir = repo();
  writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\nfour\n");
  git(dir, "commit", "-qam", "second");
  const before = await head(dir);
  writeFileSync(join(dir, "a.txt"), "one\nnew two\nthree\nfour\nfive\n");
  mkdirSync(join(dir, "sub dir"));
  writeFileSync(join(dir, "sub dir", "b c.ts"), "// x\n\nlet y;");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "third");
  assert.deepEqual(await added(dir, before, await head(dir)), [
    { path: "a.txt", line: 2, text: "new two" },
    { path: "a.txt", line: 5, text: "five" },
    { path: "sub dir/b c.ts", line: 1, text: "// x" },
    { path: "sub dir/b c.ts", line: 2, text: "" },
    { path: "sub dir/b c.ts", line: 3, text: "let y;" },
  ]);
});

test("added skips a binary file and a deleted one, and reads a path git would quote", async () => {
  const dir = repo();
  const before = await head(dir);
  writeFileSync(join(dir, "blob.bin"), Buffer.from([0, 1, 2, 0, 255]));
  writeFileSync(join(dir, "naïve \"q\".py"), "# hi\n");
  git(dir, "rm", "-q", "a.txt");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "second");
  assert.deepEqual(await added(dir, before, await head(dir)), [{ path: "naïve \"q\".py", line: 1, text: "# hi" }]);
});

test("removed is every line the change removed, with its file and its line number in the old file, a deleted file's among them", async () => {
  const dir = repo();
  writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\nfour\n");
  writeFileSync(join(dir, "gone.py"), "# bye\n");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "second");
  const before = await head(dir);
  writeFileSync(join(dir, "a.txt"), "one\nnew two\nthree\n");
  writeFileSync(join(dir, "new.ts"), "// x\n");
  git(dir, "rm", "-q", "gone.py");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "third");
  assert.deepEqual(await removed(dir, before, await head(dir)), [
    { path: "a.txt", line: 2, text: "two" },
    { path: "a.txt", line: 4, text: "four" },
    { path: "gone.py", line: 1, text: "# bye" },
  ]);
});

function commit(dir: string, file: string, text: string): string {
  writeFileSync(join(dir, file), text);
  git(dir, "add", file);
  git(dir, "commit", "-qm", `write ${file}`);
  return git(dir, "rev-parse", "HEAD");
}

function withOrigin(): { dir: string; origin: string } {
  const origin = scratch("fx-origin-");
  git(origin, "init", "-q", "--bare", "-b", "main");
  const dir = repo();
  git(dir, "remote", "add", "origin", origin);
  return { dir, origin };
}

function parted(file: string): { dir: string; side: string } {
  const dir = repo();
  git(dir, "config", "core.editor", "false");
  git(dir, "switch", "-qc", "side");
  const side = commit(dir, file, "side\n");
  git(dir, "switch", "-q", "main");
  commit(dir, "a.txt", "main\n");
  git(dir, "switch", "-q", "side");
  return { dir, side };
}

const unmoved = async (dir: string, sha: string) => {
  assert.equal(await head(dir), sha);
  assert.equal(await currentBranch(dir), "side");
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "side\n");
};

test("isPushed is true only when origin has the branch", async () => {
  const { dir } = withOrigin();
  git(dir, "branch", "fx/5");
  assert.equal(await isPushed(dir, "fx/5"), false);
  git(dir, "push", "-q", "origin", "fx/5");
  assert.equal(await isPushed(dir, "fx/5"), true);
  git(dir, "branch", "origin/other");
  assert.equal(await isPushed(dir, "other"), false);
});

test("push puts the branch on origin and sets it as the upstream", async () => {
  const { dir, origin } = withOrigin();
  git(dir, "switch", "-qc", "fx/5");
  const sha = commit(dir, "b.txt", "b\n");
  await push(dir, "fx/5");
  assert.equal(git(origin, "rev-parse", "fx/5"), sha);
  assert.equal(git(dir, "rev-parse", "--abbrev-ref", "fx/5@{upstream}"), "origin/fx/5");
});

test("a refused push throws with git's message", async () => {
  const { dir, origin } = withOrigin();
  writeFileSync(join(origin, "hooks/pre-receive"), "#!/bin/sh\necho 'the remote says no' >&2\nexit 1\n");
  chmodSync(join(origin, "hooks/pre-receive"), 0o755);
  await assert.rejects(push(dir, "main"), /git push failed[^]*the remote says no/);
});

test("rebaseOnto puts the branch's commits on the ref and returns no conflict", async () => {
  const { dir } = parted("b.txt");
  assert.deepEqual(await rebaseOnto(dir, "main"), []);
  assert.equal(git(dir, "rev-parse", "HEAD~1"), git(dir, "rev-parse", "main"));
  assert.equal(await currentBranch(dir), "side");
  assert.equal(await isClean(dir), true);
});

test("a conflicting rebase is aborted and returns the conflicting paths", async () => {
  const { dir, side } = parted("a.txt");
  assert.deepEqual(await rebaseOnto(dir, "main"), ["a.txt"]);
  await unmoved(dir, side);
});

test("mergeIn makes a merge commit whose whole message is Merge <ref>", async () => {
  const { dir, side } = parted("b.txt");
  git(dir, "config", "merge.log", "true");
  assert.deepEqual(await mergeIn(dir, "main"), []);
  assert.equal(git(dir, "log", "-1", "--format=%B"), "Merge main");
  assert.equal(git(dir, "rev-parse", "HEAD^1"), side);
  assert.equal(git(dir, "rev-parse", "HEAD^2"), git(dir, "rev-parse", "main"));
});

test("mergeIn makes a merge commit even where a fast forward would do", async () => {
  const dir = repo();
  git(dir, "switch", "-qc", "ahead");
  commit(dir, "b.txt", "b\n");
  git(dir, "switch", "-q", "main");
  await mergeIn(dir, "ahead");
  assert.equal(git(dir, "log", "-1", "--format=%B"), "Merge ahead");
  assert.equal(git(dir, "rev-parse", "HEAD^2"), git(dir, "rev-parse", "ahead"));
});

test("a conflicting merge is aborted and returns the conflicting paths", async () => {
  const { dir, side } = parted("a.txt");
  assert.deepEqual(await mergeIn(dir, "main"), ["a.txt"]);
  await unmoved(dir, side);
});

test("a rebase or a merge that fails with no conflict throws", async () => {
  const { dir } = parted("b.txt");
  await assert.rejects(rebaseOnto(dir, "nope"), /git rebase failed/);
  await assert.rejects(mergeIn(dir, "nope"), /git merge failed/);
});

test("a rebase that stops part-way with no conflict is aborted before it throws", async () => {
  const dir = repo();
  git(dir, "switch", "-qc", "side");
  commit(dir, "b.txt", "b\n");
  commit(dir, "c.txt", "c\n");
  git(dir, "rm", "-q", "c.txt");
  git(dir, "commit", "-qm", "drop c");
  const side = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "main");
  commit(dir, "u.txt", "u\n");
  git(dir, "switch", "-q", "side");
  writeFileSync(join(dir, "c.txt"), "untracked\n");
  await assert.rejects(rebaseOnto(dir, "main"), /git rebase failed[^]*untracked working tree files/);
  assert.equal(await currentBranch(dir), "side");
  assert.equal(git(dir, "rev-parse", "HEAD"), side);
  assert.equal(git(dir, "status", "--porcelain"), "?? c.txt");
  assert.equal(readFileSync(join(dir, "c.txt"), "utf8"), "untracked\n");
});

test("a rebase somebody else left stopped is not aborted", async () => {
  const { dir } = parted("b.txt");
  assert.throws(() => git(dir, "rebase", "-q", "-x", "false", "main"));
  await assert.rejects(rebaseOnto(dir, "main"), /git rebase failed/);
  assert.equal(await currentBranch(dir), "");
});

test("githubRepo reads owner/name from every GitHub form of a remote url, with or without .git and a trailing slash", () => {
  for (const url of [
    "https://github.com/acme/clinic", "https://github.com/acme/clinic.git", "https://github.com/acme/clinic/", "https://github.com/acme/clinic.git/",
    "git@github.com:acme/clinic.git", "git@github.com:acme/clinic", "git@github.com:acme/clinic.git/",
    "ssh://git@github.com/acme/clinic.git", "ssh://git@github.com/acme/clinic", "ssh://git@github.com/acme/clinic/",
  ]) assert.equal(githubRepo(url), "acme/clinic", url);
  assert.equal(githubRepo("https://github.com/my-org/my.repo_1.git\n"), "my-org/my.repo_1");
});

test("githubRepo is nothing for a url that is not a GitHub repository", () => {
  for (const url of ["", "/tmp/origin", "https://gitlab.com/acme/clinic.git", "https://github.com/acme", "https://github.com/acme/clinic/tree/main",
    "git@gitlab.com:acme/clinic.git", "http://github.com.evil/acme/clinic", "file:///github.com/acme/clinic"]) {
    assert.equal(githubRepo(url), undefined, url);
  }
});

test("originRepo is the repository origin points at, and nothing without a GitHub origin", async () => {
  const dir = repo();
  assert.equal(await originRepo(dir), undefined);
  git(dir, "remote", "add", "origin", "/tmp/somewhere");
  assert.equal(await originRepo(dir), undefined);
  git(dir, "remote", "set-url", "origin", "git@github.com:acme/clinic.git");
  assert.equal(await originRepo(dir), "acme/clinic");
  assert.equal(await originRepo(scratch("fx-git-none-")), undefined);
});

function hangingGit(t: TestContext): { dir: string; pid: () => number } {
  const bin = scratch("fx-hanging-git-");
  writeFileSync(join(bin, "git"), `#!/bin/sh\necho $$ > "${join(bin, "pid")}"\nsleep 5\n`);
  chmodSync(join(bin, "git"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  t.after(() => { process.env.PATH = path; });
  return { dir: bin, pid: () => Number(readFileSync(join(bin, "pid"), "utf8")) };
}

async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((done) => setTimeout(done, 10));
  }
  return false;
}

test("a fetch that hangs is killed at its time limit, is false like a failing one, and says which limit", async (t) => {
  const hanging = hangingGit(t);
  const said: string[] = [];
  const started = performance.now();
  assert.equal(await fetch(hanging.dir, "main", { limitMs: 500, stopped: (why) => said.push(why) }), false);
  assert.ok(performance.now() - started < 4000, "it did not wait for the child's own child, which holds the pipes");
  assert.deepEqual(said, ["git fetch was stopped after 0.5 seconds"]);
  assert.equal(await gone(hanging.pid()), true);
});

test("a push that hangs is killed at its time limit and throws naming it", async (t) => {
  const hanging = hangingGit(t);
  const started = performance.now();
  await assert.rejects(push(hanging.dir, "main", 500), { message: "git push was stopped after 0.5 seconds" });
  assert.ok(performance.now() - started < 4000);
  assert.equal(await gone(hanging.pid()), true);
});

test("githubRepo reads an https url that names a user", () => {
  for (const url of ["https://user@github.com/acme/clinic", "https://user:token@github.com/acme/clinic.git"]) {
    assert.equal(githubRepo(url), "acme/clinic", url);
  }
  assert.equal(githubRepo("https://github.com@evil.example/acme/clinic"), undefined);
});

function hangingTransport(t: TestContext): { dir: string; pid: () => number } {
  const bin = scratch("fx-hanging-ssh-");
  writeFileSync(join(bin, "ssh"), `#!/bin/sh\necho $$ > "${join(bin, "pid")}"\nexec sleep 30\n`);
  chmodSync(join(bin, "ssh"), 0o755);
  const before = process.env.GIT_SSH_COMMAND;
  process.env.GIT_SSH_COMMAND = join(bin, "ssh");
  t.after(() => {
    if (before === undefined) delete process.env.GIT_SSH_COMMAND;
    else process.env.GIT_SSH_COMMAND = before;
  });
  const dir = repo();
  git(dir, "remote", "add", "origin", "ssh://example.invalid/acme/clinic.git");
  return { dir, pid: () => Number(readFileSync(join(bin, "pid"), "utf8")) };
}

test("a fetch stopped at its time limit leaves no transport process behind", async (t) => {
  const hanging = hangingTransport(t);
  assert.equal(await fetch(hanging.dir, "main", { limitMs: 1000 }), false);
  assert.equal(await gone(hanging.pid()), true);
});

test("a push stopped at its time limit leaves no transport process behind", async (t) => {
  const hanging = hangingTransport(t);
  await assert.rejects(push(hanging.dir, "main", 1000), { message: "git push was stopped after 1 seconds" });
  assert.equal(await gone(hanging.pid()), true);
});

test("every git call gets LC_ALL=C, whatever the person's locale, so git's messages are in one language", (t) => {
  const was = process.env.LC_ALL;
  t.after(() => {
    if (was === undefined) delete process.env.LC_ALL;
    else process.env.LC_ALL = was;
  });
  process.env.LC_ALL = "de_DE.UTF-8";
  assert.equal(gitEnv().LC_ALL, "C");
});
