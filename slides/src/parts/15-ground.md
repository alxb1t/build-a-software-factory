## How to start

1. Write down the process you already follow
2. Mark each step: tactics or strategy
3. Give every tactical step a check the agent cannot grade itself
4. Start with one line: bugfix

Note:
Draft. The final section opens: how to start on your own project. The method, then where to begin in the codebase.

---

## Where to begin: put the agent into your codebase

- `Makefile`: one way to install, run, check
- `AGENTS.md`: where things are, the rules, how to work here

Note:
Draft. After the deep dive: how to do it yourself. The ground comes first: the files the agent reads before any
line runs.

---

## The ground: docs the agent reads

- `ARCHITECTURE.md`: the layers, and what may call what
- `REVIEW.md`: what a reviewer checks
- `THREAT_MODEL.md`: what we protect, from whom
- `CONTRIBUTING.md`: how a change lands

Note:
Draft. What breaks without it · the file · the question the room asks.

---

## What to avoid

- one giant prompt for the whole change
- an agent grading its own work
- a loop without a cap
- skipping the gate "just this once"
- auto-merge without written rules
- comments as the truth: make it a type, a test or a lint

Note:
Draft. The agent's proposals, for the person to keep, cut or reword: each is a mistake the stations prevent.

---

## Clean boundaries

TypeScript interfaces · Pydantic · Protobuf

A typed contract at every boundary: the agent knows what goes in and what comes out.

Note:
Draft. Clean boundaries help the agent do the task effectively: less to guess, and a wrong guess fails at compile
time. What breaks without it · the file · the question the room asks.

---

## Give the agent senses

Connect the agent through MCP to:

- the logs
- the docs
- the live schemas

Note:
Draft. The agent checks the real system instead of guessing it. What breaks without it · the file · the question the
room asks.

---

## e2e rules: a suite that does not grow without end

Note:
Draft. The rules are to be discussed. What breaks without it · the file · the question the room asks.
