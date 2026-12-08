<!-- diagram: bugfix-line impact -->

Note:
Draft. The map: where we are on the line.

---

## Pull Request

<div class="pr">
<div class="pr-head"><span class="state">Open</span> <b>Sort prices as numbers</b> <span class="num">#42 · fixes #41</span></div>
<div class="fragment">
<h5>Change impact</h5>
<table class="impact">
<tr><th></th><th>measured by</th><th>main → PR</th><th>Δ</th></tr>
<tr><td>test coverage</td><td><code>vitest --coverage</code></td><td>81.2% → 82.0%</td><td class="up">+0.8</td></tr>
<tr><td>changed lines covered</td><td><code>diff-cover</code></td><td>100%</td><td></td></tr>
<tr><td>max complexity</td><td><code>eslint complexity</code></td><td>7 → 7</td><td>0</td></tr>
<tr><td>layer rules broken</td><td><code>dependency-cruiser</code></td><td>0 → 0</td><td>0</td></tr>
<tr><td>lint and type warnings</td><td><code>eslint · tsc</code></td><td>0 → 0</td><td>0</td></tr>
<tr><td>size of the change</td><td><code>git diff</code></td><td>+42 −9 · 3 files</td><td></td></tr>
<tr><td>price of the version</td><td>agent usage</td><td>$1.84 · 14 min · 2 rounds</td><td></td></tr>
</table>
</div>
<div class="fragment pr-more">
<div><b>Evidence</b> <code>before.png</code> · <code>after.png</code> · <code>after-desc.png</code> · <code>api.json</code></div>
<div><b>Review</b> round 1: 2 fixed, 1 minor · round 2: clean</div>
</div>
</div>

<p class="fragment how"><code>make impact</code>: measured on main and on the branch → <code>impact.json</code> → the PR body</p>

Note:
Draft. The pull request is the station's output and what you sign off on: the change impact, the evidence and the
review in one description. Each metric names its tool. Before the pull request opens, the line runs make impact:
the same tools on main and on the branch, the deltas saved as impact.json and rendered into the pull request's body.
The price of the version, read against its size and complexity. The saved files feed the trend, the next slide. The
numbers are mocks until the demo's run makes real ones. Open: the pull request; press: change impact; press: the
evidence and the review; press: how it is made.

---

## The trend

<!-- trend-charts -->

Many pull requests, one direction.

A big mistake or a broken architecture shows here before it lands.

Note:
Draft. This is the strategy level: you read the trend, not the lines. Every pull request's impact.json is one point;
the last one is the pull request we just saw. Coverage climbs; complexity jumped once and review caught it; a broken
layer rule halted the line once; the price stays in a band, and its peak is the hard change. The numbers are mocks
until the demo's runs make real ones. Press: each chart.
