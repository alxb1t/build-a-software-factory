# The factory

A small software factory. A deterministic script decides what happens next on a **line** (a sequence of
**stations**); a model is called only to do one station, as one fresh `claude -p` process. The script prepares
each station's input and checks its result itself: a station's "done" is a claim in a file, never the fact.
[docs/how-it-works.md](docs/how-it-works.md) shows the same in diagrams, to read before this page.

- **Line**: a table of stations (`src/lines.ts`). `bugfix` = fx-build, fx-simplify, fx-converge, fx-release;
  `feature` = fx-cut, fx-build, fx-simplify, fx-converge, fx-release; `planned` = fx-plan, then the stations of `feature`.
- **Station**: one bounded job; its prose is `stations/<name>.md` (fx-cut, fx-build, fx-simplify, fx-converge and its
  fx-fix and fx-plan are written; fx-release runs no model and has none). It writes one outcome file (`{station, status: done|halt|ask, why?, data?}`); no outcome is a halt.
- **Run**: one issue going down one line. Its state is its event log, `<checkout>/.tmp/factory/runs/<issue>.jsonl`,
  which only the script writes.
- **Work order**: `<checkout>/.tmp/factory/runs/<issue>/work.md`, a title, a brief and the phases fx-build goes
  through, one `## Phase <id>: <title>` each (optional `model:` and `proof: none` lines under the heading). A
  bugfix run with none writes one from its GitHub issue (`gh issue view`), one phase; a feature run writes the
  issue's title and body to `brief.md`, and the change fx-cut writes from it becomes the work order. A run on a line
  with fx-cut (`feature`, `planned`) that has no change yet refuses a `work.md` (not with `--stub`): delete it.
- **Profile**: `profile.json`, everything that differs between target repositories. Nothing else names one.
  `converge.rounds` (1 to 3, default 2) is the number of fx-converge's rounds. `pr.link` (`Refs`, the default, or
  `Fixes`) is the word before the issue on the pull request's first line. `spec.dir` (default `openspec/changes`, a
  repository-relative folder with no `..`) is where changes live; `spec.validate`, optional, is a command holding
  `{change}` that checks one; the cut station reads both. `issues`, optional, is the repository of the issues as
  `owner/name`; without it, it is the home repository, the one `origin` points at (a GitHub url in its `https`, with
  or without a user, `git@github.com:` or `ssh://` form). The two names are compared without regard to case. Every `gh` call names its repository: the issue is read from the repository of
  the issues, the pull request is looked for, opened and updated in the home repository. When `origin` is no GitHub
  url (a host alias of `~/.ssh/config` is none) the home repository is unknown: the calls for it name none and `gh`
  picks, and the run is not taken for a fork. So a clone of a fork, whose issues live upstream, runs
  from start to end with `issues` set to the upstream repository.

The factory's own tests use a fixture profile, `test/fixtures/profile.json`, so they pass in any repository the factory
is copied into, whatever its `profile.json` says. `FX_PROFILE` names another profile for a run.

## A run

`fx run` starts on a clean tree at the top level of a repository. A new run, begun on the profile's `defaultBranch`
or on a branch with the `branchPrefix`, first runs `git fetch origin <defaultBranch>`; a failing fetch is no error
(`run.started` carries `fetched: false`, true when it worked, nothing when none was tried). A `git fetch` that hangs
is stopped after 30 seconds and a `git push` after 120, with every process it started, and counts as failed. It fetches the work order
before it moves anything, so a failing `gh` leaves the checkout as it was, then creates `<branchPrefix><issue>`
(default `fx/<issue>`) from `origin/<defaultBranch>`, or from the local `<defaultBranch>` when there is no such ref,
without switching to or changing the local default branch. A new run begun on any other branch stays there, with no
fetch. A run going on goes back to its own branch. `run.started` logs the branch, the base, HEAD's merge base
with `origin/<defaultBranch>` (or `<defaultBranch>`), and `from`, the commit HEAD was at when the run began: the
base for a new branch, the branch's head when the run stays on one that holds other work. `fx station` on an issue with no run starts it the same way,
and a `--phase` the work order lacks is a usage error before any branch is created or switched.

