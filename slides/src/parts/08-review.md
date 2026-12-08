<!-- diagram: bugfix-line review -->

Note:
Draft. The map: where we are on the line.

---

## Review/fix

<div class="pair">
<div class="loop">
<!-- diagram: converge-loop build -->
</div>
<div>
<div class="fragment" data-fragment-index="0">
<h4>findings, on disk or as PR comments</h4>
<pre><code># .factory/reviews/fix-price-sort/round-1.md
✗ spec         1.2 "no price is last" fails
               when sorted high to low
✗ adversarial  "1.299,00 €" is parsed as 1.299
~ adversarial  the sort is O(n²): minor</code></pre>
</div>
<div class="fragment" data-fragment-index="2">
<pre><code># round-2.md
✓ clean: no findings</code></pre>
</div>
</div>
</div>

Note:
Draft. Review and fix. Nobody grades their own work (the old title, said aloud): the diff goes to two fresh reviewers on different models. One
checks it against the spec and its Verify lines; one tries to break it. Their findings are written to disk, or as
comments on the pull request, so they survive the session and the next round reads them. A third model fixes them,
the gate runs, and the new diff goes back for review. Clean: on to verify. Still open after three rounds: halt and
ask. The Greek price format is the finding the room will recognise. Open: the reviewers; press: round 1's findings;
press: the fix loop; press: round 2 clean, and the exits.
