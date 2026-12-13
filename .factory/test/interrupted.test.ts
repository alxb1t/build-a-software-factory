import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { logPath, readEvents } from "../src/log.ts";
import { workPath } from "../src/order.ts";
import { writeWork } from "../src/work.ts";
import { pullRequestGh, withOrigin } from "./fake-gh.ts";

delete process.env.FX_PROFILE;

const FACTORY = fileURLToPath(new URL("..", import.meta.url));
const FAKE_CLAUDE = `#!/bin/sh
prompt=$(cat)
path=$(printf '%s' "$prompt" | grep -o '[^\`]*\\.outcome\\.json' | head -1)
station=$(basename "$path" .outcome.json)
if [ "$station" = fx-build ]; then
  echo "export const n$$ = 1;" >> lib.mjs
  [ -e lib.test.mjs ] || echo "import './lib.mjs';" > lib.test.mjs
  git add -A
  git commit -qm Build
fi
findings=$(printf '%s' "$prompt" | grep -o '[^\`]*findings-[0-9]*\\.json' | head -1)
[ -z "$findings" ] || echo '[]' > "$findings"
echo "{\\"station\\": \\"$station\\", \\"status\\": \\"done\\"}" > "$path"
echo '{"type": "result"}'
`;

function target() {
  const dir = mkdtempSync(join(tmpdir(), "fx-interrupted-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  writeFileSync(join(dir, ".gitignore"), ".tmp\n");
  for (const name of ["src", "stations", "fx.ts", "package.json"]) cpSync(join(FACTORY, name), join(dir, ".factory", name), { recursive: true });
  const side = mkdtempSync(join(tmpdir(), "fx-interrupted-side-"));
  const slow = `: {files}; if [ -e '${side}/fast' ]; then [ -e '${side}/ran' ] && exit 0; touch '${side}/ran'; exit 1; fi; echo $$ > '${side}/pid'; exec sleep 60`;
  writeFileSync(join(dir, ".factory", "profile.json"), JSON.stringify({
    name: "t", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] }, attempts: 1,
    test: { files: "\\.test\\.mjs$", command: slow },
  }));
  git("add", "-A");
  git("commit", "-qm", "first");
  writeWork(workPath(dir, "5"), { title: "T", brief: "", phases: [{ id: "1", title: "P", detail: "", proof: "test" }] });
  const bin = join(side, "claude.sh");
  writeFileSync(bin, FAKE_CLAUDE);
  chmodSync(bin, 0o755);
  const fx = (...args: string[]) => spawnSync(process.execPath, [join(dir, ".factory", "fx.ts"), ...args, "--cwd", dir], { encoding: "utf8", env: { ...process.env, FX_CLAUDE_BIN: bin } });
  return { dir, side, git, fx, bin };
}

