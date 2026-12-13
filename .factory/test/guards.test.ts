import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { workPath } from "../src/order.ts";
import { writeWork } from "../src/work.ts";
import { fakeGhOnPath } from "./fake-gh.ts";
import { scratch } from "./scratch.ts";

fakeGhOnPath();

const root = fileURLToPath(new URL("..", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}

test("every station file is at most 40 lines", () => {
  const long = files(join(root, "stations"))
    .map((f) => [f, readFileSync(f, "utf8").trimEnd().split("\n").length] as const)
    .filter(([, n]) => n > 40);
  assert.deepEqual(long, []);
});

test("no source file names the repository the factory was built in", () => {
  // The factory is copied into other repositories; what differs between them lives in the profile.
  const named = files(join(root, "src")).filter((f) => /conciera/i.test(readFileSync(f, "utf8")));
  assert.deepEqual(named, []);
});

test("no test file but scratch.ts makes a temporary folder itself, so every one is removed when its process ends", () => {
  const own = files(join(root, "test"))
    .filter((f) => !f.endsWith(join("test", "scratch.ts")))
    .filter((f) => /\bmkdtemp|\btmpdir\s*\(/.test(readFileSync(f, "utf8")));
  assert.deepEqual(own, []);
});

test("the factory runs from a copy in a folder whose name has a space", () => {
  const dir = join(scratch("fx-space-"), "a folder with space");
  cpSync(root, join(dir, ".factory"), { recursive: true });
  const target = scratch("fx-target-");
  execFileSync("git", ["init", "-q", "-b", "dev"], { cwd: target });
  execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "first"], { cwd: target });
  const fx = join(dir, ".factory", "fx.ts");
  const env = { ...process.env, FX_PROFILE: join(dir, ".factory", "test", "fixtures", "profile.json") };
  writeWork(workPath(target, "1"), { title: "T", brief: "", phases: [{ id: "1", title: "A", detail: "", proof: "test" }] });
  const next = spawnSync(process.execPath, [fx, "next", "1", "--line", "bugfix", "--cwd", target], { encoding: "utf8", env });
  assert.equal(next.status, 0, next.stderr);
  assert.equal(next.stdout.trim(), "station fx-build phase=1 model=sonnet");
  const run = spawnSync(process.execPath, [fx, "run", "1", "--line", "bugfix", "--stub", "--cwd", target], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
});

test("fx-build's and fx-simplify's prose is written, not a stub", () => {
  for (const name of ["fx-build", "fx-simplify"]) {
    const text = readFileSync(join(root, "stations", `${name}.md`), "utf8");
    assert.ok(!/stub/i.test(text), name);
    assert.match(text, /## How you finish/, name);
  }
});
