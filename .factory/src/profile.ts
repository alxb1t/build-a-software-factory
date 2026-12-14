// The profile: everything that differs between target repositories, in one file.
import { readFileSync } from "node:fs";
import { isAbsolute, posix } from "node:path";
import { DEFAULT_ALLOW } from "./comments.ts";

export type Merge = "none" | "person" | "auto";

export type Evidence = { title: string; command: string };

export type PlanSource = { name: string; about: string } & ({ command: string } | { path: string });

export const OWN_SOURCES = ["the issue", "the code"];

export type Profile = {
  name: string;
  defaultBranch: string;
  /** Tier name to its steps, each a shell command. `phase` and `whole` are always there. */
  gate: Record<string, string[]>;
  models: Record<string, string>;
  merge: Merge;
  commit: { attribution: boolean };
  /** A station's process is killed after this long. */
  stationTimeoutMinutes: number;
  /** One gate step is killed after this long. */
  gateStepTimeoutMinutes: number;
  branchPrefix: string;
  tools: { allow: string[]; deny: string[] };
  attempts: number;
  comments: { forbid: boolean; allow: string[] };
  test?: { files: string; command: string };
  rules: string[];
  converge: { rounds: number };
  plan: { rounds: number; sources?: PlanSource[] };
  pr: { link: "Refs" | "Fixes" };
  comment?: boolean;
  issues?: string;
  evidence?: Evidence[];
  spec: { dir: string; validate?: string };
};

const KEYS = ["name", "defaultBranch", "gate", "models", "merge", "commit", "stationTimeoutMinutes", "gateStepTimeoutMinutes", "branchPrefix", "tools", "attempts", "comments", "test", "rules", "converge", "plan", "pr", "comment", "issues", "spec", "evidence"];
const REQUIRED = ["name", "defaultBranch", "gate"];
const MERGES = ["none", "person", "auto"];

