# change-impact

What a branch does to the code, measured by deterministic tools and printed as markdown for a pull request's
description. Nothing here is a gate: the numbers are read, by a person and by the work that refactors.

## Command

Run from the repository root, on a clean tree, after the checks pass:

```
npm --prefix .metrics run impact
```

It prints the block on standard output, and nothing else; each step goes to standard error. It exits 0 with the
block, and 1 with a message when the config is missing or the default branch cannot be found.

It compares the working tree with its merge base with the default branch (`origin/HEAD`, or `origin/main` when the
remote names none). The head is measured where it is, uncommitted changes included (the block then says so); the
base is measured in a checkout of its own in a temporary folder, which is removed. When the change touches no
measured file, the block is one line. The block has no heading of its own: the script that puts it into a pull
request adds one above it.

On this repository the command takes 4 to 7 seconds: the head and the base each take about two, the test run the most.

`npm --prefix .metrics test` type-checks the package and runs its own tests: about 30 seconds.

## Config

`metrics.config.json`, at the repository root, says what is measured:

```json
{
  "code": ["app/src"],
  "testFile": "(^|/)__tests__/|\\.test\\.(ts|tsx)$",
  "extensions": [".ts", ".tsx"],
  "vitest": "app",
  "tsconfig": "app/tsconfig.json"
}
```

| key | it says |
|---|---|
| `code` | the folders whose files are measured, from the root |
| `testFile` | a regular expression on a file's path from the root: a file it matches is a test, any other is production code |
| `extensions` | the kinds of file read; a declaration file (`.d.ts`) never is |
| `vitest` | optional: the folder whose own vitest runs the tests, from that folder, with v8 coverage. That folder needs `@vitest/coverage-v8` beside its vitest. Without the key the block has no coverage |
| `tsconfig` | optional: the tsconfig whose `paths` resolve the code's imports (an alias such as `@/`), from the root. Without the key the block has no coupling rows |

## The block

- **The lead**: the changed production lines the tests ran (and the lines they did not), the cognitive complexity of
  the functions the change touched before and after, the duplicated production lines before and after, and the size
  of the change in production lines against test lines.
- **The whole project**: every total at base and at head with the difference, a dash where nothing moved, in groups:
  size, complexity, duplication, coupling, hygiene, tests. A value that could not be measured is `n/a`, with the
  reason in a line under the table. The coverage of the changed lines has no value at base.
- **What the change touched**: the production functions and files the changed lines are in, with their lines of code
  and complexity before and after, and whether a file is among the top five hotspots. One where nothing moved is
  named in a line, not given a row. A function is paired
  with its earlier self by file, name and place among the functions of that name, so a new function of a common name
  before an old one shows false changes.
- **Hotspots**: the five files of the head with the highest score, or one line when fewer than five commits changed
  the code in the window.

## What is measured

Two sets, production code and tests, over the files of the config's folders and extensions that git tracks or does
not ignore.

| metric | tool | notes |
|---|---|---|
| function length, file length | ESLint `max-lines-per-function`, `max-lines` | lines of code: blank lines and comments are skipped. A function's length holds the functions declared inside it |
| cognitive complexity | `eslint-plugin-sonarjs` | the function's own: what its inner functions hold is counted in them |
| cyclomatic complexity | ESLint `complexity` | |
| name, parameters | a rule of this package, `src/lint.ts` | read from the syntax tree |
| explicit `any` | `@typescript-eslint/no-explicit-any` | |
| duplication | jscpd | exact copies, its defaults; the two sets are scanned apart. A `.ts` and a `.tsx` file are two languages to jscpd, so a copy between them is not found |
| coupling | dependency-cruiser | production modules only, run from the tsconfig's folder so that its paths resolve; type-only imports count. *Modules in an import cycle* counts the modules that import, directly or not, one that imports them; *mean fan-out* is the measured modules a module imports, on average |
| hotspots | `git log --numstat` | a file's commits in the 90 days before the measured commit (merges left out, a moved file keeps its earlier commits), times its cognitive complexity. Uncommitted changes are not commits |
| suppressions | a text scan | `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck` comments |
| line coverage, tests | the measured repository's vitest with `@vitest/coverage-v8` | a line counts when a statement starts on it, as istanbul counts lines; a file no test loads counts as not covered. A failing test does not stop the report. The tests skipped or to do are vitest's own counts; the suite's time is the run's wall clock with coverage on, and moves by a few tenths from run to run |
| coverage of the changed lines | `src/changed-lines.ts` | the production lines `git diff -U0 -M` adds since the merge base (a file git does not track yet counts whole), against the head's `coverage-final.json`. Only a line a statement starts on counts |

The lint rules run from the config in `src/lint.ts` with every threshold at 0, so each rule reports each function
with its value, and `src/functions.ts` joins the reports into one row a function. The parser reads JSX in a `.tsx`
file. Inline `eslint-disable` comments are not honoured. The counts "over the limit" use the lines in
`src/static.ts` (`LIMITS`): 150 lines a function, 800 a file, cognitive 15, cyclomatic 20.

## What a run leaves

Only `.metrics/out/`, which git ignores: the tools' own reports, for the head and, under `out/base/`, for the base.
Nothing is committed and no earlier run is needed.

## How it is built and tested

`.metrics/` is a package of its own, with its own `package-lock.json`: `npm install` inside it. Its tools are its own
dependencies; only the test run uses the measured repository's vitest. `.npmrc` keeps npm's own lines off standard
output.

Each collector in `src/` is a function that reads a tool's report and a thin run of that tool. `src/__tests__/` holds
the tests: the readers on reports written by hand, and the runs on small trees written into a temporary folder, with
the real ESLint, jscpd, dependency-cruiser, git and vitest. The command itself is run in a scratch repository too.

## In another TypeScript repository

1. Copy `.metrics/` to the root of the repository and run `npm install` in it. Keep the folder's name: what a run
   leaves goes to `.metrics/out/`.
2. Write `metrics.config.json` at the root, with your folders, test pattern and extensions, and the tsconfig for
   coupling.
3. For coverage, name in `vitest` the folder whose vitest runs your tests, and add `@vitest/coverage-v8` of the same
   version to that folder's dev dependencies. Leave the key out to go without.
4. Fetch the default branch, so that the merge base can be found.
