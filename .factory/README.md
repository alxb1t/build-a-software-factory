# The factory

A small software factory. A deterministic script decides what happens next on a **line** (a sequence of
**stations**); a model is called only to do one station, as one fresh `claude -p` process. The script prepares
each station's input and checks its result itself: a station's "done" is a claim in a file, never the fact.

- **Line**: a table of stations (`src/lines.ts`). `bugfix` = fx-build, fx-simplify, fx-converge, fx-release;
  `feature` = fx-cut, fx-build, fx-simplify, fx-converge, fx-release.
- **Station**: one bounded job; its prose is `stations/<name>.md` (fx-cut, fx-build, fx-simplify, fx-converge and its
  fx-fix are written, fx-plan, on no line yet, is a stub; fx-release runs no model and has none). It writes one outcome file (`{station, status: done|halt|ask, why?, data?}`); no outcome is a halt.
- **Run**: one issue going down one line. Its state is its event log, `<checkout>/.tmp/factory/runs/<issue>.jsonl`,
  which only the script writes.
- **Work order**: `<checkout>/.tmp/factory/runs/<issue>/work.md`, a title, a brief and the phases fx-build goes
  through, one `## Phase <id>: <title>` each (optional `model:` and `proof: none` lines under the heading). A
  bugfix run with none writes one from its GitHub issue (`gh issue view`), one phase; a feature run writes the
  issue's title and body to `brief.md`, and the change fx-cut writes from it becomes the work order. A feature
  run that has no change yet refuses a `work.md` (not with `--stub`): delete it.
- **Profile**: `profile.json`, everything that differs between target repositories. Nothing else names one.
  `converge.rounds` (1 to 3, default 2) is the number of fx-converge's rounds. `pr.link` (`Refs`, the default, or
  `Fixes`) is the word before the issue on the pull request's first line. `spec.dir` (default `openspec/changes`, a
  repository-relative folder with no `..`) is where changes live; `spec.validate`, optional, is a command holding
  `{change}` that checks one; the cut station reads both.

The factory's own tests use a fixture profile, `test/fixtures/profile.json`, so they pass in any repository the factory
is copied into, whatever its `profile.json` says. `FX_PROFILE` names another profile for a run.

## A run

`fx run` starts on a clean tree at the top level of a repository. A new run, begun on the profile's `defaultBranch`
or on a branch with the `branchPrefix`, first runs `git fetch origin <defaultBranch>`; a failing fetch is no error
(`run.started` carries `fetched: false`, true when it worked, nothing when none was tried). It fetches the work order
before it moves anything, so a failing `gh` leaves the checkout as it was, then creates `<branchPrefix><issue>`
(default `fx/<issue>`) from `origin/<defaultBranch>`, or from the local `<defaultBranch>` when there is no such ref,
without switching to or changing the local default branch. A new run begun on any other branch stays there, with no
fetch. A run going on goes back to its own branch. `run.started` logs the branch, the base, HEAD's merge base
with `origin/<defaultBranch>` (or `<defaultBranch>`), and `from`, the commit HEAD was at when the run began: the
base for a new branch, the branch's head when the run stays on one that holds other work. `fx station` on an issue with no run starts it the same way,
and a `--phase` the work order lacks is a usage error before any branch is created or switched.

The work order and `brief.md` beside it are read once, `work.read` logging the phases and a hash of both files. When
either changes afterwards the run halts: put them back as they were, or delete the run's log to start anew. A title
from GitHub is put on one line, a blank one is `Issue <n>`.

fx-build runs once a phase. Its prompt is built by `src/input.ts` alone: the prose, the run, the phase and whether
it needs a test, the work order, the base and branch, the gate's `phase` commands, the rules below, the profile's
`rules` (the repository's own, listed for every station) and, on a second attempt, what was rejected. After a phase that ends `done`, the script runs seven checks itself (`src/accept.ts`), in
this order, each check against the change from the HEAD noted before the phase to the new one:

- `clean`: no uncommitted change, no untracked file; `commit`: a new commit on top, history not rewritten;
  `branch`: still on the run's branch; `attribution`: no attribution line, unless `commit.attribution` allows it.
- `tasks-kept`, on a run whose work order is a change only: its `tasks.md` is not changed, since only the script ticks.
- `comments` (`src/comments.ts`): the change adds no whole-line comment, judged by the file's extension (the slash
  family `ts js css go java rs ...`, the hash family `sh py rb yml toml`, `Makefile`, `Dockerfile`; a `#!` on line
  1 is not one; other files are not looked at). A comment after code on the same line is not found: the check is blind to it, a known gap. A line holding
  one of `comments.allow` (added to a default list of tool directives such as `eslint-disable`, `@ts-expect-error`,
  `noqa`) is not a comment. `comments.forbid: false` drops the check.
