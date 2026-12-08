import type { DiagramConfig } from "../diagram";

// The bugfix line, drawn in bugfix-line.svg: the stations in a frame the conductor runs, each station's checks
// below it. The deep dive opens each section with it, its station highlighted: one mode per section.
const halt = ["can't reproduce", "HALT: ask on the issue", "something goes wrong"];
const conductor = "conductor/script runs the line";

const station = (...labels: string[]) => Object.fromEntries(labels.map((label) => [label, "agent"]));

export const bugfixLine: DiagramConfig = {
  steps: {
    "issue/bug": 1,
    [conductor]: 1,
    reproduce: 1,
    "plan + spec": 1,
    build: 1,
    "review/fix": 1,
    verify: 1,
    "Pull Request": 1,
    "you: sign off": 1,
    "- failing test": 2,
    "- work order": 2,
    "- TDD": 2,
    "- fresh model": 2,
    "- e2e": 2,
    "- change impact": 2,
    ...Object.fromEntries(halt.map((label) => [label, 3])),
  },
  standalone: ["can't reproduce", "HALT: ask on the issue"],
  roles: {
    plan: station("plan + spec", "- work order"),
    // Not "build": that name is the mode that steps through the diagram.
    "build-station": station("build", "- TDD"),
    review: station("review/fix", "- fresh model"),
    verify: station("verify", "- e2e"),
    impact: station("Pull Request", "- change impact"),
    conductor: station(conductor, ...halt),
  },
};
