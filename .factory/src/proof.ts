import type { Check } from "./accept.ts";
import { mark, unmark } from "./interrupted.ts";
import { restore } from "./restore.ts";

export function testCommand(template: string, files: string[]): string {
  return template.replaceAll("{files}", files.map((f) => `'${f.replaceAll("'", "'\\''")}'`).join(" "));
}

export const proof: Check = {
  name: "proof",
  rule: "the phase's new or changed tests fail when the rest of the change is taken back",
  needs: ["clean", "commit"],
  run: async (c) => {
    const { files: pattern, command } = c.profile.test!;
    const changed = await c.git.changes(c.cwd, c.before, c.after);
    const tests = changed.filter((f) => f.status !== "deleted" && new RegExp(pattern).test(f.path)).map((f) => f.path);
    if (tests.length === 0) return "the phase changed no test file";
    const rest = changed.filter((f) => !tests.includes(f.path));
    mark(c.cwd, c.issue, c.branch, c.after, rest.map((f) => f.path));
    try {
      await c.git.removeFiles(c.cwd, rest.filter((f) => f.status === "added").map((f) => f.path));
      await c.git.checkoutFiles(c.cwd, c.before, rest.filter((f) => f.status !== "added").map((f) => f.path));
      const { exitCode } = await c.exec({ command: testCommand(command, tests), cwd: c.cwd, timeoutSeconds: c.profile.gateStepTimeoutMinutes * 60 });
      c.note("proof", { files: tests, exitCode });
      if (exitCode === 0) return `the new tests pass without the change: ${tests.join(", ")}`;
      if (exitCode === 127 || exitCode === 124) return `the tests could not be run on the base: exit ${exitCode}`;
      await restore(c.git, c.cwd, c.branch, c.after);
      const green = await c.exec({ command: testCommand(command, tests), cwd: c.cwd, timeoutSeconds: c.profile.gateStepTimeoutMinutes * 60 });
      c.note("proof", { files: tests, exitCode, greenExitCode: green.exitCode });
      return green.exitCode === 0 ? undefined : `the new tests do not pass with the change either: exit ${green.exitCode}`;
    } finally {
      await restore(c.git, c.cwd, c.branch, c.after);
      unmark(c.cwd, c.issue);
    }
  },
};
