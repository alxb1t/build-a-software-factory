// The shell port: run one command, with a time limit. Also the one place a child process is spawned and killed.
import { spawn } from "node:child_process";
import { closeSync, openSync, writeSync } from "node:fs";

/** `outputFile`, if given, gets every byte of the output as it arrives; the folder must exist. `keepBytes` is how much of the end of the output is kept in memory (default 64 KB). */
export type ExecJob = { command: string; cwd: string; timeoutSeconds: number; outputFile?: string; keepBytes?: number; apart?: boolean };
export type ExecResult = { exitCode: number; seconds: number; output: string; errors?: string };
export type Exec = (job: ExecJob) => Promise<ExecResult>;

/** Runs `command` through `sh -c` in `cwd`, stderr merged into the output, of which only the last `keepBytes` (64 KB) are kept. A timeout is exit code 124. */
export const exec: Exec = async ({ command, cwd, timeoutSeconds, outputFile, keepBytes, apart }) => {
  // `exec 2>&1` puts both streams on one pipe, so the output is in the order it was written.
  const script = apart ? command : `exec 2>&1\n${command}`;
  const { exitCode, seconds, stdout, stderr } = await spawnAndCollect("sh", ["-c", script], cwd, timeoutSeconds, outputFile, keepBytes, undefined, apart);
  return { exitCode, seconds, output: stdout, ...(apart ? { errors: stderr } : {}) };
};

const DEFAULT_KEEP_BYTES = 64 * 1024;

/** Spawns `bin` in its own process group and collects the seconds it took and the last `keepBytes` of stdout, decoded once at the end; all of it goes to `outputFile` if given (stderr is inherited unless `apart` or `onErrorLine`), and each of its lines to `onLine`, of stderr to `onErrorLine`, as it arrives, a last one without a newline at the end. The exit code is the shell's own, and its group is killed when it exits; past the timeout too, as exit code 124. A binary that cannot start: 127. */
export function spawnAndCollect(bin: string, args: string[], cwd: string, timeoutSeconds: number, outputFile?: string, keepBytes = DEFAULT_KEEP_BYTES, input?: string, apart?: boolean, onLine?: (line: string) => void, onErrorLine?: (line: string) => void): Promise<{ exitCode: number; seconds: number; stdout: string; stderr: string }> {
  const started = performance.now();
  let fd = outputFile === undefined ? undefined : openSync(outputFile, "w");
  let tail = Buffer.alloc(0);
  let errorTail = Buffer.alloc(0);
  const out = lineSplitter(onLine);
  const err = lineSplitter(onErrorLine);
  // Its own process group, so a timeout can kill the children too.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const child = spawn(bin, args, { cwd, env, stdio: [input === undefined ? "ignore" : "pipe", "pipe", apart || onErrorLine ? "pipe" : "inherit"], detached: true });
  child.stdin?.on("error", () => {});
  child.stdin?.end(input);
  const release = trackGroup(child.pid!);
  const finish = (exitCode: number) => {
    release();
    out.end();
    err.end();
    // Whatever the command started and left holding the pipe must not keep this process alive.
    child.stdout.destroy();
    child.stderr?.destroy();
    if (fd !== undefined) closeSync(fd);
    fd = undefined;
    return { exitCode, seconds: Math.round((performance.now() - started) / 100) / 10, stdout: tail.toString("utf8"), stderr: errorTail.toString("utf8") };
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      // Not waiting for `close`: that waits for every descendant to close stdout.
      killGroup(child.pid!);
      resolve(finish(124));
    }, timeoutSeconds * 1000);
    const keep = (kept: Buffer, chunk: Buffer) => {
      if (fd !== undefined) writeSync(fd, chunk);
      return Buffer.concat([kept, chunk]).subarray(-keepBytes);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      out.add(chunk);
      tail = keep(tail, chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      err.add(chunk);
      errorTail = keep(errorTail, chunk);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(finish(127));
    });
    // The exit code is the shell's own. What it left running in its group is killed, and the output is
    // taken once it is drained, or after one second: a process that left the group may still hold the pipe.
    child.on("exit", (code) => {
      clearTimeout(timer);
      killGroup(child.pid!);
      const done = () => resolve(finish(code ?? 1));
      child.on("close", done);
      setTimeout(done, 1000).unref();
    });
  });
}

function lineSplitter(onLine?: (line: string) => void) {
  let partial = Buffer.alloc(0);
  return {
    add(chunk: Buffer) {
      if (!onLine) return;
      partial = Buffer.concat([partial, chunk]);
      for (let end = partial.indexOf(10); end !== -1; end = partial.indexOf(10)) {
        onLine(partial.subarray(0, end).toString("utf8"));
        partial = partial.subarray(end + 1);
      }
    },
    end() {
      if (onLine && partial.length > 0) onLine(partial.toString("utf8"));
      partial = Buffer.alloc(0);
    },
  };
}

/** The process groups this port has running. */
const running = new Set<number>();
let handling = false;

export function trackGroup(pid: number): () => void {
  running.add(pid);
  stopOnSignals();
  return () => void running.delete(pid);
}

/** Once: on SIGINT or SIGTERM every group still running is killed and fx exits, 130 or 143. */
function stopOnSignals(): void {
  if (handling) return;
  handling = true;
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
    process.on(signal, () => {
      for (const pid of running) killGroup(pid);
      process.exit(code);
    });
  }
}

export function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {}
}