export function loadProfile(path: string): Profile {
  try {
    return parseProfile(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    throw new Error(`profile ${path}: ${(error as Error).message.replace(/^profile: /, "")}`);
  }
}

export function parseProfile(raw: unknown): Profile {
  const p = object(raw, "profile");
  for (const key of Object.keys(p)) if (!KEYS.includes(key)) fail(`unknown key: ${key}`);
  for (const key of REQUIRED) if (!(key in p)) fail(`missing key: ${key}`);

  const gate = object(p.gate, "gate");
  for (const tier of ["phase", "whole"]) if (!(tier in gate)) fail(`missing key: gate.${tier}`);
  for (const tier of Object.keys(gate)) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(tier)) fail(`not a gate tier name: ${JSON.stringify(tier)}`);
  }

  const models = object(p.models === undefined ? {} : p.models, "models");
  for (const [station, model] of Object.entries(models)) {
    if (typeof model !== "string") fail(`models.${station} must be a string`);
  }

  const merge = p.merge === undefined ? "none" : p.merge;
  if (!MERGES.includes(merge as string)) fail(`merge must be one of none, person, auto, not ${JSON.stringify(merge)}`);

  const commit = object(p.commit === undefined ? { attribution: false } : p.commit, "commit");
  for (const key of Object.keys(commit)) if (key !== "attribution") fail(`unknown key: commit.${key}`);
  const attribution = commit.attribution === undefined ? false : commit.attribution;
  if (typeof attribution !== "boolean") fail("commit.attribution must be true or false");

  const tools = object(p.tools === undefined ? {} : p.tools, "tools");
  for (const key of Object.keys(tools)) if (key !== "allow" && key !== "deny") fail(`unknown key: tools.${key}`);

  const comments = object(p.comments === undefined ? {} : p.comments, "comments");
  for (const key of Object.keys(comments)) if (key !== "forbid" && key !== "allow") fail(`unknown key: comments.${key}`);
  const forbid = comments.forbid === undefined ? true : comments.forbid;
  if (typeof forbid !== "boolean") fail("comments.forbid must be true or false");

  const attempts = p.attempts === undefined ? 2 : p.attempts;
  if (!Number.isInteger(attempts) || (attempts as number) < 1 || (attempts as number) > 5) fail("attempts must be a whole number from 1 to 5");

  const converge = object(p.converge === undefined ? {} : p.converge, "converge");
  for (const key of Object.keys(converge)) if (key !== "rounds") fail(`unknown key: converge.${key}`);
  const rounds = converge.rounds === undefined ? 2 : converge.rounds;
  if (!Number.isInteger(rounds) || (rounds as number) < 1 || (rounds as number) > 3) fail("converge.rounds must be a whole number from 1 to 3");

  const plan = object(p.plan === undefined ? {} : p.plan, "plan");
  for (const key of Object.keys(plan)) if (key !== "rounds" && key !== "sources") fail(`unknown key: plan.${key}`);
  const planRounds = plan.rounds === undefined ? 3 : plan.rounds;
  if (!Number.isInteger(planRounds) || (planRounds as number) < 1 || (planRounds as number) > 5) fail("plan.rounds must be a whole number from 1 to 5");

  const pr = object(p.pr === undefined ? {} : p.pr, "pr");
  for (const key of Object.keys(pr)) if (key !== "link") fail(`unknown key: pr.${key}`);
  const link = pr.link === undefined ? "Refs" : pr.link;
  if (link !== "Refs" && link !== "Fixes") fail(`pr.link must be Refs or Fixes, not ${JSON.stringify(link)}`);

  if (p.comment !== undefined && typeof p.comment !== "boolean") fail("comment must be true or false");
  if (p.issues !== undefined && (typeof p.issues !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(p.issues))) {
    fail(`issues must be a repository as owner/name, not ${JSON.stringify(p.issues)}`);
  }

  const stationMinutes = minutes(p.stationTimeoutMinutes, 30, 1440, "stationTimeoutMinutes");
  const stepMinutes = minutes(p.gateStepTimeoutMinutes, 10, 120, "gateStepTimeoutMinutes");

  return {
    name: text(p.name, "name"),
    defaultBranch: text(p.defaultBranch, "defaultBranch"),
    gate: Object.fromEntries(Object.entries(gate).map(([tier, steps]) => [tier, commands(steps, `gate.${tier}`)])),
    models: models as Record<string, string>,
    merge: merge as Merge,
    commit: { attribution },
    stationTimeoutMinutes: stationMinutes,
    gateStepTimeoutMinutes: stepMinutes,
    branchPrefix: p.branchPrefix === undefined ? "fx/" : text(p.branchPrefix, "branchPrefix"),
    tools: {
      allow: tools.allow === undefined ? ["Read", "Glob", "Grep", "Edit", "Write", "Bash"] : names(tools.allow, "tools.allow", 1),
      deny: tools.deny === undefined ? ["Bash(git push:*)", "Bash(gh:*)"] : names(tools.deny, "tools.deny", 0),
    },
    attempts: attempts as number,
    rules: p.rules === undefined ? [] : strings(p.rules, "rules"),
    converge: { rounds: rounds as number },
    plan: { rounds: planRounds as number, ...(plan.sources === undefined ? {} : { sources: sourcesKey(plan.sources) }) },
    pr: { link },
    ...(p.comment === undefined ? {} : { comment: p.comment as boolean }),
    ...(p.issues === undefined ? {} : { issues: p.issues as string }),
    spec: specKey(p.spec === undefined ? {} : p.spec),
    ...(p.test === undefined ? {} : { test: testKey(p.test) }),
    ...(p.evidence === undefined ? {} : { evidence: evidenceKey(p.evidence) }),
    comments: { forbid, allow: [...DEFAULT_ALLOW, ...(comments.allow === undefined ? [] : strings(comments.allow, "comments.allow"))] },
  };
}

function object(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string): string {
  if (typeof value !== "string" || value === "") fail(`${name} must be a non-empty string`);
  return value as string;
}

function minutes(value: unknown, fallback: number, max: number, name: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > max) fail(`${name} must be a positive number of at most ${max}`);
  return value;
}

