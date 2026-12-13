// A line is the order of stations an issue goes down.
export const LINES: Record<string, string[]> = {
  bugfix: ["fx-build", "fx-simplify", "fx-converge", "fx-release"],
  feature: ["fx-cut", "fx-build", "fx-simplify", "fx-converge", "fx-release"],
};