- `proof` (`src/proof.ts`), only with the profile's `test` key and a phase whose `proof` is `test`: the added or
  modified files matching `test.files` are the phase's tests; every other changed file is put back as it was at the
  noted HEAD and `test.command` runs on them (`{files}`, each in single quotes), with the gate's step timeout. Red
  on the base is right; a pass, no test file, or exit 127 or 124 rejects the phase. The tree is then put back at
  the new HEAD and the same command runs once more on the same files, which must exit 0, or the check fails with
  `the new tests do not pass with the change either`. The tree is put back again and must be clean.
- `gate`: the gate's `phase` tier, run by the script, ok and clean on the new HEAD.

A check that needs another (`proof` and `gate` need `clean` and `commit`) is skipped when that one failed. The
result is `station.checked` (`failed`, `skipped`, and `proof`: the test files, `exitCode` on the base and `greenExitCode` on the head); a
failure is `station.rejected` and the phase is tried again, up to the profile's `attempts` (default 2; the later
tries use `models.escalate` if named), then halts.

A proof killed half way leaves `<run>/restore.json`: the branch, the HEAD and the files the proof took back. The next
`fx run`, `fx station` or `fx resume` puts only those files back from that HEAD (`git checkout HEAD -- <files>`),
removes the marker and logs `tree.restored`; nothing is reset or cleaned. When the checkout is on another branch or
another commit, or the marker does not parse, nothing is touched: a usage error names the marker and says to put the
tree in order and delete it; `fx status` says the same. Inside a run a tree that cannot be put back on the run's branch
at the commit (`git checkout -f -B`, then untracked files removed) stops the run with exit 1, never a further attempt.

