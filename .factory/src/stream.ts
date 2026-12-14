import { dollars, oneLine } from "./body.ts";
import type { Event, Sink } from "./log.ts";
import type { Person } from "./ports/person.ts";

type Style = "" | "dim" | "name" | "good" | "bad" | "warn" | "url";
type Seg = [Style, string];
export type Line = Seg[];

export type Timer = { every(ms: number, tick: () => void): () => void };

export type Screen = { write(text: string): void; timer: Timer; colour: boolean };

export type Stream = Sink & {
  first(issue: string, line: string, goingOn: boolean, removed?: string[]): void;
  say(line: Line): void;
  activity(text: string): void;
  aside(write: () => void): void;
  end(kind: string, text: string, cost: number): void;
  quiet(person: Person): Person;
  stop(): void;
};

const CODES: Record<Exclude<Style, "">, string> = { dim: "2", name: "1;36", good: "32", bad: "31", warn: "33", url: "4" };
const ERASE = "\r\x1b[2K";
const WORDS: Record<string, Style> = {
  done: "good", ok: "good", rejected: "bad", halt: "bad", failed: "bad", red: "bad", "not run": "bad", ask: "warn", wait: "warn", "not available": "warn",
};

export const realTimer: Timer = {
  every(ms, tick) {
    const id = setInterval(tick, ms);
    id.unref();
    return () => clearInterval(id);
  },
};

export const colourOn = (terminal: boolean, env: Record<string, string | undefined>): boolean => terminal && env.NO_COLOR === undefined;

