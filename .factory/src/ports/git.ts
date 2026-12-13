// The git port: what the gate, the branch and the checks ask of a checkout.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export type Git = {
  head(cwd: string): Promise<string>;
  topLevel(cwd: string): Promise<string>;
  isClean(cwd: string): Promise<boolean>;
  dirtyPaths(cwd: string): Promise<string[]>;
  currentBranch(cwd: string): Promise<string>;
  switchTo(cwd: string, branch: string, from?: string): Promise<void>;
  fetch(cwd: string, branch: string): Promise<boolean>;
  putOnBranch(cwd: string, branch: string, sha: string): Promise<void>;
  hasRef(cwd: string, ref: string): Promise<boolean>;
  mergeBase(cwd: string, a: string, b: string): Promise<string>;
  isAncestor(cwd: string, a: string, b: string): Promise<boolean>;
  messagesSince(cwd: string, sha: string): Promise<string[]>;
  changes(cwd: string, from: string, to: string): Promise<Change[]>;
  added(cwd: string, from: string, to: string): Promise<Added[]>;
  checkoutFiles(cwd: string, sha: string, paths: string[]): Promise<void>;
  removeFiles(cwd: string, paths: string[]): Promise<void>;
  restoreFiles(cwd: string, paths: string[]): Promise<void>;
  removeUntracked(cwd: string): Promise<void>;
  isPushed(cwd: string, branch: string): Promise<boolean>;
  rebaseOnto(cwd: string, ref: string): Promise<string[]>;
  mergeIn(cwd: string, ref: string): Promise<string[]>;
  abortStopped(cwd: string, branch: string, ref: string): Promise<boolean>;
  push(cwd: string, branch: string): Promise<void>;
  commitFile(cwd: string, path: string, subject: string): Promise<string>;
};

export type Change = { path: string; status: "added" | "modified" | "deleted" };
export type Added = { path: string; line: number; text: string };

const STATUS: Record<string, Change["status"]> = { A: "added", M: "modified", D: "deleted", T: "modified" };

function git(cwd: string, ...args: string[]): Promise<string> {
  return new Promise((done, reject) => {
    const env = { ...process.env, GIT_EDITOR: "true", GIT_TERMINAL_PROMPT: "0" };
    const child = execFile("git", args, { cwd, env, encoding: "utf8", maxBuffer: 1024 ** 3 }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || error.message}`), { code: error.code }));
      else done(stdout);
    });
    child.stdin?.end();
  });
}

/** The full sha of HEAD. */
export async function head(cwd: string): Promise<string> {
  return (await git(cwd, "rev-parse", "HEAD")).trim();
}

/** The top level folder of the repository `cwd` is in. */
export async function topLevel(cwd: string): Promise<string> {
  return (await git(cwd, "rev-parse", "--show-toplevel")).trim();
}

/** No uncommitted change and no untracked file that git does not ignore, the factory's own `.tmp/factory` left out. */
export async function isClean(cwd: string): Promise<boolean> {
  return (await dirtyPaths(cwd)).length === 0;
}

export async function dirtyPaths(cwd: string): Promise<string[]> {
  const out = await git(cwd, "status", "--porcelain", "--untracked-files=normal", "--", ".", ":(exclude).tmp/factory");
  return out.split("\n").filter((line) => line !== "").map((line) => line.slice(3));
}

export async function currentBranch(cwd: string): Promise<string> {
  return (await git(cwd, "branch", "--show-current")).trim();
}

export async function switchTo(cwd: string, branch: string, from?: string): Promise<void> {
  const create = (await hasRef(cwd, `refs/heads/${branch}`)) ? [] : ["--no-track", "-c"];
  await git(cwd, "switch", "-q", ...create, branch, ...(create.length > 0 && from ? [from] : []));
}

export async function fetch(cwd: string, branch: string): Promise<boolean> {
  return git(cwd, "fetch", "-q", "origin", branch).then(() => true, () => false);
}

export async function putOnBranch(cwd: string, branch: string, sha: string): Promise<void> {
  await git(cwd, "checkout", "-qf", "-B", branch, sha, "--");
}

export async function hasRef(cwd: string, ref: string): Promise<boolean> {
  return git(cwd, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`).then(() => true, () => false);
}

export async function mergeBase(cwd: string, a: string, b: string): Promise<string> {
  return (await git(cwd, "merge-base", a, b)).trim();
}

export async function isAncestor(cwd: string, a: string, b: string): Promise<boolean> {
  return git(cwd, "merge-base", "--is-ancestor", a, b).then(() => true, (error: Error & { code?: number }) => {
    if (error.code === 1) return false;
    throw error;
  });
}

export async function messagesSince(cwd: string, sha: string): Promise<string[]> {
  const out = await git(cwd, "log", "--format=%B%x00", `${sha}..HEAD`);
  return out.split("\0").map((m) => m.trim()).filter((m) => m !== "");
}

export async function changes(cwd: string, from: string, to: string): Promise<Change[]> {
  const fields = (await git(cwd, "diff", "--name-status", "--no-renames", "-z", from, to)).split("\0");
  const out: Change[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ path: fields[i + 1], status: STATUS[fields[i]] ?? "modified" });
  return out;
}

