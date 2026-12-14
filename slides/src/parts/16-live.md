## Demo time

<div class="demo">
<div class="step"><h5>the app</h5>
<div class="browser"><div class="bar"><span class="dots">●●●</span>localhost:3000</div><div class="caption">Thessaloniki Bites · Next.js</div><div class="item"><span>Greek salad</span><span>10,50&nbsp;€</span></div><div class="item"><span>Koulouri</span><span>1,20&nbsp;€</span></div><div class="item"><span>Mountain tea</span><span>2,20&nbsp;€</span></div></div>
</div>
<div class="arrow">→</div>
<div class="step"><h5>its issue</h5>
<div class="issue"><span class="state open">Open</span><b>Sort by "Price low to high" puts the Greek salad first</b><span class="num">#1</span></div>
</div>
<div class="arrow fragment" data-fragment-index="1">→</div>
<div class="step fragment" data-fragment-index="1"><h5>its factory</h5>
<div class="line"><code>plan + spec</code><code>build</code><code>review/fix</code><code>verify</code><code>pull request</code></div>
</div>
<div class="arrow fragment" data-fragment-index="2">→</div>
<div class="step fragment" data-fragment-index="2"><h5>closed</h5>
<div class="issue"><span class="state merged">Merged</span><b>Sort prices as numbers</b><span class="num">#42</span></div>
<div class="issue"><span class="state closed">Closed</span><b>Sort by "Price low to high" puts the Greek salad first</b><span class="num">#1</span></div>
</div>
</div>

<p class="demo-caption">An app, its factory, its issue: the factory closes the issue.</p>

Note:
Minute ~30: the theory is done. What happens now: we have an app, the app has its factory in the repository,
and the app has an issue on GitHub. I close the issue with the factory, on stage. It works while the room asks
questions and runs the factory on their own laptops. Press: the factory; press: the issue closed.

---

## Your turn

<div class="turn">
<img class="qr" src="img/repo-qr.svg" alt="QR code to github.com/alxb1t/build-a-software-factory">
<pre class="term"><code><span class="p">$</span> git clone https://github.com/alxb1t/build-a-software-factory
<span class="p">$</span> cd build-a-software-factory
<span class="c"># the quickstart: README.md</span></code></pre>
</div>

Note:
The hands-on part: the room opens their laptops and runs the factory on the repository. What they need, and
the issues ready for them, come with the repository.

---

## Can we trust the factory to make it?

| | by hand | one prompt | the factory |
|---|---|---|---|
| a predictable path | yes | no |<span class="yes"><b>✓</b> same stations, every change</span> |
| the architecture kept | you keep it | no&nbsp;guarantee | <span class="yes"><b>✓</b> the gate, the layer rules</span> |
| a known cost | your day | no |<span class="yes"><b>✓</b> $0.76, on the PR</span> |
| evidence of testing | your word | none |<span class="yes"><b>✓</b> before.png · after.png</span> |
| a review by someone else | your own eyes | it grades its own work |<span class="yes"><b>✓</b> model B reviews A</span> |

Note:
The answer: the factory's column, filled in, each row with what makes it a yes. The
numbers are the live run's.

---

## How to start

<div class="start">
<div class="step"><b>1</b><p>Identify your playbook</p></div>
<div class="arrow">→</div>
<div class="step"><b>2</b><p>Write down the stages</p></div>
<div class="arrow">→</div>
<div class="step"><b>3</b><p>Make the quality gates</p></div>
<div class="arrow">→</div>
<div class="step"><b>4</b><p>Make the script that runs an agent for each stage</p></div>
</div>

<p class="thought">The playbook you already follow can be run by an agent.<br>It runs the tactics; you call the shots.</p>

Note:
The summary, and what to do on Monday. Identify the playbook you already follow; write down its stages; make
the quality gates that check each one; make the script that runs an agent for each stage. Start with one line: the
bugfix line, since a bug brings its own acceptance test. The one thought, a last time.

---

## Thank you for your attention

<div class="contacts">
<a href="https://github.com/alxb1t"><svg viewBox="0 0 24 24" aria-label="GitHub"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>alxb1t</a>
<a href="https://www.linkedin.com/in/alexeiiudin/"><svg viewBox="0 0 24 24" aria-label="LinkedIn"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>alexeiiudin</a>
</div>

Note:
The last slide, on screen through the questions.
