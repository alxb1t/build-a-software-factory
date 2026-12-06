## The factory's lines

```
prod monitoring ──▶ bug issue ──▶ bugfix line ──┐
research ──▶ decision ──▶ feature line ─────────┼──▶ PR ──▶ prod ──┐
metrics trend ──▶ hotspot ──▶ refactoring line ─┘                  │
        ▲                                                          │
        └──────────────────── logs, metrics ◀──────────────────────┘
```

Note:
Draft. The teaser: all the lines at once, and how they feed each other. The person's drawing replaces this.

---

## The bugfix line

```
bug issue → reproduce: a failing test → plan the fix → build: TDD, gate green
               └─ can't reproduce → HALT: ask on the issue          │
you: evidence / auto-merge ◀ PR + change impact ◀ verify ◀ review/fix rounds
```

One basic example. Your project has its own stations.

Note:
Draft. The answer: one line in full, the bug from the beginning of the talk. The person's drawing replaces this.

---

## What the process gives

| promise | what delivers it |
|---|---|
| a predictable result | a work order, and one gate |
| reliable, testable | a check by fresh eyes; evidence |
| autonomous | a script that runs the line, and halts instead of guessing |
| a known price | the same stations for every change |

Note:
Draft. The four promises, and the mechanism behind each.

---

## Let's start one

A bug issue on GitHub → the factory

We come back to it at the end.

Note:
Draft. Start the live run here, now that the room knows the line. It runs while we go through the line station by
station.
