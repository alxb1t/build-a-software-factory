import type { DiagramConfig } from "../diagram";

// One bugfix task, drawn in one-task.svg: the task, then by hand, then by one prompt.
export const oneTask: DiagramConfig = {
  steps: {},
  roles: {},
  bands: [
    { fromY: 0, step: 1 },
    { fromY: 130, step: 2 },
    { fromY: 300, step: 3 },
  ],
};
