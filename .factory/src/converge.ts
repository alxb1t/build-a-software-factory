import type { Where } from "./branch.ts";
import type { Finding } from "./findings.ts";
import { fix, type FixVerdict } from "./fix.ts";
import { logPath, readEvents, type Log } from "./log.ts";
import type { Outcome } from "./next.ts";
import { CONVERGE, review, type Earlier } from "./review.ts";
import { restore } from "./restore.ts";
import type { RunOptions } from "./run.ts";

export type Row = { round: number; id: string; class: Finding["class"]; where: string; what: string; verdict: string; note: string };

const ORDER = ["fixed", "rejected", "needs-decision", "open", "noted"];

type Finished = { round: number; findings: Finding[]; verdicts: FixVerdict[] };
type Prior = { before?: string; head?: string; rounds: Finished[] };

export async function converge(o: RunOptions, log: Log, call: { model?: string; at: Where }, mark: Record<string, unknown>): Promise<Outcome> {
  const prior = priorStart(logPath(o.cwd, o.issue));
  const before = prior.before ?? await o.git.head(o.cwd);
  log("station.started", { station: CONVERGE, ...mark, attempt: 1, model: call.model, before });
  const head = await o.git.head(o.cwd);
  const vouched = prior.head ?? before;
  if (prior.before !== undefined && head !== vouched) {
    await restore(o.git, o.cwd, call.at.branch, vouched);
    log("converge.dropped", { dropped: head, head: vouched });
  }
  const outcome = await rounds(o, log, call.at, prior.rounds);
  log("station.finished", { station: CONVERGE, status: outcome.status, why: outcome.why, data: outcome.data, ...mark, attempt: 1 });
  return outcome;
}

function priorStart(path: string): Prior {
  let prior: Prior = { rounds: [] };
  const open = new Map<number, { findings: Finding[]; mustFix: number; verdicts?: FixVerdict[] }>();
  for (const e of readEvents(path)) {
    if (e.station === CONVERGE && e.event === "station.finished" && e.status === "done") {
      prior = { rounds: [] };
      open.clear();
    } else if (e.station === CONVERGE && e.event === "station.started") {
      if (prior.before === undefined && typeof e.before === "string") prior = { before: e.before, head: e.before, rounds: [] };
    } else if (prior.before !== undefined && typeof e.round === "number") {
      if (e.event === "converge.reviewed") open.set(e.round, { findings: [], mustFix: Number(e.mustFix) });
      if (e.event === "finding") open.get(e.round)?.findings.push({ id: String(e.id), class: e.class as Finding["class"], where: String(e.where), what: String(e.what), shows: "", ran: false });
      if (e.event === "converge.fixed" && open.has(e.round)) {
        open.get(e.round)!.verdicts = e.verdicts as FixVerdict[];
        if (typeof e.head === "string") prior.head = e.head;
      }
    }
  }
  for (let round = 1; open.has(round); round++) {
    const { findings, mustFix, verdicts } = open.get(round)!;
    if (mustFix > 0 && verdicts === undefined) break;
    prior.rounds.push({ round, findings, verdicts: verdicts ?? [] });
  }
  return prior;
}

async function rounds(o: RunOptions, log: Log, at: Where, finished: Finished[]): Promise<Outcome> {
  const rows: Row[] = [];
  const earlier: Earlier[] = [];
  let round = 0;
  const record = (findings: Finding[], verdicts: FixVerdict[]): boolean => {
    for (const f of findings) {
      const v = f.class === "must-fix" ? verdicts.find((x) => x.id === f.id) ?? { id: f.id, verdict: "open" as const, note: "" } : undefined;
      earlier.push(v ? { round, finding: f, verdict: v } : { round, finding: f });
      rows.push({ round, id: f.id, class: f.class, where: f.where, what: f.what, verdict: v?.verdict ?? "noted", note: v?.note ?? "" });
    }
    return findings.every((f) => f.class !== "must-fix");
  };
  let clean = false;
  for (const f of finished.filter((r) => r.round <= o.profile.converge.rounds)) {
    round = f.round;
    clean = record(f.findings, f.verdicts);
    if (clean) break;
  }
  while (!clean && round < o.profile.converge.rounds) {
    round++;
    const result = await review(o, log, { at, round, earlier: [...earlier] });
    if ("failed" in result) return { station: CONVERGE, status: "halt", why: result.failed, data: { needs: "fix the cause, then fx resume" } };
    const mustFix = result.findings.filter((f) => f.class === "must-fix");
    clean = record(result.findings, mustFix.length === 0 ? [] : await fix(o, log, { at, round, findings: mustFix }));
  }
  return { station: CONVERGE, status: "done", why: summary(round, rows), data: { findings: rows } };
}

function summary(round: number, rows: Row[]): string {
  const counts = ORDER.map((v) => [rows.filter((r) => r.verdict === v).length, v] as const).filter(([n]) => n > 0);
  return `${round} round${round === 1 ? "" : "s"}: ${counts.length === 0 ? "no findings" : counts.map(([n, v]) => `${n} ${v}`).join(", ")}`;
}
