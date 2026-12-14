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
The suggestions open here: put the agent into your codebase. The ground comes first: the files the agent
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
The rules behind every station: verify ends in evidence, e2e drives the real app, review is someone else's,
a mistake fixed once is caught by the gate after, and merging has written rules.

---

## Codebase setup

<div class="setup four">
<div class="rule"><div class="glyph">⧉</div><p>A typed contract at every boundary</p><div class="chips"><code>TypeScript interfaces</code><code>Pydantic</code><code>Protobuf</code></div></div>
<div class="rule"><div class="glyph">◉</div><p>Senses: the agent checks the real system through MCP</p><div class="chips"><code>the logs</code><code>the docs</code><code>the live schemas</code></div></div>
<div class="rule"><div class="glyph">▶</div><p>e2e rules: a suite that does not grow without end</p><div class="chips"><code>one per user journey</code><code>a bug, lowest level</code><code>a fixed budget</code></div></div>
<div class="rule"><div class="glyph">⊘</div><p>Avoid comments in the code</p><div class="chips"><code>a type</code><code>a test</code><code>a lint rule</code></div></div>
</div>

Note:
What the codebase gives the agent. Clean boundaries: less to guess, and a wrong guess fails at compile
time. Senses: the agent checks the real system instead of guessing it. e2e rules: one e2e test per user
journey, not per bug; a bug's reproduction at the lowest level that shows it; a fixed e2e budget. The e2e rules
are to be discussed. No comments: a comment is a claim nothing checks, and the next agent reads it as truth; a
constraint becomes a type, a test or a lint rule.

---

## Factory setup

<div class="setup three">
<div class="rule"><div class="glyph">⚙</div><p>Use deterministic code where you can</p><div class="chips"><code>the script runs the line</code><code>make gate</code><code>make impact</code></div></div>
<div class="rule"><div class="glyph">✦</div><p>An LLM only if you need it</p><div class="chips"><code>plan</code><code>build</code><code>review</code></div></div>
<div class="rule"><div class="glyph">↗</div><p>Evaluate the factory on price, time and efficiency; improve it from the data</p><div class="chips"><code>$ per pull request</code><code>minutes per pull request</code><code>review rounds</code></div></div>
</div>

Note:
What the factory itself is made of. Deterministic code runs the line, the gate and the impact: the same
input, the same result, no tokens. The LLM only where judgement is needed: planning, building, reviewing. And the
factory is measured like any software: its price, its time, its rounds per change, and improved from that data.

---

## Models to choose

<div class="setup three models">
<div class="rule"><div class="glyph">●●●</div><h4>plan</h4><p>high reasoning</p><div class="chips"><code>Fable</code><code>Opus</code><code>Sol</code><code>Astra</code></div></div>
<div class="rule"><div class="glyph">●○○</div><h4>build</h4><p>less reasoning</p><div class="chips"><code>Sonnet</code><code>Luna</code><code>Qwen</code></div></div>
<div class="rule"><div class="glyph">●●○</div><h4>review/fix</h4><p>review: high · fix: less</p><div class="chips"><code>review: Opus, Sol</code><code>fix: Sonnet, Luna</code></div></div>
</div>

Note:
Each station gets the model it needs. The plan takes the most reasoning: it decides what gets built. The build
follows a spec with Verify lines, so less reasoning is enough, and cheaper. The review needs a strong model, and a
different one from the builder's; the fix is narrow, so a lighter model does it.

---

## Agent sandboxing

<table class="sandbox">
<tr><th></th><th>secure</th><th>fast</th><th>easy to set up</th><th></th></tr>
<tr><td>no sandbox</td><td><span class="no">✗</span></td><td><span class="ok">✓</span></td><td><span class="ok">✓</span></td><td>the simplest</td></tr>
<tr><td>a tool allowlist</td><td><span class="mid">~</span></td><td><span class="ok">✓</span></td><td><span class="ok">✓</span></td><td>limits the commands, not what they touch</td></tr>
<tr><td>the cloud</td><td><span class="ok">✓</span></td><td><span class="ok">✓</span></td><td><span class="ok">✓</span></td><td>not your machine, nothing to protect</td></tr>
<tr><td>Docker</td><td><span class="ok">✓</span></td><td><span class="no">✗</span></td><td><span class="mid">~</span></td><td>high security, but slower</td></tr>
<tr><td>the OS sandbox</td><td><span class="ok">✓</span></td><td><span class="ok">✓</span></td><td><span class="no">✗</span></td><td>secure and fast, hard to configure</td></tr>
</table>

