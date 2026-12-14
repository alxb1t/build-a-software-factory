import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProfile, parseProfile } from "../src/profile.ts";
import { tasksOf } from "../src/change.ts";
import { scratch } from "./scratch.ts";

const valid = {
  name: "factory",
  defaultBranch: "dev",
  gate: { phase: ["node --test"], whole: ["node --test"] },
  models: { "fx-build": "sonnet" },
  merge: "none",
  commit: { attribution: false },
};

test("a valid profile parses", () => {
  const p = parseProfile(valid);
  assert.equal(p.name, "factory");
  assert.equal(p.models["fx-build"], "sonnet");
  assert.equal(p.merge, "none");
});

test("only name, defaultBranch and gate are required; the rest has defaults", () => {
  const p = parseProfile({ name: "x", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } });
  assert.deepEqual(p.models, {});
  assert.equal(p.merge, "none");
  assert.deepEqual(p.commit, { attribution: false });
});

for (const key of ["name", "defaultBranch", "gate"]) {
  test(`a missing ${key} is an error that names it`, () => {
    const p: Record<string, unknown> = { ...valid };
    delete p[key];
    assert.throws(() => parseProfile(p), new RegExp(`missing.*${key}`));
  });
}

test("an unknown key is an error that names it", () => {
  assert.throws(() => parseProfile({ ...valid, colour: "red" }), /unknown.*colour/);
});

test("a target may name more tiers than phase and whole", () => {
  const p = parseProfile({ ...valid, gate: { ...valid.gate, secrets: ["gitleaks detect"] } });
  assert.deepEqual(Object.keys(p.gate), ["phase", "whole", "secrets"]);
  assert.deepEqual(p.gate.secrets, ["gitleaks detect"]);
});

test("a tier name is a plain name, as it goes into a path", () => {
  assert.throws(() => parseProfile({ ...valid, gate: { ...valid.gate, "../x": ["true"] } }), /gate tier/);
});

test("a gate with no phase or no whole is an error that names it", () => {
  for (const tier of ["phase", "whole"]) {
    const gate: Record<string, string[]> = { ...valid.gate };
    delete gate[tier];
    assert.throws(() => parseProfile({ ...valid, gate }), new RegExp(`missing.*gate\\.${tier}`), tier);
  }
});

test("a tier is a non-empty list of non-empty command strings", () => {
  for (const bad of [[], "make", null, [1], ["true", 2], [""], ["true", ""], {}]) {
    assert.throws(() => parseProfile({ ...valid, gate: { ...valid.gate, whole: bad } }), /gate\.whole/, JSON.stringify(bad));
    assert.throws(() => parseProfile({ ...valid, gate: { ...valid.gate, extra: bad } }), /gate\.extra/, JSON.stringify(bad));
  }
});

test("gateStepTimeoutMinutes is a positive number of at most 120 and defaults to 10", () => {
  assert.equal(parseProfile(valid).gateStepTimeoutMinutes, 10);
  assert.equal(parseProfile({ ...valid, gateStepTimeoutMinutes: 0.5 }).gateStepTimeoutMinutes, 0.5);
  assert.equal(parseProfile({ ...valid, gateStepTimeoutMinutes: 120 }).gateStepTimeoutMinutes, 120);
  for (const bad of [0, -1, "5", null, Infinity, NaN, 121]) {
    assert.throws(() => parseProfile({ ...valid, gateStepTimeoutMinutes: bad }), /gateStepTimeoutMinutes/, String(bad));
  }
});

test("a bad merge is an error", () => {
  assert.throws(() => parseProfile({ ...valid, merge: "sometimes" }), /merge.*none, person, auto/);
});

test("gate lists must be lists of strings", () => {
  assert.throws(() => parseProfile({ ...valid, gate: { phase: "make", whole: [] } }), /gate\.phase/);
});

test("loadProfile reads and checks a profile file", () => {
  const dir = scratch("fx-profile-");
  writeFileSync(join(dir, "p.json"), JSON.stringify(valid));
  assert.equal(loadProfile(join(dir, "p.json")).name, "factory");
});

