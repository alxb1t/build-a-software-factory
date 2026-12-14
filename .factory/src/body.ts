import { checksFor } from "./accept.ts";
import type { Spec } from "./change.ts";
import type { EvidenceResult } from "./evidence.ts";
import { fit, whole, type Part } from "./fit.ts";
import type { Event } from "./log.ts";
import { PHASED } from "./next.ts";
import type { Profile } from "./profile.ts";
import { forked, type Repos } from "./repos.ts";
import { CONVERGE } from "./review.ts";
import type { Settled } from "./settled.ts";
import type { Work } from "./work.ts";

export type Described = { title: string; body: string };

export function describe(o: { issue: string; events: Event[]; work: Work; profile: Profile; spec?: Spec; plan?: Settled; evidence?: EvidenceResult[]; repos?: Repos }): Described {
  const parts = [
    whole(/^\d+$/.test(o.issue) ? link(o.issue, o.profile, o.repos) : ""),
    whole(section("The spec", o.spec ? [`\`${o.spec.folder}/\``, "", ...o.spec.phases.map((p) => `- Phase ${p.id}, ${p.title}: ${p.ticked ? "ticked" : "not ticked"}`)] : [])),
    whole(section("Decisions", o.plan ? decisions(o.plan) : [])),
    whole(section("What it does", whatItDoes(o.events, o.work))),
    whole(section("How it was checked", howChecked(o.events, o.work, o.profile))),
    whole(section("Review", review(o.events))),
    whole(section("The gate", gate(o.events))),
    ...(o.evidence ?? []).map((e): Part => "text" in e
      ? { head: `## ${e.title}\n\n`, text: e.text, tail: "", cut: 1 }
      : whole(`## ${e.title}\n\nNot available: ${e.why}.`)),
    run(o.events),
  ];
  const title = !o.spec && o.work.phases.length === 1 ? o.work.phases[0].title : o.work.title;
  return { title, body: fit(parts) };
}

function link(issue: string, profile: Profile, repos?: Repos): string {
  return forked(repos) ? `Refs ${repos!.issues}#${issue}` : `${profile.pr.link} #${issue}`;
}

function decisions(plan: Settled): string[] {
  return [
    ...table(["Point", "Decision", "By"], plan.decisions.map((d) => [d.point, d.answer, d.by])),
    "",
    `${plan.rounds} round${plan.rounds === 1 ? "" : "s"} of questions`,
  ];
}

function section(heading: string, lines: string[]): string {
  return lines.length === 0 ? "" : [`## ${heading}`, "", ...lines].join("\n");
}

type Built = { phase: string; why: string; checked?: Event };

function built(events: Event[], work: Work): Built[] {
  const found = new Map<string, Built>();
  const checked = new Map<string, Event>();
  for (const e of events) {
    if (e.station !== PHASED || typeof e.phase !== "string") continue;
    if (e.event === "station.checked" && e.ok === true) checked.set(e.phase, e);
    if (e.event === "station.finished" && e.status === "done") {
      found.delete(e.phase);
      found.set(e.phase, { phase: e.phase, why: typeof e.why === "string" ? e.why : "", checked: checked.get(e.phase) });
    }
  }
  const order = work.phases.map((p) => p.id);
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return [...found.values()].sort((a, b) => rank(a.phase) - rank(b.phase));
}

const unchanged = (b: Built): boolean => b.checked?.noChange === true;

function whatItDoes(events: Event[], work: Work): string[] {
  return built(events, work).filter((b) => b.why !== "" && !unchanged(b)).map((b) => `- ${oneLine(b.why)}`);
}

function howChecked(events: Event[], work: Work, profile: Profile): string[] {
  const found = built(events, work);
  const phases = found.filter((b) => !unchanged(b));
  const lines: string[] = [];
  for (const b of found) {
    if (unchanged(b)) {
      lines.push(`- Phase ${b.phase}: nothing to change: ${oneLine(b.why)}`);
      continue;
    }
    const proof = b.checked?.proof as { files?: unknown; exitCode?: unknown } | undefined;
    if (!proof || !Array.isArray(proof.files)) continue;
    lines.push(`- Phase ${b.phase}: ${proof.files.join(", ")}, red without the change (exit ${proof.exitCode}), green with it`);
  }
  const passed = phases.map((b) => {
    if (!b.checked) return [];
    const skipped = Array.isArray(b.checked.skipped) ? b.checked.skipped : [];
    const phase = work.phases.find((p) => p.id === b.phase);
    return checksFor(PHASED, profile, phase).map((c) => c.name).filter((name) => !skipped.includes(name));
  });
  const every = passed.length === 0 ? [] : passed.reduce((all, names) => all.filter((n) => names.includes(n)));
  if (every.length > 0) lines.push(`- Every phase passed: ${every.join(", ")}`);
  return lines;
}