`fx run` prints what it does as it does it (`src/stream.ts`, a sink beside the log file). Its first line comes before
anything else, the fetch included: `fx: issue 1 on line bugfix`, with `, going on` when the run goes on from where it
stopped. Every line starts with the time since the command started, `m:ss`, then one line an event: `run.started`
(`branch fx/1 from 66cb926`, and `, default branch not fetched`), `work.read` (`work order: 2 phases`), a station
started (`fx-build 1 started (sonnet)`, `, attempt 2` on a later one), each gate step (`  gate phase: ok 0.8s  <command>`),
its checks (`  checks ok` or `  checks failed: commit, gate`), a rejected attempt, a ticked phase, an accepted cut, a
plan's rounds, asked questions, answers and settling, a review or fix step of fx-converge started and finished (with
its seconds and cost) and its round's findings counted, each evidence command, the push and the pull request, and a
station finished (`fx-build 1 done in 41s, $0.38: <why>`, `halt` or `ask` in the place of `done`). Other events print
nothing. The last line is `done in 1m 28s, $0.74`, the whole run's cost summed over the processes in the log as the
pull request's description sums it, or the halt or wait as `fx next` prints it with `(in <time>, <cost>)` after it
(a wait on a station other than fx-plan with `; fx answer <issue> answers it` before that).
`fx station` prints the same lines for its station, then `<station>: <status> (<why>)`; `--stub` runs print them too.
When standard output is a terminal the lines are coloured unless `NO_COLOR` is set (the time and detail lines dim, a
station bold cyan, `done` and `ok` green, `rejected`, `halt`, `failed` and `red` red, `ask`, `wait` and `not available`
yellow, a url underlined), and while a station or a step runs one more line at the bottom, `  fx-build 1 working 0:23`,
is rewritten every second. It is erased before each other line, what the model process or the factory writes to stderr included, while a person is asked a question, and when
the run ends, halts or is interrupted. Not at a terminal the lines are plain text and there is no such line.

The work order and `brief.md` beside it are read once, `work.read` logging the phases and a hash of both files. When
either changes afterwards the run halts: put them back as they were, or delete the run's log to start anew. A title
from GitHub is put on one line, a blank one is `Issue <n>`.

fx-build runs once a phase. Its prompt is built by `src/input.ts` alone: the prose, the run, the phase and whether
it needs a test, the work order, the base and branch, the gate's `phase` commands, the rules below, the profile's
`rules` (the repository's own, listed for every station) and, on a second attempt, what was rejected. After a phase that ends `done` with a change, the script runs seven checks itself (`src/accept.ts`), in
this order, each check against the change from the HEAD noted before the phase to the new one:

- `clean`: no uncommitted change, no untracked file; `commit`: a new commit on top, history not rewritten;
  `branch`: still on the run's branch; `attribution`: no attribution line, unless `commit.attribution` allows it.
- `tasks-kept`, on a run whose work order is a change only: its `tasks.md` is not changed, since only the script ticks.
- `comments` (`src/comments.ts`): the change adds no whole-line comment, judged by the file's extension (the slash
  family `ts js css go java rs ...`, the hash family `sh py rb yml toml`, `Makefile`, `Dockerfile`; a `#!` on line
  1 is not one; other files are not looked at). Each file is judged as a whole: a file fails only when the change adds
  more comment lines to it than it removes, so a reworded comment, or three comment lines made two, passes, and every
  comment of a new file counts. The failure names the file's added comment lines. A comment after code on the same
  line is not found: the check is blind to it, a known gap. A line holding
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

A phase that truly needs nothing (the fault is already fixed, the code already does it) ends `done` with
`data.noChange: true` and a `why` that says what it looked at. The script then runs `no-change` (HEAD did not move;
otherwise `the outcome says nothing changed, but there is a new commit`, handed back like any failure), `clean` and
`branch`, and no other check: there is nothing for them to look at. `station.checked` carries `noChange: true`, the
phase is ticked as any other, and the pull request lists it under "How it was checked" as
`- Phase <id>: nothing to change: <why>`, not under "What it does". A `data.noChange` that is not `true` or `false`
makes the outcome malformed.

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

## The plan and its questions

On the line `planned`, `fx-plan` (`src/planning.ts`, `stations/fx-plan.md`) comes before the cut: the factory reads the
issue and the code, writes down what it found and what is undecided, asks a person each undecided point with a
recommended answer, and cuts only when nothing is open. It changes nothing in the repository: no commit, no file in the
tree.

