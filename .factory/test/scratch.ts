import { chmodSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root: string | undefined;

export function scratch(prefix: string): string {
  return mkdtempSync(join(processRoot(), prefix));
}

function processRoot(): string {
  if (root) return root;
  root = mkdtempSync(join(tmpdir(), `fx-test-${process.pid}-`));
  process.on("exit", removeRoot);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      removeRoot();
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    });
  }
  return root;
}

function removeRoot(): void {
  if (!root) return;
  if (tryRemove(root)) return;
  makeWritable(root);
  tryRemove(root);
}

function tryRemove(path: string): boolean {
  try {
    rmSync(path, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

function makeWritable(dir: string): void {
  try {
    const mode = lstatSync(dir).mode & 0o7777;
    if ((mode & 0o700) !== 0o700) chmodSync(dir, mode | 0o700);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) makeWritable(join(dir, entry.name));
    }
  } catch {
    return;
  }
}
