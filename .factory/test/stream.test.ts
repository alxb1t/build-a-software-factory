import { test } from "node:test";
import assert from "node:assert/strict";
import type { Event } from "../src/log.ts";
import type { Ask, Person } from "../src/ports/person.ts";
import { clockText, colourOn, duration, linesOf, render, stream, type Screen } from "../src/stream.ts";

const ev = (event: string, fields: Record<string, unknown> = {}): Event => ({ ts: "2026-12-14T00:00:00.000Z", issue: "1", line: "bugfix", event, ...fields });
const text = (e: Event) => linesOf(e).map((l) => render(l, false));

function fakeClock() {
  let now = 1_000_000;
  return { clock: () => new Date(now), move: (seconds: number) => void (now += seconds * 1000) };
}

function fakeScreen(colour = false) {
  const written: string[] = [];
  const ticks: (() => void)[] = [];
  let stopped = 0;
  const screen: Screen = {
    write: (s) => void written.push(s),
    timer: { every: (ms, tick) => (assert.equal(ms, 1000), ticks.push(tick), () => void stopped++) },
    colour,
  };
  return { screen, written, tick: () => ticks.at(-1)!(), timers: () => ticks.length, stopped: () => stopped };
}

const ERASE = "\r\x1b[2K";

test("each event the run logs prints as its own line", () => {
  assert.deepEqual(text(ev("run.started", { branch: "fx/1", base: "66cb926aa11", fetched: true })), ["branch fx/1 from 66cb926"]);
  assert.deepEqual(text(ev("run.started", { branch: "fx/1", base: "66cb926aa11", fetched: false })), ["branch fx/1 from 66cb926, default branch not fetched"]);
  assert.deepEqual(text(ev("work.read", { phases: [{ id: "1" }, { id: "2" }] })), ["work order: 2 phases"]);
  assert.deepEqual(text(ev("work.read", { phases: [{ id: "1" }] })), ["work order: 1 phase"]);
  assert.deepEqual(text(ev("station.started", { station: "fx-build", phase: "1", attempt: 1, model: "sonnet" })), ["fx-build 1 started (sonnet)"]);
  assert.deepEqual(text(ev("station.started", { station: "fx-build", phase: "1", attempt: 2, model: "opus" })), ["fx-build 1 started (opus), attempt 2"]);
  assert.deepEqual(text(ev("station.started", { station: "fx-release", attempt: 1 })), ["fx-release started"]);
  assert.deepEqual(text(ev("gate.step", { tier: "phase", step: "cd app && npm test", status: "ok", exitCode: 0, seconds: 0.81 })), ["  gate phase: ok 0.8s  cd app && npm test"]);
  assert.deepEqual(text(ev("gate.step", { tier: "phase", step: "npm run lint", status: "red", exitCode: 1, seconds: 2.04 })), ["  gate phase: red 2.0s  npm run lint"]);
  assert.deepEqual(text(ev("gate.step", { tier: "whole", step: "nope", status: "not-run", exitCode: 127, seconds: 0 })), ["  gate whole: not run  nope"]);
  assert.deepEqual(text(ev("station.checked", { station: "fx-build", phase: "1", ok: true, failed: [] })), ["  checks ok"]);
  assert.deepEqual(text(ev("station.checked", { station: "fx-build", phase: "1", ok: false, failed: [{ check: "commit", why: "x" }, { check: "gate", why: "y" }] })), ["  checks failed: commit, gate"]);
  assert.deepEqual(text(ev("station.rejected", { station: "fx-build", phase: "1", attempt: 1, why: "clean: dirty\ncommit: none" })), ["fx-build 1 rejected on attempt 1: clean: dirty; commit: none"]);
  assert.deepEqual(text(ev("phase.ticked", { station: "fx-build", phase: "1" })), ["  phase 1 ticked"]);
  assert.deepEqual(text(ev("cut.accepted", { change: "sort-by-price", phases: 3 })), ["  change sort-by-price, 3 phases"]);
  assert.deepEqual(text(ev("plan.asked", { round: 1, questions: 3 })), ["  round 1: 3 questions"]);
  assert.deepEqual(text(ev("plan.answered", { answers: [{ id: 1 }, { id: 2 }, { id: 3 }] })), ["  3 answers"]);
  assert.deepEqual(text(ev("plan.settled", { decisions: 6, rounds: 2 })), ["  settled: 6 decisions in 2 rounds"]);
  assert.deepEqual(text(ev("step.started", { station: "fx-converge", step: "review", round: 1, attempt: 1, model: "opus" })), ["  review, round 1 started (opus)"]);
  assert.deepEqual(text(ev("step.finished", { station: "fx-converge", step: "review", round: 1, attempt: 1, ok: true, seconds: 21.3, costUsd: 0.312 })), ["  review, round 1 finished in 21s, $0.31"]);
  assert.deepEqual(text(ev("step.finished", { station: "fx-converge", step: "fix", round: 2, attempt: 1, ok: false, seconds: 5, why: "a\nb" })), ["  fix, round 2 failed in 5s: a b"]);
  assert.deepEqual(text(ev("converge.reviewed", { round: 1, mustFix: 0, canWait: 1 })), ["  round 1: 0 must-fix, 1 can-wait"]);
  assert.deepEqual(text(ev("evidence.ran", { title: "Change impact", ok: true, seconds: 5.14 })), ["  evidence Change impact: ok 5.1s"]);
  assert.deepEqual(text(ev("evidence.ran", { title: "Screenshots", ok: false, seconds: 1, why: "exit 2" })), ["  evidence Screenshots: not available (exit 2)"]);
  assert.deepEqual(text(ev("release.pushed", { branch: "fx/1" })), ["  pushed fx/1"]);
  assert.deepEqual(text(ev("release.pr", { url: "https://x/pull/25", opened: true })), ["  pull request opened: https://x/pull/25"]);
  assert.deepEqual(text(ev("release.pr", { url: "https://x/pull/25", opened: false })), ["  pull request updated: https://x/pull/25"]);
  assert.deepEqual(text(ev("station.finished", { station: "fx-build", phase: "1", status: "done", why: "built it", seconds: 41.2, costUsd: 0.376 })), ["fx-build 1 done in 41s, $0.38: built it"]);
  assert.deepEqual(text(ev("station.finished", { station: "fx-build", phase: "1", status: "halt", why: "stuck", seconds: 72 })), ["fx-build 1 halt in 1m 12s: stuck"]);
  assert.deepEqual(text(ev("station.finished", { station: "fx-plan", status: "ask", why: "2 questions" })), ["fx-plan ask: 2 questions"]);
  assert.deepEqual(text(ev("station.finished", { station: "fx-simplify", status: "done" })), ["fx-simplify done"]);
  for (const name of ["gate.started", "gate.finished", "finding", "halt", "wait", "run.finished", "comment.posted", "halt.cleared"]) assert.deepEqual(text(ev(name)), [], name);
});

