import type { DiagramConfig } from "../diagram";

// The playbook with the factory where the loop was, drawn in factory-lines.svg. Labels are each box's first line;
// the factory's lines are lines of one text, stepped by `lines`.
export const factoryLines: DiagramConfig = {
  steps: {
    USERS: 1,
    Feature: 1,
    Product: 1,
    "Tasks to do:": 1,
    "labels: bug · feature · refactor · research": 1,
    "Factory:": 1,
    "every line runs: CI/CD gate · review · QA in the browser": 1,
    "Pull Request": 1,
    "Human signoff": 1,
    "PROD deploy": 1,
    "code metrics trend": 3,
    report: 3,
    "CEO/PM decide": 3,
    "Prod monitoring": 4,
  },
  lines: {
    "bugfix line": 2,
    "feature line": 3,
    "refactoring line": 3,
    "research line": 3,
  },
  roles: {
    agent: {
      "Factory:": "agent",
      "every line runs: CI/CD gate · review · QA in the browser": "agent",
      "code metrics trend": "agent",
      report: "agent",
      "Pull Request": "agent",
      "Prod monitoring": "agent",
      Product: "you",
      "Tasks to do:": "you",
      "Human signoff": "you",
      "CEO/PM decide": "you",
    },
  },
};
