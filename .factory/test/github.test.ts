import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { realGitHub } from "../src/ports/github.ts";
import { recordingGh } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

const temp = () => scratch("fx-github-");

// A fake `gh` first on PATH: it records its argv and cwd, prints `stdout` and exits with `code`.
function fakeGh(t: { after: (f: () => void) => void }, stdout: string, code = 0): string {
  const bin = temp();
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
require("node:fs").writeFileSync(${JSON.stringify(join(bin, "argv.json"))}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
process.stdout.write(${JSON.stringify(stdout)});
if (${code}) process.stderr.write("no such issue");
process.exit(${code});
`);
  chmodSync(join(bin, "gh"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  t.after(() => { process.env.PATH = path; });
  return bin;
}

test("issue asks gh issue view <number> --json title,body in cwd and returns the title and body", async (t) => {
  const bin = fakeGh(t, JSON.stringify({ title: "The clock drifts", body: "By a minute." }));
  const cwd = temp();
  assert.deepEqual(await realGitHub.issue(cwd, 12), { title: "The clock drifts", body: "By a minute." });
  const { args, cwd: ran } = JSON.parse(readFileSync(join(bin, "argv.json"), "utf8"));
  assert.deepEqual(args, ["issue", "view", "12", "--json", "title,body"]);
  assert.equal(ran, realpathSync(cwd));
});

test("a gh that fails is an error with what gh said", async (t) => {
  fakeGh(t, "", 1);
  await assert.rejects(realGitHub.issue(temp(), 12), /gh issue view 12 failed: no such issue/);
});

test("a gh whose answer is not a title and a body is an error", async (t) => {
  fakeGh(t, JSON.stringify({ title: 3 }));
  await assert.rejects(realGitHub.issue(temp(), 12), /gh issue view 12: .*title and body/);
});

const body = "## What changed\n\n`$(rm -rf /)` \"quoted\"\n@not-a-file\n";
const bodyFile = (args: string[]) => args.find((a) => a.startsWith("body=@"))?.slice(6) ?? args[args.indexOf("--body-file") + 1];

test("pullRequestOf asks for the open pull request whose head is the branch and returns its number and url", async (t) => {
  const calls = recordingGh(t, { stdout: JSON.stringify([{ number: 7, url: "https://github.com/o/r/pull/7" }]) });
  const cwd = temp();
  assert.deepEqual(await realGitHub.pullRequestOf(cwd, "fx/12"), { number: 7, url: "https://github.com/o/r/pull/7" });
  assert.deepEqual(calls()[0].args, ["pr", "list", "--head", "fx/12", "--state", "open", "--json", "number,url"]);
  assert.equal(calls()[0].cwd, realpathSync(cwd));
});

test("pullRequestOf is nothing when no pull request is open for the branch", async (t) => {
  recordingGh(t, { stdout: "[]\n" });
  assert.equal(await realGitHub.pullRequestOf(temp(), "fx/12"), undefined);
});

test("openPullRequest passes the body through a file that is gone afterwards and returns the number and url", async (t) => {
  const calls = recordingGh(t, { stdout: "Creating pull request\nhttps://github.com/o/r/pull/31\n" });
  const made = await realGitHub.openPullRequest(temp(), { base: "dev", head: "fx/12", title: "@the title", body });
  assert.deepEqual(made, { number: 31, url: "https://github.com/o/r/pull/31" });
  const { args, files } = calls()[0];
  assert.deepEqual(args.slice(0, -1), ["pr", "create", "--base", "dev", "--head", "fx/12", "--title", "@the title", "--body-file"]);
  assert.equal(files.body, body);
  assert.equal(existsSync(bodyFile(args)), false);
});

test("openPullRequest whose answer holds no pull request url is an error with the answer", async (t) => {
  recordingGh(t, { stdout: "something else\n" });
  await assert.rejects(realGitHub.openPullRequest(temp(), { base: "dev", head: "fx/12", title: "t", body }), /gh pr create: .*something else/);
});

test("updatePullRequest replaces the title as plain text and the body through a file", async (t) => {
  const calls = recordingGh(t, { stdout: "{}" });
  await realGitHub.updatePullRequest(temp(), 31, { title: "@new", body });
  const { args, files } = calls()[0];
  assert.deepEqual(args.slice(0, -1), ["api", "repos/{owner}/{repo}/pulls/31", "-X", "PATCH", "-f", "title=@new", "-F"]);
  assert.equal(files.body, body);
  assert.equal(existsSync(bodyFile(args)), false);
});

test("postComment posts on the issue through a file and returns the comment's id", async (t) => {
  const calls = recordingGh(t, { stdout: JSON.stringify({ id: 4242 }) });
  assert.equal(await realGitHub.postComment(temp(), 12, body), 4242);
  const { args, files } = calls()[0];
  assert.deepEqual(args.slice(0, -1), ["api", "repos/{owner}/{repo}/issues/12/comments", "-X", "POST", "-F"]);
  assert.equal(files.body, body);
  assert.equal(existsSync(bodyFile(args)), false);
});

test("postComment whose answer holds no id is an error", async (t) => {
  recordingGh(t, { stdout: "{}" });
  await assert.rejects(realGitHub.postComment(temp(), 12, body), /comments: .*no comment id/);
});

test("updateComment replaces the comment's text through a file", async (t) => {
  const calls = recordingGh(t, { stdout: "{}" });
  await realGitHub.updateComment(temp(), 4242, body);
  const { args, files } = calls()[0];
  assert.deepEqual(args.slice(0, -1), ["api", "repos/{owner}/{repo}/issues/comments/4242", "-X", "PATCH", "-F"]);
  assert.equal(files.body, body);
  assert.equal(existsSync(bodyFile(args)), false);
});

test("every pull request and comment act throws with what a failing gh printed on either stream", async (t) => {
  recordingGh(t, { stdout: '{"message":"Validation Failed"}', stderr: "gh: HTTP 422", code: 1 });
  const cwd = temp();
  for (const act of [
    () => realGitHub.pullRequestOf(cwd, "fx/12"),
    () => realGitHub.openPullRequest(cwd, { base: "dev", head: "fx/12", title: "t", body }),
    () => realGitHub.updatePullRequest(cwd, 31, { title: "t", body }),
    () => realGitHub.postComment(cwd, 12, body),
    () => realGitHub.updateComment(cwd, 4242, body),
  ]) {
    await assert.rejects(act(), (e: Error) => e.message.includes("HTTP 422") && e.message.includes("Validation Failed"));
  }
});

test("given a repository, every method names it to gh: -R for issue and pr commands, repos/<owner>/<name>/ for the api", async (t) => {
  const cwd = temp();
  const ask = async (stdout: string, act: () => Promise<unknown>) => {
    const calls = recordingGh(t, { stdout });
    await act();
    return calls()[0].args;
  };
  assert.deepEqual(await ask(JSON.stringify({ title: "T", body: "B" }), () => realGitHub.issue(cwd, 12, "acme/clinic")),
    ["issue", "view", "12", "-R", "acme/clinic", "--json", "title,body"]);
  assert.deepEqual(await ask("[]", () => realGitHub.pullRequestOf(cwd, "fx/12", "me/clinic")),
    ["pr", "list", "-R", "me/clinic", "--head", "fx/12", "--state", "open", "--json", "number,url"]);
  assert.deepEqual((await ask("https://github.com/me/clinic/pull/3\n", () => realGitHub.openPullRequest(cwd, { base: "dev", head: "fx/12", title: "t", body }, "me/clinic"))).slice(0, -1),
    ["pr", "create", "-R", "me/clinic", "--base", "dev", "--head", "fx/12", "--title", "t", "--body-file"]);
  assert.deepEqual((await ask("{}", () => realGitHub.updatePullRequest(cwd, 31, { title: "t", body }, "me/clinic"))).slice(0, 2),
    ["api", "repos/me/clinic/pulls/31"]);
  assert.deepEqual((await ask(JSON.stringify({ id: 1 }), () => realGitHub.postComment(cwd, 12, body, "me/clinic"))).slice(0, 2),
    ["api", "repos/me/clinic/issues/12/comments"]);
  assert.deepEqual((await ask("{}", () => realGitHub.updateComment(cwd, 4242, body, "me/clinic"))).slice(0, 2),
    ["api", "repos/me/clinic/issues/comments/4242"]);
});
