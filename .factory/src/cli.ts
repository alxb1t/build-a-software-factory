// The command line: node .factory/fx.ts <command> ...
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { startOver } from "./again.ts";
import { answerPlan, answerStation, notWaiting, openQuestions, waitingOn, waitsOnPlan } from "./answering.ts";
import { named as askedBy } from "./asked.ts";
import { processes, totalCost } from "./body.ts";
import { checkIssue, checkLine, checkLogLine, UsageError } from "./check.ts";
import { commentSink } from "./comment.ts";
import { loadFacts } from "./facts.ts";
import { interrupted, markerProblem } from "./interrupted.ts";
import { runGate, type GateResult } from "./gate.ts";
import { fileSink, logPath, openLog, readEvents, type Event } from "./log.ts";
import { LINES } from "./lines.ts";
import { next, PHASED, type Decision } from "./next.ts";
import { PLAN } from "./planning.ts";
import { claudeRunner, stubRunner } from "./ports/claude.ts";
import { exec } from "./ports/exec.ts";
import { realGitHub } from "./ports/github.ts";
import { realGit } from "./ports/git.ts";
import { terminalPerson, type Person } from "./ports/person.ts";
import { reposOf } from "./repos.ts";
import { loadProfile } from "./profile.ts";
import { putTreeBack, resume, run, runOneStation, withLock } from "./run.ts";
import { colourOn, named, realTimer, stream, word, type Screen, type Stream } from "./stream.ts";

const FACTORY_DIR = fileURLToPath(new URL("..", import.meta.url));

const USAGE = `usage:
  fx next <issue> --line <line>                       print the decision, change nothing
  fx run <issue> --line <line> [--again] [--stub | --stub-halt <station>]   walk the line, on a clean tree
      --again removes the earlier run's log and its branch, here and on origin, which closes a pull request still open from it
      line feature: cuts the issue into a change and builds its phases; planned: asks a person the open points
      first, then goes on as feature; bugfix: builds the issue in one phase
  fx station <name> <issue> [--line <line>] [--phase <id>] [--stub]  run one station by hand
  fx status <issue>                                   where the run stands
  fx answer <issue> [--recommended] [--say <text>]    answer the question the run waits on: the plan's open questions,
      Enter takes the recommended answer, or a station's one question, Enter goes on with the answer it proposed;
      --recommended, or an input that is not a terminal, takes those and asks nobody; --say <text> answers a
      station's question with the text
  fx resume <issue>                                   clear a halt
  fx gate <tier> [--issue <issue>]                    run a tier of the profile's gate
  fx check                                            the factory's own tests
  fx help, --help, -h                                 print this text
  run and station check fx-build, fx-simplify and fx-converge themselves; --stub checks nothing
  fx-release, in run and station without --stub, runs the profile's evidence commands, pushes the run's branch
  and opens or updates its pull request
  every command takes --cwd <dir>, the target checkout (default: here)
  the profile is the file FX_PROFILE names when it is set and not empty, else profile.json beside fx.ts
  exit codes: 0 done, 1 error, 2 usage, 3 halt, 4 wait, 5 gate not ok`;

type Io = { out: (line: string) => void; err: (line: string) => void };

export type Terminal = { person: Person; stdin: boolean; stdout: boolean; screen?: Screen };

const realTerminal = (): Terminal => {
  const stdout = process.stdout.isTTY === true;
  const screen = stdout ? { write: (text: string) => void process.stdout.write(text), timer: realTimer, colour: colourOn(stdout, process.env) } : undefined;
  return { person: terminalPerson(), stdin: process.stdin.isTTY === true, stdout, screen };
};

const COMMANDS = ["help", "next", "run", "station", "status", "answer", "resume", "gate", "check"];

/** The one exit-code table: a decision's kind or a station outcome's status. */
const EXIT = { done: 0, station: 0, halt: 3, wait: 4, ask: 4, gateNotOk: 5 } as const;