export function clockText(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function duration(seconds: number): string {
  const s = Math.round(seconds);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export const word = (w: string): Seg => [WORDS[w] ?? "", w];
const plain = (...parts: (string | Seg)[]): Line => parts.map((p) => (typeof p === "string" ? ["", p] : p));
const detail = (...parts: (string | Seg)[]): Line => parts.map((p) => (typeof p === "string" ? ["dim", p] : p));
const count = (n: unknown, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const length = (list: unknown) => (Array.isArray(list) ? list.length : 0);
const model = (m: unknown) => (typeof m === "string" && m !== "" ? ` (${m})` : "");
const again = (attempt: unknown) => (typeof attempt === "number" && attempt > 1 ? `, attempt ${attempt}` : "");
const step = (e: Event) => `  ${e.step}, round ${e.round}`;

function took(e: Event): string {
  const parts = [typeof e.seconds === "number" ? `in ${duration(e.seconds)}` : "", typeof e.costUsd === "number" ? dollars(e.costUsd) : ""].filter(Boolean);
  return parts.length === 0 ? "" : ` ${parts.join(", ")}`;
}

export const named = (station: unknown, phase?: unknown): Seg => ["name", `${station}${phase === undefined ? "" : ` ${phase}`}`];

export function linesOf(e: Event): Line[] {
  const label = named(e.station, e.phase);
  const why = typeof e.why === "string" && e.why !== "" ? `: ${oneLine(e.why)}` : "";
  switch (e.event) {
    case "run.started":
      return [plain(`branch ${e.branch} from ${String(e.base).slice(0, 7)}${e.fetched === false ? ", default branch not fetched" : ""}`)];
    case "work.read":
      return [plain(`work order: ${count(length(e.phases), "phase")}`)];
    case "station.started":
      return [plain(label, ` started${model(e.model)}${again(e.attempt)}`)];
    case "gate.step": {
      const status = e.status === "not-run" ? "not run" : String(e.status);
      return [detail(`  gate ${e.tier}: `, word(status), `${status === "not run" ? "" : ` ${Number(e.seconds).toFixed(1)}s`}  ${e.step}`)];
    }
    case "station.checked":
      return [e.ok === true ? detail("  checks ", word("ok")) : detail("  checks ", word("failed"), `: ${(Array.isArray(e.failed) ? e.failed : []).map((f) => f.check).join(", ")}`)];
    case "station.rejected":
      return [plain(label, " ", word("rejected"), ` on attempt ${e.attempt}: ${String(e.why).replaceAll("\n", "; ")}`)];
    case "phase.ticked":
      return [detail(`  phase ${e.phase} ticked`)];
    case "cut.accepted":
      return [detail(`  change ${e.change}, ${count(e.phases, "phase")}`)];
    case "plan.asked":
      return [detail(`  round ${e.round}: ${count(e.questions, "question")}`)];
    case "plan.answered":
      return [detail(`  ${count(length(e.answers), "answer")}`)];
    case "plan.settled":
      return [detail(`  settled: ${count(e.decisions, "decision")} in ${count(e.rounds, "round")}`)];
    case "step.started":
      return [detail(`${step(e)} started${model(e.model)}${again(e.attempt)}`)];
    case "step.finished":
      return [e.ok === false ? detail(`${step(e)} `, word("failed"), `${took(e)}${why}`) : detail(`${step(e)} finished${took(e)}`)];
    case "converge.reviewed":
      return [detail(`  round ${e.round}: ${e.mustFix} must-fix, ${e.canWait} can-wait`)];
    case "evidence.ran":
      return [e.ok === true
        ? detail(`  evidence ${e.title}: `, word("ok"), ` ${Number(e.seconds).toFixed(1)}s`)
        : detail(`  evidence ${e.title}: `, word("not available"), ` (${e.why})`)];
    case "release.pushed":
      return [detail(`  pushed ${e.branch}`)];
    case "release.pr":
      return [detail(`  pull request ${e.opened ? "opened" : "updated"}: `, ["url", String(e.url)])];
    case "station.finished":
      return [plain(label, " ", word(String(e.status)), `${took(e)}${why}`)];
    default:
      return [];
  }
}

export function render(line: Line, colour: boolean): string {
  return line.map(([style, text]) => (colour && style !== "" && text !== "" ? `\x1b[${CODES[style]}m${text}\x1b[0m` : text)).join("");
}

function endLine(kind: string, text: string, seconds: number, cost: number): Line {
  const spent = `${duration(seconds)}, ${dollars(cost)}`;
  return kind === "done" ? [word("done"), ["", ` in ${spent}`]] : [word(kind), ["", `${text.slice(kind.length)} (in ${spent})`]];
}

type Running = { label: string; at: number };

export function stream(o: { out: (text: string) => void; clock: () => Date; screen?: Screen }): Stream {
  const now = () => o.clock().getTime();
  const start = now();
  const colour = o.screen?.colour === true;
  let station: Running | undefined;
  let inner: Running | undefined;
  let shown = false;
  let paused = false;
  let stopped = false;
  let stopTimer: (() => void) | undefined;

  const erase = () => {
    if (shown) o.screen!.write(ERASE);
    shown = false;
  };
  const draw = () => {
    const running = inner ?? station;
    if (!o.screen || !running || paused || stopped) return;
    o.screen.write(ERASE + render([["dim", "  "], ["name", running.label], ["dim", ` working ${clockText(now() - running.at)}`]], colour));
    shown = true;
  };
  const time = () => {
    stopTimer ??= o.screen && !stopped ? o.screen.timer.every(1000, draw) : undefined;
  };
  const still = () => {
    stopTimer?.();
    stopTimer = undefined;
    erase();
  };
  const say = (line: Line) => {
    erase();
    o.out(render([["dim", clockText(now() - start)], ["", " "], ...line], colour));
    draw();
  };
  const follow = (e: Event) => {
    if (e.event === "station.started") station = { label: named(e.station, e.phase)[1], at: now() };
    if (e.event === "step.started") inner = { label: `${e.station} ${e.step}, round ${e.round}`, at: now() };
    if (e.event === "step.finished") inner = undefined;
    if (e.event === "station.finished") station = inner = undefined;
    if (station || inner) time();
    else still();
  };
  const stop = () => {
    stopped = true;
    still();
  };

  return {
    write(e) {
      follow(e);
      for (const line of linesOf(e)) say(line);
    },
    first(issue, line, goingOn, removed) {
      say(plain(`fx: issue ${issue} on line ${line}${removed ? ", started over" : goingOn ? ", going on" : ""}`));
      for (const text of removed ?? []) say(plain(`  ${text}`));
    },
    say,
    aside(write) {
      erase();
      write();
      draw();
    },
    activity(text) {
      say(detail(`    · ${text}`));
    },
    end(kind, text, cost) {
      stop();
      say(endLine(kind, text, (now() - start) / 1000, cost));
    },
    quiet(person) {
      return {
        async ask(q) {
          paused = true;
          erase();
          return person.ask(q);
        },
        close() {
          person.close();
          paused = false;
          draw();
        },
      };
    },
    stop,
  };
}
