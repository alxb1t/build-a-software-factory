## The refactoring line

<!-- diagram: refactoring-line whole -->

Even if the architecture broke and the codebase became a mess, it is not a problem: there is a refactoring line.

Note:
Draft. Quick, one view, no clicks: the room knows the stations. It starts from the metrics trend, locks today's behaviour
(tests, golden fixtures, mutation testing to prove the tests catch a change), and every station checks the same
behaviour, a better shape.

---

## The prod monitoring line

<!-- diagram: prod-monitoring-line whole -->

Note:
Draft. Quick, one view, no clicks. After every deploy the agent watches the logs, the metrics and the alerts (through
MCP, the senses), triages each finding (new or known, how severe), reproduces it with a failing test, and opens a bug
issue with the logs and the evidence: the bugfix line takes it from there. No pull request of its own. A critical
incident halts the line and pages you: the agent does not act on production alone.

---

## The research line

<!-- diagram: research-line whole -->

Note:
Draft. Quick, one view, no clicks. No code: a decision. A research issue brings a question; the grilling sharpens it
and names what would decide it; agents read the code, the docs and the web; the report gives findings with their
sources, the options and a recommendation. The CEO or a product manager decides, and the decision becomes new issues.
No sources found: halt and ask, rather than guess.

---

## All the lines together

<!-- diagram: factory-lines agent -->

Note:
Draft. The overview from the start again, now readable station by station: the factory blue, you green.