fx-simplify is told the commit the change starts from (`from`, or the base when the log has none), and is held to `clean`, `history` (the noted HEAD is an
ancestor of the new one), `branch`, `attribution`, `comments`, `tasks-kept` (on a run whose work order is a change, its
`tasks.md` is not changed) and, when HEAD moved, `gate`. It never halts a run
and gets one try: when its process fails, it does not end `done`, or a check fails, the script drops what it did
(back to the noted HEAD on the run's branch, recreated if gone, untracked files removed), logs
`simplify.dropped` and records it `done`, "nothing kept: " and the first failure. No new commit is "lean already". `--stub` skips every check.

## The cut and the change as a work order

The two lines differ in their first station:

```
feature:  fx-cut -> fx-build (a phase at a time) -> fx-simplify -> fx-converge -> fx-release
bugfix:             fx-build (one phase, from the issue) -> fx-simplify -> fx-converge -> fx-release
```

`fx-cut` (`src/cut.ts`) is one process on `models.fx-cut`, given the issue (`brief.md`), the folder for changes and
the rule for the change's id. It writes an OpenSpec change on the run's branch, `<spec.dir>/<id>/` with
`proposal.md`, `specs/<capability>/spec.md` and `tasks.md`, and names the id in the outcome's `data.change`. The
factory does not run OpenSpec's command line: validating a change is a command the profile names. The cut is also
given the rules its phases will be held to, so that it writes no task that asks a builder to break one.

The form of `tasks.md` the factory reads:

```
## 1. The filter's logic
model: sonnet
- [ ] 1.1 A failing test: an empty category returns every dish, in src/lib/filter.test.ts
- [ ] 1.2 The filter, in src/lib/filter.ts
```

A `## <n>. <title>` heading starts a phase; `model:` and `proof:` (`test`, the default, or `none`) may follow it
directly; then its boxes, `- [ ] <n>.<k> <text>`.

A cut is held to these checks, in order: `clean`, `commit`, `branch`, `attribution`; `change` (the id matches
`^[a-z0-9][a-z0-9-]*$` and the folder holds the three files); then, each needing `change`, `tasks` (`tasks.md` reads
and no box is ticked), `only-the-change` (every file the commits changed is in the change's folder) and, with
`spec.validate`, `validate` (the command with `{change}` put in exits 0; exit 127 is `the spec's validate command
could not be run`). A failure is handed back like a build phase's, then a halt.

When all pass the script logs `cut.accepted` (`change`, `phases`), and the change is the run's work order from then
on: the title and brief from the proposal and the specs, the phases from `tasks.md`.

Only the script ticks. After a phase of fx-build passes its checks, and before its `station.finished`, it ticks that
phase's boxes and commits that one file, `Tick phase <n> of <change>`, logging `phase.ticked` (`phase`, `change`,
`head`). So a tick means the script's checks passed, never that a model said so; fx-build, fx-simplify and fx-fix may not
change `tasks.md`. A tick that cannot be written or committed halts the phase and logs `tick.failed` (`phase`, `change`, `head`); the next
run of that phase only ticks it, with no model call, as long as `head` is still on the branch. A change edited in any other way after
the run read it halts the run. The pull request's description carries `## The spec`: the change's folder and each
phase, ticked or not.

The profile's `spec` key: `spec.dir`, where changes live, and `spec.validate`, the optional command.

## The converge station

`fx-converge` is one station with a loop inside it, `converge.rounds` rounds at most (`src/converge.ts`):

```
round: review ──▶ no must-fix finding ─────────────▶ done
          │
          └─────▶ must-fix findings ──▶ fix ──▶ next round, if one is left
```

After the last round's fix there is no further review. The station ends `done` with `why` such as
`2 rounds: 2 fixed, 1 noted` and `data.findings`, one row for every finding of every round with what became of it.
It halts only when a review cannot be had.

The **review** (`stations/fx-converge.md`, `src/review.ts`) is one process on `models.fx-converge`. It is given the
work order, the diff from `from` to HEAD, the round and the earlier findings with their verdicts, and writes
`<checkout>/.tmp/factory/runs/<issue>/findings-<round>.json`, a list in which each item has exactly:

- `id`: `F1`, `F2`, ..., not repeated
- `where`, `what`, `shows`: non-empty strings, the place (`path:line`), the fault and the input or state that shows it
- `ran`: true or false, whether the reviewer ran it
- `class`: `must-fix` or `can-wait`

It may change nothing in the checkout: a moved HEAD or an unclean tree is put back and the review does not count.
A review also fails on a failed process, an outcome that is not `done` or a findings file that does not read; it is
tried up to `attempts` times, then the station halts.

The **fix** (`stations/fx-fix.md`, `src/fix.ts`) is one fresh process on `models.fx-fix` (`models.fx-build` without
it; later tries use `models.escalate` if named). It is given the must-fix findings only and ends with `data.verdicts`,
one `{id, verdict, note}` for each: `fixed`, `rejected` or `needs-decision`, the note not empty for the last two. It
is held to `clean`, `history`, `branch`, `attribution`, `comments`, `tasks-kept` and, when HEAD moved, `gate`; the `proof` check
is not run on a fix. A `fixed` without a new commit is rejected too. After `attempts` failed tries the tree is put
back where the fix began and every finding it was given is `open`. A `can-wait` finding is never handed on: it is
`noted`.

Events, between `station.started` and `station.finished`:

- `step.started` (`station`, `step`: `review` or `fix`, `round`, `attempt`, `model`) and `step.finished` (the same,
  the process result, `ok`, and `why` when not ok)
- `converge.reviewed` (`round`, `mustFix`, `canWait`), then one `finding` (`round`, `id`, `class`, `where`, `what`) each
- `converge.fixed` (`round`, `head`: HEAD after the fix, the noted HEAD when nothing was committed, `verdicts`: `id`, `verdict`, `note`)
- `converge.dropped` (`dropped`, `head`): the station was started again and HEAD was not the commit the script vouches for
  (the last `converge.fixed`'s `head`, else the `before` of `station.started`); the tree was put back at `head`

A station started again in the same run (after an interruption, or a halt and a resume) reads the rounds it finished
back from the log, keeps their findings and verdicts and goes on at the next round.

With `--stub` there is no loop: the station is stubbed like any other.

The profile keys it reads: `converge.rounds` (1 to 3, default 2), `models.fx-converge`, `models.fx-fix`, `attempts`,
and `rules`, the repository's own rules, a list of strings that the reviewer and the fixer are given as every station is.

## The release station

`fx-release` (`src/release.ts`) calls no model. Five steps, in this order:

```
bring the default branch in ──▶ the whole gate ──▶ the evidence ──▶ push ──▶ the pull request
```

- **Bring in** (`src/bringin.ts`): fetch `origin/<defaultBranch>`; when HEAD lacks it, rebase the run's branch onto it
  if the branch was never pushed, merge it in if it was.
- **The whole gate**: the profile's `whole` tier on the result.
- **The evidence**: the profile's `evidence` commands, when it has any (see Evidence below).
- **Push**: the script pushes the run's branch.
- **The pull request**: its title and description come from `src/body.ts` over the log. The title is the work order's,
  or the phase's when the run has no change and its work order one phase. The one open for the branch is
  updated, otherwise one is opened against `defaultBranch`. Nothing is merged.

A rebase gives the run's commits new ids, so the log links the old to the new: `branch.rebased` (`onto`, `oldHead`,
`newHead`), or `branch.merged` with the same fields when the branch was merged into. Neither is logged when the default
branch had nothing new. The other events are `release.pushed` (`branch`, `head`) and `release.pr` (`number`, `url`,
`opened`). It ends `done`, `why` the pull request's url, `data.pr` `{ number, url }`.

It halts (`needs`: `fix the cause, then fx resume`) when the default branch cannot be fetched, the rebase or merge
conflicts (undone first, the paths named), a step of the gate is red or not run, the gate did not run on a clean tree
at HEAD, or the push or `gh` fails. Started again, it runs every step again; each is safe twice. With `--stub` it is
stubbed like any other.

A rebase or merge that stops for any reason is aborted before the station halts. When the process was killed during
it (`fx-release` started and never finished), the next `fx run` or `fx station` aborts the rebase of the run's branch,
or the merge on it, that brings in a commit of `origin/<defaultBranch>`, and logs `branch.restored` (`branch`). Any
other stopped rebase or merge is left alone.

The profile keys it reads: `pr.link` (`Refs`, the default, or `Fixes`); `merge`, `none` (the default) or `person`,
which do nothing after the pull request, or `auto`, which halts there as not built yet. `comment` is the sink's, below.

## Evidence

A repository may have tools that say something about a change: a change-impact report, a screenshot list, a bundle
size. The factory contains no such tool. `fx-release` runs the commands the profile names, after the whole gate and
before the push, and puts what they print into the pull request's description (`src/evidence.ts`).

```json
"evidence": [
  { "title": "Change impact", "command": "npm --prefix metrics run impact" }
]
```

The key is optional, a list of at most 5 entries, each a `title` (not repeated) and a `command`, both on one line.
The commands run in that order, at the top of the checkout, each killed after `gateStepTimeoutMinutes`. A command's
standard output is taken as markdown and put into the description unchanged, under `## <title>`; only the space
around it is trimmed. Its standard error is not put there.

Evidence is not a gate. When a command exits with another code than 0, times out, does not exist or prints nothing,
the release goes on and its section says `Not available: <why>.`. A command must not change the checkout: when it
moves HEAD, leaves the branch or leaves the tree not clean, the tree is put back (untracked files removed) and its
output is not used. A tree that cannot be put back halts the release.

A run keeps `evidence-<n>.md` (standard output) and `evidence-<n>.log` (standard error) in `<run>/`, `<n>` the
entry's place in the list from 1, the last 16 MB of each. Each command logs `evidence.ran` (`title`, `ok`,
`exitCode`, `seconds`, `chars`: the length of the text used, 0 when not ok, and `why` when not ok).