```
fx run 13 --line planned
  round 1   plan.md: Facts, Decisions, Open ──▶ Open not empty ──▶ the person answers ──▶ answers.md
  round 2   plan.md and answers.md read, the answers moved into Decisions; it may ask again
  Open empty ──▶ fx-cut, given the issue and the settled plan ──▶ the rest of the line
```

A round is one fresh
process on `models.fx-plan`, given the issue (`brief.md`), the plan file to write, the plan and the answers so far when
there are any, and `Round <n> of <N>`, `N` the profile's `plan.rounds` (1 to 5, default 3). The last round is told to
ask nothing more and settle every open point by its recommended answer. The round's number is one more than the
finished rounds of the run (those whose `station.finished` carries `data.round`), at most `N`.

A round reads more than the issue and the code when the profile names sources (`src/sources.ts`): `plan.sources`, a
list of `{ "name", "about", "command" }` or `{ "name", "about", "path" }`, exactly one of `command` and `path`. A name
is a few plain words, unique, and neither `the issue` nor `the code`; `about` is one line on what the source holds and
when to read it; a path is inside the repository, with no `..`. Before each round the script runs every `command`
itself, `{issue}` replaced by the run's issue, in the checkout, with the gate step's time limit, and writes its output,
the last 200,000 characters, to `sources/<n>-<name with spaces as hyphens>.txt` in the run's folder; a command that
fails or times out leaves `not available: <why>` there, and the round goes on. A `path` is not copied, only checked
to exist. Each logs `plan.source` (`name`, `ok`, `seconds`, `chars`). The round's input lists them under `### Sources`:
`the issue`, `the code`, then each source's name, its `about` and the file or path to read. The model runs none of
these commands. A fact in the plan ends with where it is from: `, in <file>` for the code (several files joined by `, `
or ` and `, a comma perhaps before the `and`, each perhaps in backticks and ending `:<line>` or `:<line>-<line>`,
inside the backticks or after them), or `, from <source>` for `the issue`
or a source of the profile.

Both files are in the run's folder: `plan.md`, which the model writes (`src/planfile.ts`), and `answers.md`, which the
script writes (`src/answers.ts`). After a round whose outcome is `done` or `ask` the script checks `unmoved` (HEAD did not move),
`clean`, `plan` (the plan file exists and reads), `facts` (each fact ends with where it is from, each file it names
is in the checkout, each source it names is `the issue` or one of the profile's; the failure names at most five facts
by their line in the plan file) and `answered` (every question of `answers.md` is a decision under its
number and not open, with the source `answered` where the answer is `By: person` and `recommended` where it is
`By: recommended`). A failure puts the tree back where the round began and is handed back like a build phase's,
then a halt. Then the script decides:

- Open is empty: `done`, `settled: <d> decisions in <n> rounds`, logging `plan.settled` (`decisions`, `rounds`); the
  line goes on to fx-cut.
- Open is not empty before the last round: `ask`, `<k> questions: fx answer <issue>`, `data.questions` (`id`,
  `question`, `recommended`, `why`), logging `plan.asked` (`round`, `questions`); the run waits.
- Open is not empty in the last round: a halt, `the plan is not settled after <N> rounds`.

The person answers (`src/answering.ts`, the port `src/ports/person.ts`). `fx answer <issue>`, on a run that waits on
fx-plan, asks each open question with no answer yet, in order: the question, `Recommended: <answer>`, `Why: <why>` and
`Your answer (Enter takes the recommended one): `. One reader serves all the questions of one asking and is closed
after it, so lines typed ahead answer the next questions. Each answer goes to `answers.md` as it is given, `By: person`, or
`By: recommended` for an empty line; then it logs `plan.answered` (`answers`: `id` and `by`, never the text) and
`halt.cleared`, as `fx resume` does, and prints `issue <n>: <k> answers written; fx run goes on with round <r>`. With
`--recommended`, or when standard input is not a terminal, it asks nobody and takes every recommended answer. On a run
that does not wait on fx-plan it is a usage error that says what the run waits on. `fx run` that comes to that wait
with standard input and output both a terminal does the same there and goes on with the next round in the same
process; otherwise it stops with exit code 4, its last line naming `fx answer <issue>`. `fx status` on such a run lists
the open questions under its rows, each with its recommended answer.