test("the time reads m:ss and a span reads in seconds, or minutes and seconds from a minute", () => {
  assert.equal(clockText(0), "0:00");
  assert.equal(clockText(23_400), "0:23");
  assert.equal(clockText(88_000), "1:28");
  assert.equal(duration(41.4), "41s");
  assert.equal(duration(60), "1m 0s");
  assert.equal(duration(88), "1m 28s");
});

test("the first line is printed before any event, with the time, and says when the run goes on", () => {
  const { clock } = fakeClock();
  const out: string[] = [];
  const s = stream({ out: (l) => out.push(l), clock });
  s.first("1", "bugfix", false);
  assert.deepEqual(out, ["0:00 fx: issue 1 on line bugfix"]);
  s.first("1", "bugfix", true);
  assert.equal(out[1], "0:00 fx: issue 1 on line bugfix, going on");
});

test("every line starts with the time since the stream started; an event with no line prints nothing", () => {
  const { clock, move } = fakeClock();
  const out: string[] = [];
  const s = stream({ out: (l) => out.push(l), clock });
  move(23);
  s.write(ev("station.started", { station: "fx-build", phase: "1", attempt: 1, model: "sonnet" }));
  s.write(ev("gate.started", { tier: "phase" }));
  move(65);
  s.write(ev("station.finished", { station: "fx-build", phase: "1", status: "done", why: "ok", seconds: 65 }));
  assert.deepEqual(out, ["0:23 fx-build 1 started (sonnet)", "1:28 fx-build 1 done in 1m 5s: ok"]);
});

