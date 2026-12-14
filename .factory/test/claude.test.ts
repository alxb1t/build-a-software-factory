import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeRunner, stubRunner, type StationJob } from "../src/ports/claude.ts";
import { scratch } from "./scratch.ts";

const temp = () => scratch("fx-claude-");

// A fake `claude`: records its argv and cwd, writes the outcome the prompt asks for, prints `reply`.
function fakeClaude(dir: string, reply: string, exitCode = 0): string {
  const bin = join(dir, "fake-claude.mjs");
  writeFileSync(bin, `#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const prompt = readFileSync(0, "utf8");
writeFileSync(${JSON.stringify(join(dir, "argv.json"))}, JSON.stringify({ args, cwd: process.cwd(), promptBytes: Buffer.byteLength(prompt) }));
writeFileSync(${JSON.stringify(join(dir, "prompt.txt"))}, prompt);
const path = prompt.match(/\`([^\`]+\\.json)\`/)[1];
writeFileSync(path, JSON.stringify({ station: "fx-build", status: "done" }));
process.stdout.write(${JSON.stringify(reply)}, () => process.exit(${exitCode}));
`);
  chmodSync(bin, 0o755);
  return bin;
}

function job(dir: string, over: Partial<StationJob> = {}): StationJob {
  return {
    station: "fx-build",
    prompt: `# fx-build\n\nBuild the change.\n\nWrite the outcome to \`${join(dir, "fx-build.outcome.json")}\`.`,
    model: "sonnet",
    cwd: dir,
    outcomePath: join(dir, "fx-build.outcome.json"),
    tools: { allow: ["Read", "Bash"], deny: ["Bash(git push:*)", "Bash(gh:*)"] },
    ...over,
  };
}

const result = {
  type: "result",
  total_cost_usd: 0.25,
  usage: { input_tokens: 1200, output_tokens: 300 },
  modelUsage: { "claude-sonnet-x": {}, "claude-haiku-y": {} },
};

test("the real runner starts the binary from FX_CLAUDE_BIN with the prompt on its standard input, the model, the permission mode and the tools, in cwd", async () => {
  const dir = temp();
  const run = claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify(result)) });
  await run(job(dir));
  const { args, cwd } = JSON.parse(readFileSync(join(dir, "argv.json"), "utf8"));
  assert.equal(args[0], "-p");
  assert.equal(readFileSync(join(dir, "prompt.txt"), "utf8"), job(dir).prompt, "nothing is added to the prompt");
  assert.deepEqual(args.slice(1), ["--output-format", "stream-json", "--verbose", "--model", "sonnet", "--permission-mode", "acceptEdits",
    "--allowedTools", "Read", "Bash", "--disallowedTools", "Bash(git push:*)", "Bash(gh:*)"]);
  assert.equal(cwd, realpathSync(dir));
  assert.equal(JSON.parse(readFileSync(join(dir, "fx-build.outcome.json"), "utf8")).status, "done");
});

test("the real runner reads cost, tokens and models from one result object", async () => {
  const dir = temp();
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify(result)) })(job(dir));
  assert.equal(r.exitCode, 0);
  assert.equal(typeof r.seconds, "number");
  assert.equal(r.costUsd, 0.25);
  assert.equal(r.tokensIn, 1200);
  assert.equal(r.tokensOut, 300);
  assert.deepEqual(r.models, ["claude-sonnet-x", "claude-haiku-y"]);
});

test("the real runner takes the last result entry of an array", async () => {
  const dir = temp();
  const reply = JSON.stringify([{ type: "system" }, { type: "result", total_cost_usd: 0.1 }, { type: "assistant" }, result]);
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, reply) })(job(dir));
  assert.equal(r.costUsd, 0.25);
});

test("the real runner reports a failing exit and output it cannot read without throwing", async () => {
  const dir = temp();
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, "not json", 7) })(job(dir));
  assert.equal(r.exitCode, 7);
  assert.equal(r.costUsd, undefined);
});

test("the real runner leaves out --model when the profile names none", async () => {
  const dir = temp();
  await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, "{}") })(job(dir, { model: undefined }));
  const { args } = JSON.parse(readFileSync(join(dir, "argv.json"), "utf8"));
  assert.ok(!args.includes("--model"));
});