Any other station may end `ask` too, its `why` the question and the answer it would give, and the run waits on it.
`fx answer <issue>` on such a run prints the station (`fx-build phase 2 asks:`), the question as the station wrote it
and `Your answer (Enter: go on with the answer you proposed): `. With `--say <text>` the answer is the text and nobody
is asked; with `--recommended`, an empty line, or an input that is not a terminal and no `--say`, the answer is `Go on
with the answer you proposed.`. `--say` on a run that waits on fx-plan is a usage error: a plan has several questions.
The answer goes to `asked.md` in the run's folder, which the script alone writes (`src/asked.ts`), one block an answer:

```
### fx-build phase 2
Question: which file? I would take src/b.ts
Answer: take src/c.ts
By: person
```

`By: recommended` for the proposed answer. It logs `station.answered` (`station`, `phase`, `by`, never the text) and
`halt.cleared`, and prints `issue <n>: answer written; fx run goes on with <station>`. The station's input from then
on holds `### A person answered your question`: each question and answer given to that station and phase in this run,
the latest last, and that this is a decision to build on, not to ask again. `fx run` at a terminal asks there and goes
on in the same process, as for fx-plan; not at a terminal it stops with exit code 4. A station (and phase) that asks a
third time in one run is not asked again: the run halts, `<station> asked three times`, needing the point settled by
hand in the work order and the run started anew, or `fx resume` to let it try once more. `fx status` on a run that
waits on a station shows its question under the rows, and that `fx answer <issue>` answers it.

Once the plan is settled (`plan.settled` is in the log), the cut's input gains `### The plan a person settled`: the
plan's Facts and Decisions as they stand in the plan file (`src/settled.ts`), and the sentence that the decisions are
to be built and hold where they and the issue differ. The pull request's description gains `## Decisions` after "The
spec": a table `| Point | Decision | By |`, By `the issue`, `a person` or `recommended` (an answer in `answers.md` says
which; else the decision's source), and under it `<n> rounds of questions`, `<n>` the rounds the plan took. The
issue's comment has a row for fx-plan and, while the plan file reads, the plan as it stands under the table (see "The
issue comment"). A run with no settled plan, such as one on `feature`, has none of these: its cut is given what it
always was.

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

`fx-release` (`src/release.ts`) calls no model. It first halts when the run's branch holds no change against `from`
(or the base when the log has none): `nothing to release: no phase changed anything`, `needs`: `close the issue if it is
already fixed, or change the work order and start the run anew`. A bugfix run whose one phase needed no change ends
there. Otherwise five steps, in this order:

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
  updated, otherwise one is opened against `defaultBranch`, both in the home repository. Nothing is merged.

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

