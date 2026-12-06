## Let the agent run the playbook

<div class="two-col">
<!-- diagram: sdlc-base agent -->
<div class="side">
<p class="agent"><strong>agent: the tactics</strong></p>
<ul>
<li>write the code</li>
<li>fix the tests</li>
<li>make CI/CD green</li>
<li>test it in the browser</li>
</ul>
<p class="you"><strong>you: the strategy</strong></p>
<ul>
<li>decide what to build</li>
<li>shape the architecture</li>
<li>set the rules and the code quality gates</li>
<li>read the test evidence</li>
<li>decide what may auto-merge</li>
<li>watch the codebase metrics trend</li>
</ul>
</div>
</div>

Note:
Draft. Swap the loop. Not "replace the person": split the person. The deploy and the logs stay dimmed: they come
later, as lines of their own.

---

## Tactics and strategy

<div class="cards">
<div class="card agent">
<h3>Tactics</h3>
<p><em>How</em>: the choices inside one change</p>
<ul>
<li>a function, a module, a fix</li>
<li>a test, a green CI</li>
</ul>
<p class="who">the agent</p>
</div>
<div class="card you">
<h3>Strategy</h3>
<p><em>What</em> and <em>why</em>: the choices across all changes</p>
<ul>
<li>the architecture, what to build</li>
<li>the rules, the gates, what ships</li>
</ul>
<p class="who">you</p>
</div>
</div>

**The playbook you already follow can be run by an agent.
It runs the tactics; you call the shots.**

Note:
Draft. The conclusion of the playbook part. The one thought, first time: stated.
