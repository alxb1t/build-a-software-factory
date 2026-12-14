# How the factory works

A page to read in three minutes. The detail is in [the README](../README.md).

## The idea

- A script decides what happens next and checks every result itself.
- A model is called only to do one station, as one fresh `claude -p` process.
- A station's "done" is a claim in a file, never the fact.

## The three lines

`bugfix`: one phase, written from the GitHub issue.

```
┌──────────┐   ┌─────────────┐   ┌─────────────┐   ┌────────────┐
│ fx-build │──▶│ fx-simplify │──▶│ fx-converge │──▶│ fx-release │
└──────────┘   └─────────────┘   └─────────────┘   └────────────┘
  model          model             model             the script
  a commit       a commit, or      fix commits       a pull request
                 none              or none

  node .factory/fx.ts run <issue> --line bugfix
```

`feature`: the issue is cut into a change first, then built a phase at a time.

```
┌────────┐  ┌──────────┐  ┌─────────────┐  ┌─────────────┐  ┌────────────┐
│ fx-cut │─▶│ fx-build │─▶│ fx-simplify │─▶│ fx-converge │─▶│ fx-release │
└────────┘  └──────────┘  └─────────────┘  └─────────────┘  └────────────┘
  model       model         model            model            the script
  a change    a commit a    a commit,        fix commits      a pull
              phase, ticked or none          or none          request
              by the script

  node .factory/fx.ts run <issue> --line feature
```

`planned`: a plan settled with a person, then the stations of `feature`.

```
┌─────────┐   ┌────────┐   ┌──────────────────────────────────────────┐
│ fx-plan │──▶│ fx-cut │──▶│ fx-build ▶ fx-simplify ▶ fx-converge ▶   │
└─────────┘   └────────┘   │ fx-release                               │
  model         model      └──────────────────────────────────────────┘
  plan.md,      a change     as in feature
  no commit

  node .factory/fx.ts run <issue> --line planned
```

## One station

Every model station goes through the same loop.

```
┌──────────────────────────┐
│ the script builds input  │◀───────────────────────────────┐
└────────────┬─────────────┘                                │
             ▼                                              │
┌──────────────────────────┐                                │
│ one fresh model process  │                                │
└────────────┬─────────────┘                                │
             ▼                                              │
┌──────────────────────────┐                                │
│ <station>.outcome.json   │  no file is a halt             │
└────────────┬─────────────┘                                │
             ▼                                              │
┌──────────────────────────┐  failed   handed back, with    │
│ the script's own checks  │─────────▶ what was rejected, ──┘
└────────────┬─────────────┘           on models.escalate
             │                         (attempts, default 2)
             │ passed                  failed again: a halt
             ▼
        the next station
```

| Station | Given | Must leave | Checks |
|---|---|---|---|
| fx-plan | the issue, the sources, the plan and answers so far, the round | `plan.md`; no commit | `no-change`, `clean`, `plan`, `facts`, `answered` |
| fx-cut | the issue, the folder for changes, the rules | a change: `proposal.md`, `specs/`, `tasks.md` | `clean`, `commit`, `branch`, `attribution`, `change`, `tasks`, `only-the-change`, `validate` |
| fx-build | the phase, the work order, the base, the gate | a commit, or `noChange` | `clean`, `commit`, `branch`, `attribution`, `tasks-kept`, `comments`, `proof`, `gate` |
| fx-simplify | the commit the change starts from | a commit or none | `clean`, `history`, `branch`, `attribution`, `comments`, `tasks-kept`, `gate` |
| fx-converge review | the diff, the round, earlier findings | `findings-<round>.json`; nothing changed | HEAD unmoved, tree clean, findings read |
| fx-fix | the must-fix findings | a verdict each, commits | as fx-simplify |
| fx-release | (no model) | a pushed branch, a pull request | the whole gate |

`proof` runs only with the profile's `test` key on a phase that needs a test. `gate` on fx-simplify and fx-fix runs
only when HEAD moved. fx-simplify gets one try and never halts: a failure drops its work, `nothing kept`.

## The plan's questions

