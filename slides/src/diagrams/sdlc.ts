import type { DiagramConfig } from "../diagram";

// The development lifecycle, drawn in sdlc-base.svg. Labels are each box's first line.
export const sdlc: DiagramConfig = {
  steps: {
    CEO: 1,
    "Tasks to do:": 2,
    "build the tasks": 3,
    "Pull Request": 4,
    Loop: 5,
    "CI/CD": 5,
    QA: 5,
    "Human Review": 5,
    "PROD deploy": 6,
    Logs: 6,
    USERS: 7,
    "Feature requests": 8,
  },
  roles: {
    developer: {
      "build the tasks": "developer",
      Loop: "developer",
      "Pull Request": "developer",
      "CI/CD": "developer",
      QA: "developer",
      "Human Review": "developer",
      "PROD deploy": "developer",
      Logs: "developer",
    },
    agent: {
      "build the tasks": "agent",
      Loop: "agent",
      "Pull Request": "agent",
      QA: "agent",
      "CI/CD": "agent",
      "Tasks to do:": "you",
      "Human Review": "you",
    },
  },
};