export async function main(argv: string[], io: Io = { out: console.log, err: console.error }, terminal: Terminal = realTerminal()): Promise<number> {
  try {
    return await dispatch(argv, io, terminal);
  } catch (error) {
    if (error instanceof UsageError) return usage(io, error.message);
    io.err(`fx: ${(error as Error).message}`);
    return 1;
  }
}

async function dispatch(argv: string[], io: Io, terminal: Terminal): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { line: { type: "string" }, cwd: { type: "string" }, stub: { type: "boolean" }, issue: { type: "string" }, "stub-halt": { type: "string" }, phase: { type: "string" }, recommended: { type: "boolean" }, say: { type: "string" }, again: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    });
  } catch (error) {
    return usage(io, (error as Error).message);
  }
  const [command, ...rest] = args.positionals;
  const cwd = args.values.cwd ?? process.cwd();
  const clock = () => new Date();

  if (args.values.help || command === "help") {
    io.out(USAGE);
    return 0;
  }
  // The command and its arguments are checked before anything is read, the profile included.
  if (!command) {
    io.err(`fx: no command\n${USAGE}`);
    return 2;
  }
  if (!COMMANDS.includes(command)) return usage(io, `unknown command: ${command}`);
  // `gate` takes its tier as the argument and its issue, if any, as --issue.
  const issue = command === "gate" ? args.values.issue : command === "station" ? rest[1] : rest[0];
  if (command !== "check" && command !== "gate" && !issue) return usage(io, `${command} needs an issue`);
  if (command !== "gate" && args.values.issue !== undefined) return usage(io, "--issue is for gate only");
  if (command === "gate" && rest.length !== 1) return usage(io, "gate needs one tier");
  if (args.values.again !== undefined && command !== "run") return usage(io, "--again is for run only");
  if (args.values.recommended !== undefined && command !== "answer") return usage(io, "--recommended is for answer only");
  if (args.values.say !== undefined && command !== "answer") return usage(io, "--say is for answer only");
  if (args.values.say !== undefined && args.values.recommended) return usage(io, "--say and --recommended are two answers: give one");
  if (args.values.say !== undefined && !args.values.say.trim()) return usage(io, "--say needs a text");
  if (args.values.phase !== undefined && !(command === "station" && rest[0] === PHASED)) return usage(io, `--phase is for station ${PHASED} only`);
  if (issue) checkIssue(issue);
  const again = args.values.again === true;
  const events = issue ? readEvents(logPath(cwd, issue)) : [];
  // The line is given, or read from the run's log; a given one must be a line, and the log's.
  const startedOn = events.find((e) => e.event === "run.started")?.line;
  if (args.values.line !== undefined) {
    checkLine(args.values.line);
    if (issue && !again) checkLogLine(issue, args.values.line, startedOn);
  }
  const line = args.values.line ?? startedOn;
  const name = rest[0];
  if (command === "gate" && issue && !startedOn) return usage(io, `issue ${issue} has no run`);
  if (command === "answer" && !startedOn) return usage(io, `issue ${issue} has no run`);
  if (command === "next" && !line) {
    io.out(`no run: fx run ${issue} --line <line> starts it`);
    return 0;
  }
  if ((command === "run" || command === "station") && !line) {
    return usage(io, `${command} needs --line for an issue with no run`);
  }
  if (command === "station" && !LINES[line!].includes(name)) {
    return usage(io, `${name} is not a station of line ${line}: ${LINES[line!].join(", ")}`);
  }

  const profile = loadProfile(process.env.FX_PROFILE || `${FACTORY_DIR}profile.json`);
  // A halted or waiting run is not touched by hand: fx resume comes first.
  const standing = command === "station" && startedOn ? next(loadFacts(cwd, issue, line!, events, profile.spec.dir), profile.models) : undefined;
  if (standing?.kind === "halt" || standing?.kind === "wait") {
    io.out(show(standing));
    return EXIT[standing.kind];
  }
  const printer = command === "run" || command === "station" ? stream({ out: io.out, clock, screen: terminal.screen }) : undefined;
  const removed = again ? await withLock({ issue: issue!, cwd }, () => startOver({ git: realGit, cwd, profile, issue: issue! })) : undefined;
  printer?.first(issue!, line!, startedOn !== undefined, removed);
  const stub = args.values.stub || args.values["stub-halt"] !== undefined;
  const runner = stub ? stubRunner({ haltAt: args.values["stub-halt"] }) : claudeRunner(process.env, profile.stationTimeoutMinutes * 60);

  const comment = !stub && issue ? commentSink({ cwd, issue, profile, github: realGitHub, repos: await reposOf({ git: realGit, cwd, profile }) }) : undefined;
  const sinks = comment ? [comment] : [];

  switch (command) {
    case "next": {
      const decision = next(loadFacts(cwd, issue, line, events, profile.spec.dir), profile.models);
      io.out(show(decision));
      return EXIT[decision.kind];
    }
    case "run": {
      const person = terminal.stdin && terminal.stdout ? printer!.quiet(terminal.person) : undefined;
      const decision = await watched(printer!, terminal.screen, () => run({ issue, line, profile, runner, sinks: [printer!, ...sinks], activity: printer!.activity, clock, cwd, github: realGitHub, git: realGit, exec, checks: !stub, person })).finally(() => comment?.flush());
      const asked = decision.kind === "wait" && !waitsOnPlan(decision) ? `; fx answer ${issue} answers it` : "";
      printer!.end(decision.kind, show(decision) + asked, totalCost(processes(readEvents(logPath(cwd, issue)))));
      return EXIT[decision.kind];
    }
    case "station": {
      const outcome = await watched(printer!, terminal.screen, () => runOneStation({ issue, line, station: name, phase: args.values.phase, profile, runner, sinks: [printer!, ...sinks], activity: printer!.activity, clock, cwd, github: realGitHub, git: realGit, exec, checks: !stub })).finally(() => comment?.flush());
      printer!.say([named(name, outcome.phase), ["", ": "], word(outcome.status), ["", outcome.why ? ` (${outcome.why})` : ""]]);
      return EXIT[outcome.status];
    }
    case "status":
      if (interrupted(cwd, issue)) io.out(markerProblem(cwd, issue) ?? "an interrupted proof left the tree changed: fx run puts it back");
      for (const text of status(cwd, issue, events, profile.models)) io.out(text);
      return 0;
    case "answer": {
      const facts = loadFacts(cwd, issue, line!, events, profile.spec.dir);
      const decision = next(facts, profile.models);
      const asked = waitingOn(facts, decision);
      if (!asked && !waitsOnPlan(decision)) return usage(io, notWaiting(issue, decision));
      if (!asked && args.values.say !== undefined) return usage(io, `--say answers a station's one question: ${PLAN} has several`);
      const person = args.values.recommended || !terminal.stdin ? undefined : terminal.person;
      const log = openLog({ issue, line: line!, clock, sinks: [fileSink(logPath(cwd, issue)), ...sinks] });
      const say = args.values.say;
      io.out(await withLock({ issue, cwd }, () => (asked ? answerStation({ cwd, issue, person, say }, asked, log) : answerPlan({ cwd, issue, profile, person }, log))).finally(() => comment?.flush()));
      return 0;
    }
    case "resume":
      await putTreeBack({ issue, cwd, clock, git: realGit });
      resume({ issue, cwd, clock });
      io.out(`issue ${issue}: halt cleared; fx run goes on from where it stopped`);
      return 0;
    case "gate": {
      const sinks = issue ? [fileSink(logPath(cwd, issue))] : undefined;
      const go = () => runGate({ tier: rest[0], profile, cwd, exec, git: realGit, clock, sinks, issue, line });
      // With --issue the gate writes into the run's log: it takes the issue's lock like a run.
      const result = issue ? await withLock({ issue, cwd }, go) : await go();
      for (const text of showGate(result)) io.out(text);
      return result.ok ? 0 : EXIT.gateNotOk;
    }
    default: // check
      return spawnSync(process.execPath, ["--test", "test/*.test.ts"], { cwd: FACTORY_DIR, stdio: "inherit" }).status ?? 1;
  }
}

