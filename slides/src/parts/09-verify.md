## Verify: evidence, not code

<div class="evidence">
<div class="shot"><img src="img/verify-before.jpg" alt="Before, on main: sorted by price low to high, the Greek salad at 10,50 € comes first, before the koulouri at 1,20 €"></div>
<div class="shot fragment"><img src="img/verify-after.jpg" alt="After, on this pull request: the koulouri at 1,20 € comes first, then the mountain tea at 2,20 €"></div>
</div>

<div class="checks fragment">
<div><span class="ok">✓</span> Verify: 1,20 € is listed before 10,50 € <code>after.png</code></div>
<div><span class="ok">✓</span> Verify: no price is last, both ways <code>after-desc.png</code></div>
<div><span class="ok">✓</span> Verify: the higher rating comes first <code>GET /api/dishes?sort=price-asc → 200</code></div>
</div>

Note:
Verify: evidence, not code. The same page before and after: the bug and the fix, read in two seconds. Under
it, the spec's Verify lines from the plan, each with its evidence: a screenshot, or an API response where there is
no page. A screenshot, a video, an ASCII diagram, a table: you decide from evidence you can read in a minute. Taken by
a headless browser (Playwright), or by the agent driving Chrome through MCP. e2e is part of verify. The two pages are
the line's own Playwright screenshots of the demo app, from the pull request for issue 1. Open: before; press: after; press:
the Verify lines.
