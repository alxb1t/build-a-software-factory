// The GitHub port: what the script asks of an issue, through the gh command.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type PullRequest = { number: number; url: string };

export type GitHub = {
  issue(cwd: string, number: number, repo?: string): Promise<{ title: string; body: string }>;
  pullRequestOf(cwd: string, branch: string, repo?: string): Promise<PullRequest | undefined>;
  openPullRequest(cwd: string, pr: { base: string; head: string; title: string; body: string }, repo?: string): Promise<PullRequest>;
  updatePullRequest(cwd: string, number: number, pr: { title: string; body: string }, repo?: string): Promise<void>;
  postComment(cwd: string, issue: number, body: string, repo?: string): Promise<number>;
  updateComment(cwd: string, id: number, body: string, repo?: string): Promise<void>;
};

function gh(cwd: string, label: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("gh", args, { cwd, encoding: "utf8", maxBuffer: 1024 ** 2 * 64 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const printed = [stderr.trim(), stdout.trim()].filter((part) => part !== "").join("\n");
      reject(new Error(`${label} failed: ${printed || error.message}`));
    });
  });
}

function parsed(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function withBodyFile<T>(body: string, act: (file: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "fx-body-"));
  try {
    const file = join(folder, "body.md");
    await writeFile(file, body);
    return await act(file);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const api = (cwd: string, repo: string | undefined, path: string, ...args: string[]) =>
  gh(cwd, `gh api ${path}`, ["api", `repos/${repo ?? "{owner}/{repo}"}/${path}`, ...args]);

const named = (repo: string | undefined) => (repo === undefined ? [] : ["-R", repo]);

export const realGitHub: GitHub = {
  issue: async (cwd, number, repo) => {
    const found = parsed(await gh(cwd, `gh issue view ${number}`, ["issue", "view", String(number), ...named(repo), "--json", "title,body"]));
    if (typeof found?.title !== "string" || typeof found.body !== "string") throw new Error(`gh issue view ${number}: the answer is not a title and body`);
    return { title: found.title, body: found.body };
  },
  pullRequestOf: async (cwd, branch, repo) => {
    const answer = await gh(cwd, "gh pr list", ["pr", "list", ...named(repo), "--head", branch, "--state", "open", "--json", "number,url"]);
    const found = parsed(answer);
    if (!Array.isArray(found)) throw new Error(`gh pr list: the answer is not a list: ${answer.trim()}`);
    return found[0] && { number: found[0].number, url: found[0].url };
  },
  openPullRequest: (cwd, { base, head, title, body }, repo) =>
    withBodyFile(body, async (file) => {
      const answer = await gh(cwd, "gh pr create", ["pr", "create", ...named(repo), "--base", base, "--head", head, "--title", title, "--body-file", file]);
      const found = answer.match(/https?:\/\/\S+\/pull\/(\d+)/);
      if (!found) throw new Error(`gh pr create: no pull request url in the answer: ${answer.trim()}`);
      return { number: Number(found[1]), url: found[0] };
    }),
  updatePullRequest: (cwd, number, { title, body }, repo) =>
    withBodyFile(body, async (file) => {
      await api(cwd, repo, `pulls/${number}`, "-X", "PATCH", "-f", `title=${title}`, "-F", `body=@${file}`);
    }),
  postComment: (cwd, issue, body, repo) =>
    withBodyFile(body, async (file) => {
      const path = `issues/${issue}/comments`;
      const answer = await api(cwd, repo, path, "-X", "POST", "-F", `body=@${file}`);
      const id = parsed(answer)?.id;
      if (typeof id !== "number") throw new Error(`gh api ${path}: no comment id in the answer: ${answer.trim()}`);
      return id;
    }),
  updateComment: (cwd, id, body, repo) =>
    withBodyFile(body, async (file) => {
      await api(cwd, repo, `issues/comments/${id}`, "-X", "PATCH", "-F", `body=@${file}`);
    }),
};
