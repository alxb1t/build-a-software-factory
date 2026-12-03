## Swap the loop

```
 you: intent        agent: tactics (loop #1)           you: acceptance
┌──────────┐   ┌──────────────────────────────┐   ┌──────────────────┐
│ issue /  │──▶│ build → check → fix → verify │──▶│ evidence → PR ok │
│ spec     │   │      (gated, repeatable)     │   │                  │
└──────────┘   └──────────────────────────────┘   └──────────────────┘
```

Note:
Draft. Part 3, Swap the loop: 3 minutes, slides 7–9. Not "replace the person": split the person.

---

## Tactics and strategy

- **Tactics:** a function, a module, a fix
- **Strategy:** the architecture, what to build, what to accept

**The process you already follow can be built for an agent.
It runs the tactics; you do the strategy.**

Note:
Draft. The one thought, first time: stated.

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
