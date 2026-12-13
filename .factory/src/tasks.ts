export type Box = { id: string; text: string; ticked: boolean };
export type TaskPhase = { id: string; title: string; model?: string; proof: "test" | "none"; boxes: Box[] };

const HEADING = /^## (\d+)\.(?=\s|$)(.*)/;
const BOX_MARK = /^[ \t]*- \[[ xX]\]/;
const BOX = /^[ \t]*- \[([ xX])\] ((\d+)\.\d+)\s+(\S.*)$/;

export function readTasks(text: string, path: string): TaskPhase[] {
  const lines = text.replaceAll("\r\n", "\n").replace(/\s+$/, "").split("\n");
  const fail = (n: number, problem: string): never => {
    throw new Error(`${path}:${n}: ${problem}`);
  };

  const phases: TaskPhase[] = [];
  const headings: number[] = [];
  let keys = false;
  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    const heading = line.match(HEADING);
    if (heading) {
      const [, id, rawTitle] = heading;
      if (phases.some((p) => p.id === id)) fail(n, `duplicate phase id: ${id}`);
      if (!rawTitle.trim()) fail(n, `phase ${id} has no title`);
      phases.push({ id, title: rawTitle.trim(), proof: "test", boxes: [] });
      headings.push(n);
      keys = true;
      continue;
    }
    const phase = phases.at(-1);
    if (!phase) continue;

    const key = keys ? line.match(/^([a-z]+):(.*)$/) : null;
    keys = key !== null;
    if (key) {
      const [, name, raw] = key;
      const value = raw.trim();
      if (name === "model" && value) phase.model = value;
      else if (name === "proof" && (value === "test" || value === "none")) phase.proof = value;
      else if (name === "model" || name === "proof") fail(n, `bad ${name}: ${JSON.stringify(value)}${name === "proof" ? " (test or none)" : ""}`);
      else fail(n, `unknown key: ${name} (model or proof)`);
    } else if (BOX_MARK.test(line)) {
      const box = line.match(BOX) ?? fail(n, "not a box, '- [ ] <n>.<k> <text>'");
      const [, mark, id, number, boxText] = box;
      if (number !== phase.id) fail(n, `box ${id} is not one of phase ${phase.id}`);
      if (phase.boxes.some((b) => b.id === id)) fail(n, `duplicate box id: ${id}`);
      phase.boxes.push({ id, text: boxText.trim(), ticked: mark !== " " });
    }
  }

  if (!phases.length) fail(lines.length, "no phase: tasks need at least one '## <n>. <title>'");
  for (const [i, phase] of phases.entries()) if (!phase.boxes.length) fail(headings[i], `phase ${phase.id} has no box`);
  return phases;
}

export function tick(text: string, phaseId: string): string {
  let current: string | undefined;
  let found = false;
  const lines = text.split("\n").map((line) => {
    current = line.match(HEADING)?.[1] ?? current;
    if (current !== phaseId) return line;
    found = true;
    return line.replace(/^([ \t]*- \[) \]/, "$1x]");
  });
  if (!found) throw new Error(`no phase ${phaseId} to tick`);
  return lines.join("\n");
}

export function unticked(text: string): string {
  return text.replace(/^([ \t]*- \[)[xX]\]/gm, "$1 ]");
}