<p class="os-sandbox">macOS <code>sandbox-exec</code> · Linux <code>bubblewrap</code>: writes only in the repository, the network on an allowlist, no push, secrets unreadable</p>

Note:
An unattended agent runs commands nobody reads first. Five ways to hold it: none, a tool allowlist, the cloud,
Docker, the OS's own sandbox. The demo's factory uses the tool allowlist: the agent gets the tools it needs, and no
push and no gh. The OS sandbox is the next step on a laptop: Seatbelt on macOS, bubblewrap on Linux. There, each run
first proves a write outside the repository is refused, and a worker whose sandbox cannot start does not run.

---

## Parallel agents

<div class="parallel">
<div><h4>one worktree per issue</h4>
<pre class="term"><code><span class="p">$</span> git worktree add ../bites-1 -b fx/1
<span class="p">$</span> git worktree add ../bites-5 -b fx/5
<span class="p">$</span> git worktree add ../bites-13 -b fx/13</code></pre></div>
<div class="arrow">→</div>
<div><h4>rules to integrate them</h4>
<ul>
<li>one at a time, main merged in first</li>
<li>a conflict: fixed rules, or halt and ask you</li>
<li>bump the version, write the changelog</li>
<li>the gate runs again after the merge</li>
</ul></div>
</div>

Note:
One line per issue, many at once: each agent gets its own git worktree, its own folder and branch, so no two
agents write the same files. The hard part is bringing them back: integrate one version at a time with main merged in
first, resolve a conflict by fixed rules or halt and ask, bump the version, and run the gate again on the result.

---

## Human attention

<p class="lead">Your attention is limited. The factory can run on its own. Spend your attention where it matters.</p>

<div class="cards">
<div class="card you"><h3>Your attention</h3><ul><li>the plan: the grilling</li><li>the risky changes: auth, money, the schema</li><li>the trend</li></ul></div>
<div class="card agent"><h3>Autonomous runs</h3><ul><li>bugs with a reproduction</li><li>refactoring with the behaviour locked</li><li>docs, dependencies</li></ul></div>
</div>

Note:
The attention span a person has is limited. The factory runs autonomously, so the person picks what gets
their attention: the important things get it, the rest runs on its own and the merge rules decide what needs a look.

---

## Drawbacks

<div class="setup four">
<div class="rule"><div class="glyph">⏱</div><p>A line takes longer than one prompt: every gate, every review round runs</p><div class="chips"><code>the price of the quality</code></div></div>
<div class="rule"><div class="glyph">⇉</div><p>Many lines in parallel, on many issues: the laptop's CPU hits its limit</p><div class="chips"><code>the cloud</code><code>or a new laptop</code></div></div>
<div class="rule"><div class="glyph">◌</div><p>You lose track of what is going on in the codebase</p><div class="chips"><code>the change impact trend</code><code>code quality reviews</code><code>architecture reviews</code><code>e2e tests</code></div></div>
<div class="rule"><div class="glyph">✎</div><p>Not every change needs a factory</p><div class="chips"><code>a prototype</code><code>a one-off script</code><code>a spike</code><code>→ just a prompt</code></div></div>
</div>

Note:
What we might not like. A line is slower than one prompt: the gate, the review rounds and the e2e all run, and
that time is what the quality costs. Once there is a line, you want it on many issues at once: every version runs its
own gates and tests on the laptop, and the CPU becomes the limit. The way out: the cloud, or a new laptop. And you
lose track of what is going on in the codebase: you no longer wrote it. The way back: the change impact trend,
regular reviews of the code quality and the architecture, and e2e tests that say what the app does. And not every
change needs a factory: a prototype, a one-off script, a spike: just use a prompt, as both ends of the meme say.