test("a binary that does not exist is exit code 127, not a crash", async () => {
  const dir = temp();
  const r = await claudeRunner({ FX_CLAUDE_BIN: join(dir, "no-such-claude") })(job(dir));
  assert.equal(r.exitCode, 127);
});

test("the stub runner calls no model and writes a done outcome", async () => {
  const dir = temp();
  const r = await stubRunner()(job(dir));
  assert.equal(r.exitCode, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "fx-build.outcome.json"), "utf8")),
    { station: "fx-build", status: "done", why: "stub" });
});

test("the stub runner can be told to halt at one named station", async () => {
  const dir = temp();
  await stubRunner({ haltAt: "fx-build" })(job(dir));
  assert.equal(JSON.parse(readFileSync(join(dir, "fx-build.outcome.json"), "utf8")).status, "halt");
});

test("the real runner says isError when the result JSON says is_error, or no result could be read", async () => {
  const dir = temp();
  const failed = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify({ ...result, is_error: true })) })(job(dir));
  assert.equal(failed.isError, true);
  const garbled = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, "not json") })(job(dir));
  assert.equal(garbled.isError, true);
  const fine = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify(result)) })(job(dir));
  assert.equal(fine.isError, false);
});

test("the real runner kills a process that outlives the timeout and reports exit code 124", async () => {
  const dir = temp();
  const bin = join(dir, "sleepy.mjs");
  writeFileSync(bin, "#!/usr/bin/env node\nsetTimeout(() => {}, 60000);\n");
  chmodSync(bin, 0o755);
  const r = await claudeRunner({ FX_CLAUDE_BIN: bin }, 1)(job(dir));
  assert.equal(r.exitCode, 124);
  assert.ok(r.seconds >= 1 && r.seconds < 10, `took ${r.seconds}s`);
});

test("a timeout kills the whole process group and returns at once, not when the grandchildren close", async () => {
  const dir = temp();
  const bin = join(dir, "shelly.sh");
  writeFileSync(bin, "#!/bin/sh\nsleep 29.5\necho done\n");
  chmodSync(bin, 0o755);
  const r = await claudeRunner({ FX_CLAUDE_BIN: bin }, 1)(job(dir));
  assert.equal(r.exitCode, 124);
  assert.ok(r.seconds < 5, `took ${r.seconds}s`);
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(spawnSync("pgrep", ["-f", "sleep 29.5"]).status, 1, "the sleep is gone");
});

test("the real runner reports cache reads and writes apart from the plain input tokens", async () => {
  const dir = temp();
  const withCache = { ...result, usage: { ...result.usage, cache_read_input_tokens: 5000, cache_creation_input_tokens: 700 } };
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify(withCache)) })(job(dir));
  assert.equal(r.tokensIn, 1200);
  assert.equal(r.cacheRead, 5000);
  assert.equal(r.cacheWrite, 700);
  const plain = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify(result)) })(job(dir));
  assert.equal("cacheRead" in plain, false);
});

test("the real runner reads the result from the last line when earlier output was longer than the kept tail", async () => {
  const dir = temp();
  const reply = "x".repeat(70000) + "\n" + JSON.stringify(result);
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, reply) })(job(dir));
  assert.equal(r.costUsd, 0.25);
});

test("the real runner reads a result that is longer than 64 KB: a single-line array of 200 KB, or a 70 KB result text", async () => {
  for (const reply of [
    JSON.stringify([{ type: "system", note: "x".repeat(200000) }, result]),
    JSON.stringify({ ...result, result: "y".repeat(70000) }),
  ]) {
    const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(temp(), reply) })(job(temp()));
    assert.equal(r.isError, false);
    assert.equal(r.costUsd, 0.25);
    assert.equal(r.tokensIn, 1200);
    assert.equal(r.tokensOut, 300);
  }
});

test("the real runner leaves out --disallowedTools when nothing is denied", async () => {
  const dir = temp();
  await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, "{}") })(job(dir, { tools: { allow: ["Read"], deny: [] } }));
  const { args } = JSON.parse(readFileSync(join(dir, "argv.json"), "utf8"));
  assert.deepEqual(args.slice(-2), ["--allowedTools", "Read"]);
});

