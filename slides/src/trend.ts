// "The trend": one small chart per change-impact metric, across the last merged pull requests. Mock data until the
// demo repository's impact.json files make real ones; the last pull request is the one on the "Pull Request" slide.

interface Metric {
  title: string;
  unit: string;
  form: "line" | "bars";
  values: number[];
  /** A pull request the chart flags, by its index, with what is said about it. */
  flag?: { at: number; text: string };
}

const firstPr = 23;

const metrics: Metric[] = [
  {
    title: "test coverage",
    unit: "%",
    form: "line",
    values: [74.1, 74.6, 75, 75, 75.8, 76.2, 76, 76.9, 77.4, 77.8, 78.1, 78, 78.9, 79.5, 80.2, 80.4, 81, 81.2, 81.2, 82],
  },
  {
    title: "max complexity",
    unit: "",
    form: "line",
    values: [9, 9, 8, 8, 8, 8, 7, 7, 7, 7, 7, 14, 7, 7, 7, 7, 7, 7, 7, 7],
    flag: { at: 11, text: "caught in review" },
  },
  {
    title: "layer rules broken",
    unit: "",
    form: "bars",
    values: [0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    flag: { at: 6, text: "halted, fixed" },
  },
  {
    title: "price per pull request",
    unit: "$",
    form: "bars",
    values: [1.2, 0.9, 2.4, 1.1, 1.6, 0.8, 3.1, 1.4, 1, 1.7, 1.3, 4.2, 1.5, 1.1, 0.9, 2, 1.2, 1.6, 1.3, 1.84],
  },
];

const W = 220;
const H = 170;
const plot = { left: 10, right: 10, top: 62, bottom: 22 };
// The Dracula palette, as the deck: ink, muted, cyan, red, and the slide's background.
const ink = "#f8f8f2";
const muted = "#a9adc1";
const mark = "#8be9fd";
const alarm = "#ff5555";
const surface = "#191919";

function format(m: Metric, v: number): string {
  if (m.unit === "$") return `$${v.toFixed(2)}`;
  return `${Number.isInteger(v) ? v : v.toFixed(1)}${m.unit}`;
}

function chart(m: Metric): string {
  const n = m.values.length;
  const max = Math.max(...m.values);
  const min = m.form === "bars" ? 0 : Math.min(...m.values);
  const span = max - min || 1;
  const x = (i: number) => plot.left + ((W - plot.left - plot.right) * (i + 0.5)) / n;
  const y = (v: number) => H - plot.bottom - ((H - plot.top - plot.bottom) * (v - min)) / span;
  const last = m.values[n - 1];
  const parts: string[] = [
    `<text x="0" y="16" fill="${ink}" font-size="15" font-weight="bold">${m.title}</text>`,
    `<text x="0" y="36" fill="${muted}" font-size="13">now ${format(m, last)}</text>`,
    `<line x1="${plot.left}" x2="${W - plot.right}" y1="${H - plot.bottom}" y2="${H - plot.bottom}" stroke="${muted}" stroke-opacity="0.4" />`,
  ];
  if (m.form === "line") {
    const d = m.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    parts.push(`<path d="${d}" fill="none" stroke="${mark}" stroke-width="2" stroke-linejoin="round" />`);
    parts.push(`<circle cx="${x(n - 1)}" cy="${y(last)}" r="4" fill="${mark}" stroke="${surface}" stroke-width="2" />`);
  } else {
    const bw = Math.max(2, (W - plot.left - plot.right) / n - 3);
    m.values.forEach((v, i) => {
      const top = y(v);
      const h = H - plot.bottom - top;
      if (h <= 0) return;
      const fill = m.flag?.at === i ? alarm : mark;
      parts.push(
        `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${fill}"><title>#${firstPr + i}: ${format(m, v)}</title></rect>`,
      );
    });
  }
  if (m.flag) {
    const { at, text } = m.flag;
    const fx = x(at);
    const fy = y(m.values[at]);
    if (m.form === "line") {
      parts.push(`<circle cx="${fx}" cy="${fy}" r="5" fill="${alarm}" stroke="${surface}" stroke-width="2" />`);
    }
    // Above the peak, kept inside the chart.
    const lx = Math.min(Math.max(fx, 70), W - 70);
    parts.push(
      `<text x="${lx}" y="${fy - 9}" fill="${ink}" font-size="12" text-anchor="middle">▼ #${firstPr + at} ${text}</text>`,
    );
  }
  parts.push(`<text x="${plot.left}" y="${H - 4}" fill="${muted}" font-size="11">#${firstPr}</text>`);
  parts.push(
    `<text x="${W - plot.right}" y="${H - 4}" fill="${muted}" font-size="11" text-anchor="end">#${firstPr + n - 1}</text>`,
  );
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${m.title}, ${n} pull requests, now ${format(m, last)}">${parts.join("")}</svg>`;
}

export function trendCharts(): string {
  return `<div class="trend">${metrics.map((m) => `<figure class="fragment">${chart(m)}</figure>`).join("")}</div>`;
}