/** One plain line per decision. */
export function show(d: Decision): string {
  if (d.kind === "station") return `station ${d.station}${d.phase ? ` phase=${d.phase}` : ""}${d.model ? ` model=${d.model}` : ""}`;
  if (d.kind === "halt") return `halt${d.station ? ` ${d.station}` : ""}: ${d.why} — needs: ${d.needs}`;
  if (d.kind === "wait") return `wait${d.station ? ` ${d.station}` : ""} on ${d.who}: ${d.why}`;
  return "done";
}

/** The gate's result: a header, a row for each step, the tail of a red step's output, one summary line. */
function showGate(r: GateResult): string[] {
  const rows = r.steps.flatMap((s) => {
    const label = { ok: "ok", red: "RED", "not-run": "NOT RUN" }[s.status];
    const seconds = s.status === "not-run" ? "" : `${s.seconds.toFixed(1)}s`;
    const row = `  ${label.padEnd(10)}${seconds.padEnd(4)}  ${s.step}`;
    if (s.status !== "red") return [row];
    const tail = s.tail.trimEnd().split("\n").slice(-20);
    return [row, ...tail.map((l) => `            | ${l}`)];
  });
  const count = (status: string) => r.steps.filter((s) => s.status === status).length;
  const parts = [[count("red"), "red"], [count("not-run"), "not run"], [count("ok"), "ok"]].filter(([n]) => n);
  const verdict = r.ok ? "ok" : count("red") ? "red" : "not run";
  return [`gate ${r.tier} at ${r.head.slice(0, 7)} (${r.clean ? "clean" : "not clean"})`, ...rows,
    `gate ${r.tier}: ${verdict} (${parts.map(([n, w]) => `${n} ${w}`).join(", ")})`];
}

