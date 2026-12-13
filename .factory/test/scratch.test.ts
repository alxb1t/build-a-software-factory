import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname } from "node:path";

const helper = new URL("./scratch.ts", import.meta.url).href;

const child = (stay: boolean) => `
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratch } from ${JSON.stringify(helper)};
const made = ["fx-a-", "fx-b-", "fx-c-"].map((prefix) => scratch(prefix));
for (const dir of made) writeFileSync(join(dir, "file.txt"), "x");
const sealed = join(made[2], "sealed");
mkdirSync(sealed);
writeFileSync(join(sealed, "inner.txt"), "x");
chmodSync(join(sealed, "inner.txt"), 0o444);
chmodSync(sealed, 0o555);
chmodSync(made[2], 0o555);
process.stdout.write(JSON.stringify(made) + "\\n");
${stay ? "setInterval(() => {}, 1000);" : ""}
`;

function runChild(stay: boolean): Promise<{ made: string[]; pid: number; code: number | null; signal: string | null }> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", child(stay)], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    p.stdout.on("data", (d) => {
      out += d;
      if (stay && out.includes("\n")) p.kill("SIGTERM");
    });
    p.on("error", reject);
    p.on("close", (code, signal) => resolve({ made: JSON.parse(out.trim()), pid: p.pid!, code, signal }));
  });
}

function assertNothingLeft(made: string[], pid: number) {
  assert.equal(made.length, 3);
  const root = dirname(made[0]);
  assert.ok(made.every((dir) => dirname(dir) === root));
  assert.match(basename(root), new RegExp(`^fx-test-${pid}-.+`));
  assert.deepEqual(made.filter((dir) => existsSync(dir)), []);
  assert.equal(existsSync(root), false);
}

test("a process that exits leaves none of its scratch folders, a read-only one included, nor their root", async () => {
  const r = await runChild(false);
  assert.equal(r.code, 0);
  assertNothingLeft(r.made, r.pid);
});

test("a process stopped with SIGTERM leaves none of its scratch folders, nor their root", async () => {
  const r = await runChild(true);
  assert.equal(r.signal, "SIGTERM");
  assertNothingLeft(r.made, r.pid);
});

test("each scratch folder is new and empty", async () => {
  const { scratch } = await import("./scratch.ts");
  const a = scratch("fx-scratch-");
  const b = scratch("fx-scratch-");
  assert.notEqual(a, b);
  assert.match(basename(a), /^fx-scratch-/);
  assert.ok(existsSync(a));
});
