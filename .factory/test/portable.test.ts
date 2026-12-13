import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scratch } from "./scratch.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

function runInElsewhereCopy(files: string[], fxProfile?: (dir: string) => string) {
  const dir = join(scratch("fx-portable-"), ".factory");
  cpSync(root, dir, { recursive: true });
  writeFileSync(join(dir, "profile.json"), JSON.stringify({
    name: "elsewhere",
    defaultBranch: "main",
    gate: { phase: ["true"], whole: ["true"] },
    spec: { validate: "true {change}" },
    evidence: [{ title: "Tests", command: "true" }],
  }));
  const env = { ...process.env };
  delete env.FX_PROFILE;
  delete env.NODE_TEST_CONTEXT;
  if (fxProfile) env.FX_PROFILE = fxProfile(dir);
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files.map((f) => join("test", f))], { cwd: dir, encoding: "utf8", env });
  assert.equal(r.status, 0, r.stdout.split("\n").filter((l) => /^not ok|^# (pass|fail)/.test(l.trim())).join("\n"));
}

test("the command-line tests pass in a copy whose shipped profile is another repository's", () => {
  runInElsewhereCopy(["cli.test.ts", "comment.test.ts", "guards.test.ts"]);
});

test("the command-line tests pass when the caller has FX_PROFILE exported", () => {
  runInElsewhereCopy(["gate-cli.test.ts", "interrupted.test.ts"], (dir) => join(dir, "profile.json"));
});