A description is kept within 65,000 characters: the evidence sections are cut first, the longest first, then the
table of `## The run`. A cut is made at a line's end and says so; the evidence's whole text stays in its file.

## The issue comment

`fx run` and `fx station` (not with `--stub`) keep one comment on the run's issue (`src/comment.ts`), when the issue is
a number and the profile's `comment` is not `false` (default true): the line and its state (`running`,
`halted: <why>`, `waiting`, `done`), a row for each station and phase, the pull request and the cost so far. It is
posted on the first of `run.started`, `station.finished`, `halt`, `wait` and `run.finished`, then updated; its id is
logged once (`comment.posted`), so a later process updates the same one. A failing `gh` never fails the run.

## Commands

```
node .factory/fx.ts next <issue> [--line <line>]     print the decision, change nothing (no run, no line: says so)
node .factory/fx.ts run <issue> --line <line>        walk the line (--stub: no model; --stub-halt <station>)
node .factory/fx.ts station <name> <issue> [--stub]  run one station by hand (refused while halted or waiting;
                                                     out of turn it is a manual run, which changes no standing);
                                                     fx-build takes --phase <id>, the next phase without it
node .factory/fx.ts status <issue>                   where the run stands, from the log; fx-build one row a phase
node .factory/fx.ts resume <issue>                   clear a halt; the halted station runs again
node .factory/fx.ts gate <tier> [--issue <n>]        run a tier of the profile's gate (the script's checks, never a model's);
                                                     prints each step, exits 5 on a red or a not-run step
node .factory/fx.ts check                            the factory's own tests
```

