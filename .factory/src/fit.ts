export const LIMIT = 65_000;

const CUT = "(cut: the description would pass GitHub's limit; the whole text is in the run's files)";

export type Part = { head: string; text: string; tail: string; cut?: 1 | 2 };

export const whole = (text: string): Part => ({ head: "", text, tail: "" });

export function fit(parts: Part[]): string {
  const render = () => parts.map((p) => p.head + p.text + p.tail).filter((s) => s !== "").join("\n\n") + "\n";
  const cuttable = parts.filter((p) => p.cut).sort((a, b) => a.cut! - b.cut! || b.text.length - a.text.length);
  for (const p of cuttable) {
    const over = render().length - LIMIT;
    if (over <= 0) break;
    p.text = cut(p.text, p.text.length - over - CUT.length - 1);
  }
  return render();
}

function cut(text: string, keep: number): string {
  if (keep <= 0) return CUT;
  const end = text.lastIndexOf("\n", keep);
  return end <= 0 ? CUT : `${text.slice(0, end)}\n${CUT}`;
}
