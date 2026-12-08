## The ground: docs the agent reads

<div class="repo">
<div class="repo-head"><span class="branch">main</span> <span>6 files</span></div>
<div class="row"><svg viewBox="0 0 16 16"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3" /></svg><span class="name">AGENTS.md</span><span class="why">where things are, the rules, how to work here</span></div>
<div class="row"><svg viewBox="0 0 16 16"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3" /></svg><span class="name">ARCHITECTURE.md</span><span class="why">the layers, and what may call what</span></div>
<div class="row"><svg viewBox="0 0 16 16"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3" /></svg><span class="name">CONTRIBUTING.md</span><span class="why">how a change lands</span></div>
<div class="row"><svg viewBox="0 0 16 16"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3" /></svg><span class="name">Makefile</span><span class="why">one way to install, run, check</span></div>
<div class="row"><svg viewBox="0 0 16 16"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3" /></svg><span class="name">REVIEW.md</span><span class="why">what a reviewer checks</span></div>
<div class="row"><svg viewBox="0 0 16 16"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3" /></svg><span class="name">THREAT_MODEL.md</span><span class="why">what we protect, from whom</span></div>
</div>

Note:
Draft. The suggestions open here: put the agent into your codebase. The ground comes first: the files the agent
reads before any line runs.

---

## Agent setup

<div class="setup">
<div class="rule"><div class="glyph">✓</div><p>Done means proven with evidence of testing</p><div class="chips"><code>before.png</code><code>after.png</code></div></div>
<div class="rule"><div class="glyph">⌖</div><p>The agent uses the software as a real person would</p><div class="chips"><code>a real browser</code><code>real clicks</code></div></div>
<div class="rule"><div class="glyph">⇄</div><p>The builder agent never grades its own work</p><div class="chips"><code>model A builds</code><code>model B reviews</code></div></div>
<div class="rule"><div class="glyph">↻</div><p>Every correction becomes a check</p><div class="chips"><code>finding → test</code><code>finding → lint</code></div></div>
<div class="rule"><div class="glyph">⑂</div><p>Rules for what can be auto-merged and what needs a human check</p><div class="chips"><code>auto: docs, deps</code><code>human: auth, money</code></div></div>
</div>

Note:
Draft. The rules behind every station: verify ends in evidence, e2e drives the real app, review is someone else's,
a mistake fixed once is caught by the gate after, and merging has written rules.

---

## Codebase setup

<div class="setup three">
<div class="rule"><div class="glyph">⧉</div><p>A typed contract at every boundary</p><div class="chips"><code>TypeScript interfaces</code><code>Pydantic</code><code>Protobuf</code></div></div>
<div class="rule"><div class="glyph">◉</div><p>Senses: the agent checks the real system through MCP</p><div class="chips"><code>the logs</code><code>the docs</code><code>the live schemas</code></div></div>
<div class="rule"><div class="glyph">▶</div><p>e2e rules: a suite that does not grow without end</p><div class="chips"><code>one per user journey</code><code>a bug at its lowest level</code><code>a fixed budget</code></div></div>
</div>

Note:
Draft. What the codebase gives the agent. Clean boundaries: less to guess, and a wrong guess fails at compile
time. Senses: the agent checks the real system instead of guessing it. e2e rules: one e2e test per user
journey, not per bug; a bug's reproduction at the lowest level that shows it; a fixed e2e budget. The e2e rules
are to be discussed.