All take `--cwd <dir>` for the target checkout. The profile is the file `FX_PROFILE` names when it is set and not empty, `profile.json` beside `fx.ts` otherwise.
Exit codes: 0 done or a station, 1 error, 2 usage, 3 halt, 4 wait, 5 a gate that is not ok.
The real runner's binary is `FX_CLAUDE_BIN` (default `claude`); it is killed after the profile's
`stationTimeoutMinutes` (default 30), and may use the profile's `tools.allow` and not `tools.deny`. One run at a
time per issue: `<issue>.lock` beside the log.

## Layout

```
fx.ts            the entry
profile.json     this target's profile
src/next.ts      the pure decision: facts in, one decision out
src/facts.ts     the facts, read back from the log and the work order
src/check.ts     what an issue, a station and a line must be before they go into a path
src/log.ts       events, sinks, the file sink
src/outcome.ts   reading and checking a station's outcome
src/findings.ts  reading and checking a review's findings and a fixer's verdicts
src/work.ts      the work order: read and write
src/cut.ts       fx-cut's input and the checks of a cut
src/change.ts    an accepted change read as the run's work order
src/tasks.ts     a change's tasks.md: read, tick, untick
src/tick.ts      the tick of a passed phase, in the script's own commit
src/order.ts     where a run's work order comes from
src/branch.ts    the branch a run works on, the fetch, and its base
src/start.ts     the common start: restore a marker, the work order, the branch
src/plan.ts      the work order read once, and the halt when it changes
src/interrupted.ts  the marker of an interrupted proof, and putting its files back
src/input.ts     a station's whole prompt, built from its parts
src/accept.ts    the checks after a station, a list for each station
src/comments.ts  which added lines are comments
src/proof.ts     the proof check: a phase's new tests are red without the rest of its change
src/converge.ts  fx-converge's rounds, and what became of each finding
src/review.ts    one round's review
src/fix.ts       one round's fix, held to its checks
src/simplify.ts  keep fx-simplify's work, or drop it
src/bringin.ts   the default branch brought into the run's branch: a rebase, or a merge once pushed
src/body.ts      the pull request's title and description, from the run's log
src/comment.ts   the one comment on the run's issue, kept up to date
src/evidence.ts  the profile's evidence commands, run and kept
src/release.ts   fx-release: bring in, the whole gate, the evidence, push, the pull request
src/restore.ts   put the tree back at a commit, clean, or stop
src/station.ts   one station: its attempts, the checks, the events
src/run.ts       the driver: next, run the station, log, repeat
src/cli.ts       the commands
src/gate.ts      the gate: a tier's steps run past a red one, the record in .tmp/factory/gate/
src/ports/       the edges: claude.ts (the real and the stub runner), exec.ts (a shell command), git.ts,
                 github.ts (an issue, its comments and the branch's pull request, through gh)
stations/        one prose file per station
test/            one test file per module: cd .factory && node --test 'test/*.test.ts'
test/fixtures/profile.json  the profile the tests run on
```

No dependencies and no install: Node 22.18+ runs the TypeScript directly.
