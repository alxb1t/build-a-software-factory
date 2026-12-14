import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exec, spawnAndCollect } from "../src/ports/exec.ts";
import { scratch } from "./scratch.ts";

const temp = () => realpathSync(scratch("fx-exec-"));
const run = (command: string, timeoutSeconds = 30, cwd = temp()) => exec({ command, cwd, timeoutSeconds });

test("exec returns the exit code, the output and the seconds", async () => {
  const ok = await run("echo hello");
  assert.deepEqual({ exitCode: ok.exitCode, output: ok.output }, { exitCode: 0, output: "hello\n" });
  assert.equal(typeof ok.seconds, "number");
  assert.equal((await run("exit 3")).exitCode, 3);
});

test("exec runs the command through sh, in cwd", async () => {
  const dir = temp();
  assert.equal((await run("pwd; echo $0 | wc -c", 30, dir)).output.split("\n")[0], dir);
  assert.equal((await run("echo a && echo b | tr b c")).output, "a\nc\n");
});

test("stdout and stderr are merged into the output in order", async () => {
  const r = await run("echo one; echo two >&2; echo three; echo four >&2");
  assert.equal(r.output, "one\ntwo\nthree\nfour\n");
});

test("a command that does not exist is exit code 127", async () => {
  const r = await run("no-such-command-fx");
  assert.equal(r.exitCode, 127);
  assert.match(r.output, /no-such-command-fx/);
});

test("a timeout kills the whole group, including a child that started a sleep, and returns 124 at once", async () => {
  const r = await run("echo before; sleep 28.5; echo after", 1);
  assert.equal(r.exitCode, 124);
  assert.ok(r.seconds >= 1 && r.seconds < 5, `took ${r.seconds}s`);
  assert.equal(r.output, "before\n");
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(spawnSync("pgrep", ["-f", "sleep 28.5"]).status, 1, "the sleep is gone");
});

test("a step that leaves a background process is exit 0 at once, and the process is killed", async () => {
  const r = await run("sleep 29.7 & echo started", 5);
  assert.equal(r.exitCode, 0);
  assert.equal(r.output, "started\n");
  assert.ok(r.seconds < 3, `took ${r.seconds}s`);
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(spawnSync("pgrep", ["-f", "sleep 29.7"]).status, 1, "the sleep is gone");
});

test("with an outputFile every byte goes to the file and only the last 64 KB comes back", async () => {
  const dir = temp();
  const outputFile = join(dir, "out.log");
  const r = await exec({ command: "head -c 5000000 /dev/zero | tr '\\0' x", cwd: dir, timeoutSeconds: 30, outputFile });
  assert.equal(r.exitCode, 0);
  assert.equal(statSync(outputFile).size, 5000000);
  assert.ok(r.output.length <= 65536 && r.output.length > 60000, `${r.output.length} bytes came back`);
});

test("a multi-byte character split across two chunks is written unchanged", async () => {
  const dir = temp();
  const outputFile = join(dir, "out.log");
  const text = "a" + "€".repeat(300000);
  // The first write ends inside a character, the second comes later.
  const script = `const b = Buffer.from(${JSON.stringify(text)}); process.stdout.write(b.subarray(0, 3)); setTimeout(() => process.stdout.write(b.subarray(3)), 100);`;
  const r = await exec({ command: `node -e '${script}'`, cwd: dir, timeoutSeconds: 30, outputFile });
  assert.equal(r.exitCode, 0);
  assert.ok(readFileSync(outputFile).equals(Buffer.from(text)));
  assert.equal(r.output.at(-1), "€");
});

test("keepBytes says how much of the end of the output is kept", async () => {
  const r = await exec({ command: "head -c 200000 /dev/zero | tr '\\0' x", cwd: temp(), timeoutSeconds: 30, keepBytes: 100000 });
  assert.equal(r.output.length, 100000);
});

test("a node --test started through exec inside a test run still fails when its test fails", async () => {
  const dir = temp();
  writeFileSync(join(dir, "red.test.mjs"), "import { test } from 'node:test';\ntest('red', () => { throw new Error('red'); });\n");
  const r = await run("node --test red.test.mjs", 30, dir);
  assert.notEqual(r.exitCode, 0, r.output);
});

test("with apart the output is standard output only and errors is standard error only", async () => {
  const dir = temp();
  const r = await exec({ command: "echo one; echo two >&2; echo three; echo four >&2; exit 3", cwd: dir, timeoutSeconds: 30, apart: true });
  assert.deepEqual({ exitCode: r.exitCode, output: r.output, errors: r.errors }, { exitCode: 3, output: "one\nthree\n", errors: "two\nfour\n" });
});

test("with apart each stream keeps its own last keepBytes, and the outputFile gets every byte of both", async () => {
  const dir = temp();
  const outputFile = join(dir, "out.log");
  const command = "head -c 200000 /dev/zero | tr '\\0' x; head -c 150000 /dev/zero | tr '\\0' y >&2";
  const r = await exec({ command, cwd: dir, timeoutSeconds: 30, outputFile, keepBytes: 100000, apart: true });
  assert.equal(r.output, "x".repeat(100000));
  assert.equal(r.errors, "y".repeat(100000));
  assert.equal(statSync(outputFile).size, 350000);
});

test("with apart a timeout returns what each stream had written", async () => {
  const r = await exec({ command: "echo out; echo err >&2; sleep 27.3", cwd: temp(), timeoutSeconds: 1, apart: true });
  assert.deepEqual({ exitCode: r.exitCode, output: r.output, errors: r.errors }, { exitCode: 124, output: "out\n", errors: "err\n" });
});

test("each line of standard output is given as it arrives, split on newlines across chunks, a last line without one at the end", async () => {
  const lines: string[] = [];
  const script = "printf 'one\\ntw'; sleep 0.2; printf 'o\\n\\nthr'; sleep 0.2; printf 'ee\\nfour'";
  const r = await spawnAndCollect("sh", ["-c", script], temp(), 30, undefined, undefined, undefined, undefined, (line) => lines.push(line));
  assert.deepEqual(lines, ["one", "two", "", "three", "four"]);
  assert.equal(r.stdout, "one\ntwo\n\nthree\nfour");
});