test("the shipped profile is valid", () => {
  assert.doesNotThrow(() => loadProfile(fileURLToPath(new URL("../profile.json", import.meta.url))));
});

test("stationTimeoutMinutes is a positive number and defaults to 30", () => {
  assert.equal(parseProfile(valid).stationTimeoutMinutes, 30);
  assert.equal(parseProfile({ ...valid, stationTimeoutMinutes: 0.5 }).stationTimeoutMinutes, 0.5);
  assert.equal(parseProfile({ ...valid, stationTimeoutMinutes: 1440 }).stationTimeoutMinutes, 1440);
  for (const bad of [0, -1, "5", null, Infinity, 1441, 40000]) {
    assert.throws(() => parseProfile({ ...valid, stationTimeoutMinutes: bad }), /stationTimeoutMinutes/, String(bad));
  }
});

test("null is a wrong type like any other", () => {
  for (const key of ["models", "commit", "merge"]) {
    assert.throws(() => parseProfile({ ...valid, [key]: null }), new RegExp(key), key);
  }
  assert.throws(() => parseProfile({ ...valid, commit: { attribution: null } }), /attribution/);
});

test("a missing or broken profile file is an error that names the file", () => {
  const dir = scratch("fx-profile-");
  writeFileSync(join(dir, "broken.json"), "{ nope");
  assert.throws(() => loadProfile(join(dir, "missing.json")), (e: Error) => e.message.includes(join(dir, "missing.json")));
  assert.throws(() => loadProfile(join(dir, "broken.json")), (e: Error) => e.message.includes(join(dir, "broken.json")));
});

test("every error from loading a profile names its path, schema errors included", () => {
  const path = join(scratch("fx-profile-"), "profile.json");
  for (const text of ["{ nope", JSON.stringify({ ...valid, merge: "sometimes" }), JSON.stringify({ ...valid, stationTimeoutMinutes: 9999 })]) {
    writeFileSync(path, text);
    assert.throws(() => loadProfile(path), (e: Error) => e.message.startsWith(`profile ${path}: `) && !e.message.includes("profile: "));
  }
  assert.throws(() => loadProfile(`${path}.missing`), (e: Error) => e.message.includes(`${path}.missing`));
});

test("branchPrefix is fx/ by default, or a non-empty string", () => {
  assert.equal(parseProfile(valid).branchPrefix, "fx/");
  assert.equal(parseProfile({ ...valid, branchPrefix: "bot/" }).branchPrefix, "bot/");
  for (const bad of ["", 3]) assert.throws(() => parseProfile({ ...valid, branchPrefix: bad }), /branchPrefix/);
});

test("tools allow reading, editing and the shell, and deny a push and gh, by default", () => {
  assert.deepEqual(parseProfile(valid).tools, {
    allow: ["Read", "Glob", "Grep", "Edit", "Write", "Bash"],
    deny: ["Bash(git push:*)", "Bash(gh:*)"],
  });
});

test("tools.allow and tools.deny each replace their default", () => {
  assert.deepEqual(parseProfile({ ...valid, tools: { allow: ["Read"] } }).tools, { allow: ["Read"], deny: ["Bash(git push:*)", "Bash(gh:*)"] });
  assert.deepEqual(parseProfile({ ...valid, tools: { deny: [] } }).tools.deny, []);
});

test("tools must be lists of names, allow not empty, and no other key", () => {
  for (const tools of [[], { allow: [] }, { allow: "Read" }, { deny: [""] }, { deny: [3] }, { ask: ["Bash"] }]) {
    assert.throws(() => parseProfile({ ...valid, tools }), /tools/, JSON.stringify(tools));
  }
});

test("attempts is 2 by default, or a whole number from 1 to 5", () => {
  assert.equal(parseProfile(valid).attempts, 2);
  assert.equal(parseProfile({ ...valid, attempts: 5 }).attempts, 5);
  for (const bad of [0, 6, 1.5, "2"]) assert.throws(() => parseProfile({ ...valid, attempts: bad }), /attempts/, String(bad));
});