test("a prompt of 300 KB reaches the binary whole, on its standard input, with no prompt in the arguments", async () => {
  const dir = temp();
  const prompt = `${"x".repeat(300 * 1024)}\n\nWrite the outcome to \`${join(dir, "fx-build.outcome.json")}\`.`;
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, JSON.stringify(result)) })(job(dir, { prompt }));
  assert.equal(r.exitCode, 0);
  assert.equal(readFileSync(join(dir, "prompt.txt"), "utf8"), prompt);
  const { args } = JSON.parse(readFileSync(join(dir, "argv.json"), "utf8"));
  assert.ok(args.every((a: string) => a.length < 1000));
});

const tool = (name: string, input: Record<string, unknown>) => ({ type: "tool_use", id: `toolu_${name}`, name, input });

function streamOf(cwd: string): string {
  return [
    { type: "system", subtype: "init", cwd, session_id: "s-1", tools: ["Read", "Bash"] },
    { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Reading the sort." }, tool("Read", { file_path: join(cwd, "app/src/lib/sort.ts") })] } },
    { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_Read", content: "export {}" }] } },
    { type: "assistant", message: { content: [tool("Edit", { file_path: join(cwd, "app/src/lib/sort.ts"), old_string: "a", new_string: "b" }), tool("Write", { file_path: join(cwd, "notes.txt"), content: "x" })] } },
    { type: "assistant", message: { content: [tool("Bash", { command: `npm test -- ${"x".repeat(100)}\necho second`, description: "Run the tests" })] } },
    { type: "assistant", message: { content: [tool("Glob", { pattern: "**/*.ts" }), tool("Grep", { pattern: "sortBy", path: "app" }), tool("TodoWrite", { todos: [] })] } },
    { type: "assistant", message: { content: [{ type: "text", text: "Done." }] } },
    result,
    { type: "system", subtype: "session_state_changed", state: "idle" },
  ].map((line) => JSON.stringify(line)).join("\n") + "\n";
}

test("the real runner reads cost, tokens and models from the last result line of a stream, wherever it stands", async () => {
  const dir = temp();
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, streamOf(realpathSync(dir))) })(job(dir));
  assert.equal(r.isError, false);
  assert.equal(r.costUsd, 0.25);
  assert.equal(r.tokensIn, 1200);
  assert.equal(r.tokensOut, 300);
  assert.deepEqual(r.models, ["claude-sonnet-x", "claude-haiku-y"]);
});

test("a stream with no result line is an error", async () => {
  const dir = temp();
  const reply = streamOf(realpathSync(dir)).split("\n").filter((l) => !l.includes('"type":"result"')).join("\n");
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, reply) })(job(dir));
  assert.equal(r.isError, true);
  assert.equal(r.costUsd, undefined);
});

test("the runner gives one short line for each tool the model uses, as it uses it, a file relative to the checkout", async () => {
  const dir = temp();
  const seen: string[] = [];
  await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, streamOf(realpathSync(dir))) })(job(dir, { onActivity: (text) => seen.push(text) }));
  assert.deepEqual(seen, [
    "Read app/src/lib/sort.ts",
    "Edit app/src/lib/sort.ts",
    "Write notes.txt",
    `Bash npm test -- ${"x".repeat(68)}…`,
    "Glob **/*.ts",
    "Grep sortBy",
    "TodoWrite",
  ]);
});

test("a line of the stream that does not parse or has another shape is skipped, and the result is still read", async () => {
  const dir = temp();
  const reply = [
    "not json",
    "{\"type\": \"assistant\", \"message\": {\"content\": [{\"type\": \"tool_use\", \"name\": ",
    JSON.stringify({ type: "assistant", message: { content: "plain" } }),
    JSON.stringify({ type: "assistant" }),
    JSON.stringify({ type: "assistant", message: { content: [null, { type: "tool_use" }, { type: "tool_use", name: "Read" }, tool("Bash", { command: 7 })] } }),
    "[1, 2]",
    JSON.stringify(tool("Read", { file_path: "a" })),
    JSON.stringify(result),
  ].join("\n");
  const seen: string[] = [];
  const r = await claudeRunner({ FX_CLAUDE_BIN: fakeClaude(dir, reply) })(job(dir, { onActivity: (text) => seen.push(text) }));
  assert.deepEqual(seen, ["Read", "Bash"]);
  assert.equal(r.costUsd, 0.25);
});