type Row = { round: unknown; id: unknown; class: unknown; what: unknown; verdict: unknown };

function review(events: Event[]): string[] {
  const finished = events.filter((e) => e.event === "station.finished" && e.station === CONVERGE).at(-1);
  if (!finished) return [];
  const lines = typeof finished.why === "string" && finished.why !== "" ? [oneLine(finished.why)] : [];
  const data = finished.data as { findings?: unknown } | undefined;
  const rows = Array.isArray(data?.findings) ? (data.findings as Row[]) : [];
  if (rows.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(...table(["Round", "Id", "Class", "What", "Verdict"], rows.map((r) => [r.round, r.id, r.class, r.what, r.verdict])));
  }
  return lines;
}

function gate(events: Event[]): string[] {
  const whole = (e: Event, name: string) => e.event === name && e.tier === "whole";
  const end = events.findLastIndex((e) => whole(e, "gate.finished"));
  if (end < 0) return [];
  const start = events.slice(0, end).findLastIndex((e) => whole(e, "gate.started"));
  if (start < 0) return [];
  const head = String(events[start].head ?? "").slice(0, 7);
  const steps = events.slice(start + 1, end).filter((e) => whole(e, "gate.step"));
  return [
    `Head \`${head}\`, ${events[end].clean === true ? "clean" : "not clean"}.`,
    "",
    ...table(["Step", "Status", "Seconds"], steps.map((s) => [`\`${s.step}\``, s.status, Number(s.seconds).toFixed(1)])),
  ];
}

type Process = { station: string; part: string; model: string; seconds: number; cost?: number };

export function processes(events: Event[]): Process[] {
  const started = new Map<string, { model?: string; rejected: Set<unknown> }>();
  const found: Process[] = [];
  const add = (e: Event, part: string, model: unknown) => {
    found.push({
      station: String(e.station), part, model: typeof model === "string" ? model : "", seconds: Number(e.seconds),
      ...(typeof e.costUsd === "number" ? { cost: e.costUsd } : {}),
    });
  };
  for (const e of events) {
    const key = `${e.station}|${e.phase ?? ""}`;
    if (e.event === "station.started") started.set(key, { model: e.model as string | undefined, rejected: new Set() });
    if (e.event === "step.finished" && typeof e.seconds === "number") add(e, `${e.step} ${e.round}`, e.model);
    if (e.event === "station.rejected" && typeof e.seconds === "number") {
      add(e, String(e.phase ?? ""), started.get(key)?.model);
      started.get(key)?.rejected.add(e.attempt);
    }
    if (e.event === "station.finished" && typeof e.seconds === "number" && !started.get(key)?.rejected.has(e.attempt)) {
      add(e, String(e.phase ?? ""), started.get(key)?.model);
    }
  }
  return found;
}

export function totalCost(found: Process[]): number {
  return found.reduce((sum, p) => sum + (p.cost ?? 0), 0);
}

function run(events: Event[]): Part {
  const found = processes(events);
  if (found.length === 0) return whole("");
  const seconds = Math.round(found.reduce((sum, p) => sum + p.seconds, 0));
  const without = found.filter((p) => p.cost === undefined).length;
  return {
    head: "## The run\n\n",
    text: table(["Station", "Phase or step", "Model", "Seconds", "Cost"],
      found.map((p) => [p.station, p.part, p.model, Math.round(p.seconds), p.cost === undefined ? "-" : dollars(p.cost)])).join("\n"),
    tail: `\n\nTotal: ${found.length} model process${found.length === 1 ? "" : "es"}, ${seconds} seconds, ${dollars(totalCost(found))}${without > 0 ? ` (${without} without a cost)` : ""}.`,
    cut: 2,
  };
}

export function table(head: string[], rows: unknown[][]): string[] {
  const line = (cells: unknown[]) => `| ${cells.map((c) => cell(c)).join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)];
}

function cell(value: unknown): string {
  return oneLine(value === undefined || value === null ? "" : String(value)).replaceAll("|", "\\|");
}

export function oneLine(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

export function dollars(n: number): string {
  return `$${n.toFixed(2)}`;
}
