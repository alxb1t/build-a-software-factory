import type { DiagramConfig } from "../diagram";

// Review and fix, drawn in converge-loop.svg: two reviewers on the diff, one fixer, the gate, rounds to a cap.
export const convergeLoop: DiagramConfig = {
  steps: {
    diff: 1,
    "spec check: model A": 1,
    "adversarial: model B": 1,
    findings: 1,
    "fix:": 2,
    gate: 2,
    "round 2 of 3": 2,
    clean: 3,
    verify: 3,
    "still open after 3": 3,
    HALT: 3,
  },
  standalone: ["clean", "verify", "still open after 3", "HALT", "round 2 of 3"],
  roles: {},
};