test("colour is on only at a terminal with NO_COLOR not set", () => {
  assert.equal(colourOn(true, {}), true);
  assert.equal(colourOn(false, {}), false);
  assert.equal(colourOn(true, { NO_COLOR: "1" }), false);
  assert.equal(colourOn(true, { NO_COLOR: "" }), false);
});

test("not at a terminal, or with colour off, the lines carry no codes and no line shows it is alive", () => {
  const { clock } = fakeClock();
  for (const screen of [undefined, fakeScreen(false).screen]) {
    const out: string[] = [];
    const s = stream({ out: (l) => out.push(l), clock, screen });
    s.write(ev("station.started", { station: "fx-build", phase: "1", attempt: 1, model: "sonnet" }));
    s.write(ev("station.checked", { ok: false, failed: [{ check: "commit" }] }));
    s.write(ev("release.pr", { url: "https://x/pull/2", opened: true }));
    s.end("halt", "halt fx-build: stuck — needs: a fix", 0);
    assert.ok(out.every((l) => !l.includes("\x1b")), out.join("\n"));
  }
});

test("on a terminal with colour, the time is dim, a station bold cyan, the words coloured and a detail line dim around them", () => {
  const { clock } = fakeClock();
  const out: string[] = [];
  const s = stream({ out: (l) => out.push(l), clock, screen: fakeScreen(true).screen });
  s.write(ev("station.finished", { station: "fx-build", phase: "1", status: "done", why: "built" }));
  s.write(ev("station.checked", { ok: false, failed: [{ check: "commit" }] }));
  s.write(ev("evidence.ran", { title: "Shots", ok: false, why: "exit 2" }));
  s.write(ev("release.pr", { url: "https://x/pull/2", opened: true }));
  assert.deepEqual(out, [
    "\x1b[2m0:00\x1b[0m \x1b[1;36mfx-build 1\x1b[0m \x1b[32mdone\x1b[0m: built",
    "\x1b[2m0:00\x1b[0m \x1b[2m  checks \x1b[0m\x1b[31mfailed\x1b[0m\x1b[2m: commit\x1b[0m",
    "\x1b[2m0:00\x1b[0m \x1b[2m  evidence Shots: \x1b[0m\x1b[33mnot available\x1b[0m\x1b[2m (exit 2)\x1b[0m",
    "\x1b[2m0:00\x1b[0m \x1b[2m  pull request opened: \x1b[0m\x1b[4mhttps://x/pull/2\x1b[0m",
  ]);
});

test("the alive line is written while a station runs, rewritten each second, erased before a line and gone when it finishes", () => {
  const { clock, move } = fakeClock();
  const out: string[] = [];
  const t = fakeScreen(false);
  const s = stream({ out: (l) => out.push(l), clock, screen: t.screen });
  s.write(ev("station.started", { station: "fx-build", phase: "1", attempt: 1, model: "sonnet" }));
  assert.equal(t.timers(), 1);
  assert.deepEqual(t.written, [`${ERASE}  fx-build 1 working 0:00`]);
  move(23);
  t.tick();
  assert.equal(t.written.at(-1), `${ERASE}  fx-build 1 working 0:23`);
  t.written.length = 0;
  s.write(ev("gate.step", { tier: "phase", step: "t", status: "ok", seconds: 1 }));
  assert.deepEqual(t.written, [ERASE, `${ERASE}  fx-build 1 working 0:23`], "erased, then drawn again under the new line");
  t.written.length = 0;
  s.write(ev("station.finished", { station: "fx-build", phase: "1", status: "done" }));
  assert.deepEqual(t.written, [ERASE]);
  assert.equal(t.stopped(), 1);
});

