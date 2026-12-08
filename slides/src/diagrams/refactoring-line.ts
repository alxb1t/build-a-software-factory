import type { DiagramConfig } from "../diagram";

// The refactoring line, drawn in refactoring-line.svg as the bugfix line is: the stations in the conductor's frame,
// each station's checks below it, the halt.
const halt = ["HALT: ask you", "something goes wrong / behaviour changed"];

export const refactoringLine: DiagramConfig = {
  steps: {
    "code metrics": 1,
    "conductor/script runs the line": 1,
    "lock behaviour": 1,
    "plan + spec": 1,
    build: 1,
    "review/fix": 1,
    verify: 1,
    "Pull Request": 1,
    "you: sign off": 1,
    "- tests pin current": 2,
    "- target shape": 2,
    "- phases": 2,
    "- fresh model": 2,
    "- same tests pass": 2,
    "- metrics better": 2,
    ...Object.fromEntries(halt.map((label) => [label, 3])),
  },
  standalone: ["HALT: ask you"],
  roles: {},
};