The profile keys it reads: `pr.link` (`Refs`, the default, or `Fixes`), the word of the description's first line,
`Refs #7`; when the issues live in another repository the line is `Refs owner/name#7` whatever `pr.link` says, for a
pull request in a fork closes no issue of another repository; `issues`, above; `merge`, `none` (the default) or `person`,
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
a number, the profile's `comment` is not `false` (default true) and the issue lives in the home repository: the line and its state (`running`,
`halted: <why>`, `waiting`, `done`), a row for each station and phase, the plan, the pull request and the cost so far.
The plan is `### The plan`, while the run's plan file reads and its last round passed the checks (a rejected or
unfinished round is not shown): `Round <n> of <N>` or `Settled in <n> rounds`, the decisions as a table
`| Point | Decision | By |` (By as in the pull request's description), while the run asks its questions `**Open**` with
each one's recommended answer and why and the line `Answer with fx answer <issue>, in the checkout the run is in.`,
then the facts folded in `<details>`. With no plan to show, a run that waits on fx-plan lists the open questions of its
last ask instead. A comment that would pass GitHub's limit (the one `src/fit.ts` holds the pull
request's description to) loses facts from the end, with a line that says how many were left out. It is
posted on the first of `run.started`, `station.finished`, `halt`, `wait`, `run.finished`, `plan.asked`, `plan.answered`
(`fx answer` too) and `plan.settled`, then updated; its id is
logged once (`comment.posted`), so a later process updates the same one. A failing `gh` never fails the run. When the
issue lives in another repository, as in a fork, the run posts no comment and says so once on stderr:
`fx: no comment on the issue: it lives in <repo>, not in this repository`.

## Commands

```
node .factory/fx.ts next <issue> [--line <line>]     print the decision, change nothing (no run, no line: says so)
node .factory/fx.ts run <issue> --line <line>        walk the line (--stub: no model; --stub-halt <station>)
                                                     --again: start the issue over; it removes the earlier run's
                                                     branch on origin (which closes a pull request still open from
                                                     it), the branch here, and the run's log, lock and folder, keeping
                                                     its comment on the issue; a work order and brief still as the script
                                                     wrote them from the issue go too and the issue is read anew, work.md
                                                     and brief.md written or changed by hand stay; refused for a run begun
                                                     on a branch that is not <branchPrefix><issue>
node .factory/fx.ts station <name> <issue> [--stub]  run one station by hand (refused while halted or waiting;
                                                     out of turn it is a manual run, which changes no standing);
                                                     fx-build takes --phase <id>, the next phase without it
node .factory/fx.ts status <issue>                   where the run stands, from the log; fx-build one row a phase
node .factory/fx.ts answer <issue> [--recommended] [--say <text>]  answer what the run waits on: the plan's open
                                                     questions (Enter takes the recommended one), or a station's one
                                                     question (Enter goes on with the answer it proposed; --say <text>
                                                     answers with the text); --recommended, or no terminal: those
node .factory/fx.ts resume <issue>                   clear a halt; the halted station runs again
node .factory/fx.ts gate <tier> [--issue <n>]        run a tier of the profile's gate (the script's checks, never a model's);
                                                     prints each step, exits 5 on a red or a not-run step
node .factory/fx.ts check                            the factory's own tests
node .factory/fx.ts help                             print the usage, as --help and -h do
```

All take `--cwd <dir>` for the target checkout. The profile is the file `FX_PROFILE` names when it is set and not empty, `profile.json` beside `fx.ts` otherwise.
Exit codes: 0 done or a station, 1 error, 2 usage, 3 halt, 4 wait, 5 a gate that is not ok.
A usage error prints the problem and `fx help shows the usage`; `fx` with no command prints the usage.
The real runner's binary is `FX_CLAUDE_BIN` (default `claude`); it is killed after the profile's
`stationTimeoutMinutes` (default 30), and may use the profile's `tools.allow` and not `tools.deny`. It is started
with `--output-format stream-json --verbose`, one JSON object a line as it works; the usage, the cost and `is_error`
come from the last line of type `result`, wherever it stands, and no such line is an error. Each tool the model uses
is printed by `fx run` and `fx station` as it happens, a dim indented line under the station: `    · Read app/src/lib/sort.ts`
(a file relative to the checkout, a command's first line, a pattern, or the tool's name). These lines are for the
eye: they are not in the log, and a line of the stream that does not read is skipped. One run at a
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
src/planfile.ts  fx-plan's plan.md: its title, facts and where each is from, decisions and open questions, read and checked
src/answers.ts   fx-plan's answers.md: an answer appended, the answers read back, the questions still open
src/planning.ts  fx-plan's round: its input, its checks and what the script decides after it
src/sources.ts   the sources a plan reads besides the issue and the code: run or checked, and listed for the round
src/settled.ts   a settled plan read for the cut and the pull request, with who decided each point
src/asked.ts     asked.md: a person's answers to a station's questions, appended and read back
src/answering.ts the person's answers to the plan's open questions or a station's question, written down, and the wait cleared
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
src/repos.ts     the home repository and the repository of the issues
src/restore.ts   put the tree back at a commit, clean, or stop
src/station.ts   one station: its attempts, the checks, the events
src/run.ts       the driver: next, run the station, log, repeat
src/cli.ts       the commands
src/gate.ts      the gate: a tier's steps run past a red one, the record in .tmp/factory/gate/
src/ports/       the edges: claude.ts (the real and the stub runner), exec.ts (a shell command), git.ts,
                 github.ts (an issue, its comments and the branch's pull request, through gh),
                 person.ts (a question put to the person at the terminal)
stations/        one prose file per station
test/            one test file per module: cd .factory && node --test 'test/*.test.ts'
test/fixtures/profile.json  the profile the tests run on
```

No dependencies and no install: Node 22.18+ runs the TypeScript directly.
