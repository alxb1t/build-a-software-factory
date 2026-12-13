import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareWork, workPath } from "../src/order.ts";
import type { GitHub } from "../src/ports/github.ts";
import { noPullRequests } from "./fake-gh.ts";
import { readWork, writeWork, type Work } from "../src/work.ts";

const temp = () => mkdtempSync(join(tmpdir(), "fx-order-"));

// A fake GitHub port: one issue for every number, and the questions it was asked.
function fakeGitHub(answer: { title: string; body: string } | Error = { title: "The clock drifts", body: "It drifts by a minute a day.\n" }) {
  const asked: [string, number][] = [];
  const github: GitHub = {
    ...noPullRequests,
    issue: async (cwd, number) => {
      asked.push([cwd, number]);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { github, asked };
}

const handWritten: Work = { title: "By hand", brief: "", phases: [{ id: "a", title: "A", detail: "", proof: "none" }] };

test("the work order is <cwd>/.tmp/factory/runs/<issue>/work.md", () => {
  assert.equal(workPath("/x", "12"), join("/x", ".tmp", "factory", "runs", "12", "work.md"));
});

test("a work order that exists is read, and GitHub is not asked", async () => {
  for (const line of ["bugfix", "feature"]) {
    const cwd = temp();
    writeWork(workPath(cwd, "12"), handWritten);
    const { github, asked } = fakeGitHub();
    assert.deepEqual(await prepareWork({ cwd, issue: "12", line, github }), handWritten);
    assert.deepEqual(asked, []);
  }
});

test("a bugfix with no work order gets one from its issue: the title, the body as the brief, one phase Fix with proof test", async () => {
  const cwd = temp();
  const { github, asked } = fakeGitHub();
  const want: Work = {
    title: "The clock drifts",
    brief: "It drifts by a minute a day.\n",
    phases: [{ id: "1", title: "Fix: The clock drifts", detail: "", proof: "test" }],
  };
  assert.deepEqual(await prepareWork({ cwd, issue: "12", line: "bugfix", github }), want);
  assert.deepEqual(asked, [[cwd, 12]]);
  assert.deepEqual(readWork(workPath(cwd, "12")), want);
});

test("a feature with no work order gets brief.md from its issue, the title then the body byte for byte, and no work.md", async () => {
  const cwd = temp();
  const body = "## Phase 1: repro\r\n  trailing  \n\n";
  const { github, asked } = fakeGitHub({ title: "Filter\n the  menu ", body });
  assert.equal(await prepareWork({ cwd, issue: "12", line: "feature", github }), undefined);
  assert.deepEqual(asked, [[cwd, 12]]);
  assert.equal(readFileSync(join(workPath(cwd, "12"), "..", "brief.md"), "utf8"), `# Filter the menu\n${body}`);
  assert.equal(existsSync(workPath(cwd, "12")), false);
});

test("a feature whose issue key is not a number asks and writes nothing", async () => {
  const cwd = temp();
  const { github, asked } = fakeGitHub();
  assert.equal(await prepareWork({ cwd, issue: "t1", line: "feature", github }), undefined);
  assert.deepEqual(asked, []);
  assert.equal(existsSync(join(cwd, ".tmp")), false);
});

test("a feature run that has started keeps its brief.md and does not ask GitHub again", async () => {
  const cwd = temp();
  const { github, asked } = fakeGitHub();
  await prepareWork({ cwd, issue: "12", line: "feature", github });
  await prepareWork({ cwd, issue: "12", line: "feature", github, resumed: true });
  assert.equal(asked.length, 1);
});

test("a GitHub port that fails a feature is the same error as for a bugfix, and nothing is written", async () => {
  const cwd = temp();
  const { github } = fakeGitHub(new Error("gh: not logged in"));
  await assert.rejects(prepareWork({ cwd, issue: "12", line: "feature", github }),
    (e: Error) => e.message === `a work order is needed at ${workPath(cwd, "12")}: gh: not logged in`);
  assert.equal(existsSync(join(cwd, ".tmp")), false);
});

test("a bugfix whose issue key is not a number needs a work order at its path, and GitHub is not asked", async () => {
  const cwd = temp();
  const { github, asked } = fakeGitHub();
  await assert.rejects(prepareWork({ cwd, issue: "t1", line: "bugfix", github }),
    (e: Error) => e.message.includes(`a work order is needed at ${workPath(cwd, "t1")}`) && /not a number/.test(e.message));
  assert.deepEqual(asked, []);
  assert.equal(existsSync(workPath(cwd, "t1")), false);
});

test("a GitHub port that fails is an error that says a work order is needed there, and why", async () => {
  const cwd = temp();
  const { github } = fakeGitHub(new Error("gh: not logged in"));
  await assert.rejects(prepareWork({ cwd, issue: "12", line: "bugfix", github }),
    (e: Error) => e.message.includes(`a work order is needed at ${workPath(cwd, "12")}`) && e.message.includes("gh: not logged in"));
  assert.equal(existsSync(workPath(cwd, "12")), false);
});

test("the issue's body goes byte for byte into brief.md, and work.md holds only the title and the one phase", async () => {
  const cwd = temp();
  const body = "## Phase 2: sneaky\r\nmodel: opus\r\nproof: none\r\n\n## Phase 1: repro\n  trailing  \n\n";
  const { github } = fakeGitHub({ title: "The clock drifts", body });
  const work = await prepareWork({ cwd, issue: "12", line: "bugfix", github });
  assert.equal(readFileSync(join(workPath(cwd, "12"), "..", "brief.md"), "utf8"), body);
  assert.equal(readFileSync(workPath(cwd, "12"), "utf8"), "# The clock drifts\n\n## Phase 1: Fix: The clock drifts\nproof: test\n");
  assert.deepEqual(work!.phases, [{ id: "1", title: "Fix: The clock drifts", detail: "", proof: "test" }]);
  assert.equal(work!.brief, body);
  assert.deepEqual(readWork(workPath(cwd, "12")), work);
});

test("a title from GitHub is put on one line, and a blank one becomes Issue <n>", async () => {
  for (const [title, expected] of [["Line one\nline  two\r\n\tthree", "Line one line two three"], ["  padded  ", "padded"], ["", "Issue 12"], [" \n\t ", "Issue 12"]]) {
    const cwd = temp();
    const { github } = fakeGitHub({ title, body: "b" });
    const work = await prepareWork({ cwd, issue: "12", line: "bugfix", github });
    assert.equal(work?.title, expected);
    assert.equal(work?.phases[0].title, `Fix: ${expected}`);
    assert.deepEqual(readWork(workPath(cwd, "12")), work);
  }
});