test("comments are forbidden by default, with the default allow list; a profile's allow is added to it", () => {
  const p = parseProfile({ name: "x", defaultBranch: "main", gate: { phase: ["true"], whole: ["true"] } });
  assert.equal(p.comments.forbid, true);
  assert.ok(p.comments.allow.includes("eslint-disable"));
  const q = parseProfile({ ...valid, comments: { forbid: false, allow: ["keep:"] } });
  assert.equal(q.comments.forbid, false);
  assert.deepEqual(q.comments.allow, [...p.comments.allow, "keep:"]);
});

test("a bad comments key is an error that names it", () => {
  assert.throws(() => parseProfile({ ...valid, comments: { forbid: "yes" } }), /comments\.forbid/);
  assert.throws(() => parseProfile({ ...valid, comments: { allow: "x" } }), /comments\.allow/);
  assert.throws(() => parseProfile({ ...valid, comments: { allow: [""] } }), /comments\.allow/);
  assert.throws(() => parseProfile({ ...valid, comments: { deny: [] } }), /unknown key: comments\.deny/);
  assert.throws(() => parseProfile({ ...valid, comments: [] }), /comments must be an object/);
});

test("a test key names the test files by a pattern and a command with {files}; it has no default", () => {
  assert.equal(parseProfile(valid).test, undefined);
  assert.deepEqual(parseProfile({ ...valid, test: { files: "\\.test\\.ts$", command: "node --test {files}" } }).test, { files: "\\.test\\.ts$", command: "node --test {files}" });
});

test("a bad test key is an error that names it", () => {
  assert.throws(() => parseProfile({ ...valid, test: { files: "(", command: "x {files}" } }), /test\.files/);
  assert.throws(() => parseProfile({ ...valid, test: { files: "", command: "x {files}" } }), /test\.files/);
  assert.throws(() => parseProfile({ ...valid, test: { files: "x", command: "node --test" } }), /test\.command.*\{files\}/);
  assert.throws(() => parseProfile({ ...valid, test: { files: "x" } }), /test\.command/);
  assert.throws(() => parseProfile({ ...valid, test: { files: "x", command: "x {files}", extra: 1 } }), /unknown key: test\.extra/);
});

test("the factory's own profile, the tests' fixture, names its test files and runs them with node --test", () => {
  const own = loadProfile(fileURLToPath(new URL("fixtures/profile.json", import.meta.url)));
  assert.deepEqual(own.test, { files: "^\\.factory/test/.*\\.test\\.ts$", command: "node --test {files}" });
  assert.ok(new RegExp(own.test!.files).test(".factory/test/proof.test.ts"));
  assert.ok(!new RegExp(own.test!.files).test(".factory/src/proof.ts"));
});

test("rules is a list of non-empty strings, empty by default", () => {
  assert.deepEqual(parseProfile(valid).rules, []);
  assert.deepEqual(parseProfile({ ...valid, rules: ["keep it small"] }).rules, ["keep it small"]);
  for (const bad of ["x", [""], [1], null, {}]) assert.throws(() => parseProfile({ ...valid, rules: bad }), /rules/, JSON.stringify(bad));
});

test("converge.rounds is a whole number from 1 to 3 and defaults to 2", () => {
  assert.deepEqual(parseProfile(valid).converge, { rounds: 2 });
  assert.deepEqual(parseProfile({ ...valid, converge: {} }).converge, { rounds: 2 });
  for (const rounds of [1, 3]) assert.deepEqual(parseProfile({ ...valid, converge: { rounds } }).converge, { rounds });
  for (const rounds of [0, 4, 1.5, "2", null]) assert.throws(() => parseProfile({ ...valid, converge: { rounds } }), /converge\.rounds/, String(rounds));
  for (const bad of [null, [], 2]) assert.throws(() => parseProfile({ ...valid, converge: bad }), /converge/, JSON.stringify(bad));
  assert.throws(() => parseProfile({ ...valid, converge: { turns: 1 } }), /unknown key: converge\.turns/);
});

