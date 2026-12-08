<!-- diagram: bugfix-line verify -->

Note:
Draft. The map: where we are on the line.

---

## Verify: evidence, not code

<div class="evidence">
<div class="browser">
<div class="bar"><span class="dots">● ● ●</span> shop.local/?sort=price</div>
<div class="caption">before: main</div>
<div class="item wrong"><span>Cable</span><span>—</span></div>
<div class="item wrong"><span>Headphones</span><span>€100</span></div>
<div class="item"><span>USB charger</span><span>€20</span></div>
<div class="item"><span>Phone case</span><span>€8</span></div>
</div>
<div class="browser fragment">
<div class="bar"><span class="dots">● ● ●</span> shop.local/?sort=price</div>
<div class="caption">after: this pull request</div>
<div class="item right"><span>Phone case</span><span>€8</span></div>
<div class="item right"><span>USB charger</span><span>€20</span></div>
<div class="item right"><span>Headphones</span><span>€100</span></div>
<div class="item right"><span>Cable</span><span>— last</span></div>
</div>
</div>

<div class="checks fragment">
<div><span class="ok">✓</span> Verify: €20 is listed before €100 <code>after.png</code></div>
<div><span class="ok">✓</span> Verify: no price is last, both ways <code>after-desc.png</code></div>
<div><span class="ok">✓</span> Verify: the higher rating comes first <code>GET /api/products?sort=price → 200</code></div>
</div>

Note:
Draft. Verify: evidence, not code. The same page before and after: the bug and the fix, read in two seconds. Under
it, the spec's Verify lines from the plan, each with its evidence: a screenshot, or an API response where there is
no page. A screenshot, a video, an ASCII diagram, a table: you decide from evidence you can read in a minute. Taken by
a headless browser (Playwright), or by the agent driving Chrome through MCP. e2e is part of verify. The two pages are
mocks until the line's own Playwright screenshots of the demo app replace them. Open: before; press: after; press:
the Verify lines.