function status(cwd: string, issue: string, events: Event[], models: Record<string, string>): string[] {
  const line = events.find((e) => e.event === "run.started")?.line;
  if (!line) return [`issue ${issue}: no run`];
  // The rows come from the history `next` reads, which leaves manual runs out.
  const facts = loadFacts(cwd, issue, line, events);
  const row = (label: string, last?: { status: string; why?: string }) => `  ${label.padEnd(12)} ${last ? withWhy(last.status, last.why) : "-"}`;
  const rows = (LINES[line] ?? []).flatMap((station) =>
    station === PHASED && facts.phases.length > 0
      ? facts.phases.map((p) => row(`${station} ${p.id}`, facts.history.findLast((o) => o.station === station && o.phase === p.id)))
      : [row(station, facts.history.findLast((o) => o.station === station))]);
  const decision = next(facts, models);
  const asked = waitingOn(facts, decision);
  const open = waitsOnPlan(decision) ? ["  open questions:", ...openQuestions(cwd, issue).flatMap((q) => [`    Q${q.n} ${q.question}`, `       Recommended: ${q.recommended}`])]
    : asked ? [`  question from ${askedBy(asked)}:`, `    ${asked.question}`, `  fx answer ${issue} answers it`] : [];
  return [`issue ${issue} on line ${line}`, ...rows, ...open, `next: ${show(decision)}`];
}

async function watched<T>(printer: Stream, screen: Screen | undefined, work: () => Promise<T>): Promise<T> {
  if (!screen) return work();
  const signal = () => {
    printer.stop();
    if (process.listenerCount("SIGINT") === 1) process.exit(130);
  };
  const exit = () => printer.stop();
  const error = console.error;
  console.error = (...args) => printer.aside(() => error(...args));
  process.on("SIGINT", signal);
  process.on("exit", exit);
  try {
    return await work();
  } finally {
    printer.stop();
    console.error = error;
    process.off("SIGINT", signal);
    process.off("exit", exit);
  }
}

/** A status, with its reason in brackets when there is one. */
function withWhy(status: unknown, why: unknown): string {
  return `${status}${why ? ` (${why})` : ""}`;
}

function usage(io: Io, problem: string): number {
  io.err(`fx: ${problem.replaceAll("\n", " ")}\nfx help shows the usage`);
  return 2;
}