function commands(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((c) => typeof c === "string" && c !== "")) {
    fail(`${name} must be a non-empty list of non-empty commands`);
  }
  return value as string[];
}

function names(value: unknown, name: string, least: number): string[] {
  if (!Array.isArray(value) || value.length < least || !value.every((c) => typeof c === "string" && c !== "")) {
    fail(`${name} must be a list of${least ? " at least one" : ""} non-empty tool names`);
  }
  return value as string[];
}

function testKey(value: unknown): { files: string; command: string } {
  const t = object(value, "test");
  for (const key of Object.keys(t)) if (key !== "files" && key !== "command") fail(`unknown key: test.${key}`);
  const files = text(t.files, "test.files");
  try {
    new RegExp(files);
  } catch {
    fail(`test.files is not a regular expression: ${files}`);
  }
  const command = text(t.command, "test.command");
  if (!command.includes("{files}")) fail("test.command must hold {files}");
  return { files, command };
}

function evidenceKey(value: unknown): Evidence[] {
  if (!Array.isArray(value) || value.length > 5) fail("evidence must be a list of at most 5 entries");
  const titles = new Set<string>();
  return (value as unknown[]).map((entry, i) => {
    const at = `evidence entry ${i + 1}`;
    const e = object(entry, at);
    for (const key of Object.keys(e)) if (key !== "title" && key !== "command") fail(`${at}: unknown key: ${key}`);
    const title = line(e.title, `${at}: title`);
    if (titles.has(title)) fail(`${at}: title must be unique: ${title}`);
    titles.add(title);
    return { title, command: line(e.command, `${at}: command`) };
  });
}

function sourcesKey(value: unknown): PlanSource[] {
  if (!Array.isArray(value)) fail("plan.sources must be a list");
  const seen = new Set<string>();
  return (value as unknown[]).map((entry, i) => {
    const at = `plan.sources entry ${i + 1}`;
    const s = object(entry, at);
    for (const key of Object.keys(s)) if (!["name", "about", "command", "path"].includes(key)) fail(`${at}: unknown key: ${key}`);
    if ((s.command === undefined) === (s.path === undefined)) fail(`${at}: give exactly one of command and path`);
    const name = line(s.name, `${at}: name`);
    if (OWN_SOURCES.includes(name)) fail(`${at}: name must not be the issue or the code`);
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(name)) fail(`${at}: name must be a few plain words: ${name}`);
    if (seen.has(name)) fail(`${at}: name must be unique: ${name}`);
    seen.add(name);
    const about = line(s.about, `${at}: about`);
    if (s.command !== undefined) return { name, about, command: line(s.command, `${at}: command`) };
    const path = line(s.path, `${at}: path`);
    if (isAbsolute(path) || path.split("/").includes("..")) fail(`${at}: path must be a path inside the repository, with no "..": ${path}`);
    return { name, about, path };
  });
}

function line(value: unknown, name: string): string {
  const s = text(value, name);
  if (/[\r\n]/.test(s)) fail(`${name} must be on one line`);
  return s;
}

export const SPEC_DIR = "openspec/changes";

function specKey(value: unknown): Profile["spec"] {
  const s = object(value, "spec");
  for (const key of Object.keys(s)) if (key !== "dir" && key !== "validate") fail(`unknown key: spec.${key}`);
  const dir = s.dir === undefined ? SPEC_DIR : text(s.dir, "spec.dir");
  if (isAbsolute(dir) || dir.split("/").includes("..")) fail(`spec.dir must be a path inside the repository, with no "..": ${dir}`);
  const plain = posix.normalize(dir).replace(/\/$/, "");
  if (s.validate === undefined) return { dir: plain };
  const validate = text(s.validate, "spec.validate");
  if (!validate.includes("{change}")) fail("spec.validate must hold {change}");
  return { dir: plain, validate };
}

function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every((c) => typeof c === "string" && c !== "")) fail(`${name} must be a list of non-empty strings`);
  return value as string[];
}

function fail(message: string): never {
  throw new Error(`profile: ${message}`);
}