test("spec.dir is openspec/changes by default, and spec.validate is left out unless given", () => {
  assert.deepEqual(parseProfile(valid).spec, { dir: "openspec/changes" });
  assert.deepEqual(parseProfile({ ...valid, spec: {} }).spec, { dir: "openspec/changes" });
  assert.deepEqual(parseProfile({ ...valid, spec: { dir: "docs/changes", validate: "openspec validate {change}" } }).spec, { dir: "docs/changes", validate: "openspec validate {change}" });
});

test("a bad spec key is an error that names it", () => {
  for (const dir of ["", "/abs", "..", "../x", "a/../b", 3, null]) {
    assert.throws(() => parseProfile({ ...valid, spec: { dir } }), /spec\.dir/, JSON.stringify(dir));
  }
  for (const validate of ["", "openspec validate", 3, null]) {
    assert.throws(() => parseProfile({ ...valid, spec: { validate } }), /spec\.validate/, JSON.stringify(validate));
  }
  assert.throws(() => parseProfile({ ...valid, spec: { extra: 1 } }), /unknown key: spec\.extra/);
  for (const spec of [null, [], "openspec"]) assert.throws(() => parseProfile({ ...valid, spec }), /spec must be an object/);
});

test("spec.dir is kept in the form git reports paths, so that the checks can compare them", () => {
  for (const dir of ["openspec/changes/", "./openspec/changes", "./openspec//changes//"]) {
    assert.equal(parseProfile({ ...valid, spec: { dir } }).spec.dir, "openspec/changes", dir);
  }
});

test("with spec.dir the repository's root, the change's paths carry no leading ./", () => {
  assert.equal(tasksOf(parseProfile({ ...valid, spec: { dir: "./" } }).spec.dir, "x"), "x/tasks.md");
});

test("evidence is a list of titled commands, and is left out unless given", () => {
  assert.equal(parseProfile(valid).evidence, undefined);
  const evidence = [{ title: "Change impact", command: "npm --prefix metrics run impact" }, { title: "Size", command: "du -sh ." }];
  assert.deepEqual(parseProfile({ ...valid, evidence }).evidence, evidence);
  assert.deepEqual(parseProfile({ ...valid, evidence: [] }).evidence, []);
});

test("a bad evidence entry is an error that names the key and the entry's position", () => {
  const good = { title: "a", command: "true" };
  for (const key of ["title", "command"]) {
    for (const bad of [undefined, "", 3, null, "x\ny", "x\ry"]) {
      assert.throws(() => parseProfile({ ...valid, evidence: [good, { title: "b", command: "true", [key]: bad }] }), new RegExp(`evidence entry 2: ${key} `), `${key} ${JSON.stringify(bad)}`);
    }
  }
  for (const bad of ["true", null, []]) assert.throws(() => parseProfile({ ...valid, evidence: [good, bad] }), /evidence entry 2 must be an object/, JSON.stringify(bad));
  assert.throws(() => parseProfile({ ...valid, evidence: [{ ...good, when: "x" }] }), /evidence entry 1: unknown key: when/);
  assert.throws(() => parseProfile({ ...valid, evidence: [good, { title: "a", command: "false" }] }), /evidence entry 2: title .*unique/);
});

test("evidence is a list of at most 5 entries", () => {
  const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `t${i}`, command: "true" }));
  assert.equal(parseProfile({ ...valid, evidence: entries(5) }).evidence!.length, 5);
  for (const bad of [entries(6), {}, "true", null]) assert.throws(() => parseProfile({ ...valid, evidence: bad }), /evidence must be a list of at most 5/, JSON.stringify(bad));
});

test("issues names the repository of the issues as owner/name, and is absent by default", () => {
  assert.equal(parseProfile(valid).issues, undefined);
  assert.equal(parseProfile({ ...valid, issues: "acme/clinic" }).issues, "acme/clinic");
  for (const bad of ["acme", "acme/clinic/x", "https://github.com/acme/clinic", "/clinic", "acme/", "", 7, ["acme/clinic"]]) {
    assert.throws(() => parseProfile({ ...valid, issues: bad }), /^Error: profile: issues must be a repository as owner\/name/, JSON.stringify(bad));
  }
});