async function killDuringProof(t: ReturnType<typeof target>) {
  const child = spawn(process.execPath, [join(t.dir, ".factory", "fx.ts"), "run", "5", "--line", "bugfix", "--cwd", t.dir], { stdio: "ignore", env: { ...process.env, FX_CLAUDE_BIN: t.bin } });
  const exited = new Promise((resolve) => child.on("exit", resolve));
  for (let i = 0; i < 300 && !existsSync(join(t.side, "pid")); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(existsSync(join(t.side, "pid")), "the proof's test command started");
  child.kill("SIGKILL");
  await exited;
  process.kill(Number(readFileSync(join(t.side, "pid"), "utf8")), "SIGKILL");
}

test("a proof killed in the middle is put back by the next run, which logs it and goes on", async (tc) => {
  pullRequestGh(tc);
  const t = target();
  withOrigin(t.dir);
  await killDuringProof(t);
  assert.notEqual(t.git("status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "", "the tree was left changed");
  const status = t.fx("status", "5");
  assert.match(status.stdout, /an interrupted proof left the tree changed: fx run puts it back/);

  writeFileSync(join(t.side, "fast"), "");
  const head = t.git("rev-parse", "HEAD");
  const r = t.fx("run", "5", "--line", "bugfix");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const restored = readEvents(logPath(t.dir, "5")).find((e) => e.event === "tree.restored");
  assert.equal(restored?.sha, head);
  assert.equal(existsSync(join(t.dir, ".tmp", "factory", "runs", "5", "restore.json")), false);
  assert.equal(t.git("status", "--porcelain", "--", ".", ":(exclude).tmp/factory"), "");
});

test("fx resume and fx station put an interrupted proof's tree back before anything else", () => {
  for (const [command, first] of [[["resume", "5"], ["--stub-halt", "fx-converge"]], [["station", "fx-release", "5", "--stub"], ["--stub"]]]) {
    const t = target();
    t.fx("run", "5", "--line", "bugfix", ...first);
    writeFileSync(join(t.dir, "kept.txt"), "kept\n");
    t.git("add", "kept.txt");
    t.git("commit", "-qm", "Add kept");
    t.git("rm", "-q", "kept.txt");
    mkdirSync(join(t.dir, ".tmp", "factory", "runs", "5"), { recursive: true });
    writeFileSync(join(t.dir, ".tmp", "factory", "runs", "5", "restore.json"), JSON.stringify({ branch: "fx/5", sha: t.git("rev-parse", "HEAD"), files: ["kept.txt"] }));
    const r = t.fx(...command);
    assert.notEqual(r.status, 2, `${command[0]}: ${r.stderr}`);
    assert.equal(readFileSync(join(t.dir, "kept.txt"), "utf8"), "kept\n", command[0]);
    assert.ok(readEvents(logPath(t.dir, "5")).some((e) => e.event === "tree.restored"), command[0]);
  }
});

const markerAt = (t: ReturnType<typeof target>) => join(t.dir, ".tmp", "factory", "runs", "5", "restore.json");

function mark(t: ReturnType<typeof target>, marker: object) {
  mkdirSync(join(t.dir, ".tmp", "factory", "runs", "5"), { recursive: true });
  writeFileSync(markerAt(t), JSON.stringify(marker));
}

test("a checkout that moved since the interruption is not touched: a usage error names the marker, and a person's edit and new file stay", () => {
  for (const command of [["run", "5", "--line", "bugfix"], ["resume", "5"], ["station", "fx-release", "5", "--stub"]]) {
    const t = target();
    t.fx("run", "5", "--line", "bugfix", command[0] === "station" ? "--stub" : "--stub-halt", ...(command[0] === "station" ? [] : ["fx-converge"]));
    mark(t, { branch: "fx/5", sha: t.git("rev-parse", "HEAD"), files: [".gitignore"] });
    t.git("switch", "-qc", "mine");
    writeFileSync(join(t.dir, ".gitignore"), ".tmp\nmine\n");
    writeFileSync(join(t.dir, "new.txt"), "new\n");
    const r = t.fx(...command);
    assert.equal(r.status, 2, `${command[0]}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /interrupted proof left a marker but the checkout has moved since/, command[0]);
    assert.ok(r.stderr.includes(markerAt(t)), command[0]);
    assert.equal(readFileSync(join(t.dir, ".gitignore"), "utf8"), ".tmp\nmine\n", command[0]);
    assert.equal(readFileSync(join(t.dir, "new.txt"), "utf8"), "new\n", command[0]);
    assert.equal(t.git("branch", "--show-current"), "mine", command[0]);
    assert.ok(existsSync(markerAt(t)), command[0]);
  }
});

test("a commit a person made on the run's branch after the interruption is not reset away", () => {
  const t = target();
  t.fx("run", "5", "--line", "bugfix", "--stub-halt", "fx-converge");
  mark(t, { branch: "fx/5", sha: t.git("rev-parse", "HEAD"), files: [] });
  writeFileSync(join(t.dir, "mine.txt"), "mine\n");
  t.git("add", "mine.txt");
  t.git("commit", "-qm", "Mine");
  const mine = t.git("rev-parse", "HEAD");
  const r = t.fx("resume", "5");
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(t.git("rev-parse", "HEAD"), mine);
  assert.equal(readFileSync(join(t.dir, "mine.txt"), "utf8"), "mine\n");
  assert.ok(existsSync(markerAt(t)));
});

test("a marker that does not parse or lacks its fields is a usage error naming it, and status says the same", () => {
  for (const text of ["{not json", JSON.stringify({ branch: "fx/5", sha: "abc" }), JSON.stringify({ branch: 5, sha: "abc", files: [] }), "null"]) {
    for (const command of [["run", "5", "--line", "bugfix"], ["resume", "5"], ["station", "fx-release", "5", "--stub"], ["status", "5"]]) {
      const t = target();
      t.fx("run", "5", "--line", "bugfix", command[0] === "station" ? "--stub" : "--stub-halt", ...(command[0] === "station" ? [] : ["fx-converge"]));
      mkdirSync(join(t.dir, ".tmp", "factory", "runs", "5"), { recursive: true });
      writeFileSync(markerAt(t), text);
      const sentence = `the marker of an interrupted proof cannot be used: ${markerAt(t)}: put the tree in order and delete it`;
      const r = t.fx(...command);
      if (command[0] === "status") {
        assert.ok(r.stdout.includes(sentence), r.stdout);
        assert.doesNotMatch(r.stdout, /fx run puts it back/);
      } else {
        assert.equal(r.status, 2, `${command[0]} ${text}: ${r.stdout}${r.stderr}`);
        assert.ok(r.stderr.includes(sentence), `${command[0]}: ${r.stderr}`);
      }
    }
  }
});

test("a run that had ended is not given a second ending after tree.restored", () => {
  for (const first of [["--stub-halt", "fx-converge"], ["--stub"]]) {
    const t = target();
    t.fx("run", "5", "--line", "bugfix", ...first);
    const endings = () => readEvents(logPath(t.dir, "5")).filter((e) => e.event === "halt" || e.event === "run.finished").length;
    assert.equal(endings(), 1);
    mark(t, { branch: "fx/5", sha: t.git("rev-parse", "HEAD"), files: [] });
    t.fx("run", "5", "--line", "bugfix");
    assert.ok(readEvents(logPath(t.dir, "5")).some((e) => e.event === "tree.restored"));
    assert.equal(endings(), 1, first[0]);
  }
});
