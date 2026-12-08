<!-- diagram: bugfix-line build-station -->

Note:
Draft. The map: where we are on the line.

---

## Build

<div class="pair">
<div>
<h4>the spec, being built</h4>
<pre><code>## 1. Sort prices as numbers
- [<span class="fragment" data-fragment-index="2">x</span>] 1.1 Parse the price before sorting  <span class="fragment" data-fragment-index="2">gate ✓</span>
- [<span class="fragment" data-fragment-index="3">x</span>] 1.2 Items without a price go last   <span class="fragment" data-fragment-index="3">gate ✓</span>
- [ ] 1.3 Equal prices by shop rating     <span class="fragment" data-fragment-index="4">◀ now</span></code></pre>
<p class="fragment rhythm" data-fragment-index="0">each task: test first → code → gate → commit</p>
</div>
<div class="arrow fragment" data-fragment-index="1">→</div>
<div class="fragment" data-fragment-index="1">
<h4>the gate: make gate</h4>
<pre><code>gate:
	npm ci
	npx prettier --check .
	npx eslint .
	npx tsc --noEmit
	npx ast-grep scan
	betterleaks dir . --no-banner --redact
	uvx zizmor --offline .github/workflows/ci.yml
	npx vitest run --coverage
	uvx diff-cover coverage.xml --fail-under=100</code></pre>
<p class="credit">Every gate you could add: <a href="https://github.com/mokevnin/dev-quality-gates">github.com/mokevnin/dev-quality-gates</a></p>
</div>
</div>

Note:
Draft. Build: the spec from the plan, task by task. Each task: the test first, then the code, then the gate, then a
commit and a tick. The gate is one command, the same for the agent, for CI and for you: format, lint, types, ast
rules, secrets, the workflow's security, the tests, and every changed line covered. The gate runs between the tasks,
so a broken step stops there and never piles up. At the end of the build: simplify. The gate is a draft in the
demo's stack until the demo repository's real Makefile replaces it. Press: the rhythm; press: the gate; press: 1.1
ticked; press: 1.2 ticked; press: 1.3 now.
