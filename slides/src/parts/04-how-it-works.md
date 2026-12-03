## The line

`issue → work order → build → converge → verify → you`

One basic example. Your project has its own stations.

Note:
Draft. Part 4, How it works: 8 minutes, slides 10–17. The stations here are the ones the live run passes.

---

## The work order

```
## 1. Sort prices as numbers
- [ ] Parse the price before sorting
      Verify: €20 is listed before €100 in "sort by price"
```

A spec and tasks, each with a `Verify:` line.

Note:
Draft. The work order: what to build, and how we know it is done.

---

## Build, and the gate

```
$ npm run gate
lint ✓   types ✓   tests ✓
```

The builder works until the one gate is green.

Note:
Draft. One gate, in one place.

---

## Converge: nobody grades their own work

`build ──▶ fresh reviewers ──▶ findings ──▶ fix ──▶ check again`

Note:
Draft. The check is done by workers who did not write the code.

---

## Verify: evidence, not code

- a screenshot
- a video
- an ASCII diagram
- a table

You decide from evidence you can read in a minute.

Note:
Draft. e2e is part of verify; what matters is what it hands the person.

---

## Change impact

| | before | after | Δ |
|---|---|---|---|
| test coverage | | | |
| complexity | | | |
| layer rules broken | | | |
| size of the change | | | |
| lint and type warnings | | | |
| price of the version | | | |
| complexity of the version | | | |

Note:
Draft. Every pull request shows where the numbers move. The metrics are to be refined.

---

## The trend

Many pull requests, one direction.

A big mistake or a broken architecture shows here before it lands.

Note:
Draft. This is the strategy level: you read the trend, not the lines. A chart goes here.

---

## The halt

When the line is not sure, it stops and asks.

It does not guess.

Note:
Draft. A halt is the line working.