export async function added(cwd: string, from: string, to: string): Promise<Added[]> {
  const out: Added[] = [];
  for (const { path } of (await changes(cwd, from, to)).filter((c) => c.status !== "deleted")) {
    const diff = await git(cwd, "diff", "-U0", "--no-color", "--no-ext-diff", "--no-renames", from, to, "--", ...literal([path]));
    let line = 0;
    for (const text of diff.split("\n")) {
      const hunk = text.match(/^@@ -\S+ \+(\d+)/);
      if (hunk) line = Number(hunk[1]);
      else if (line > 0 && text.startsWith("+")) out.push({ path, line: line++, text: text.slice(1) });
    }
  }
  return out;
}

const literal = (paths: string[]) => paths.map((p) => `:(literal)${p}`);

export async function checkoutFiles(cwd: string, sha: string, paths: string[]): Promise<void> {
  if (paths.length > 0) await git(cwd, "checkout", "-q", sha, "--", ...literal(paths));
}

export async function removeFiles(cwd: string, paths: string[]): Promise<void> {
  if (paths.length > 0) await git(cwd, "rm", "-qf", "--", ...literal(paths));
}

export async function restoreFiles(cwd: string, paths: string[]): Promise<void> {
  const inHead: string[] = [];
  const gone: string[] = [];
  for (const path of paths) ((await git(cwd, "cat-file", "-e", `HEAD:${path}`).then(() => true, () => false)) ? inHead : gone).push(path);
  await checkoutFiles(cwd, "HEAD", inHead);
  if (gone.length > 0) await git(cwd, "rm", "-qf", "--ignore-unmatch", "--", ...literal(gone));
}

export async function removeUntracked(cwd: string): Promise<void> {
  await git(cwd, "clean", "-ffdq", "-e", "/.tmp/factory");
}

export async function isPushed(cwd: string, branch: string): Promise<boolean> {
  return hasRef(cwd, `refs/remotes/origin/${branch}`);
}

type Stopped = { command: "rebase" | "merge"; branch: string; onto: string };

async function stopped(cwd: string): Promise<Stopped | undefined> {
  for (const dir of ["rebase-merge", "rebase-apply"]) {
    const read = async (file: string) => readFile(resolve(cwd, (await git(cwd, "rev-parse", "--git-path", `${dir}/${file}`)).trim()), "utf8")
      .then((text) => text.trim(), () => "");
    const branch = (await read("head-name")).replace(/^refs\/heads\//, "");
    if (branch !== "") return { command: "rebase", branch, onto: await read("onto") };
  }
  if (!(await hasRef(cwd, "MERGE_HEAD"))) return undefined;
  return { command: "merge", branch: await currentBranch(cwd), onto: "MERGE_HEAD" };
}

async function undoneOnConflict(cwd: string, command: "rebase" | "merge", ...args: string[]): Promise<string[]> {
  const before = await stopped(cwd);
  try {
    await git(cwd, command, ...args);
    return [];
  } catch (error) {
    if (before || !(await stopped(cwd))) throw error;
    const conflicts = (await git(cwd, "diff", "--name-only", "--diff-filter=U", "-z")).split("\0").filter((p) => p !== "");
    await git(cwd, command, "--abort");
    if (conflicts.length === 0) throw error;
    return conflicts;
  }
}

export async function abortStopped(cwd: string, branch: string, ref: string): Promise<boolean> {
  const found = await stopped(cwd);
  if (!found || found.branch !== branch || !(await isAncestor(cwd, found.onto, ref))) return false;
  await git(cwd, found.command, "--abort");
  return true;
}

export async function rebaseOnto(cwd: string, ref: string): Promise<string[]> {
  return undoneOnConflict(cwd, "rebase", "--no-autostash", "--no-update-refs", "--no-rerere-autoupdate", ref);
}

export async function mergeIn(cwd: string, ref: string): Promise<string[]> {
  return undoneOnConflict(cwd, "merge", "--no-ff", "--no-log", "--no-autostash", "--no-rerere-autoupdate", "-m", `Merge ${ref}`, ref);
}

export async function push(cwd: string, branch: string): Promise<void> {
  await git(cwd, "push", "-q", "-u", "origin", branch);
}

export async function commitFile(cwd: string, path: string, subject: string): Promise<string> {
  await git(cwd, "add", "--", ...literal([path]));
  await git(cwd, "commit", "-q", "-m", subject, "--", ...literal([path]));
  return head(cwd);
}

export const realGit: Git = {
  head, topLevel, isClean, dirtyPaths, currentBranch, switchTo, fetch, putOnBranch, hasRef, mergeBase, isAncestor, messagesSince, changes, added,
  checkoutFiles, removeFiles, restoreFiles, removeUntracked, isPushed, rebaseOnto, mergeIn, abortStopped, push, commitFile,
};