```
          ┌───────────────────────────────────────────────┐
          ▼                                               │
┌───────────────────┐   ┌──────────────────────────────┐  │
│ round n: fx-plan  │──▶│ plan.md: Facts, Decisions,   │  │
│ reads plan.md and │   │          Open                │  │
│ answers.md        │   └──────────────┬───────────────┘  │
└───────────────────┘                  ▼                  │
                        Open empty? ── yes ──▶ settled ──▶ fx-cut
                               │ no
                               ▼
                 ┌────────────────────────────┐           │
                 │ the person, in the terminal│           │
                 │ (fx answer, or fx run      │           │
                 │ itself); Enter takes the   │           │
                 │ recommended answer         │           │
                 └─────────────┬──────────────┘           │
                               ▼                          │
                        answers.md (the script) ──────────┘
```

The last round (`plan.rounds`, default 3) asks nothing more: it settles each open point by its recommended answer.
Before each round the script runs the profile's `plan.sources` commands and lists them in the input; each fact in
`plan.md` says where it is from, a file of the checkout or a source, and the `facts` check holds it to that.

## The review

```
round 1..converge.rounds (default 2)
┌───────────────────────┐   no must-fix
│ review: changes       │──────────────────────────▶ done
│ nothing, writes       │
│ findings-<round>.json │
└──────────┬────────────┘
           │ must-fix findings (can-wait ones are noted)
           ▼
┌───────────────────────┐
│ fix: a verdict each,  │──▶ next round, if one is left
│ held to the build's   │
│ checks, no proof      │
└───────────────────────┘
```

After the last round's fix there is no further review.

## The release

```
┌──────────────────┐  ┌───────────┐  ┌──────────┐  ┌──────┐  ┌──────────────┐
│ bring in the     │─▶│ the whole │─▶│ evidence │─▶│ push │─▶│ pull request │
│ default branch   │  │ gate      │  │ commands │  │      │  │ opened or    │
│ (rebase, or a    │  │ (whole)   │  │          │  │      │  │ updated      │
│ merge if pushed) │  └───────────┘  └──────────┘  └──────┘  └──────────────┘
└──────────────────┘
```

The description is written from the run's log: `Refs #<issue>` (or `Fixes`), then the spec and its phases, the
plan's decisions, what it does, how it was checked, the review, the gate, a section for each evidence command and
the run's table of model processes and their cost. Nothing is merged.

## Where a run's state lives

```
<checkout>/.tmp/factory/runs/
├── <issue>.jsonl            the event log, written by the script only
├── <issue>.lock             one run at a time
└── <issue>/
    ├── work.md, brief.md    the work order and the issue
    ├── plan.md, answers.md  fx-plan's rounds
    ├── sources/             the output of the plan's command sources
    ├── asked.md             a person's answers to the other stations' questions
    ├── <station>.outcome.json
    ├── findings-<round>.json
    └── evidence-<n>.md, evidence-<n>.log
```

- A **halt** stops the run: fix the cause, then `fx resume <issue>`; the halted station runs again.
- A **wait** is a question to a person, the plan's or a station's: `fx answer <issue>`, then `fx run` again. A station
  that asks a third time in one run halts instead.
- An interrupted run goes on with `fx run` again, from where the log says it stopped.
- `fx run <issue> --line <line> --again` starts the issue over: the run's branch on `origin` and here, its log and its
  folder are removed, and the new run updates the same comment on the issue. A work order and brief the script wrote from
  the issue go too and the issue is read anew, as long as both are still as written (`work.from-issue` beside them holds
  their hash); `work.md` and `brief.md` written or changed by hand stay.

Exit codes: 0 done, 1 error, 2 usage, 3 halt, 4 wait, 5 a gate that is not ok.

## What differs between repositories

Everything in `profile.json`; nothing else names a repository.

| Key | What it is for |
|---|---|
| `defaultBranch`, `branchPrefix` | where a run's branch starts, and its name |
| `gate` | the commands of each tier: `phase` after a station, `whole` at release |
| `models` | the model of each station; `escalate` for a later try |
| `attempts` | tries of a station before a halt |
| `test` | which files are tests, and the command that runs them, for `proof` |
| `rules` | the repository's own rules, given to every station |
| `converge.rounds`, `plan.rounds` | the rounds of review and of questions |
| `spec` | where changes live, and the command that validates one |
| `evidence` | commands whose output goes into the pull request |
| `issues`, `pr.link`, `comment` | where the issues are, the word before one, the issue comment |
