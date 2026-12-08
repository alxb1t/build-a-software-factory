<!-- diagram: bugfix-line plan -->

Note:
Draft. The map: where we are on the line.

---

## Plan + spec

<div class="pair">
<div class="fragment">
<h4>the interview: grilling</h4>
<pre><code>❓ Q1 - Items without a price:
   sort them last, in both directions?
➡️ Yes: last, both ways.

❓ Q2 - Equal prices: order them
   by the shop's rating?
➡️ Yes: highest rating first.</code></pre>
</div>
<div class="arrow fragment">→</div>
<div class="fragment">
<h4>the spec: OpenSpec tasks.md</h4>
<pre><code>## 1. Sort prices as numbers
- [ ] 1.1 Parse the price before sorting
      Verify: €20 is listed before €100
- [ ] 1.2 Items without a price go last
      Verify: no price is last, both ways
- [ ] 1.3 Equal prices by shop rating
      Verify: the higher rating comes first</code></pre>
</div>
</div>

<p class="fragment">The agent asks, you decide. The build agent reads the spec, not the chat.</p>

<p class="credit">The grilling skill: <a href="https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md">github.com/mattpocock/skills</a> · the spec: <a href="https://openspec.dev/">OpenSpec</a></p>

Note:
Draft. Plan and spec, one station. One prompt hides decisions: the agent fills them with guesses, even in this small
sort bug (no price, ties). Grilling asks every open decision in rounds, each with its recommendation; you answer yes
or override; facts it looks up itself. Plan mode, said aloud: the agent plans for you; grilling: the agent asks, you
decide. What comes out is the spec, a file: the build agent starts fresh and reads it; the Verify lines are the done
criteria that review and verify check later. The grilling round is a mock until a real one on the demo app replaces
it as a screenshot.
