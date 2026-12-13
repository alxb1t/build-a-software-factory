// A fake `gh` put first on PATH for the whole test process, so no test asks the real GitHub.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export function fakeGhOnPath(): void {
  const bin = mkdtempSync(join(tmpdir(), "fx-fake-gh-"));
  writeFileSync(join(bin, "gh"), `#!/bin/sh
echo "{\\"title\\": \\"Issue $3\\", \\"body\\": \\"The body of issue $3.\\"}"
`);
  chmodSync(join(bin, "gh"), 0o755);
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
}

export type GhCall = { args: string[]; cwd: string; files: Record<string, string> };

export function recordingGh(t: { after: (f: () => void) => void }, answer: { stdout?: string; stderr?: string; code?: number } = {}): () => GhCall[] {
  const bin = mkdtempSync(join(tmpdir(), "fx-recording-gh-"));
  const log = join(bin, "calls.jsonl");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const files = {};
args.forEach((arg, i) => {
  if (args[i - 1] === "--body-file") files.body = fs.readFileSync(arg, "utf8");
  if (arg.startsWith("body=@")) files.body = fs.readFileSync(arg.slice(6), "utf8");
});
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd(), files }) + "\\n");
process.stdout.write(${JSON.stringify(answer.stdout ?? "")});
process.stderr.write(${JSON.stringify(answer.stderr ?? "")});
process.exit(${answer.code ?? 0});
`);
  chmodSync(join(bin, "gh"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  t.after(() => { process.env.PATH = path; });
  return () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
}

const notAsked = async (): Promise<never> => { throw new Error("no pull request or comment is expected here"); };
export const noPullRequests = { pullRequestOf: notAsked, openPullRequest: notAsked, updatePullRequest: notAsked, postComment: notAsked, updateComment: notAsked };

export type FakePr = { number: number; url: string; base: string; head: string; title: string; body: string };

export function pullRequestGh(t: { after: (f: () => void) => void }) {
  const bin = mkdtempSync(join(tmpdir(), "fx-pr-gh-"));
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const dir = ${JSON.stringify(bin)};
const args = process.argv.slice(2);
const at = (name) => dir + "/" + name;
const files = {};
args.forEach((arg, i) => {
  if (args[i - 1] === "--body-file") files.body = fs.readFileSync(arg, "utf8");
  if (arg.startsWith("body=@")) files.body = fs.readFileSync(arg.slice(6), "utf8");
});
fs.appendFileSync(at("calls.jsonl"), JSON.stringify({ args, files }) + "\\n");
if (fs.existsSync(at("fail"))) { process.stderr.write("HTTP 502: the server is down\\n"); process.exit(1); }
const prs = fs.existsSync(at("prs.json")) ? JSON.parse(fs.readFileSync(at("prs.json"), "utf8")) : [];
const opt = (name) => args[args.indexOf(name) + 1];
const save = () => fs.writeFileSync(at("prs.json"), JSON.stringify(prs));
if (args[0] === "pr" && args[1] === "list") {
  process.stdout.write(JSON.stringify(prs.filter((p) => p.head === opt("--head")).map(({ number, url }) => ({ number, url }))));
} else if (args[0] === "pr" && args[1] === "create") {
  const number = prs.length + 1;
  const url = "https://github.com/o/r/pull/" + number;
  prs.push({ number, url, base: opt("--base"), head: opt("--head"), title: opt("--title"), body: files.body });
  save();
  process.stdout.write(url + "\\n");
} else if (args[0] === "api" && /pulls\\/\\d+$/.test(args[1])) {
  const pr = prs.find((p) => p.number === Number(args[1].split("/").pop()));
  pr.title = args.find((a) => a.startsWith("title=")).slice(6);
  pr.body = files.body;
  save();
  process.stdout.write("{}");
} else {
  process.stderr.write("the fake gh does not know: " + args.join(" ") + "\\n");
  process.exit(1);
}
`);
  chmodSync(join(bin, "gh"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  t.after(() => { process.env.PATH = path; });
  const read = (name: string) => existsSync(join(bin, name)) ? readFileSync(join(bin, name), "utf8") : "";
  return {
    prs: (): FakePr[] => JSON.parse(read("prs.json") || "[]"),
    calls: (): { args: string[] }[] => read("calls.jsonl").trim().split("\n").filter((l) => l !== "").map((l) => JSON.parse(l)),
    fail: (on: boolean) => on ? writeFileSync(join(bin, "fail"), "") : rmSync(join(bin, "fail"), { force: true }),
  };
}

export function withOrigin(cwd: string): string {
  try {
    execFileSync("git", ["remote", "get-url", "origin"], { cwd, stdio: "ignore" });
    return cwd;
  } catch {}
  const origin = mkdtempSync(join(tmpdir(), "fx-origin-"));
  execFileSync("git", ["init", "-q", "--bare", "-b", "main"], { cwd: origin });
  execFileSync("git", ["remote", "add", "origin", origin], { cwd });
  execFileSync("git", ["push", "-q", "origin", "main"], { cwd });
  return cwd;
}

export const openingPullRequests = {
  ...noPullRequests,
  pullRequestOf: async () => undefined,
  openPullRequest: async () => ({ number: 1, url: "https://github.com/o/r/pull/1" }),
};