test("a step of fx-converge shows on the alive line for its own time, then the station again", () => {
  const { clock, move } = fakeClock();
  const t = fakeScreen(false);
  const s = stream({ out: () => {}, clock, screen: t.screen });
  s.write(ev("station.started", { station: "fx-converge", attempt: 1, model: "opus" }));
  move(5);
  s.write(ev("step.started", { station: "fx-converge", step: "review", round: 1, attempt: 1, model: "opus" }));
  move(7);
  t.tick();
  assert.equal(t.written.at(-1), `${ERASE}  fx-converge review, round 1 working 0:07`);
  s.write(ev("step.finished", { station: "fx-converge", step: "review", round: 1, ok: true, seconds: 7 }));
  t.tick();
  assert.equal(t.written.at(-1), `${ERASE}  fx-converge working 0:12`);
});

test("the alive line is stopped while a person is asked and starts again after the answers", async () => {
  const { clock, move } = fakeClock();
  const t = fakeScreen(false);
  const s = stream({ out: () => {}, clock, screen: t.screen });
  const seen: string[][] = [];
  const person: Person = { ask: async (_q: Ask) => (seen.push([...t.written]), "yes"), close: () => {} };
  s.write(ev("station.started", { station: "fx-plan", attempt: 1 }));
  const quiet = s.quiet(person);
  t.written.length = 0;
  assert.equal(await quiet.ask({ id: 1, question: "q", recommended: "r", why: "w" }), "yes");
  assert.deepEqual(seen, [[ERASE]], "erased before the question");
  move(3);
  t.tick();
  assert.deepEqual(t.written, [ERASE], "not drawn while asking");
  quiet.close();
  assert.equal(t.written.at(-1), `${ERASE}  fx-plan working 0:03`);
});

test("the alive line is erased and its timer stopped when the run ends or stops", () => {
  const { clock } = fakeClock();
  const t = fakeScreen(false);
  const out: string[] = [];
  const s = stream({ out: (l) => out.push(l), clock, screen: t.screen });
  s.write(ev("station.started", { station: "fx-build", phase: "1", attempt: 1 }));
  t.written.length = 0;
  s.stop();
  assert.deepEqual(t.written, [ERASE]);
  assert.equal(t.stopped(), 1);
  t.tick();
  assert.deepEqual(t.written, [ERASE], "a tick after the stop draws nothing");
  s.end("done", "done", 0);
  assert.deepEqual(t.written, [ERASE]);
});

test("the last line gives the run's time and cost", () => {
  const { clock, move } = fakeClock();
  const out: string[] = [];
  const s = stream({ out: (l) => out.push(l), clock });
  move(88);
  s.end("done", "done", 0.744);
  s.end("halt", "halt fx-build: stuck — needs: a fix", 0.1);
  s.end("wait", "wait fx-plan on person: 2 questions: fx answer 1", 0);
  assert.deepEqual(out, [
    "1:28 done in 1m 28s, $0.74",
    "1:28 halt fx-build: stuck — needs: a fix (in 1m 28s, $0.10)",
    "1:28 wait fx-plan on person: 2 questions: fx answer 1 (in 1m 28s, $0.00)",
  ]);
});

test("what the model does prints as a dim, indented line with the time, on a terminal and off it", () => {
  const { clock, move } = fakeClock();
  const plainOut: string[] = [];
  const colourOut: string[] = [];
  const off = stream({ out: (l) => plainOut.push(l), clock });
  const on = stream({ out: (l) => colourOut.push(l), clock, screen: fakeScreen(true).screen });
  move(5);
  off.activity("Read app/src/lib/sort.ts");
  on.activity("Read app/src/lib/sort.ts");
  assert.deepEqual(plainOut, ["0:05     · Read app/src/lib/sort.ts"]);
  assert.deepEqual(colourOut, ["\x1b[2m0:05\x1b[0m \x1b[2m    · Read app/src/lib/sort.ts\x1b[0m"]);
});
