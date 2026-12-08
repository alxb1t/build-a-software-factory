import type { DiagramConfig } from "../diagram";

// The feature line, drawn in feature-line.svg as the bugfix line is: the stations in the conductor's frame, each
// station's checks below it, the halt.
const halt = ["decisions open", "HALT: ask you", "something goes wrong"];

export const featureLine: DiagramConfig = {
  steps: {
    "idea/feature": 1,
    "conductor/script runs the line": 1,
    "plan + spec": 1,
    build: 1,
    "review/fix": 1,
    verify: 1,
    "Pull Request": 1,
    "you: sign off": 1,
    "- grilling: agent": 2,
    "- in phases": 2,
    "- fresh model": 2,
    "- e2e of the": 2,
    "- change impact": 2,
    ...Object.fromEntries(halt.map((label) => [label, 3])),
  },
  standalone: ["decisions open", "HALT: ask you"],
  roles: {},
};
