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
