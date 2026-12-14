# build-a-software-factory

**Can your agent run the playbook? Software Factories.** A talk at the Thessaloniki AI Builders Meetup, 14 December 2026.

[![The title slide: Can your agent run the playbook? Software Factories](docs/images/slides.jpg)](https://alxb1t.github.io/build-a-software-factory/)

## The slides

The slides are in [reveal.js](https://revealjs.com/), one Markdown file per part of the talk in
[`slides/src/parts/`](slides/src/parts/).

```sh
cd slides
npm install
npm run dev      # open the URL it prints; press S for the speaker notes
npm run build    # a static site in slides/dist
```

Online: <https://alxb1t.github.io/build-a-software-factory/>, deployed by
[`.github/workflows/slides.yml`](.github/workflows/slides.yml) on every push that touches `slides/`.

## The demo app

**Thessaloniki Bites**, a street food delivery menu in Next.js, in [`app/`](app/): the app the factory works on.
Its bugs and features are the [issues](https://github.com/alxb1t/build-a-software-factory/issues).

![Thessaloniki Bites: the menu page](docs/images/app.jpg)

```sh
cd app
npm install
npm run dev      # open the URL it prints
npm test
```

## The factory

A small software factory lives in [`.factory/`](.factory/): a script decides what happens next, and a model is called only to do one station. It takes an issue of this repository to an open pull request.

A line is a sequence of stations. The script walks an issue down the line; a model does one station at a time, and the script checks each result itself before it goes on.

**bugfix**, for an issue that reports a fault:

```
  issue                       node .factory/fx.ts run 1 --line bugfix
    │
    ▼
  ┌─────────────┐  a model     writes a failing test, then the fix: one commit
  │ fx-build    │  the script  checks it: the test is red without the fix and
  └──────┬──────┘              green with it, the gate passes, no other change
         ▼
  ┌─────────────┐  a model     makes the change smaller, or leaves it as it is
  │ fx-simplify │  the script  drops that work if any check fails
  └──────┬──────┘
         ▼
  ┌─────────────┐  a model     reviews and changes nothing; another one fixes
  │ fx-converge │  the script  holds each fix to the build's checks, two rounds
  └──────┬──────┘
         ▼
  ┌─────────────┐  the script  brings main in, runs the whole gate, measures the
  │ fx-release  │              change, takes the screenshots, pushes the branch
  └──────┬──────┘
         ▼
  pull request                 nothing is merged: that is yours
```

**feature**, for an issue that asks for something new. One station more, at the start, and the build runs once for each phase:

```
  issue                       node .factory/fx.ts run 20 --line feature
    │
    ▼
  ┌─────────────┐  a model     turns the issue into an OpenSpec change: the
  │ fx-cut      │              behaviour, its scenarios, the phases to build
  └──────┬──────┘  the script  checks the change; its phases are the plan
         ▼
  ┌─────────────┐  a model     builds one phase: a failing test, then the code
  │ fx-build    │◀─┐
  └──────┬──────┘  │ the script  checks the phase, ticks it, starts the next one
         ├─────────┘
         ▼
  fx-simplify ─▶ fx-converge ─▶ fx-release ─▶ pull request      as in bugfix
```

**planned**, a feature that asks you first:

```
  issue                       node .factory/fx.ts run 13 --line planned
    │
    ▼
  ┌─────────────┐  a model     reads the issue and the code and writes down the
  │ fx-plan     │◀─┐           facts, what is decided, and what is still open
  └──────┬──────┘  │ the script  asks you each open question in the terminal;
         ├─────────┘             Enter takes the recommended answer; then again,
         ▼                       until nothing is open
  fx-cut ─▶ fx-build ─▶ fx-simplify ─▶ fx-converge ─▶ fx-release ─▶ pull request
```

You need Node 22.18 or later, `git`, the GitHub CLI `gh` signed in, and Claude Code (`claude`) signed in. Then, once:

```sh
(cd app && npm ci)        # the app and its tests
(cd .metrics && npm ci)    # the change impact report
(cd .shots && npm ci && npx playwright install chromium)    # optional: screenshots in the pull request
```

Run an issue, from the repository's root, on a clean tree:

```sh
node .factory/fx.ts run 7 --line bugfix      # a bug: issues 1 to 12
node .factory/fx.ts run 20 --line feature    # a feature: issues 13 to 20
node .factory/fx.ts run 13 --line planned    # a feature, after it asks you its open questions
node .factory/fx.ts run 7 --line bugfix --again   # start issue 7 over: its branch and pull request go
node .factory/fx.ts status 7                 # where a run stands
```

A run works on its own branch, `fx/<issue>`, cut from `main`. It stops by itself when a person is needed, and says what it needs; `node .factory/fx.ts resume 7`, then `run 7` again, goes on from there. To throw a run away and begin the issue anew, add `--again`: it deletes the run's branch, here and on GitHub, which closes its pull request. On the line `planned` it first reads the issue and the code and asks you what is undecided, each question with a recommended answer that Enter takes. It ends on an open pull request and merges nothing. How it works, station by station, is in [`.factory/README.md`](.factory/README.md).

In a fork it works the same: fork this repository, clone your fork and run an issue. The issue is read from this repository, the branch is pushed to your fork, and the pull request opens in your fork, against its `main`.

The dish photos are from [Pexels](https://www.pexels.com), credited in
[`app/public/photos/CREDITS.md`](app/public/photos/CREDITS.md).
